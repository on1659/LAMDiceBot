// 데리스 하이라이트 장면 고르기 테스트 (docs/goal/deguri-race-3d.md "Highlight") — 서버 없이 Node 로
//  1) 같은 타임라인 → 같은 장면(두 번·JSON 왕복·plan 을 넘기든 안 넘기든)
//  2) 100시드 × 달리는 동물 2~6 × 장거리·단거리 × 당첨 등수(1등·가운데·꼴찌): 장면 수·길이·전체 길이 범위, 당첨 동물이 들어오는 순간 포함(마지막 장면),
//     겹침 없음(간격 ≥ gap), 경주 안(0 ~ raceS), 조명 장면 — 길이·장면 종류 통계를 찍는다
// 사용: node AutoTest/derby-highlight-test.js
const assert = require('assert');
const sim = require('../socket/derby-sim');
const TM = require('../js/derby-timing');
const HL = require('../js/derby-highlight');

const players = n => Array.from({ length: n }, (_, i) => ({ idx: i, owner: 'p' + (i + 1), creature: 'hamster' }));
const race = (n, seed, mode, target) => { const r = sim.simulate(players(n), seed, mode); r.result = { targetRank: target }; return r; };
// 전체 길이(경주 장면 + 조명) 범위 — 의뢰: 장거리 15~20초, 단거리 10~12초
const TOTAL = { long: [15, 20], short: [10, 12] };
const EPS = 1e-6;
let fails = 0;
const check = (label, fn) => { try { fn(); } catch (e) { fails++; if (fails <= 20) console.log(`[${label}] FAIL: ${e.message}`); } };

// 1) 결정론
for (const mode of ['long', 'short']) for (const n of [2, 4, 6]) for (const seed of [7, 31337]) {
    const t = Math.max(1, n - 1), r = race(n, seed, mode, t);
    const a = JSON.stringify(HL.pick(r));
    check(`determinism ${mode} n=${n} seed=${seed}`, () => {
        assert.strictEqual(a, JSON.stringify(HL.pick(r)), '두 번 고른 장면이 다르다');
        assert.strictEqual(a, JSON.stringify(HL.pick(JSON.parse(JSON.stringify(r)))), 'JSON 왕복 뒤 다르다');
        assert.strictEqual(a, JSON.stringify(HL.pick(r, TM.plan(r))), 'plan 을 넘기면 다르다');
    });
}
console.log(`[determinism] ${fails ? 'FAIL' : 'OK'}`);

// 2) 범위
const stats = {};
for (const mode of ['long', 'short']) {
    const cf = HL.CFG[mode], tot = [], cnt = {}, kinds = {}, fin = [];
    let races = 0;
    for (const n of [2, 3, 4, 5, 6]) for (let s = 1; s <= 100; s++) {
        const seed = s * 7919 + n;
        const base = sim.simulate(players(n), seed, mode);
        for (const target of [...new Set([1, Math.ceil(n / 2), n])]) {
            const r = { ...base, result: { targetRank: target } };
            const pl = TM.plan(r), h = HL.pick(r, pl);
            races++;
            tot.push(h.totalS); cnt[h.scenes.length] = (cnt[h.scenes.length] || 0) + 1;
            h.scenes.forEach(x => { kinds[x.kind] = (kinds[x.kind] || 0) + 1; });
            const last = h.scenes[h.scenes.length - 1];
            fin.push(last.len);
            check(`${mode} n=${n} seed=${seed} target=${target}`, () => {
                assert.ok(h.scenes.length >= cf.scenes[0] && h.scenes.length <= cf.scenes[1], '장면 수 ' + h.scenes.length);
                const kT = r.events.findIndex(e => e.k === 'finish' && e.place === target);
                const tD = pl.evDisp[kT];
                assert.ok(last.kind === 'finish' && last.a <= tD - cf.fin.lead[0] + 0.01 && last.b >= tD + Math.min(cf.fin.tail, pl.raceS - tD) - 0.01, `당첨 순간(${tD.toFixed(2)}) 이 마지막 장면 ${last.a}~${last.b} 에 없다`);
                assert.strictEqual(r.finishOrder[target - 1], h.targetIdx, '당첨 동물');
                h.scenes.forEach((x, k) => {
                    assert.ok(x.a >= -EPS && x.b <= pl.raceS + EPS && x.b > x.a, `장면 ${k} 범위 ${x.a}~${x.b} / 경주 ${pl.raceS.toFixed(2)}`);
                    if (x.kind === 'festival') {
                        assert.ok(r.events.some((e, q) => {
                            if (e.k !== 'festival' || !x.who.includes(e.i)) return false;
                            const hit = pl.evDisp[q] + e.hit / (1000 * TM.DIR.pace);
                            return x.a <= hit && x.b >= hit + e.span / (1000 * TM.DIR.pace);
                        }), '탑승이나 반응이 중간에 잘림');
                    }
                    if (x.kind !== 'finish') assert.ok(x.len >= cf.len[0] - 0.01 && x.len <= HL.CFG.hitMax + 0.01, `장면 ${k}(${x.kind}) 길이 ${x.len}`);
                    if (k) assert.ok(x.a >= h.scenes[k - 1].b + HL.CFG.gap - 0.002, `장면 ${k - 1}·${k} 겹침 ${h.scenes[k - 1].b} / ${x.a}`);
                });
                assert.ok(last.len <= cf.fin.lead[1] + 1.5 + cf.fin.tail + 0.01, '당첨 장면 길이 ' + last.len);
                assert.ok(h.spot && h.spot.len === cf.spot, '조명 장면');
                assert.ok(h.totalS >= TOTAL[mode][0] - 0.01 && h.totalS <= TOTAL[mode][1] + 0.01, `전체 ${h.totalS}s (장면 ${h.scenes.map(x => x.kind + ':' + x.len).join(' ')})`);
            });
        }
    }
    const f = a => a.toFixed(1) + 's', avg = a => a.reduce((x, y) => x + y, 0) / a.length;
    stats[mode] = `${races}판 · 전체 min ${f(Math.min(...tot))} / 평균 ${f(avg(tot))} / max ${f(Math.max(...tot))} · 당첨 장면 평균 ${f(avg(fin))} · 장면 수 ${JSON.stringify(cnt)} · 종류 ${JSON.stringify(kinds)}`;
}
console.log('[range] ' + (fails ? 'FAIL' : 'OK'));
for (const m in stats) console.log(`  ${m}: ${stats[m]}`);
console.log(fails ? `\n${fails} FAIL` : '\nALL PASS');
process.exit(fails ? 1 : 0);
