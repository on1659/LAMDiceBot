// 데리스 사건 연출 계획 테스트 (docs/goal/deguri-race-3d.md "Event director (v6)") — 서버 없이
// js/derby-timing.js plan(timeline).shots: 자막이 붙는 사건마다 카메라가 lead 초 먼저 가 있고 hold 초 머무는 '사건 화면'.
//  1) 같은 타임라인 → 같은 화면 계획(두 번·JSON 왕복)
//  2) 100시드 × N=2~6 × 장거리·단거리 × 당첨 1등/가운데/꼴찌:
//     - 자막 사건(아이템·던지기·맞음·피함·빗나감·불꽃·훌쩍·넘어짐·휘청·어지럼·약 올리기·바위·쾅·뛰어넘기·기술·지침·선두 바뀜)은 셋 중 하나:
//       (가) 사건 화면 안 — 그 화면이 사건 lead 초 전에 시작하고 hold 초 뒤까지 이어진다, 담을 동물에 그 사건 동물이 있다
//       (나) 출발 화면(경주 4.2초 전)이 다 보여 주거나, 결승 다툼 화면(tFin 뒤 — 모두 같은 카메라)에서 화면이 그 동물이 보일 때만 자막을 낸다
//       (다) 자막을 안 낸다(evMute) — 꼭 보여 줄 사건(hard)은 결승 다툼 화면 밖에선 하나도 없어야 한다
//     - 사건 화면끼리 겹치지 않는다(가까우면 느린 화면으로 벌렸다)
//     - 당첨 자리 주인 바뀜(passes)도 모두 사건 화면 안
//     - 단거리는 느린 화면 없이(보이는 시간 = 경주 시간)
//     - 느리게 벌려 늘어난 경주 재생 길이는 판마다 +20% 이내(벌리기 없이 = DIR.slowMin 1 로 다시 계산한 길이와 비교)
//     - 빨리 감기(v7, 장거리만): 배율 ≤ FF.max, 사건 화면 안·출발 화면(경주 startCover 초 전)·결승 다툼 화면(tFin 뒤)·아이템 멈춤·컷인 동안엔 없다,
//       빨라진 걸음 앞뒤로 배율이 한 걸음에 FF.rate × H 넘게 바뀌지 않는다(고르게), plan.ffs 표시 구간은 배율 > FF.cue 인 곳. 단거리는 없다
//  보고: 경주 재생 길이 전·후, 화면 수·길이, 자막 뺀 사건 종류, 빨리 감기 전·후(FF.max 1 로 다시 계산한 길이와 비교)
// 사용: node AutoTest/derby-director-test.js
const assert = require('assert');
const sim = require('../socket/derby-sim');
const TM = require('../js/derby-timing');

const players = n => Array.from({ length: n }, (_, i) => ({ idx: i, owner: 'p' + (i + 1), creature: 'cat' }));
const CAPTION = ['item', 'throw', 'hitItem', 'dodge', 'miss', 'boost', 'leap', 'trip', 'stumble', 'dizzy', 'taunt', 'boulder', 'knock', 'jump', 'skill', 'tired', 'lead'];
const HARD = e => e.k !== 'tired' && !(e.k === 'skill' && !e.big) && e.k !== 'lead';   // 선두 바뀜은 후반만 hard(계획이 정한다) — 여기선 느슨하게
const who = (e) => e.k === 'dodge' ? [e.i, e.j] : e.k === 'boulder' ? [] : e.j != null && (e.k === 'throw' || e.k === 'hitItem' || e.k === 'miss' || (e.k === 'item' && e.kind === 'throw')) ? [e.i, e.j] : [e.i];
const D = TM.DIR, EPS = 0.002, SLOW_MIN = TM.DIR.slowMin;   // 계획의 a·b·D 는 ms 로 반올림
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
    const shotsN = [], raceS = [], baseS = [], addS = [], addPct = [], muteSoft = [], shotLen = [], muteKind = {}, noFF = [], ffSave = [], ffShown = [];
    let caption = 0, inShot = 0, start = 0, finalCov = 0, muted = 0, mutedHardEarly = 0, passes = 0, plans = 0;
    for (const n of [2, 3, 4, 5, 6]) for (let s = 1; s <= 100; s++) {
        const r = sim.simulate(players(n), s * 7919 + n, mode);
        for (const tr of [...new Set([1, Math.ceil(n / 2), n])]) {
            const pl = TM.plan({ ...r, result: { targetRank: tr } }), ev = r.events;
            D.slowMin = 1; const base = TM.plan({ ...r, result: { targetRank: tr } }).raceS; D.slowMin = SLOW_MIN;   // 느리게 벌리기 없이(= 이 계획 전 길이)
            const FFM = TM.FF.max; TM.FF.max = 1; const nf = TM.plan({ ...r, result: { targetRank: tr } }).raceS; TM.FF.max = FFM;   // 빨리 감기 없이
            noFF.push(nf); ffSave.push(nf - pl.raceS); ffShown.push(pl.ffs.reduce((x, y) => x + y[1] - y[0], 0));
            plans++; shotsN.push(pl.shots.length); raceS.push(pl.raceS); baseS.push(base); addS.push(pl.raceS - base); addPct.push((pl.raceS - base) / base * 100);
            let ms = 0;
            check(`${mode} n=${n} seed=${s} t=${tr}`, () => {
                // 화면끼리 안 겹친다, 순서대로
                for (let k = 1; k < pl.shots.length; k++) assert.ok(pl.shots[k].a >= pl.shots[k - 1].b - EPS, `화면 ${k - 1}·${k} 겹침 ${pl.shots[k - 1].b.toFixed(3)} > ${pl.shots[k].a.toFixed(3)}`);
                for (const S of pl.shots) {
                    assert.ok(S.b > S.a, '빈 화면');
                    assert.ok(S.who.length || S.rock != null, '담을 것이 없는 화면');
                    shotLen.push(S.b - S.a);
                    if (mode === 'short') continue;
                    // 화면 사이를 벌렸으면 그 사이가 실제로 느리게 흐른다(보이는 시간 > 경주 시간)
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
                        assert.ok(!pl.evMute[q], '화면 안 사건인데 자막을 뺐다');
                        inShot++;
                    } else if (pl.evMute[q]) {
                        muted++; ms++;
                        const key = e.k + (e.k === 'skill' ? (e.big ? '(큰)' : '(작은)') : '') + (t >= pl.tFin ? '·결승다툼' : '');
                        muteKind[key] = (muteKind[key] || 0) + 1;
                        if (mode === 'long' && HARD(e) && t >= D.startCover && t < pl.tFin) mutedHardEarly++;
                    } else if (t < D.startCover) start++;
                    else { assert.ok(t >= pl.tFin - EPS, `사건 ${q}(${e.k}) @${t}s 가 화면도 자막 빼기도 아니다(tFin ${pl.tFin.toFixed(2)})`); finalCov++; }
                });
                pl.passes.forEach((p, k) => {
                    passes++;
                    const S = pl.shots.find(z => z.pass.includes(k));
                    assert.ok(S, '당첨 자리 바뀜이 화면 밖');
                    assert.ok(S.a <= p.D - D.lead + EPS && S.b >= p.D + D.hold - EPS, '당첨 자리 바뀜 lead/hold 부족');
                    assert.ok(S.who.includes(p.up) && S.who.includes(p.down), '당첨 자리 바뀜 동물이 화면 밖');
                });
                if (mode === 'short') assert.ok(Math.abs(pl.raceS - base) < 1e-9, '단거리가 느려졌다');
                // 빨리 감기
                const H = pl.H, F = TM.FF, sc = k => (pl.race[k + 1] - pl.race[k]) / H;
                if (mode === 'short') assert.strictEqual(pl.ffs.length, 0, '단거리 빨리 감기');
                for (let k = 0; k + 1 < pl.race.length; k++) {
                    const s0 = sc(k); if (s0 <= 1 + 1e-6) continue;
                    const d = (k + 1) * H, rt = pl.race[k];
                    assert.ok(mode === 'long' && s0 <= F.max + 1e-6, `배율 ${s0.toFixed(3)} @${d.toFixed(2)}`);
                    assert.ok(rt >= D.startCover - 1e-6 && rt < pl.tFin, `출발·결승 다툼 화면에서 빨리 감기 @${rt.toFixed(2)}`);
                    for (const S of pl.shots) assert.ok(d <= S.a + EPS || d - H >= S.b - EPS, `사건 화면(${S.a}~${S.b}) 안에서 빨리 감기 @${d.toFixed(3)} ×${s0.toFixed(2)}`);
                    for (const f of pl.focus) assert.ok(d < f.at - EPS || d - H > f.at + f.dur + TM.T.focusOut + EPS, '아이템 멈춤 중 빨리 감기');
                    for (const c of pl.cuts) assert.ok(d < c.at - EPS || d - H > c.at + TM.T.cutin + EPS, '컷인 중 빨리 감기');
                    if (k + 2 < pl.race.length) assert.ok(Math.abs(sc(k + 1) - s0) <= F.rate * H + 1e-6, `빨리 감기 배율이 튄다 ${s0.toFixed(3)} → ${sc(k + 1).toFixed(3)} @${d.toFixed(2)}`);
                    if (k > 0) assert.ok(Math.abs(s0 - sc(k - 1)) <= F.rate * H + 1e-6, `빨리 감기 배율이 튄다 ${sc(k - 1).toFixed(3)} → ${s0.toFixed(3)} @${d.toFixed(2)}`);
                }
                for (const [a, b] of pl.ffs) {
                    assert.ok(b - a >= F.cueMin - EPS && a >= 0 && b <= pl.raceS + EPS, '빨리 감기 표시 구간');
                    for (let k = Math.ceil(a / H); k + 1 < Math.floor(b / H); k++) assert.ok(sc(k) > F.cue - 0.02, `표시 구간 안 배율 ${sc(k).toFixed(2)}`);
                }
            });
            muteSoft.push(ms);
        }
    }
    check(`${mode} hard 사건 자막 빼기`, () => assert.strictEqual(mutedHardEarly, 0, `꼭 보여 줄 사건 ${mutedHardEarly}개가 결승 다툼 화면 전에 자막이 빠졌다`));
    console.log(`  ${mode === 'long' ? '장거리' : '단거리'} ${plans}판: 경주 재생 ${stat(raceS)}s (벌리기 없이 ${stat(baseS)}s) · 늘어난 초 ${stat(addS)} · 늘어난 % ${stat(addPct)}`);
    console.log(`         빨리 감기 없이 ${stat(noFF)}s → 줄어든 초 ${stat(ffSave)} · '빨리 감기' 표시 ${stat(ffShown)}s`);
    console.log(`         화면 수 ${stat(shotsN)} · 화면 길이 ${stat(shotLen)}s · 자막 뺀 종류 ${JSON.stringify(muteKind)}`);
    check(`${mode} 길이 +20% 이내`, () => assert.ok(Math.max(...addPct) <= 20, '가장 많이 늘어난 판 ' + Math.max(...addPct).toFixed(1) + '%'));
    console.log(`         자막 사건 ${caption}: 화면 안 ${inShot} · 출발 화면 ${start} · 결승 다툼 화면 ${finalCov} · 자막 뺌 ${muted}(판당 ${stat(muteSoft)}) · 꼭 보여 줄 사건 뺌(결승 전) ${mutedHardEarly} · 당첨 자리 바뀜 ${passes}`);
}

console.log(fails ? `\nFAIL ${fails}` : '\nALL PASS');
process.exit(fails ? 1 : 0);
