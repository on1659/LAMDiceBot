// 데리스 결정론·길이 회귀 테스트 (docs/goal/deguri-race-3d.md Acceptance) — 산삼 경주 대회 이식판
//  1) 같은 시드 두 번 → 타임라인 JSON 바이트 동일 (N=1,2,6,12) / 동물 종류를 바꿔도 같은 결과 / 재생 계획(js/derby-timing.js)도 동일
//  2) 30시드 × N=2,6,12: 전원 결승·순위 중복 없음·꼴등 확정, 레인 범위, 프레임 수 = simMs/100 + 1, 끝 프레임에 전원 결승선 너머
//     길이: 1착 시각(경주 시간)이 산삼 범위(코스 240~340m → 30~65초) · 재생 전체(인트로+경주+단상) 보고
//  3) 6명 경주의 50% 이상에서 아이템(솔방울·밤송이·고추·훌쩍) 사용, 날아차기 사건 없음
// 사용: node AutoTest/derby-determinism-test.js
const assert = require('assert');
const sim = require('../socket/derby-sim');
const TM = require('../js/derby-timing');
const C = require('../js/derby-course');

const players = (n, creature) => Array.from({ length: n }, (_, i) => ({ idx: i, owner: 'p' + (i + 1), creature: creature || 'hamster' }));
let fails = 0;
const check = (label, fn) => { try { fn(); } catch (e) { fails++; console.log(`[${label}] FAIL: ${e.message}`); } };
const ITEM_KINDS = ['throw', 'trapSet', 'boost', 'leap'];

// 1) 결정론
for (const n of [1, 2, 6, 12]) for (const seed of [1, 424242]) {
    const ra = sim.simulate(players(n), seed);
    const a = JSON.stringify(ra);
    const b = JSON.stringify(sim.simulate(players(n), seed));
    const c = JSON.stringify(sim.simulate(players(n, 'panda'), seed));
    const pa = JSON.stringify(TM.plan(ra)), pb = JSON.stringify(TM.plan(JSON.parse(a)));
    check(`determinism n=${n} seed=${seed}`, () => {
        assert.strictEqual(a, b, '같은 시드인데 다르다');
        assert.strictEqual(a, c, '동물 종류가 결과를 바꿨다');
        assert.strictEqual(pa, pb, '재생 계획이 JSON 왕복 뒤 다르다');
    });
    console.log(`[determinism n=${n} seed=${seed}] ${fails ? '' : 'OK'}`);
}

// 2) 길이·순위·레인
for (const n of [2, 6, 12]) {
    const first = [], sims = [], totals = [], races = [];
    let itemRaces = 0, kicks = 0, bytes = 0;
    const kinds = {};
    for (let s = 1; s <= 30; s++) {
        const seed = s * 7919 + n;
        const r = sim.simulate(players(n), seed);
        const pl = TM.plan(r);
        first.push(r.firstT); sims.push(r.simMs); totals.push(pl.totalMs); races.push(pl.raceS * 1000);
        bytes = Math.max(bytes, JSON.stringify(r).length);
        const ev = k => r.events.filter(e => e.k === k);
        r.events.forEach(e => { kinds[e.k] = (kinds[e.k] || 0) + 1; });
        if (ITEM_KINDS.some(k => ev(k).length)) itemRaces++;
        kicks += ev('kick').length + ev('kicked').length;
        check(`race n=${n} seed=${seed}`, () => {
            const L = r.L, NL = C.laneCount(n);
            assert.ok(r.firstT >= 30000 && r.firstT <= 65000, '1착 시각 ' + r.firstT);
            assert.strictEqual(r.finishOrder.length, n, 'finishOrder 인원');
            assert.strictEqual(new Set(r.finishOrder).size, n, 'finishOrder 중복');
            const places = ev('finish').map(e => e.place);
            assert.deepStrictEqual(places.slice().sort((x, y) => x - y), Array.from({ length: n }, (_, i) => i + 1), '순위 중복/빠짐');
            assert.strictEqual(r.frames.length, r.simMs / r.sampleMs + 1, '프레임 수');
            assert.strictEqual(r.laneCount, NL);
            for (const f of r.frames) {
                assert.strictEqual(f.length, n * 3);
                for (let i = 0; i < n; i++) {
                    const lane = f[i * 3 + 1] / 100;
                    assert.ok(f.slice(i * 3, i * 3 + 3).every(Number.isInteger), '정수 아님');
                    assert.ok(lane >= -1e-9 && lane <= C.LANE_W * NL + 1e-9, 'lane ' + lane);
                }
            }
            const last = r.frames[r.frames.length - 1];
            for (let i = 0; i < n; i++) assert.ok(last[i * 3] / 100 >= L, '끝 프레임에 결승 못 한 동물 ' + i);
            assert.ok(r.states.every(s2 => s2.length && s2[0][0] === 0), '상태 기록');
            assert.ok(pl.totalMs > pl.introS * 1000 + r.simMs, '재생 길이 < 경주 길이');
            assert.ok(pl.evDisp.every((d, k) => k === 0 || d >= pl.evDisp[k - 1]), '사건 보이는 시각이 거꾸로');
            const rank = sim.rankPlayers(players(n), r.finishOrder);
            assert.strictEqual(rank.selected, 'p' + (r.finishOrder[n - 1] + 1), '당첨 = 꼴등');
        });
    }
    const f = a => (a / 1000).toFixed(1) + 's';
    const st = a => `min ${f(Math.min(...a))} / 평균 ${f(a.reduce((x, y) => x + y, 0) / a.length)} / max ${f(Math.max(...a))}`;
    console.log(`  n=${n}: 1착(경주 시간) ${st(first)}`);
    console.log(`         계산 길이(결승 뒤 멈춤까지) ${st(sims)}`);
    console.log(`         경주 재생(멈춤·느린 화면 포함) ${st(races)}`);
    console.log(`         재생 전체(인트로+경주+단상) ${st(totals)} · 타임라인 최대 ${(bytes / 1024).toFixed(0)}KB`);
    console.log(`         아이템 쓴 경주 ${itemRaces}/30 · 사건 ${Object.entries(kinds).map(([k, v]) => k + ' ' + v).join(', ')}`);
    check(`n=${n} 날아차기 없음`, () => assert.strictEqual(kicks, 0));
    if (n === 6) check('6명 경주 50% 이상 아이템', () => assert.ok(itemRaces >= 15, itemRaces + '/30'));
}

console.log(fails ? `\nFAIL ${fails}` : '\nALL PASS');
process.exit(fails ? 1 : 0);
