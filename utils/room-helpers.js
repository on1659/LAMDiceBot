// 방 관리 유틸리티
const crypto = require('crypto');
const { loadFrequentMenus } = require('../db/menus');
const { releaseShortcode } = require('./shortcode');

function generateRoomId() {
    return crypto.randomBytes(4).toString('hex');
}

function createRoomGameState() {
    return {
        users: [],
        isGameActive: false,
        isOrderActive: false,
        // 예약 시작 발화 시각(epoch ms) 또는 null. 최상위 스칼라라 rooms.js의 gameState 전량 spread를
        // 그대로 통과한다 — 결과를 흘리지 않으므로 마스킹 대상이 아니다.
        // 타이머 핸들은 여기 두지 않는다(Node Timeout은 순환 참조 → 입장 페이로드 직렬화가 깨진다).
        scheduledStartAt: null,
        orderAutoTriggered: false,
        diceMax: 100,
        history: [],
        rolledUsers: [],
        gamePlayers: [],
        everPlayedUsers: [],
        readyUsers: [],
        userDiceSettings: {},
        userOrders: {},
        userDefaultOrders: {},   // { [userName]: { menuText, mode } } — joinRoom 시 DB에서 로드된 디폴트 캐시 (비공개 서버 전용)
        gameRules: '',
        frequentMenus: loadFrequentMenus(),
        allPlayersRolledMessageSent: false,
        chatHistory: [],
        rouletteHistory: [],
        isRouletteSpinning: false,
        userColors: {},
        horseRaceHistory: [],
        isHorseRaceActive: false,
        availableHorses: [],
        userHorseBets: {},
        userRankVotes: {},        // { [userName]: 1-based rank } — N등 찾기 투표
        targetRank: null,         // 룰렛 결정 결과 등수. null = 'last' fallback
        rouletteResult: null,     // { segments, winningRank, animDurationMs } — 클라 애니용
        horseRankings: [],
        horseRaceMode: 'last',
        bridgeCross: {
            // history-v1 (오징어게임 방식 + 병렬진행, 2026-04-30) — feat/bridge-cross-history-v1 복원
            phase: 'idle',
            userColorBets: {},
            activeColors: [],
            safeRows: [],
            scenarios: [],
            bettingDeadline: 0,
            bettingTimeout: null,
            endTimeout: null,
            isBridgeCrossActive: false,
            bridgeCrossHistory: [],
            raceRound: 0,
            winnerColor: null,
            passingColors: [],
            winners: []
        },
        ladder: {
            // pick-elimination 룰 — 6 고정 칸 중 1택(경마식, 여러 명 같은 top 공유) + 고정 "당첨" 바닥칸(winSlot) + 숨김 막대기 + 토너먼트.
            phase: 'idle',          // idle(로비/빌드/sub-round pick) | revealing | finished
            winSlot: null,          // 당첨 바닥칸 인덱스(0..5) — 서버 RNG, 시작부터 위치 공개. routing은 server-only.
            userTops: {},           // { [userName]: 0..5 } — 경마식 top 선택(여러 명 같은 top 공유 가능). 미선택 top은 inert.
            userRungs: {},          // { [userName]: [{ id, c, y, slant, points }] } — 유저 막대기(인당 최대 3개, FIFO 교체)
            publicRungByDrawer: {}, // server-only { [userName]: rungId } — 남에게 보이는 public 막대기 1개(server RNG 선택)
            baseRungs: [],          // 가시 [{ id, c, y, slant, points }] — 빌드 오픈 시 1회 생성, rungsUpdated로 공개
            baseRungsGenerated: false, // base 막대기 1회 생성 가드 (멱등)
            colorIndex: {},         // { [userName]: int } — drawer 색 인덱스(서버 권위, 결정적). 라운드마다 재배정
            rungSeq: 0,             // 막대기 id 단조 카운터(서버 권위) — Math.random/timestamp 금지
            rungs: [],              // server-only [{ id, c, y, slant, points, user, owner }] — 최종 보드(reveal 후 DB용)
            initialRungs: [],       // server-only — 초기 보드(reveal payload, 클라 시작 상태)
            mutationScript: [],     // server-only — living-rungs 변형 스크립트(길이 max(0,N-2))
            landings: [],           // server-only — 토큰 i 최종 착지칸
            laneToBottom: [],       // server-only — physical descent 초기 매핑(회귀 테스트 호환)
            erased: [],             // server-only — 사라짐(스크램블 erase + 겹침 dedup) 연출용 막대기
            added: [],              // server-only — 서버 그리기(스크램블 add + balance add) 연출용 막대기
            roundParticipants: [],  // server-only — 이번 라운드 참가자(픽한 사람)
            roundLoserNames: [],    // server-only — 이번 라운드 winSlot에 떨어진 패자(이름)
            loserTop: [],           // server-only — 발표 loser들의 top(reveal에 실어 패자 토큰 강조)
            // ── 토너먼트 상태 ──
            tournamentActive: false, // sub-round 진행 중 여부(loserPool만 재준비/재pick)
            loserPool: [],          // 다음 sub-round 진행 대상(이전 라운드 패자들)
            tournamentParticipants: [], // server-only — 토너먼트 첫 라운드 참가자(DB 기록용)
            ladderHistory: [],
            round: 0,
            isLadderActive: false,
            endTimeout: null,
            resetTimeout: null
        },
        spinArena: {
            phase: 'idle',          // idle | playing | finished
            skins: {},              // { userName: skinId }
            participants: [],       // 시작 시점 사람 참가자 이름
            timeline: null,         // server-only: 토너먼트 브래킷 { slots, bracket:{ poolOrder, rounds[{roundIdx,durationMs,duels[{duelId,slotA,slotB,frames,durationMs,decideMs,loserSlot,winnerSlot,bladeA,bladeB}],byes}], finalLoser, loserDepth }, geom, sampleMs, durationMs } (재진입 마스킹 대상 — bracket은 timeline에만, reveal 1회 외 비노출)
            result: null,           // server-only: { selected, rankings, successionList } (selected = finalLoser = 당첨)
            seed: 0,                // server-only
            round: 0,
            history: [],
            isActive: false,
            playTimeout: null,
            endTimeout: null,
            resetTimeout: null
        },
        pirate: {
            phase: 'idle',          // idle | selecting | finished
            claims: {},             // { [holeIndex]: userName } — 실시간 검 점유
            triggerHole: null,      // server-only: 걸리는 구멍 (reveal 전 미노출, isPop으로만 노출)
            seed: 0,                // server-only: 감사용 시드
            seq: 0,                 // server-only: 검 삽입 단조 카운터 (FIFO 순서 근거)
            timeLimitSec: 30,       // 호스트 설정 선택 제한시간(10~60)
            deadlineTs: 0,          // 서버 권위 데드라인(epoch ms) — 클라 시계 재동기용
            participants: [],       // 시작 시점 사람 참가자 이름
            holeCount: 0,           // 이번 판 구멍 수 (= 참가자 수)
            round: 0,
            history: [],
            isActive: false,
            deadlineTimeout: null,
            resetTimeout: null
        },
        deguri: {
            phase: 'idle',          // idle | playing | finished
            picks: {},              // { userName: creatureId }  creatureId ∈ socket/deguri.js CREATURES(8종)
            equip: {},              // { userName: { deguri_skin: {...}|null, deguri_balloon: {...}|null } }  방 단위 꾸미기 장착(socket/deguri.js deguri:equip) — 소유는 아래 wallets 로 검증, 클라 신뢰 X
            wallets: {},            // { userName: { balance, owned: [id] } }  방 단위 스킨 지갑(socket/deguri.js roomWallet) — 입장 시 ROOM_SEED_COINS, 한 판 +10, 나가면 소멸(사용자 2026-09-22: 코인·스킨은 그 방에서 1회용)
            randomTrack: true,      // 호스트 설정 랜덤 맵(판마다 가운데 모듈 조합) — false 면 고정 맵(트랙 A). socket/deguri.js deguri:setRandomTrack
            crowd: 'solo',          // 호스트 설정 마릿수 단계 solo|normal|many — 기본 솔로(인당 1, 사용자 2026-09-22) (인당 수는 socket/deguri-sim.js crowdBallsPerPlayer 가 인원으로 환산)
            rankVotes: {},          // { userName: 'first' | 'last' }  당첨 순위 투표(경마 userRankVotes 와 같은 방식, 선택지는 1등/꼴등 둘) — 시작 시 룰렛이 target 을 정한다
            target: 'last',         // 이번 판 당첨 순위 'first' | 'last' (시작 시 결정, 투표 없으면 꼴등)
            participants: [],       // 시작 시점 사람 참가자 이름
            timeline: null,         // server-only: 시뮬 타임라인 { track, sampleMs, frames, events, finishOrder, simEndMs } (재진입 마스킹 대상 — reveal 1회 외 비노출)
            result: null,           // server-only: { selected, rankings, successionList } (selected = target 순위 주인 = 당첨)
            seed: 0,                // server-only
            trackSeed: 0,           // server-only: 다음 판 트랙 배치 시드(대기 화면 미리보기 = 경주 맵, socket/deguri.js ensureTrackSeed). 리셋 때 0
            trackDeck: [],          // server-only: 가운데 모듈 덱(남은 이름 줄, socket/deguri-sim.js drawOrder) — 판을 넘어 이어 쓴다, 리셋해도 유지
            trackOrder: null,       // server-only: 이번 판 가운데 모듈 순서(시드 뽑을 때 덱에서 꺼냄). 다음에 뽑을 때는 "지난 판"으로 쓰인다
            round: 0,
            history: [],
            isActive: false,
            revealTimeout: null,    // 룰렛/사유 표시 뒤 reveal 예약
            endTimeout: null,
            resetTimeout: null
        },
        balloon: {                  // 풍선 타기(socket/balloon.js, docs/goal/balloon-climb.md)
            phase: 'idle',          // idle | playing | finished
            picks: {},              // { userName: creatureId } — 동물은 데구리와 같은 목록
            rankVotes: {},          // { userName: 'first' | 'last' }
            target: 'last',
            participants: [],
            timeline: null,         // server-only: reveal 페이로드(재진입 마스킹 대상)
            result: null,           // server-only
            seed: 0,                // server-only
            trackSeed: 0,           // server-only: 다음 판 맵 시드(대기 미리보기 = 경주 맵). 리셋 때 0
            trackDeck: [],          // server-only: 구간 덱 — 판을 넘어 이어 쓴다
            trackOrder: null,       // server-only: 이번 판 구간 순서
            round: 0,
            history: [],
            isActive: false,
            revealTimeout: null,
            endTimeout: null
        },
        derby: {                    // 데리스(socket/derby.js, docs/goal/deguri-race-3d.md)
            phase: 'idle',          // idle | playing | finished
            picks: {},              // server-only: { userName: creatureId } — 출발 전까지 비밀(본인에게만), 출전 동물 중 하나
            votes: {},              // { userName: N } — "N등 당첨" 투표(공개)
            lineup: null,           // 이번 판 출전 동물 4~6마리(socket/derby.js ensureLineup)
            mode: 'long',           // 방장이 고르는 경주 방식 long | short
            rematch: false,         // 다음 판이 재경기(늘 단거리)
            participants: [],
            timeline: null,         // server-only: reveal 페이로드(재진입 마스킹 대상)
            result: null,           // server-only
            seed: 0,                // server-only
            startedAt: 0,           // reveal 보낸 시각(늦게 온 사람에게 경과 시간만 알린다)
            round: 0,
            history: [],
            isActive: false,
            endTimeout: null
        },
    };
}

// 방 삭제 헬퍼 — shortcode cleanup 포함
// 모든 `delete rooms[roomId]` 호출 지점에서 이 헬퍼를 사용해야
// /free 발급 shortcode 메모리 누수를 막을 수 있다.
function deleteRoom(rooms, roomId) {
    if (!rooms || !roomId) return;
    const room = rooms[roomId];
    if (room && room.shortcode) {
        releaseShortcode(room.shortcode);
    }
    delete rooms[roomId];
}

// 별명을 객체 키로 쓰는 곳이 많다(picks[name], wallets[name] …). toString·constructor 처럼 모든 객체에 원래 있는 이름은
// 넣은 적이 없어도 값이 나와 서버가 꺼졌다(2026-12-23) → 방에 들어올 때 막는다.
function isReservedName(name) {
    return name in {};
}

module.exports = { generateRoomId, createRoomGameState, deleteRoom, isReservedName };
