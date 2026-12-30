// 주로 사건 14종 회귀 — 방·DB 없이 node AutoTest/derby-events-test.js
'use strict';

const assert = require('node:assert/strict');
const sim = require('../socket/derby-sim');
const TM = require('../js/derby-timing');
const KINDS = ['ducks', 'seesaw', 'shot', 'meteor', 'cart', 'ufo', 'magnet', 'banana', 'fake', 'giant', 'portal', 'reflect', 'drone', 'skate'];
const PAIRED = ['shot', 'reflect', 'magnet', 'banana', 'giant'];
const AIR = ['seesaw', 'ufo', 'portal', 'drone'];
const FASTER = ['seesaw', 'cart', 'magnet', 'giant', 'portal', 'drone', 'skate'];
const SEEDS = 40, MS = 1000, FIRE = 1150, CHAIN = 675, HOLD = 200;
const CLOCK = MS * TM.DIR.pace, MIN_CHANGES = 0.5;
const MODES = { long: [5, 7], short: [2, 3] };
const racers = (n, creature) => Array.from({ length: n }, (_, i) => ({
    creature, owner: creature + i, pickers: [creature + i], skin: creature === 'panda' ? 'royal' : 'base'
}));
const festivals = tl => tl.events.filter(e => e.k === 'festival');
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
const stumbled = (tl, i, at) => tl.states[i].some(([t, st]) => Math.abs(t - at) < 20 && TM.ST[st] === 'stumble');

function checkAim(tl, e, key) {
    assert.equal(e.fire, FIRE);
    const [from, to] = e.kind === 'shot' ? [e.j, e.i] : [e.i, e.j];
    const fire = e.t + e.fire, hit = e.t + e.hit;
    const pos = (i, t) => TM.posAt(tl, i, t / MS);
    const sample = Math.ceil((fire - HOLD) / tl.sampleMs);
    assert.equal(tl.frames[sample][from * 3], tl.frames[sample + 1][from * 3], key + ' 발사 전 정지');
    assert.ok(pos(from, fire).d < pos(to, fire).d, key + ' 조준 방향');
    assert.equal(stumbled(tl, e.i, hit), !e.miss, key + ' 피격 판정');
    assert.ok(!stumbled(tl, e.j, hit), key + ' 빗맞은 동물은 넘어지지 않음');
    if (e.miss) {
        assert.equal(e.kind, 'shot');
        assert.equal(e.miss, 1);
        assert.equal(e.intended, undefined);
    }
    if (e.intended != null) {
        assert.equal(e.kind, 'shot');
        assert.ok(e.intended >= 0 && e.intended < tl.finT.length && e.intended !== e.i && e.intended !== e.j);
        assert.ok(!stumbled(tl, e.intended, hit), key + ' 원래 표적은 무사');
        const a = pos(from, fire), b = pos(e.i, hit), c = pos(e.intended, hit);
        assert.ok(a.d < b.d && b.d < c.d && c.d - b.d < 3.7, key + ' 표적 앞에 끼어들기');
        const lane = a.lane + (c.lane - a.lane) * (b.d - a.d) / (c.d - a.d);
        assert.ok(Math.abs(b.lane - lane) < 1, key + ' 발사선 안쪽');
    }
}

for (const [mode, [min, max]] of Object.entries(MODES)) {
    assert.equal(festivals(sim.simulate(racers(1, 'panda'), 1, mode)).length, 0);
    const counts = new Set(), speeds = new Map(), drones = new Set();
    const orders = new Set();
    let changed = 0, total = 0;
    for (const n of [2, 4, 6]) for (let k = 1; k <= SEEDS; k++) {
        const seed = (n - 2) * SEEDS + k;
        const tl = sim.simulate(racers(n, 'panda'), seed, mode), events = festivals(tl);
        const key = mode + '/' + n + '/' + seed, plan = TM.plan(tl);
        if (k <= 2) {
            assert.deepEqual(tl, sim.simulate(racers(n, 'cat'), seed, mode), key + ' 동물·주인·스킨 무관');
            assert.equal(TM.plan(JSON.parse(JSON.stringify(tl))).totalMs, plan.totalMs);
        }
        assert.ok(events.length >= min && events.length <= max, key + ' 편성 수 ' + events.length);
        assert.equal(new Set(events.map(e => e.kind)).size, events.length, key + ' 한 판 중복');
        counts.add(events.length);
        orders.add(events.map(e => e.kind).join('/'));
        assert.ok(tl.fix.gap >= sim.constants.FINISH_GAP_MIN);
        for (const e of tl.events.filter(x => x.k === 'boost')) assert.equal(e.dur / TM.DIR.pace, 3, key + ' 고추 지속 시간');
        const pos = (i, t) => TM.posAt(tl, i, t / MS);
        const speed = (i, a, b) => (pos(i, b).d - pos(i, a).d) * MS / (b - a);
        const rank = (i, t) => tl.finT.filter((_, j) => pos(j, t).d > pos(i, t).d).length;
        let until = 0;
        for (const e of events) {
            const { kind, i, j } = e, hit = e.t + e.hit, end = hit + e.span;
            assert.ok(KINDS.includes(kind) && i >= 0 && i < n);
            assert.equal(PAIRED.includes(kind), j != null);
            if (j != null) {
                assert.ok(j !== i && j >= 0 && j < n);
                assert.ok(Math.abs(pos(i, e.t).d - pos(j, e.t).d) <= 5.2, key + ' 대결 거리');
            }
            assert.ok(e.t >= until && e.hit > 0 && e.span > 0 && end < e.t + e.dur, key + ' 사건 간격');
            const span = ['drone', 'cart', 'skate'].includes(kind) ? 3.7 : ['magnet', 'giant'].includes(kind) ? 3 : 1.7;
            assert.equal(e.hit / CLOCK, 1.3, kind + ' 예고');
            assert.equal(e.span / CLOCK, span, kind + ' 효과 지속 시간');
            assert.equal((e.dur - e.hit - e.span) / CLOCK, 0.7, kind + ' 회복');
            // 실제 재생 계획에서 컷인·슬로모션이 효과를 끊거나 늘리지 않는지도 확인한다.
            const active = plan.evDisp[tl.events.indexOf(e)] + e.hit / CLOCK;
            const elapsed = TM.raceAt(plan, active + span) - TM.raceAt(plan, active);
            assert.ok(Math.abs(elapsed * MS - e.span) < 1, key + ' 실제 재생 중 효과 ' + kind);
            until = e.t + e.dur;
            assert.ok(until <= tl.firstT - 2500, key + ' 결승 침범');
            assert.ok(!tl.events.some(x => x.t >= e.t && x.t < until &&
                (x.k === 'skill' || x.k === 'item' || x.k === 'boulder')), key + ' 예고 중 다른 사건');
            if (AIR.includes(kind)) assert.ok(pos(i, hit + e.span / 2).y > .25, kind + ' 공중 높이');
            if (kind === 'portal') assert.ok(e.bad === 0 || e.bad === 1);
            if (kind === 'drone') drones.add(i);
            if (kind === 'shot' || kind === 'reflect') checkAim(tl, e, key);
            if (kind === 'banana' || kind === 'giant') {
                assert.equal(e.chain, CHAIN);
                assert.ok(stumbled(tl, j, hit + e.chain), key + ' 연쇄');
            }
            // 이벤트 기록만 남고 실제 이동량 변화가 사라진 경우를 잡는다.
            const effect = e.bad ? 'portal-loss' : kind;
            if (!speeds.has(effect)) speeds.set(effect, []);
            if (!e.miss) speeds.get(effect).push(speed(i, hit, end));
            if (rank(i, e.t) !== rank(i, until)) changed++;
            total++;
        }
    }
    assert.ok(changed / total > MIN_CHANGES, mode + ' 주인공 순위 변화');
    assert.ok(counts.size > 1 && orders.size > SEEDS && drones.size > 1, mode + ' 편성 다양성');
    for (const kind of [...KINDS, 'portal-loss']) {
        const v = speeds.get(kind);
        assert.ok(v?.length, mode + ' 누락 ' + kind);
        assert.ok(FASTER.includes(kind) ? mean(v) > 7.2 : mean(v) < 5.4, kind + ' 이동 속도 ' + mean(v));
    }
    console.log(mode, orders.size + '가지 순서', total + '개 사건', '주인공 순위 변화 ' + changed + '회');
}
// 2인전도 명중·빗나감이 있다. 가로챈 경우 원래 표적 번호 0도 보존한다.
for (const [n, seed, outcome] of [[2, 5, 'hit'], [2, 3, 'miss'], [6, 96, 'intercept']]) {
    const tl = sim.simulate(racers(n, 'panda'), seed, 'long');
    const e = festivals(tl).find(x => x.kind === 'shot');
    assert.equal(e.miss ? 'miss' : e.intended != null ? 'intercept' : 'hit', outcome);
    if (outcome === 'intercept') assert.equal(e.intended, 0);
    checkAim(tl, e, outcome);
}
// 막 일어난 동물을 조준하면 멈춰 쏘는 동안 그 동물을 지나쳐 뒤로 쏘는 경우가 있었다.
const recovering = sim.simulate([0, 1, 2, 4, 5].map(gate => ({ gate })), 233, 'long');
const reflect = festivals(recovering).find(e => e.kind === 'reflect');
assert.ok(recovering.states[reflect.j].some(([t, st]) => TM.ST[st] === 'run' && t < reflect.t && t > reflect.t - MS));
checkAim(recovering, reflect, '일어선 직후');
// 둘 중 하나가 고추를 먹거나 쓰러진 사이에도 마지막 예고를 놓치지 않는다.
for (const [seed, gate] of [[798989498, 1], [346002330, 1], [607932090, 5]]) {
    const tl = sim.simulate([{ gate: 0 }, { gate }], seed, 'long'), list = festivals(tl);
    assert.ok(list.length >= MODES.long[0], seed + ' 대결 상대 대기 중 사건 누락');
    const last = list.at(-1);
    assert.ok(last.t + last.dur <= tl.firstT - 2500, seed + ' 결승 침범');
}
console.log('ALL PASS');
