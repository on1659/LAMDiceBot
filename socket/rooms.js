const { generateRoomId, createRoomGameState, deleteRoom, isReservedName } = require('../utils/room-helpers');
const { issueShortcode } = require('../utils/shortcode');
const { weightedShuffleVehicles } = require('../utils/vehicle-helpers');
const { formatWallClock } = require('./scheduled-start');
const { DEV_GAMES_ENABLED, DEV_GATED_GAMES } = require('../config');
const { getLobbyEvent } = require('../db/event');

// ─── 조정 가능한 상수 ───
const HORSE_COUNT_MIN = 4;  // 경마 최소 말 수
const HORSE_COUNT_MAX = 6;  // 경마 최대 말 수
// ────────────────────────
const { getMergedFrequentMenus } = require('../db/menus');
const { getVisitorStats, recordVisitor } = require('../db/stats');
const { getServerId } = require('../routes/api');
const { getServerById, checkMember } = require('../db/servers');
const { getTop3Badges } = require('../db/ranking');
const { getDefaultOrder } = require('../db/default-orders');
const { getUserPrefs } = require('../db/auth');
const path = require('path');
const fs = require('fs');

// 경마 트랙 프리셋 로드 (config에서 읽기)
const horseRaceConfig = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'horse', 'race.json'), 'utf8'));
const trackMetersFromConfig = {};
for (const [k, v] of Object.entries(horseRaceConfig.trackPresets)) {
    trackMetersFromConfig[k] = v.meters;
}

/**
 * 방 관리 소켓 이벤트 핸들러
 * @param {Socket} socket - 소켓 인스턴스
 * @param {Server} io - Socket.IO 서버 인스턴스
 * @param {Object} ctx - 컨텍스트 (checkRateLimit, getCurrentRoom, getCurrentRoomGameState, updateRoomsList, rooms)
 */
module.exports = (socket, io, ctx) => {
    // checkRateLimit은 별칭 대신 ctx 경유로 감싼다 — security-guard 훅이 `ctx.checkRateLimit(`
    // 리터럴을 요구한다. index.js의 화살표 클로저라 this를 안 써서 동작은 동일하다.
    const checkRateLimit = () => ctx.checkRateLimit();
    const { getCurrentRoom, getCurrentRoomGameState, updateRoomsList, rooms } = ctx;

    // 방 목록 조회 — 필터는 index.js의 sendRoomsList 한 곳에서만 관리한다
    // (조회 결과와 실시간 갱신(roomsListUpdated)이 서로 다른 목록을 주지 않도록)
    socket.on('getRooms', () => {
        if (!checkRateLimit()) return;
        ctx.sendRoomsList();
    });

    // 현재 방 정보 조회 (리다이렉트 후 방 정보 복구용)
    socket.on('getCurrentRoom', async (data) => {
        if (!checkRateLimit()) return;

        const { roomId, userName, deviceId } = data || {};

        if (!roomId || !userName) {
            socket.emit('currentRoomInfo', null);
            return;
        }

        if (!rooms[roomId]) {
            socket.emit('currentRoomInfo', null);
            return;
        }

        const room = rooms[roomId];
        const gameState = room.gameState;

        // 같은 이름의 사용자 찾기 (리다이렉트로 인한 재연결인 경우)
        const user = gameState.users.find(u => u.name === userName);

        if (!user) {
            socket.emit('currentRoomInfo', null);
            return;
        }

        // IP 차단 옵션이 활성화된 경우, 같은 IP에서 이미 다른 사용자로 입장한 경우가 있는지 확인
        if (room.blockIPPerUser) {
            socket.deviceId = deviceId || null;

            // 모든 소켓을 확인하여 같은 IP/deviceId를 가진 다른 사용자 찾기
            const allSockets = await io.fetchSockets();
            const sameIPOrDeviceSockets = allSockets.filter(s => {
                if (s.id === socket.id) return false; // 자기 자신 제외
                if (!s.connected) return false; // 연결되지 않은 소켓 제외
                if (s.userName === userName) return false; // 같은 이름은 재연결로 간주

                // IP가 같고 deviceId도 같은 경우만 동일 사용자로 판단
                // (같은 공유기를 쓰는 다른 기기는 deviceId가 다르므로 허용)
                if (s.clientIP === socket.clientIP) {
                    if (deviceId && s.deviceId) {
                        return s.deviceId === deviceId;
                    }
                    // deviceId가 없으면 IP만으로는 차단하지 않음
                    return false;
                }
                return false;
            });

            if (sameIPOrDeviceSockets.length > 0) {
                const existingSocket = sameIPOrDeviceSockets[0];
                const existingRoomId = existingSocket.currentRoomId;
                const existingUserName = existingSocket.userName || '알 수 없음';

                if (existingRoomId && rooms[existingRoomId]) {
                    socket.emit('currentRoomInfo', null);
                    socket.emit('roomError', `IP당 하나의 아이디만 입장 허용됩니다. 현재 "${existingUserName}" 아이디로 "${rooms[existingRoomId].roomName}" 방에 입장되어 있습니다.`);
                    return;
                }
            }
        } else {
            socket.deviceId = deviceId || null;
        }

        // 기존 사용자의 socket.id를 새 소켓으로 업데이트
        user.id = socket.id;
        socket.currentRoomId = roomId;
        socket.userName = userName;
        socket.isHost = user.isHost;
        socket.tabId = data.tabId || null;

        // 호스트 ID도 업데이트
        if (user.isHost) {
            room.hostId = socket.id;
        }

        socket.join(roomId);

        const hasRolled = gameState.rolledUsers.includes(user.name);
        const myResult = gameState.history.find(r => r.user === user.name);

        socket.emit('currentRoomInfo', {
            roomId: room.roomId,
            roomName: room.roomName,
            userName: user.name,
            isHost: user.isHost,
            hasRolled: hasRolled,
            myResult: myResult,
            isGameActive: gameState.isGameActive,
            isOrderActive: gameState.isOrderActive,
            isGamePlayer: gameState.gamePlayers.includes(user.name),
            readyUsers: gameState.readyUsers,
            isReady: gameState.readyUsers.includes(user.name),
            isPrivate: room.isPrivate,
            password: room.isPrivate ? room.password : '',
            gameType: room.gameType || 'dice',
            diceSettings: gameState.userDiceSettings[user.name],
            myOrder: gameState.userOrders[user.name] || '',
            gameRules: gameState.gameRules,
            frequentMenus: gameState.frequentMenus,
            chatHistory: gameState.chatHistory || [], // 채팅 기록 전송
            everPlayedUsers: gameState.everPlayedUsers || [], // 누적 참여자 목록
            gameState: {
                ...gameState,
                // 보안: bridgeCross.safeRows / scenarios 등 server-only 정보 평문 누출 방지.
                // 재진입 시 클라가 bridgeCross 정보 없어도 무방 (v2 정책).
                bridgeCross: undefined,
                // 보안: ladder 결과 server-only 마스킹(C-20, pirate 패턴 — 부분 화이트리스트).
                // reveal 전 노출 = 공정성 위반. 재진입엔 픽 화면 복원용 phase/winSlot/userTops/colorIndex/round/history만.
                // 타인 hidden rung·landings·mutationScript·initialRungs·publicRungByDrawer·balance routing은 절대 노출 금지.
                // 본인 private 막대기는 emitLadderPrivateRungs(개인 emit)로 별도 복원.
                ladder: gameState.ladder
                    ? { phase: gameState.ladder.phase, winSlot: gameState.ladder.winSlot, userTops: gameState.ladder.userTops, colorIndex: gameState.ladder.colorIndex, round: gameState.ladder.round, tournamentActive: gameState.ladder.tournamentActive, loserPool: gameState.ladder.loserPool, ladderHistory: gameState.ladder.ladderHistory }
                    : undefined,
                // 보안: spinArena.timeline / result / seed 등 결과 server-only 마스킹.
                // reveal 전 결과 노출 = 공정성 위반. 재진입엔 스킨 피커 복원용 phase/skins/round/history만 노출.
                spinArena: gameState.spinArena
                    ? { phase: gameState.spinArena.phase, skins: gameState.spinArena.skins, round: gameState.spinArena.round, history: gameState.spinArena.history }
                    : undefined,
                // 보안: pirate.triggerHole / seed 등 결과 server-only 마스킹 (reveal 전 노출 = 공정성 위반 — 위험 구멍 누출).
                // 재진입엔 선택 화면 복원용 phase/claims/holeCount/timeLimitSec/deadlineTs/round/history + participants(누가 참가자인지, 클릭 게이트용 — 비공정성)만 노출.
                pirate: gameState.pirate
                    ? { phase: gameState.pirate.phase, claims: gameState.pirate.claims, holeCount: gameState.pirate.holeCount, participants: gameState.pirate.participants, timeLimitSec: gameState.pirate.timeLimitSec, deadlineTs: gameState.pirate.deadlineTs, round: gameState.pirate.round, history: gameState.pirate.history }
                    : undefined,
                // 보안: deguri.timeline / result / seed 등 결과 server-only 마스킹 (C-20, spinArena 패턴).
                // reveal 전 결과 노출 = 공정성 위반. 재진입엔 동물 피커 복원용 phase/picks/crowd/round/history만 노출.
                // 풍선 타기: timeline / result / seed / trackSeed 마스킹 (C-20)
                balloon: gameState.balloon
                    ? { phase: gameState.balloon.phase, picks: gameState.balloon.picks, round: gameState.balloon.round, history: gameState.balloon.history }
                    : undefined,
                // 데리스: timeline / result / seed 마스킹 (C-20). 고르기는 출발 전까지 비밀 — 내 것만
                derby: gameState.derby
                    ? { phase: gameState.derby.phase, picks: gameState.derby.picks && gameState.derby.picks[user.name] ? { [user.name]: gameState.derby.picks[user.name] } : {}, round: gameState.derby.round, history: gameState.derby.history }
                    : undefined,
                deguri: gameState.deguri
                    ? { phase: gameState.deguri.phase, picks: gameState.deguri.picks, crowd: gameState.deguri.crowd, randomTrack: gameState.deguri.randomTrack !== false, round: gameState.deguri.round, history: gameState.deguri.history }
                    : undefined,
                hasRolled: () => gameState.rolledUsers.includes(user.name),
                myResult: myResult,
                frequentMenus: gameState.frequentMenus,
                // 예약 시각 표기는 저장하지 않고 매번 서버가 만든다(파생값이라 두 필드가 어긋날 일이 없다).
                // 이게 없으면 재입장 직후 카운트다운에 "(15:30 예정)"이 다음 브로드캐스트까지 안 붙는다.
                scheduledStartLabel: gameState.scheduledStartAt
                    ? formatWallClock(gameState.scheduledStartAt)
                    : null
            }
        });

        // 사용자 목록 업데이트
        io.to(roomId).emit('updateUsers', gameState.users);
    });

    // 방 생성
    socket.on('createRoom', async (data) => {
        if (!checkRateLimit()) return;

        const { userName, roomName, isPrivate, password, gameType, expiryHours, blockIPPerUser, turboAnimation, serverId, serverName } = data || {};

        if (!userName || typeof userName !== 'string' || userName.trim().length === 0) {
            socket.emit('roomError', '올바른 호스트 이름을 입력해주세요!');
            return;
        }

        if (isReservedName(userName.trim())) {
            socket.emit('roomError', '사용할 수 없는 이름이에요. 다른 이름을 입력해주세요!');
            return;
        }

        if (!roomName || typeof roomName !== 'string' || roomName.trim().length === 0) {
            socket.emit('roomError', '올바른 방 제목을 입력해주세요!');
            return;
        }

        // 2026-05-17 보안 패치: 서버 방 생성 요청 시 멤버십 검증.
        // 클라가 보낸 serverId/serverName을 무검증으로 사용하던 취약점 차단.
        // serverId 있으면 DB로 승인된 멤버인지 확인, serverName도 DB값으로 덮어씀.
        let validatedServerName = serverName || null;
        const requestedServerId = serverId ? (parseInt(serverId) || null) : null;
        if (requestedServerId) {
            try {
                const member = await checkMember(requestedServerId, userName.trim());
                if (!member || !member.is_approved) {
                    socket.emit('roomError', '이 서버의 승인된 멤버만 방을 만들 수 있습니다.');
                    return;
                }
                const serverRow = await getServerById(requestedServerId);
                if (!serverRow) {
                    socket.emit('roomError', '서버를 찾을 수 없습니다.');
                    return;
                }
                validatedServerName = serverRow.name;
            } catch (e) {
                console.warn('[createRoom] 서버 멤버십 검증 실패:', e.message);
                socket.emit('roomError', '서버 확인 중 오류가 발생했습니다.');
                return;
            }
        }

        // 비공개 방 설정 확인
        const isPrivateRoom = isPrivate === true;
        let roomPassword = '';

        if (isPrivateRoom) {
            if (!password || typeof password !== 'string' || password.trim().length === 0) {
                socket.emit('roomError', '비공개 방은 비밀번호를 입력해주세요!');
                return;
            }

            if (password.trim().length < 4 || password.trim().length > 20) {
                socket.emit('roomError', '비밀번호는 4자 이상 20자 이하여야 합니다!');
                return;
            }

            roomPassword = password.trim();
        }

        // 게임 타입 검증 (dice, roulette, horse-race, bridge, ladder 허용, 기본값은 'dice')
        const validGameType = ['dice', 'roulette', 'horse-race', 'bridge', 'ladder', 'spin-arena', 'pirate', 'deguri', 'balloon', 'derby'].includes(gameType) ? gameType : 'dice';

        // 미출시 게임(사다리타기·데구리)은 로컬 개발 서버 또는 DEV_GAMES=1 서비스에서만 방을 만들 수 있다
        // 아래 leaveRoom(socket)보다 반드시 앞 — 거부하면서 기존 방에서 내보내면 안 된다
        if (DEV_GATED_GAMES[validGameType] && !DEV_GAMES_ENABLED) {
            socket.emit('roomError', DEV_GATED_GAMES[validGameType]);
            return;
        }

        // 이벤트 중에는 정해진 게임만 새 방을 만들 수 있다(이미 열린 방은 그대로)
        const lobbyEvent = getLobbyEvent();
        if (lobbyEvent && !lobbyEvent.games.includes(validGameType)) {
            socket.emit('roomError', lobbyEvent.message);
            return;
        }

        // 방 유지 시간 검증 (1, 3, 6시간만 허용, 기본값: 1시간)
        const validExpiryHours = [1, 3, 6].includes(expiryHours) ? expiryHours : 1;

        // IP 차단 옵션 검증 (기본값: false)
        const validBlockIPPerUser = blockIPPerUser === true;

        // IP 차단 옵션이 활성화된 경우, 같은 IP에서 이미 다른 방에 입장한 사용자가 있는지 확인
        if (validBlockIPPerUser) {
            const { deviceId } = data;
            socket.deviceId = deviceId || null;

            // 모든 방을 순회하며 같은 IP/deviceId를 가진 사용자 찾기
            const allSockets = await io.fetchSockets();
            const sameIPOrDeviceSockets = allSockets.filter(s => {
                if (s.id === socket.id) return false; // 자기 자신 제외
                if (!s.connected) return false; // 연결되지 않은 소켓 제외

                // IP가 같고 deviceId도 같은 경우만 동일 사용자로 판단
                if (s.clientIP === socket.clientIP) {
                    if (deviceId && s.deviceId) {
                        return s.deviceId === deviceId;
                    }
                    return false;
                }
                return false;
            });

            if (sameIPOrDeviceSockets.length > 0) {
                const existingSocket = sameIPOrDeviceSockets[0];
                const existingRoomId = existingSocket.currentRoomId;
                const existingUserName = existingSocket.userName || '알 수 없음';

                console.log(`[IP 체크] 방 생성 차단: IP=${socket.clientIP}, deviceId=${deviceId || '없음'}, 기존 사용자=${existingUserName}, 기존 방=${existingRoomId}`);

                if (existingRoomId && rooms[existingRoomId]) {
                    socket.emit('roomError', `IP당 하나의 아이디만 입장 허용됩니다. 현재 "${existingUserName}" 아이디로 "${rooms[existingRoomId].roomName}" 방에 입장되어 있습니다.`);
                    return;
                }
            }
        } else {
            // IP 차단 옵션이 비활성화되어 있어도 deviceId는 저장
            const { deviceId } = data;
            socket.deviceId = deviceId || null;
        }
        // tabId 저장 (새로고침 재연결 판별용)
        socket.tabId = data.tabId || null;

        // 이미 방에 있으면 나가기
        if (socket.currentRoomId) {
            await leaveRoom(socket);
        }

        // 경마: 방장 계정의 마지막 트랙 길이 pref 사전 로드.
        // 방 등록(rooms[roomId] 대입) 전에 await로 받아두고 동기로 시딩해야
        // 로비 노출 창에 입장한 유저와의 트랙 표시 desync가 없다.
        // 게스트/무pref/유효하지 않은 값이면 세팅하지 않음 (기존 undefined 의미론 보존).
        let horseTrackPref = null;
        if (validGameType === 'horse-race') {
            try {
                const prefs = await getUserPrefs(userName.trim());
                const p = prefs && prefs.horseTrackLength;
                if (p && Object.prototype.hasOwnProperty.call(trackMetersFromConfig, p)) horseTrackPref = p;
            } catch (e) {
                console.warn('경마 트랙 pref 로드 실패(createRoom):', e.message);
            }
        }

        const roomId = generateRoomId();
        const finalRoomName = roomName.trim();

        // 터보 애니메이션 옵션 검증 (기본값: true)
        const validTurboAnimation = turboAnimation !== false;

        const gameStateNew = createRoomGameState();
        if (horseTrackPref) gameStateNew.trackLength = horseTrackPref;
        rooms[roomId] = {
            roomId,
            hostId: socket.id,
            hostName: userName.trim(),
            roomName: finalRoomName,
            isPrivate: isPrivateRoom,
            password: roomPassword,
            gameType: validGameType, // 게임 타입 추가
            expiryHours: validExpiryHours, // 방 유지 시간 추가 (시간 단위)
            blockIPPerUser: validBlockIPPerUser, // IP당 하나의 아이디만 입장 허용 옵션
            turboAnimation: validTurboAnimation, // 터보 애니메이션 (다양한 마무리 효과)
            serverId: requestedServerId, // 서버 소속 (검증 통과한 값만 들어옴)
            serverName: validatedServerName, // 서버 이름 (DB 값으로 덮어씀)
            isPrivateServer: false, // 비공개서버 여부 (아래에서 DB 조회 후 설정)
            gameState: gameStateNew,
            createdAt: new Date(),
            userBadges: null // 배지 캐시 (첫 입장 시 채워짐)
        };

        // 모든 방에 다이렉트 링크 shortcode 발급.
        // origin='free'는 자유플레이(serverId=null) 방에만 세팅 — 서버 방은 origin 미지정.
        try {
            rooms[roomId].shortcode = issueShortcode(roomId);
            if (!rooms[roomId].serverId) {
                rooms[roomId].origin = 'free';
            }
        } catch (e) {
            console.warn('[createRoom] shortcode 발급 실패:', e.message);
        }

        const room = rooms[roomId];
        const gameState = room.gameState;

        // 소켓에 서버 ID 설정
        if (room.serverId) {
            socket.serverId = room.serverId;
        }

        // 비공개서버 여부 캐시 (방 생명주기 동안 불변)
        if (room.serverId) {
            try {
                const server = await getServerById(room.serverId);
                room.isPrivateServer = !!(server && server.password_hash && server.password_hash !== '');
            } catch (e) {}
        }

        gameState.frequentMenus = await getMergedFrequentMenus(getServerId());

        // 방 입장
        socket.currentRoomId = roomId;
        socket.userName = userName.trim();
        socket.isHost = true;

        const user = {
            id: socket.id,
            name: userName.trim(),
            isHost: true,
            joinTime: new Date(),
            authedUserId: socket.authedUserId || null // 코인 적립 매핑용 (인증 계정만)
        };

        gameState.users.push(user);

        // 기본 주사위 설정 (방 생성 후 설정 가능)
        gameState.userDiceSettings[userName.trim()] = { max: 100 };

        // 게임 룰은 빈 상태로 시작 (방 생성 후 설정 가능)
        gameState.gameRules = '';

        gameState.userOrders[userName.trim()] = '';

        // 비공개 서버: 호스트 본인 디폴트 주문을 DB에서 1건 로드 → gameState 캐시
        // joinRoom과 동일 패턴. createRoom 경로엔 이 로드가 없어 호스트의 저장된 디폴트가
        // 자동주문/모달에 반영되지 않던 버그 수정. def = { menuText, mode } | null.
        if (room.serverId) {
            try {
                const def = await getDefaultOrder(room.serverId, userName.trim());
                if (def) gameState.userDefaultOrders[userName.trim()] = def;
                else delete gameState.userDefaultOrders[userName.trim()];
            } catch (e) {
                console.warn('디폴트 주문 캐시 로드 실패(createRoom):', e.message);
            }
        }

        // 방 생성 시 호스트도 자동으로 준비 상태 추가
        const trimmedUserName = userName.trim();
        // readyUsers 배열이 없으면 초기화
        if (!gameState.readyUsers) {
            gameState.readyUsers = [];
        }
        if (!gameState.isGameActive && !gameState.readyUsers.includes(trimmedUserName)) {
            gameState.readyUsers.push(trimmedUserName);
            console.log(`방 생성: 호스트 ${trimmedUserName}을(를) 준비 상태로 추가. 현재 준비 인원:`, gameState.readyUsers);
        }

        // 디버깅: readyUsers 확인
        console.log(`방 생성 완료 - readyUsers:`, gameState.readyUsers, `호스트: ${trimmedUserName}`);

        socket.join(roomId);

        // 방 생성 시 호스트 방문자 통계 기록 (오늘 방문자 = 방에 들어온 사람)
        recordVisitor(socket.clientIP, 'createRoom', socket.id);
        io.emit('visitorStats', getVisitorStats());

        // 경마 게임인 경우 roomCreated 이벤트 전에 selectedVehicleTypes 미리 설정
        if (validGameType === 'horse-race' && !gameState.isHorseRaceActive) {
            const players = gameState.users.map(u => u.name);
            if (players.length >= 1) {
                // 말 수 결정 (4~6마리 랜덤)
                let horseCount = HORSE_COUNT_MIN + Math.floor(Math.random() * (HORSE_COUNT_MAX - HORSE_COUNT_MIN + 1));
                gameState.availableHorses = Array.from({ length: horseCount }, (_, i) => i);

                // 탈것 타입이 아직 설정되지 않았으면 랜덤으로 설정 (방 생성 시)
                if (!gameState.selectedVehicleTypes || gameState.selectedVehicleTypes.length === 0) {
                    gameState.selectedVehicleTypes = [];
                    const shuffled = weightedShuffleVehicles();
                    for (let i = 0; i < horseCount; i++) {
                        gameState.selectedVehicleTypes[i] = shuffled[i % shuffled.length];
                    }
                    console.log(`[방 생성] selectedVehicleTypes 미리 설정:`, gameState.selectedVehicleTypes);
                }
            }
        }

        // 방 생성 성공 알림
        const roomCreatedData = {
            roomId,
            roomName: finalRoomName,
            serverId: room.serverId || null,
            serverName: room.serverName || null,
            shortcode: room.shortcode || null,  // 자유플레이 방의 다이렉트 링크 코드
            userName: trimmedUserName, // 호스트 이름 추가
            isHost: true, // 방 생성자는 항상 호스트
            readyUsers: gameState.readyUsers || [], // 준비 목록 전송
            isReady: gameState.readyUsers.includes(trimmedUserName), // 호스트가 준비 목록에 있는지 확인
            isPrivate: isPrivateRoom,
            password: isPrivateRoom ? roomPassword : '', // 비공개 방일 때만 비밀번호 전달
            gameType: validGameType, // 게임 타입 전달
            createdAt: room.createdAt, // 방 생성 시간 추가
            expiryHours: validExpiryHours, // 방 유지 시간 추가
            blockIPPerUser: validBlockIPPerUser, // IP 차단 옵션 추가
            turboAnimation: validTurboAnimation, // 터보 애니메이션 옵션 추가
            gameRules: gameState.gameRules, // 게임 룰 추가
            chatHistory: gameState.chatHistory || [], // 채팅 기록 전송
            everPlayedUsers: gameState.everPlayedUsers || [], // 누적 참여자 목록
            userColors: gameState.userColors || {}, // 사용자 색상 정보
            gameState: {
                // 순환 참조 방지를 위해 필요한 속성만 명시적으로 전송
                users: gameState.users.map(u => ({ id: u.id, name: u.name, isHost: u.isHost })),
                isGameActive: gameState.isGameActive || false,
                isOrderActive: gameState.isOrderActive || false,
                history: gameState.history || [],
                rolledUsers: gameState.rolledUsers || [],
                gamePlayers: gameState.gamePlayers || [],
                everPlayedUsers: gameState.everPlayedUsers || [],
                readyUsers: gameState.readyUsers || [],
                userOrders: gameState.userOrders || {},
                gameRules: gameState.gameRules || '',
                frequentMenus: gameState.frequentMenus || [],
                userColors: gameState.userColors || {},
                // 경마 게임 상태
                availableHorses: gameState.availableHorses || [],
                // 방 생성 시 호스트 본인 선택만 (일관성)
                userHorseBets: gameState.userHorseBets[userName.trim()] !== undefined
                    ? { [userName.trim()]: gameState.userHorseBets[userName.trim()] }
                    : {},
                horseRaceMode: gameState.horseRaceMode || 'last',
                isHorseRaceActive: gameState.isHorseRaceActive || false,
                selectedVehicleTypes: gameState.selectedVehicleTypes || null,
                horseRaceHistory: gameState.horseRaceHistory || [],
                horseRankings: gameState.horseRankings || [],
                trackLength: gameState.trackLength || 'medium',
                // 추가 정보
                // 예약 시작 복원 — 방 안 전원에게(방장만이 아니라) 걸려 있는 예약을 보여줘야 한다.
                // 파생값이라 저장하지 않고 매번 만든다 — scheduledStartAt과 표기가 어긋날 일이 없다.
                scheduledStartAt: gameState.scheduledStartAt || null,
                scheduledStartLabel: gameState.scheduledStartAt ? formatWallClock(gameState.scheduledStartAt) : null,
                hasRolled: false,
                myResult: null
            }
        };
        socket.emit('roomCreated', roomCreatedData);

        // React 경마 앱 등: roomJoined만 구독하므로 생성자에게도 roomJoined 전송 (방 입장 화면 전환)
        socket.emit('roomJoined', {
            roomId,
            roomName: room.roomName,
            serverId: room.serverId || null,
            serverName: room.serverName || null,
            shortcode: room.shortcode || null,
            userName: trimmedUserName,
            isHost: true,
            hasRolled: false,
            myResult: null,
            isGameActive: gameState.isGameActive || false,
            isOrderActive: gameState.isOrderActive || false,
            isGamePlayer: false,
            readyUsers: gameState.readyUsers || [],
            isReady: true,
            isPrivate: isPrivateRoom,
            password: isPrivateRoom ? roomPassword : '',
            gameType: validGameType,
            createdAt: room.createdAt,
            expiryHours: validExpiryHours,
            blockIPPerUser: validBlockIPPerUser,
            turboAnimation: validTurboAnimation,
            diceSettings: gameState.userDiceSettings[trimmedUserName],
            myOrder: gameState.userOrders[trimmedUserName] || '',
            gameRules: gameState.gameRules || '',
            frequentMenus: gameState.frequentMenus || [],
            chatHistory: gameState.chatHistory || [],
            everPlayedUsers: gameState.everPlayedUsers || [],
            userColors: gameState.userColors || {},
            gameState: {
                users: gameState.users.map(u => ({ id: u.id, name: u.name, isHost: u.isHost })),
                isGameActive: gameState.isGameActive || false,
                isOrderActive: gameState.isOrderActive || false,
                history: gameState.history || [],
                rolledUsers: gameState.rolledUsers || [],
                gamePlayers: gameState.gamePlayers || [],
                everPlayedUsers: gameState.everPlayedUsers || [],
                readyUsers: gameState.readyUsers || [],
                userOrders: gameState.userOrders || {},
                gameRules: gameState.gameRules || '',
                frequentMenus: gameState.frequentMenus || [],
                userColors: gameState.userColors || {},
                availableHorses: gameState.availableHorses || [],
                userHorseBets: gameState.userHorseBets[trimmedUserName] !== undefined
                    ? { [trimmedUserName]: gameState.userHorseBets[trimmedUserName] }
                    : {},
                horseRaceMode: gameState.horseRaceMode || 'last',
                isHorseRaceActive: gameState.isHorseRaceActive || false,
                selectedVehicleTypes: gameState.selectedVehicleTypes || null,
                horseRaceHistory: gameState.horseRaceHistory || [],
                horseRankings: gameState.horseRankings || [],
                trackLength: gameState.trackLength || 'medium',
                // 예약 시작 복원 — 방 안 전원에게(방장만이 아니라) 걸려 있는 예약을 보여줘야 한다.
                // 파생값이라 저장하지 않고 매번 만든다 — scheduledStartAt과 표기가 어긋날 일이 없다.
                scheduledStartAt: gameState.scheduledStartAt || null,
                scheduledStartLabel: gameState.scheduledStartAt ? formatWallClock(gameState.scheduledStartAt) : null,
                hasRolled: false,
                myResult: null
            }
        });

        // 경마 게임인 경우 방 생성 시 말 선택 UI 표시 (호스트 1명만 있어도 표시)
        if (validGameType === 'horse-race' && !gameState.isHorseRaceActive) {
            const players = gameState.users.map(u => u.name);
            if (players.length >= 1 && gameState.availableHorses && gameState.availableHorses.length > 0) {
                // 호스트에게 말 선택 UI 표시 (본인 선택만)
                const hostBets = {};
                if (gameState.userHorseBets[userName.trim()] !== undefined) {
                    hostBets[userName.trim()] = gameState.userHorseBets[userName.trim()];
                }
                const canSelectDuplicate = true;  // 항상 중복 선택 허용
                const trackMeters = trackMetersFromConfig;
                const currentTrackLen = gameState.trackLength || 'medium';
                socket.emit('horseSelectionReady', {
                    availableHorses: gameState.availableHorses,
                    participants: players,
                    players: players, // 하위 호환성
                    userHorseBets: hostBets,  // 본인 선택만 (뭘 선택했는지 숨김)
                    selectedUsers: Object.keys(gameState.userHorseBets),  // 전체 선택자 (누가 선택했는지는 공개)
                    selectedHorseIndices: [],  // 어떤 말 선택했는지는 숨김
                    canSelectDuplicate: canSelectDuplicate,
                    horseRaceMode: gameState.horseRaceMode || 'last',
                    raceRound: gameState.raceRound || 1,
                    selectedVehicleTypes: gameState.selectedVehicleTypes,
                    trackLength: currentTrackLen,
                    trackDistanceMeters: trackMeters[currentTrackLen] || 700,
                    trackPresets: trackMeters
                });
            }
        }

        // 배지 캐시 초기화 (비공개 서버인 경우)
        if (room.serverId) {
            try {
                room.userBadges = await getTop3Badges(room.serverId);
            } catch (e) {}
        }

        console.log(`방 생성: ${finalRoomName} (${roomId}) by ${userName.trim()}`);

        // 같은 방의 다른 사용자들에게 업데이트
        io.to(roomId).emit('updateUsers', gameState.users);
        io.to(roomId).emit('updateOrders', gameState.userOrders);
        io.to(roomId).emit('readyUsersUpdated', gameState.readyUsers);

        // 사다리타기 방 생성: 입장 즉시 base + winSlot + 현재 픽/공개 막대기를 broadcast해 픽 화면이 바로 보이게.
        // emitLadderRungsUpdated가 phase=idle이면 base/winSlot(ensureBaseRungs) 생성 + 픽/막대기/public set을 전파한다.
        if (room.gameType === 'ladder' && gameState.ladder && gameState.ladder.phase === 'idle') {
            if (ctx.emitLadderRungsUpdated) ctx.emitLadderRungsUpdated(room, gameState);
        }

        // 모든 클라이언트에게 방 목록 업데이트
        updateRoomsList();
    });

    // 방 입장
    socket.on('joinRoom', async (data) => {
        if (!checkRateLimit()) return;

        const { roomId, userName, isHost, password, deviceId } = data || {};

        if (!roomId || !userName || typeof userName !== 'string' || userName.trim().length === 0) {
            socket.emit('roomError', '올바른 정보를 입력해주세요!');
            return;
        }

        if (isReservedName(userName.trim())) {
            socket.emit('roomError', '사용할 수 없는 이름이에요. 다른 이름을 입력해주세요!');
            return;
        }

        if (!rooms[roomId]) {
            socket.emit('roomError', '존재하지 않는 방입니다!');
            return;
        }

        const room = rooms[roomId];
        const gameState = room.gameState;

        // 서버 격리: 방의 소속 서버를 기준으로 판정한다.
        // socket.serverId는 setServerId의 async 멤버십 검증이 끝나야 채워진다. 다이렉트 링크
        // 진입이나 재접속처럼 setServerId와 joinRoom이 붙어서 오면 여기 도달 시점에 아직
        // 비어 있을 수 있어, 그 값만 믿고 튕기면 정상 멤버가 자기 서버 방에서 거부된다.
        // 서버 방은 아래 DB 멤버십 검증이 권위 있는 게이트이므로 그것으로 판정하고,
        // 통과하면 소켓 소속을 방 기준으로 확정한다 (방 목록 필터가 같은 값을 쓴다).
        const userServerId = socket.serverId || null;
        const roomServerId = room.serverId || null;

        if (roomServerId) {
            // 2026-05-17 보안 패치: 서버 방은 멤버 승인 재검증 (방어적 layering).
            // setServerId가 userName 없이 호출된 약한 신뢰 케이스를 여기서 최종 차단.
            try {
                const member = await checkMember(roomServerId, userName.trim());
                if (!member || !member.is_approved) {
                    socket.emit('roomError', '서버 멤버십이 필요합니다.');
                    socket.serverId = null;
                    return;
                }
            } catch (e) {
                console.warn('[joinRoom] 멤버 확인 실패:', e.message);
                socket.emit('roomError', '서버 확인 중 오류가 발생했습니다.');
                return;
            }
            socket.serverId = roomServerId;
            socket.join(`server:${roomServerId}`);
        } else if (userServerId) {
            // 서버 소속 소켓은 자유플레이 방에 들어갈 수 없다 (기존 격리 규칙 유지)
            socket.emit('roomError', '다른 서버의 방에는 입장할 수 없습니다.');
            return;
        }

        // 비공개 방 비밀번호 확인
        if (room.isPrivate) {
            const providedPassword = password || '';
            if (providedPassword !== room.password) {
                socket.emit('roomError', '비밀번호가 일치하지 않습니다!');
                return;
            }
        }

        // 최대 접속자 수 제한
        const MAX_USERS = 50;
        if (gameState.users.length >= MAX_USERS) {
            socket.emit('roomError', '방이 가득 찼습니다!');
            return;
        }

        // 호스트 중복 체크 및 빈 방 처리
        const requestIsHost = isHost || false;

        // 방에 사용자가 없으면 첫 입장자를 자동으로 방장으로 설정
        const isEmptyRoom = gameState.users.length === 0;
        const finalIsHost = isEmptyRoom ? true : requestIsHost;

        if (finalIsHost && gameState.users.some(user => user.isHost === true)) {
            socket.emit('roomError', '이미 호스트가 있습니다! 일반 사용자로 입장해주세요.');
            return;
        }

        // grace period 진행 중이면 취소 (재입장으로 간주)
        if (room._graceTimer) {
            clearTimeout(room._graceTimer);
            delete room._graceTimer;
            console.log(`방 grace period 취소: ${room.roomName} (${roomId}) - 유저 재입장`);
        }

        // 기존 방에서 나가기
        if (socket.currentRoomId) {
            await leaveRoom(socket);
        }

        // 같은 이름의 사용자가 이미 있는지 확인
        let finalUserName = userName.trim();
        const existingUser = gameState.users.find(u => u.name === finalUserName);

        // 중복 이름 체크 (재연결이 아닌 경우)
        if (existingUser) {
            // 방의 모든 socket 확인
            const socketsInRoom = await io.in(roomId).fetchSockets();

            // 같은 이름을 가진 사용자가 이미 연결되어 있는지 확인
            // s.id !== socket.id: connectionStateRecovery로 같은 id를 가진 현재 소켓 자기 자신 제외
            const connectedUserWithSameName = socketsInRoom.find(s =>
                s.id !== socket.id && (s.userName === finalUserName || s.id === existingUser.id) && s.connected
            );

            // 같은 이름의 라이브 접속이 있으면: 그 접속을 끊고 이번 접속이 슬롯을 인계한다 (최신 접속 우선).
            // 같은 탭 새로고침은 조용히, 다른 탭/기기 인계는 안내 이벤트 전송.
            if (connectedUserWithSameName) {
                const tabId = data.tabId || null;
                const isSameTab = tabId && connectedUserWithSameName.tabId && connectedUserWithSameName.tabId === tabId;
                if (!isSameTab) {
                    connectedUserWithSameName.emit('sessionTakenOver', '다른 곳에서 접속하여 연결이 종료되었습니다.');
                }
                console.log(`[중복 접속 인계] 구 소켓 종료: ${connectedUserWithSameName.id} → ${socket.id} (${finalUserName}, 방: ${roomId}, sameTab=${!!isSameTab}, oldTab=${connectedUserWithSameName.tabId || '?'}, newTab=${tabId || '?'})`);
                // emit 전달 보장을 위해 약간의 지연 후 disconnect (라이브 옛 탭이 이벤트 수신 후 스스로 리다이렉트할 시간).
                const oldSocket = connectedUserWithSameName;
                setTimeout(() => { try { oldSocket.disconnect(true); } catch (e) {} }, 1000);
            }

            // 슬롯 인계: 기존 사용자 엔트리를 이번 소켓으로 재바인딩 (재연결과 동일 경로).
            // ⚠️ 불변조건: 이 id 재할당은 옛 소켓 disconnect 콜백(socket/chat.js)이 돌기 전, 그리고
            //    아래 어떤 await보다도 먼저 동기 수행돼야 슬롯이 보존된다. (옛 socket.id로 못 찾게 함)
            existingUser.id = socket.id;
            if (socket.authedUserId) existingUser.authedUserId = socket.authedUserId; // 재연결 시 적립 매핑 갱신
            const user = existingUser;
            console.log(`사용자 ${userName.trim()}이(가) 방 ${roomId}에 재연결했습니다.`);

            // 새 방 입장
            socket.currentRoomId = roomId;
            socket.userName = userName.trim();
            socket.isHost = user.isHost;
            socket.deviceId = deviceId || null;
            socket.tabId = data.tabId || null;

            // 호스트 ID도 업데이트
            if (user.isHost) {
                room.hostId = socket.id;
            }

            socket.join(roomId);

            // 비공개 서버: 본인 디폴트 주문을 DB에서 1건 로드 → gameState 캐시 (재연결 분기)
            // def = { menuText, mode } | null. DB 결과로 무조건 동기화(set 또는 delete) — stale 캐시 방지
            if (room.serverId) {
                try {
                    const def = await getDefaultOrder(room.serverId, userName.trim());
                    if (def) gameState.userDefaultOrders[userName.trim()] = def;
                    else delete gameState.userDefaultOrders[userName.trim()];
                } catch (e) {
                    console.warn('디폴트 주문 캐시 로드 실패:', e.message);
                }
            }

            // 재접속 시 이미 굴렸는지 확인
            const hasRolled = gameState.rolledUsers.includes(userName.trim());
            const myResult = gameState.history.find(r => r.user === userName.trim());

            // 입장 성공 응답
            socket.emit('roomJoined', {
                roomId,
                roomName: room.roomName,
                serverId: room.serverId || null,
                serverName: room.serverName || null,
                shortcode: room.shortcode || null,
                userName: userName.trim(),
                isHost: user.isHost,
                hasRolled: hasRolled,
                myResult: myResult,
                isGameActive: gameState.isGameActive,
                isOrderActive: gameState.isOrderActive,
                isGamePlayer: gameState.gamePlayers.includes(userName.trim()),
                readyUsers: gameState.readyUsers,
                isReady: gameState.readyUsers.includes(userName.trim()),
                isPrivate: room.isPrivate,
                password: room.isPrivate ? room.password : '',
                gameType: room.gameType || 'dice',
                createdAt: room.createdAt, // 방 생성 시간 추가
                expiryHours: room.expiryHours || 1, // 방 유지 시간 추가
                blockIPPerUser: room.blockIPPerUser || false, // IP 차단 옵션 추가
                turboAnimation: room.turboAnimation !== false, // 터보 애니메이션 옵션 추가
                diceSettings: gameState.userDiceSettings[userName.trim()],
                myOrder: gameState.userOrders[userName.trim()] || '',
                gameRules: gameState.gameRules,
                frequentMenus: gameState.frequentMenus,
                chatHistory: gameState.chatHistory || [], // 채팅 기록 전송
                everPlayedUsers: gameState.everPlayedUsers || [], // 누적 참여자 목록
                userColors: gameState.userColors || {}, // 사용자 색상 정보
                gameState: {
                    // 순환 참조 방지를 위해 필요한 속성만 명시적으로 전송
                    users: gameState.users.map(u => ({ id: u.id, name: u.name, isHost: u.isHost })),
                    isGameActive: gameState.isGameActive || false,
                    isOrderActive: gameState.isOrderActive || false,
                    history: gameState.history || [],
                    rolledUsers: gameState.rolledUsers || [],
                    gamePlayers: gameState.gamePlayers || [],
                    everPlayedUsers: gameState.everPlayedUsers || [],
                    readyUsers: gameState.readyUsers || [],
                    userOrders: gameState.userOrders || {},
                    gameRules: gameState.gameRules || '',
                    frequentMenus: gameState.frequentMenus || [],
                    userColors: gameState.userColors || {},
                    // 경마 게임 상태
                    availableHorses: gameState.availableHorses || [],
                    // 경기 중이면 전체 공개, 아니면 본인 선택만
                    userHorseBets: gameState.isHorseRaceActive
                        ? (gameState.userHorseBets || {})
                        : (gameState.userHorseBets[userName.trim()] !== undefined
                            ? { [userName.trim()]: gameState.userHorseBets[userName.trim()] }
                            : {}),
                    horseRaceMode: gameState.horseRaceMode || 'last',
                    isHorseRaceActive: gameState.isHorseRaceActive || false,
                    selectedVehicleTypes: gameState.selectedVehicleTypes || null,
                    horseRaceHistory: gameState.horseRaceHistory || [],
                    horseRankings: gameState.horseRankings || [],
                    trackLength: gameState.trackLength || 'medium',
                    // N등 투표 / 룰렛 결과 (재접속 동기화)
                    userRankVotes: gameState.userRankVotes || {},
                    targetRank: gameState.targetRank || null,
                    // 추가 정보
                    // 예약 시작 복원 — 방 안 전원에게(방장만이 아니라) 걸려 있는 예약을 보여줘야 한다.
                    // 파생값이라 저장하지 않고 매번 만든다 — scheduledStartAt과 표기가 어긋날 일이 없다.
                    scheduledStartAt: gameState.scheduledStartAt || null,
                    scheduledStartLabel: gameState.scheduledStartAt ? formatWallClock(gameState.scheduledStartAt) : null,
                    hasRolled: gameState.rolledUsers.includes(userName.trim()),
                    myResult: myResult
                }
            });

            // 경마 게임인 경우 방 입장 시 말 선택 UI 표시
            if (room.gameType === 'horse-race' && !gameState.isHorseRaceActive) {
                const players = gameState.users.map(u => u.name);
                if (players.length >= 1) {
                    // 말 수 결정 (이미 있으면 유지, 4~6마리 랜덤)
                    if (!gameState.availableHorses || gameState.availableHorses.length === 0) {
                        let horseCount = HORSE_COUNT_MIN + Math.floor(Math.random() * (HORSE_COUNT_MAX - HORSE_COUNT_MIN + 1));
                        gameState.availableHorses = Array.from({ length: horseCount }, (_, i) => i);
                    }

                    // 탈것 타입이 아직 설정되지 않았으면 랜덤으로 설정 (방 입장 시)
                    if (!gameState.selectedVehicleTypes || gameState.selectedVehicleTypes.length === 0) {
                        gameState.selectedVehicleTypes = [];
                        const shuffled = weightedShuffleVehicles();
                        for (let i = 0; i < gameState.availableHorses.length; i++) {
                            gameState.selectedVehicleTypes[i] = shuffled[i % shuffled.length];
                        }
                        console.log(`[방 입장] selectedVehicleTypes 설정:`, gameState.selectedVehicleTypes);
                    }

                    // 재접속한 사용자에게만 말 선택 UI 표시 (본인 선택만)
                    const canSelectDuplicate = true;  // 항상 중복 선택 허용
                    const myHorseBets = {};
                    if (gameState.userHorseBets[userName.trim()] !== undefined) {
                        myHorseBets[userName.trim()] = gameState.userHorseBets[userName.trim()];
                    }
                    const trackMeters = trackMetersFromConfig;
                    const currentTrackLen = gameState.trackLength || 'medium';
                    socket.emit('horseSelectionReady', {
                        availableHorses: gameState.availableHorses,
                        participants: players,
                        players: players, // 하위 호환성
                        userHorseBets: myHorseBets,  // 본인 선택만 (뭘 선택했는지 숨김)
                        selectedUsers: Object.keys(gameState.userHorseBets),  // 전체 선택자 (누가 선택했는지는 공개)
                        selectedHorseIndices: [],  // 어떤 말 선택했는지는 숨김 (3-2-1 때 공개)
                        canSelectDuplicate: canSelectDuplicate,
                        horseRaceMode: gameState.horseRaceMode || 'last',
                        raceRound: gameState.raceRound || 1,
                        selectedVehicleTypes: gameState.selectedVehicleTypes,
                        trackLength: currentTrackLen,
                        trackDistanceMeters: trackMeters[currentTrackLen] || 700,
                        trackPresets: trackMeters
                    });
                }
            }

            // 같은 방의 다른 사용자들에게 업데이트
            io.to(roomId).emit('updateUsers', gameState.users);
            io.to(roomId).emit('updateOrders', gameState.userOrders);
            io.to(roomId).emit('readyUsersUpdated', gameState.readyUsers);

            // 사다리타기 빌드(대기) 재연결 복원: 새로고침 재입장은 이 분기(슬롯 인계)로 온다 — 일반 입장 분기와 짝.
            // emitLadderRungsUpdated가 winSlot/base/픽/public set 브로드캐스트 + 본인 private 막대기 개인 emit까지 수행 (server-only 미포함).
            if (room.gameType === 'ladder' && gameState.ladder && gameState.ladder.phase === 'idle') {
                if (ctx.emitLadderRungsUpdated) ctx.emitLadderRungsUpdated(room, gameState);
            }

            console.log(`${userName.trim()}이(가) 방 ${room.roomName} (${roomId})에 재연결`);
            return;
        }

        // 새 사용자 추가 전 라이브 중복 재확인 (fetchSockets 전파 지연 대비) — _1 대신 인계(최신 우선)
        const socketsInRoom = await io.in(roomId).fetchSockets();
        const alreadyConnectedWithSameName = socketsInRoom.find(s =>
            s.id !== socket.id && s.userName === finalUserName && s.connected
        );
        if (alreadyConnectedWithSameName) {
            const tabId = data.tabId || null;
            const isSameTab = tabId && alreadyConnectedWithSameName.tabId && alreadyConnectedWithSameName.tabId === tabId;
            if (!isSameTab) {
                alreadyConnectedWithSameName.emit('sessionTakenOver', '다른 곳에서 접속하여 연결이 종료되었습니다.');
            }
            console.log(`[중복 접속 인계 재확인] 구 소켓 종료: ${alreadyConnectedWithSameName.id} (${finalUserName}, 방: ${roomId}, oldTab=${alreadyConnectedWithSameName.tabId || '?'}, newTab=${tabId || '?'})`);
            const oldSocket = alreadyConnectedWithSameName;
            setTimeout(() => { try { oldSocket.disconnect(true); } catch (e) {} }, 1000);
        }

        // IP 차단 옵션이 활성화된 경우에만 같은 IP에서 이미 입장한 사용자가 있는지 확인
        if (room.blockIPPerUser) {
            // deviceId 저장
            socket.deviceId = deviceId || null;

            // 모든 소켓을 확인하여 같은 IP/deviceId를 가진 사용자 찾기 (같은 방뿐만 아니라 모든 방)
            const allSockets = await io.fetchSockets();
            const sameIPOrDeviceSockets = allSockets.filter(s => {
                if (s.id === socket.id) return false; // 자기 자신 제외
                if (!s.connected) return false; // 연결되지 않은 소켓 제외

                // IP가 같고 deviceId도 같은 경우만 동일 사용자로 판단
                if (s.clientIP === socket.clientIP) {
                    if (deviceId && s.deviceId) {
                        return s.deviceId === deviceId;
                    }
                    return false;
                }
                return false;
            });

            if (sameIPOrDeviceSockets.length > 0) {
                const existingSocket = sameIPOrDeviceSockets[0];
                const existingRoomId = existingSocket.currentRoomId;
                const existingUserName = existingSocket.userName || '알 수 없음';

                console.log(`[IP 체크] 방 입장 차단: IP=${socket.clientIP}, deviceId=${deviceId || '없음'}, 기존 사용자=${existingUserName}, 기존 방=${existingRoomId}, 입장하려는 방=${roomId}`);

                // 같은 방에 있는 경우
                if (existingRoomId === roomId) {
                    socket.emit('roomError', `IP당 하나의 아이디만 입장 허용됩니다. 지금 당신은 "${existingUserName}" 아이디로 로그인되어 있습니다.`);
                    return;
                }

                // 다른 방에 있는 경우
                if (existingRoomId && rooms[existingRoomId]) {
                    socket.emit('roomError', `IP당 하나의 아이디만 입장 허용됩니다. 현재 "${existingUserName}" 아이디로 "${rooms[existingRoomId].roomName}" 방에 입장되어 있습니다.`);
                    return;
                }
            }
        } else {
            // IP 차단 옵션이 비활성화되어 있어도 deviceId는 저장
            socket.deviceId = deviceId || null;
        }
        // tabId 저장 (새로고침 재연결 판별용)
        socket.tabId = data.tabId || null;

        // 새 사용자 추가 (중복 시 변경된 이름 사용)
        const user = {
            id: socket.id,
            name: finalUserName,
            isHost: finalIsHost,
            joinTime: new Date(),
            authedUserId: socket.authedUserId || null // 코인 적립 매핑용 (인증 계정만)
        };
        gameState.users.push(user);

        // 새 방 입장
        socket.currentRoomId = roomId;
        socket.userName = finalUserName;
        socket.isHost = user.isHost;

        // 호스트 ID와 이름 업데이트
        if (user.isHost) {
            room.hostId = socket.id;
            room.hostName = finalUserName;
        }

        if (!gameState.userDiceSettings[finalUserName]) {
            gameState.userDiceSettings[finalUserName] = { max: 100 };
        }

        if (!gameState.userOrders[finalUserName]) {
            gameState.userOrders[finalUserName] = '';
        }

        // 비공개 서버: 본인 디폴트 주문을 DB에서 1건 로드 → gameState 캐시
        // def = { menuText, mode } | null. DB 결과로 무조건 동기화(set 또는 delete) — stale 캐시 방지
        if (room.serverId) {
            try {
                const def = await getDefaultOrder(room.serverId, finalUserName);
                if (def) gameState.userDefaultOrders[finalUserName] = def;
                else delete gameState.userDefaultOrders[finalUserName];
            } catch (e) {
                console.warn('디폴트 주문 캐시 로드 실패:', e.message);
            }
        }

        // 방 입장 시 자동으로 준비 상태 추가 (게임 진행 중이 아닐 때만)
        if (!gameState.isGameActive && !gameState.readyUsers.includes(finalUserName)) {
            gameState.readyUsers.push(finalUserName);
        }

        socket.join(roomId);

        // 방 입장 시 방문자 통계 기록 (오늘 방문자 = 방에 들어온 사람)
        recordVisitor(socket.clientIP, 'joinRoom', socket.id);
        io.emit('visitorStats', getVisitorStats());

        // 재접속 시 이미 굴렸는지 확인
        const hasRolled = gameState.rolledUsers.includes(finalUserName);
        const myResult = gameState.history.find(r => r.user === finalUserName);

        // 입장 성공 응답 (중복 시 변경된 이름 전달)
        socket.emit('roomJoined', {
            roomId,
            roomName: room.roomName,
            serverId: room.serverId || null,
            serverName: room.serverName || null,
            shortcode: room.shortcode || null,
            userName: finalUserName, // 중복 시 변경된 이름 전달
            isHost: finalIsHost,
            hasRolled: hasRolled,
            myResult: myResult,
            isGameActive: gameState.isGameActive,
            isOrderActive: gameState.isOrderActive,
            isGamePlayer: gameState.gamePlayers.includes(finalUserName),
            readyUsers: gameState.readyUsers,
            isReady: true, // 방 입장 시 자동으로 준비 상태
            isPrivate: room.isPrivate,
            password: room.isPrivate ? room.password : '', // 비공개 방일 때만 비밀번호 전달
            gameType: room.gameType || 'dice', // 게임 타입 전달
            createdAt: room.createdAt, // 방 생성 시간 추가
            expiryHours: room.expiryHours || 3, // 방 유지 시간 추가
            blockIPPerUser: room.blockIPPerUser || false, // IP 차단 옵션 추가
            turboAnimation: room.turboAnimation !== false, // 터보 애니메이션 옵션 추가
            diceSettings: gameState.userDiceSettings[finalUserName],
            myOrder: gameState.userOrders[finalUserName] || '',
            gameRules: gameState.gameRules,
            frequentMenus: gameState.frequentMenus,
            chatHistory: gameState.chatHistory || [], // 채팅 기록 전송
            everPlayedUsers: gameState.everPlayedUsers || [], // 누적 참여자 목록
            userColors: gameState.userColors || {}, // 사용자 색상 정보
            gameState: {
                // 순환 참조 방지를 위해 필요한 속성만 명시적으로 전송
                users: gameState.users.map(u => ({ id: u.id, name: u.name, isHost: u.isHost })),
                isGameActive: gameState.isGameActive || false,
                isOrderActive: gameState.isOrderActive || false,
                history: gameState.history || [],
                rolledUsers: gameState.rolledUsers || [],
                gamePlayers: gameState.gamePlayers || [],
                everPlayedUsers: gameState.everPlayedUsers || [],
                readyUsers: gameState.readyUsers || [],
                userOrders: gameState.userOrders || {},
                gameRules: gameState.gameRules || '',
                frequentMenus: gameState.frequentMenus || [],
                userColors: gameState.userColors || {},
                // 경마 게임 상태
                availableHorses: gameState.availableHorses || [],
                // 경기 중이면 전체 공개, 아니면 본인 선택만
                userHorseBets: gameState.isHorseRaceActive
                    ? (gameState.userHorseBets || {})
                    : (gameState.userHorseBets[finalUserName] !== undefined
                        ? { [finalUserName]: gameState.userHorseBets[finalUserName] }
                        : {}),
                horseRaceMode: gameState.horseRaceMode || 'last',
                isHorseRaceActive: gameState.isHorseRaceActive || false,
                selectedVehicleTypes: gameState.selectedVehicleTypes || null,
                horseRaceHistory: gameState.horseRaceHistory || [],
                horseRankings: gameState.horseRankings || [],
                trackLength: gameState.trackLength || 'medium',
                // N등 투표 / 룰렛 결과 (신규 입장자 동기화)
                userRankVotes: gameState.userRankVotes || {},
                targetRank: gameState.targetRank || null,
                // 추가 정보
                // 예약 시작 복원 — 방 안 전원에게(방장만이 아니라) 걸려 있는 예약을 보여줘야 한다.
                // 파생값이라 저장하지 않고 매번 만든다 — scheduledStartAt과 표기가 어긋날 일이 없다.
                scheduledStartAt: gameState.scheduledStartAt || null,
                scheduledStartLabel: gameState.scheduledStartAt ? formatWallClock(gameState.scheduledStartAt) : null,
                hasRolled: gameState.rolledUsers.includes(finalUserName),
                myResult: myResult
            }
        });

        // 경마 게임인 경우 새 사용자 입장 시에도 말 선택 UI 표시
        if (room.gameType === 'horse-race' && !gameState.isHorseRaceActive) {
            const players = gameState.users.map(u => u.name);
            if (players.length >= 1) {
                // 말 수 결정 (이미 있으면 유지, 4~6마리 랜덤)
                if (!gameState.availableHorses || gameState.availableHorses.length === 0) {
                    let horseCount = HORSE_COUNT_MIN + Math.floor(Math.random() * (HORSE_COUNT_MAX - HORSE_COUNT_MIN + 1));
                    gameState.availableHorses = Array.from({ length: horseCount }, (_, i) => i);
                }

                // 탈것 타입이 아직 설정되지 않았으면 랜덤으로 설정
                if (!gameState.selectedVehicleTypes || gameState.selectedVehicleTypes.length === 0) {
                    gameState.selectedVehicleTypes = [];
                    const shuffled = weightedShuffleVehicles();
                    for (let i = 0; i < gameState.availableHorses.length; i++) {
                        gameState.selectedVehicleTypes[i] = shuffled[i % shuffled.length];
                    }
                    console.log(`[새 사용자 입장] selectedVehicleTypes 설정:`, gameState.selectedVehicleTypes);
                }

                // 선택된 말 인덱스 목록과 중복 선택 가능 여부 계산
                const selectedHorseIndices = Object.values(gameState.userHorseBets);
                const canSelectDuplicate = true;  // 항상 중복 선택 허용

                // 새로 입장한 사용자에게 말 선택 UI 표시
                // 트랙 프리셋 (horse.js와 동일)
                const trackMeters = trackMetersFromConfig;
                const currentTrackLen = gameState.trackLength || 'medium';
                socket.emit('horseSelectionReady', {
                    availableHorses: gameState.availableHorses,
                    participants: players,
                    players: players,
                    userHorseBets: {},  // 새 사용자는 본인 선택 없음
                    selectedUsers: Object.keys(gameState.userHorseBets),  // 전체 선택자 (누가 선택했는지는 공개)
                    selectedHorseIndices: [],  // 어떤 말 선택했는지는 숨김
                    canSelectDuplicate: canSelectDuplicate,
                    horseRaceMode: gameState.horseRaceMode || 'last',
                    raceRound: gameState.raceRound || 1,
                    selectedVehicleTypes: gameState.selectedVehicleTypes,
                    trackLength: currentTrackLen,
                    trackDistanceMeters: trackMeters[currentTrackLen] || 700,
                    trackPresets: trackMeters
                });
                console.log(`[새 사용자 입장] ${finalUserName}에게 horseSelectionReady 전송, canSelectDuplicate: ${canSelectDuplicate}`);

                // 기존 사용자들에게 canSelectDuplicate 업데이트 (사람수 변경됨)
                gameState.users.forEach(u => {
                    if (u.id !== socket.id) {
                        const myBets = {};
                        if (gameState.userHorseBets[u.name] !== undefined) {
                            myBets[u.name] = gameState.userHorseBets[u.name];
                        }
                        io.to(u.id).emit('horseSelectionUpdated', {
                            userHorseBets: myBets,
                            selectedUsers: Object.keys(gameState.userHorseBets),  // 전체 선택자 (누가 선택했는지는 공개)
                            selectedHorseIndices: [],  // 어떤 말 선택했는지는 숨김
                            canSelectDuplicate: canSelectDuplicate
                        });
                    }
                });
            }
        }

        // 같은 방의 다른 사용자들에게 업데이트
        io.to(roomId).emit('updateUsers', gameState.users);
        io.to(roomId).emit('updateOrders', gameState.userOrders);
        io.to(roomId).emit('readyUsersUpdated', gameState.readyUsers);

        // 사다리타기 빌드(대기) 재진입: 픽/public 막대기/winSlot/base + 본인 private 막대기(개인 emit) 복원 (server-only 정보 미포함).
        // emitLadderRungsUpdated가 public set 브로드캐스트 + 각자 본인 막대기 개인 emit까지 수행.
        if (room.gameType === 'ladder' && gameState.ladder && gameState.ladder.phase === 'idle') {
            if (ctx.emitLadderRungsUpdated) ctx.emitLadderRungsUpdated(room, gameState);
        }

        console.log(`${finalUserName}이(가) 방 ${room.roomName} (${roomId})에 입장 (자동 준비)`);
    });

    // 방 나가기
    async function leaveRoom(socket) {
        if (!socket.currentRoomId || !rooms[socket.currentRoomId]) {
            return;
        }

        const roomId = socket.currentRoomId;
        const room = rooms[roomId];
        const gameState = room.gameState;

        // 사용자 목록에서 제거
        gameState.users = gameState.users.filter(u => u.id !== socket.id);

        // 🔧 광고 코스메틱 transient 상태 정리 (socket.id 키 — 게스트도 정리)
        if (room.adCosmetics && room.adCosmetics[socket.id]) {
            delete room.adCosmetics[socket.id];
        }

        // 추가 리스트 정리 (준비 중인 사용자, 게임 참여 중인 사용자, 굴린 사용자)
        if (socket.userName) {
            gameState.readyUsers = gameState.readyUsers.filter(name => name !== socket.userName);
            gameState.gamePlayers = gameState.gamePlayers.filter(name => name !== socket.userName);
            gameState.rolledUsers = gameState.rolledUsers.filter(name => name !== socket.userName);

            // 🔧 퇴장한 사용자의 말 선택 정보 삭제
            if (gameState.userHorseBets && gameState.userHorseBets[socket.userName] !== undefined) {
                delete gameState.userHorseBets[socket.userName];
            }

            // 🔧 퇴장한 사용자의 디폴트 주문 캐시 삭제 (다음 입장 시 DB에서 다시 로드)
            if (gameState.userDefaultOrders && gameState.userDefaultOrders[socket.userName] !== undefined) {
                delete gameState.userDefaultOrders[socket.userName];
            }

            // 🔧 퇴장한 사용자의 N등 투표 정보 삭제 + broadcast (다른 유저 화면 동기화)
            if (gameState.userRankVotes && gameState.userRankVotes[socket.userName] !== undefined) {
                delete gameState.userRankVotes[socket.userName];
                io.to(roomId).emit('rankVotesUpdated', {
                    userRankVotes: { ...gameState.userRankVotes },
                    maxRank: (gameState.availableHorses || []).length
                });
            }

            // 🔧 퇴장한 사용자의 다리건너기 색상 베팅 삭제 (v2 오징어게임 방식)
            if (gameState.bridgeCross && gameState.bridgeCross.userColorBets &&
                gameState.bridgeCross.userColorBets[socket.userName] !== undefined) {
                delete gameState.bridgeCross.userColorBets[socket.userName];
            }

            // 🔧 퇴장한 사용자의 사다리타기 빌드 상태 정리 (3경로 중 leaveRoom — C-19, disconnect(chat.js)/ready-cancel(shared.js)와 짝)
            // 빌드(idle)에서만 정리(진행 중 reveal은 손대지 않음). top 선택/막대기/색/public/loserPool 멤버십.
            if (gameState.ladder && gameState.ladder.phase === 'idle') {
                const ld = gameState.ladder;
                let ladderChanged = false;
                if (ld.colorIndex && ld.colorIndex[socket.userName] !== undefined) { delete ld.colorIndex[socket.userName]; ladderChanged = true; }
                if (ld.userTops && ld.userTops[socket.userName] !== undefined) { delete ld.userTops[socket.userName]; ladderChanged = true; }
                if (ld.userRungs && ld.userRungs[socket.userName] !== undefined) { delete ld.userRungs[socket.userName]; ladderChanged = true; }
                if (ld.publicRungByDrawer && ld.publicRungByDrawer[socket.userName] !== undefined) { delete ld.publicRungByDrawer[socket.userName]; }
                if (Array.isArray(ld.loserPool) && ld.loserPool.indexOf(socket.userName) !== -1) {
                    ld.loserPool = ld.loserPool.filter(n => n !== socket.userName); ladderChanged = true;
                }
                if (ladderChanged && ctx.emitLadderRungsUpdated) ctx.emitLadderRungsUpdated(room, gameState);
            }
            // 🔧 퇴장한 사용자의 회전칼날 스킨 선택 삭제 + idle이면 동기화 재emit
            if (gameState.spinArena && gameState.spinArena.skins &&
                gameState.spinArena.skins[socket.userName] !== undefined) {
                delete gameState.spinArena.skins[socket.userName];
                if (gameState.spinArena.phase === 'idle') {
                    io.to(roomId).emit('spin-arena:skinsUpdated', { skins: { ...gameState.spinArena.skins } });
                }
            }
            // 🔧 퇴장한 사용자의 해적룰렛 구멍 선점 해제 + idle/selecting이면 선점 상태 재브로드캐스트
            if (gameState.pirate && gameState.pirate.claims) {
                const pr = gameState.pirate;
                let released = false;
                for (const idx in pr.claims) {
                    if (pr.claims[idx] === socket.userName) { delete pr.claims[idx]; released = true; }
                }
                if (released && (pr.phase === 'idle' || pr.phase === 'selecting')) {
                    io.to(roomId).emit('pirate:claimsUpdated', { claims: { ...pr.claims }, holeCount: pr.holeCount });
                }
            }
            // 퇴장한 사용자의 데구리 방 장착(스킨·풍선) 삭제 — 장착은 그 방에서만 유지(socket/deguri.js deguri:equip), 재입장하면 다시 골라야 한다
            if (gameState.deguri && gameState.deguri.equip) delete gameState.deguri.equip[socket.userName];
            if (gameState.deguri && gameState.deguri.wallets) delete gameState.deguri.wallets[socket.userName];   // 방 지갑(코인·산 스킨)도 함께 소멸 — 1회용
            // 🔧 퇴장한 사용자의 데구리 동물 선택 삭제 + idle이면 동기화 재emit
            if (gameState.deguri && gameState.deguri.picks &&
                gameState.deguri.picks[socket.userName] !== undefined) {
                delete gameState.deguri.picks[socket.userName];
                if (gameState.deguri.phase === 'idle') {
                    io.to(roomId).emit('deguri:stateUpdated', { picks: { ...gameState.deguri.picks }, crowd: gameState.deguri.crowd });
                }
            }
            // 퇴장한 사용자의 데구리 당첨 순위 투표 삭제 (막대가 남지 않게 — 시작 시 집계는 참가자 표만 세므로 결과엔 영향 없음)
            if (gameState.deguri && gameState.deguri.rankVotes &&
                gameState.deguri.rankVotes[socket.userName] !== undefined) {
                delete gameState.deguri.rankVotes[socket.userName];
                if (gameState.deguri.phase !== 'playing') {
                    io.to(roomId).emit('deguri:rankVotesUpdated', { votes: { ...gameState.deguri.rankVotes } });
                }
            }
            // 풍선 타기: 퇴장한 사용자의 동물 선택·투표 삭제 — socket/chat.js disconnect 와 짝(C-19)
            if (gameState.balloon) {
                const bl = gameState.balloon;
                if (bl.picks && bl.picks[socket.userName] !== undefined) {
                    delete bl.picks[socket.userName];
                    if (bl.phase === 'idle') io.to(roomId).emit('balloon:stateUpdated', { picks: { ...bl.picks } });
                }
                if (bl.rankVotes && bl.rankVotes[socket.userName] !== undefined) {
                    delete bl.rankVotes[socket.userName];
                    if (bl.phase !== 'playing') io.to(roomId).emit('balloon:rankVotesUpdated', { votes: { ...bl.rankVotes } });
                }
            }
            // 데리스: 퇴장한 사용자의 동물 선택·투표 삭제 — socket/chat.js disconnect 와 짝(C-19). 고르기는 비밀이라 내용 없이 알리고 클라가 제 몫을 다시 받는다
            if (gameState.derby && ((gameState.derby.picks && gameState.derby.picks[socket.userName] !== undefined) || (gameState.derby.votes && gameState.derby.votes[socket.userName] !== undefined))) {
                delete gameState.derby.picks[socket.userName];
                if (gameState.derby.votes) delete gameState.derby.votes[socket.userName];
                if (gameState.derby.phase !== 'playing') io.to(roomId).emit('derby:stateUpdated', { refresh: true });
            }
            // 0명 leave 후 dead timer 방지는 endScenario 0명 가드(socket/bridge-cross.js)가 차단.
            // 일반 사용자 leaveRoom 시 timeout을 cleanup하면 진행 중 게임이 stuck하므로 손대지 않는다.
        }

        // 호스트가 나가는 경우
        if (socket.isHost) {
            // 남은 사용자가 있으면 새 호스트 지정
            if (gameState.users.length > 0) {
                // 살아있는 socket이 있는 첫 번째 user를 새 호스트로 (stale id 방지: userName fallback)
                const socketsInRoom = await io.in(roomId).fetchSockets();
                let newHost = null;
                let newHostSocket = null;
                for (const candidate of gameState.users) {
                    const sock = socketsInRoom.find(s => s.id === candidate.id)
                              || socketsInRoom.find(s => s.userName === candidate.name);
                    if (sock) { newHost = candidate; newHostSocket = sock; break; }
                }

                if (newHost && newHostSocket) {
                    newHost.id = newHostSocket.id;   // user 레코드 id 보정
                    newHost.isHost = true;
                    newHostSocket.isHost = true;
                    room.hostId = newHostSocket.id;
                    room.hostName = newHost.name;

                    // 새 호스트에게 호스트 권한 알림
                    newHostSocket.emit('hostTransferred', {
                        message: '호스트 권한이 전달되었습니다.',
                        roomName: room.roomName
                    });

                    // 모든 사용자에게 업데이트 전송
                    io.to(roomId).emit('updateUsers', gameState.users);
                    io.to(roomId).emit('hostChanged', {
                        newHostId: newHostSocket.id,
                        newHostName: newHost.name,
                        message: `${socket.userName} 호스트가 나갔습니다. ${newHost.name}님이 새 호스트가 되었습니다.`
                    });

                    // 방 목록 업데이트
                    updateRoomsList();

                    console.log(`호스트 변경: ${room.roomName} (${roomId}) - 새 호스트: ${newHost.name} (${newHostSocket.id})`);
                } else {
                    // 살아있는 socket이 하나도 없음 → 방 삭제
                    console.warn(`[leaveRoom] 새 호스트로 지정할 살아있는 socket 없음, 방 삭제: ${room.roomName}`);
                    io.to(roomId).emit('roomDeleted', { message: '모든 사용자가 방을 떠났습니다.' });
                    socketsInRoom.forEach(s => {
                        s.currentRoomId = null;
                        s.userName = null;
                        s.isHost = false;
                    });
                    deleteRoom(rooms, roomId);
                    updateRoomsList();
                }
            } else {
                // 남은 사용자가 없으면 방 삭제
                // 방 삭제 전에 오늘 날짜의 공식전 기록을 전역 저장소에 저장
                io.to(roomId).emit('roomDeleted', { message: '모든 사용자가 방을 떠났습니다.' });

                // 모든 사용자 연결 해제
                const socketsInRoom = await io.in(roomId).fetchSockets();
                socketsInRoom.forEach(s => {
                    s.currentRoomId = null;
                    s.userName = null;
                    s.isHost = false;
                });

                // 방 삭제
                deleteRoom(rooms, roomId);

                // 방 목록 업데이트
                updateRoomsList();

                console.log(`방 삭제: ${room.roomName} (${roomId}) - 모든 사용자 나감`);
            }
        } else {
            // 일반 사용자는 목록에서만 제거
            // 같은 방의 다른 사용자들에게 업데이트
            io.to(roomId).emit('updateUsers', gameState.users);

            console.log(`${socket.userName}이(가) 방 ${room.roomName} (${roomId})에서 나감`);

            // 남은 사용자가 없으면 방 삭제
            if (gameState.users.length === 0) {
                // 호스트 소켓 찾기
                const socketsInRoom = await io.in(roomId).fetchSockets();
                socketsInRoom.forEach(s => {
                    s.currentRoomId = null;
                    s.userName = null;
                    s.isHost = false;
                });

                // 방 삭제
                deleteRoom(rooms, roomId);

                // 방 목록 업데이트
                updateRoomsList();

                console.log(`방 삭제: ${room.roomName} (${roomId}) - 모든 사용자 나감`);
            }
        }

        // 게임 진행 중인 경우 종료 조건 체크
        if (rooms[roomId] && gameState.isGameActive) {
            checkAndEndGame(gameState, room);
        }

        // 경마 게임에서 사용자 퇴장 시 선택 상태 업데이트 (canSelectDuplicate 갱신)
        if (rooms[roomId] && room.gameType === 'horse-race' && !gameState.isHorseRaceActive) {
            const players = gameState.users.map(u => u.name);
            if (players.length > 0 && gameState.availableHorses && gameState.availableHorses.length > 0) {
                const canSelectDuplicate = true;  // 항상 중복 선택 허용

                gameState.users.forEach(u => {
                    const myBets = {};
                    if (gameState.userHorseBets[u.name] !== undefined) {
                        myBets[u.name] = gameState.userHorseBets[u.name];
                    }
                    io.to(u.id).emit('horseSelectionUpdated', {
                        userHorseBets: myBets,
                        selectedUsers: Object.keys(gameState.userHorseBets),  // 전체 선택자 (누가 선택했는지는 공개)
                        selectedHorseIndices: [],  // 어떤 말 선택했는지는 숨김
                        canSelectDuplicate: canSelectDuplicate
                    });
                });
            }
        }

        socket.leave(roomId);
        socket.currentRoomId = null;
        socket.userName = null;
        socket.isHost = false;
    }

    // 방 나가기 요청
    socket.on('leaveRoom', async () => {
        if (!checkRateLimit()) return;
        await leaveRoom(socket);
        socket.emit('roomLeft');
    });

    // 강퇴 기능 (호스트 전용)
    socket.on('kickPlayer', async (targetName) => {
        if (!checkRateLimit()) return;

        const room = getCurrentRoom();
        const gameState = getCurrentRoomGameState();
        if (!room || !gameState) return;

        // 호스트 권한 확인
        const currentUser = gameState.users.find(u => u.id === socket.id);
        if (!currentUser || !currentUser.isHost) {
            socket.emit('permissionError', '호스트만 강퇴 기능을 사용할 수 있습니다.');
            return;
        }

        const targetUser = gameState.users.find(u => u.name === targetName);
        if (!targetUser) {
            socket.emit('gameError', '해당 사용자를 찾을 수 없습니다.');
            return;
        }

        if (targetUser.isHost) {
            socket.emit('gameError', '호스트는 강퇴할 수 없습니다.');
            return;
        }

        // 게임 진행 중인 경우, 이미 굴린 사람은 강퇴 불가 (사용자 요청: 굴리지 않은 사람만)
        if (gameState.isGameActive) {
            if (gameState.rolledUsers.includes(targetName)) {
                socket.emit('gameError', '이미 주사위를 굴린 사용자는 게임 도중 제외할 수 없습니다.');
                return;
            }
        }

        const targetSocketId = targetUser.id;
        const socketsInRoom = await io.in(room.roomId).fetchSockets();
        const targetSocket = socketsInRoom.find(s => s.id === targetSocketId);

        // 시스템 메시지 알림
        const kickMessage = {
            userName: '시스템',
            message: `${targetName}님이 호스트에 의해 게임에서 제외되었습니다.`,
            time: new Date().toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul' }),
            isHost: false,
            isSystemMessage: true
        };
        gameState.chatHistory.push(kickMessage);
        io.to(room.roomId).emit('newMessage', kickMessage);

        // 추가 리스트 정리 (준비 중인 사용자, 게임 참여 중인 사용자, 굴린 사용자)
        gameState.readyUsers = gameState.readyUsers.filter(name => name !== targetName);
        gameState.gamePlayers = gameState.gamePlayers.filter(name => name !== targetName);
        gameState.rolledUsers = gameState.rolledUsers.filter(name => name !== targetName);

        if (targetSocket) {
            targetSocket.emit('kicked', '호스트에 의해 방에서 제외되었습니다.');
            await leaveRoom(targetSocket);
        } else {
            // 소켓이 없는 경우 (비정상 상태) 직접 제거 로직 수행
            gameState.users = gameState.users.filter(u => u.name !== targetName);
            io.to(room.roomId).emit('updateUsers', gameState.users);
            io.to(room.roomId).emit('readyUsersUpdated', gameState.readyUsers);
            updateRoomsList();
        }

        // 게임 제외 후 종료 조건 체크
        if (gameState.isGameActive) {
            checkAndEndGame(gameState, room);
        }

        console.log(`방 ${room.roomName}에서 ${targetName} 강퇴됨`);
    });

    // 호스트 전환
    socket.on('transferHost', async (targetName) => {
        if (!checkRateLimit()) return;

        const room = getCurrentRoom();
        const gameState = getCurrentRoomGameState();
        if (!room || !gameState) return;

        // 호스트 권한 확인
        const currentUser = gameState.users.find(u => u.id === socket.id);
        if (!currentUser || !currentUser.isHost) {
            socket.emit('permissionError', '호스트만 호스트 전환 기능을 사용할 수 있습니다.');
            return;
        }

        const targetUser = gameState.users.find(u => u.name === targetName);
        if (!targetUser) {
            socket.emit('gameError', '해당 사용자를 찾을 수 없습니다.');
            return;
        }

        if (targetUser.isHost) {
            socket.emit('gameError', '이미 호스트입니다.');
            return;
        }

        // 호스트 전환
        const oldHost = currentUser;
        oldHost.isHost = false;
        targetUser.isHost = true;

        // 소켓 업데이트
        const socketsInRoom = await io.in(room.roomId).fetchSockets();
        const oldHostSocket = socketsInRoom.find(s => s.id === oldHost.id);
        const newHostSocket = socketsInRoom.find(s => s.id === targetUser.id);

        if (oldHostSocket) {
            oldHostSocket.isHost = false;
        }
        if (newHostSocket) {
            newHostSocket.isHost = true;
        }

        // 방 정보 업데이트
        room.hostId = targetUser.id;
        room.hostName = targetUser.name;

        // 새 호스트에게 호스트 권한 알림
        if (newHostSocket) {
            newHostSocket.emit('hostTransferred', {
                message: '호스트 권한이 전달되었습니다.',
                roomName: room.roomName
            });
        }

        // 모든 사용자에게 업데이트 전송
        io.to(room.roomId).emit('updateUsers', gameState.users);
        io.to(room.roomId).emit('hostChanged', {
            newHostId: targetUser.id,
            newHostName: targetUser.name,
            message: `${oldHost.name}님이 ${targetUser.name}님에게 호스트 권한을 전달했습니다.`
        });

        // 시스템 메시지 알림
        const transferMessage = {
            userName: '시스템',
            message: `${oldHost.name}님이 ${targetUser.name}님에게 호스트 권한을 전달했습니다.`,
            time: new Date().toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul' }),
            isHost: false,
            isSystemMessage: true
        };
        gameState.chatHistory.push(transferMessage);
        io.to(room.roomId).emit('newMessage', transferMessage);

        // 방 목록 업데이트
        updateRoomsList();

        console.log(`방 ${room.roomName}에서 호스트 전환: ${oldHost.name} -> ${targetUser.name}`);
    });

    // 방 제목 변경
    socket.on('updateRoomName', (data) => {
        if (!checkRateLimit()) return;

        const { roomName } = data;
        const room = getCurrentRoom();

        if (!room) {
            socket.emit('roomError', '방에 입장하지 않았습니다!');
            return;
        }

        // Host 권한 확인
        if (!socket.isHost || socket.id !== room.hostId) {
            socket.emit('permissionError', 'Host만 방 제목을 변경할 수 있습니다!');
            return;
        }

        // 입력값 검증
        if (!roomName || typeof roomName !== 'string' || roomName.trim().length === 0) {
            socket.emit('roomError', '올바른 방 제목을 입력해주세요!');
            return;
        }

        // 방 제목 길이 제한
        if (roomName.trim().length > 30) {
            socket.emit('roomError', '방 제목은 30자 이하로 입력해주세요!');
            return;
        }

        // 방 제목 변경
        room.roomName = roomName.trim();

        // 같은 방의 모든 사용자에게 업데이트
        io.to(room.roomId).emit('roomNameUpdated', { roomName: roomName.trim() });

        // 방 목록 업데이트
        updateRoomsList();

        console.log(`방 제목 변경: ${room.roomId} -> ${roomName.trim()}`);
    });

    // 호스트 위임
    socket.on('delegateHost', (data) => {
        if (!checkRateLimit()) return;

        const { targetSocketId } = data;
        const room = getCurrentRoom();

        if (!room) {
            socket.emit('roomError', '방에 입장하지 않았습니다!');
            return;
        }

        // 현재 호스트인지 확인
        if (!socket.isHost || socket.id !== room.hostId) {
            socket.emit('permissionError', '호스트만 권한을 위임할 수 있습니다!');
            return;
        }

        // 대상 사용자가 방에 있는지 확인
        const targetUser = room.users.find(u => u.socketId === targetSocketId);
        if (!targetUser) {
            socket.emit('roomError', '대상 사용자를 찾을 수 없습니다!');
            return;
        }

        // 자기 자신에게 위임하는 경우
        if (targetSocketId === socket.id) {
            socket.emit('roomError', '자기 자신에게 위임할 수 없습니다!');
            return;
        }

        // 호스트 변경
        const oldHostId = room.hostId;
        room.hostId = targetSocketId;
        room.hostSocketId = targetSocketId;

        // 소켓 isHost 플래그 업데이트
        const oldHostSocket = io.sockets.sockets.get(oldHostId);
        const newHostSocket = io.sockets.sockets.get(targetSocketId);

        if (oldHostSocket) {
            oldHostSocket.isHost = false;
        }

        if (newHostSocket) {
            newHostSocket.isHost = true;
        }

        // 모든 사용자에게 호스트 변경 알림
        io.to(room.roomId).emit('hostDelegated', {
            newHostSocketId: targetSocketId,
            newHostName: targetUser.name,
            oldHostSocketId: oldHostId
        });

        // 방 목록 업데이트
        updateRoomsList();

        console.log(`호스트 위임: ${room.roomId} - ${socket.id} -> ${targetSocketId}`);
    });

    // 모든 참여자가 주사위를 굴렸는지 확인하고 게임 종료 처리
    // ctx에 노출하여 disconnect 핸들러(chat.js)에서도 사용 가능
    ctx.checkAndEndGame = checkAndEndGame;
    function checkAndEndGame(gameState, room) {
        if (!gameState.isGameActive || gameState.gamePlayers.length === 0) return;

        // 모두 굴렸는지 확인
        if (gameState.rolledUsers.length === gameState.gamePlayers.length && !gameState.allPlayersRolledMessageSent) {
            gameState.allPlayersRolledMessageSent = true; // 플래그 설정하여 중복 전송 방지

            io.to(room.roomId).emit('allPlayersRolled', {
                message: '🎉 모든 참여자가 주사위를 굴렸습니다!',
                totalPlayers: gameState.gamePlayers.length
            });

            // 채팅에 시스템 메시지 전송
            const allRolledMessage = {
                userName: '시스템',
                message: '🎉 모든 참여자가 주사위를 굴렸습니다!',
                time: new Date().toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul' }),
                isHost: false,
                isSystemMessage: true
            };

            gameState.chatHistory.push(allRolledMessage);
            if (gameState.chatHistory.length > 100) {
                gameState.chatHistory.shift();
            }

            io.to(room.roomId).emit('newMessage', allRolledMessage);

            console.log(`방 ${room.roomName}: 모든 참여자가 주사위를 굴렸습니다!`);

            // 모든 참여자가 주사위를 굴렸으면 자동으로 게임 종료
            gameState.isGameActive = false;

            // 게임 종료 시 현재 게임의 기록만 필터링해서 전송 (게임 참여자가 굴린 기록만)
            const currentGamePlayers = [...gameState.gamePlayers]; // 참여자 목록 백업
            const currentGameHistory = gameState.history.filter(record => {
                return record.isGameActive === true && currentGamePlayers.includes(record.user);
            });

            gameState.gamePlayers = []; // 참여자 목록 초기화
            gameState.rolledUsers = []; // 굴린 사용자 목록 초기화
            gameState.readyUsers = []; // 준비 상태 초기화
            gameState.allPlayersRolledMessageSent = false; // 메시지 전송 플래그 초기화
            io.to(room.roomId).emit('gameEnded', currentGameHistory);
            io.to(room.roomId).emit('readyUsersUpdated', gameState.readyUsers);
            if (ctx.triggerAutoOrder) ctx.triggerAutoOrder(gameState, room);

            // 방 목록 업데이트 (게임 상태 변경)
            updateRoomsList();

            console.log(`방 ${room.roomName} 게임 자동 종료, 총`, currentGameHistory.length, '번 굴림');
        } else if (gameState.isGameActive) {
            // 아직 모두 굴리지 않은 경우 진행 상황 업데이트
            const notRolledYet = gameState.gamePlayers.filter(
                player => !gameState.rolledUsers.includes(player)
            );

            io.to(room.roomId).emit('rollProgress', {
                rolled: gameState.rolledUsers.length,
                total: gameState.gamePlayers.length,
                notRolledYet: notRolledYet
            });
        }
    }

    // ctx에 leaveRoom과 checkAndEndGame 추가 (다른 모듈에서 사용할 수 있도록)
    ctx.leaveRoom = leaveRoom;
    ctx.checkAndEndGame = checkAndEndGame;
};
