// 데리스(derby) 결정론 시뮬레이션 — 순수 모듈(소켓/DB 없음). docs/goal/deguri-race-3d.md §In-scope 1.
// 서버가 시드 PRNG + 고정 스텝으로 한 판 전체를 미리 계산하고, 클라(js/derby-3d.js)는 타임라인을 재생만 한다.
// 산삼 경주 모델(속도·체력·작전·막판 스퍼트·레인 바꾸기·막힘)을 오벌 주로(js/derby-course.js)로 옮겼다.
// 공정성: 능력치는 판마다 시드에서 뽑는다. 동물 종류·주인 이름은 읽지 않는다(인원수만 쓴다).
'use strict';

const C = require('../js/derby-course');

// ─── 시간축 ───
const DT = 1 / 20;                // 내부 스텝 초
const SAMPLE_EVERY = 2;           // 스텝 2번마다 기록 = 100ms
const SAMPLE_MS = 100;
const MAX_PLAYERS = 12;
const SEED_SALT = 0x2c1b3c6d;     // 경기 rng = mulberry32(seed ^ SEED_SALT)

// ─── 달리기 ───
const BASE_SPEED = 4.75;          // m/s — 130m 가 25~35초
const SPEED_PER_STAT = 0.006;     // 속도 능력치 1당 기본 속도 차
const ACCEL = 1.6;                // 목표 속도로 다가가는 비율(/s)
const STAMINA_DRAIN = 2.7;        // 체력 소모/s (v/base)^3 배
const TIRED_MUL = 0.86;           // 체력이 바닥나면 목표 속도 배율
const SPURT_FROM = 0.78;          // 막판 스퍼트 시작(진행률) — 마지막 22%
const STYLES = [                  // 작전별 [초반, 중반, 막판] 배율 — 진행률 0~0.3 / 0.3~0.78 / 0.78~
    [1.045, 1.0, 0.99],           // 선행
    [1.0, 1.012, 1.02],           // 선입
    [0.97, 1.0, 1.05]             // 추입
];
const WALK_SPEED = 1.2;           // 결승 뒤 걷는 속도
const RUNOUT_S = 2.5;             // 마지막 결승 뒤 더 계산하는 시간
const END_WAIT_S = 6;             // 1등 결승 뒤 이만큼 지나면 남은 동물을 결승선으로 끌어온다
const END_PULL_S = 3;             // 끌어오기: 그 뒤 이 시간 안에 전원 결승

// ─── 레인 ───
const LANE_W = C.LANE_W;
const LANE_MAX = (C.MAX_LANES - 1) * LANE_W;
const LANE_SPEED = 1.0;           // 옆으로 움직이는 속도 m/s
const BLOCK_DIST = 1.5;           // 같은 레인 바로 앞 이 거리 안이면 막힘
const SAME_LANE = LANE_W * 0.8;   // 이만큼 가까우면 같은 레인
const THINK_S = 0.5;              // 레인 판단 주기

// ─── 부스터 ───
const BOOST_MUL = 1.3;
const BOOST_MIN_MS = 1500, BOOST_MAX_MS = 2000;
const BOOST_FROM = 0.05, BOOST_TO = 0.97;
const BOOST_BONUS_AT = 0.6;       // 이 진행률에서 뒤쪽 절반이면 한 번 더 받을 기회
const BOOST_BONUS_P = 0.6;

// ─── 물풍선 ───
const THROW_FROM = 0.15, THROW_TO = 0.95;
const THROW_MIN = 1.5, THROW_MAX = 8;    // 앞 거리 m
const THROW_LANE = 2.5;                  // 레인 거리 m
const THROW_RATE = 0.55;                 // 조건이 맞을 때 초당 던질 확률
const THROW_COOLDOWN_S = 2.5;
const FLY_MS = 450;
const SPLASH_MS = 1200;
const SPLASH_MUL = 0.55;
const DODGE_BASE = 0.1, DODGE_PER_WIT = 0.004;
const HOP_MS = 420, HOP_H = 0.5;

// ─── 결정론 시드 PRNG (데구리·둥둥라이더와 같은 함수) ───
function mulberry32(seed) {
    return function () {
        let t = (seed += 0x6D2B79F5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const r3 = v => Math.round(v * 1000) / 1000;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * 한 판 전체 계산.
 * @param players 참가자 배열 — 길이만 쓴다(동물·이름은 결과에 영향 없음)
 * @param seed    서버 시드(정수)
 * @returns { durationMs, sampleMs, frames[k][i]=[d,lane,y], events, finishOrder, laneCount }
 */
function simulate(players, seed, opts) {   // eslint-disable-line no-unused-vars
    const N = Math.max(1, Math.min(MAX_PLAYERS, players.length));
    const rng = mulberry32((seed ^ SEED_SALT) >>> 0);
    const stat = () => 40 + rng() * 40;

    // 숨은 능력치·작전·컨디션 — 참가자 순서대로 뽑는다
    const R = [];
    for (let i = 0; i < N; i++) {
        const spd = stat(), sta = stat(), guts = stat(), wit = stat();
        const style = Math.floor(rng() * STYLES.length);
        const cond = 0.97 + rng() * 0.06;
        const nBoost = 1 + (rng() < 0.35 ? 1 : 0);
        const boostAt = [];
        for (let k = 0; k < nBoost; k++) boostAt.push(0.08 + rng() * 0.82);
        boostAt.sort((a, b) => a - b);
        R.push({
            i, spd, sta, guts, wit, style, cond,
            base: BASE_SPEED + (spd - 60) * SPEED_PER_STAT,
            energy: 60 + sta * 0.5,
            balloons: rng() < 0.45 ? 2 : 1,
            boostAt, boostsUsed: 0, bonusChecked: false,
            d: 0, v: 0, lane: i * LANE_W, tl: i * LANE_W,
            think: rng() * THINK_S,
            boostEnd: -1, splashEnd: -1, hopStart: -1,
            lastThrow: -1e9, finishT: null
        });
    }

    const events = [];
    const frames = [];
    const finishOrder = [];
    const flying = [];   // { land, i, j }
    let step = 0, firstFinishT = null, lastFinishT = null;

    const laneFree = (me, cand) => {
        if (cand < 0 || cand > LANE_MAX) return false;
        for (const o of R) {
            if (o === me || o.finishT != null) continue;
            const dd = o.d - me.d;
            if (dd > -1.0 && dd < 2.5 && Math.abs(o.lane - cand) < SAME_LANE) return false;
        }
        return true;
    };
    const rankOf = me => R.reduce((n, o) => n + (o.d > me.d ? 1 : 0), 0);

    for (;;) {
        const t = step * DT;
        const tMs = Math.round(t * 1000);

        // 기록 — 100ms 마다
        if (step % SAMPLE_EVERY === 0) {
            frames.push(R.map(r => {
                let y = 0;
                if (r.hopStart >= 0) {
                    const k = (t - r.hopStart) * 1000 / HOP_MS;
                    if (k >= 0 && k <= 1) y = HOP_H * Math.sin(Math.PI * k);
                }
                return [r3(r.d), r3(r.lane), r3(y)];
            }));
            if (lastFinishT != null && t >= lastFinishT + RUNOUT_S) break;
        }

        // 날아간 물풍선 착지 — 착지 시각 순서대로
        for (let k = 0; k < flying.length;) {
            const f = flying[k];
            if (f.land > t + 1e-9) { k++; continue; }
            flying.splice(k, 1);
            const tg = R[f.j];
            const landMs = Math.round(f.land * 1000);
            if (rng() < DODGE_BASE + tg.wit * DODGE_PER_WIT) {
                tg.hopStart = f.land;
                events.push({ k: 'dodge', t: landMs, j: f.j, i: f.i });
            } else {
                tg.splashEnd = f.land + SPLASH_MS / 1000;
                events.push({ k: 'splash', t: landMs, j: f.j, i: f.i, dur: SPLASH_MS });
            }
        }

        for (const r of R) {
            const prog = r.d / C.LENGTH;

            if (r.finishT != null) {
                r.v += (WALK_SPEED - r.v) * Math.min(1, DT * 1.2);
                continue;
            }

            // 부스터 — 정해 둔 진행률에 닿으면(앞 부스터가 끝난 뒤)
            if (prog >= BOOST_FROM && prog <= BOOST_TO && t >= r.boostEnd) {
                if (!r.bonusChecked && prog >= BOOST_BONUS_AT) {
                    r.bonusChecked = true;
                    if (rankOf(r) >= N / 2 && r.boostAt.length < 3 && rng() < BOOST_BONUS_P) r.boostAt.push(prog);
                }
                if (r.boostsUsed < r.boostAt.length && prog >= r.boostAt[r.boostsUsed]) {
                    const dur = Math.round(BOOST_MIN_MS + rng() * (BOOST_MAX_MS - BOOST_MIN_MS));
                    r.boostsUsed++;
                    r.boostEnd = t + dur / 1000;
                    events.push({ k: 'boost', t: tMs, i: r.i, dur });
                }
            }

            // 물풍선 — 앞 1.5~8m, 레인 2.5m 안의 가장 가까운 동물
            if (r.balloons > 0 && prog >= THROW_FROM && prog <= THROW_TO && t - r.lastThrow >= THROW_COOLDOWN_S) {
                let best = null;
                for (const o of R) {
                    if (o === r || o.finishT != null) continue;
                    const dd = o.d - r.d;
                    if (dd < THROW_MIN || dd > THROW_MAX || Math.abs(o.lane - r.lane) > THROW_LANE) continue;
                    if (!best || dd < best.d - r.d) best = o;
                }
                if (best && rng() < THROW_RATE * DT) {
                    r.balloons--;
                    r.lastThrow = t;
                    flying.push({ land: t + FLY_MS / 1000, i: r.i, j: best.i });
                    events.push({ k: 'throw', t: tMs, i: r.i, j: best.i, fly: FLY_MS });
                }
            }

            // 목표 속도
            const phase = prog < 0.3 ? 0 : prog < SPURT_FROM ? 1 : 2;
            let target = r.base * r.cond * STYLES[r.style][phase];
            if (phase === 2 && r.energy > 0) target *= 1.06 + r.guts * 0.0008;
            if (r.energy <= 0) target *= TIRED_MUL + r.guts * 0.001;
            if (t < r.boostEnd) target *= BOOST_MUL;
            if (t < r.splashEnd) target *= SPLASH_MUL;

            // 막힘 — 같은 레인 바로 앞
            let blocker = null;
            for (const o of R) {
                if (o === r || o.finishT != null) continue;
                const dd = o.d - r.d;
                if (dd > 0 && dd < BLOCK_DIST && Math.abs(o.lane - r.lane) < SAME_LANE) {
                    if (!blocker || o.d < blocker.d) blocker = o;
                }
            }
            if (blocker) target = Math.min(target, blocker.v * 0.98);

            // 1등 결승 뒤 오래 남으면 결승선으로 끌어온다(산삼 endWait)
            if (firstFinishT != null && t >= firstFinishT + END_WAIT_S) {
                const left = Math.max(0.5, firstFinishT + END_WAIT_S + END_PULL_S - t);
                target = Math.max(target, (C.LENGTH - r.d) / left);
            }

            r.v += (target - r.v) * Math.min(1, DT * ACCEL);
            r.energy -= STAMINA_DRAIN * Math.pow(r.v / r.base, 3) * DT;

            // 레인 판단 — 막히면 바깥(안 되면 안쪽)으로, 트였으면 가끔 안쪽 난간으로
            r.think -= DT;
            if (r.think <= 0) {
                r.think += THINK_S;
                if (blocker) {
                    const out = blocker.lane + LANE_W, inn = blocker.lane - LANE_W;
                    if (laneFree(r, out)) r.tl = out;
                    else if (laneFree(r, inn)) r.tl = inn;
                } else if (r.tl > 0 && rng() < 0.15 + r.wit * 0.003) {
                    const inn = Math.max(0, r.tl - LANE_W);
                    if (laneFree(r, inn)) r.tl = inn;
                }
            }
            r.tl = clamp(r.tl, 0, LANE_MAX);
        }

        // 이동 + 결승 판정(스텝 안의 소수 시각으로 순위 — 같은 스텝이면 먼저 닿은 순, 그래도 같으면 순번)
        const crossed = [];
        for (const r of R) {
            const prev = r.d;
            r.d += r.v * DT;
            const dl = r.tl - r.lane;
            r.lane += clamp(dl, -LANE_SPEED * DT, LANE_SPEED * DT);
            if (r.finishT == null && r.d >= C.LENGTH) {
                const frac = (C.LENGTH - prev) / Math.max(1e-9, r.d - prev);
                crossed.push({ r, ft: t + frac * DT });
            }
        }
        crossed.sort((a, b) => a.ft - b.ft || a.r.i - b.r.i);
        for (const c of crossed) {
            c.r.finishT = c.ft;
            finishOrder.push(c.r.i);
            events.push({ k: 'finish', t: Math.round(c.ft * 1000), i: c.r.i, place: finishOrder.length });
            if (firstFinishT == null) firstFinishT = c.ft;
            if (finishOrder.length === N) lastFinishT = c.ft;
        }
        step++;
    }

    events.sort((a, b) => a.t - b.t);   // 안정 정렬 — 같은 시각이면 발생 순서 그대로
    return {
        durationMs: (frames.length - 1) * SAMPLE_MS,
        sampleMs: SAMPLE_MS,
        frames,
        events,
        finishOrder,
        laneCount: N
    };
}

// 꼴등 = 당첨. rankings = 결승 순서(1..N)
function rankPlayers(players, finishOrder) {
    const rankings = finishOrder.map((idx, k) => ({ name: players[idx].owner, rank: k + 1 }));
    return { selected: rankings.length ? rankings[rankings.length - 1].name : null, rankings };
}

module.exports = {
    mulberry32, simulate, rankPlayers,
    constants: { MAX_PLAYERS, SAMPLE_MS, FLY_MS, SPLASH_MS, HOP_MS, HOP_H, BOOST_MUL, SPLASH_MUL }
};
