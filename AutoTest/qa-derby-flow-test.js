// 데리스 종단 테스트 (docs/goal/deguri-race-3d.md Tests)
// 사용: node AutoTest/qa-derby-flow-test.js [port=5174]   — 서버를 먼저 띄운다(socket/* 를 고쳤으면 재시작). 로컬(DEV_GAMES 열림) 기준
//  ※ 경주는 산삼 경주 대회 이식 — 재생(인트로+경주+단상)이 90~120초라 4) 를 기다리는 데 오래 걸린다
//  [소켓] 1) 방장 봇이 derby 방 생성 → 손님 봇 입장 → 둘 다 동물 고르기 → stateUpdated preview 2마리
//         2) 손님 시작 거부 · 방장 시작 → 두 봇 reveal 페이로드 바이트 동일, 시드 없음, 꼴등 = 당첨
//         3) 진행 중 getCurrentRoom(C-25) 마스킹 · requestState = playing + elapsedMs(타임라인 없음) · 경주 중 고르기 거부
//         4) gameEnd 당첨 = reveal 결과 · 준비 비움 → reset → roundReset·idle → 다음 판도 시작됨
//  [브라우저] /race 페이지가 있으면(클라 작업 뒤) 사람 탭 하나를 같은 방에 넣어 같은 reveal 을 받는지·페이지 오류 없는지. 없으면 SKIP
const io = require('socket.io-client');
const TM = require('../js/derby-timing');   // 재생 길이는 서버와 화면이 같은 계산 — 받은 타임라인으로 다시 계산해 맞는지 본다
const URL = 'http://localhost:' + (parseInt(process.argv[2], 10) || 5174);
const SERVER_ONLY = ['timeline', 'seed', 'result', 'startedAt', 'endTimeout'];
const wait = ms => new Promise(r => setTimeout(r, ms));
const once = (s, ev, to) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout ' + ev)), to || 8000); s.once(ev, d => { clearTimeout(t); res(d); }); });
let fails = 0;
const check = (c, label, extra) => { console.log((c ? 'PASS' : 'FAIL') + ': ' + label + (extra !== undefined ? '  [' + extra + ']' : '')); if (!c) fails++; };

async function connect() { const s = io(URL, { transports: ['websocket'] }); await once(s, 'connect'); return s; }

(async () => {
    const uniq = Date.now().toString(36).slice(-4);
    const H = 'qa방장' + uniq, G = 'qa손님' + uniq, P = 'qa사람' + uniq;

    // ── 1) 방 만들기·입장·고르기 ──
    const host = await connect();
    host.emit('createRoom', { userName: H, roomName: 'qa데리스' + uniq, isPrivate: false, gameType: 'derby', expiryHours: 1, deviceId: 'qa-' + H, tabId: 'qa-t' + H });
    const created = await once(host, 'roomCreated');
    check(created.gameType === 'derby', 'derby 방 생성', created.gameType);
    const roomId = created.roomId;
    const guest = await connect();
    guest.emit('joinRoom', { roomId, userName: G, isHost: false, password: '', deviceId: 'qa-' + G, tabId: 'qa-t' + G });
    await once(guest, 'roomJoined');
    await wait(300);
    host.emit('derby:pick', { creatureId: 'panda' });
    await once(host, 'derby:stateUpdated');
    guest.emit('derby:pick', { creatureId: 'nope' });
    const badPick = await once(guest, 'derby:error', 3000).catch(() => null);
    check(!!badPick, '없는 동물은 거부', badPick);
    guest.emit('derby:pick', { creatureId: 'turtle' });
    const st = await once(host, 'derby:stateUpdated');
    check(st.phase === 'idle' && st.picks[H] === 'panda' && st.picks[G] === 'turtle', 'stateUpdated picks', JSON.stringify(st.picks));
    check(st.preview && st.preview.players.length === 2, '대기 화면 동물 2마리', st.preview && st.preview.players.length);

    // ── 브라우저 탭(있으면) — 시작 전에 같은 방에 넣는다 ──
    let browser = null, page = null; const pageReveals = []; const pageErrors = [];
    let raceOk = false;
    try { raceOk = (await fetch(URL + '/race')).ok; } catch (e) { raceOk = false; }
    let playwright = null;
    try { playwright = require('playwright'); } catch (e) { playwright = null; }
    if (raceOk && playwright) {
        browser = await playwright.chromium.launch();
        const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
        page = await ctx.newPage();
        page.on('pageerror', e => pageErrors.push(e.message));
        page.on('dialog', d => d.accept());
        await page.route('**/pagead2.googlesyndication.com/**', r => r.abort());   // C-37
        page.on('websocket', ws => ws.on('framereceived', f => {
            const s = typeof f.payload === 'string' ? f.payload : '';
            if (s.startsWith('42["derby:reveal"')) pageReveals.push(JSON.stringify(JSON.parse(s.slice(2))[1]));
        }));
        await page.goto(URL + '/');
        await page.evaluate(([r, n]) => {
            localStorage.setItem('derbyUserName', n);
            localStorage.setItem('pendingDerbyJoin', JSON.stringify({ roomId: r, userName: n, isPrivate: false }));
        }, [roomId, P]);
        await page.goto(URL + '/race?joinRoom=true');
        await wait(4000);
        console.log('INFO: /race 페이지 탭 입장');
    } else {
        console.log('SKIP: 브라우저 부분 — ' + (!raceOk ? '/race 페이지 없음' : 'playwright 없음'));
    }

    // ── 2) 시작 ──
    guest.emit('derby:start');
    const notHost = await once(guest, 'derby:error', 3000).catch(() => null);
    check(!!notHost, '손님 시작 거부', notHost);
    const rvH = once(host, 'derby:reveal', 10000), rvG = once(guest, 'derby:reveal', 10000);
    host.emit('derby:start', { force: true });
    const [a, b] = await Promise.all([rvH, rvG]);
    check(JSON.stringify(a) === JSON.stringify(b), '두 봇 reveal 페이로드 동일');
    const n = a.players.length;
    check(!('seed' in a) && !JSON.stringify(a).includes('"seed"'), 'reveal 에 시드 없음');
    check(typeof a.countdownMs === 'number' && a.sampleMs === 100 && a.frames.length === a.simMs / 100 + 1 && a.laneCount === Math.max(6, n) && a.frames[0].length === n * 3, 'reveal 모양', `countdown ${a.countdownMs} / 재생 ${a.durationMs}ms / 계산 ${a.simMs}ms / frames ${a.frames.length} / lanes ${a.laneCount}`);
    const plan = TM.plan(JSON.parse(JSON.stringify(a)));
    check(plan.totalMs === a.durationMs, '받은 타임라인으로 다시 계산한 재생 길이 = 서버 durationMs(종료 타이머)', plan.totalMs + ' / ' + a.durationMs);
    check(!a.events.some(e => e.k === 'kick' || e.k === 'kicked') && Array.isArray(a.states) && a.states.length === n && Array.isArray(a.hp), '날아차기 없음 · 상태·체력 기록', Object.keys(a).join(','));
    check(a.players.find(p => p.owner === H).creature === 'panda' && a.players.find(p => p.owner === G).creature === 'turtle', '고른 동물 그대로');
    check(a.players.every((p, i) => p.idx === i && p.id === p.owner && p.colorIdx === i % 12), 'players idx·id·colorIdx');
    const lastName = a.players[a.finishOrder[n - 1]].owner;
    check(a.result.selected === lastName && a.result.rankings.length === n && a.result.rankings[n - 1].name === lastName, '당첨 = 꼴등', a.result.selected);
    console.log('INFO: ' + n + '명 · 코스 ' + a.course + ' · 1착 ' + (a.firstT / 1000).toFixed(1) + 's · 재생 ' + (a.durationMs / 1000).toFixed(1) + 's · 사건 ' + a.events.length + '개(' + [...new Set(a.events.map(e => e.k))].join(',') + ') · 당첨 ' + a.result.selected);

    // ── 3) 진행 중 ──
    guest.emit('getCurrentRoom', { roomId, userName: G, deviceId: 'qa-' + G });
    const cur = await once(guest, 'currentRoomInfo');
    const db = cur && cur.gameState && cur.gameState.derby;
    check(!!db && db.phase === 'playing', 'getCurrentRoom 에 derby.phase = playing', db && db.phase);
    check(db && SERVER_ONLY.every(k => !(k in db)), 'getCurrentRoom 에 server-only 필드 없음', db && Object.keys(db).join(','));
    check(!JSON.stringify(cur).includes('"frames"') && !JSON.stringify(cur).includes('"finishOrder"'), 'getCurrentRoom 어디에도 타임라인 없음');
    guest.emit('derby:requestState');
    const rs = await once(guest, 'derby:stateUpdated');
    check(rs.phase === 'playing' && typeof rs.elapsedMs === 'number' && !('frames' in rs) && !('result' in rs), 'requestState 진행 중 = phase·elapsedMs 만', JSON.stringify(Object.keys(rs)));
    guest.emit('derby:pick', { creatureId: 'rabbit' });
    const playPick = await once(guest, 'derby:error', 3000).catch(() => null);
    check(!!playPick, '경주 중 고르기 거부', playPick);

    // ── 4) 결과 ──
    const t0 = Date.now();
    const end = await once(host, 'derby:gameEnd', a.countdownMs + a.durationMs + 5000);
    const waited = Date.now() - t0;
    check(waited >= a.durationMs - 2000, 'gameEnd 는 재생이 끝난 뒤(인트로·경주·단상까지)', waited + 'ms / 재생 ' + a.durationMs + 'ms');
    check(end.selected === a.result.selected && end.round === 1 && end.rankings.length === n, 'gameEnd 당첨·순위·round', end.selected + ' / round ' + end.round);
    if (page) {
        check(pageReveals.length >= 1 && pageReveals[0] === JSON.stringify(a), '브라우저 탭도 같은 reveal', pageReveals.length);
        check(pageErrors.length === 0, '브라우저 페이지 오류 없음', pageErrors.join(' | '));
    }
    host.emit('derby:reset');
    const rr = await once(host, 'derby:roundReset', 3000).catch(() => null);
    check(rr !== null, '방장 reset → roundReset');
    const st2 = await once(host, 'derby:stateUpdated', 3000).catch(() => null);
    check(st2 && st2.phase === 'idle' && st2.picks[H] === 'panda', 'reset 뒤 idle·고른 동물 유지', st2 && st2.phase);
    // gameEnd 가 준비를 비웠다 — 다시 준비해야 시작된다(C-24: toggleReady 는 지금 준비 안 된 상태에서만)
    host.emit('derby:start');
    const notReady = await once(host, 'derby:error', 3000).catch(() => null);
    check(!!notReady, '준비 없이 다음 판 시작 거부', notReady);
    host.emit('toggleReady'); guest.emit('toggleReady');
    await wait(600);
    const rv2 = once(guest, 'derby:reveal', 10000);
    host.emit('derby:start');
    const second = await rv2.catch(() => null);
    // 2판은 다시 준비한 봇 둘만 달린다(브라우저 탭은 다시 준비하지 않음)
    check(second && second.players.length === 2 && JSON.stringify(second.frames) !== JSON.stringify(a.frames), '다음 판 시작 · 새 시드', second && second.durationMs);

    host.close(); guest.close();
    if (browser) await browser.close();
    console.log(fails ? '\n' + fails + ' FAIL' : '\nALL PASS');
    process.exit(fails ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
