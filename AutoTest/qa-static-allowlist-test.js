// 정적 파일 공개 목록 테스트 — 저장소의 모든 추적 파일을 실서버 모사 서버에 요청해, 공개할 것만 열리는지 본다.
// 실서버 모사: 원격처럼 보이는 DATABASE_URL(닿지 않는 문서용 주소) + DEV_GAMES 없음 + 별도 포트로 server.js 를 직접 띄운다.
//  1) 공개 폴더·루트 html·클라이언트 설정은 200, 나머지 추적 파일은 전부 404
//  2) `/` 는 index.html 그대로, 인코딩·상위 경로 우회는 404
// 사용: node AutoTest/qa-static-allowlist-test.js [port=5198]
const { spawn, execFileSync } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const PORT = parseInt(process.argv[2], 10) || 5198;
const FAKE_REMOTE_DB = 'postgres://qa:qa@192.0.2.1:5432/qa';   // TEST-NET-1 — 원격 판정만 받고 연결은 실패(DB 없이 진행)
const BOOT_TIMEOUT_MS = 60000;
const PUBLIC = [/^(css|js|assets|pages)\//, /^[^/]+\.html$/, /^(ads\.txt|robots\.txt|sitemap\.xml|update-log\.md)$/, /^config\/(client-config\.js|emoji-config\.json|(deguri|horse|ladder|spin-arena)\/cosmetics\.json)$/];
const HIDDEN = /^((js|css)\/|assets\/)?(bridge-cross|pirate)/;   // 미사용 게임(AGENTS.md)
const BYPASS = ['/assets/%2e%2e/server.js', '/assets/..%2fserver.js', '/assets/..%5cserver.js', '//server.js', '/./server.js', '/%73erver.js', '/SERVER.JS', '/.env', '/%2eenv', '/.git/config', '/node_modules/express/package.json', '/%62ridge-cross-multiplayer.html', '/%E0%A4%A'];
const wait = ms => new Promise(r => setTimeout(r, ms));
// fetch 는 `..` 을 미리 정리해 보내므로 경로를 그대로 보내는 http 를 쓴다
const get = p => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: p }, r => { const b = []; r.on('data', d => b.push(d)); r.on('end', () => resolve({ status: r.statusCode, body: Buffer.concat(b) })); }).on('error', reject);
});
let fails = 0;
const check = (c, label, extra) => { console.log((c ? 'PASS' : 'FAIL') + ': ' + label + (extra !== undefined ? '  [' + extra + ']' : '')); if (!c) fails++; };

(async () => {
    const env = Object.assign({}, process.env, { PORT: String(PORT), DATABASE_URL: FAKE_REMOTE_DB, DEV_GAMES: '' });
    const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
    try {
        const t0 = Date.now();
        let up = false;
        while (!up && srv.exitCode === null && Date.now() - t0 < BOOT_TIMEOUT_MS) { up = await get('/game').then(r => r.status === 200, () => false); if (!up) await wait(500); }
        if (!up) { console.log('서버 부팅 안 됨\n' + log.slice(-2000)); fails++; return; }

        const files = execFileSync('git', ['-c', 'core.quotepath=off', 'ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e7 }).split('\n').filter(f => f && fs.existsSync(path.join(ROOT, f)));
        const wrong = [];
        let open = 0;
        for (let i = 0; i < files.length; i += 40) {
            await Promise.all(files.slice(i, i + 40).map(async f => {
                const want = PUBLIC.some(r => r.test(f)) && !HIDDEN.test(f) ? 200 : 404;
                const { status } = await get('/' + f.split('/').map(encodeURIComponent).join('/'));
                if (status === 200) open++;
                if (status !== want) wrong.push(f + ' ' + status + ' (기대 ' + want + ')');
            }));
        }
        check(open > 1000 && !wrong.length, '추적 파일 ' + files.length + '개 중 공개 ' + open + '개, 어긋난 것 ' + wrong.length + '개', wrong.slice(0, 10).join(', '));

        const home = await get('/');
        check(home.status === 200 && home.body.equals(fs.readFileSync(path.join(ROOT, 'index.html'))), '/ 는 index.html');
        for (const p of BYPASS) { const { status } = await get(p); check(status === 404, '우회 차단 ' + p, status); }
    } finally {
        srv.kill();
    }
})().catch(e => { console.error('ERROR', e); fails++; }).finally(() => {
    console.log(fails ? '\n' + fails + ' FAIL' : '\nALL PASS');
    process.exit(fails ? 1 : 0);
});
