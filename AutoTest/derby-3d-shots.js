// 데리스 3D 화면 장면 캡처(개발용) — 서버를 띄운 뒤: node AutoTest/derby-3d-shots.js [port=5193] [outDir] [--video] [--mode=long|short] [--vp=pc|phone]
// 실제 서버 계산(socket/derby-sim.js)으로 경기를 만들고(달리는 5마리 + 쉬는 1마리, 3등 당첨, 한 동물을 3명이 고름) AutoTest/derby-3d-preview.html 을
// 서버 주소 아래에 띄워 찍는다. 출발·결승 같은 순간 연출(막 터짐·물결·N등)은 몇 초 앞에서 틀어 실제 시간으로 찍는다(건너뛰어 틀면 놓친다).
// PC 1280×720 · 폰 390×844, 장거리·단거리. 장거리는 같은 장면들의 fps·그림 호출 수·삼각형 수·한 프레임 CPU ms 도 잰다. --video 면 결승 5초 mp4(ffmpeg 필요)
// --perf=이름 이면 캡처 없이 성능만 재서 outDir/perf-이름.json 에 쓴다(같은 장면을 바꾸기 전·후로 비교)
// --seed=숫자 = 다른 경기(기본 54 — 사건이 골고루 나온다), --only=이름,이름 = 장면 이름 앞부분만. 방 게임 장면: 대기 줄, 몸 풀기·웅크림, 사건별(돌멩이·몸 부딪힘·솔방울·바위·컷인), 당첨 자리 바뀜, 동점, 하이라이트
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const sim = require('../socket/derby-sim');
const TM = require('../js/derby-timing');

const PORT = parseInt(process.argv[2], 10) || 5193;
const OUT = process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : path.join(__dirname, 'derby-shots');
const optOf = k => (process.argv.find(a => a.startsWith('--' + k + '=')) || '').slice(k.length + 3);
const VIDEO = process.argv.includes('--video');
const PERF = optOf('perf'), MODE = optOf('mode'), VP = optOf('vp');
const BASE = 'http://localhost:' + PORT;
const LINEUP = ['hedgehog', 'turtle', 'panda', 'hamster', 'pufferfish', 'raccoon'];
const ANIMAL = { hedgehog: '고슴도치', turtle: '거북이', panda: '판다', hamster: '햄스터', pufferfish: '복어', raccoon: '너구리' };
const PICKERS = [['민수', '지은', '하늘'], ['라마'], ['아주아주긴이름의손님'], ['보리'], ['콩이']];
const ME = '라마', TARGET = 3, GATES = [0, 1, 2, 4, 5], SEED = +(optOf('seed') || 54);   // 3번 칸(햄스터)은 아무도 안 골라 쉰다
const ONLY = optOf('only').split(',').filter(Boolean);   // 장면 이름 앞부분(예 --only=01b,11)
const wait = ms => new Promise(r => setTimeout(r, ms));

// 서버(socket/derby.js startRace)와 같은 모양의 reveal. target = 당첨 등수('tie' = 여럿이 고른 0번 동물이 들어온 등수)
function makePayload(mode, target = TARGET) {
    const players = GATES.map((g, i) => ({ idx: i, gate: g, id: LINEUP[g], owner: ANIMAL[LINEUP[g]], creature: LINEUP[g], colorIdx: g, pickers: PICKERS[i] }));
    const bench = LINEUP.map((c, g) => g).filter(g => !GATES.includes(g)).map(g => ({ gate: g, id: LINEUP[g], owner: ANIMAL[LINEUP[g]], creature: LINEUP[g], colorIdx: g }));
    const r = sim.simulate(players, SEED, mode);
    const rankings = r.finishOrder.map((idx, k) => ({ idx, gate: players[idx].gate, creature: players[idx].creature, name: players[idx].owner, rank: k + 1, pickers: players[idx].pickers }));
    if (target === 'tie') target = r.finishOrder.indexOf(0) + 1;
    const t = rankings[target - 1];
    const result = { targetRank: target, voted: true, reason: `${target}등에 표가 몰려 ${target}등 당첨`, roulette: null, winners: t.pickers, outcome: t.pickers.length > 1 ? 'tie' : 'single', autoReady: [], rankings, picks: {}, rematch: false, redistributed: false, autoPicked: [] };
    const pl = TM.plan({ ...r, result: { targetRank: target } });
    return { payload: { countdownMs: 1000, durationMs: pl.totalMs, ...r, players, bench, result }, pl, r };
}
const heroAt = (pl, r) => { const P = pl.pod; return pl.introS + pl.raceS + pl.dipS + P.board + (pl.photo ? P.judge : 0) + P.pre + r.finishOrder.length * P.row + P.kak; };
// 장면: [이름, 틀기 시작(인트로 시작부터 초), 찍는 때(틀고 나서 실제 초)…, 다른 경기 결과면 그 payload]
function scenes(pl, r, mode) {
    const I = pl.intro, tW = I.card, tN = tW + I.warm, tR = tN + I.names, tF = tR + I.rear, tC = tF + I.hold, intro = pl.introS;
    const tg = intro + pl.evDisp[r.events.findIndex(e => e.k === 'finish' && e.place === TARGET)];
    const P = pl.pod, pod = intro + pl.raceS + pl.dipS, hero = heroAt(pl, r) - pod;
    const list = [];
    if (!pl.short) list.push(['01-card', 0, [0.6]], ['01b-warm', tW - 0.1, [0.6, 1.4, 2.3, 3.2]]);   // 몸 풀기(문 앞 → 한 마리씩 → 칸으로)
    list.push(['02-names-pop', tN - 0.2, [0.45, 1.2]]);           // 정면 + 막 + 칸마다 이름 톡톡
    if (!pl.short) list.push(['03-rear-tails', tR - 0.1, [0.5]]);  // 뒤에서 엉덩이·꼬리
    list.push(
        ['04-count-sky', tC - 0.2, [0.45, 2.0]],                    // 하늘에 3·2·1 + 칸 안에서 웅크림
        ['05-pop-burst', intro - 0.3, [0.42, 1.1]],                 // 문 열림 + 막 터짐 → 낮은 정면
        ['06-mid-race', intro + Math.min(18, pl.raceS * 0.45), [0.6]],                         // 당첨 칸·내 배지
        ['07-final-target', tg - 6.5, [0.5, 2.5]],                  // 당첨 다툼 무리 정면 → 결승 화면
        ['08-finish-touch', tg - 0.6, [0.6, 0.8, 1.2]],             // 막 물결·'3등 ★당첨'
        ['09-board', pod + P.board - 0.2, [hero - P.board]],        // 단상 + 따로 선 전광판 + 확정
        ['10-hero', pod + hero - 0.2, [1.4]]                        // 당첨 동물 조명
    );
    // 사건 장면: 화면에 나오는(계획이 빼지 않은) 첫 사건 몇 초 앞에서 틀어 실제 시간으로 찍는다(카메라가 제자리를 잡게)
    const first = (...ks) => r.events.findIndex((e, q) => ks.includes(e.k) && !pl.evMute[q]);
    for (const [name, q, offs] of [['11-pebble', first('trip', 'stumble'), [3.4, 4.05, 4.5, 5]], ['11b-bump', first('bump'), [4.05, 4.3]], ['11c-pinecone', first('throw'), [3.4, 4.1, 4.5, 5]], ['11d-boulder', first('knock', 'jump'), [3.6, 4.1, 4.6]]])
        if (q >= 0) list.push([name + '-' + r.events[q].k, intro + pl.evDisp[q] - 4, offs]);
    if (pl.cuts.length) list.push(['11e-cutin', intro + pl.cuts[0].at - 3, [2.9, 3.5, 5]]);
    if (pl.passes.length) list.push(['12-rank-pass', intro + pl.passes[0].D - 3, [2.5, 3.1, 3.9]]);
    { const x = makePayload(mode, 'tie'); list.push(['13-hero-tie', heroAt(x.pl, x.r) - 0.2, [1.4], x.payload]); }   // 여럿이 고른 동물 당첨 = 동점
    list.push(['14-race-a', intro + pl.raceS * 0.35 - 3, [3, 5]], ['15-race-b', intro + pl.raceS * 0.55 - 3, [3, 5]]);
    return { list, tg };
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const html = fs.readFileSync(path.join(__dirname, 'derby-3d-preview.html'), 'utf8');
    const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
    const perf = {};
    const open = async (vp, scale, video) => {
        const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: scale, ...(video ? { recordVideo: { dir: OUT, size: vp } } : {}) });
        const page = await ctx.newPage(), errors = [];
        page.on('pageerror', e => errors.push(e.message));
        page.on('console', m => { if (m.type() === 'error' || m.text().includes('[데리스]')) errors.push(m.text()); });   // [데리스] = 사전에 없는 글자(js/derby-text.js)
        await page.route('**/__derby-preview.html', rt => rt.fulfill({ status: 200, contentType: 'text/html', body: html }));
        await page.goto(BASE + '/__derby-preview.html');
        await page.waitForFunction(() => !!window.__derbyPreview, null, { timeout: 30000 });
        return { ctx, page, errors };
    };
    const play = (page, payload, at) => page.evaluate(([p, s, m]) => window.__derbyPreview.play(p, s, m), [payload, at, ME]);
    for (const mode of MODE ? [MODE] : PERF ? ['long'] : ['long', 'short']) {
        const { payload, pl, r } = makePayload(mode);
        const { list: all, tg } = scenes(pl, r, mode), list = ONLY.length ? all.filter(([n]) => ONLY.some(o => n.startsWith(o))) : all;
        console.log(`${mode}: 코스 ${r.course} · ${TARGET}등 당첨 · 사진 판정 ${pl.photo} · 인트로 ${pl.introS.toFixed(2)}s · 경주 ${pl.raceS.toFixed(1)}s · 전체 ${pl.totalS.toFixed(1)}s`);
        for (const [tag, vp] of [['pc', { width: 1280, height: 720 }], ['phone', { width: 390, height: 844 }]]) {
            if (VP && VP !== tag) continue;
            const { ctx, page, errors } = await open(vp, tag === 'phone' ? 2 : 1);
            const shot = name => page.screenshot({ path: path.join(OUT, `${mode}-${tag}-${name}.png`) });
            if (!PERF && mode === 'long' && (!ONLY.length || ONLY.includes('00'))) {   // 대기 줄(내 동물 = 거북이)
                await page.evaluate(([ls, names]) => window.__derbyPreview.lineup(ls.map((c, k) => ({ idx: k, id: c, owner: names[c], creature: c, colorIdx: k })), 'turtle'), [LINEUP, ANIMAL]);
                await wait(1500); await shot('00-lineup');
            }
            for (const [name, at, offs, other] of PERF ? [] : list) {
                await play(page, other || payload, at);
                const t0 = Date.now();
                for (let k = 0; k < offs.length; k++) {
                    const w = offs[k] * 1000 - (Date.now() - t0); if (w > 0) await wait(w);
                    await shot(name + (offs.length > 1 ? '-' + k : ''));
                }
            }
            if (!PERF && mode === 'long' && (!ONLY.length || ONLY.includes('17'))) {   // 하이라이트: 장면마다 가운데 한 장, 끝나면 경주 끝 화면
                const lens = await page.evaluate(([p, m]) => window.__derbyPreview.highlight(p, m), [payload, ME]), t0 = Date.now(); let sum = 0;
                for (let k = 0; k <= lens.length; k++) { await wait(Math.max(0, (sum + (lens[k] || 3) / 2) * 1000 - (Date.now() - t0))); await shot('17-highlight-' + k); sum += lens[k] || 0; }
            }
            if (mode === 'long' && (PERF || !ONLY.length)) {   // 같은 장면 성능: 출발문·출발 직후·경주 중·결승 앞·단상
                perf[tag] = {};
                for (const [name, at] of [['gate', pl.introS - 4], ['start', pl.introS + 0.2], ['mid', pl.introS + 20], ['final', tg - 1], ['podium', pl.introS + pl.raceS + pl.dipS + 3]]) {
                    await play(page, payload, at);
                    await wait(1200);
                    const a = [], t0 = Date.now(); for (let k = 0; k < 6; k++) { if (k) await wait(800); a.push(await page.evaluate(() => window.__derbyPreview.debug())); }
                    const f = a[a.length - 1].frames - a[0].frames, sec = (Date.now() - t0) / 1000;
                    perf[tag][name] = { fps: Math.round(f / sec), cpuMs: +((a[a.length - 1].cpu - a[0].cpu) / Math.max(1, f)).toFixed(2), calls: Math.max(...a.map(d => d.calls)), triangles: Math.max(...a.map(d => d.triangles)), phase: a[a.length - 1].phase, shot: a[a.length - 1].shot, hidBodies: a[a.length - 1].hid, vig3d: a[a.length - 1].vig ? a[a.length - 1].vig.groups.map(g => g.on) : null };
                }
            }
            if (errors.length) console.log(mode, tag, '페이지 오류:', errors);
            if (perf[tag]) perf[tag].errors = errors.slice();
            await ctx.close();
        }
        if (VIDEO && mode === 'long') {   // 결승 5초 영상(PC): 당첨 등수가 들어오기 3초 전부터
            const { ctx, page } = await open({ width: 1280, height: 720 }, 1, true);
            await play(page, payload, tg - 3.5);
            await wait(5600);
            const vid = page.video(); await ctx.close();
            const webm = await vid.path(), mp4 = path.join(OUT, 'long-pc-finish.mp4');
            try {   // 앞쪽(페이지 불러오는 동안)은 잘라 내고 끝 5.2초만
                const dur = parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', webm]).toString());
                execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', String(Math.max(0, dur - 5.2)), '-i', webm, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
                fs.unlinkSync(webm); console.log('영상: ' + mp4);
            } catch (e) { console.log('ffmpeg 실패 — webm 그대로: ' + webm); }
        }
    }
    await browser.close();
    console.log(JSON.stringify(perf, null, 1));
    if (PERF) fs.writeFileSync(path.join(OUT, 'perf-' + PERF + '.json'), JSON.stringify(perf, null, 1));
    console.log('저장: ' + OUT);
})().catch(e => { console.error(e); process.exit(1); });
