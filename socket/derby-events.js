// 데리스 주로 사건. 시드에서 갈라낸 전용 난수와 주자의 위치·상태만 사용한다.
// 재생 배율을 적용하기 전 경주 ms. hit·fire 는 예고 시작 기준, chain 은 첫 충돌 기준, span 은 효과 지속 시간.
'use strict';

const SALT = 0x197ac53e;
const { pace } = require('../js/derby-timing').DIR;
const ms = seconds => Math.round(seconds * pace * 1000);   // 화면 초 → 서버 경주 ms
const HIT = ms(1.3), SPAN = ms(1.7), PAIR = ms(3), RIDE = ms(3.7), EXIT = ms(0.7);
const AIM = [450, 1150], CHAIN = ms(0.45);
const REST = ms(0.7);
const NORMAL_SPEED = 6.7;         // 코스 속도 배율 적용 전 초당 m, 배치용
const WINDOWS = {
    long:  { count: [5, 7], first: ms(2.9), last: 0.78, limit: 0.79 },
    short: { count: [2, 3], first: ms(4.4), last: 0.73, limit: 0.67 }
};
const JITTER = ms(0.6);
const BOULDER_CLEARANCE = 2;      // m, 바위를 지나친 주자만 선택
const SOLO_MARGIN = 0.08;        // 마지막 편성 구간의 8%p는 대결 상대를 기다리다 사건을 통째로 놓치지 않도록 한다
const PAIR_RANGE = 5;             // m, 한 화면에 앞뒤 주자가 함께 남는 거리 우선
const PORTAL_LOSS = 0.38;
const BRAKE = 8;                  // 제동력 배율. 조준 끝 두 프레임 이상은 실제로 정지
const SHOT = { miss: 0.16, through: 0.55, muzzle: 1.4, width: 0.85, maxGap: 3.5 };
const TARGET_SPEED = 0.72;        // 막 일어선 표적을 조준 중에 지나치지 않도록 평속의 이 비율 이상일 때만 겨눈다
const RECOVERY = 3;               // 발사 직후·제동을 푼 뒤 평상시보다 빠른 가감속
// span 은 눈에 보이는 연출 전체, seconds 는 실제 감속 자세만. 긴 탑승은 배율을 낮춰 추월 거리를 제한한다.
const RULES = {
    ducks:   { pose: 'stumble', seconds: 1.12 },
    seesaw:  { speed: 1.38, height: 1.88 },
    shot:    { pose: 'stumble', seconds: 1.30, pair: -1 },
    meteor:  { pose: 'dizzy', seconds: 1.10 },
    cart:    { speed: 1.22, span: RIDE },
    ufo:     { speed: 0.50, height: 1.32 },
    magnet:  { speed: 1.23, pair: 1, span: PAIR },
    banana:  { pose: 'stumble', seconds: 1.12, pair: -1, chain: 0.78 },
    fake:    { pose: 'taunt', seconds: 1.20 },
    giant:   { speed: 1.16, pair: 1, chain: 0.70, span: PAIR },
    portal:  { speed: 1.42, fail: 0.65, height: 0.34 },
    reflect: { pose: 'stumble', seconds: 1.12, pair: 1 },
    drone:   { speed: 1.20, height: 1.13, span: RIDE },
    skate:   { speed: 1.18, span: RIDE }
};
const KINDS = Object.keys(RULES);
const duration = kind => HIT + (RULES[kind].span || SPAN) + EXIT;

// 뽑힌 사건마다 걸리는 시간을 먼저 빼고, 남는 여유를 사건 사이에 나눈다.
function plan(R, rng) {
    const slots = [], pool = KINDS.slice(), w = R.plain ? WINDOWS.short : WINDOWS.long;
    const end = R.L / (NORMAL_SPEED * R.course.v) * 1000 * w.last;
    const count = w.count[0] + Math.floor(rng() * (w.count[1] - w.count[0] + 1));
    let at = w.first + rng() * JITTER, free = end - at;
    if (R.run.length > 1) for (let n = 0; n < count; n++) {
        const pick = Math.floor(rng() * pool.length), kind = pool[pick];
        const need = duration(kind) + (n ? REST : 0);
        if (n >= w.count[0] && need > free) break;
        pool.splice(pick, 1);
        slots.push({ kind });
        free -= need;
    }
    for (let n = 0; n < slots.length; n++) {
        const remaining = slots.length - n - 1;
        slots[n].at = Math.round(at);
        if (!remaining) break;
        const extra = remaining === 1 ? free : free / remaining * (0.75 + 0.5 * rng());
        at += duration(slots[n].kind) + REST + extra;
        free -= extra;
    }
    const reserve = pool.filter(kind => !RULES[kind].pair);
    return { slots, reserve, rng, limit: w.limit, ready: 0, active: null, last: -1 };
}

function start(R, now, emit) {
    const f = R.festival, slot = f.slots[0];
    if (!slot || now < slot.at || now < f.ready || R.run[R.order[0]].d > f.limit * R.L) return;
    let kind = slot.kind, rule = RULES[kind];
    // 이미 날아오는 솔방울을 취소하거나 쓰러진 동물을 일으켜 세우지 않는다. 자리 없으면 다음 걸음에 다시 본다.
    const free = R.order.filter(i => {
        const r = R.run[i];
        return r.st === 'run' && !r.act && r.slowT <= 0 && r.fire <= 0
            && !(R.boulder && R.boulder.d + BOULDER_CLEARANCE > r.d)
            && !R.proj.some(p => p.j === i || p.from === i)
            && !R.run.some(o => o.act && o.act.j === i);
    });
    if (!free.length) return;
    // 앞서면 장애물에, 처지면 탈것에 닿기 쉽다. 둘이 얽히는 사건은 순위상 가까운 상대를 고른다.
    const partner = i => free[free.indexOf(i) - rule.pair];
    let candidates = rule.pair ? free.filter(i => partner(i) != null) : free;
    if (kind === 'shot' || kind === 'reflect') {
        candidates = candidates.filter(i => {
            const target = R.run[kind === 'shot' ? i : partner(i)];
            return target.v >= target.base * TARGET_SPEED;
        });
    }
    if (rule.pair) {
        if (!candidates.length && R.run[R.order[0]].d < (f.limit - SOLO_MARGIN) * R.L) return;
        const close = candidates.filter(i => Math.abs(R.run[i].d - R.run[partner(i)].d) <= PAIR_RANGE);
        if (close.length) candidates = close;
        else {
            // 한 화면에 담을 상대가 없으면 멀리 있는 상대를 쫓지 않는다. 이번 판에 편성되지 않은 단독 사건으로 교체.
            const fit = f.reserve.filter(k => duration(k) <= duration(kind));
            const pool = fit.length ? fit : f.reserve;
            kind = pool[Math.floor(f.rng() * pool.length)];
            f.reserve.splice(f.reserve.indexOf(kind), 1);
            rule = RULES[kind];
            candidates = free;
        }
    }
    // 선두 전용 사건 외에는 같은 동물이 연달아 주인공이 되지 않도록 다른 후보를 먼저 본다.
    let i = free[0];
    if (kind !== 'ufo' && kind !== 'fake') {
        if (candidates.length > 1) candidates = candidates.filter(id => id !== f.last);
        const j = Math.floor(Math.min(f.rng(), f.rng()) * candidates.length);
        i = candidates[rule.speed > 1 ? candidates.length - 1 - j : j];
    }
    const e = { k: 'festival', kind, i, hit: HIT, span: rule.span || SPAN, dur: duration(kind) };
    if (rule.pair) e.j = partner(i);
    if (rule.chain) e.chain = CHAIN;
    if (kind === 'shot' || kind === 'reflect') e.fire = AIM[1];
    if (kind === 'shot') {
        const roll = f.rng();
        if (roll < SHOT.miss) e.miss = 1;
        else if (roll < SHOT.miss + SHOT.through) {
            // 가까운 셋이 앞뒤로 서 있으면 한 마리 너머를 겨눈다. 실제로 가로막았는지는 명중 시각에 판정.
            const behind = free[free.indexOf(i) + 2];
            if (behind != null && R.run[i].d - R.run[behind].d <= PAIR_RANGE) {
                f.blocker = R.run[e.j];
                f.blocker.featured = true;
                e.j = behind;
            }
        }
    }
    if (kind === 'portal') e.bad = f.rng() < PORTAL_LOSS ? 1 : 0;
    R.run[i].featured = true;
    if (e.j != null) R.run[e.j].featured = true;
    emit(R, e);
    f.active = e;
    f.last = i;
    f.slots.shift();
    f.ready = now + e.dur + REST;
    f.hit = f.second = false;
}

// 예고부터 맞는 순간까지 서버 시뮬레이션 한 번에서 확정한다. emit 은 소켓 전송 전의 사건 목록 기록.
function intercept(R, e) {
    const f = R.festival, b = f.blocker, target = R.run[e.i];
    const gap = target.d - b.d, along = b.d - f.origin.d;
    const lane = f.origin.lane + (target.lane - f.origin.lane) * along / Math.max(along + gap, SHOT.muzzle);
    if (along > SHOT.muzzle && gap > 0 && gap < SHOT.maxGap && Math.abs(b.lane - lane) < SHOT.width) {
        e.intended = e.i;
        target.featured = false;
        e.i = f.last = b.i;
    } else b.featured = false;
    f.blocker = f.origin = null;
}

function advance(R, emit, setSt) {
    const f = R.festival, now = Math.round(R.t * 1000);
    if (!f.active) { start(R, now, emit); return; }
    const e = f.active, dt = now - e.t, rule = RULES[e.kind], other = R.run[e.j];
    if (f.blocker && dt >= e.hit) intercept(R, e);
    const actor = R.run[e.i];
    if (dt >= e.dur) {
        actor.featured = actor.recover = false;
        if (other) other.featured = other.recover = false;
        f.active = null;
        return;
    }
    if (e.fire) {
        const shooter = e.kind === 'shot' ? other : actor;
        shooter.ride = dt >= AIM[0] && dt < e.fire ? 0 : null;
        shooter.recover = dt >= e.fire;
        if (f.blocker && !f.origin && dt >= e.fire) f.origin = { d: shooter.d, lane: shooter.lane };
    }
    // 60 Hz 에서는 시작 시각의 반올림에 따라 1 ms 차이가 날 수 있다.
    if (dt >= e.hit && !f.hit) {
        f.hit = true;
        actor.recover = !e.miss;
        if (rule.height) { setSt(R, actor, 'jump', e.span / 1000); actor.jH = rule.height; }
        if (rule.pose && !e.miss) setSt(R, actor, rule.pose, rule.seconds);
    }
    if (rule.speed) actor.ride = dt >= e.hit && dt < e.hit + e.span ? (e.bad ? rule.fail : rule.speed) : null;
    if (e.chain && dt >= e.hit + e.chain && !f.second) {
        f.second = true;
        other.recover = true;
        setSt(R, other, 'stumble', rule.chain);
    }
}

module.exports = { SALT, BRAKE, RECOVERY, KINDS, plan, advance };
