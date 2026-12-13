// 그림 경매(art-auction) 소켓 핸들러 — docs/goal/art-auction.md
// 규칙: 방에 들어온 사람은 시작 전까지 1~100 주사위를 굴린다(최대 2번, 두 번째 값이 첫 값을 대신함). 내 숫자는 나만 본다.
// 시작하면 서버가 안 굴린 참가자를 대신 굴리고, 숫자를 잠근 뒤 그림·가격(1~100)을 뽑는다. 가격에서 가장 먼 사람이 꼴등,
// 같은 거리가 여럿이면 그 사람들만 룰렛 — 결과는 전부 여기서(crypto) 정한다. 클라는 보여 주기만 한다.
// 굴린 값·횟수는 이름 기준으로 "그 판"이 시작될 때까지 남는다(나갔다 와도·새로고침해도 유지, 사용자 2026-12-04).
// 동물·스킨은 둥둥라이더처럼 데구리 동물 목록과 방 장착(gameState.deguri.equip)을 그대로 쓴다 — 상점·뽑기·코인은 없다.
const crypto = require('crypto');
const { IS_LOCAL_DEV } = require('../config');
const { recordGamePlay } = require('../db/stats');
const { recordServerGame, recordGameSession, generateSessionId } = require('../db/servers');
const deguri = require('./deguri');
const { PICKABLE_CREATURES: CREATURES } = deguri;

// ─── 규칙 상수 ───
const ROLL_MIN = 1;
const ROLL_MAX = 100;
const MAX_ROLLS = 2;                 // 처음 + 다시 굴리기 1번
const VALUE_MIN = 1;
const VALUE_MAX = 100;
const PAINTING_COUNT = 8;            // assets/art-auction/paintings/p01~p08 (js/art-auction.js PAINTINGS 와 같은 순서)
const MIN_PLAYERS = IS_LOCAL_DEV ? 1 : 2;   // 로컬 개발 서버에선 혼자서도 시작(데구리·둥둥라이더와 같은 규칙)
const MAX_PLAYERS = 20;              // 무대에 서는 최대 인원(준비 순 앞에서부터)
const HISTORY_MAX = 100;

// ─── 공개 연출 길이 (js/art-auction.js 상단과 반드시 같은 값) — 서버는 이 합만큼 기다렸다가 판을 끝낸다 ───
const T_INTRO_MS = 1200;      // 땅! 경매 시작 — 숫자 잠금
const T_CURTAIN_MS = 1600;    // 막이 걷히고 그림 공개
const T_COUNT_MS = 1600;      // 가격 숫자 올라가기
const T_GAVEL_MS = 900;       // 망치 쾅
const T_FLIP_MS = 550;        // 표지판 한 장 뒤집기
const T_STAMP_MS = 1300;      // 가장 먼 표지판에 도장
const T_ROULETTE_MS = 4200;   // 동점 룰렛
const T_RESULT_HOLD_MS = 1200;
function revealDurationMs(n, tie) {
    return T_INTRO_MS + T_CURTAIN_MS + T_COUNT_MS + T_GAVEL_MS + n * T_FLIP_MS + T_STAMP_MS + (tie ? T_ROULETTE_MS : 0) + T_RESULT_HOLD_MS;
}

function rollDie() { return crypto.randomInt(ROLL_MIN, ROLL_MAX + 1); }

// 판 계산(순수 함수 — 테스트가 동점을 강제할 수 있게 rng 를 받는다). players = [{ name, roll }]
// 반환 { dists, farthest, tied, loser, order } — order = 표지판 뒤집는 순서(가까운 사람부터, 가장 먼 사람들이 마지막)
function resolveRound(players, value, rngInt) {
    const dists = {};
    players.forEach(p => { dists[p.name] = Math.abs(p.roll - value); });
    const farthest = Math.max(...players.map(p => dists[p.name]));
    const tied = players.filter(p => dists[p.name] === farthest).map(p => p.name);
    const loser = tied.length === 1 ? tied[0] : tied[rngInt(tied.length)];
    const order = players.map((p, i) => ({ name: p.name, d: dists[p.name], i }))
        .sort((a, b) => (a.d - b.d) || (a.i - b.i))
        .map(x => x.name);
    return { dists, farthest, tied, loser, order };
}

function readyNames(gameState) {
    return (gameState.readyUsers || []).filter(name => gameState.users.some(u => u.name === name));
}
function creatureOf(aa, name, idx) {
    return CREATURES.includes(aa.picks[name]) ? aa.picks[name] : CREATURES[idx % CREATURES.length];
}

// 방 전체에 보내는 상태 — 굴린 값·가격은 절대 싣지 않는다(굴렸는지·몇 번 굴렸는지만)
function publicState(gameState) {
    const aa = gameState.artAuction;
    const ready = readyNames(gameState);
    const stage = gameState.users.slice(0, MAX_PLAYERS * 2).map((u, i) => {
        const creature = creatureOf(aa, u.name, i);
        return { name: u.name, creature, count: aa.counts[u.name] || 0, ready: ready.includes(u.name), ...deguri.cosmeticFields(gameState.deguri, u.name, creature) };
    });
    return { phase: aa.phase, round: aa.round, minPlayers: MIN_PLAYERS, maxRolls: MAX_ROLLS, picks: { ...aa.picks }, stage };
}
function emitState(io, room, gameState) {
    io.to(room.roomId).emit('artAuction:stateUpdated', publicState(gameState));
}
function myRollPayload(aa, name) {
    return { value: aa.rolls[name] != null ? aa.rolls[name] : null, count: aa.counts[name] || 0, max: MAX_ROLLS };
}

function canStart(room, gameState) {
    if (room.gameType !== 'art-auction' || !gameState.artAuction) return '그림 경매 방이 아닙니다!';
    if (gameState.artAuction.phase !== 'idle') return '이미 경매가 진행 중입니다!';
    if (readyNames(gameState).length < MIN_PLAYERS) return `준비한 인원이 ${MIN_PLAYERS}명 이상이어야 합니다!`;
    return null;
}

function startRound(room, gameState, io, ctx) {
    const aa = gameState.artAuction;
    const ready = readyNames(gameState);
    const names = gameState.users.filter(u => ready.includes(u.name)).map(u => u.name).slice(0, MAX_PLAYERS);
    names.forEach(name => { if (!gameState.everPlayedUsers.includes(name)) gameState.everPlayedUsers.push(name); });
    gameState.orderAutoTriggered = false;

    // 1) 잠금 — 안 굴린 참가자는 서버가 대신 굴린다. 이번 판 숫자를 떼어 내고 굴린 값·횟수는 모두 비운다(다음 판은 새로)
    const players = names.map((name, i) => {
        const auto = aa.rolls[name] == null;
        const roll = auto ? rollDie() : aa.rolls[name];
        const creature = creatureOf(aa, name, i);
        return { name, roll, auto, count: aa.counts[name] || 0, creature, owner: name };
    });
    aa.rolls = {};
    aa.counts = {};

    // 2) 잠근 뒤에야 그림·가격을 뽑는다 — 시작 전에는 서버 메모리에도 없다
    const painting = crypto.randomInt(PAINTING_COUNT);
    const value = crypto.randomInt(VALUE_MIN, VALUE_MAX + 1);
    const r = resolveRound(players, value, n => crypto.randomInt(n));
    deguri.attachCosmetics(players, gameState);   // 외형만 — 결과와 무관(소유는 시작 순간 다시 확인)

    aa.phase = 'revealing';
    aa.participants = names.slice();
    const durationMs = revealDurationMs(players.length, r.tied.length > 1);
    aa.reveal = {
        round: aa.round + 1, painting, value,
        players: players.map(p => ({ name: p.name, roll: p.roll, auto: p.auto, count: p.count, creature: p.creature, skin: p.skin, skinName: p.skinName, dist: r.dists[p.name] })),
        farthest: r.farthest, tied: r.tied, loser: r.loser, order: r.order, durationMs
    };
    aa.revealAt = Date.now();
    io.to(room.roomId).emit('artAuction:reveal', aa.reveal);
    io.to(room.roomId).emit('artAuction:stateUpdated', publicState(gameState));
    console.log(`[그림경매] 방 ${room.roomName} 공개 - ${players.length}명 / 그림 ${painting + 1} / 가격 ${value} / 꼴등 ${r.loser}${r.tied.length > 1 ? ` (동점 ${r.tied.length}명 룰렛)` : ''}`);

    if (aa.endTimeout) clearTimeout(aa.endTimeout);
    aa.endTimeout = setTimeout(() => {
        aa.endTimeout = null;
        if (!ctx.rooms[room.roomId]) return;
        endRound(room, gameState, io, ctx);
    }, durationMs);
    ctx.updateRoomsList();
}

function endRound(room, gameState, io, ctx) {
    const aa = gameState.artAuction;
    const rv = aa.reveal;
    if (!rv) return;
    aa.round = rv.round;
    const entry = { round: rv.round, painting: rv.painting, value: rv.value, loser: rv.loser, tied: rv.tied, players: rv.players.map(p => ({ name: p.name, roll: p.roll })), timestamp: new Date().toISOString() };
    aa.history.push(entry);
    if (aa.history.length > HISTORY_MAX) aa.history = aa.history.slice(-HISTORY_MAX);
    aa.phase = 'idle';
    aa.reveal = null;
    aa.revealAt = 0;

    io.to(room.roomId).emit('artAuction:gameEnd', { round: rv.round, loser: rv.loser, value: rv.value, painting: rv.painting, entry });

    // DB — 꼴등만 패자(사다리·둥둥라이더와 같은 규칙: isWinner = name !== loser, rank 1/2). 지금 방에 있는 참가자만
    const dbPlayers = (aa.participants || []).filter(name => gameState.users.some(u => u.name === name));
    if (dbPlayers.length) {
        recordGamePlay('art-auction', dbPlayers.length, room.serverId || null);
        if (room.serverId) {
            const sessionId = generateSessionId('art-auction', room.serverId);
            Promise.all(dbPlayers.map(name => {
                const isWinner = name !== rv.loser;
                const rank = isWinner ? 1 : 2;
                return recordServerGame(room.serverId, name, rank, 'art-auction', isWinner, sessionId, rank);
            })).then(() => recordGameSession({
                serverId: room.serverId, sessionId, gameType: 'art-auction', gameRules: 'farthest-loses',
                winnerName: dbPlayers.find(n => n !== rv.loser) || null,
                participantCount: dbPlayers.length
            })).catch(e => console.warn('[그림경매] DB 기록 실패:', e.message));
        }
    }
    aa.participants = [];
    if (ctx.triggerAutoOrder) ctx.triggerAutoOrder(gameState, room);

    // 준비만 비운다(둥둥라이더와 같은 규칙) — 다음 판 굴리기는 바로 열린다
    gameState.readyUsers = [];
    gameState.users.forEach(u => { u.isReady = false; });
    io.to(room.roomId).emit('readyUsersUpdated', gameState.readyUsers);
    emitState(io, room, gameState);
    ctx.updateRoomsList();
}

module.exports = (socket, io, ctx) => {
    const { getCurrentRoom, getCurrentRoomGameState } = ctx;

    function context() {
        const gameState = getCurrentRoomGameState();
        const room = getCurrentRoom();
        if (!gameState || !room || room.gameType !== 'art-auction' || !gameState.artAuction) return null;
        return { gameState, room, aa: gameState.artAuction, user: gameState.users.find(u => u.id === socket.id) };
    }

    // 입장·새로고침 — 요청한 소켓에만: 공개 상태 + 기록 + 내 숫자(나만) + 진행 중이면 이미 방 전체에 공개된 연출 데이터
    socket.on('artAuction:requestState', async () => {
        if (!ctx.checkRateLimit()) return;
        const c = context();
        if (!c) return;
        socket.emit('artAuction:stateUpdated', { ...publicState(c.gameState), history: c.aa.history.slice(-30) });
        if (c.user) socket.emit('artAuction:myRoll', myRollPayload(c.aa, c.user.name));
        if (c.aa.phase === 'revealing' && c.aa.reveal) socket.emit('artAuction:reveal', { ...c.aa.reveal, elapsedMs: Date.now() - c.aa.revealAt });
        // 로그인 계정이면 장착 스킨을 방에 싣는다(데구리 지갑 읽기만 — 코인 보상 없음). 처음 실렸을 때만 무대를 다시 알린다
        if (c.user && socket.authedUserId) {
            try {
                const { fresh } = await deguri.loadAccount(c.gameState, c.user.name, socket.authedUserId, deguri.roomScope(c.room));
                if (fresh && ctx.rooms[c.room.roomId]) emitState(io, c.room, c.gameState);
            } catch (e) { console.warn('[그림경매] 계정 장착 읽기 실패:', e.message); }
        }
    });

    // 동물 고르기 (진행 중 아닐 때, 준비 여부 무관)
    socket.on('artAuction:pick', (data) => {
        if (!ctx.checkRateLimit()) return;
        if (!data || typeof data.creatureId !== 'string') return;
        const c = context();
        if (!c || !c.user) return;
        if (c.aa.phase !== 'idle') { socket.emit('artAuction:error', '경매 중에는 동물을 바꿀 수 없어요.'); return; }
        if (!CREATURES.includes(data.creatureId)) { socket.emit('artAuction:error', '없는 동물입니다.'); return; }
        c.aa.picks[c.user.name] = data.creatureId;
        emitState(io, c.room, c.gameState);
    });

    // 주사위 굴리기 — 시작 전에만, 한 판에 최대 MAX_ROLLS 번. 값은 굴린 사람 소켓에만 보낸다
    socket.on('artAuction:roll', () => {
        if (!ctx.checkRateLimit()) return;
        const c = context();
        if (!c || !c.user) return;
        const aa = c.aa;
        const name = c.user.name;
        if (aa.phase !== 'idle') { socket.emit('artAuction:error', '경매가 시작돼서 더 굴릴 수 없어요.'); return; }
        if ((aa.counts[name] || 0) >= MAX_ROLLS) { socket.emit('artAuction:error', `주사위는 ${MAX_ROLLS}번까지만 굴릴 수 있어요.`); return; }
        aa.rolls[name] = rollDie();
        aa.counts[name] = (aa.counts[name] || 0) + 1;
        socket.emit('artAuction:myRoll', { ...myRollPayload(aa, name), fresh: true });
        emitState(io, c.room, c.gameState);
    });

    // 경매 시작 (방장)
    socket.on('artAuction:start', () => {
        if (!ctx.checkRateLimit()) return;
        const c = context();
        if (!c) return;
        if (!c.user || !c.user.isHost) { socket.emit('artAuction:error', '방장만 경매를 시작할 수 있어요!'); return; }
        const reason = canStart(c.room, c.gameState);
        if (reason) { socket.emit('artAuction:error', reason); return; }
        startRound(c.room, c.gameState, io, ctx);
    });
    // 방장 이탈은 따로 처리하지 않는다 — revealing 은 endTimeout 이 끝내고, 다음 판은 새 방장이 시작한다(둥둥라이더와 같은 규칙)
};

// rooms.js(leaveRoom)·chat.js(disconnect)가 무대를 다시 알릴 때 쓴다
module.exports.publicState = publicState;
module.exports.emitState = emitState;
// 테스트용
module.exports.resolveRound = resolveRound;
module.exports.revealDurationMs = revealDurationMs;
module.exports.MAX_ROLLS = MAX_ROLLS;
