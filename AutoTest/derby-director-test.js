// 데리스 사건 연출 계획 테스트 (docs/goal/deguri-race-3d.md "v8") — 서버 없이
// js/derby-timing.js plan(timeline): 경주는 늘 같은 빠르기(DIR.pace)로 흐르고, 느린 화면은 큰 기술 컷인뿐이다.
//  1) 같은 타임라인 → 같은 계획(두 번·JSON 왕복)
//  2) 100시드 × N=2~6 × 장거리·단거리 × 당첨 1등/가운데/꼴찌:
//     - 재생 빠르기: 컷인 동안만 T.cutSlow, 나머지는 모두 DIR.pace(빨리 감기·멈춤·벌리기 없음). 단거리는 컷인 0
//     - 사건 화면끼리 겹치지 않고, 장거리는 화면이 끝나고(여운 포함) 다음 화면·결승 다툼 화면까지 숨 고르기 DIR.breath 초
//     - 화면에 담은 사건은 lead 초 전에 시작하고 hold 초 뒤까지 이어진다, 담을 동물에 그 사건 동물이 있다
//     - 화면 밖 사건은 셋 중 하나: 출발 화면이 보여 준다 · 결승 다툼 화면(tFin 뒤) · 머리 위 배지만(evMute)
//     - 당첨 자리 주인 바뀜(passes)은 모두 사건 화면 안
// 사용: node AutoTest/derby-director-test.js
const assert = require('assert');
const sim = require('../socket/derby-sim');
const TM = require('../js/derby-timing');

const players = n => Array.from({ length: n }, (_, i) => ({ idx: i, owner: 'p' + (i + 1), creature: 'cat' }));
const CAPTION = ['item', 'throw', 'hitItem', 'dodge', 'miss', 'boost', 'leap', 'trip', 'stumble', 'dizzy', 'taunt', 'boulder', 'knock', 'jump', 'skill', 'tired', 'lead'];
const who = (e) => e.k === 'dodge' ? [e.i, e.j] : e.k === 'boulder' ? [] : e.j != null && (e.k === 'throw' || e.k === 'hitItem' || e.k === 'miss' || (e.k === 'item' && e.kind === 'throw')) ? [e.i, e.j] : [e.i];
const D = TM.DIR, T = TM.T, EPS = 0.002, STEP = 0.05;   // 계획의 a·b·D 는 ms 로 반올림, STEP = 경주 초 ↔ 보이는 초 잔걸음 오차
let fails = 0;
const check = (label, fn) => { try { fn(); } catch (e) { fails++; if (fails < 25) console.log(`[${label}] FAIL: ${e.message}`); } };

// 1) 결정론
for (const mode of ['long', 'short']) for (const n of [3, 6]) {
    const r = sim.simulate(players(n), 9001 + n, mode);
    check(`determinism ${mode} n=${n}`, () => {
        const a = JSON.stringify(TM.plan(r));
        assert.strictEqual(a, JSON.stringify(TM.plan(r)), '두 번 계산이 다르다');
        assert.strictEqual(a, JSON.stringify(TM.plan(JSON.parse(JSON.stringify(r)))), 'JSON 왕복 뒤 다르다');
    });
}
console.log(`[determinism] ${fails ? 'FAIL' : 'OK'}`);

// 2) 범위
const stat = a => a.length ? `min ${Math.min(...a).toFixed(1)} / 평균 ${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)} / max ${Math.max(...a).toFixed(1)}` : '-';
for (const mode of ['long', 'short']) {
    const shotsN = [], cutsN = [], raceS = [], shotLen = [];
    let caption = 0, inShot = 0, start = 0, finalCov = 0, muted = 0, passes = 0, plans = 0;
    for (const n of [2, 3, 4, 5, 6]) for (let s = 1; s <= 100; s++) {
        const r = sim.simulate(players(n), s * 7919 + n, mode);
        for (const tr of [...new Set([1, Math.ceil(n / 2), n])]) {
            const pl = TM.plan({ ...r, result: { targetRank: tr } }), ev = r.events;
            plans++; shotsN.push(pl.shots.length); cutsN.push(pl.cuts.length); raceS.push(pl.raceS);
            check(`${mode} n=${n} seed=${s} t=${tr}`, () => {
                // 재생 빠르기 (장거리: 컷인 T.cutSlow · 당첨 결승 직전 마이크로 슬로우 T.finSlow.scale · 나머지 DIR.pace / 단거리: 전부 DIR.pace)
                if (mode === 'short') assert.strictEqual(pl.cuts.length, 0, '단거리 컷인');
                let finSlowN = 0;
                for (let k = 0; k + 2 < pl.race.length; k++) {   // 마지막 걸음은 경주 끝에 맞춰 짧을 수 있다
                    const v = (pl.race[k + 1] - pl.race[k]) / pl.H, d = (k + 1) * pl.H, rt0 = pl.race[k];
                    const cut = pl.cuts.some(c => d > c.at + EPS && d <= c.at + T.cutin + pl.H + EPS);
                    const finSlow = mode === 'long' && n > 1 && rt0 >= pl.tgtT - T.finSlow.pre && rt0 < pl.tgtT + T.finSlow.post;
                    const want = cut ? T.cutSlow : (finSlow ? T.finSlow.scale : D.pace);
                    if (!cut && finSlow) finSlowN++;
                    assert.ok(Math.abs(v - want) < 1e-6 || (cut && Math.abs(v - (finSlow ? T.finSlow.scale : D.pace)) < 1e-6 && pl.cuts.every(c => d > c.at + T.cutin - pl.H - EPS || d <= c.at)), `빠르기 ${v.toFixed(3)} != ${want.toFixed(3)} @${d.toFixed(2)}`);
                }
                if (mode === 'long' && n > 1) assert.ok(finSlowN > 0, '장거리 당첨 결승 마이크로 슬로우 누락');
                if (mode === 'short') assert.strictEqual(finSlowN, 0, '단거리 결승 슬로우 금지');
                // 화면끼리 안 겹친다, 순서대로, 숨 고르기
                for (let k = 0; k < pl.shots.length; k++) {
                    const S = pl.shots[k], N = pl.shots[k + 1];
                    assert.ok(S.b > S.a, '빈 화면');
                    assert.ok(S.who.length || S.rock != null, '담을 것이 없는 화면');
                    shotLen.push(S.b - S.a);
                    if (N) assert.ok(N.a >= S.b + (mode === 'long' ? D.breath - STEP : -EPS), `화면 ${k}·${k + 1} 사이 ${(N.a - S.b).toFixed(3)}초`);
                }
                if (mode === 'long' && pl.shots.length) {
                    let k = 0; while (k < pl.race.length && pl.race[k] < pl.tFin) k++;
                    assert.ok(k * pl.H >= pl.shots[pl.shots.length - 1].b + D.breath - STEP, '결승 다툼 화면 앞 숨 고르기');
                }
                const evShot = new Map();
                pl.shots.forEach((S, si) => S.ev.forEach(q => { assert.ok(!evShot.has(q), '사건이 두 화면에'); evShot.set(q, si); }));
                ev.forEach((e, q) => {
                    if (!CAPTION.includes(e.k)) return;
                    caption++;
                    const t = e.t / 1000, dq = pl.evDisp[q];
                    if (evShot.has(q)) {
                        const S = pl.shots[evShot.get(q)], x = S.seq.find(z => Math.abs(z.D - dq) < EPS && who(e).every(i => z.who.includes(i)));
                        assert.ok(x, `사건 ${q}(${e.k}) 화면 안 기록 없음`);
                        assert.ok(S.a <= dq - D.lead + EPS, `사건 ${q}(${e.k}) lead 부족 ${(dq - S.a).toFixed(3)}`);
                        assert.ok(S.b >= dq + x.h - EPS, `사건 ${q}(${e.k}) hold 부족 ${(S.b - dq).toFixed(3)} < ${x.h}`);
                        for (const i of who(e)) assert.ok(S.who.includes(i), `사건 ${q}(${e.k}) 동물 ${i} 가 화면 밖`);
                        assert.ok(!pl.evMute[q], '화면 안 사건인데 배지만으로 돌렸다');
                        inShot++;
                    } else if (pl.evMute[q]) muted++;
                    else if (t < D.startCover * D.pace) start++;
                    else { assert.ok(t >= pl.tFin - EPS, `사건 ${q}(${e.k}) @${t}s 가 화면도 배지도 아니다(tFin ${pl.tFin.toFixed(2)})`); finalCov++; }
                });
                pl.passes.forEach((p, k) => {
                    passes++;
                    const S = pl.shots.find(z => z.pass.includes(k));
                    assert.ok(S, '당첨 자리 바뀜이 화면 밖');
                    assert.ok(S.a <= p.D - D.lead + EPS && S.b >= p.D + D.hold - EPS, '당첨 자리 바뀜 lead/hold 부족');
                    assert.ok(S.who.includes(p.up) && S.who.includes(p.down), '당첨 자리 바뀜 동물이 화면 밖');
                });
            });
        }
    }
    console.log(`  ${mode === 'long' ? '장거리' : '단거리'} ${plans}판: 경주 재생 ${stat(raceS)}s · 화면 수 ${stat(shotsN)} · 화면 길이 ${stat(shotLen)}s · 큰 기술 컷인 ${stat(cutsN)}`);
    console.log(`         사건 ${caption}: 화면 안 ${inShot} · 출발 화면 ${start} · 결승 다툼 화면 ${finalCov} · 배지만 ${muted} · 당첨 자리 바뀜 ${passes}`);
}

console.log(fails ? `\nFAIL ${fails}` : '\nALL PASS');
process.exit(fails ? 1 : 0);
