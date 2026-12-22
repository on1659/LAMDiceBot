// 데리스 실서버 공개 테스트 — 2026-12-23 사용자 결정으로 잠금 해제(처음엔 잠금 테스트였다, C-38)
// 실서버 모사: 원격처럼 보이는 DATABASE_URL(닿지 않는 문서용 주소) + DEV_GAMES 없음 + 별도 포트로 server.js 를 직접 띄운다.
//  1) createRoom { gameType: 'derby' } → 방이 만들어지고, 공개 주소 /deris 가 열린다
//  2) 대조군: 같은 서버에서 둥둥라이더 방도 만들어진다
//  3) 미사용 게임(해적)은 여전히 막힌다
// 사용: node AutoTest/qa-derby-gate-test.js [port=5198]
const { spawn } = require('child_process');
const path = require('path');
const io = require('socket.io-client');
const PORT = parseInt(process.argv[2], 10) || 5198;
const URL = 'http://localhost:' + PORT;
const FAKE_REMOTE_DB = 'postgres://qa:qa@192.0.2.1:5432/qa';   // TEST-NET-1 — 원격 판정만 받고 연결은 실패(DB 없이 진행)
const BOOT_TIMEOUT_MS = 60000;
const wait = ms => new Promise(r => setTimeout(r, ms));
const once = (s, ev, to) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout ' + ev)), to || 8000); s.once(ev, d => { clearTimeout(t); res(d); }); });
let fails = 0;
const check = (c, label, extra) => { console.log((c ? 'PASS' : 'FAIL') + ': ' + label + (extra !== undefined ? '  [' + extra + ']' : '')); if (!c) fails++; };

async function tryCreate(gameType, tag) {
    const s = io(URL, { transports: ['websocket'] }); await once(s, 'connect');
    s.emit('createRoom', { userName: 'qa' + tag, roomName: 'qa' + tag, isPrivate: false, gameType, expiryHours: 1, deviceId: 'qa-gate-' + tag, tabId: 'qa-gate-t-' + tag });
    const res = await Promise.race([once(s, 'roomError', 5000).then(m => ({ err: m })), once(s, 'roomCreated', 5000).then(d => ({ created: d }))]).catch(e => ({ err: e.message }));
    s.close();
    return res;
}

(async () => {
    const env = Object.assign({}, process.env, { PORT: String(PORT), DATABASE_URL: FAKE_REMOTE_DB, DEV_GAMES: '' });
    const srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
    const t0 = Date.now();
    let page = null;
    while (Date.now() - t0 < BOOT_TIMEOUT_MS) {
        try { page = await fetch(URL + '/deris'); if (page.ok) break; } catch (e) { /* 아직 */ }
        await wait(500);
    }
    if (!page || !page.ok) { console.log('FAIL: 서버 부팅 안 됨\n' + log.slice(-2000)); srv.kill(); process.exit(1); }
    try {
        const d = await tryCreate('derby', '공개');
        check(!!d.created && d.created.gameType === 'derby', '실서버 createRoom derby → 방 만들어짐', d.err || (d.created && d.created.gameType));
        const b = await tryCreate('balloon', '대조');
        check(!!b.created && b.created.gameType === 'balloon', '대조군: 둥둥라이더 방도 만들어진다', b.err);
        const p = await tryCreate('pirate', '해적');
        check(!!p.err && !p.created, '미사용 게임(해적)은 여전히 막힘', p.err);
        const old = await fetch(URL + '/race', { redirect: 'manual' });
        check(old.status === 301 && /\/deris$/.test(old.headers.get('location') || ''), '옛 주소 /race → /deris', old.status + ' ' + old.headers.get('location'));
    } finally {
        srv.kill();
    }
    console.log(fails ? '\n' + fails + ' FAIL' : '\nALL PASS');
    process.exit(fails ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
