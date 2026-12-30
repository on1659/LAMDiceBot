// 데리스(derby) 게임 소켓 핸들러 — docs/goal/deguri-race-3d.md
// 경마식 규칙: 판마다 서버가 동물 4~6마리를 뽑아 달리게 하고, 사람은 동물 하나를 고르고(같은 동물 여럿 가능) "N등 당첨"에 투표한다.
// 고르기는 출발 전까지 비밀(경마 selectHorse): 내 것만 나에게, 남에게는 "누가 골랐는지"만 간다. 출발(reveal)에서 모두 공개.
// 당첨 등수는 경마(socket/horse.js startHorse)와 같이 유효 표 비례 가중 랜덤, 표가 없거나 모두 무효면 고른 동물 중 꼴등.
// 아무도 안 고른 동물은 달리지 않는다(경마 unbetted_stop) — 출발문에 앉아 있고 순위에 없다. 그래서 순위·당첨 등수는 고른 동물끼리.
// 당첨자 = 그 등수로 들어온 동물을 고른 사람 전부(경마 getWinnersByRule). 2명 이상이면 동점 → 자동 준비 + 30초 뒤 단거리 재경기.
// 모두 같은 동물(2명 이상): 출발 때 서버가 고르기를 무작위로 다시 나눠(서로 다른 동물 2마리 이상) 보통 경주로 달린다.
// 결과는 서버에서만 결정(시드 결정론 시뮬 socket/derby-sim.js), 클라는 타임라인 재생만.
// 재생 길이는 js/derby-timing.js 가 타임라인만 보고 정한다 — 화면과 같은 계산(장거리·단거리).
// 코인은 데구리 지갑(socket/deguri.js WALLET_GAMES)을 같이 쓴다.
const { IS_LOCAL_DEV, HORSE_REMATCH_AUTO_START_MS } = require('../config');
const { recordGamePlay } = require('../db/stats');
const { recordServerGame, recordGameSession, generateSessionId } = require('../db/servers');
const { isChristmas } = require('../db/event');
const sim = require('./derby-sim');
const timing = require('../js/derby-timing');
const deguri = require('./deguri');
const scheduled = require('./scheduled-start');
const { PICKABLE_CREATURES: CREATURES } = deguri;   // 달릴 수 있는 동물 = 데구리와 한 벌(3D 모델 id 와 같다)
const DERBY_CATALOG = require('../assets/derby/catalog.json');
// 종별 3D 지원 스킨 목록(assets/derby/catalog.json 기준): [종 전용 컬러, 'gentleman', ...styles('bloom','sprout','royal')]
const DERBY_3D_SKINS = {};
(DERBY_CATALOG.animals || []).forEach(a => {
    const extras = (a.styles || []).map(s => s.id);
    DERBY_3D_SKINS[a.id] = { own: a.skin || null, all: [a.skin, 'gentleman', ...extras].filter(Boolean) };
});
const SKIN_THEME_RULES = [
    [/gentleman|tophat|pilot|anchor|chef|mail|knight|vampire|wizard|reporter/, 'gentleman'],
    [/cherry|wreath|aloha|strawberry|peach|dragonfruit|meringue|coral|yarn/, 'bloom'],
    [/matcha|bamboo|kiwi|mint|melon|garden|samgyeop|orc|yuja|bamsong|gyul|apple/, 'sprout'],
    [/crown|icequeen|royal|gpu|esports|progamer|rgb|honey|maneki|frostknight|zhu|angry|jetpack|lava|ember/, 'royal']
];
// 2D 데구리 장착 스킨 → 3D 지원 스킨 ID 매핑 (시뮬레이션 결과와 무관, reveal 시점 외형 전용)
function resolve3dSkin(creature, entry) {
    if (!entry || typeof entry.skin !== 'string') return null;
    const spec = DERBY_3D_SKINS[creature];
    if (!spec || !spec.all.length) return null;
    if (spec.all.includes(entry.skin)) return entry.skin;
    const key = String(entry.skin).toLowerCase();
    if (creature === 'turtle' && key === 'ocean' && spec.all.includes('mint')) return 'mint';
    if (creature === 'panda' && (key === 'red' || key === 'mochi' || key === 'malang') && spec.own) return spec.own;
    if (creature === 'penguin' && (key === 'fluffy' || key === 'downy' || key === 'swimmer') && spec.own) return spec.own;
    for (const [re, target] of SKIN_THEME_RULES) {
        if (re.test(key) && spec.all.includes(target)) return target;
    }
    const raw = String(entry.id || entry.skin);
    let h = 0;
    for (let i = 0; i < raw.length; i++) h = (Math.imul(h, 31) + raw.charCodeAt(i)) >>> 0;
    return spec.all[h % spec.all.length];
}
// 동물을 고른 사람들 중 데구리 스킨을 장착한 사람이 있으면 결정론적으로 3D 스킨 선택(비밀 픽 유지: reveal 에서만 호출)
function pickRunnerSkin(gameState, creature, pickers, seed) {
    if (!Array.isArray(pickers) || !pickers.length || typeof deguri.equippedSkin !== 'function') return null;
    const candidates = [];
    for (const name of pickers) {
        const entry = deguri.equippedSkin(gameState, name, creature);
        const mapped = resolve3dSkin(creature, entry);
        if (mapped) candidates.push(mapped);
    }
    if (!candidates.length) return null;
    return candidates.length === 1 ? candidates[0] : candidates[Math.abs(seed) % candidates.length];
}

// ─── 공유 상수 (js/derby.js 상단과 반드시 동일 값) ───
const COUNTDOWN_MS = 1000;        // reveal 뒤 재생 시작까지 여유(전송 지연 흡수) — 클라가 이만큼 늦게 재생을 시작하므로 종료 타이머에 가산. 3·2·1 은 인트로 안에 있다
const RESULT_HOLD_MS = 500;       // 재생 끝 뒤 결과 카드 전 여유
const DERBY_MIN_PLAYERS = IS_LOCAL_DEV ? 1 : 2;   // 로컬 개발 서버에선 혼자서도 출발
const HISTORY_MAX = 100;
const RUNNER_MIN = 4;             // 한 판에 달리는 동물 수 — 경마 HORSE_COUNT_MIN/MAX 와 같은 범위
const RUNNER_MAX = 6;
const XMAS_LINEUP = ['penguin', 'ribbonpig', 'panda', 'hamster'];   // 크리스마스 이벤트(관리자 이벤트 1225) 동안 달리는 네 마리 — 산타·루돌프 차림이 있는 동물(js/derby-headwear.js XMAS)
const MODES = ['long', 'short'];  // 방장이 고르는 경주 방식: 장거리(산삼 연출 전부) · 단거리(짧은 코스, 아이템·기술 없이)
const DEFAULT_MODE = 'long';
const REMATCH_MODE = 'short';     // 동점·당첨자 없음 재경기는 늘 단거리
const REMATCH_AUTO_START_MS = HORSE_REMATCH_AUTO_START_MS;   // 경마와 같은 값(기본 30초, 같은 환경변수)
const CREATURE_NAMES = { hedgehog: '고슴도치', turtle: '거북이', panda: '판다', hamster: '햄스터', pufferfish: '복어', raccoon: '너구리', rabbit: '토끼', ribbonpig: '돼지', cat: '고양이', penguin: '펭귄' };

const animalName = c => CREATURE_NAMES[c] || c;
// 받침 있으면 a, 없으면 b (이/가, 을/를, 은/는)
function josa(word, a, b) {
    const ch = String(word || '').slice(-1).charCodeAt(0);
    if (ch < 0xAC00 || ch > 0xD7A3) return b;
    return (ch - 0xAC00) % 28 ? a : b;
}
const pickOne = arr => arr[Math.floor(Math.random() * arr.length)];   // 서버 RNG(자동 배정·출전 동물)

function clearTimers(mb) {
    if (mb.endTimeout) { clearTimeout(mb.endTimeout); mb.endTimeout = null; }
}

function readyNames(gameState) {
    return (gameState.readyUsers || []).filter(name => gameState.users.some(u => u.name === name));
}
// 이번 판 출전 동물(서로 다른 종 RUNNER_MIN~MAX 마리). 없으면 뽑는다 — 판이 끝나면 비워서 다음 판에 새로 뽑힌다
// 크리스마스 이벤트가 켜지거나 꺼지면 경주 중이 아닐 때 다시 뽑는다
function ensureLineup(mb) {
    const xmas = isChristmas();
    if (Array.isArray(mb.lineup) && mb.lineup.length >= RUNNER_MIN && (mb.phase === 'playing' || !!mb.lineupXmas === xmas)) return mb.lineup;
    mb.lineupXmas = xmas;
    const n = xmas ? XMAS_LINEUP.length : RUNNER_MIN + Math.floor(Math.random() * (RUNNER_MAX - RUNNER_MIN + 1));
    const pool = (xmas ? XMAS_LINEUP : CREATURES).slice();
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    mb.lineup = pool.slice(0, n);
    return mb.lineup;
}
// 준비한 사람의 고르기·투표만 센다(준비를 풀면 빠지고, 다시 준비하면 돌아온다). 고르기는 서버 안에서만 — 밖으로는 stateFor 가 가린다
function activePicks(gameState) {
    const mb = gameState.derby, lineup = ensureLineup(mb), out = {};
    readyNames(gameState).forEach(n => { if (lineup.includes(mb.picks[n])) out[n] = mb.picks[n]; });
    return out;
}
function activeVotes(gameState) {
    const mb = gameState.derby, max = ensureLineup(mb).length, out = {};
    readyNames(gameState).forEach(n => { const r = mb.votes && mb.votes[n]; if (Number.isInteger(r) && r >= 1 && r <= max) out[n] = r; });
    return out;
}
function unpickedNames(gameState) {
    const picks = activePicks(gameState);
    return readyNames(gameState).filter(name => !picks[name]);
}
// 2명 이상이 모두 같은 동물 — 운명을 같이 해서 경주가 의미 없다(끝없는 동점)
function allSame(picks) {
    const v = Object.values(picks);
    return v.length >= 2 && new Set(v).size === 1;
}

// opts.scheduled — 예약 발화(재경기 자동 시작): 안 고른 사람은 자동 배정하므로 막지 않는다. opts.force — 방장이 자동 배정을 허락.
// 모두 같은 동물이어도 막지 않는다(막으면 그 사실이 새어 나간다) — 출발 때 settlePicks 가 다시 나눈다
function canStartDerby(room, gameState, opts) {
    if (room.gameType !== 'derby') return '데리스 방이 아닙니다!';
    const mb = gameState.derby;
    if (!mb) return '데리스 방이 아닙니다!';
    if (mb.phase !== 'idle' && mb.phase !== 'finished') return '이미 게임이 진행 중입니다!';
    if (readyNames(gameState).length < DERBY_MIN_PLAYERS) return `준비한 인원이 ${DERBY_MIN_PLAYERS}명 이상이어야 합니다!`;
    if (opts && (opts.scheduled || opts.force)) return null;
    const unpicked = unpickedNames(gameState);
    if (unpicked.length) return `${unpicked.join(', ')}님이 아직 동물을 안 골랐어요.`;
    return null;
}

// 참가자 동물 확정: 고른 건 그대로, 안 고른 사람은 출전 동물 중 무작위(경마 startHorse 자동 배정).
// 그래도 2명 이상이 모두 같으면 전원을 출전 동물 중 무작위로 다시 나눈다 — 서로 다른 동물이 2마리 이상 나올 때까지 다시 뽑는다
function settlePicks(participants, chosen, lineup) {
    const picks = {}, auto = [];
    participants.forEach(name => {
        if (lineup.includes(chosen[name])) picks[name] = chosen[name];
        else { picks[name] = pickOne(lineup); auto.push(name); }
    });
    let redistributed = false;
    if (allSame(picks) && lineup.length > 1) {
        redistributed = true;
        do { participants.forEach(name => { picks[name] = pickOne(lineup); }); } while (allSame(picks));
    }
    return { picks, auto, redistributed };
}

// 등수 투표 → 당첨 등수(경마 startHorse 와 같은 규칙). 표가 고른 동물 수보다 크면 그 표만 무효. 유효 표가 없으면 rank null(= 고른 동물 중 꼴등)
// 출전 동물 수(lineupCount)와 같은 표는 화면의 '꼴등' 단추다 — 안 고른 동물은 안 달리므로 고른 동물 중 꼴등으로 센다
function decideTargetRank(votes, pickedCount, lineupCount) {
    const raw = Object.values(votes || {}), votedLast = raw.includes(lineupCount);
    const all = raw.map(r => r === lineupCount ? pickedCount : r);
    const label = r => votedLast && r === pickedCount ? `꼴등(${r}등)` : `${r}등`;
    const valid = all.filter(r => Number.isInteger(r) && r >= 1 && r <= pickedCount);
    let rank = null, segments = null, reason;
    if (valid.length) {
        const tally = {};
        valid.forEach(r => { tally[r] = (tally[r] || 0) + 1; });
        segments = Object.keys(tally).map(r => ({ rank: Number(r), count: tally[r] })).sort((a, b) => a.rank - b.rank);
        let pick = Math.floor(Math.random() * valid.length);   // 득표 비례 가중 랜덤(서버)
        for (const seg of segments) { if (pick < seg.count) { rank = seg.rank; break; } pick -= seg.count; }
    }
    if (!all.length) reason = '아무도 투표하지 않아 고른 동물 중 꼴등이 당첨이에요';
    else if (!valid.length) reason = `고른 동물이 ${pickedCount}마리뿐이라 ${pickedCount + 1}등 이상 표는 무효예요 — 고른 동물 중 꼴등이 당첨이에요`;
    else if (segments.length === 1) reason = `투표가 ${label(rank)}에만 몰려 ${rank}등 당첨 확정`;
    else reason = `룰렛 추첨 결과 ${label(rank)} 당첨`;
    return { rank, segments, reason };
}

// 당첨자 판정(경마 getWinnersByRule). rankings = 달린 동물(= 누가 고른 동물)만의 순위, picks = { 이름: 동물 }.
// 표 없음 = 꼴등. outcome: single(한 명) | tie(동점 → 당첨자들 재경기). 달린 동물은 모두 누가 골랐으므로 '당첨자 없음'은 생기지 않는다(지킴 줄만 둔다)
function judge(rankings, picks, votedRank) {
    const targetRank = votedRank != null ? votedRank : rankings.length;
    const target = rankings.find(r => r.rank === targetRank) || null;
    const winners = target ? Object.keys(picks).filter(n => picks[n] === target.creature) : [];
    const outcome = winners.length === 1 ? 'single' : winners.length > 1 ? 'tie' : 'none';
    return { targetRank, winners, outcome, autoReady: outcome === 'tie' ? winners.slice() : [] };
}

// 시작 실행 — socket 을 참조하지 않는다. 수동 시작(socket.on)과 재경기 예약 발화(socket/scheduled-start.js)가 같은 경로를 탄다.
// ctx 는 { rooms, updateRoomsList, triggerAutoOrder? } 만 보장된다(예약 발화 경로)
function startDerby(room, gameState, io, ctx) {
    const mb = gameState.derby;
    // 수동 시작이 재경기 예약을 앞질렀으면 예약을 풀고 알린다(경마와 같이). 예약 발화는 fire()가 이미 비우고 들어온다
    if (gameState.scheduledStartAt) {
        const label = scheduled.formatWallClock(gameState.scheduledStartAt);
        gameState.scheduledStartAt = null;
        scheduled.broadcastSchedule(io, room, gameState);
        scheduled.roomNotice(io, room, gameState, `${label} 예약을 취소하고 지금 바로 시작합니다.`);
    }
    const ready = readyNames(gameState);
    const participants = gameState.users.filter(u => ready.includes(u.name)).map(u => u.name);
    participants.forEach(name => {
        if (!gameState.everPlayedUsers.includes(name)) gameState.everPlayedUsers.push(name);
    });
    gameState.orderAutoTriggered = false;

    const lineup = ensureLineup(mb).slice();
    const { picks, auto, redistributed } = settlePicks(participants, activePicks(gameState), lineup);
    if (auto.length && !redistributed) scheduled.roomNotice(io, room, gameState, `${auto.join(', ')}님이 동물을 고르지 않아 자동으로 골라 드렸어요.`);
    if (redistributed) scheduled.roomNotice(io, room, gameState, '모두 같은 동물을 골라서 무작위로 다시 나눴어요.');
    Object.assign(mb.picks, picks);

    const pickedCount = new Set(Object.values(picks)).size;
    const votes = {};
    participants.forEach(n => { if (mb.votes && mb.votes[n] != null) votes[n] = mb.votes[n]; });
    const vote = decideTargetRank(votes, pickedCount, lineup.length);
    const wasRematch = !!mb.rematch;
    const mode = wasRematch ? REMATCH_MODE : (MODES.includes(mb.mode) ? mb.mode : DEFAULT_MODE);
    mb.rematch = false;

    const seed = Math.floor(Math.random() * 2147483647);   // 서버 RNG 허용(시드 생성)
    clearTimers(mb);

    // 달리는 건 누가 고른 동물만(경마 unbetted_stop). idx = 계산 순번, gate = 출전 번호(0부터, 화면 1번부터) = 출발 칸.
    // owner 칸 = 화면 이름표용 동물 이름, pickers = 그 동물을 고른 사람(이제 공개). bench = 아무도 안 고른 동물 — 출발문에 앉아 있기만
    const players = [], bench = [];
    lineup.forEach((c, gate) => {
        const pickers = participants.filter(n => picks[n] === c);
        if (pickers.length) players.push({ idx: players.length, gate, id: c, owner: animalName(c), creature: c, colorIdx: gate, pickers });
        else bench.push({ gate, id: c, owner: animalName(c), creature: c, colorIdx: gate });
    });
    let race;
    try {
        race = sim.simulate(players, seed, mode);
    } catch (e) {
        console.warn('[데리스] 시뮬 실패:', e.message);
        io.to(room.roomId).emit('derby:gameAborted', { reason: '게임 준비 중 오류가 발생했습니다.' });
        io.to(room.roomId).emit('derby:error', '게임 준비 중 오류가 발생했습니다. 다시 시도해주세요.');
        return;
    }
    // 보유 데구리 장착 스킨 → 3D 주자 외형 연동 (시뮬 종료 후 reveal 시점에만 부착: 출발 전 비밀 픽 유출 0%, 물리 결과 영향 0%)
    players.forEach((p, idx) => {
        const skin = pickRunnerSkin(gameState, p.creature, p.pickers, seed + idx * 17);
        if (skin) p.skin = skin;
    });
    const rankings = sim.rankRunners(players, race.finishOrder).map(r => ({ ...r, gate: players[r.idx].gate, name: animalName(r.creature), pickers: players[r.idx].pickers }));
    const j = judge(rankings, picks, vote.rank);   // 다시 나눈 뒤의 고르기로 판정·기록한다
    // 인트로 + 경주(큰 기술 컷인의 느린 화면 포함) + 단상 — 화면도 같은 계산으로 같은 길이. 결승 다툼·사진 판정은 당첨 등수 기준이라 그 값을 같이 넣는다
    const pl = timing.plan({ ...race, result: { targetRank: j.targetRank } });

    mb.phase = 'playing';
    mb.isActive = true;
    mb.participants = participants.slice();
    mb.seed = seed;
    const result = {
        targetRank: j.targetRank, voted: vote.rank != null, reason: vote.reason, roulette: vote.segments,
        winners: j.winners, outcome: j.outcome, autoReady: j.autoReady,
        rankings, picks: { ...picks }, rematch: wasRematch, redistributed, autoPicked: auto
    };
    const payload = {
        round: mb.round + 1,                          // 이 판이 끝날 때 gameEnd.round 와 같다
        countdownMs: COUNTDOWN_MS,
        durationMs: pl.totalMs,                       // 재생 시작부터 단상·전광판까지
        introMs: Math.round(pl.introS * 1000), raceMs: Math.round(pl.raceS * 1000), podiumMs: Math.round((pl.dipS + pl.podiumS) * 1000),
        ...race,                                      // 타임라인: mode·course·L·laneCount·simMs·sampleMs·frames·states·hp·events·finishOrder·finT…
        players, bench,
        result
    };
    mb.timeline = payload;    // server-only (rooms.js 재진입 마스킹 화이트리스트 밖)
    mb.result = result;
    mb.startedAt = Date.now();

    io.to(room.roomId).emit('derby:reveal', payload);
    const label = (mode === 'short' ? '단거리' : '장거리') + (wasRematch ? ' 재경기' : '');
    scheduled.roomNotice(io, room, gameState, `${label} 출발! ${vote.reason}.`);
    console.log(`[데리스] 방 ${room.roomName} 시작 - ${mode} 달림 ${players.length}마리(쉼 ${bench.length}) / 참가 ${participants.length}명 / ${j.targetRank}등 → ${j.outcome} ${j.winners.join(',')} / 길이=${payload.durationMs}ms`);
    mb.endTimeout = setTimeout(() => {
        if (!ctx.rooms[room.roomId]) return;
        endGame(room, gameState, io, ctx);
    }, COUNTDOWN_MS + payload.durationMs + RESULT_HOLD_MS);

    ctx.updateRoomsList();
}

function endGame(room, gameState, io, ctx) {
    const mb = gameState.derby;
    clearTimers(mb);
    const result = mb.result || { winners: [], rankings: [], outcome: 'none', autoReady: [] };
    const rankings = result.rankings || [];

    const dbPlayers = (mb.participants || []).filter(name => gameState.users.some(u => u.name === name));
    if (dbPlayers.length === 0) {
        mb.phase = 'idle'; mb.isActive = false;
        mb.lineup = null; mb.picks = {}; mb.votes = {};
        io.to(room.roomId).emit('derby:gameAborted', { reason: '참가자가 모두 나갔습니다.' });
        ctx.updateRoomsList();
        return;
    }

    mb.phase = 'finished';
    mb.isActive = false;
    mb.round++;
    mb.history.push({ round: mb.round, targetRank: result.targetRank, winners: result.winners, outcome: result.outcome, timestamp: new Date().toISOString() });
    if (mb.history.length > HISTORY_MAX) mb.history = mb.history.slice(-HISTORY_MAX);

    // 재경기: 동점 = 당첨자들 자동 준비. 2명 이상이면 30초 뒤 단거리로 자동 시작
    const autoReady = (result.autoReady || []).filter(n => gameState.users.some(u => u.name === n));
    const rematchAt = autoReady.length >= 2 ? Date.now() + REMATCH_AUTO_START_MS : null;

    mb.lastEnd = {   // gameEnd 를 놓친 화면에는 requestState 로 다시 준다
        targetRank: result.targetRank, reason: result.reason, winners: result.winners, outcome: result.outcome, autoReady,
        rankings, round: mb.round, rematchAt, rematchMs: rematchAt ? REMATCH_AUTO_START_MS : 0
    };
    io.to(room.roomId).emit('derby:gameEnd', mb.lastEnd);
    deguri.awardRaceCoins(io, room, gameState, mb);   // 한 판 참여 코인 — 데구리와 같은 지갑·같은 액수

    // 결과 알림(채팅). 이름이 문구에 들어가므로 roomNotice(isHtml 없음)
    const target = rankings.find(r => r.rank === result.targetRank);
    const tName = target ? target.name : '';
    if (result.outcome === 'single') scheduled.roomNotice(io, room, gameState, `${result.winners[0]}님이 고른 ${tName}${josa(tName, '이', '가')} ${result.targetRank}등! ${result.winners[0]}님 당첨이에요.`);
    else if (result.outcome === 'tie') scheduled.roomNotice(io, room, gameState, `동점! ${result.winners.join(', ')}님이 고른 ${tName}${josa(tName, '이', '가')} ${result.targetRank}등이에요. ${rematchAt ? '한 판 더 하시라고 자동 준비해 드렸어요.' : '동점자가 나가서 재경기는 없어요.'}`);
    else scheduled.roomNotice(io, room, gameState, '당첨자가 없습니다.');   // 지킴 줄 — 달린 동물은 모두 누가 골랐다

    recordGamePlay('derby', dbPlayers.length, room.serverId || null);
    // 서버 기록은 당첨이 한 명으로 정해진 판만(경마와 같이 — 동점은 재경기로 이어진다). 당첨 = 벌칙이라 isWinner = 당첨 아님
    if (room.serverId && result.outcome === 'single') {
        const sessionId = generateSessionId('derby', room.serverId);
        const loser = result.winners[0];
        const rankOf = name => { const r = rankings.find(x => x.creature === (result.picks || {})[name]); return r ? r.rank : 0; };
        Promise.all(dbPlayers.map(name => {
            const isWinner = name !== loser;
            const r = rankOf(name);
            return recordServerGame(room.serverId, name, r, 'derby', isWinner, sessionId, r);
        })).then(() => recordGameSession({
            serverId: room.serverId, sessionId, gameType: 'derby',
            gameRules: `rank-${result.targetRank}${result.voted ? '-voted' : '-last-picked'}`,   // 당첨 등수(투표 룰렛 / 표 없음 = 고른 동물 중 꼴등)
            winnerName: dbPlayers.find(n => n !== loser) || null,
            participantCount: dbPlayers.length
        })).catch(e => console.warn('[데리스] DB 기록 실패:', e.message));
    }

    console.log(`[데리스] 방 ${room.roomName} 종료 - ${result.targetRank}등 ${result.outcome} ${(result.winners || []).join(',')}`);
    if (result.outcome === 'single' && ctx.triggerAutoOrder) ctx.triggerAutoOrder(gameState, room);

    // 다음 판: 새 출전 동물, 고르기·투표 비움. 자동 리셋 없음 — 시상대 화면은 방장이 [다음 판 준비]를 누르거나 다음 판을 시작할 때까지 남는다
    mb.lineup = null; ensureLineup(mb);
    mb.picks = {}; mb.votes = {};
    gameState.readyUsers = autoReady.slice();
    gameState.users.forEach(u => { u.isReady = autoReady.includes(u.name); });
    io.to(room.roomId).emit('readyUsersUpdated', gameState.readyUsers);
    autoReady.forEach(name => { const u = gameState.users.find(x => x.name === name); if (u) io.to(u.id).emit('readyStateChanged', { isReady: true }); });
    if (rematchAt) {
        mb.rematch = true;
        gameState.scheduledStartAt = rematchAt;
        scheduled.broadcastSchedule(io, room, gameState);
        scheduled.roomNotice(io, room, gameState, `단거리 재경기를 ${Math.round(REMATCH_AUTO_START_MS / 1000)}초 뒤 자동으로 시작해요. 동물을 고르지 않으면 자동으로 골라 드려요.`);
    }
    emitState(io, room, gameState);
    ctx.updateRoomsList();
}

// 다음 판 리셋 — 출전 동물·고르기·투표는 유지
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

// 한 사람에게 보낼 상태. 고르기는 비밀(경마 selectHorse): picks 는 내 것만, pickedUsers 는 고른 사람 이름만(무엇을 골랐는지 없음).
// 투표는 경마처럼 모두 공개. preview = 대기 화면에 세울 출전 동물(고른 사람 표시 없음)
function stateFor(gameState, name) {
    const mb = gameState.derby;
    const lineup = ensureLineup(mb), picks = activePicks(gameState);
    const mine = name && picks[name] ? { [name]: picks[name] } : {};
    return {
        phase: mb.phase, picks: mine, pickedUsers: Object.keys(picks), votes: activeVotes(gameState), lineup: lineup.slice(),
        mode: MODES.includes(mb.mode) ? mb.mode : DEFAULT_MODE, rematch: !!mb.rematch,
        minPlayers: DERBY_MIN_PLAYERS, christmas: isChristmas(), preview: { players: lineup.map((c, i) => ({ idx: i, id: c, owner: animalName(c), creature: c, colorIdx: i })) }
    };
}
// 방 전원에게 각자 몫으로. me = { socket, name } 이면 그 사람에게 내 장착값(myEquip)도(둥둥라이더와 같은 규칙 — socket/deguri.js 가 부른다)
function emitState(io, room, gameState, me) {
    gameState.users.forEach(u => {
        const st = stateFor(gameState, u.name);
        if (me && me.name === u.name) st.myEquip = deguri.equippedIds(gameState.deguri, u.name);
        io.to(u.id).emit('derby:stateUpdated', st);
    });
}

module.exports = (socket, io, ctx) => {
    const { getCurrentRoom, getCurrentRoomGameState } = ctx;
    ctx.emitDerbyStateUpdated = (room, gameState, me) => emitState(io, room, gameState, me);   // 데구리 지갑(socket/deguri.js)이 장착·계정 적재 뒤 부른다

    function context() {
        const gameState = getCurrentRoomGameState();
        const room = getCurrentRoom();
        if (!gameState || !room || room.gameType !== 'derby' || !gameState.derby) return null;
        return { gameState, room, mb: gameState.derby, user: gameState.users.find(u => u.id === socket.id) };
    }
    const isReady = c => readyNames(c.gameState).includes(c.user.name);

    // 동물 고르기 (준비한 사람, 경주 중 아님). 같은 동물을 다시 누르면 취소(경마 selectHorse)
    socket.on('derby:pick', (data) => {
        if (!ctx.checkRateLimit()) return;
        if (!data || typeof data.creatureId !== 'string') return;
        const c = context();
        if (!c || !c.user) return;
        if (c.mb.phase === 'playing') { socket.emit('derby:error', '경주 중에는 동물을 고를 수 없습니다.'); return; }
        if (!isReady(c)) { socket.emit('derby:error', '먼저 준비를 해주세요!'); return; }
        if (!ensureLineup(c.mb).includes(data.creatureId)) { socket.emit('derby:error', '이번 판에 달리지 않는 동물입니다.'); return; }
        if (c.mb.picks[c.user.name] === data.creatureId) delete c.mb.picks[c.user.name];
        else c.mb.picks[c.user.name] = data.creatureId;
        emitState(io, c.room, c.gameState);
    });

    // "N등 당첨" 투표 (준비한 사람, 경주 중 아님). 같은 등수를 다시 누르면 취소(경마 voteRank)
    socket.on('derby:vote', (data) => {
        if (!ctx.checkRateLimit()) return;
        const c = context();
        if (!c || !c.user) return;
        if (c.mb.phase === 'playing') { socket.emit('derby:error', '경주 중에는 투표할 수 없습니다.'); return; }
        if (!isReady(c)) { socket.emit('derby:error', '먼저 준비를 해주세요!'); return; }
        const rank = data && data.rank;
        if (!Number.isInteger(rank) || rank < 1 || rank > ensureLineup(c.mb).length) { socket.emit('derby:error', '유효하지 않은 등수입니다!'); return; }
        if (!c.mb.votes) c.mb.votes = {};
        if (c.mb.votes[c.user.name] === rank) delete c.mb.votes[c.user.name];
        else c.mb.votes[c.user.name] = rank;
        emitState(io, c.room, c.gameState);
    });

    // 경주 방식 (방장, 경주 중 아님) — 장거리 / 단거리 (경마 setTrackLength)
    socket.on('derby:setMode', (data) => {
        if (!ctx.checkRateLimit()) return;
        const c = context();
        if (!c || !c.user) return;
        if (!c.user.isHost) { socket.emit('derby:error', '방장만 경주 방식을 바꿀 수 있습니다.'); return; }
        if (c.mb.phase === 'playing') { socket.emit('derby:error', '경주 중에는 바꿀 수 없습니다.'); return; }
        const mode = data && data.mode;
        if (!MODES.includes(mode)) { socket.emit('derby:error', '없는 경주 방식입니다.'); return; }
        c.mb.mode = mode;
        emitState(io, c.room, c.gameState);
    });

    // 다음 판 준비 (호스트, finished) — 걸려 있던 재경기 자동 시작도 같이 푼다(경마 dropScheduledStart)
    socket.on('derby:reset', () => {
        if (!ctx.checkRateLimit()) return;
        const c = context();
        if (!c) return;
        if (!c.user || !c.user.isHost) { socket.emit('derby:error', '방장만 다음 판을 준비할 수 있습니다.'); return; }
        if (c.mb.phase !== 'finished') return;
        resetDerby(c.mb);
        c.mb.rematch = false;
        if (scheduled.cancelSchedule(c.gameState)) scheduled.broadcastSchedule(io, c.room, c.gameState);
        io.to(c.room.roomId).emit('derby:roundReset');
        emitState(io, c.room, c.gameState);
        ctx.updateRoomsList();
    });

    // 방장이 재경기 예약을 취소하면(예약은 socket/shared.js 가 먼저 푼다) 다음 판은 재경기가 아니다
    socket.on('cancelScheduledStart', () => {
        if (!ctx.checkRateLimit()) return;
        const c = context();
        if (c && !c.gameState.scheduledStartAt) c.mb.rematch = false;
    });

    // 입장/재입장 시 상태 요청 — 요청 소켓에만 응답. 경주 중이면 phase:'playing' + 경과 시간만(타임라인·결과는 안 보낸다 — 클라는 '진행 중' 화면)
    socket.on('derby:requestState', () => {
        if (!ctx.checkRateLimit()) return;
        const c = context();
        if (!c) return;
        const st = { ...stateFor(c.gameState, c.user && c.user.name), myEquip: c.user ? deguri.equippedIds(c.gameState.deguri, c.user.name) : {} };
        if (c.mb.phase === 'playing' && c.mb.startedAt) st.elapsedMs = Date.now() - c.mb.startedAt;
        if (c.mb.phase === 'finished') st.gameEnd = c.mb.lastEnd;   // 끊긴 사이 gameEnd 를 놓쳐 아직 '경주 중'인 화면용
        if (c.gameState.scheduledStartAt) st.scheduledStartAt = c.gameState.scheduledStartAt;
        socket.emit('derby:stateUpdated', st);
        // 로그인 계정이 아직 방에 적재되지 않았으면 DB 장착 스킨을 조용히 불러 둔다(DB 미설정 로컬에선 무동작 폴백, 남에게 노출 안 함)
        if (c.user && socket.authedUserId && typeof deguri.loadUserAccount === 'function') {
            deguri.loadUserAccount(c.room, c.gameState, c.user).catch(e => console.warn('[데리스] 계정 스킨 적재 실패:', e.message));
        }
    });

    // 게임 시작 (호스트). 모두 같은 동물이어도 막지 않는다 — 출발 때 무작위로 다시 나눈다
    socket.on('derby:start', (data) => {
        if (!ctx.checkRateLimit()) return;
        const c = context();
        if (!c) return;
        if (!c.user || !c.user.isHost) { socket.emit('derby:error', '방장만 게임을 시작할 수 있습니다!'); return; }
        const force = !!(data && data.force === true);
        const reason = canStartDerby(c.room, c.gameState, { force });
        if (reason) { socket.emit('derby:error', reason); return; }
        startDerby(c.room, c.gameState, io, ctx);
    });
};

// 예약 발화(socket/scheduled-start.js)와 테스트용
module.exports.canStart = (room, gameState, opts) => {
    const reason = canStartDerby(room, gameState, opts);
    if (reason && gameState.derby) gameState.derby.rematch = false;   // 발화 거절 — 예약은 이미 풀렸으니 다음 판은 재경기가 아니다
    return reason;
};
module.exports.start = startDerby;
module.exports.COUNTDOWN_MS = COUNTDOWN_MS;
module.exports.RESULT_HOLD_MS = RESULT_HOLD_MS;
module.exports.REMATCH_AUTO_START_MS = REMATCH_AUTO_START_MS;
module.exports.RUNNER_MIN = RUNNER_MIN;
module.exports.RUNNER_MAX = RUNNER_MAX;
module.exports.rules = { settlePicks, decideTargetRank, judge, allSame, resolve3dSkin, pickRunnerSkin };
