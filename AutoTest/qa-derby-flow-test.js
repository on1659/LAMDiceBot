// 데리스 종단 테스트 (docs/goal/deguri-race-3d.md Tests) — 경마식 규칙(출전 동물 고르기·등수 투표·장거리/단거리·재경기)
// 사용: node AutoTest/qa-derby-flow-test.js [port=5193]   — 서버를 먼저 띄운다(socket/* 를 고쳤으면 재시작). 로컬(DEV_GAMES 열림) 기준
// 기다리는 시간은 서버가 보낸 값(durationMs·countdownMs·scheduledStartAt)과 socket/derby.js 상수에서 정한다. 전체 4~6분.
//  A) 방 만들기·입장 → 출전 동물 4~6마리(서로 다른 종) · 방식 기본 장거리 · 손님 방식 바꾸기 거부 · 방장 단거리↔장거리
//     준비 전 고르기 거부 · 출전 안 한 동물 거부 · 고르기/다시 누르면 취소 · 투표/다시 누르면 취소 · 없는 등수 거부
//     비밀: 다른 소켓의 stateUpdated·getCurrentRoom 에 남의 동물이 없다(고른 사람 이름만) — reveal 전까지 전 구간 감시
//  모든 판: 고른 동물만 달린다(제 출발 칸), 안 고른 동물은 bench, 순위·당첨 등수는 달린 동물끼리 → 당첨 등수는 늘 누가 고른 동물
//  B) 장거리 보통 경주: 손님 시작 거부 · reveal 두 봇 동일·시드 없음·재생 길이 = 서버 durationMs · 고른 사람 공개 · 당첨 판정이 순위와 맞음
//     · 이웃 결승 간격 ≥ FINISH_GAP_MIN · 진행 중 마스킹 · 경주 중 고르기 거부 · gameEnd = reveal 결과 · 브라우저 탭(/race) 같은 reveal·페이지 오류 없음
//  C) 모두 같은 동물: 시작이 막히지 않음 → 무작위로 다시 나눔(서로 다른 2마리 이상) + 알림 + 단거리(멈춤 없음)
//  D) 동점 → 자동 준비 + 재경기 예약(≈30초) · 방장이 장거리로 바꿔도 재경기는 단거리 · 안 고른 사람 자동 배정 · 재경기 결과
const io = require('socket.io-client');
const TM = require('../js/derby-timing');
const sim = require('../socket/derby-sim');
const derby = require('../socket/derby');
const URL = 'http://localhost:' + (parseInt(process.argv[2], 10) || 5193);
const SERVER_ONLY = ['timeline', 'seed', 'result', 'startedAt', 'endTimeout', 'votes', 'lineup'];
const SLACK_MS = 6000;
const SHORT_S = [29, 39];
const wait = ms => new Promise(r => setTimeout(r, ms));
const once = (s, ev, to, pred) => new Promise((res, rej) => {
    const t = setTimeout(() => { s.off(ev, h); rej(new Error('timeout ' + ev)); }, to || 8000);
    const h = d => { if (pred && !pred(d)) return; clearTimeout(t); s.off(ev, h); res(d); };
    s.on(ev, h);
});
let fails = 0;
const check = (c, label, extra) => { console.log((c ? 'PASS' : 'FAIL') + ': ' + label + (extra !== undefined ? '  [' + extra + ']' : '')); if (!c) fails++; };
async function connect() { const s = io(URL, { transports: ['websocket'] }); await once(s, 'connect'); return s; }
const errOf = (s, to) => once(s, 'derby:error', to || 2500).catch(() => null);
// 경마 unbetted_stop: 달리는 건 누가 고른 동물만(제 출발 칸 gate), 안 고른 동물은 bench. 당첨 등수는 늘 누가 고른 동물에 떨어진다
function checkRunners(rv, lineup, tag) {
    const run = rv.players.map(p => p.creature), rest = (rv.bench || []).map(b => b.creature);
    check(rv.players.every((p, i) => p.idx === i && p.pickers.length > 0 && p.gate === lineup.indexOf(p.creature)) && JSON.stringify(run.concat(rest).sort()) === JSON.stringify(lineup.slice().sort())
        && (rv.bench || []).every(b => !Object.values(rv.result.picks).includes(b.creature)), tag + ': 고른 동물만 달리고(제 칸) 안 고른 동물은 쉼', run.join(',') + ' / 쉼 ' + rest.join(','));
    check(rv.frames[0].length === rv.players.length * 3 && rv.finishOrder.length === rv.players.length && rv.result.rankings.length === rv.players.length, tag + ': 순위는 달린 동물끼리');
    const t = rv.result.rankings.find(r => r.rank === rv.result.targetRank);
    check(t && t.pickers.length > 0 && rv.result.outcome !== 'none' && rv.result.targetRank <= rv.players.length, tag + ': 당첨 등수 = 누가 고른 동물', rv.result.targetRank + '등 ' + (t && t.name));
}

(async () => {
    const uniq = Date.now().toString(36).slice(-4);
    const names = ['qa방장', 'qa손1', 'qa손2', 'qa손3'].map(n => n + uniq);
    const [H, G1, G2, G3] = names;
    const host = await connect();
    host.emit('createRoom', { userName: H, roomName: 'qa데리스' + uniq, isPrivate: false, gameType: 'derby', expiryHours: 1, deviceId: 'qa-' + H, tabId: 'qa-t' + H });
    const created = await once(host, 'roomCreated');
    const roomId = created.roomId;
    const bots = [host];
    let joined = null;
    for (const n of [G1, G2, G3]) {
        const s = await connect();
        s.emit('joinRoom', { roomId, userName: n, isHost: false, password: '', deviceId: 'qa-' + n, tabId: 'qa-t' + n });
        joined = await once(s, 'roomJoined');
        bots.push(s);
    }
    const [, g1, g2, g3] = bots;
    const by = {}; names.forEach((n, i) => { by[n] = bots[i]; });
    // 상태 추적 + 비밀 감시: 각 소켓이 받은 stateUpdated 의 picks 에 남의 이름이 있으면 누출
    const last = {}; let leaks = [];
    let revealed = false;
    bots.forEach((s, i) => s.on('derby:stateUpdated', d => {
        last[names[i]] = d;
        if (d.picks && Object.keys(d.picks).some(k => k !== names[i])) leaks.push(names[i] + '←' + JSON.stringify(d.picks));
        if (d.preview && d.preview.players.some(p => p.pickers || p.skin)) leaks.push(names[i] + '← preview.pickers/skin');
    }));
    let readyNow = (joined && joined.readyUsers) || [];   // 입장하면 자동 준비된다
    host.on('readyUsersUpdated', r => { readyNow = r || []; });
    const notices = [];
    host.on('newMessage', m => { if (m && m.isSystemMessage) notices.push(m.message); });
    const state = async (s) => { s.emit('derby:requestState'); return once(s, 'derby:stateUpdated'); };
    const setReady = async (list) => {
        await wait(400);
        for (const n of names) {
            const want = list.includes(n);
            if (want !== readyNow.includes(n)) { by[n].emit('toggleReady'); await once(host, 'readyUsersUpdated', 3000, r => (r || []).includes(n) === want).catch(() => null); }
        }
        await wait(200);
        check(names.every(n => list.includes(n) === readyNow.includes(n)), '준비 맞춤 ' + list.length + '명', readyNow.join(','));
    };

    // ── A) 대기 ──
    let st = await state(host);
    const L0 = st.lineup;
    check(Array.isArray(L0) && L0.length >= derby.RUNNER_MIN && L0.length <= derby.RUNNER_MAX && new Set(L0).size === L0.length, '출전 동물 4~6마리·서로 다른 종', L0 && L0.join(','));
    check(st.mode === 'long', '방식 기본 = 장거리', st.mode);
    g1.emit('derby:setMode', { mode: 'short' });
    check(!!(await errOf(g1)), '손님은 방식을 못 바꾼다');
    host.emit('derby:setMode', { mode: 'short' });
    st = await once(g1, 'derby:stateUpdated');
    check(st.mode === 'short', '방장 단거리 → 모두에게 반영', st.mode);
    host.emit('derby:setMode', { mode: 'long' }); await once(host, 'derby:stateUpdated');
    await setReady([]);
    host.emit('derby:pick', { creatureId: L0[0] });
    check(!!(await errOf(host)), '준비 전 고르기 거부');
    await setReady([H, G1]);
    const outsider = require('../socket/deguri').PICKABLE_CREATURES.find(c => !L0.includes(c));
    host.emit('derby:pick', { creatureId: outsider });
    check(!!(await errOf(host)), '출전 안 한 동물 거부', outsider);
    host.emit('derby:pick', { creatureId: L0[0] });
    const sh = await once(host, 'derby:stateUpdated'); await wait(300); const sg = last[G1];
    check(sh.picks[H] === L0[0], '내 고르기는 나에게 보인다');
    check(sg && !sg.picks[H] && (sg.pickedUsers || []).includes(H), '남에겐 "누가 골랐는지"만(무엇은 없음)', sg && JSON.stringify({ picks: sg.picks, pickedUsers: sg.pickedUsers }));
    host.emit('derby:pick', { creatureId: L0[0] });
    st = await once(host, 'derby:stateUpdated');
    check(!st.picks[H] && !st.pickedUsers.includes(H), '같은 동물 다시 누르면 취소');
    const upd = (s, pred) => once(s, 'derby:stateUpdated', 4000, pred).catch(() => null);
    host.emit('derby:pick', { creatureId: L0[0] }); await upd(host, d => d.picks[H] === L0[0]);
    g1.emit('derby:pick', { creatureId: L0[1] }); await upd(g1, d => d.picks[G1] === L0[1]);
    g1.emit('derby:vote', { rank: 1 }); st = await upd(g1, d => d.votes[G1] === 1);
    check(!!st, '투표 1등');
    g1.emit('derby:vote', { rank: 1 }); st = await upd(g1, d => d.votes[G1] === undefined);
    check(!!st, '같은 등수 다시 누르면 투표 취소');
    g1.emit('derby:vote', { rank: L0.length + 1 });
    check(!!(await errOf(g1)), '없는 등수 거부');
    g1.emit('derby:vote', { rank: 2 }); await upd(g1, d => d.votes[G1] === 2);
    host.emit('derby:vote', { rank: 1 }); st = await upd(g2, d => d.votes[H] === 1);
    check(!!st, '투표는 모두에게 공개(경마와 같이)');
    g2.emit('getCurrentRoom', { roomId, userName: G2, deviceId: 'qa-' + G2 });
    const curIdle = await once(g2, 'currentRoomInfo');
    const dbi = curIdle && curIdle.gameState && curIdle.gameState.derby;
    check(dbi && Object.keys(dbi.picks || {}).length === 0, 'getCurrentRoom 에 남의 고르기 없음', dbi && JSON.stringify(dbi.picks));

    // ── 브라우저 탭(있으면) ──
    let browser = null, page = null; const pageReveals = [], pageErrors = [];
    let playwright = null; try { playwright = require('playwright'); } catch (e) { playwright = null; }
    const raceOk = await fetch(URL + '/deris').then(r => r.ok).catch(() => false);
    if (raceOk && playwright) {
        browser = await playwright.chromium.launch();
        page = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
        page.on('pageerror', e => pageErrors.push(e.message));
        page.on('dialog', d => d.accept());
        await page.route('**/pagead2.googlesyndication.com/**', r => r.abort());
        page.on('websocket', ws => ws.on('framereceived', fr => {
            const s = typeof fr.payload === 'string' ? fr.payload : '';
            if (s.startsWith('42["derby:reveal"')) pageReveals.push(JSON.stringify(JSON.parse(s.slice(2))[1]));
        }));
        await page.goto(URL + '/');
        await page.evaluate(([r, n]) => { localStorage.setItem('derbyUserName', n); localStorage.setItem('pendingDerbyJoin', JSON.stringify({ roomId: r, userName: n, isPrivate: false })); }, [roomId, 'qa사람' + uniq]);
        await page.goto(URL + '/deris?joinRoom=true');
        await wait(4000);
    } else console.log('SKIP: 브라우저 부분 — ' + (!raceOk ? '/deris 없음' : 'playwright 없음'));

    // ── B) 장거리 보통 경주 ──
    g1.emit('derby:start');
    check(!!(await errOf(g1)), '손님 시작 거부');
    check(leaks.length === 0, 'reveal 전 비밀 유지(모든 소켓)', leaks.slice(0, 3).join(' | '));
    let rvH = once(host, 'derby:reveal', 10000), rvG = once(g1, 'derby:reveal', 10000);
    host.emit('derby:start', { force: true });   // 브라우저 탭 사람은 안 골라서 자동 배정
    const [a, b] = await Promise.all([rvH, rvG]);
    revealed = true;
    check(JSON.stringify(a) === JSON.stringify(b), '두 봇 reveal 동일');
    check(!JSON.stringify(a).includes('"seed"'), 'reveal 에 시드 없음');
    check(a.mode === 'long', '장거리', a.mode);
    checkRunners(a, L0, '장거리');
    check(TM.plan(JSON.parse(JSON.stringify(a))).totalMs === a.durationMs, '재생 길이 = 서버 durationMs');
    check(a.players.find(p => p.creature === L0[0]).pickers.includes(H) && a.players.find(p => p.creature === L0[1]).pickers.includes(G1), 'reveal 에서 고른 사람 공개');
    const R = a.result, rk = R.rankings;
    const tgt = rk.find(r => r.rank === R.targetRank);
    check(R.voted && [1, 2].includes(R.targetRank), '투표(1·2등)로 당첨 등수', R.targetRank + ' ' + R.reason);
    const expWin = Object.keys(R.picks).filter(n => R.picks[n] === tgt.creature);
    check(JSON.stringify(R.winners) === JSON.stringify(expWin) && R.outcome === (expWin.length === 1 ? 'single' : 'tie'), '당첨자 = 그 등수 동물을 고른 사람', R.outcome + ' ' + R.winners.join(','));
    const gaps = a.finishOrder.slice(1).map((i, k) => (a.finT[i] - a.finT[a.finishOrder[k]]) / 1000);
    check(Math.min(...gaps) >= sim.constants.FINISH_GAP_MIN, '이웃 결승 간격 ≥ ' + sim.constants.FINISH_GAP_MIN + '초', gaps.join(','));
    console.log(`INFO: 장거리 ${a.players.length}마리 · 1착 ${(a.firstT / 1000).toFixed(1)}s · 재생 ${(a.durationMs / 1000).toFixed(1)}s · ${R.targetRank}등 당첨 ${R.outcome} ${R.winners.join(',')}`);
    g2.emit('getCurrentRoom', { roomId, userName: G2, deviceId: 'qa-' + G2 });
    const cur = await once(g2, 'currentRoomInfo');
    const db = cur && cur.gameState && cur.gameState.derby;
    check(db && db.phase === 'playing' && SERVER_ONLY.every(k => !(k in db)) && !JSON.stringify(cur).includes('"frames"'), '진행 중 getCurrentRoom 마스킹', db && Object.keys(db).join(','));
    g1.emit('derby:pick', { creatureId: L0[2] });
    check(!!(await errOf(g1)), '경주 중 고르기 거부');
    const endB = await once(host, 'derby:gameEnd', a.countdownMs + a.durationMs + SLACK_MS);
    check(endB.targetRank === R.targetRank && JSON.stringify(endB.winners) === JSON.stringify(R.winners) && endB.outcome === R.outcome, 'gameEnd = reveal 결과');
    if (page) {
        check(pageReveals.length >= 1 && pageReveals[0] === JSON.stringify(a), '브라우저 탭도 같은 reveal', pageReveals.length);
        check(pageErrors.length === 0, '브라우저 페이지 오류 없음', pageErrors.join(' | '));
        // 작은 창(PiP)은 스타일을 cssText 로 옮긴다 — 변수 든 font·border 한 줄 뒤에 낱개 속성을 또 적으면 값이 빈칸이 된다(2026-12-23 순위 목록 글자가 겹쳤다)
        const lost = await page.evaluate(() => { const o = [], w = rs => { for (const x of rs) x.selectorText ? /[a-z-]+:\s*;/.test(x.cssText) && o.push(x.selectorText) : x.cssRules && w(x.cssRules); }; for (const s of document.styleSheets) if (/\/(derby|deguri)\.css/.test(s.href || '')) w(s.cssRules); return o; });
        check(lost.length === 0, '작은 창으로 옮길 때 값이 사라지는 스타일 없음', lost.join(' | '));
        await page.evaluate(() => window.socket.emit('leaveRoom')).catch(() => null);   // 이후 단계는 봇 넷만
        await wait(800);
        await browser.close(); browser = null;
    }
    await wait(500);
    st = await state(host);
    check(st.phase === 'finished' && Object.keys(st.picks).length === 0 && Object.keys(st.votes).length === 0, '판 끝 → 고르기·투표 비움(새 출전 동물)', st.lineup.join(','));
    if (endB.rematchAt) { host.emit('derby:reset'); await once(host, 'derby:roundReset', 3000).catch(() => null); }

    // ── C) 모두 같은 동물 → 무작위 재분배 ──
    revealed = false; leaks = [];
    host.emit('derby:setMode', { mode: 'short' }); await upd(host, d => d.mode === 'short');
    await setReady([H, G1, G2]);
    const L1 = (await state(host)).lineup;
    for (const n of [H, G1, G2]) { by[n].emit('derby:pick', { creatureId: L1[0] }); await upd(by[n], d => d.picks[n] === L1[0]); }
    check(leaks.length === 0, '모두 같아도 reveal 전엔 아무것도 새지 않음', leaks.join(' | '));
    const n0 = notices.length;
    rvH = once(host, 'derby:reveal', 10000);
    host.emit('derby:start');
    const c = await rvH.catch(() => null);
    check(!!c, '모두 같은 동물이어도 시작이 막히지 않음');
    if (c) {
        const distinct = new Set(Object.values(c.result.picks));
        checkRunners(c, L1, '모두 같음');
        check(c.result.redistributed && distinct.size >= 2 && [...distinct].every(x => L1.includes(x)), '무작위로 다시 나눔(서로 다른 2마리 이상)', JSON.stringify(c.result.picks));
        check(notices.slice(n0).some(m => /무작위로 다시 나눴어요/.test(m)), '방 알림 "무작위로 다시 나눴어요"');
        const pl = TM.plan(c);
        check(c.mode === 'short' && pl.cuts.length === 0 && pl.raceS >= SHORT_S[0] && pl.raceS <= SHORT_S[1], '단거리 · 컷인 없음 · 경주 ' + SHORT_S.join('~') + '초', pl.raceS.toFixed(1) + 's / 전체 ' + (c.durationMs / 1000).toFixed(1) + 's');
        check(!c.events.some(e => ['throw', 'hitItem', 'dodge', 'miss', 'leap', 'boulder', 'knock', 'jump', 'dizzy', 'taunt', 'skill'].includes(e.k) || (e.k === 'item' && e.kind !== 'boost') || (e.k === 'trip' && !e.end) || (e.k === 'bump' && e.p > 1)), '단거리 금지 무거운 기믹 없음(라이트 기믹만 허용)');
        const winnersOk = c.result.winners.every(w => c.result.picks[w] === c.result.rankings.find(r => r.rank === c.result.targetRank).creature);
        check(winnersOk, '당첨 판정은 다시 나눈 동물 기준');
        const endC = await once(host, 'derby:gameEnd', c.countdownMs + c.durationMs + SLACK_MS);
        console.log(`INFO: 모두 같음 → ${JSON.stringify(c.result.picks)} · ${endC.targetRank}등 ${endC.outcome}`);
        if (endC.rematchAt) { host.emit('derby:reset'); await once(host, 'derby:roundReset', 3000).catch(() => null); }
    }

    // ── D) 동점 → 재경기(단거리) ──
    await wait(500);
    await setReady([H, G1, G2, G3]);
    const L2 = (await state(host)).lineup;
    host.emit('derby:pick', { creatureId: L2[0] }); g1.emit('derby:pick', { creatureId: L2[0] });
    g2.emit('derby:pick', { creatureId: L2[1] }); g3.emit('derby:pick', { creatureId: L2[1] });
    await wait(800);
    rvH = once(host, 'derby:reveal', 10000);
    host.emit('derby:start');
    const d = await rvH;
    checkRunners(d, L2, '동점 판');
    check(d.result.outcome === 'tie' && d.result.winners.length === 2 && !d.result.voted, '표 없음 → 고른 동물 중 꼴등 → 2명 동점', d.result.outcome + ' ' + d.result.winners.join(','));
    const schedP = once(host, 'scheduledStartUpdated', d.countdownMs + d.durationMs + SLACK_MS, x => !!(x && x.scheduledStartAt));
    const endD = await once(host, 'derby:gameEnd', d.countdownMs + d.durationMs + SLACK_MS);
    const sched = await schedP.catch(() => null);
    check(endD.outcome === 'tie' && endD.rematchAt && endD.rematchMs === derby.REMATCH_AUTO_START_MS, '동점 → 재경기 예약(서버 상수)', endD.rematchMs);
    check(sched && Math.abs(sched.scheduledStartAt - endD.rematchAt) < 50, 'scheduledStartUpdated 로 자동 시작 시각 알림');
    await wait(300);
    check(JSON.stringify(readyNow.slice().sort()) === JSON.stringify(endD.winners.slice().sort()), '당첨자(동점) 자동 준비', readyNow.join(','));
    host.emit('derby:setMode', { mode: 'long' }); await upd(host, d => d.mode === 'long');
    const [W1, W2] = endD.winners;
    const L3 = (await state(by[W1])).lineup;
    by[W1].emit('derby:pick', { creatureId: L3[0] }); await upd(by[W1], d => d.picks[W1] === L3[0]);
    const n1 = notices.length;
    const e = await once(host, 'derby:reveal', endD.rematchAt - Date.now() + SLACK_MS);
    check(e.mode === 'short' && e.result.rematch, '재경기는 늘 단거리(방장이 장거리로 바꿔도)', e.mode);
    checkRunners(e, L3, '재경기');
    const parts = Object.keys(e.result.picks).sort();
    check(JSON.stringify(parts) === JSON.stringify([W1, W2].sort()), '재경기 참가 = 자동 준비된 두 사람', parts.join(','));
    check(e.result.redistributed || (e.result.picks[W1] === L3[0] && L3.includes(e.result.picks[W2])), '고른 사람 그대로 · 안 고른 사람 자동 배정', JSON.stringify(e.result.picks));
    check(notices.slice(n1).some(m => /자동으로 골라 드렸어요|무작위로 다시 나눴어요/.test(m)), '자동 배정 알림');
    const endE = await once(host, 'derby:gameEnd', e.countdownMs + e.durationMs + SLACK_MS);
    check(endE.outcome === 'single', '재경기 결과 = 한 명 당첨(두 사람이 서로 다른 동물)', endE.outcome + ' ' + endE.winners.join(','));

    bots.forEach(s => s.close());
    if (browser) await browser.close();
    console.log(fails ? '\n' + fails + ' FAIL' : '\nALL PASS');
    process.exit(fails ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
