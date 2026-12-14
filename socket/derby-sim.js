// 데리스(derby) 결정론 시뮬레이션 — 순수 모듈(소켓/DB 없음). docs/goal/deguri-race-3d.md
// 산삼 경주 대회(아티팩트 makeRace/stepRace)를 서버로 옮겼다: 같은 TUNE 수치·주로·코스 3개·작전 4개·체력·근성·기술·막판 스퍼트·
// 맞대결·레인 바꾸기·막힘·늦은 출발·흔들림·아이템(솔방울·밤송이·고추·훌쩍)·돌발 사건(넘어짐·휘청·어지럼·바위)·건방 떨기·endWait.
// 바뀐 점: 날아차기 없음(몸에 없는 동작 — 돌발 사건 종류에서 뺐다), 사람 입력(작전 고르기·리듬) 없음, 레인 수 = max(6, 인원),
// 결승 뒤 멈추는 움직임(산삼은 화면 쪽 runout)도 여기서 계산해 모두가 같은 자리에 선다.
// 공정성: 숨은 능력치·작전·기술·코스는 판마다 서버 시드에서 뽑는다. 동물 종류·주인 이름은 읽지 않는다(인원수만 쓴다).
// 클라에는 시드가 아니라 다 계산한 타임라인(샘플 프레임 + 상태 + 사건)을 보낸다.
'use strict';

const C = require('../js/derby-course');
const TM = require('../js/derby-timing');

// ─── 시간축 ───
const DT = 1 / 60;                // 산삼 화면 쪽 raceTick 과 같은 잔걸음
const SAMPLE_EVERY = 6;           // 6걸음마다 기록 = 100ms
const SAMPLE_MS = TM.SAMPLE_MS;   // 100
const HP_EVERY_MS = 500;          // 체력 막대 기록 간격
const MAX_SIM_S = 240;            // 안전 상한
const MAX_PLAYERS = C.MAX_PLAYERS;
const SEED_SALT = 0x2c1b3c6d;     // 경기 rng = mulberry32(seed ^ SEED_SALT)
const STAT_JITTER = 5;            // 판마다 능력치 ± 흔들기
// ─── 눈으로 믿을 수 있는 결승(사용자 2026-12-14): 이웃한 두 동물은 결승선을 이만큼 이상 떨어져 넘는다 ───
const FINISH_GAP_MIN = 0.35;      // 초 — 어떤 등수든 당첨이 될 수 있어 모든 이웃 쌍에 적용
const FINAL_ZONE = { long: 0.15, short: 0.3 };   // 마지막 이 비율 구간에서만 간격 보정(속도 조금·결승 앞 넘어지기). 단거리는 무리가 뭉쳐 들어와 구간을 길게
const ITEM_STOP = 0.95;           // 새 아이템은 경주 거리 이 비율까지만 꺼낸다(경마 기믹 progressTriggerRange [0.10, 0.95] 와 같은 끝)
const CHAOS_END = 0.95;           // 돌발 사건도 이 비율 앞에서만 시작한다
const GAP_FIX = {
    margin: 0.06,                 // 목표 간격 = FINISH_GAP_MIN + 이만큼(다시 계산하면 조금 흔들려서)
    mulMin: 0.82, mulMax: 1.1,    // 마지막 구간 속도 배율 한도 — 넘게 늦춰야 하면 넘어지기로
    tripBefore: 7,                // m — 결승선 이만큼 앞에서 넘어진다
    maxIter: 12                   // 다시 계산 횟수 상한
};

// ─── 산삼 TUNE (경주 계산에 쓰는 값만, 수치 그대로) ───
const PACE = C.PACE;
const TUNE = {
    v0: 2.95, vk: 0.006,
    acc: 1.2, dec: 2.6,
    hp0: 66, hpk: 0.95, drain: 2.35,
    tired: 0.87, gutsTired: 0.0011,
    style: { 도주: [1.065, 1.0, 0.965], 선행: [1.03, 1.008, 0.99], 선입: [0.995, 1.0, 1.018], 추입: [0.965, 0.992, 1.05] },
    phase: [0.3, 0.68], spurt: 0.22, spurtMul: 1.055, gutsSpurt: 0.0014,
    wobble: 0.03, cond: 0.03, duelGap: 1.1, duelMul: 0.0009,
    laneW: C.LANE_W, laneV: 1, block: 1.5,
    skillWit: [0.5, 0.004],
    loss: { trip: 2, stumble: 0.9, knock: 2.7, taunt: 2.1, dizzy: 1.15 },
    react: { trip: { km: 0, ramp: 0.5 }, stumble: { km: 0.45, ramp: 0.3 }, dizzy: { km: 0, ramp: 0.6 }, taunt: { km: 0, ramp: 1 }, limp: { ramp: 0.55 }, knock: { carry: 0.5, ramp: 0.5 }, tumble: { in: 0.12 } },
    chaos_f: [0.14, 0.8], chaos_to: 0.93,
    item: {
        per: 1, extra: 0.45, pick: { throw: 3, trap: 2, boost: 2, leap: 2 },
        from: 0.15, to: 0.97, cool: 2.5, rate: 0.9,
        reach: 0.6, wind: 0.55,
        throw: { near: 1.2, far: 8, lane: 2.4, fly: 0.45, dodge: [0.08, 0.004], back: 3.6, roll: 1, getup: 0.7 },
        trap: { behind: 3.5, life: 9, r: 0.3, avoid: [0.12, 0.005], limp: 1.5, limpMul: 0.55 },
        boost: { mul: 1.4, t: 1.8 },
        leap: { h: 1.25, t: 0.8, mul: 1.35 }
    },
    rock: { r: 0.35, body: 0.3, vy: 1.6, gap: 5, see: 0.14, hop: 3.2 },
    tauntGap: 2.7, tauntP: 0.35,
    short: { stopWait: 1.2, stopCap: 5 },   // 단거리: 결승 뒤 멈춤을 짧게(빨리 끝낸다)
    cool: 0.6,
    runout: 0.55,
    lateP: 0.06,
    photoT: 0.6,
    stop: { dec: 0.55, minV: 2.5, stopV: 0.5, wait: 2.2, cap: 16 }   // 결승 뒤 멈춤: stopV = 이 빠르기 아래면 선다(산삼은 걷기 제 속도 × .35)
};
// 돌발 사건 종류 — 산삼은 [trip, stumble, boulder, kick, kick, dizzy]. 날아차기는 데구리 몸에 없는 동작이라 뺐다
const CHAOS_KINDS = ['trip', 'stumble', 'boulder', 'dizzy'];

// 산삼 RIVALS + ME(복동이) 능력치·작전·기술 묶음. 판마다 주자마다 하나를 뽑아 능력치를 조금 흔든다(이름·모형은 안 쓴다)
const PROFILES = [
    { style: '도주', st: [69, 57, 52, 58], skill: { id: 'lead', name: '선두 사수' } },
    { style: '추입', st: [68, 60, 56, 48], skill: { id: 'late', name: '벼락 추입', big: 1 } },
    { style: '선행', st: [64, 68, 60, 62], skill: { id: 'mid', name: '산바람 타기' } },
    { style: '선입', st: [65, 60, 68, 56], skill: { id: 'duel', name: '근성 승부', big: 1 } },
    { style: '도주', st: [73, 52, 42, 32], skill: { id: 'whim', name: '기분파 질주' }, cocky: 1 },
    { style: '선입', st: [63, 62, 61, 61], skill: { id: 'root', name: '뿌리 깊은 한 걸음', big: 1 } }
];
const SKILLS = {   // 조건 → 효과(산삼 SKILLS 그대로, 배운 기술 guts/start/corner 는 쓰지 않는다)
    lead: { when: (r, R) => R.rank(r) === 0 && r.d > R.L * 0.08, mul: 1.06, t: 4 },
    late: { when: (r, R) => r.d > R.L * (1 - TUNE.spurt) && R.rank(r) > 1, mul: 1.1, t: 4.5 },
    mid: { when: (r, R) => r.d > R.L * 0.4, mul: 1.055, t: 5 },
    duel: { when: (r, R) => r.d > R.L * 0.75 && R.near(r, TUNE.duelGap * PACE * 1.6), mul: 1.08, t: 4 },
    whim: { when: (r, R) => r.d > R.L * r.whimAt, mul: 1.12, t: 2.5 },
    root: { when: (r, R) => r.d > R.L * (1 - TUNE.spurt * 0.9) && R.gapToLead(r) < 7 * PACE && R.rank(r) > 0, mul: 1.09, t: 4.5 }
};

// ─── 결정론 시드 PRNG (데구리·둥둥라이더와 같은 함수) ───
function mulberry32(seed) {
    return function () {
        let t = (seed += 0x6D2B79F5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const hyp = (a, b) => Math.sqrt(a * a + b * b);

function pickItems(rng) {
    const P = TUNE.item.pick, ks = Object.keys(P), tot = ks.reduce((a, k) => a + P[k], 0);
    const one = () => { let x = rng() * tot; for (const k of ks) { x -= P[k]; if (x <= 0) return k; } return ks[0]; };
    const n = TUNE.item.per + (rng() < TUNE.item.extra ? 1 : 0);
    return Array.from({ length: n }, one);
}

// adj = 결승 간격 보정 { mul[i] 마지막 구간 속도 배율, trip[i] 넘어질 거리(m) | null } — simulate 가 정한다
// gates[i] = i 번 주자의 출발 칸(레인 번호). 아무도 안 고른 동물은 달리지 않아서(경마 unbetted_stop) 주자 목록에 없고 그 칸은 빈다
function makeRace(N, seed, mode, adj, gates) {
    const rng = mulberry32((seed ^ SEED_SALT) >>> 0);
    const set = C.COURSE_SETS[mode === 'short' ? 'short' : 'long'];
    const courseIdx = set[Math.floor(rng() * set.length)];
    const course = C.COURSES[courseIdx];
    const L = C.raceLen(course), NL = Math.max(C.laneCount(N), Math.max(...gates) + 1);
    const roster = [];
    for (let i = 0; i < N; i++) {
        const pf = PROFILES[Math.floor(rng() * PROFILES.length)];
        roster.push({ style: pf.style, skill: pf.skill, cocky: !!pf.cocky, st: pf.st.map(v => Math.round(v + (rng() * 2 - 1) * STAT_JITTER)) });
    }
    const R = {
        t: 0, L, NL, course, courseIdx, rng, out: [], fin: 0, lead: -1, sched: [], boulder: null, proj: [], traps: [], trapId: 0,
        firstT: null, allFinT: null, stillT: null, photo: false, plain: !!course.short, adj, zone: course.short ? FINAL_ZONE.short : FINAL_ZONE.long, crossT: new Array(N).fill(null),
        run: roster.map((p, i) => {
            const hp = TUNE.hp0 + p.st[1] * TUNE.hpk;
            return {
                i, p, d: -0.55, delay: rng() < TUNE.lateP * (1.4 - p.st[3] / 100) ? 0.3 + rng() * 0.5 : 0, whimAt: 0.2 + rng() * 0.6, cond: 1 + (rng() * 2 - 1) * TUNE.cond,
                v: 0, lane: gates[i] * TUNE.laneW, laneT: gates[i] * TUNE.laneW, hp, hpMax: hp, st: 'gate', stT: 0, stMax: 0, jH: 0, boost: [], used: {}, fin: null, place: 0,
                tired: false, wob: 1, wobT: 0, taunted: false, items: pickItems(rng), itCool: 0, act: null, fire: 0, base: 0, stRate: 0, wasBlocked: false,
                out: false, ov: 0, stopT: null
            };
        })
    };
    R.order = R.run.map(r => r.i);
    R.rank = r => R.order.indexOf(r.i);
    R.near = (r, g) => R.run.some(o => o !== r && Math.abs(o.d - r.d) < g);
    R.gapToLead = r => R.run[R.order[0]].d - r.d;
    const n = course.chaos + (rng() < 0.5 ? 1 : 0) - (rng() < 0.25 ? 1 : 0);
    for (let k = 0; k < n; k++) R.sched.push({ f: TUNE.chaos_f[0] + rng() * (CHAOS_END - TUNE.chaos_f[0]), k: CHAOS_KINDS[Math.floor(rng() * CHAOS_KINDS.length)] });
    R.sched.sort((a, b) => a.f - b.f);
    // 단거리: 그냥 달리기 — 아이템·돌발 사건·기술·약 올리기 없음(빠르기·체력·작전 차이만). 뽑기는 위에서 똑같이 해 둬서 나머지 난수 순서는 같다
    if (R.plain) { R.sched.length = 0; for (const r of R.run) r.items = []; }
    return R;
}

const emit = (R, e) => { e.t = Math.round(R.t * 1000); R.out.push(e); };
// 상태마다 목표 빠르기(평소의 몇 배). ramp 가 있는 상태는 그 초 안에 줄인다
const kmOf = s => (s === 'jump' ? 1 : s === 'limp' ? TUNE.item.trap.limpMul : s === 'leap' ? TUNE.item.leap.mul : (TUNE.react[s] && TUNE.react[s].km) || 0);
function setSt(R, r, st, t) {
    r.st = st; r.stT = t; r.stMax = t;
    if (st !== 'run') r.act = null;
    const Cf = TUNE.react[st];
    r.stRate = Cf && Cf.ramp ? Math.max(0, r.v - r.base * kmOf(st)) / Cf.ramp : 0;
}
const canHit = r => r.fin == null && (r.st === 'run' || r.st === 'limp');

// 아이템 쓰기: 조건이 맞으면 등 뒤에서 꺼낸다(r.act), 꺼낸 뒤 던지기·떨구기·먹기. 훌쩍 뛰기는 꺼내지 않고 바로 뛴다
function useItem(R, r, dt, ph) {
    const T = TUNE.item, L = R.L;
    if (r.act) {
        const A = r.act; A.t += dt;
        if (A.k === 'throw' && !A.done && A.t >= T.reach + T.wind) { A.done = true; R.proj.push({ from: r.i, j: A.j, t: 0 }); emit(R, { k: 'throw', i: r.i, j: A.j }); }
        if (A.k === 'trap' && !A.done && A.t >= T.reach + 0.15) { A.done = true; const id = R.trapId++; R.traps.push({ id, d: r.d - 0.6, lane: r.lane, owner: r.i, t: 0 }); emit(R, { k: 'trapSet', i: r.i, id, d: Math.round((r.d - 0.6) * 100) / 100, lane: Math.round(r.lane * 100) / 100 }); }
        if (A.k === 'boost' && !A.done && A.t >= T.reach + 0.15) { A.done = true; r.boost.push({ mul: T.boost.mul, t: T.boost.t }); r.fire = T.boost.t; emit(R, { k: 'boost', i: r.i }); }
        if (A.t >= T.reach + T.wind + 0.35) r.act = null;
        return;
    }
    if (!r.items.length || r.st !== 'run' || r.fin != null || r.d < L * T.from || r.d > L * Math.min(T.to, ITEM_STOP)) return;
    r.itCool -= dt; if (r.itCool > 0) return;
    const k = r.items[0]; let j = -1, ok = false;
    if (k === 'throw') {
        let best = null;
        for (const o of R.run) { const g = o.d - r.d; if (o !== r && canHit(o) && g > T.throw.near * PACE && g < T.throw.far * PACE && Math.abs(o.lane - r.lane) < T.throw.lane && (!best || g < best.g)) best = { o, g }; }
        if (best) { ok = true; j = best.o.i; }
    } else if (k === 'trap') ok = R.run.some(o => o !== r && o.fin == null && r.d - o.d > 0.5 && r.d - o.d < T.trap.behind * PACE && Math.abs(o.lane - r.lane) < 1);
    else if (k === 'boost') ok = ph === 2 || R.rank(r) >= 3;
    else if (k === 'leap') ok = !!r.wasBlocked;
    if (!ok || R.rng() >= T.rate * dt) return;
    r.items.shift(); r.itCool = T.cool;
    if (k === 'leap') { setSt(R, r, 'leap', T.leap.t); r.jH = T.leap.h; emit(R, { k: 'leap', i: r.i }); return; }
    r.act = { k, t: 0, j, done: false };
    emit(R, { k: 'item', i: r.i, kind: k, j });
}
// 날아가는 솔방울·놓인 밤송이
function itemStep(R, dt) {
    const T = TUNE.item;
    for (const r of R.run) if (r.fire > 0) r.fire -= dt;
    for (let n = R.proj.length - 1; n >= 0; n--) {
        const p = R.proj[n]; p.t += dt; if (p.t < T.throw.fly) continue;
        R.proj.splice(n, 1); const b = R.run[p.j];
        if (!canHit(b)) { emit(R, { k: 'miss', i: p.from, j: p.j }); continue; }
        if (R.rng() < T.throw.dodge[0] + b.p.st[3] * T.throw.dodge[1]) { emit(R, { k: 'dodge', i: b.i, j: p.from }); continue; }
        const dur = T.throw.roll + T.throw.getup;
        setSt(R, b, 'tumble', dur); b.stRate = (b.v + T.throw.back) / TUNE.react.tumble.in;
        emit(R, { k: 'hitItem', i: p.from, j: b.i });
    }
    for (let n = R.traps.length - 1; n >= 0; n--) {
        const tr = R.traps[n]; tr.t += dt;
        if (tr.t > T.trap.life) { R.traps.splice(n, 1); continue; }
        for (const o of R.run) {
            if (o.i === tr.owner || o.fin != null || o.st !== 'run' || hyp(o.d - tr.d, o.lane - tr.lane) > T.trap.r + 0.3) continue;
            R.traps.splice(n, 1);
            if (R.rng() < T.trap.avoid[0] + o.p.st[3] * T.trap.avoid[1]) { setSt(R, o, 'jump', 0.42); o.jH = 0.55; emit(R, { k: 'hop', i: o.i, id: tr.id }); }
            else { setSt(R, o, 'limp', T.trap.limp); emit(R, { k: 'trapHit', i: o.i, j: tr.owner, id: tr.id }); }
            break;
        }
    }
}
function pickVictim(R, pool) {
    const w = pool.map(r => 130 - r.p.st[3]);
    let s = w.reduce((a, b) => a + b, 0) * R.rng();
    for (let k = 0; k < pool.length; k++) { s -= w[k]; if (s <= 0) return pool[k]; }
    return pool[0];
}
function chaos(R, e) {
    const live = R.run.filter(r => r.st === 'run' && r.fin == null && r.d < R.L * TUNE.chaos_to);
    if (!live.length) return;
    if (e.k === 'trip' || e.k === 'stumble' || e.k === 'dizzy') { const r = pickVictim(R, live); setSt(R, r, e.k, TUNE.loss[e.k]); emit(R, { k: e.k, i: r.i }); return; }
    if (e.k === 'boulder') {   // 선두가 닿을 때 무리 가운데 줄에 오도록 굴린다
        const Rk = TUNE.rock, lead = R.run[R.order[0]], gap = Rk.gap * PACE, mid = live.reduce((a, r) => a + r.lane, 0) / live.length;
        R.boulder = { d: Math.min(R.L - 5 * PACE, lead.d + gap), y: Math.max(-6, mid - Rk.vy * gap / Math.max(lead.v, 1)), vy: Rk.vy, h: 0, vh: 0, hit: {}, seen: {} };
        emit(R, { k: 'boulder', d: Math.round(R.boulder.d * 100) / 100, y: Math.round(R.boulder.y * 100) / 100, vy: Rk.vy });
    }
}
function jumpY(r) {
    if ((r.st !== 'jump' && r.st !== 'leap') || !r.stMax) return 0;
    const u = 1 - r.stT / r.stMax;
    return 4 * r.jH * u * (1 - u);
}
function rockStep(R, dt) {
    const B = R.boulder; if (!B) return;
    const Rk = TUNE.rock, rr = Rk.r + Rk.body;
    B.y += B.vy * dt;
    if (B.h > 0 || B.vh > 0) { B.vh -= 12 * dt; B.h = Math.max(0, B.h + B.vh * dt); if (B.h === 0) B.vh = 0; }
    if (B.y > TUNE.laneW * R.NL + 3) { R.boulder = null; return; }
    for (const r of R.run) {
        if (B.hit[r.i] || r.fin != null || r.st === 'gate' || jumpY(r) > Rk.r * 1.7) continue;
        const dd = r.d - B.d, dl = r.lane - B.y;
        const lv = Math.abs(r.laneT - r.lane) > 0.05 ? Math.sign(r.laneT - r.lane) * TUNE.laneV * (1 + r.p.st[3] / 100) : 0;
        if (!B.seen[r.i]) {
            for (let t = 0; t <= Rk.see; t += 1 / 60) {
                if (hyp(dd + r.v * t, dl + (lv - B.vy) * t) < rr) {   // 닿기 조금 전에 한 번: 뛰어넘을지 정한다
                    B.seen[r.i] = 1;
                    if (r.st === 'run' && R.rng() < 0.28 + r.p.st[3] * 0.006) {
                        B.hit[r.i] = 1;
                        const wx = r.v, wy = -B.vy, tc = -(dd * wx + dl * wy) / (wx * wx + wy * wy), air = 2 * tc;
                        if (tc < 0.15) { B.hit[r.i] = 0; break; }
                        setSt(R, r, 'jump', air); r.jH = 1.8 * Rk.r + 0.25 + B.h;
                        emit(R, { k: 'jump', i: r.i });
                    }
                    break;
                }
            }
        }
        if (B.hit[r.i] || B.h > 0.6) continue;
        if (hyp(dd, dl) < rr) {
            B.hit[r.i] = 1;
            const s = Math.sqrt(Math.max(0, rr * rr - dl * dl));
            r.d = dd < 0 ? B.d - s : B.d + s; r.v = 0;
            setSt(R, r, 'knock', TUNE.loss.knock);
            if (dl > -0.2) B.vh = Rk.hop;
            emit(R, { k: 'knock', i: r.i });
        }
    }
}
// 결승 뒤 멈춤(산삼 화면 쪽 runout 을 계산으로): 결승 전이면 그 빠르기 그대로 결승까지, 넘으면 서서히 늦춰 선다
function startOut(R, r) { r.out = true; r.st = 'out'; r.ov = Math.max(r.v, r.d < R.L ? TUNE.stop.minV * PACE : 0); r.act = null; }
function runoutStep(R, r, dt) {
    const Sx = TUNE.stop;
    if (r.stopT != null) return;
    if (r.d < R.L) r.d += r.ov * dt;
    else if (r.ov > 0) { r.ov = Math.max(0, r.ov - Sx.dec * PACE * dt); r.d += r.ov * dt; }
    for (const h of R.run) if (h !== r && h.out && h.d > r.d && h.d - r.d < 1.3 && Math.abs(h.lane - r.lane) < 0.8 && r.ov > h.ov) r.lane = Math.min(TUNE.laneW * R.NL, r.lane + TUNE.laneV * dt);
    r.v = r.ov;
    if (r.d >= R.L && r.ov < Sx.stopV) { r.ov = 0; r.v = 0; r.stopT = R.t; r.st = 'stop'; }
}

function stepRace(R, dt) {
    R.t += dt;
    const L = R.L, rng = R.rng;
    R.order = R.run.map(r => r.i).sort((a, b) => {
        const A = R.run[a], B = R.run[b];
        if (A.fin != null && B.fin != null) return A.fin - B.fin;
        if (A.fin != null) return -1;
        if (B.fin != null) return 1;
        return B.d - A.d || a - b;
    });
    const lead = R.run[R.order[0]];
    if (lead.i !== R.lead) { if (R.lead >= 0 && lead.d > 8 * PACE && lead.fin == null) emit(R, { k: 'lead', i: lead.i }); R.lead = lead.i; }
    while (R.sched.length && lead.d / L >= R.sched[0].f) chaos(R, R.sched.shift());
    const crossed = [];
    for (const r of R.run) {
        const p = r.p, base = (TUNE.v0 + p.st[0] * TUNE.vk) * R.course.v * PACE;
        r.base = base;
        if (r.out) { runoutStep(R, r, dt); continue; }
        if (r.st === 'gate') { if (R.t < r.delay) { r.v = 0; continue; } r.st = 'run'; if (r.delay) emit(R, { k: 'late', i: r.i }); }
        const ph = r.d < L * TUNE.phase[0] ? 0 : r.d < L * TUNE.phase[1] ? 1 : 2;
        let tgt = base * r.cond * TUNE.style[p.style][ph];
        if (r.d > L * (1 - TUNE.spurt)) tgt *= TUNE.spurtMul + p.st[2] * TUNE.gutsSpurt;
        r.wobT -= dt; if (r.wobT <= 0) { r.wobT = 0.8 + rng(); r.wob = 1 + (rng() * 2 - 1) * TUNE.wobble; }
        tgt *= r.wob;
        // 결승 간격 보정: 마지막 구간에서만 속도를 조금(서로 벌어지게), 그래도 붙으면 결승선 앞에서 넘어진다
        if (r.fin == null && r.d > L * (1 - R.zone)) {
            tgt *= R.adj.mul[r.i];
            if (R.adj.trip[r.i] != null && !r.endTrip && r.st === 'run' && r.d >= R.adj.trip[r.i]) {
                r.endTrip = true; setSt(R, r, 'trip', TUNE.loss.trip); emit(R, { k: 'trip', i: r.i, end: 1 });
            }
        }
        if (r.hp <= 0) { tgt *= TUNE.tired + p.st[2] * TUNE.gutsTired; if (!r.tired && r.fin == null) { r.tired = true; if (R.rank(r) < 3) emit(R, { k: 'tired', i: r.i }); } }
        if (r.d > L * (1 - TUNE.spurt)) { for (const o of R.run) if (o !== r && Math.abs(o.d - r.d) < TUNE.duelGap * PACE && o.fin == null && r.fin == null) { tgt *= 1 + p.st[2] * TUNE.duelMul; break; } }
        // 기술
        const s = p.skill;
        if (s && !R.plain && !r.used[s.id] && r.fin == null && r.st === 'run' && SKILLS[s.id].when(r, R)) {
            r.used[s.id] = 1;
            if (rng() < TUNE.skillWit[0] + p.st[3] * TUNE.skillWit[1]) {
                const Sk = SKILLS[s.id];
                r.boost.push({ mul: Sk.mul, t: Sk.t });
                emit(R, { k: 'skill', i: r.i, id: s.id, name: s.name, big: s.big ? 1 : 0, dur: Sk.t });
            }
        }
        for (const b of r.boost) { tgt *= b.mul; b.t -= dt; }
        r.boost = r.boost.filter(b => b.t > 0);
        useItem(R, r, dt, ph); if (r.act) tgt *= 0.97;
        // 건방진 놈은 크게 앞서면 멈춰 놀린다
        if (p.cocky && !R.plain && !r.taunted && r.st === 'run' && r.fin == null && ph === 2 && R.rank(r) === 0) {
            const sec = R.run[R.order[1]];
            if (sec && r.d - sec.d > TUNE.tauntGap * PACE && rng() < TUNE.tauntP * dt) { r.taunted = true; setSt(R, r, 'taunt', TUNE.loss.taunt); emit(R, { k: 'taunt', i: r.i }); }
        }
        if (r.st !== 'run') {
            r.stT -= dt;
            tgt = r.st === 'jump' ? r.v : base * kmOf(r.st);
            if (r.st === 'tumble' && r.stRate > 0) tgt = -TUNE.item.throw.back;
            if (r.stT <= 0) r.st = 'run';
        }
        if (r.fin != null) tgt = Math.min(tgt, TUNE.cool);
        // 막힘: 바로 앞 같은 줄에 있으면 그 속도에 묶이고 바깥으로 빠진다(결승 뒤 멈추는 주자는 막지 않는다)
        let blocked = false;
        for (const o of R.run) {
            if (o === r || o.out) continue;
            const g = o.d - r.d;
            if (g > 0 && g < TUNE.block * PACE && Math.abs(o.lane - r.lane) < 0.75 && r.st === 'run') { tgt = Math.min(tgt, Math.max(0, o.v) + 0.05); blocked = true; }
        }
        r.wasBlocked = blocked;
        let want = r.lane;
        for (let k = 0; k < R.NL; k++) {
            const ln = k * TUNE.laneW;
            if (!R.run.some(o => o !== r && Math.abs(o.lane - ln) < 0.8 && o.d - r.d > -1.1 * PACE && o.d - r.d < 2.4 * PACE)) { want = ln; break; }
        }
        if (r.st === 'jump' || r.st === 'leap' || r.st === 'tumble') r.laneT = r.lane;
        else r.laneT = blocked ? Math.min(r.lane + TUNE.laneW, TUNE.laneW * R.NL) : want;
        r.lane += Math.sign(r.laneT - r.lane) * Math.min(Math.abs(r.laneT - r.lane), TUNE.laneV * (1 + p.st[3] / 100) * dt);
        const dec = r.st !== 'run' && r.stRate > 0 ? r.stRate : (r.fin != null && r.st === 'run' ? TUNE.runout : TUNE.dec) * PACE;
        r.v += Math.max(-dec * dt, Math.min(TUNE.acc * PACE * dt, tgt - r.v));
        if (r.st === 'tumble' && r.stRate > 0 && r.v <= -TUNE.item.throw.back + 0.01) r.stRate = 0;
        const d0 = r.d; r.d += r.v * dt;
        if (r.fin == null) {
            const x = Math.max(0, r.v) / base;
            r.hp -= TUNE.drain * R.course.drain * x * x * x * dt;
            if (r.d >= L && d0 < L) crossed.push({ r, ft: R.t - dt * (r.d - L) / Math.max(r.d - d0, 1e-6) });
        }
        // 늦게 매겨진 주자는 달리기로 돌아오면 멈추는 움직임으로 넘긴다
        if (r.fin != null && !r.out && (r.st === 'run' || r.st === 'limp')) startOut(R, r);
    }
    // 같은 걸음에 들어오면 먼저 닿은 순, 그래도 같으면 순번
    crossed.sort((a, b) => a.ft - b.ft || a.r.i - b.r.i);
    for (const c of crossed) {
        const r = c.r;
        r.fin = c.ft; R.fin++; r.place = R.fin;
        if (R.fin === 1) {   // 사진 판정: 1착이 들어올 때 2위가 바짝(산삼 photoT)
            let sec = null;
            for (const o of R.run) if (o !== r && o.fin == null && (!sec || o.d > sec.d)) sec = o;
            R.photo = !!sec && L - sec.d < TUNE.photoT * PACE;
        }
        emit(R, { k: 'finish', i: r.i, place: r.place, photo: R.fin === 1 && R.photo ? 1 : 0 });
        if (r.st === 'run' || r.st === 'limp') startOut(R, r);
    }
    rockStep(R, dt); itemStep(R, dt);
    if (R.fin && R.firstT == null) R.firstT = R.t;
    // (산삼의 endWait 늦은 주자 채우기는 뺐다 — 순위는 눈에 보이는 결승선 통과 순서 그대로여야 한다)
    if (R.fin === R.run.length && R.allFinT == null) R.allFinT = R.t;
    if (R.stillT == null && R.run.every(r => r.stopT != null)) R.stillT = R.t;
}

const ST_CODE = Object.fromEntries(TM.ST.map((s, k) => [s, k]));

/**
 * 한 판 전체 계산.
 * @param players 달리는 동물 배열(누가 고른 동물만) — 길이와 출발 칸(gate)만 쓴다(동물 종류·고른 사람은 결과에 영향 없음)
 * @param seed    서버 시드(정수)
 * @param mode    'long'(장거리, 기본) | 'short'(단거리 — 짧은 코스·사건 적게·끝을 빨리)
 * @returns 타임라인 — frames[k] = [d×100, lane×100, y×100] × 인원(100ms), states[i] = [[ms, 상태 번호]…], hp[i] = 500ms 마다 0~100,
 *          events = [{t(ms), k, i, j…}], finishOrder, finT(ms), firstT/allFinT/endT(ms), course(코스 번호), L, laneCount, photo
 */
// 한 번 계산(보정 adj 고정)
function runOnce(N, seed, mode, adj, gates) {
    const short = mode === 'short';
    const R = makeRace(N, seed, mode, adj, gates);
    const stopWait = short ? TUNE.short.stopWait : TUNE.stop.wait, stopCap = short ? TUNE.short.stopCap : TUNE.stop.cap;
    const frames = [], states = R.run.map(() => []), hp = R.run.map(() => []), events = [];
    const lastSt = R.run.map(() => -1);
    let step = 0, endT = Infinity;
    const record = () => {
        const tMs = Math.round(R.t * 1000);
        if (step % SAMPLE_EVERY === 0) {
            const f = [];
            for (const r of R.run) f.push(Math.round(r.d * 100), Math.round(r.lane * 100), Math.round(jumpY(r) * 100));
            frames.push(f);
            if ((step / SAMPLE_EVERY) % (HP_EVERY_MS / SAMPLE_MS) === 0) for (const r of R.run) hp[r.i].push(Math.round(100 * Math.max(0, r.hp) / r.hpMax));
        }
        for (const r of R.run) {
            const c = ST_CODE[r.st];
            if (c !== lastSt[r.i]) { lastSt[r.i] = c; states[r.i].push([tMs, c]); }
        }
    };
    record();
    while (R.t < endT && R.t < MAX_SIM_S) {
        stepRace(R, DT); step++;
        for (const e of R.out) events.push(e);
        R.out.length = 0;
        if (R.allFinT != null && endT === Infinity) {
            if (R.stillT != null) endT = Math.min(R.stillT + stopWait, R.allFinT + stopCap);
            else if (R.t >= R.allFinT + stopCap) endT = R.t;
        }
        record();
    }
    // 끝 시각은 샘플 칸에 맞춘다(프레임 수 = simMs/100 + 1)
    while (step % SAMPLE_EVERY !== 0) { stepRace(R, DT); step++; R.out.length = 0; record(); }
    events.sort((a, b) => a.t - b.t);   // 안정 정렬 — 같은 시각이면 발생 순서 그대로
    const finishOrder = R.run.slice().sort((a, b) => a.place - b.place).map(r => r.i);
    const simMs = (frames.length - 1) * SAMPLE_MS;
    return {
        v: 2, mode: short ? 'short' : 'long',
        course: R.courseIdx, L: R.L, laneCount: R.NL,
        simMs, sampleMs: SAMPLE_MS, hpMs: HP_EVERY_MS,
        frames, states, hp, events, finishOrder,
        finT: R.run.map(r => Math.round(r.fin * 1000)),
        firstT: Math.round(R.firstT * 1000), allFinT: Math.round(R.allFinT * 1000), endT: simMs,
        photo: R.photo ? 1 : 0
    };
}

// 결승 간격: 순위대로 이웃한 두 동물의 결승선 통과 시각 차(초) 중 가장 작은 쌍
function tightest(tl) {
    let best = null;
    for (let k = 1; k < tl.finishOrder.length; k++) {
        const a = tl.finishOrder[k - 1], b = tl.finishOrder[k], g = (tl.finT[b] - tl.finT[a]) / 1000;
        if (!best || g < best.g) best = { a, b, g };
    }
    return best;
}

/**
 * 한 판 전체 계산 — 계산 → 이웃 결승 간격 확인 → 보정 → 다시 계산(서버에서만, 같은 시드 = 같은 결과).
 * 보정: 지금 순서를 그대로 두고 "앞 동물 + 최소 간격"보다 이른 동물의 목표 시각을 뒤로 미룬 뒤(전체 평균 이동의 절반만큼 당겨 앞쪽은 조금 빨라진다),
 * 마지막 구간 속도 배율로 그 차이를 맞춘다. 배율 한도를 넘게 늦춰야 하면 그 동물 또는 바로 앞 동물(시드로 고름)이 결승선 앞에서 넘어진다.
 * fix = { speed: 속도 보정을 쓴 판 1/0, trip: 넘어진 동물 수, iter: 다시 계산 수, gap: 최소 간격(초) }
 */
function simulate(players, seed, mode) {
    const N = Math.max(1, Math.min(MAX_PLAYERS, players.length));
    const gates = Array.from({ length: N }, (_, i) => (players[i] && Number.isInteger(players[i].gate) ? players[i].gate : i));   // 출발 칸(없으면 순번)
    const adj = { mul: new Array(N).fill(1), trip: new Array(N).fill(null) };
    const pick = mulberry32((seed ^ 0x51f15e) >>> 0);   // 누가 넘어질지 — 시드에서
    const fix = { speed: 0, trip: 0, iter: 0, gap: 0 };
    const zone = mode === 'short' ? FINAL_ZONE.short : FINAL_ZONE.long;
    const want = FINISH_GAP_MIN + GAP_FIX.margin;
    let tl = runOnce(N, seed, mode, adj, gates);
    for (; fix.iter < GAP_FIX.maxIter; fix.iter++) {
        const t = tightest(tl);
        if (!t || t.g >= FINISH_GAP_MIN) break;
        const ord = tl.finishOrder, f = ord.map(i => tl.finT[i] / 1000), fp = f.slice();
        for (let k = 1; k < N; k++) fp[k] = Math.max(f[k], fp[k - 1] + want);
        let shift = 0;
        for (let k = 0; k < N; k++) shift += fp[k] - f[k];
        shift = shift / N / 2;
        for (let k = 0; k < N; k++) {
            const i = ord[k], d = fp[k] - shift - f[k];
            if (Math.abs(d) < 0.01) continue;
            const tz = f[k] * zone;                          // 마지막 구간에 드는 시간(대략)
            const m = adj.mul[i] * tz / (tz + d);
            if (m >= GAP_FIX.mulMin) { adj.mul[i] = Math.min(GAP_FIX.mulMax, m); continue; }
            adj.mul[i] = GAP_FIX.mulMin;
            const j = k > 0 && adj.trip[ord[k - 1]] == null && pick() < 0.5 ? ord[k - 1] : i;
            if (adj.trip[j] == null) adj.trip[j] = tl.L - GAP_FIX.tripBefore;
            if (j !== i) adj.mul[j] = 1;
        }
        tl = runOnce(N, seed, mode, adj, gates);
    }
    const t = tightest(tl);
    fix.gap = t ? Math.round(t.g * 1000) / 1000 : 0;
    fix.speed = adj.mul.some(m => m !== 1) ? 1 : 0;
    fix.trip = adj.trip.filter(x => x != null).length;
    tl.fix = fix;
    return tl;
}

// 동물 순위표 — rankings[k] = { idx, creature, rank(1..N) }. 당첨 등수·당첨자는 socket/derby.js 가 정한다(투표 룰렛)
function rankRunners(players, finishOrder) {
    return finishOrder.map((idx, k) => ({ idx, creature: players[idx] && players[idx].creature, rank: k + 1 }));
}

module.exports = {
    mulberry32, simulate, rankRunners, tightest,
    constants: { MAX_PLAYERS, SAMPLE_MS, PACE, FINISH_GAP_MIN, FINAL_ZONE, ITEM_STOP, CHAOS_END }
};
