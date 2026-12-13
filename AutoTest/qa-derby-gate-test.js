// 데리스 실서버 잠금 테스트 (C-38) — 실서버 모사에선 derby 방 생성이 막히고, DEV_GAMES=1 이면 열린다
// 실서버 모사: 원격처럼 보이는 DATABASE_URL(닿지 않는 문서용 주소) + DEV_GAMES 없음 + 별도 포트로 server.js 를 직접 띄운다.
//  1) 실서버 모사: createRoom { gameType: 'derby' } → roomError, devFlags.derbyEnabled = false
//  2) 대조군: 같은 서버에서 둥둥라이더 방은 만들어진다
//  3) DEV_GAMES=1: derby 방이 만들어지고 devFlags.derbyEnabled = true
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

async function boot(devGames) {
    const env = Object.assign({}, process.env, { PORT: String(PORT), DATABASE_URL: FAKE_REMOTE_DB, DEV_GAMES: devGames });
    const srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
    const t0 = Date.now();
    while (Date.now() - t0 < BOOT_TIMEOUT_MS) {
        try { const r = await fetch(URL + '/dodong'); if (r.ok) return srv; } catch (e) { /* 아직 */ }
        await wait(500);
    }
    console.log('FAIL: 서버 부팅 안 됨\n' + log.slice(-2000)); srv.kill(); process.exit(1);
}
async function tryCreate(gameType, tag) {
    const s = io(URL, { transports: ['websocket'] }); await once(s, 'connect');
    s.emit('getDevFlags');
    const flags = await once(s, 'devFlags', 5000).catch(() => null);
    s.emit('createRoom', { userName: 'qa' + tag, roomName: 'qa' + tag, isPrivate: false, gameType, expiryHours: 1, deviceId: 'qa-gate-' + tag, tabId: 'qa-gate-t-' + tag });
    const res = await Promise.race([once(s, 'roomError', 5000).then(m => ({ err: m })), once(s, 'roomCreated', 5000).then(d => ({ created: d }))]).catch(e => ({ err: e.message }));
    s.close();
    return Object.assign(res, { flags });
}

(async () => {
    let srv = await boot('');
    try {
        const r = await tryCreate('derby', 'prod');
        check(!!r.err && !r.created, '실서버 createRoom derby → 거부', r.err || (r.created && r.created.gameType));
        check(r.flags && r.flags.derbyEnabled === false, '실서버 devFlags.derbyEnabled = false', JSON.stringify(r.flags));
        const c = await tryCreate('balloon', 'ctl');
        check(!!c.created && c.created.gameType === 'balloon', '대조군: 둥둥라이더 방은 만들어진다', c.err);
    } finally { srv.kill(); }
    await wait(1500);
    srv = await boot('1');
    try {
        const r = await tryCreate('derby', 'dev');
        check(!!r.created && r.created.gameType === 'derby', 'DEV_GAMES=1 createRoom derby → 방 만들어짐', r.err || (r.created && r.created.gameType));
        check(r.flags && r.flags.derbyEnabled === true, 'DEV_GAMES=1 devFlags.derbyEnabled = true', JSON.stringify(r.flags));
    } finally { srv.kill(); }
    console.log(fails ? '\n' + fails + ' FAIL' : '\nALL PASS');
    process.exit(fails ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
