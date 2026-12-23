// 데리스 드문 경우 테스트 — 끊긴 사이 끝난 경주 · 꼴등 투표 · 재경기 예약이 풀린 뒤 · 동점자가 나간 뒤 · 안내창 이름
// 사용: HORSE_REMATCH_AUTO_START_MS=6000 DATABASE_URL= PORT=5291 node server.js 를 띄우고 → node AutoTest/qa-derby-edge-test.js 5291
// 방 여러 개를 동시에 돌려 1분 안팎. 예약을 짧게(6초) 띄워야 한다 — 기본 30초면 더 걸린다. 전체 흐름은 qa-derby-flow-test.js
const io = require('socket.io-client');
const { chromium } = require('playwright');
const URL = 'http://localhost:' + (parseInt(process.argv[2], 10) || 5291);
const SLACK_MS = 8000;
const wait = ms => new Promise(r => setTimeout(r, ms));
const once = (s, ev, to, pred) => new Promise((res, rej) => {
    const t = setTimeout(() => { s.off(ev, h); rej(new Error('timeout ' + ev)); }, to || 8000);
    const h = d => { if (pred && !pred(d)) return; clearTimeout(t); s.off(ev, h); res(d); };
    s.on(ev, h);
});
const uniq = Date.now().toString(36).slice(-4);
let fails = 0;
const check = (c, label, extra) => { console.log((c ? 'PASS' : 'FAIL') + ': ' + label + (extra !== undefined ? '  [' + extra + ']' : '')); if (!c) fails++; };

async function bot(name) {
    const s = io(URL, { transports: ['websocket'] }); await once(s, 'connect');
    s.qa = name; s.notices = []; s.ready = [];
    s.on('newMessage', m => { if (m && m.isSystemMessage) s.notices.push(m.message); });
    s.on('readyUsersUpdated', r => { s.ready = r || []; });
    s.on('derby:stateUpdated', d => { if (!d.refresh) s.st = d; });
    return s;
}
// 봇 방: 첫 사람이 방장. 입장하면 자동 준비. 첫 판은 짧게 단거리로
async function room(tag, n, gameType) {
    const names = Array.from({ length: n }, (_, i) => tag + i + uniq), bots = [];
    let roomId = null;
    for (const name of names) {
        const s = await bot(name), ids = { deviceId: 'qa-' + name, tabId: 'qa-t' + name };
        if (!roomId) { s.emit('createRoom', { userName: name, roomName: '방' + name, isPrivate: false, gameType: gameType || 'derby', expiryHours: 1, ...ids }); roomId = (await once(s, 'roomCreated')).roomId; }
        else { s.emit('joinRoom', { roomId, userName: name, isHost: false, password: '', ...ids }); await once(s, 'roomJoined'); }
        bots.push(s);
    }
    for (let k = 0; k < 100 && !gameType && !bots.every(s => s.st && s.st.lineup); k++) await wait(50);   // 첫 안내(출전 동물)를 받은 뒤에 고른다
    await wait(300);
    if (!gameType) { bots[0].emit('derby:setMode', { mode: 'short' }); await once(bots[0], 'derby:stateUpdated', 4000, d => d.mode === 'short'); }
    return { roomId, bots, names, host: bots[0] };
}
async function pick(s, i) { const c = s.st.lineup[i]; s.emit('derby:pick', { creatureId: c }); await once(s, 'derby:stateUpdated', 4000, d => d.picks && d.picks[s.qa] === c); }
async function setReady(host, s, on) { if (host.ready.includes(s.qa) !== on) { s.emit('toggleReady'); await once(host, 'readyUsersUpdated', 4000, r => r.includes(s.qa) === on); } }
async function start(host) { const p = once(host, 'derby:reveal', 10000); host.emit('derby:start', { force: true }); return p; }
const endOf = (s, rv) => once(s, 'derby:gameEnd', rv.countdownMs + rv.durationMs + SLACK_MS);
// 넷이 둘씩 같은 동물 → 표 없음 = 꼴등 → 두 명 동점
async function tieRace(r) {
    for (let i = 0; i < 4; i++) await pick(r.bots[i], i < 2 ? 0 : 1);
    const rv = await start(r.host);
    if (rv.result.outcome !== 'tie') throw new Error('동점이 안 됨');
    return rv;
}

let browser;
async function openPage(path, seed, block3d) {
    const page = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
    page.errors = []; page.on('pageerror', e => page.errors.push(e.message));
    await page.route(/googlesyndication|doubleclick/, r => r.abort());
    if (block3d) await page.route('**/js/derby-3d.js*', r => r.abort());
    await page.goto(URL + '/ads.txt');
    await page.evaluate(kv => Object.keys(kv).forEach(k => localStorage.setItem(k, kv[k])), seed);
    await page.goto(URL + path, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof currentRoomId !== 'undefined' && currentRoomId && currentUsers.length, null, { timeout: 15000 });
    return page;
}
const joinPage = (roomId, name, block3d) => openPage('/deris?joinRoom=true', { pendingDerbyJoin: JSON.stringify({ roomId, userName: name, isPrivate: false }) }, block3d);
const ui = page => page.evaluate(() => ({
    phase: derbyState.phase, active: isDerbyActive, running: document.body.classList.contains('race-running'),
    startOn: !document.getElementById('startDeguriButton').disabled, picker: document.getElementById('deguriPickSection').style.display !== 'none',
    card: document.getElementById('resultOverlay').classList.contains('visible'), ranks: document.querySelectorAll('#resultRankings .deguri-result-ranks li').length,
    outcome: (document.querySelector('.derby-result-outcome') || {}).textContent || '', rows: document.querySelectorAll('.derby-history-row').length,
    after: document.getElementById('deguriAfterRace').style.display !== 'none', host: isHost, ready: readyUsers.length, chip: document.getElementById('derbyModeChip').textContent, status: document.getElementById('gameStatus').textContent
}));

// 1) 화면(방장)이 끊긴 사이 경주가 끝남. reset = 끝난 뒤 다음 판 준비까지 지나감(그땐 봇이 방장)
async function missedEnd(tag, opt) {
    let page, bots, host;
    if (opt.reset || opt.stay) {
        const r = await room(tag, 2); bots = r.bots; host = r.host;
        page = await joinPage(r.roomId, tag + '화면' + uniq, true);   // 3D 는 막는다 — 헤드리스에선 그리기가 밀려 끊는 때를 못 맞춘다
    } else {
        page = await openPage('/deris?createRoom=true', { pendingDerbyRoom: JSON.stringify({ userName: tag + '화면' + uniq, roomName: tag + uniq, isPrivate: false, expiryHours: 1 }) }, true);
        const roomId = await page.evaluate(() => currentRoomId);
        bots = [];
        for (let i = 0; i < 2; i++) { const s = await bot(tag + i + uniq); s.emit('joinRoom', { roomId, userName: s.qa, isHost: false, password: '', deviceId: 'qa-' + s.qa, tabId: 'qa-t' + s.qa }); await once(s, 'roomJoined'); bots.push(s); }
        const shortP = once(bots[0], 'derby:stateUpdated', 4000, d => d.mode === 'short');
        await page.evaluate(() => setDerbyMode('short')); await shortP;
    }
    await wait(500);
    await pick(bots[0], 0); await pick(bots[1], 1);
    const revealP = once(bots[0], 'derby:reveal', 10000);
    if (host) host.emit('derby:start', { force: true }); else await page.evaluate(() => socket.emit('derby:start', { force: true }));
    const rv = await revealP, endP = endOf(bots[0], rv);
    await wait(rv.countdownMs + rv.durationMs - 6000);
    if (!opt.stay) await page.evaluate(() => { window.qaEnds = 0; socket.on('derby:gameEnd', () => { window.qaEnds++; }); socket.io.reconnection(false); socket.io.engine.close(); });
    const end = await endP;
    if (opt.reset) { host.emit('derby:reset'); await once(host, 'derby:roundReset', 3000); }
    await wait(300);
    if (!opt.stay) await page.evaluate(() => { socket._pid = undefined; socket.io.reconnection(true); socket.connect(); });   // _pid 를 지우면 놓친 이벤트를 서버가 다시 보내 주지 않는다(오래 끊긴 것과 같다)
    await wait(1500);
    if (!host) {   // 새 판 준비 — 방장 시작 단추가 다시 켜져야 한다
        for (const s of bots) if (!s.ready.includes(s.qa)) { s.emit('toggleReady'); await once(s, 'readyStateChanged'); }
        await wait(500);
    }
    const u = await ui(page), info = JSON.stringify(u);
    if (!opt.stay) check(await page.evaluate(() => window.qaEnds === 0 && socket.connected), tag + ': gameEnd 를 놓치고 다시 붙음(전제)');
    check(!u.active && !u.running && u.phase === (opt.reset ? 'idle' : 'finished') && u.picker, tag + ': 경주 중에 갇히지 않음', info);
    if (opt.reset) check(!u.card && !u.after, tag + ': 결과 카드·경주 뒤 줄 접힘');
    else check((u.card || end.rematchAt) && u.ranks === end.rankings.length && u.rows === 1 && u.after === !end.rematchAt, tag + ': 결과 카드(순위 전부)·기록 한 줄');
    if (!host) check(u.startOn, tag + ': 방장 시작 단추 켜짐');
    check(page.errors.length === 0, tag + ': 페이지 오류 없음', page.errors.join(' | '));
    bots.forEach(s => s.close());
}

// 2) 둘이 서로 다른 동물, 둘 다 '꼴등' / 둘 다 무효인 등수
async function votes() {
    for (const last of [true, false]) {
        const r = await room(last ? '꼴' : '무', 2), n = r.host.st.lineup.length, rank = last ? n : n - 1;
        await pick(r.bots[0], 0); await pick(r.bots[1], 1);
        for (const s of r.bots) { s.emit('derby:vote', { rank }); await once(s, 'derby:stateUpdated', 4000, d => d.votes[s.qa] === rank); }
        const res = (await start(r.host)).result;
        if (last) check(res.voted && res.targetRank === 2 && /꼴등/.test(res.reason) && !/무효/.test(res.reason), "2명 방 '꼴등' 표가 세어짐", res.voted + ' ' + res.reason);
        else check(!res.voted && /무효/.test(res.reason), '다른 큰 등수 표는 그대로 무효', res.reason);
        r.bots.forEach(s => s.close());
    }
}

// 3) 재경기 예약이 풀린 뒤 다음 판은 방장이 고른 장거리
async function rematch(how) {
    const tag = { cancel: '취소', skip: '건너뜀', ahead: '앞당김' }[how];
    const r = await room(tag, 4), page = how === 'ahead' ? null : await joinPage(r.roomId, tag + '화면' + uniq, true);
    if (page) { await page.evaluate(() => toggleReady()); await wait(500); }
    const rv = await tieRace(r), end = await endOf(r.host, rv);
    await wait(500);
    if (page) check((await ui(page)).chip === '다음 판: 단거리 재경기', tag + ': 예약이 살아 있을 땐 재경기 칩');
    const tied = end.winners.map(w => r.bots.find(b => b.qa === w));
    if (how === 'cancel') { r.host.emit('cancelScheduledStart'); await once(r.host, 'scheduledStartUpdated', 3000, d => !d.scheduledStartAt); }
    if (how === 'skip') {   // 로컬 서버는 1명이면 출발하므로 둘 다 준비를 푼다
        for (const s of tied) await setReady(r.host, s, false);
        await once(r.host, 'scheduledStartUpdated', 15000, d => !d.scheduledStartAt); await wait(300);
        check(r.host.notices.some(m => /건너뛰었어요/.test(m)), tag + ': 발화가 거절됨');
    }
    r.host.emit('derby:setMode', { mode: 'long' }); await once(r.host, 'derby:stateUpdated', 4000, d => d.mode === 'long');
    await wait(300);
    if (page) check((await ui(page)).chip === '장거리', tag + ': 칩이 장거리로', (await ui(page)).chip);
    for (const s of tied) await setReady(r.host, s, true);
    const rv2 = await start(r.host);
    if (how === 'ahead') check(rv2.mode === 'short' && rv2.result.rematch, tag + ': 예약이 살아 있는 동안 직접 시작 = 단거리 재경기', rv2.mode);
    else check(rv2.mode === 'long' && !rv2.result.rematch, tag + ': 다음 판은 장거리 보통 경주', rv2.mode + ' rematch=' + rv2.result.rematch);
    r.bots.forEach(s => s.close());
}

// 4) 동점인데 경주 중 동점자 한 명이 나감
async function tieLeft() {
    const r = await room('나감', 4), page = await joinPage(r.roomId, '나감화면' + uniq, true);
    await page.evaluate(() => toggleReady()); await wait(500);
    const rv = await tieRace(r), stay = r.bots.find(b => !rv.result.winners.includes(b.qa));
    const endP = endOf(stay, rv);
    r.bots.find(b => b.qa === rv.result.winners[1]).emit('leaveRoom');
    const end = await endP; await wait(800);
    const msg = stay.notices.find(m => /^동점!/.test(m)) || '', card = (await ui(page)).outcome;
    check(end.outcome === 'tie' && !end.rematchAt, '동점자가 나가 재경기 예약 없음');
    check(/재경기는 없어요/.test(msg) && !/한 판 더/.test(msg), '채팅 문구', msg);
    check(/재경기는 없어요/.test(card), '결과 카드 문구', card);
    r.bots.forEach(s => s.close());
}

// 5) 안 고른 사람 이름이 안내창에 글자 그대로
async function alertName(gameType, path, key) {
    const page = await openPage(path + '?createRoom=true', { [key]: JSON.stringify({ userName: gameType + uniq, roomName: gameType + uniq, isPrivate: false, expiryHours: 1 }) }, true);
    const s = await bot('<u>k</u>' + gameType[0]);
    s.emit('joinRoom', { roomId: await page.evaluate(() => currentRoomId), userName: s.qa, isHost: false, password: '', deviceId: 'qa-' + s.qa, tabId: 'qa-t' + s.qa }); await once(s, 'roomJoined');
    await page.evaluate(g => { socket.emit(g + ':start'); }, gameType);
    await page.waitForSelector('#customAlert', { timeout: 5000 });
    const a = await page.evaluate(() => ({ u: document.querySelectorAll('#customAlert u').length, t: document.getElementById('customAlert').textContent }));
    check(a.u === 0 && a.t.includes(s.qa), gameType + ': 안내창 이름이 글자 그대로', a.t);
    s.close();
}

(async () => {
    browser = await chromium.launch();
    const jobs = {
        끊김: () => missedEnd('끊김', {}), 끊김초기화: () => missedEnd('초기화', { reset: true }), 안끊김: () => missedEnd('안끊김', { stay: true }),
        투표: votes, 취소: () => rematch('cancel'), 건너뜀: () => rematch('skip'), 앞당김: () => rematch('ahead'), 나감: tieLeft,
        이름: async () => { await alertName('derby', '/deris', 'pendingDerbyRoom'); await alertName('deguri', '/deguri', 'pendingDeguriRoom'); await alertName('balloon', '/dodong', 'pendingBalloonRoom'); }
    };
    await Promise.all(Object.keys(jobs).map(k => jobs[k]().catch(e => check(false, k + ' 진행 중 오류', e.message.split('\n')[0]))));
    await browser.close();
    console.log(fails ? '\n' + fails + ' FAIL' : '\nALL PASS');
    process.exit(fails ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
