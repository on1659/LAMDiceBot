// 데리스(derby) 결정론 시뮬레이션 — 순수 모듈(소켓/DB 없음). docs/goal/deguri-race-3d.md
// 산삼 경주 대회(아티팩트 makeRace/stepRace)를 서버로 옮겼다: 같은 TUNE 수치·주로·코스 3개·작전 4개·체력·근성·기술·막판 스퍼트·
// 맞대결·레인 바꾸기·막힘·늦은 출발·흔들림·아이템(솔방울·고추·훌쩍 — 밤송이는 2026-12-14 사용자 요청으로 뺐다: 앞 동물이 뒤로 떨구는 게 어색)·돌발 사건(넘어짐·휘청·어지럼·바위)·건방 떨기·endWait.
// 바뀐 점: 날아차기 없음(몸에 없는 동작 — 돌발 사건 종류에서 뺐다), 사람 입력(작전 고르기·리듬) 없음, 레인 수 = max(6, 인원),
// 결승 뒤 멈추는 움직임(산삼은 화면 쪽 runout)도 여기서 계산해 모두가 같은 자리에 선다.
// 공정성: 숨은 능력치·작전·기술·코스는 판마다 서버 시드에서 뽑는다. 동물 종류·주인 이름은 읽지 않는다(인원수만 쓴다).
// 클라에는 시드가 아니라 다 계산한 타임라인(샘플 프레임 + 상태 + 사건)을 보낸다.
// 계산의 정본은 데구리 단독판 js/derby-sim.js(2026-12-22 6c617c8 역반영 — 엎치락뒤치락: 컨디션·따라붙기·돌발 사건·결승 간격, 몸 부딪힘 TUNE.bump).
// 여기는 단독판의 UMD 껍질만 벗겼다 — 숫자·순서를 여기서만 고치면 다음 역반영 때 갈라진다. 동물 종류는 어디서도 읽지 않는다.
'use strict';

const C = require('../js/derby-course');
const TM = require('../js/derby-timing');
const festival = require('./derby-events');

// ─── 시간축 ───
const DT = 1 / 60;                // 산삼 화면 쪽 raceTick 과 같은 잔걸음
const SAMPLE_EVERY = 6;           // 6걸음마다 기록 = 100ms
const SAMPLE_MS = TM.SAMPLE_MS;   // 100
const HP_EVERY_MS = 500;          // 체력 막대 기록 간격
const MAX_SIM_S = 240;            // 안전 상한
const MAX_PLAYERS = C.MAX_PLAYERS;
const SEED_SALT = 0x2c1b3c6d;     // 경기 rng = mulberry32(seed ^ SEED_SALT)
const NOISE_SALT = 0x7f4a7c15;    // 동물마다 따로 도는 흔들림·컨디션 rng — 사건 난수와 섞이지 않아 결승 간격 보정을 다시 계산해도 같은 값이 나온다
const BUMP_SALT = 0x3b9aca07;     // 부딪힘 rng = mulberry32(seed ^ BUMP_SALT) — 경기 rng 와 다른 흐름(뽑는 순서가 안 섞이게)
const STAT_JITTER = 5;            // 판마다 능력치 ± 흔들기
// ─── 눈으로 믿을 수 있는 결승(사용자 2026-12-14): 이웃한 두 동물은 결승선을 이만큼 이상 떨어져 넘는다 ───
// 사용자 2026-12-22 "엎치락뒤치락" — 막판에 일부러 벌리지 않게 간격·구간·배율 한도를 줄였다(0.35초·15%·0.82~1.1 → 아래). 화면은 코끝을 d 에 맞춰 그려(js/derby-3d.js bodyD) 이 간격이 그대로 보인다
const FINISH_GAP_MIN = 0.12;      // 초 — 어떤 등수든 당첨이 될 수 있어 모든 이웃 쌍에 적용(약 0.8 m — 작은 동물 몸 하나)
const FINAL_ZONE = { long: 0.12, short: 0.3 };   // 마지막 이 비율 구간에서만 간격 보정(속도 조금·결승 앞 넘어지기). 단거리는 무리가 뭉쳐 들어와 구간을 길게
const ITEM_STOP = 0.88;           // 새 아이템은 경주 거리 이 비율까지만 꺼낸다(0.95 → 사용자 2026-12-22: 결승 간격 맞추기 구간 앞에서 끝내 맞은 동물이 따라붙을 틈을 둔다)
const CHAOS_END = 0.85;           // 돌발 사건도 이 비율 앞에서만 시작한다(0.95 → 같은 이유 — 결승 앞에서 넘어지면 따라붙지 못하고 혼자 처졌다)
const GAP_FIX = {
    margin: 0.04,                 // 목표 간격 = FINISH_GAP_MIN + 이만큼(예상 시각이 조금 흔들려서)
    mulMin: 0.85, mulMax: 1.06,   // 마지막 구간 속도 배율 한도 — 모자라면 결승 앞 휘청·넘어지기로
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
    wobble: 0.03, duelGap: 1.1, duelMul: 0.0009,
    // 사용자 2026-12-22 "엎치락뒤치락": 판 내내 고정이던 컨디션(±3%) 대신 몇 초마다 천천히 오르내린다(삼각함수 없이 smoothstep — 브라우저마다 같은 값)
    cond: { amp: 0.035, per: [3, 7] },
    // 무리 따라붙기: 달리는 동물 평균 거리에서 벌어진 만큼(gap m 에서 가장 세게) 처지면 최대 up 빨라지고 앞서면 바람 맞아 최대 down 느려진다. 결승 앞 fade 비율 구간에서 end 배까지 줄어 막판은 제 힘으로
    band: { gap: 10, up: 0.25, down: 0.1, fade: 0.1, end: 0.5 },
    laneW: C.LANE_W, block: 1.5,
    // 몸(단독판 — 사용자 2026-12-22 "부딪치는 게 애매하다"): 계산의 옆자리(lane)가 곧 화면의 옆자리다. 모든 동물 같은 크기의 타원(w·len = 너비·길이 m — 동물 종류는 읽지 않는다)이고 매 걸음 겹친 만큼 옆으로 푼다(touchStep).
    // air = 높이 차가 이만큼(m)이면 겹침을 조금씩 봐주다 다 봐준다(위로 넘는 중), push = 겹침을 옆으로 푸는 가장 빠른 정도 m/s,
    // follow = 앞 몸 뒤에 붙는 [여유 m, 줄이는 초], stop = 부딪히기 직전 [여유 m, 가장 세게 늦추는 m/s²], slip = 비스듬히 닿은 채 옆으로 미끄러져 벗어나는 m/s, yield = 끼었을 때 물러나는 m/s, again = 막혀 섰다가 풀렸거나 부딪혀 한참 늦어졌으면(bump.rest) 가속 배율
    body: { w: 0.86, len: 1.05, air: [0.2, 0.6], push: 3.6, follow: [0.5, 0.3], stop: [0.3, 26], slip: 0.8, yield: 0.7, again: 3 },
    // 옆 움직임: every = 갈 자리를 다시 고르는 걸음 수, v = 옆 빠르기 m/s(눈치만큼 더 빠르다), drift = 안쪽으로 붙을 때, acc = 가속 m/s², fast = 급히 비킬 때 [빠르기, 가속] 한도, gap = 비켜 설 때 몸 사이 여유 m,
    // see = 이 초 안에 닿을 앞 몸이면 비킨다, far·back = 살피는 앞·뒤 m, line = 저마다 달리고 싶은 자리가 트랙 폭의 이만큼까지 퍼진다(판마다 시드로 — 좁히면 가운데로 몰려 화면에서 동물·이름표가 겹쳐 보인다), stop = 멈춘(멈출) 몸은 이만큼 더 피한다
    steer: { every: 6, v: 0.9, drift: 0.8, acc: 5.5, fast: [2.8, 14], gap: 0.1, see: 1.6, far: 8, back: 2.4, line: 0.92, stop: 3 },
    skillWit: [0.5, 0.004],
    loss: { trip: 2, stumble: 0.9, knock: 2.7, taunt: 2.1, dizzy: 1.15 },
    react: { trip: { km: 0, ramp: 0.5 }, stumble: { km: 0.45, ramp: 0.3 }, dizzy: { km: 0, ramp: 0.6 }, taunt: { km: 0, ramp: 1 }, knock: { carry: 0.5, ramp: 0.5 }, tumble: { in: 0.12 } },
    chaos_f: [0.14, 0.8], chaos_to: 0.86,
    chaosFront: 2,                // 사용자 2026-12-22 "엎치락뒤치락": 돌발 사건이 1등에게 꼴찌보다 (1 + 이만큼)배 잘 걸린다
    item: {
        per: 1, extra: 0.45, pick: { throw: 3, boost: 2, leap: 2 },
        from: 0.15, to: 0.97, cool: 2.5, rate: 0.9,
        reach: 0.6, wind: 0.55,
        throw: { near: 1.2, far: 8, side: 0.9, fly: 0.45, dodge: [0.08, 0.004], back: 3.6, roll: 1, getup: 0.7 },
        boost: { mul: 1.17, t: 3 * TM.DIR.pace },
        leap: { h: 1.25, t: 0.8, mul: 1.35 }
    },
    rock: { r: 0.9, body: 0.3, vy: 1.6, gap: 5, see: 0.14, hop: 3.2 },   // r = 바위 반지름 m — 동물 키(0.8~1.2m)의 1.5~2배 지름(사용자 2026-12-14), 화면도 이 값(boulder 사건 r)
    // 몸 부딪힘(단독판 — 사용자 2026-12-20, 2026-12-22 실제로 몸이 맞닿은 걸음에만): from·마지막 보정 구간(FINAL_ZONE) 사이에서만.
    // min = 다가오는 빠르기(m/s)가 이보다 느리면 스침, rear = 뒤에서 비스듬히 들이받는 것으로 칠 앞뒤 빠르기 차, flank = 앞뒤로 이만큼(m) 안에서 옆구리끼리 닿은 것만, slowest = 제 빠르기의 이 비율도 안 되면(막 일어나는 중) 빼 준다,
    // pair = 같은 둘 다시 초, guard = 한 번 밀리면 이 초 동안 안 밀린다, cap = 한 마리가 한 판에 잃는 초 상한, most = 한 판 최대 횟수
    // press = 자리 다툼: 나란히 달리는 둘 중 하나가 옆 동물 쪽으로 붙어 들이민다 — p 초당 확률, d 앞뒤 차 m, gap 옆 틈 m, v 옆 빠르기 m/s, acc 가속 m/s², t 그만두는 초, calm = 마지막 부딪힘 뒤 이 초 동안은 시작하지 않는다
    // 누가 밀리나: 점수 차(k·빠르기 차 + side·옆으로 파고드는 빠르기 차 + fire 부스터 + rearUp 뒤에서 들이받음 + even·이미 밀린 횟수 차(한 마리만 당하지 않게))를 확률로 — 시드 난수. 난간·옆 동물에 막혀 밀릴 자리(room m)가 없는 쪽은 버틴다
    // light·hard = 밀린 쪽: v 옆으로 튕기는 빠르기 범위 m/s(발이 미끄러지다 steer.acc 로 선다 → 0.4~0.9 m), cut 맞는 순간 잃는 빠르기 비율, mul 그 뒤 t 초 속도 배율(hard 는 비틀 t 초, p 확률, max 한 판 최대), loss 상한 어림 초
    // push = 민 쪽: 속도 배율·초, back 되튀는 빠르기, hold = 밀린 뒤 자리를 안 바꾸는 초, rest = 부딪혀 이만큼(초) 늦어졌으면 다시 힘껏 따라붙는다 [살짝, 세게], chain = 밀린 몸이 또 민 깊이 한도, less = 이어 밀리는 쪽 빠르기 배율
    bump: {
        contact: 0.03,            // m, 기록 걸음에 다시 확인하는 몸 사이 여유
        from: 0.15, min: 0.55, rear: 1.4, flank: 0.5, slowest: 0.6, pair: 4, guard: 3, cap: 1.5, most: 10,
        press: { p: 0.9, d: 0.4, gap: 0.9, v: 1.6, acc: 7, t: 1 }, calm: 1.5,
        k: 0.5, side: 0.5, fire: 1.2, rearUp: 0.8, even: 6, room: 0.4,
        light: { v: [2.2, 2.8], cut: 0.1, mul: [0.66, 0.74], t: 0.55, loss: 0.3 }, push: { mul: 0.95, t: 0.4, back: 0.5 }, hard: { v: 3.1, cut: 0.15, t: 0.65, p: [0.06, 0.14], max: 2, loss: 0.9 },
        hold: 0.8, rest: [0.35, 0.7], chain: 2, less: 0.9
    },
    tauntGap: 2.7, tauntP: 0.35,
    // 단거리: 결승 뒤 멈춤을 짧게, 가벼운 아케이드 기믹만(몸싸움 최대 1회·고추 부스터 1마리·돌멩이 휘청 0~1회 → 판당 1~3회, 바위·솔방울·장시간 기절·기술 제외)
    short: { stopWait: 1.2, stopCap: 5, bumpMost: 1, stumbleP: 0.65, stumbleAt: [0.24, 0.62], boostFrom: 0.25, boostStop: 0.78 },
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
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// ─── 몸 자리(몸 충돌·옆 움직임이 같이 쓴다) ───
const BEND = Math.PI * C.RA;
// 주로 u 까지 굽이로 달린 길이(안쪽 기준 m) — 굽이에서는 바깥 줄일수록 두 몸이 실제로 더 벌어진다(화면과 같은 자)
function bendAt(u) { const n = Math.floor(u / C.P), w = u - n * C.P; return n * 2 * BEND + (w < C.S ? 0 : w < C.S + BEND ? w - C.S : w < 2 * C.S + BEND ? BEND : w - 2 * C.S); }
const gapOf = (a, b) => b.d - a.d + (b.bend - a.bend) * ((a.lane + b.lane) / 2 + 0.8) / C.RA;   // a 에서 b 까지 앞뒤로 벌어진 m
const sideOf = x => TUNE.body.w * Math.sqrt(Math.max(0, 1 - x * x / (TUNE.body.len * TUNE.body.len)));   // 앞뒤로 x m 벌어진 두 몸(타원)이 옆으로 떨어져야 하는 m
const levelOf = (a, b) => 1 - clamp((Math.abs(a.y - b.y) - TUNE.body.air[0]) / (TUNE.body.air[1] - TUNE.body.air[0]), 0, 1);   // 1 = 같은 높이, 0 = 위로 넘는 중
const LYING = { trip: 1, knock: 1, tumble: 1, stop: 1 };   // 옆으로 안 밀리는 몸

function pickItems(rng) {
    const P = TUNE.item.pick, ks = Object.keys(P), tot = ks.reduce((a, k) => a + P[k], 0);
    const one = () => { let x = rng() * tot; for (const k of ks) { x -= P[k]; if (x <= 0) return k; } return ks[0]; };
    const n = TUNE.item.per + (rng() < TUNE.item.extra ? 1 : 0);
    return Array.from({ length: n }, one);
}

// adj = 결승 간격 보정 { trip[i] 휘청·넘어질 거리(m) | null, fall[i] 'stumble'|'trip' } — simulate 가 정한다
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
        t: 0, L, NL, course, courseIdx, rng, brng: mulberry32((seed ^ BUMP_SALT) >>> 0), pairT: new Float64Array(N * N).fill(-99), hard: 0, bumps: 0, bumpT: 0, hits: [], press: null, n: 0, u0: C.startOf(course), out: [], fin: 0, lead: -1, sched: [], boulder: null, proj: [],
        firstT: null, allFinT: null, stillT: null, photo: false, plain: !!course.short, adj, zone: course.short ? FINAL_ZONE.short : FINAL_ZONE.long, crossT: new Array(N).fill(null), gapT: new Array(N).fill(null), gapUsed: 0,
        run: roster.map((p, i) => {
            const hp = TUNE.hp0 + p.st[1] * TUNE.hpk;
            return {
                i, p, d: -0.55, delay: rng() < TUNE.lateP * (1.4 - p.st[3] / 100) ? 0.3 + rng() * 0.5 : 0, whimAt: 0.2 + rng() * 0.6, nz: mulberry32((seed ^ NOISE_SALT ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0), cA: 1, cB: 1, cT: 0, cP: 0,
                v: 0, lane: gates[i] * TUNE.laneW, hp, hpMax: hp, st: 'gate', stT: 0, stMax: 0, jH: 0, boost: [], used: {}, fin: null, place: 0,
                tired: false, wob: 1, wobT: 0, taunted: false, items: pickItems(rng), itCool: 0, act: null, fire: 0, base: 0, stRate: 0, wasBlocked: false,
                out: false, ov: 0, stopT: null,
                y: 0, k: 1, bend: 0, lv: 0, aim: gates[i] * TUNE.laneW, line: 0, hurry: 0, soon: 0, nat: 0, vf: 0, held: false, jam: false, low: false,   // y 높이, k 굽이에서 실제 거리 배율, lv 옆 빠르기, aim 갈 옆자리, hurry 급히 비킬 옆 빠르기, soon 곧 낼 빠르기, vf 앞 몸에 막히기 전 빠르기, jam 막혀 섰거나 부딪혀 늦어졌다가 다시 빨라지는 중, low 낮은 깡충
                featured: false, ride: null, recover: false, slow: 1, slowT: 0, shoveT: 0, holdT: 0, guardT: 0, took: 0, depth: 0, lost: 0, sv: null, lossS: 0, hitE: null
            };
        })
    };
    for (const r of R.run) { r.line = r.nz() * TUNE.steer.line * TUNE.laneW * R.NL; placeBody(R, r); }
    R.order = R.run.map(r => r.i);
    R.rank = r => R.order.indexOf(r.i);
    R.near = (r, g) => R.run.some(o => o !== r && Math.abs(o.d - r.d) < g);
    R.gapToLead = r => R.run[R.order[0]].d - r.d;
    const n = course.chaos + (rng() < 0.5 ? 1 : 0) - (rng() < 0.25 ? 1 : 0);
    for (let k = 0; k < n; k++) R.sched.push({ f: TUNE.chaos_f[0] + rng() * (CHAOS_END - TUNE.chaos_f[0]), k: CHAOS_KINDS[Math.floor(rng() * CHAOS_KINDS.length)] });
    R.sched.sort((a, b) => a.f - b.f);
    // 단거리: 가벼운 아케이드 기믹만(몸싸움 bump + 고추 부스터 boost + 돌멩이 휘청 stumble 1회). 바위·솔방울·장시간 기절·기술·약 올리기 없음. 위 뽑기는 그대로 둬서 장거리 난수 순서는 안 바뀐다
    if (R.plain) {
        R.sched.length = 0;
        for (const r of R.run) r.items = [];
        const Sh = TUNE.short;
        if (N >= 2) {
            if (rng() < Sh.stumbleP) R.sched.push({ f: Sh.stumbleAt[0] + rng() * (Sh.stumbleAt[1] - Sh.stumbleAt[0]), k: 'stumble' });
            const idx = Math.floor(rng() * N);
            R.run[idx].items.push('boost');
        }
    }
    R.festival = festival.plan(R, mulberry32(seed ^ festival.SALT));
    return R;
}

const emit = (R, e) => { e.t = Math.round(R.t * 1000); R.out.push(e); };
// 상태마다 목표 빠르기(평소의 몇 배). ramp 가 있는 상태는 그 초 안에 줄인다
const kmOf = s => (s === 'jump' ? 1 : s === 'leap' ? TUNE.item.leap.mul : (TUNE.react[s] && TUNE.react[s].km) || 0);
function setSt(R, r, st, t) {
    r.st = st; r.stT = t; r.stMax = t;
    if (st !== 'run') r.act = null;
    const Cf = TUNE.react[st];
    r.stRate = Cf && Cf.ramp ? Math.max(0, r.v - r.base * kmOf(st)) / Cf.ramp : 0;
}
const canHit = r => r.fin == null && r.st === 'run' && !r.featured;

// 아이템 쓰기: 조건이 맞으면 등 뒤에서 꺼낸다(r.act), 꺼낸 뒤 던지기·먹기. 훌쩍 뛰기는 꺼내지 않고 바로 뛴다
function useItem(R, r, dt, ph) {
    const T = TUNE.item, L = R.L;
    if (r.act) {
        const A = r.act; A.t += dt;
        if (A.k === 'throw' && !A.done && A.t >= T.reach + T.wind) { A.done = true; R.proj.push({ from: r.i, j: A.j, t: 0 }); emit(R, { k: 'throw', i: r.i, j: A.j }); }
        if (A.k === 'boost' && !A.done && A.t >= T.reach + 0.15) { A.done = true; r.boost.push({ mul: T.boost.mul, t: T.boost.t }); r.fire = T.boost.t; emit(R, { k: 'boost', i: r.i, dur: T.boost.t }); }
        if (A.t >= T.reach + T.wind + 0.35) r.act = null;
        return;
    }
    const itemFrom = R.plain ? TUNE.short.boostFrom : T.from, itemStop = R.plain ? TUNE.short.boostStop : Math.min(T.to, ITEM_STOP);
    if (R.festival.active || !r.items.length || r.st !== 'run' || r.fin != null || r.d < L * itemFrom || r.d > L * itemStop) return;
    r.itCool -= dt; if (r.itCool > 0) return;
    const k = r.items[0]; let j = -1, ok = false;
    if (k === 'throw') {
        let best = null;
        for (const o of R.run) { const g = o.d - r.d; if (o !== r && canHit(o) && g > T.throw.near * PACE && g < T.throw.far * PACE && Math.abs(o.lane - r.lane) < g * T.throw.side && (!best || g < best.g)) best = { o, g }; }
        if (best) { ok = true; j = best.o.i; }
    } else if (k === 'boost') ok = R.plain ? (ph >= 1 || R.rank(r) >= 1) : (ph === 2 || R.rank(r) >= 3);
    else if (k === 'leap') ok = !!r.wasBlocked;
    if (!ok || R.rng() >= T.rate * dt) return;
    r.items.shift(); r.itCool = T.cool;
    if (k === 'leap') {   // low = 앞 동물을 넘어 내려앉을 만큼 빠르지 않은 낮은 깡충(화면도 낮게 그린다) — 위로 지나가지 못하니 몸 충돌에서는 땅에 있는 것으로 본다
        r.low = !R.run.some(o => o !== r && o.st !== 'gate' && o.d > r.d && Math.abs(o.lane - r.lane) < TUNE.body.w && gapOf(r, o) + 0.9 < (r.v - o.v) * T.leap.t + TUNE.acc * PACE * T.leap.t * T.leap.t / 2);
        setSt(R, r, 'leap', T.leap.t); r.jH = T.leap.h; emit(R, { k: 'leap', i: r.i }); return;
    }
    r.act = { k, t: 0, j, done: false };
    emit(R, { k: 'item', i: r.i, kind: k, j });
}
// 날아가는 솔방울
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
}
function pickVictim(R, pool) {
    const n = R.run.length, w = pool.map(r => (130 - r.p.st[3]) * (1 + TUNE.chaosFront * (n - 1 - R.rank(r)) / Math.max(1, n - 1)));   // 앞선 동물일수록 더 잘 걸린다(chaosFront)
    let s = w.reduce((a, b) => a + b, 0) * R.rng();
    for (let k = 0; k < pool.length; k++) { s -= w[k]; if (s <= 0) return pool[k]; }
    return pool[0];
}
function chaos(R, e) {
    const live = R.run.filter(r => canHit(r) && r.d < R.L * TUNE.chaos_to);
    if (!live.length) return;
    if (e.k === 'trip' || e.k === 'stumble' || e.k === 'dizzy') { const r = pickVictim(R, live); setSt(R, r, e.k, TUNE.loss[e.k]); emit(R, { k: e.k, i: r.i }); return; }
    if (e.k === 'boulder') {   // 선두가 닿을 때 무리 폭 안 아무 줄에나 오도록 굴린다(늘 가운데면 가운데 출발 칸만 자주 맞는다)
        const Rk = TUNE.rock, lead = R.run[R.order[0]], gap = Rk.gap * PACE, rr = Rk.r + Rk.body, ls = live.map(r => r.lane), lo = Math.min(...ls) - rr, mid = lo + R.rng() * (Math.max(...ls) + rr - lo);
        R.boulder = { d: Math.min(R.L - 5 * PACE, lead.d + gap), y: Math.max(-6, mid - Rk.vy * gap / Math.max(lead.v, 1)), vy: Rk.vy, h: 0, vh: 0, hit: {}, seen: {} };
        emit(R, { k: 'boulder', d: Math.round(R.boulder.d * 100) / 100, y: Math.round(R.boulder.y * 100) / 100, vy: Rk.vy, r: Rk.r });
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
        if (!B.seen[r.i]) {
            for (let t = 0; t <= Rk.see; t += 1 / 60) {
                if (hyp(dd + r.v * t, dl + (r.lv - B.vy) * t) < rr) {   // 닿기 조금 전에 한 번: 뛰어넘을지 정한다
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
function placeBody(R, r) { const u = R.u0 + r.d; r.bend = bendAt(u); r.k = C.isCurve(u) ? 1 + (r.lane + 0.8) / C.RA : 1; r.y = r.st === 'leap' && r.low ? 0 : jumpY(r); }
// 앞이 막혔을 때 낼 수 있는 빠르기: 따라가기(follow)는 앞 몸 뒤 여유까지 남은 거리를 정한 초에 걸쳐 줄이는 만큼, 급하면(hard) 제동 거리 안에서 설 수 있는 만큼.
// 비스듬히 닿은 채 옆으로 벗어나는 동안은 그만큼 더 나간다(정확히 등 뒤면 0 — 통과하지 못한다)
function capOf(R, r, hard) {
    const B = TUNE.body, P = hard ? B.stop : B.follow; let v = Infinity;
    for (const o of R.run) {
        if (o.d < r.d || o.d - r.d > 4 || o === r || o.st === 'gate') continue;
        const dl = o.lane - r.lane, side = Math.abs(dl), q = side / B.w; if (q >= 1) continue;
        const x = gapOf(r, o), lv = levelOf(r, o); if (x <= 0 || lv <= 0) continue;
        const w = sideOf(x), slow = o.v < 1, cross = slow && (r.aim - o.lane) * dl > 0;   // cross = 서 있는 앞 몸의 건너편으로 돌아가는 중(뒤에서 거리를 둔다)
        if (hard && slow && x > 0.3 && (cross ? x < B.len + 0.05 : !LYING[o.st] && w + ((o.aim - o.lane) * dl < 0 ? 0.3 : -0.03) > side)) return -B.yield;   // 돌아가려는데 틈에 끼었거나, 막혀 선 앞 몸이 내 쪽으로 빠지려 하면 살짝 물러난다
        let left = x - B.len - P[0], slip = 0;
        if (!cross) {
            left = x - B.len * Math.sqrt(1 - q * q) - P[0] * (1 - q);
            const away = Math.max(0, dl > 0 ? o.lv - r.lv : r.lv - o.lv) + B.slip;
            slip = B.len * B.len / (B.w * B.w) * Math.max(side, w) / x * Math.max(0, away - Math.max(0, w - side) / 0.1 * x / B.len);   // 이미 겹쳤으면 옆으로 풀릴 때까지 앞 몸과 같은 빠르기까지만(나란할수록 덜 막힌다)
        }
        v = Math.min(v, o.v + ((hard ? Math.sqrt(2 * P[1] * Math.max(0, left)) : left / P[1]) + slip) / (lv * r.k));
    }
    return v;
}
// 뒤로 구르는 몸도 뒤 동물을 통과하지 못한다: 남은 거리 안에서 멈춘다
function backCap(R, r) {
    const B = TUNE.body; let v = -Infinity;
    for (const o of R.run) {
        if (o.d > r.d || r.d - o.d > 4 || o === r || o.st === 'gate') continue;
        const q = Math.abs(o.lane - r.lane) / B.w; if (q >= 1 || levelOf(r, o) <= 0) continue;
        v = Math.max(v, -Math.sqrt(2 * B.stop[1] * Math.max(0, gapOf(o, r) - B.len * Math.sqrt(1 - q * q) - B.stop[0])) / 2);
    }
    return v;
}
// 갈 옆자리(r.aim) 고르기: 앞이 막히면 가까운 빈 쪽(안·바깥)으로 비켜 앞지르고, 안 막히면 안쪽으로 천천히 붙는다. 모두 같은 순간의 자리만 보고 정해 순번과 무관하다
function steer(R, r) {
    const B = TUNE.body, S = TUNE.steer, need = B.w + S.gap, top = TUNE.laneW * R.NL, up = r.st === 'leap' && !r.low ? r.stT : 0, see = [];
    let lo = 0, hi = top, stuck = 0, tMin = 9;
    for (const o of R.run) {
        if (o === r || o.st === 'gate') continue;
        const x = gapOf(r, o) - up * (r.v - o.soon) * r.k; if (x < -S.back || x > S.far) continue;   // 떠 있으면 내려앉을 때 자리로 본다
        const y = o.lane + o.lv * 0.2, dl = o.lane - r.lane, stop = o.soon < o.base * 0.6;
        if (!up && Math.abs(x) < B.len + 0.15 && Math.abs(dl) > B.w * 0.8 && !(stop && x > 0.3)) { if (dl > 0) hi = Math.min(hi, o.lane - B.w - 0.02); else lo = Math.max(lo, o.lane + B.w + 0.02); continue; }   // 나란한 몸은 벽
        const c = (r.nat - o.soon) * r.k, t = x > 0 ? Math.max(0, x - B.len) / Math.max(c, 0.05) : 9, u = x > 0 || up ? clamp(1 - t / S.see, 0, 1) : 0;
        see.push({ x, y, t, w: up && Math.abs(x) < B.len + 0.3 ? 4 : u * 2 * (stop ? S.stop : 1) });
        if (Math.abs(y - r.lane) < need && u > 0) { stuck = Math.max(stuck, u); tMin = Math.min(tMin, t); }
    }
    if (lo > hi) lo = hi = (lo + hi) / 2;
    r.hurry = 0;
    if (!stuck && !up) {   // 앞이 비었다: 제 줄로(안팎 어느 쪽이든 — 출발 칸이 끝까지 남으면 난간 칸이 덜 밀리고 바위도 덜 맞아 유리하다) — 끼어들 자리가 있을 때만
        const g = clamp(clamp(r.line, r.lane - 1, r.lane + 1), lo, hi);
        r.aim = !see.some(o => Math.abs(o.y - g) < need && (o.x > 0 ? o.x < 2.6 || o.t < 2.5 : o.x > -1.7)) ? g : clamp(Math.abs(r.aim - r.lane) < 0.2 ? r.aim : r.lane, lo, hi);
        return;
    }
    const cost = g => {
        let c = 0.5 * Math.abs(g - r.lane) + 0.1 * g + (Math.abs(g - r.aim) > 0.3 ? 0.15 : 0) + 1.5 * Math.max(0, Math.abs(g - r.lane) / 2.2 - tMin) + (g < lo || g > hi ? 3 + 2 * Math.max(lo - g, g - hi) : 0);
        for (const o of see) { const h = Math.abs(o.y - g); if (h < need - 0.01) c += o.w * (1 - 0.4 * h / need) + (o.x < 0 ? 0.3 : 0); }
        return c;
    };
    let best = clamp(r.aim, 0, top), m = cost(best);
    const tryAt = g => { if (g < 0 || g > top) return; const c = cost(g); if (c < m - 1e-9) { m = c; best = g; } };
    tryAt(r.lane); for (const o of see) { tryAt(o.y - need); tryAt(o.y + need); } tryAt(lo); tryAt(hi);
    r.aim = best; r.hurry = tMin < 9 ? Math.abs(best - r.lane) / Math.max(tMin - 0.1, 0.15) : 0;
}
// 옆으로 움직이기: 갈 자리까지 빠르기·가속 한도 안에서 부드럽게. 밀리는 중(holdT)·몸을 못 가누는 상태면 미끄러지다 선다
function slide(R, r, dt) {
    if (r.ride === 0) { r.lv = 0; return; }
    const S = TUNE.steer, top = TUNE.laneW * R.NL, P = R.press && R.press.i === r.i ? R.press : null;
    let to = 0, A = S.acc;
    if (r.holdT <= 0 && (r.st === 'run' || r.st === 'leap' || (r.st === 'out' && r.v > 1))) {
        const Bp = TUNE.bump.press, aim = P ? R.run[P.j].lane : r.aim, e = aim - r.lane, v0 = r.hurry || P ? S.v * (1 + r.p.st[3] / 100) : S.drift, V = P ? Bp.v : clamp(r.hurry * 1.15, v0, Math.max(v0, S.fast[0]));
        to = Math.sign(e) * Math.min(V, 4 * Math.abs(e)); A = P ? Bp.acc : clamp(S.acc * (V / v0) * (V / v0), S.acc, S.fast[1]);
    }
    r.lv += clamp(to - r.lv, -A * dt, A * dt); r.lane += r.lv * dt;
    if (r.lane < 0 || r.lane > top) { r.lane = clamp(r.lane, 0, top); r.lv = 0; }
}
// 옆(s = ±1)으로 밀리면 갈 수 있는 m — 난간·옆 동물까지. 옆 동물이 또 밀릴 수 있으면 그 자리까지(n = 이어 밀릴 깊이)
function roomOf(R, r, s, n) {
    let m = s > 0 ? TUNE.laneW * R.NL - r.lane : r.lane;
    for (const o of R.run) {
        if (o === r || o.st === 'gate' || (o.lane - r.lane) * s <= 0) continue;
        const w = sideOf(gapOf(r, o)) * levelOf(r, o); if (w > 0) m = Math.min(m, Math.abs(o.lane - r.lane) - w + (n && canHit(o) && o.guardT <= 0 ? roomOf(R, o, s, n - 1) : 0));
    }
    return m;
}
// 자리 다툼: 나란히 달리는 둘 가운데 하나가 옆 동물 쪽으로 붙어 들이민다(누가·언제는 시드 — 후보를 다 모아 고르게 뽑아 순번과 무관)
function pressStep(R, dt) {
    const B = TUNE.bump, G = B.press, P = R.press;
    if (P) {
        const a = R.run[P.i], b = R.run[P.j]; P.t -= dt;
        if (P.t <= 0 || !canHit(a) || !canHit(b) || a.holdT > 0 || Math.abs(gapOf(a, b)) > B.flank + 0.2) R.press = null;
        return;
    }
    const bumpMost = R.plain ? TUNE.short.bumpMost : B.most;
    if (R.t - R.bumpT < B.calm || R.bumps >= bumpMost || R.brng() >= G.p * dt * Math.min(3, (R.t - R.bumpT) / 3)) return;
    const N = R.run.length, end = R.L * (1 - R.zone) - 4 * PACE, C2 = [];
    for (const a of R.run) for (const b of R.run) {
        if (a === b || !canHit(a) || !canHit(b) || a.act || a.holdT > 0 || b.guardT > 0 || b.holdT > 0 || Math.min(a.d, b.d) < R.L * B.from || Math.max(a.d, b.d) > end) continue;
        const dl = Math.abs(a.lane - b.lane), k = Math.min(a.i, b.i) * N + Math.max(a.i, b.i);
        if (dl > TUNE.body.w + G.gap || Math.abs(gapOf(a, b)) > G.d || Math.abs(a.v - b.v) > 1 || R.t - R.pairT[k] < B.pair || roomOf(R, b, b.lane > a.lane ? 1 : -1, B.chain - 1) < B.room) continue;
        if (R.run.some(o => o !== a && o !== b && o.st !== 'gate' && (o.lane - a.lane) * (o.lane - b.lane) < 0 && Math.abs(gapOf(a, o)) < TUNE.body.len)) continue;   // 사이에 낀 동물이 없을 때만
        C2.push([a.i, b.i]);
    }
    if (C2.length) { const c = C2[Math.floor(R.brng() * C2.length)]; R.press = { i: c[0], j: c[1], t: G.t }; }
}
// 몸 충돌: 맞닿은 둘을 찾아 세게 다가왔으면 부딪힘(bumpAt), 그다음 겹친 만큼 옆으로 푼다(반씩 — 난간에 막힌 쪽은 상대가 더, 난간에 낀 때만 누운 몸도 비킨다). 앞뒤 거리 d 는 건드리지 않는다
function touchStep(R, dt) {
    const B = TUNE.body, top = TUNE.laneW * R.NL, on = [], lim = B.push * dt;
    for (let m = 0; m < R.order.length; m++) for (let n = m + 1; n < R.order.length; n++) {
        const a = R.run[R.order[m]], b = R.run[R.order[n]]; if (a.st === 'gate' || b.st === 'gate' || a.d - b.d > 1.2 || b.d - a.d > 1.2) continue;
        const x = gapOf(a, b), w = sideOf(x) * levelOf(a, b); if (w <= 0) continue;
        on.push({ a, b, x, w, sg: b.lane > a.lane ? 1 : b.lane < a.lane ? -1 : R.brng() < 0.5 ? 1 : -1 });
    }
    for (const p of on) hitAt(R, p);
    for (const p of on) {   // 맞닿아 다가오던 옆 빠르기는 둘이 나눈다(튕기지도 떨지도 않게)
        const { a, b, sg } = p; if (p.w < sg * (b.lane - a.lane) - 0.005 || sg * (a.lv - b.lv) <= 0) continue;
        a.lv = b.lv = LYING[a.st] || LYING[b.st] ? 0 : (a.lv + b.lv) / 2;
    }
    for (let q = 0; q < 6; q++) {
        let left = 0;
        for (const p of on) {
            const { a, b, sg } = p, ov = Math.min(lim * 2, p.w - sg * (b.lane - a.lane)); if (ov <= 1e-4) continue;
            const la = LYING[a.st], lb = LYING[b.st], ra = sg > 0 ? a.lane : top - a.lane, rb = sg > 0 ? top - b.lane : b.lane;   // 난간까지 남은 자리
            const share = la && !lb ? 0 : lb && !la ? ov : ov / 2;
            const gb = Math.min(ov - Math.min(share, ra), rb);
            const ga = Math.min(ov - gb, ra);   // b 가 난간에 막혔다면 쓰러진 a 도 남은 만큼 비켜 겹치지 않는다
            a.lane -= sg * ga; b.lane += sg * gb; left = 1;
        }
        if (!left) break;
    }
    if (R.n % SAMPLE_EVERY === 0) { for (const h of R.hits) bumpAt(R, h); R.hits.length = 0; }   // 튕기는 것은 기록하는 걸음에 — 화면도 맞닿은 자리에서 튕긴다(기록 사이에 튕기면 맞기 전부터 밀려 보인다)
}
// 부딪힘 ①: 달리는 둘의 옆구리가 맞닿은 걸음에 다가오던 빠르기가 문턱을 넘으면 적어 둔다
function hitAt(R, p) {
    const B = TUNE.bump, { a, b, x, sg } = p;
    if (p.w < sg * (b.lane - a.lane) - 0.005 || Math.abs(x) > B.flank || !canHit(a) || !canHit(b) || a.v < a.base * B.slowest || b.v < b.base * B.slowest || R.hits.some(h => h.a === a && h.b === b)) return;
    const come = sg * (a.lv - b.lv), run = x > 0 ? a.vf - b.vf : b.vf - a.vf, rear = come < B.min && run > B.rear && Math.abs(x) > 0.25;   // 옆으로 다가오는 빠르기, 뒤 동물이 앞 동물보다 빠른 만큼
    if (come < B.min && !rear) return;
    R.hits.push({ a, b, sg, rear, hit: rear ? run : come, into: rear ? (x > 0 ? B.rearUp : -B.rearUp) : B.side * sg * (a.lv + b.lv) });   // into + 면 a 가 파고들었다
}
// 부딪힘 ②: 빠르기·파고듦·부스터·뒤에서 들이받음 + 시드 난수로 한쪽이 옆으로 튕기고 늦어진다
function bumpAt(R, h) {
    const B = TUNE.bump, { a, b, sg, rear, into } = h, N = R.run.length, k = Math.min(a.i, b.i) * N + Math.max(a.i, b.i), rng = R.brng;
    const bumpMost = R.plain ? TUNE.short.bumpMost : B.most;
    if (!canHit(a) || !canHit(b) || Math.min(a.d, b.d) < R.L * B.from || Math.max(a.d, b.d) > R.L * (1 - R.zone) || R.t - R.pairT[k] < B.pair || R.bumps >= bumpMost) return;
    // 마지막 기록 사이에 맞닿았다가 벌어졌으면 화면에서 떨어진 채 뒤늦게 튕기지 않는다.
    if (Math.abs(a.lane - b.lane) > sideOf(gapOf(a, b)) + B.contact) return;
    const e = (B.k * (a.v - b.v) + into + B.even * (a.took - b.took) + (a.fire > 0 ? B.fire : 0) - (b.fire > 0 ? B.fire : 0)) / 2;
    let aWins = rng() < 0.5 + 0.5 * e / Math.sqrt(1 + e * e); const u = rng(), j = rng();
    const pushed = a.shoveT > 0 && sg * a.lv > 0 ? a : b.shoveT > 0 && sg * b.lv < 0 ? b : null, deep = pushed ? pushed.depth : 0, room = r => r.guardT <= 0 && roomOf(R, r, r === b ? sg : -sg, B.chain - 1 - deep) >= B.room;
    if (pushed) aWins = pushed === a; else if (!room(aWins ? b : a)) aWins = !aWins;   // 밀려온 몸은 그대로 옆 동물을 민다
    const win = aWins ? a : b, r = aWins ? b : a, depth = deep + 1, s = clamp((h.hit + Math.abs(a.v - b.v) * 0.5) / 3, 0, 1);
    if (depth > B.chain || !room(r) || r.lost + B.light.loss > B.cap) return;
    const hard = !R.plain && depth === 1 && R.hard < B.hard.max && r.lost + B.hard.loss <= B.cap && u < B.hard.p[0] + B.hard.p[1] * s, H = hard ? B.hard : B.light, dir = aWins ? sg : -sg;
    const ev = { k: 'bump', i: r.i, j: win.i, p: hard ? 2 : 1, s: dir, rear: rear ? 1 : 0, loss: 0 };
    R.pairT[k] = R.bumpT = R.t; R.bumps++; if (R.press && (R.press.i === r.i || R.press.i === win.i)) R.press = null;
    r.took++; r.guardT = B.guard; r.holdT = B.hold; r.depth = depth; r.hitE = ev; r.sv = r.v; r.lossS = 0;
    r.lv = dir * (hard ? H.v : H.v[0] + (H.v[1] - H.v[0]) * (0.5 * s + 0.5 * j)) * (depth > 1 ? B.less : 1); r.shoveT = 0.35; r.v *= 1 - H.cut;
    win.lv = pushed ? win.lv * 0.7 : -dir * B.push.back; win.holdT = Math.max(win.holdT, 0.3); win.slow = Math.min(win.slow, B.push.mul); win.slowT = Math.max(win.slowT, B.push.t);
    if (hard) { R.hard++; setSt(R, r, 'stumble', B.hard.t); }
    else { r.slow = B.light.mul[1] - (B.light.mul[1] - B.light.mul[0]) * (0.5 * s + 0.5 * j); r.slowT = B.light.t; }
    emit(R, ev);
}
// 결승 뒤 멈춤(산삼 화면 쪽 runout 을 계산으로): 결승 전이면 그 빠르기 그대로 결승까지, 넘으면 서서히 늦춰 선다
function startOut(R, r) { r.out = true; r.st = 'out'; r.ov = Math.max(r.v, r.d < R.L ? TUNE.stop.minV * PACE : 0); r.act = null; }
function runoutStep(R, r, dt) {
    const Sx = TUNE.stop;
    if (r.stopT != null) return;
    if (r.d >= R.L) r.ov = Math.max(0, r.ov - Sx.dec * PACE * dt);
    r.vf = r.v = r.ov = Math.max(0, Math.min(r.ov, capOf(R, r)));
    if (r.d >= R.L && r.ov < Sx.stopV) { r.ov = 0; r.v = r.lv = 0; r.stopT = R.t; r.st = 'stop'; }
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
    festival.advance(R, emit, setSt);
    while (R.sched.length && lead.d / L >= R.sched[0].f) {
        if (R.festival.active) break;
        const e = R.sched.shift();
        if (lead.d < L * CHAOS_END) chaos(R, e);
    }
    // 결승 간격 맞추기(한 번 계산 안에서 — 사용자 2026-12-22 "화면 = 결과"): 제 빠르기(nat — 보정 전, 막혀 있으면 지금 빠르기)로 결승선에 닿을 예상 시각 순으로
    // 늘어놓고 바로 앞 동물보다 want 초 이상 늦게 닿도록 목표 시각(R.gapT)을 정한다 — 빠른 뒤 동물은 앞지르게 두고 느린 쪽이 비켜 준다.
    // 마지막 구간에 든 동물만 그 시각에 맞춰 달린다. 그래도 모자라면 simulate 가 결승 앞 휘청·넘어짐을 넣는다
    R.gapT.fill(null);
    if (lead.d > L * (1 - R.zone) - 2 * PACE) {
        const want = FINISH_GAP_MIN + GAP_FIX.margin, es = R.run.map(r => ({ r, e: r.fin != null ? r.fin : R.t + Math.max(0, L - r.d) / Math.max(r.held ? r.v : r.nat || r.v, 1) }));
        es.sort((a, b) => a.e - b.e || a.r.i - b.r.i);
        let prev = -Infinity;
        for (const x of es) {
            const T = x.r.fin != null ? x.e : Math.max(x.e, prev + want);
            if (x.r.fin == null && x.r.d > L * (1 - R.zone) && T > x.e) R.gapT[x.r.i] = T;
            prev = T;
        }
    }
    const crossed = [];
    let mid = 0, live = 0;
    for (const r of R.run) if (r.fin == null && r.st !== 'gate') { mid += r.d; live++; }
    mid = live ? mid / live : 0;
    for (const r of R.run) {
        r.guardT -= dt; r.holdT -= dt; r.shoveT -= dt; if (r.slowT > 0) { r.slowT -= dt; if (r.slowT <= 0) r.slow = 1; }
        r.soon = r.out ? r.ov : r.st === 'run' || r.st === 'jump' || r.st === 'leap' ? (R.proj.length && R.proj.some(q => q.j === r.i) ? 0 : r.v) : r.st === 'tumble' && r.stRate > 0 ? -TUNE.item.throw.back : r.base * kmOf(r.st);   // 곧 멈출 몸(넘어진·솔방울이 날아드는)은 뒤 동물이 미리 보고 돌아간다
    }
    if (R.n++ % TUNE.steer.every === 0) for (const r of R.run) if (r.st === 'run' || r.st === 'leap' || r.st === 'out') steer(R, r);
    pressStep(R, dt);
    const d0 = R.run.map(r => r.d);
    for (const i of R.order) {   // 앞선 동물부터 — 앞이 막혔는지는 앞 동물이 이번에 낼 빠르기로 본다
        const r = R.run[i], p = r.p, base = (TUNE.v0 + p.st[0] * TUNE.vk) * R.course.v * PACE;
        r.base = base;
        if (r.out) { runoutStep(R, r, dt); continue; }
        if (r.st === 'gate') { if (R.t < r.delay) { r.v = 0; continue; } r.st = 'run'; if (r.delay) emit(R, { k: 'late', i: r.i }); }
        const ph = r.d < L * TUNE.phase[0] ? 0 : r.d < L * TUNE.phase[1] ? 1 : 2;
        const Cd = TUNE.cond, Bd = TUNE.band;
        r.cT += dt; if (r.cT >= r.cP) { r.cA = r.cB; r.cB = 1 + (r.nz() * 2 - 1) * Cd.amp; r.cT = 0; r.cP = Cd.per[0] + r.nz() * (Cd.per[1] - Cd.per[0]); }
        const cu = r.cT / r.cP, cond = r.cA + (r.cB - r.cA) * cu * cu * (3 - 2 * cu);
        const fz = Math.max(0, Math.min(1, (L - r.d) / (L * Bd.fade))), bg = Math.max(-1, Math.min(1, (r.d - mid) / Bd.gap)), band = r.fin == null && !R.plain ? 1 - bg * (bg > 0 ? Bd.down : Bd.up) * (Bd.end + (1 - Bd.end) * fz) : 1; r.band = band;
        let tgt = base * cond * band * TUNE.style[p.style][ph];
        if (r.d > L * (1 - TUNE.spurt)) tgt *= TUNE.spurtMul + p.st[2] * TUNE.gutsSpurt;
        r.wobT -= dt; if (r.wobT <= 0) { r.wobT = 0.8 + r.nz(); r.wob = 1 + (r.nz() * 2 - 1) * TUNE.wobble; }
        tgt *= r.wob;
        // 결승 간격 보정: 그래도 붙으면 결승선 앞에서 넘어지거나 휘청한다(속도 맞추기는 아래 — 다른 배율을 다 곱한 뒤)
        const inZone = r.fin == null && r.d > L * (1 - R.zone);
        if (inZone && R.adj.trip[r.i] != null && !r.endTrip && r.st === 'run' && r.d >= R.adj.trip[r.i]) {
            const k = R.adj.fall[r.i]; r.endTrip = true; setSt(R, r, k, TUNE.loss[k]); emit(R, { k, i: r.i, end: 1 });
        }
        if (r.hp <= 0) { tgt *= TUNE.tired + p.st[2] * TUNE.gutsTired; if (!r.tired && r.fin == null) { r.tired = true; if (R.rank(r) < 3) emit(R, { k: 'tired', i: r.i }); } }
        if (r.d > L * (1 - TUNE.spurt)) { for (const o of R.run) if (o !== r && Math.abs(o.d - r.d) < TUNE.duelGap * PACE && o.fin == null && r.fin == null) { tgt *= 1 + p.st[2] * TUNE.duelMul; break; } }
        // 기술
        const s = p.skill;
        if (s && !R.plain && !R.festival.active && !r.used[s.id] && r.fin == null && r.st === 'run' && SKILLS[s.id].when(r, R)) {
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
        if (p.cocky && !R.plain && !r.featured && !r.taunted && r.st === 'run' && r.fin == null && ph === 2 && R.rank(r) === 0) {
            const sec = R.run[R.order[1]];
            if (sec && r.d - sec.d > TUNE.tauntGap * PACE && rng() < TUNE.tauntP * dt) { r.taunted = true; setSt(R, r, 'taunt', TUNE.loss.taunt); emit(R, { k: 'taunt', i: r.i }); }
        }
        // 마지막 구간: 결승선에 닿을 시각을 R.gapT 에 맞춘다 — 남은 거리 ÷ 남은 시간(제 빠르기의 mulMin~mulMax 안)
        r.nat = tgt;
        if (inZone && R.gapT[r.i] != null) { tgt = Math.max(tgt * GAP_FIX.mulMin, Math.min(tgt * GAP_FIX.mulMax, (L - r.d) / Math.max(0.05, R.gapT[r.i] - R.t))); R.gapUsed = 1; }
        let free = tgt;   // 안 밀렸다면 냈을 빠르기(잃은 시간 재기)
        if (r.slowT > 0) tgt *= r.slow;
        if (r.st !== 'run') {
            r.stT -= dt;
            tgt = r.st === 'jump' ? r.v : base * kmOf(r.st);
            if (r.st === 'tumble' && r.stRate > 0) tgt = -TUNE.item.throw.back;
            if (r.stT <= 0) r.st = 'run';
        }
        if (r.fin != null) tgt = Math.min(tgt, TUNE.cool);
        if (r.ride != null) tgt = base * r.ride;
        // 막힘: 앞 몸 뒤에 붙으면 그 빠르기에 맞춘다(옆으로 비켜 앞지르기는 steer). wasBlocked = 바로 앞 같은 줄에 누가 있다(뛰어넘기·결승 예상)
        r.held = false;
        if (r.st === 'run') { const c = capOf(R, r); r.held = c < tgt; tgt = Math.min(tgt, Math.max(0, c)); free = Math.min(free, Math.max(0, c)); }
        r.wasBlocked = r.st === 'run' && R.run.some(o => o !== r && !o.out && o.d > r.d && o.d - r.d < TUNE.block * PACE && Math.abs(o.lane - r.lane) < 0.75);
        const dec = r.st !== 'run' && r.stRate > 0 ? r.stRate : (r.fin != null && r.st === 'run' ? TUNE.runout : TUNE.dec) * PACE;
        if (r.st !== 'run' || r.v > base * 0.9) r.jam = false; else if (r.sv != null && r.lossS > TUNE.bump.rest[r.hitE.p - 1]) r.jam = true;
        const response = r.ride === 0 ? festival.BRAKE :
            r.recover && (r.ride != null || r.st === 'run') ? festival.RECOVERY : 1;
        r.v += Math.max(-dec * response * dt, Math.min((r.jam ? TUNE.body.again : response) * TUNE.acc * PACE * dt, tgt - r.v));
        r.vf = r.v;
        if (r.v > 0 || r.st === 'run') { const c = capOf(R, r, true); if (r.v > c + 0.5) r.jam = true; if (r.v > c) r.v = Math.max(c, r.v - 2 * TUNE.body.stop[1] * dt, c < 0 && r.st === 'run' && r.ride !== 0 ? -TUNE.body.yield : 0); }   // 조준 중에는 제자리에서 멈추고 뒷걸음질하지 않는다
        if (r.v < 0) { const c = backCap(R, r); if (r.v < c) { r.v = c; r.stRate = 0; } }   // 뒤 몸에 막히면 구르기도 거기서 끝난다
        if (r.st === 'tumble' && r.stRate > 0 && r.v <= -TUNE.item.throw.back + 0.01) r.stRate = 0;
        if (r.sv != null) {   // 잃은 시간: 안 밀렸을 때의 빠르기(sv)와 지금 빠르기의 차이를 모은다(사건 loss ms — 상한·화면 확인용)
            r.sv += Math.max(-TUNE.dec * PACE * dt, Math.min(TUNE.acc * PACE * dt, free - r.sv));
            const x = Math.max(0, r.sv - r.v) * dt / base; r.lost += x; r.lossS += x; r.hitE.loss = Math.round(r.lossS * 1000);
            if ((r.st !== 'run' && r.st !== 'stumble') || (r.slowT <= 0 && r.st === 'run' && r.sv - r.v < 0.05)) r.sv = null;
        }
    }
    for (const r of R.run) {
        if (r.st === 'gate') continue;
        r.d += r.v * dt; slide(R, r, dt); placeBody(R, r);
    }
    touchStep(R, dt);
    for (const r of R.run) {
        if (r.out || r.st === 'gate') continue;
        const base = r.base, band = r.band;
        if (r.fin == null) {
            const x = Math.max(0, r.v) / (base * band);   // 따라붙는 몫은 체력을 더 쓰지 않는다
            r.hp -= TUNE.drain * R.course.drain * x * x * x * dt;
            if (r.d >= L && d0[r.i] < L) crossed.push({ r, ft: R.t - dt * (r.d - L) / Math.max(r.d - d0[r.i], 1e-6) });
        }
        // 늦게 매겨진 주자는 달리기로 돌아오면 멈추는 움직임으로 넘긴다
        if (r.fin != null && !r.out && r.st === 'run') startOut(R, r);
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
        if (r.st === 'run') startOut(R, r);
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
        photo: R.photo ? 1 : 0, gapUsed: R.gapUsed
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
 * 한 판 전체 계산 — 계산 → 이웃 결승 간격 확인 → 보정 → 다시 계산(같은 시드 = 같은 결과).
 * 속도 맞추기는 한 번 계산 안에서 한다(stepRace 의 R.gapT — 마지막 구간에서 결승 예상 시각이 붙은 동물을 mulMin~mulMax 안에서 늦추거나 당긴다).
 * 그래도 최소 간격보다 붙은 쌍이 있으면 그 둘 중 하나(시드로 고름)가 결승선 앞에서 휘청(두 번째면 넘어짐)하게 하고 다시 계산한다.
 * fix = { speed: 속도 보정을 쓴 판 1/0, trip: 넘어진 동물 수, iter: 다시 계산 수, gap: 최소 간격(초) }
 */
function simulate(players, seed, mode) {
    const N = Math.max(1, Math.min(MAX_PLAYERS, players.length));
    const gates = Array.from({ length: N }, (_, i) => (players[i] && Number.isInteger(players[i].gate) ? players[i].gate : i));   // 출발 칸(없으면 순번)
    const adj = { trip: new Array(N).fill(null), fall: new Array(N).fill(null) };
    const pick = mulberry32((seed ^ 0x51f15e) >>> 0);   // 누가 넘어질지 — 시드에서
    const fix = { speed: 0, trip: 0, iter: 0, gap: 0 };
    let tl = runOnce(N, seed, mode, adj, gates);
    for (; fix.iter < GAP_FIX.maxIter; fix.iter++) {
        const t = tightest(tl);
        if (!t || t.g >= FINISH_GAP_MIN) break;
        // 속도 맞추기로 모자랐다: 붙은 둘 중 하나(시드로 고름)가 결승선 앞에서 휘청 — 이미 휘청했으면 넘어진다. 이미 넘어졌으면 앞 동물이, 둘 다 넘어졌으면 앞 동물이 결승선에 더 다가가서 넘어진다(조금 먼저 들어온다 — 전에는 같은 계산만 되풀이해 1000판에 6판이 붙은 채 끝났다)
        let j = adj.trip[t.a] == null && pick() < 0.5 ? t.a : t.b; if (adj.fall[j] === 'trip') j = t.a;
        if (adj.fall[j] === 'trip') adj.trip[j] = Math.min(tl.L - 2, adj.trip[j] + 1.5);
        else { adj.trip[j] = tl.L - GAP_FIX.tripBefore; adj.fall[j] = adj.fall[j] ? 'trip' : 'stumble'; }
        tl = runOnce(N, seed, mode, adj, gates);
    }
    const t = tightest(tl);
    fix.gap = t ? Math.round(t.g * 1000) / 1000 : 0;
    fix.speed = tl.gapUsed; delete tl.gapUsed;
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
