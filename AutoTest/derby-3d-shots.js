// 데리스 3D 화면 장면 캡처(개발용) — 서버를 띄운 뒤: node AutoTest/derby-3d-shots.js [port=5193] [outDir] [n=12]
// 실제 서버 계산(socket/derby-sim.js)으로 타임라인을 만들고 AutoTest/derby-3d-preview.html 을 서버 주소 아래에 띄워 장면마다 찍는다.
// PC 1280×720 · 폰 390×844. 마지막에 12마리 경주 중 fps 를 잰다.
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const sim = require('../socket/derby-sim');
const TM = require('../js/derby-timing');

const PORT = parseInt(process.argv[2], 10) || 5193;
const OUT = process.argv[3] || path.join(__dirname, 'derby-shots');
const N = parseInt(process.argv[4], 10) || 12;
const BASE = 'http://localhost:' + PORT;
const CREATURES = ['hedgehog', 'turtle', 'panda', 'hamster', 'pufferfish', 'raccoon', 'rabbit', 'ribbonpig', 'cat', 'penguin'];
const NAMES = ['라마', '두부', '콩이', '보리', '하루', '망고', '새우', '호떡', '감자', '모찌', '쿠키', '토리'];
const wait = ms => new Promise(r => setTimeout(r, ms));

// 컷인·아이템 멈춤(던지기·고추)·사진 판정이 고루 있는 시드를 고른다
function pickRace() {
    let best = null;
    for (let s = 1; s < 400; s++) {
        const r = sim.simulate(Array(N).fill({}), s * 131 + 7), pl = TM.plan(r);
        const score = (pl.cuts.length ? 3 : 0) + (pl.focus.some(f => f.k === 'throw') ? 2 : 0) + (pl.focus.some(f => f.k === 'boost') ? 2 : 0) + (r.photo ? 3 : 0) + (r.events.some(e => e.k === 'boulder') ? 1 : 0);
        if (!best || score > best.score) best = { score, seed: s * 131 + 7, r, pl };
        if (score >= 11) break;
    }
    return best;
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const { r, pl, seed } = pickRace();
    const players = Array.from({ length: N }, (_, i) => ({ idx: i, id: NAMES[i], owner: NAMES[i], creature: CREATURES[i % CREATURES.length], colorIdx: i }));
    const payload = { countdownMs: 1000, durationMs: pl.totalMs, ...r, players };
    const me = NAMES[2];
    const html = fs.readFileSync(path.join(__dirname, 'derby-3d-preview.html'), 'utf8');
    const intro = pl.introS, firstFin = pl.evDisp[r.events.findIndex(e => e.k === 'finish')];
    const throwF = pl.focus.find(f => f.k === 'throw') || pl.focus[0], boostF = pl.focus.find(f => f.k === 'boost'), cut = pl.cuts[0];
    const pod = intro + pl.raceS + pl.dipS;
    const shots = [
        ['01-lineup', null],
        ['02-intro-card', 1.2],
        ['03-gate-sweep', TM.T.intro.card + TM.T.intro.sweep * 0.45],
        ['04-top-count', TM.T.intro.card + TM.T.intro.sweep + TM.T.intro.rise + TM.T.intro.hold + 0.9],
        ['05-race-start', intro + 0.4],
        ['06-mid-race-caption', intro + 16],
        throwF && ['07-item-focus', intro + throwF.at + 0.3],
        boostF && ['08-boost-rush', intro + boostF.at + 0.35],
        cut && ['09-cutin', intro + cut.at + 0.45],
        ['10-final-slowmo', intro + firstFin - 1.2],
        ['11-finish', intro + firstFin + 0.3],
        ['12-podium', pod + 2.2],
        ['13-podium-board', pod + TM.T.podium.board + (r.photo ? 1.8 : 0) + 0.25 + N * 0.42 + 1.6]
    ].filter(Boolean);
    console.log(`seed ${seed} · 코스 ${r.course} · 사진판정 ${r.photo} · 컷인 ${pl.cuts.length} · 멈춤 ${pl.focus.length} · 재생 ${pl.totalS.toFixed(1)}s`);
    const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
    const result = {};
    for (const [tag, vp] of [['pc', { width: 1280, height: 720 }], ['phone', { width: 390, height: 844 }]]) {
        const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: tag === 'phone' ? 2 : 1 });
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
        await page.route('**/__derby-preview.html', rt => rt.fulfill({ status: 200, contentType: 'text/html', body: html }));
        await page.goto(BASE + '/__derby-preview.html');
        await page.waitForFunction(() => !!window.__derbyPreview, null, { timeout: 30000 });
        await page.evaluate(([p, m]) => window.__derbyPreview.lineup(p, m), [players, me]);
        await wait(2500);
        for (const [name, at] of shots) {
            if (at == null) { await page.screenshot({ path: path.join(OUT, `${tag}-${name}.png`) }); continue; }
            await page.evaluate(([p, s, m]) => window.__derbyPreview.play(p, s, m), [payload, at - 0.25, me]);
            await wait(250);
            await page.screenshot({ path: path.join(OUT, `${tag}-${name}.png`) });
        }
        // fps: 12마리 경주 한복판 6초
        await page.evaluate(([p, s, m]) => window.__derbyPreview.play(p, s, m), [payload, intro + 10, me]);
        await wait(6000);
        const dbg = await page.evaluate(() => window.__derbyPreview.debug());
        result[tag] = { fps: +dbg.fps.toFixed(1), calls: dbg.calls, triangles: dbg.triangles, errors };
        await ctx.close();
    }
    await browser.close();
    console.log(JSON.stringify(result, null, 1));
    console.log('저장: ' + OUT);
})().catch(e => { console.error(e); process.exit(1); });
