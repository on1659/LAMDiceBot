// 데리스 결정론·길이·결승 간격·규칙 회귀 테스트 (docs/goal/deguri-race-3d.md Tests)
//  1) 같은 시드 두 번 → 타임라인 JSON 바이트 동일 (N=4,5,6 × 장거리·단거리) / 동물 종류를 바꿔도 같은 결과 / 재생 계획도 동일
//  2) 100시드 × N=2~6(달리는 = 고른 동물 수) × 장거리·단거리: 전원 결승·순위 중복 없음, 밤송이 사건 없음·바위는 큰 것(r≥0.8), 이웃 결승 간격 ≥ FINISH_GAP_MIN, 레인 범위, 프레임 수,
//     화면에서 결승선을 넘는 순서(프레임 d) = finishOrder,
//     단거리 = 공통 주로 사건·가벼운 기믹 허용, 장거리 = 새 아이템·돌발 사건은 상수(ITEM_STOP·CHAOS_END) 앞에서만 시작
//     길이 보고: 경주 재생(raceS)·전체 재생 / 보정 통계(속도만·넘어지기·최소 간격)
//  3) 몸 부딪힘(장거리 6마리 40시드): 동물 종류와 무관, 실제로 맞닿은 순간에만, 결승 직전 구간 밖, 밀린 쪽이 반대로 밀린다, 몸이 겹친 채 0.1초를 넘기지 않는다
//  4) 규칙(socket/derby.js rules): 투표 룰렛·무효 표·꼴등 기본, 당첨 판정(한 명·동점·아무도 안 고름), 모두 같은 동물 → 무작위 재분배(서로 다른 2마리 이상)
// 사용: node AutoTest/derby-determinism-test.js
const assert = require('assert');
const sim = require('../socket/derby-sim');
const TM = require('../js/derby-timing');
const C = require('../js/derby-course');
const { rules } = require('../socket/derby');

const { FINISH_GAP_MIN: GAP, ITEM_STOP, CHAOS_END, FINAL_ZONE } = sim.constants;
const LENGTHS = { long: [420, 510, 460], short: [280, 310, 290] };
const RACE_S = { long: [44, 66], short: [29, 39] };
const FIRST_MS = { long: [56000, 89000], short: [38000, 51000] };
const players = (n, creature) => Array.from({ length: n }, (_, i) => ({ idx: i, owner: 'p' + (i + 1), creature: creature || 'hamster' }));
let fails = 0;
const check = (label, fn) => { try { fn(); } catch (e) { fails++; console.log(`[${label}] FAIL: ${e.message}`); } };
const ITEM_KINDS = ['item', 'throw', 'boost', 'leap', 'hitItem', 'dodge', 'miss'];
const GONE_KINDS = ['trapSet', 'trapHit', 'hop'];   // 밤송이는 2026-12-14 뺐다(사건이 나오면 안 된다)
const CHAOS_KINDS = ['trip', 'stumble', 'dizzy', 'boulder', 'knock', 'jump', 'taunt', 'skill'];
const SHORT_FORBIDDEN = ['throw', 'hitItem', 'dodge', 'miss', 'leap', 'boulder', 'knock', 'jump', 'dizzy', 'taunt', 'skill'];
const isShortLight = e => e.k === 'bump' || e.k === 'boost' || (e.k === 'stumble' && !e.end);

// 1) 결정론
for (const mode of ['long', 'short']) for (const n of [4, 5, 6]) for (const seed of [1, 424242]) {
    const ra = sim.simulate(players(n), seed, mode);
    const a = JSON.stringify(ra);
    check(`determinism ${mode} n=${n} seed=${seed}`, () => {
        assert.strictEqual(a, JSON.stringify(sim.simulate(players(n), seed, mode)), '같은 시드인데 다르다');
        assert.strictEqual(a, JSON.stringify(sim.simulate(players(n, 'panda'), seed, mode)), '동물 종류가 결과를 바꿨다');
        assert.strictEqual(JSON.stringify(TM.plan(ra)), JSON.stringify(TM.plan(JSON.parse(a))), '재생 계획이 JSON 왕복 뒤 다르다');
        assert.strictEqual(ra.mode, mode);
    });
}
console.log(`[determinism] ${fails ? 'FAIL' : 'OK'}`);

// 2) 100시드 × N × 방식
const f = a => a.toFixed(1) + 's';
// 화면은 코끝을 프레임 d 에 맞춰 그린다(js/derby-3d.js bodyD) — d 가 결승선을 넘는 순서가 곧 화면 순서
const crossOrder = (r, n) => {
    const at = i => { for (let k = 1; k < r.frames.length; k++) { const a = r.frames[k - 1][i * 3] / 100, b = r.frames[k][i * 3] / 100; if (a < r.L && b >= r.L) return k - 1 + (r.L - a) / (b - a); } return Infinity; };
    const t = Array.from({ length: n }, (_, i) => at(i));
    return t.map((_, i) => i).sort((a, b) => t[a] - t[b]);
};
const st = a => `min ${f(Math.min(...a))} / 평균 ${f(a.reduce((x, y) => x + y, 0) / a.length)} / max ${f(Math.max(...a))}`;
for (const mode of ['long', 'short']) for (const n of [2, 3, 4, 5, 6]) {   // 달리는 동물 = 고른 동물 종류 수(2~6)
    const races = [], totals = [], firsts = [];
    let natural = 0, speed = 0, trip = 0, tripRaces = 0, minGap = Infinity, itemRaces = 0, lightTotal = 0;
    for (let s = 1; s <= 100; s++) {
        const seed = s * 7919 + n;
        const r = sim.simulate(players(n), seed, mode);
        const pl = TM.plan(r);
        races.push(pl.raceS); totals.push(pl.totalS); firsts.push(r.firstT / 1000);
        if (!r.fix.speed && !r.fix.trip) natural++;
        if (r.fix.speed && !r.fix.trip) speed++;
        if (r.fix.trip) { tripRaces++; trip += r.fix.trip; }
        minGap = Math.min(minGap, r.fix.gap);
        if (r.events.some(e => ITEM_KINDS.includes(e.k))) itemRaces++;
        if (mode === 'short') lightTotal += r.events.filter(isShortLight).length;
        check(`race ${mode} n=${n} seed=${seed}`, () => {
            const L = r.L, NL = C.laneCount(n);
            assert.strictEqual(L, LENGTHS[mode][C.COURSE_SETS[mode].indexOf(r.course)], '코스 길이');
            assert.ok(pl.raceS >= RACE_S[mode][0] && pl.raceS <= RACE_S[mode][1], '경주 재생 ' + pl.raceS.toFixed(1));
            assert.ok(r.firstT >= FIRST_MS[mode][0] && r.firstT <= FIRST_MS[mode][1], '1착 시각 ' + r.firstT);
            assert.strictEqual(new Set(r.finishOrder).size, n, 'finishOrder 중복');
            const places = r.events.filter(e => e.k === 'finish').map(e => e.place);
            assert.deepStrictEqual(places.slice().sort((x, y) => x - y), Array.from({ length: n }, (_, i) => i + 1), '순위 중복/빠짐');
            for (let k = 1; k < n; k++) {
                const g = (r.finT[r.finishOrder[k]] - r.finT[r.finishOrder[k - 1]]) / 1000;
                assert.ok(g >= GAP, `${k}·${k + 1}착 간격 ${g}s < ${GAP}s`);
            }
            assert.deepStrictEqual(crossOrder(r, n), r.finishOrder, '화면에서 넘는 순서와 결과가 다르다');
            assert.strictEqual(r.frames.length, r.simMs / r.sampleMs + 1, '프레임 수');
            assert.strictEqual(r.laneCount, NL);
            for (const fr of r.frames) for (let i = 0; i < n; i++) {
                const lane = fr[i * 3 + 1] / 100;
                assert.ok(lane >= -1e-9 && lane <= C.LANE_W * NL + 1e-9, 'lane ' + lane);
            }
            const last = r.frames[r.frames.length - 1];
            for (let i = 0; i < n; i++) assert.ok(last[i * 3] / 100 >= L, '끝 프레임에 결승 못 한 동물 ' + i);
            assert.ok(pl.evDisp.every((d, k) => k === 0 || d >= pl.evDisp[k - 1]), '사건 보이는 시각이 거꾸로');
            assert.ok(!r.events.some(e => GONE_KINDS.includes(e.k) || (e.k === 'item' && e.kind === 'trap')), '밤송이 사건이 남아 있다');
            r.events.filter(e => e.k === 'boulder').forEach(e => assert.ok(e.r >= 0.8, '바위 반지름 ' + e.r));
            if (mode === 'short') {
                const bad = r.events.filter(e => SHORT_FORBIDDEN.includes(e.k) || (e.k === 'item' && e.kind !== 'boost') || (e.k === 'trip' && !e.end) || (e.k === 'bump' && e.p > 1));
                assert.strictEqual(bad.length, 0, '단거리 금지 무거운 기믹 ' + bad.map(e => e.k).join(','));
                assert.strictEqual(pl.cuts.length, 0, '단거리 컷인');
            } else {
                // 새 아이템(꺼내기·훌쩍)·돌발 사건 시작은 상수 비율 앞에서 — 그 시각 주자(바위는 선두) 거리로 본다
                const startKinds = ['item', 'leap', 'trip', 'stumble', 'dizzy', 'boulder'];
                r.events.filter(e => startKinds.includes(e.k) && !e.end).forEach(e => {
                    const fr = r.frames[Math.min(r.frames.length - 1, Math.floor(e.t / r.sampleMs))];
                    const d = e.k === 'boulder' ? Math.max(...Array.from({ length: n }, (_, i) => fr[i * 3])) / 100 : fr[e.i * 3] / 100;
                    assert.ok(d <= L * Math.max(ITEM_STOP, CHAOS_END) + 1, `${e.k} 이 ${(d / L * 100).toFixed(1)}% 에서 시작`);
                });
            }
        });
    }
    if (mode === 'short') {
        check(`short light gimmicks n=${n}`, () => {
            assert.ok(lightTotal / 100 >= 1.0 && lightTotal / 100 <= 3.2, `단거리 라이트 기믹 평균 ${(lightTotal / 100).toFixed(2)}회`);
        });
    }
    console.log(`  ${mode === 'long' ? '장거리' : '단거리'} n=${n}: 1착 ${st(firsts)} · 경주 재생 ${st(races)} · 전체 재생 ${st(totals)}`);
    console.log(`         보정 없음 ${natural}/100 · 속도만 ${speed}/100 · 넘어지기 ${tripRaces}/100(${trip}마리) · 최소 간격 ${minGap.toFixed(3)}s · 아이템 쓴 판 ${itemRaces}/100${mode === 'short' ? ` · 라이트 기믹 평균 ${(lightTotal / 100).toFixed(2)}회` : ''}`);
}

// 3) 몸 부딪힘 — 계산의 옆자리가 곧 화면의 옆자리(굽이까지 같은 자리로 잰다)
check('몸 부딪힘', () => {
    const W = 0.86, LEN = 1.05, N = 6, counts = [], shove = [], bad = [];
    const state = (r, i, ms) => { let c = 0; for (const x of r.states[i]) { if (x[0] > ms) break; c = x[1]; } return TM.ST[c]; };
    for (let seed = 1; seed <= 40; seed++) {
        const r = sim.simulate(players(N), seed, 'long'), start = C.startOf(C.COURSES[r.course]), held = {};
        // k 번째 기록에서 두 몸이 옆으로 겹친 m(닿으면 0 안팎, 떨어져 있으면 -)
        const deep = (k, i, j) => {
            const fr = r.frames[k], a = C.path(start + fr[i * 3] / 100, fr[i * 3 + 1] / 100, {}), b = C.path(start + fr[j * 3] / 100, fr[j * 3 + 1] / 100, {}), x = (b.x - a.x) * a.tx + (b.z - a.z) * a.tz;
            return Math.abs(x) >= LEN ? -9 : W * Math.sqrt(1 - x * x / (LEN * LEN)) - Math.abs(fr[i * 3 + 1] - fr[j * 3 + 1]) / 100;
        };
        const bumps = r.events.filter(e => e.k === 'bump'); counts.push(bumps.length);
        for (const e of bumps) {
            const k = e.t / r.sampleMs, at = r.frames[k], after = r.frames[k + 6];
            assert.ok(Number.isInteger(k), '기록하는 걸음에 부딪힌다');
            assert.ok(Math.max(at[e.i * 3], at[e.j * 3]) / 100 <= r.L * (1 - FINAL_ZONE.long) + 0.01, '결승 직전 구간에서 부딪힘');
            assert.ok(deep(k, e.i, e.j) >= -0.05, `떨어진 채 부딪힘 ${seed}/${e.t}`);
            shove.push((after[e.i * 3 + 1] - at[e.i * 3 + 1]) * e.s / 100);
        }
        for (let k = 0; k < r.frames.length; k++) for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
            const fr = r.frames[k], key = i + '-' + j;
            const on = fr[i * 3] > 0 && Math.abs(fr[i * 3] - fr[j * 3]) < 130 && deep(k, i, j) > 0.15 && !/jump|leap/.test(state(r, i, k * 100) + state(r, j, k * 100));
            held[key] = on ? (held[key] || 0) + 1 : 0;
            if (held[key] === 2) bad.push(`${seed}/${k * 100}/${key}`);
        }
    }
    const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
    console.log(`  몸 부딪힘: 한 판 평균 ${avg(counts).toFixed(1)}번(최대 ${Math.max(...counts)}) · 밀린 거리 평균 ${avg(shove).toFixed(2)}m`);
    assert.deepStrictEqual(bad, [], '몸이 겹친 채 지나감');
    assert.ok(avg(counts) > 1, '부딪힘이 거의 없다');
    assert.ok(avg(shove) > 0.4 && avg(shove) < 0.9, '밀린 거리 ' + avg(shove));
});

// 4) 규칙
check('투표 룰렛', () => {
    const none = rules.decideTargetRank({}, 3);
    assert.strictEqual(none.rank, null); assert.ok(/투표하지 않아/.test(none.reason));
    const inv = rules.decideTargetRank({ a: 4, b: 5 }, 3);
    assert.strictEqual(inv.rank, null); assert.ok(/무효/.test(inv.reason));
    const one = rules.decideTargetRank({ a: 2, b: 2, c: 9 }, 3);
    assert.strictEqual(one.rank, 2); assert.ok(/몰려/.test(one.reason));
    const last = rules.decideTargetRank({ a: 5, b: 5, c: 4 }, 2, 5);   // 출전 5마리 중 2마리만 고름 — '꼴등' 단추(5)는 고른 동물 중 꼴등, 4등은 무효
    assert.strictEqual(last.rank, 2); assert.ok(/꼴등/.test(last.reason));
    assert.strictEqual(rules.decideTargetRank({ a: 4 }, 2, 5).rank, null);
    const seen = new Set();
    for (let k = 0; k < 300; k++) { const r = rules.decideTargetRank({ a: 1, b: 2, c: 2 }, 2); seen.add(r.rank); assert.ok(/룰렛/.test(r.reason)); }
    assert.deepStrictEqual([...seen].sort(), [1, 2], '가중 랜덤이 두 등수를 다 뽑지 않음');
});
check('당첨 판정(순위 = 달린 동물 = 고른 동물끼리)', () => {
    const rk = ['cat', 'turtle', 'panda'].map((c, k) => ({ idx: k, creature: c, rank: k + 1 }));
    let j = rules.judge(rk, { a: 'cat', b: 'turtle', c: 'panda' }, null);   // 표 없음 → 꼴등 = panda(3등)
    assert.deepStrictEqual([j.targetRank, j.outcome, j.winners], [3, 'single', ['c']]);
    j = rules.judge(rk, { a: 'turtle', b: 'turtle', c: 'cat', d: 'panda' }, 2);
    assert.deepStrictEqual([j.outcome, j.winners, j.autoReady], ['tie', ['a', 'b'], ['a', 'b']]);
    for (let r = 1; r <= 3; r++) assert.ok(rules.judge(rk, { a: 'cat', b: 'turtle', c: 'panda' }, r).winners.length === 1, r + '등이 고른 사람 없는 동물');
});
check('출발 칸(gate) — 안 고른 동물 칸은 비고 고른 동물은 제 칸에서 출발', () => {
    const r = sim.simulate([{ gate: 1 }, { gate: 4 }, { gate: 5 }], 99, 'short');
    assert.strictEqual(r.frames[0].length, 9, '달리는 동물 3마리만 계산');
    assert.deepStrictEqual([1, 4, 5].map((g, i) => r.frames[0][i * 3 + 1] / 100), [1, 4, 5].map(g => +(g * C.LANE_W).toFixed(2)));
    assert.strictEqual(r.finishOrder.length, 3);
    assert.strictEqual(r.laneCount, 6);
});
check('모두 같은 동물 → 무작위 재분배', () => {
    const lineup = ['cat', 'panda', 'turtle', 'rabbit'];
    for (let k = 0; k < 500; k++) {
        const { picks, redistributed } = rules.settlePicks(['a', 'b', 'c'], { a: 'cat', b: 'cat', c: 'cat' }, lineup);
        assert.ok(redistributed);
        assert.ok(new Set(Object.values(picks)).size >= 2, '재분배 뒤에도 모두 같음');
        assert.ok(Object.values(picks).every(c => lineup.includes(c)));
    }
    const keep = rules.settlePicks(['a', 'b'], { a: 'cat', b: 'panda' }, lineup);
    assert.ok(!keep.redistributed && keep.picks.a === 'cat' && keep.picks.b === 'panda', '다르면 그대로');
    const auto = rules.settlePicks(['a', 'b'], { a: 'cat' }, lineup);
    assert.deepStrictEqual(auto.auto, ['b']);
});
check('데구리 스킨 → 3D 주자 스킨 매핑', () => {
    assert.strictEqual(rules.resolve3dSkin('cat', null), null);
    assert.strictEqual(rules.resolve3dSkin('cat', { id: 'deguri_skin_cat_icicle', skin: 'icicle' }), 'icicle');
    assert.strictEqual(rules.resolve3dSkin('penguin', { id: 'deguri_skin_penguin_gentleman', skin: 'gentleman' }), 'gentleman');
    assert.strictEqual(rules.resolve3dSkin('hedgehog', { id: 'deguri_skin_hedgehog_cherry', skin: 'cherry' }), 'bloom');
    assert.strictEqual(rules.resolve3dSkin('pufferfish', { id: 'deguri_skin_pufferfish_crown', skin: 'crown' }), 'royal');
    assert.strictEqual(rules.resolve3dSkin('rabbit', { id: 'deguri_skin_rabbit_matcha', skin: 'matcha' }), 'sprout');
    const a = rules.resolve3dSkin('hamster', { id: 'deguri_skin_hamster_hoppang', skin: 'hoppang' });
    assert.ok(['choco', 'gentleman', 'bloom', 'sprout', 'royal'].includes(a), '알 수 없는 스킨도 지원 3D 스킨으로 결정론 매핑');
    assert.strictEqual(a, rules.resolve3dSkin('hamster', { id: 'deguri_skin_hamster_hoppang', skin: 'hoppang' }));
});

console.log(fails ? `\nFAIL ${fails}` : '\nALL PASS');
process.exit(fails ? 1 : 0);
