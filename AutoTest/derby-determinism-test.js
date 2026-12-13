// 데리스 결정론·길이 회귀 테스트 (docs/goal/deguri-race-3d.md Acceptance)
//  1) 같은 시드 두 번 → 출력 JSON 바이트 동일 (N=1,2,6,12) / 동물 종류를 바꿔도 같은 결과
//  2) 30시드 × N=2,6,12: 길이 25~35초, 결승 순위 중복 없음·전원 결승, 레인 범위, 프레임 수 = 길이/100ms + 1
//  3) 6명 경주의 70% 이상에서 물풍선 1번 이상
// 사용: node AutoTest/derby-determinism-test.js
const assert = require('assert');
const sim = require('../socket/derby-sim');
const C = require('../js/derby-course');

const players = (n, creature) => Array.from({ length: n }, (_, i) => ({ idx: i, owner: 'p' + (i + 1), creature: creature || 'hamster' }));
let fails = 0;
const check = (label, fn) => { try { fn(); console.log(`[${label}] OK`); } catch (e) { fails++; console.log(`[${label}] FAIL: ${e.message}`); } };

// 1) 결정론
for (const n of [1, 2, 6, 12]) for (const seed of [1, 424242]) {
    const a = JSON.stringify(sim.simulate(players(n), seed));
    const b = JSON.stringify(sim.simulate(players(n), seed));
    const c = JSON.stringify(sim.simulate(players(n, 'panda'), seed));
    check(`determinism n=${n} seed=${seed}`, () => {
        assert.strictEqual(a, b, '같은 시드인데 다르다');
        assert.strictEqual(a, c, '동물 종류가 결과를 바꿨다');
    });
}

// 2) 길이·순위·레인
const LANE_MAX = (C.MAX_LANES - 1) * C.LANE_W;
for (const n of [2, 6, 12]) {
    const durs = [];
    let throwRaces = 0, splash = 0, dodge = 0, boost = 0;
    for (let s = 1; s <= 30; s++) {
        const seed = s * 7919 + n;
        const r = sim.simulate(players(n), seed);
        durs.push(r.durationMs);
        const ev = k => r.events.filter(e => e.k === k);
        if (ev('throw').length) throwRaces++;
        splash += ev('splash').length; dodge += ev('dodge').length; boost += ev('boost').length;
        check(`race n=${n} seed=${seed} ${(r.durationMs / 1000).toFixed(1)}s`, () => {
            assert.ok(r.durationMs >= 25000 && r.durationMs <= 35000, '길이 ' + r.durationMs);
            assert.strictEqual(r.finishOrder.length, n, 'finishOrder 인원');
            assert.strictEqual(new Set(r.finishOrder).size, n, 'finishOrder 중복');
            const places = ev('finish').map(e => e.place);
            assert.deepStrictEqual(places.slice().sort((x, y) => x - y), Array.from({ length: n }, (_, i) => i + 1), '순위 중복/빠짐');
            assert.strictEqual(r.frames.length, r.durationMs / r.sampleMs + 1, '프레임 수');
            assert.strictEqual(r.laneCount, n);
            for (const f of r.frames) for (const [d, lane, y] of f) {
                assert.ok(Number.isFinite(d) && Number.isFinite(lane) && Number.isFinite(y), 'NaN');
                assert.ok(lane >= 0 && lane <= LANE_MAX + 1e-9, 'lane ' + lane);
            }
            const last = r.frames[r.frames.length - 1];
            assert.ok(last.every(([d]) => d >= C.LENGTH), '끝 프레임에 결승 못 한 동물');
            for (let i = 0; i < n; i++) {
                const nb = ev('boost').filter(e => e.i === i).length;
                assert.ok(nb >= 1 && nb <= 3, `부스터 ${nb}번 (runner ${i})`);
            }
            const lands = ev('splash').length + ev('dodge').length;
            assert.strictEqual(lands, ev('throw').length, '던진 수 ≠ 착지 수');
        });
    }
    const avg = durs.reduce((a, b) => a + b, 0) / durs.length;
    console.log(`  n=${n}: 길이 min ${(Math.min(...durs) / 1000).toFixed(1)}s / 평균 ${(avg / 1000).toFixed(1)}s / max ${(Math.max(...durs) / 1000).toFixed(1)}s · 물풍선 경주 ${throwRaces}/30 · 맞음 ${splash} · 피함 ${dodge} · 부스터 ${boost}`);
    if (n === 6) check('6명 경주 70% 이상 물풍선', () => assert.ok(throwRaces >= 21, throwRaces + '/30'));
}

console.log(fails ? `\nFAIL ${fails}` : '\nALL PASS');
process.exit(fails ? 1 : 0);
