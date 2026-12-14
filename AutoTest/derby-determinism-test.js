// 데리스 결정론·길이·결승 간격·규칙 회귀 테스트 (docs/goal/deguri-race-3d.md Tests)
//  1) 같은 시드 두 번 → 타임라인 JSON 바이트 동일 (N=4,5,6 × 장거리·단거리) / 동물 종류를 바꿔도 같은 결과 / 재생 계획도 동일
//  2) 100시드 × N=2~6(달리는 = 고른 동물 수) × 장거리·단거리: 전원 결승·순위 중복 없음, 밤송이 사건 없음·바위는 큰 것(r≥0.8), 이웃 결승 간격 ≥ FINISH_GAP_MIN, 레인 범위, 프레임 수,
//     단거리 = 아이템·돌발 사건 0(결승 앞 넘어지기 end:1 만), 장거리 = 새 아이템·돌발 사건은 95% 앞에서만 시작
//     길이 보고: 경주 재생(raceS)·전체 재생 / 보정 통계(속도만·넘어지기·최소 간격)
//  3) 규칙(socket/derby.js rules): 투표 룰렛·무효 표·꼴등 기본, 당첨 판정(한 명·동점·아무도 안 고름), 모두 같은 동물 → 무작위 재분배(서로 다른 2마리 이상)
// 사용: node AutoTest/derby-determinism-test.js
const assert = require('assert');
const sim = require('../socket/derby-sim');
const TM = require('../js/derby-timing');
const C = require('../js/derby-course');
const { rules } = require('../socket/derby');

const GAP = sim.constants.FINISH_GAP_MIN;
const players = (n, creature) => Array.from({ length: n }, (_, i) => ({ idx: i, owner: 'p' + (i + 1), creature: creature || 'hamster' }));
let fails = 0;
const check = (label, fn) => { try { fn(); } catch (e) { fails++; console.log(`[${label}] FAIL: ${e.message}`); } };
const ITEM_KINDS = ['item', 'throw', 'boost', 'leap', 'hitItem', 'dodge', 'miss'];
const GONE_KINDS = ['trapSet', 'trapHit', 'hop'];   // 밤송이는 2026-12-14 뺐다(사건이 나오면 안 된다)
const CHAOS_KINDS = ['trip', 'stumble', 'dizzy', 'boulder', 'knock', 'jump', 'taunt', 'skill'];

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
const st = a => `min ${f(Math.min(...a))} / 평균 ${f(a.reduce((x, y) => x + y, 0) / a.length)} / max ${f(Math.max(...a))}`;
for (const mode of ['long', 'short']) for (const n of [2, 3, 4, 5, 6]) {   // 달리는 동물 = 고른 동물 종류 수(2~6)
    const races = [], totals = [], firsts = [];
    let natural = 0, speed = 0, trip = 0, tripRaces = 0, minGap = Infinity, itemRaces = 0;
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
        check(`race ${mode} n=${n} seed=${seed}`, () => {
            const L = r.L, NL = C.laneCount(n);
            assert.strictEqual(new Set(r.finishOrder).size, n, 'finishOrder 중복');
            const places = r.events.filter(e => e.k === 'finish').map(e => e.place);
            assert.deepStrictEqual(places.slice().sort((x, y) => x - y), Array.from({ length: n }, (_, i) => i + 1), '순위 중복/빠짐');
            for (let k = 1; k < n; k++) {
                const g = (r.finT[r.finishOrder[k]] - r.finT[r.finishOrder[k - 1]]) / 1000;
                assert.ok(g >= GAP, `${k}·${k + 1}착 간격 ${g}s < ${GAP}s`);
            }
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
                const bad = r.events.filter(e => ITEM_KINDS.includes(e.k) || (CHAOS_KINDS.includes(e.k) && !(e.k === 'trip' && e.end)));
                assert.strictEqual(bad.length, 0, '단거리 아이템·돌발 ' + bad.map(e => e.k).join(','));
                assert.strictEqual(pl.focus.length + pl.cuts.length, 0, '단거리 멈춤·컷인');
                assert.ok(pl.raceS >= 20 && pl.raceS <= 32, '단거리 경주 재생 ' + pl.raceS.toFixed(1));
            } else {
                assert.ok(r.firstT >= 30000 && r.firstT <= 65000, '1착 시각 ' + r.firstT);
                // 새 아이템(꺼내기·훌쩍)·돌발 사건 시작은 95% 앞에서 — 그 시각 주자(바위는 선두) 거리로 본다
                const startKinds = ['item', 'leap', 'trip', 'stumble', 'dizzy', 'boulder'];
                r.events.filter(e => startKinds.includes(e.k) && !e.end).forEach(e => {
                    const fr = r.frames[Math.min(r.frames.length - 1, Math.floor(e.t / r.sampleMs))];
                    const d = e.k === 'boulder' ? Math.max(...Array.from({ length: n }, (_, i) => fr[i * 3])) / 100 : fr[e.i * 3] / 100;
                    assert.ok(d <= L * 0.95 + 1, `${e.k} 이 ${(d / L * 100).toFixed(1)}% 에서 시작`);
                });
            }
        });
    }
    console.log(`  ${mode === 'long' ? '장거리' : '단거리'} n=${n}: 1착 ${st(firsts)} · 경주 재생 ${st(races)} · 전체 재생 ${st(totals)}`);
    console.log(`         보정 없음 ${natural}/100 · 속도만 ${speed}/100 · 넘어지기 ${tripRaces}/100(${trip}마리) · 최소 간격 ${minGap.toFixed(3)}s · 아이템 쓴 판 ${itemRaces}/100`);
}

// 3) 규칙
check('투표 룰렛', () => {
    const none = rules.decideTargetRank({}, 3);
    assert.strictEqual(none.rank, null); assert.ok(/투표하지 않아/.test(none.reason));
    const inv = rules.decideTargetRank({ a: 4, b: 5 }, 3);
    assert.strictEqual(inv.rank, null); assert.ok(/무효/.test(inv.reason));
    const one = rules.decideTargetRank({ a: 2, b: 2, c: 9 }, 3);
    assert.strictEqual(one.rank, 2); assert.ok(/몰려/.test(one.reason));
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

console.log(fails ? `\nFAIL ${fails}` : '\nALL PASS');
process.exit(fails ? 1 : 0);
