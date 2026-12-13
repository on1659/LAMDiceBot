// 데리스(derby) 게임 소켓 핸들러 — docs/goal/deguri-race-3d.md
// 둥둥라이더(socket/balloon.js) 방 흐름 복제: 결과는 서버에서만 결정(시드 결정론 시뮬 socket/derby-sim.js), 클라는 타임라인 재생만.
// 1차 범위: 꼴등 = 당첨 고정, 투표·사유 카드·하이라이트·예약 시작 없음. 코인은 데구리 지갑(socket/deguri.js WALLET_GAMES)을 같이 쓴다.
// 경주는 산삼 경주 대회 이식(socket/derby-sim.js). 재생 길이(인트로·멈춤·느린 화면·단상)는 js/derby-timing.js 가 타임라인만 보고 정한다 — 화면과 같은 계산.
const { IS_LOCAL_DEV } = require('../config');
const { recordGamePlay } = require('../db/stats');
const { recordServerGame, recordGameSession, generateSessionId } = require('../db/servers');
const sim = require('./derby-sim');
const timing = require('../js/derby-timing');
const deguri = require('./deguri');
const { PICKABLE_CREATURES: CREATURES } = deguri;   // 고를 수 있는 동물 = 데구리와 한 벌(3D 모델 id 와 같다)

// ─── 공유 상수 (js/derby.js 상단과 반드시 동일 값) ───
const COUNTDOWN_MS = 1000;        // reveal 뒤 재생 시작까지 여유(전송 지연 흡수) — 클라가 이만큼 늦게 재생을 시작하므로 종료 타이머에 가산. 3·2·1 은 인트로 안에 있다
const RESULT_HOLD_MS = 500;       // 재생 끝 뒤 결과 카드 전 여유
const DERBY_MIN_PLAYERS = IS_LOCAL_DEV ? 1 : 2;   // 로컬 개발 서버에선 혼자서도 출발
const HISTORY_MAX = 100;
const DERBY_COLORS = 12;          // 번호판 색 수 — colorIdx = 입장 순 % 12

function assignCreature(idx) { return CREATURES[idx % CREATURES.length]; }

function clearTimers(mb) {
    if (mb.endTimeout) { clearTimeout(mb.endTimeout); mb.endTimeout = null; }
}

function readyNames(gameState) {
    return (gameState.readyUsers || []).filter(name => gameState.users.some(u => u.name === name));
}
function unpickedNames(gameState) {
    const mb = gameState.derby;
    return readyNames(gameState).filter(name => !CREATURES.includes(mb.picks[name]));
}

function canStartDerby(room, gameState, opts) {
    if (room.gameType !== 'derby') return '데리스 방이 아닙니다!';
    const mb = gameState.derby;
    if (!mb) return '데리스 방이 아닙니다!';
    if (mb.phase !== 'idle' && mb.phase !== 'finished') return '이미 게임이 진행 중입니다!';
    if (readyNames(gameState).length < DERBY_MIN_PLAYERS) return `준비한 인원이 ${DERBY_MIN_PLAYERS}명 이상이어야 합니다!`;
    if (!(opts && opts.force)) {
        const unpicked = unpickedNames(gameState);
        if (unpicked.length) return `${unpicked.join(', ')}님이 아직 동물을 안 골랐어요.`;
    }
    return null;
}

function startDerby(room, gameState, io, ctx) {
    const mb = gameState.derby;
    const ready = readyNames(gameState);
    const participants = gameState.users.filter(u => ready.includes(u.name)).map(u => u.name).slice(0, sim.constants.MAX_PLAYERS);
    participants.forEach(name => {
        if (!gameState.everPlayedUsers.includes(name)) gameState.everPlayedUsers.push(name);
    });
    gameState.orderAutoTriggered = false;

    const seed = Math.floor(Math.random() * 2147483647);   // 서버 RNG 허용(시드 생성)
    clearTimers(mb);

    // 동물 = 고른 것, 안 골랐으면 입장 순 자동 배정. idx = 참가자 순번(입장 순) = 출발 레인
    const players = participants.map((name, i) => ({ idx: i, id: name, owner: name, creature: CREATURES.includes(mb.picks[name]) ? mb.picks[name] : assignCreature(i), colorIdx: i % DERBY_COLORS }));
    let result;
    try {
        result = sim.simulate(players, seed);
    } catch (e) {
        console.warn('[데리스] 시뮬 실패:', e.message);
        io.to(room.roomId).emit('derby:gameAborted', { reason: '게임 준비 중 오류가 발생했습니다.' });
        io.to(room.roomId).emit('derby:error', '게임 준비 중 오류가 발생했습니다. 다시 시도해주세요.');
        return;
    }
    const rank = sim.rankPlayers(players, result.finishOrder);
    const pl = timing.plan(result);   // 인트로 + 경주(멈춤·느린 화면 포함) + 단상 — 화면도 같은 계산으로 같은 길이

    mb.phase = 'playing';
    mb.isActive = true;
    mb.participants = participants.slice();
    mb.seed = seed;
    const payload = {
        countdownMs: COUNTDOWN_MS,
        durationMs: pl.totalMs,                       // 재생 시작부터 단상·전광판까지
        introMs: Math.round(pl.introS * 1000), raceMs: Math.round(pl.raceS * 1000), podiumMs: Math.round((pl.dipS + pl.podiumS) * 1000),
        ...result,                                    // 타임라인: course·L·laneCount·simMs·sampleMs·frames·states·hp·events·finishOrder·finT…
        players,
        result: { selected: rank.selected, rankings: rank.rankings }
    };
    mb.timeline = payload;    // server-only (rooms.js 재진입 마스킹 화이트리스트 밖)
    mb.result = payload.result;
    mb.startedAt = Date.now();

    io.to(room.roomId).emit('derby:reveal', payload);
    console.log(`[데리스] 방 ${room.roomName} 시작 - 참가자 ${participants.length}명 / 당첨=${rank.selected} / 길이=${payload.durationMs}ms`);
    mb.endTimeout = setTimeout(() => {
        if (!ctx.rooms[room.roomId]) return;
        endGame(room, gameState, io, ctx);
    }, COUNTDOWN_MS + payload.durationMs + RESULT_HOLD_MS);

    ctx.updateRoomsList();
}

function endGame(room, gameState, io, ctx) {
    const mb = gameState.derby;
    clearTimers(mb);
    const result = mb.result || { selected: null, rankings: [] };
    const rankings = result.rankings || [];
    const selected = result.selected;   // 꼴등 = 당첨. 당첨자가 나갔어도 그대로 보여 준다(재계산 없음)

    const dbPlayers = (mb.participants || []).filter(name => gameState.users.some(u => u.name === name));
    if (dbPlayers.length === 0) {
        mb.phase = 'idle'; mb.isActive = false;
        io.to(room.roomId).emit('derby:gameAborted', { reason: '참가자가 모두 나갔습니다.' });
        ctx.updateRoomsList();
        return;
    }

    mb.phase = 'finished';
    mb.isActive = false;
    mb.round++;
    mb.history.push({ round: mb.round, selected, timestamp: new Date().toISOString() });
    if (mb.history.length > HISTORY_MAX) mb.history = mb.history.slice(-HISTORY_MAX);

    io.to(room.roomId).emit('derby:gameEnd', { selected, rankings, round: mb.round });
    deguri.awardRaceCoins(io, room, gameState, mb);   // 한 판 참여 코인 — 데구리와 같은 지갑·같은 액수

    recordGamePlay('derby', dbPlayers.length, room.serverId || null);
    if (room.serverId) {
        const sessionId = generateSessionId('derby', room.serverId);
        Promise.all(dbPlayers.map(name => {
            const isWinner = name !== selected;    // 당첨(꼴등) = 패자
            const r = isWinner ? 1 : 2;
            return recordServerGame(room.serverId, name, r, 'derby', isWinner, sessionId, r);
        })).then(() => recordGameSession({
            serverId: room.serverId, sessionId, gameType: 'derby', gameRules: 'last-derby',
            winnerName: dbPlayers.find(n => n !== selected) || null,
            participantCount: dbPlayers.length
        })).catch(e => console.warn('[데리스] DB 기록 실패:', e.message));
    }

    console.log(`[데리스] 방 ${room.roomName} 종료 - 당첨=${selected}`);
    if (ctx.triggerAutoOrder) ctx.triggerAutoOrder(gameState, room);

    // 자동 리셋 없음 — 시상대 화면은 방장이 [다음 판 준비]를 누르거나 다음 판을 시작할 때까지 남는다. 준비만 비운다
    gameState.readyUsers = [];
    gameState.users.forEach(u => { u.isReady = false; });
    io.to(room.roomId).emit('readyUsersUpdated', gameState.readyUsers);
    ctx.updateRoomsList();
}

// 다음 판 리셋 — 동물 선택은 유지
function resetDerby(mb) {
    clearTimers(mb);
    mb.phase = 'idle';
    mb.participants = [];
    mb.timeline = null;
    mb.result = null;
    mb.seed = 0;
    mb.startedAt = 0;
    mb.isActive = false;
}

module.exports = (socket, io, ctx) => {
    const { getCurrentRoom, getCurrentRoomGameState } = ctx;

    // 상태 동기화 (server-only 정보 미포함). preview = 대기 화면에 세울 동물(결과와 무관한 배치)
    function publicState(gameState) {
        const mb = gameState.derby;
        return { phase: mb.phase, picks: { ...mb.picks }, minPlayers: DERBY_MIN_PLAYERS, preview: idlePreview(gameState) };
    }
    // 출발 자리에 서는 사람 = 준비했거나 동물을 고른 사람. 준비 안 한 사람은 dim
    function idlePreview(gameState) {
        const mb = gameState.derby;
        const ready = readyNames(gameState);
        const names = gameState.users.filter(u => ready.includes(u.name) || CREATURES.includes(mb.picks[u.name])).map(u => u.name).slice(0, sim.constants.MAX_PLAYERS);
        const players = names.map((name, i) => ({
            idx: i, id: name, owner: name,
            creature: CREATURES.includes(mb.picks[name]) ? mb.picks[name] : assignCreature(i),
            colorIdx: i % DERBY_COLORS, dim: !ready.includes(name)
        }));
        return { players };
    }
    // me = { socket, name } 이면 그 소켓에만 내 장착값(myEquip)을 같이 싣는다(둥둥라이더와 같은 규칙 — 상점 UI 장착 표시용)
    function emitState(room, gameState, me) {
        const st = publicState(gameState);
        if (!me) { io.to(room.roomId).emit('derby:stateUpdated', st); return; }
        me.socket.to(room.roomId).emit('derby:stateUpdated', st);
        me.socket.emit('derby:stateUpdated', { ...st, myEquip: deguri.equippedIds(gameState.deguri, me.name) });
    }
    ctx.emitDerbyStateUpdated = emitState;   // 데구리 지갑(socket/deguri.js)이 장착·계정 적재 뒤 부른다

    function context() {
        const gameState = getCurrentRoomGameState();
        const room = getCurrentRoom();
        if (!gameState || !room || room.gameType !== 'derby' || !gameState.derby) return null;
        return { gameState, room, mb: gameState.derby, user: gameState.users.find(u => u.id === socket.id) };
    }

    // 동물 선택 (idle·finished, 준비 여부 무관)
    socket.on('derby:pick', (data) => {
        if (!ctx.checkRateLimit()) return;
        if (!data || typeof data.creatureId !== 'string') return;
        const c = context();
        if (!c || !c.user) return;
        if (c.mb.phase === 'playing') { socket.emit('derby:error', '경주 중에는 동물을 고를 수 없습니다.'); return; }
        if (!CREATURES.includes(data.creatureId)) { socket.emit('derby:error', '없는 동물입니다.'); return; }
        c.mb.picks[c.user.name] = data.creatureId;
        emitState(c.room, c.gameState);
    });

    // 다음 판 준비 (호스트, finished)
    socket.on('derby:reset', () => {
        if (!ctx.checkRateLimit()) return;
        const c = context();
        if (!c) return;
        if (!c.user || !c.user.isHost) { socket.emit('derby:error', '방장만 다음 판을 준비할 수 있습니다.'); return; }
        if (c.mb.phase !== 'finished') return;
        resetDerby(c.mb);
        io.to(c.room.roomId).emit('derby:roundReset');
        emitState(c.room, c.gameState);
        ctx.updateRoomsList();
    });

    // 입장/재입장 시 상태 요청 — 요청 소켓에만 응답. 경주 중이면 phase:'playing' + 경과 시간만(타임라인·결과는 안 보낸다 — 클라는 '진행 중' 화면)
    socket.on('derby:requestState', () => {
        if (!ctx.checkRateLimit()) return;
        const c = context();
        if (!c) return;
        const st = { ...publicState(c.gameState), myEquip: c.user ? deguri.equippedIds(c.gameState.deguri, c.user.name) : {} };
        if (c.mb.phase === 'playing' && c.mb.startedAt) st.elapsedMs = Date.now() - c.mb.startedAt;
        socket.emit('derby:stateUpdated', st);
    });

    // 게임 시작 (호스트)
    socket.on('derby:start', (data) => {
        if (!ctx.checkRateLimit()) return;
        const c = context();
        if (!c) return;
        if (!c.user || !c.user.isHost) { socket.emit('derby:error', '방장만 게임을 시작할 수 있습니다!'); return; }
        const force = !!(data && data.force === true);
        const reason = canStartDerby(c.room, c.gameState, { force });
        if (reason) { socket.emit('derby:error', reason); return; }
        if (force) {
            const unpicked = unpickedNames(c.gameState);
            if (unpicked.length) require('./scheduled-start').roomNotice(io, c.room, c.gameState, `방장이 바로 시작했어요. ${unpicked.join(', ')}님 동물은 자동 배정됐어요.`);
        }
        startDerby(c.room, c.gameState, io, ctx);
    });
};

// 테스트용
module.exports.canStart = canStartDerby;
module.exports.COUNTDOWN_MS = COUNTDOWN_MS;
module.exports.RESULT_HOLD_MS = RESULT_HOLD_MS;
