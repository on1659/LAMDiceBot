// 데리스 그림 전용 물리 — 순수 계산(three 를 부르지 않는다, Node 테스트 js/derby-jiggle.test.js 가 그대로 읽는다).
// ① makePack: 동물마다 다른 몸 크기 때문에 남는 몇 cm 만 옆(레인)으로 메운다(몸 충돌은 계산이 한다 — js/derby-sim.js TUNE.body). ② makeJiggle: 귀·꼬리·볼·배가 자세를 늦게 따라온다(흔들뼈).
// 순위·골인·사건은 시뮬 값 그대로다 — 앞뒤 거리 d 는 읽기만 한다. 시간은 전부 경주 시각(멈춤이면 멈추고 느린 화면이면 느리다), 난수 없음.

// 몸 충돌: 옆자리는 계산이 이미 안 겹치게 정했다(모두 같은 크기의 몸). 여기서는 동물마다 다른 몸 크기만큼 남는 겹침·틈을 메운다.
// wid·len = 너비·길이 배율, ahead = 이만큼 뒤(경주 초)의 자리로 미리 비킨다(follow 가 늦는 만큼), back = 자리로 돌아가는 빠르기(1/s), max = 한 마리가 비키는 최대 m, follow = 비키는 몸의 빠르기(1/s — 튕김 없는 스프링),
// air = 높이 차가 이만큼(m)이면 위로 넘는 중이라 밀지 않는다, lie = 누운 동물은 이만큼 무겁다, turn = 옆으로 가는 쪽으로 몸을 트는 비율·최대 rad,
// bump = 계산이 정한 부딪힘(사건 bump) 순간: light·hard = 밀린 쪽 기울기 rad/s(미는 쪽은 push 배만, 같은 쪽으로 어깨를 들이민다), max rad, w·z(돌아오는 스프링),
// flat = 맞는 순간 옆으로 눌리는 비율 [살짝, 세게]·t 경주 초(미는 쪽은 half 배), near = 사건 [앞, 뒤] 경주 초 동안 둘을 맞닿게 붙인다(give = 그 틈에서 민 쪽이 다가가는 몫)
export const PACK = {
  wid: 1.01, len: 1.02, ahead: 0.1, back: 5, max: 0.3, follow: 14, air: [0.2, 0.5], lie: 4, turn: [0.7, 0.22],
  bump: { light: 5.2, hard: 6.4, push: 0.36, max: 0.36, w: 8.5, z: 0.62, flat: [0.09, 0.12], t: 0.2, half: 0.4, near: [0.2, 0.3], give: 0.65 },
  mass: { panda: 1.5, ribbonpig: 1.4, turtle: 1.3, penguin: 1.2, raccoon: 1, hedgehog: 1, cat: 0.9, rabbit: 0.8, pufferfish: 0.8, hamster: 0.7 },
  arms: { penguin: 0.08 }   // 달릴 때 날개를 펴는 만큼 반너비 더(m)
};
// 흔들뼈: w = 자세로 돌아오는 빠르기(rad/s), z = 감쇠 비율, lim = 자세에서 꺾이는 최대 rad(soft 는 밀리는 최대, 모형 길이), push = 앞뒤 가속을 받는 배율, grav = 처짐 m/s²
// hop·surge·sway = 달릴 때 디딤마다 위아래·앞뒤로, 걸음마다 옆으로 받는 힘 m/s²(몸은 멀미 때문에 거의 안 들썩이게 그리므로, 원래 들썩임이 귀·꼬리에 줄 힘을 따로 준다)
export const SWAY = {
  step: 1 / 120, most: 16, tipR: 0.04, gain: { run: 1.05, trip: 0.65, knock: 0.6, tumble: 0.4, stumble: 0.85 }, gainRate: 8, speed: 7,
  ear: { w: 30, z: 0.35, lim: 0.3, push: 2.2, grav: 0.6, hop: 14, surge: 20, sway: 0 }, longEar: { w: 15, z: 0.28, lim: 0.55, push: 1.1, grav: 0.8, hop: 12, surge: 0, sway: 0 },
  tail: { w: 32, z: 0.4, lim: 0.35, push: 2.2, grav: 0.6, hop: 22, surge: 0, sway: 22 }, longTail: { w: 14, z: 0.38, lim: 0.5, push: 1, grav: 0.8, hop: 10, surge: 0, sway: 13 }, fin: { w: 34, z: 0.4, lim: 0.5, push: 0.5, grav: 0, hop: 0, surge: 0, sway: 0 },
  cheek: { w: 20, z: 0.25, lim: 0.06, push: 2.2, grav: 0, soft: 1, hop: 8, surge: 0, sway: 0 }, belly: { w: 32, z: 0.32, lim: 0.022, push: 1.2, grav: 0, soft: 1, hop: 8, surge: 0, sway: 0 }
};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ─── 몸 충돌 ───────────────────────────────────────────
// 몸 하나: d·lane·y·v = 시뮬 자리, nd·nl·ny = ahead 초 뒤 시뮬 자리(기록이 다 있어 미리 안다 — p·t 는 지난 장면·잔걸음 값), hw·hl = 몸 반너비·반길이, c·cl = 자세가 몸을 앞뒤·옆으로 옮긴 m, on = 부딪히는 중인 몸인지, off = 비켜 그리는 m, pull = 부딪힘 때 맞닿게 붙이는 m, lv = 계산의 옆 빠르기, flat·flatT = 눌림·맞은 뒤 초
export const makeBody = (hw, hl, creature) => ({ d: 0, lane: 0, y: 0, v: 0, nd: 0, nl: 0, ny: 0, pd: 0, pl: 0, py: 0, td: 0, tl: 0, ty: 0, scale: 1, hw: hw + (PACK.arms[creature] || 0), hl, len: hl, c: 0, cl: 0, on: true, lie: false, m: PACK.mass[creature] || 1, off: 0, want: 0, vel: 0, pull: 0, lv: 0, lean: 0, leanV: 0, flat: 0, flatT: 9 });
export function makePack() {
  const P = PACK;
  // 계산의 부딪힘: r 이 w 에게 side(레인 + 쪽 1, - 쪽 -1)로 밀렸다
  function bump(r, w, side, hard) {
    const G = P.bump, k = side * (hard ? G.hard : G.light);
    r.leanV += k; w.leanV += k * G.push; r.flat = G.flat[hard ? 1 : 0]; w.flat = r.flat * G.half; r.flatT = w.flatT = 0;
  }
  // 부딪힘 u 초 뒤(앞이면 -): 부딪힌 순간 앞뒤로 dd·옆으로 dl m 떨어진 둘이 맞닿아 보이게 남은 틈만큼 서로 붙인다. 시각만 보고 정해 되감아도 같다
  function meet(r, w, side, dd, dl, u) {
    const G = P.bump, k = u < 0 ? 1 + u / G.near[0] : 1 - u / G.near[1]; if (k <= 0) return;
    const gap = Math.min(P.max, Math.abs(dl + w.off - r.off) - need(r, w, dd)) * k * k * (3 - 2 * k); if (gap <= 0) return;
    r.pull -= side * gap * (1 - G.give); w.pull += side * gap * G.give;
  }
  const mass = b => b.m * (b.lie ? P.lie : 1);
  // 두 몸(타원)이 앞뒤로 dd m 떨어졌을 때 옆으로 필요한 간격
  const need = (A, B, dd) => { const x = dd / ((A.len + B.len) * P.len); return Math.abs(x) >= 1 ? 0 : (A.hw + B.hw) * P.wid * Math.sqrt(1 - x * x); };
  const solid = dy => 1 - clamp((Math.abs(dy) - P.air[0]) / (P.air[1] - P.air[0]), 0, 1);
  // 그린 자리(off)와 기울기(lean)는 스프링의 정확한 풀이로 따라간다
  function follow(list, n, dt, snap) {
    const w = P.follow, e = Math.exp(-w * dt), G = P.bump, wd = G.w * Math.sqrt(1 - G.z * G.z), el = Math.exp(-G.w * G.z * dt), cs = Math.cos(wd * dt), sn = Math.sin(wd * dt);
    for (let i = 0; i < n; i++) {
      const b = list[i];
      if (snap) { b.off = b.want; continue; }
      const x = b.off - b.want, j = b.vel + w * x; b.off = b.want + (x + j * dt) * e; b.vel = (b.vel - w * j * dt) * e;   // 임계 감쇠 스프링의 정확한 풀이 — 프레임 속도와 무관
      const p = b.lean, q = (b.leanV + G.w * G.z * p) / wd; b.lean = el * (p * cs + q * sn); b.leanV = el * ((q * wd - p * G.w * G.z) * cs - (p * wd + q * G.w * G.z) * sn);
    }
  }
  // 비켜 설 자리(want) 풀기: 겹친 둘을 무게대로 밀어내기를 여러 번
  function solve(list, n, rounds, lo, hi, rocks, rockN) {
    for (let k = rounds; k > 0; k--) {
      for (let a = 0; a < n; a++) {
        const A = list[a]; if (!A.on) continue;
        for (let b = a + 1; b < n; b++) {
          const B = list[b]; if (!B.on) continue;
          const dd = (B.td - A.td) * (A.scale + B.scale) / 2 + B.c - A.c; if (dd > 4 || dd < -4) continue;
          const w = need(A, B, dd) * solid(A.ty - B.ty); if (w <= 0) continue;
          const at = B.tl + B.cl - A.tl - A.cl, sg = at > 0.01 ? 1 : at < -0.01 ? -1 : (A.tl > (lo + hi) / 2 ? -1 : 1);   // 어느 쪽에 있나는 계산 자리로 — 비켜 그린 자리로 정하면 반대쪽에 버티다 뒤늦게 넘어간다
          const gap = w - sg * (at + B.want - A.want), ma = mass(A), mb = mass(B); if (gap <= 0) continue;
          A.want -= sg * gap * mb / (ma + mb); B.want += sg * gap * ma / (ma + mb);
        }
        for (let q = 0; q < rockN; q++) {   // 바위: 맞지 않은 동물이 비키다 바위 속에 그려지지 않게(시뮬에서 떨어진 만큼까지만)
          const K = rocks[q], dd = (A.td - K.d) * A.scale, R2 = K.r + A.hw; if (Math.abs(dd) >= R2 || A.lie || A.ty > 0.05) continue;
          const s = A.tl - K.y, w = Math.min(Math.abs(s), Math.sqrt(R2 * R2 - dd * dd)), dl = s + A.want;
          if (s > 0 ? dl < w : dl > -w) A.want = (s > 0 ? w : -w) - s;
        }
        A.want = clamp(clamp(A.want, -P.max, P.max), Math.min(0, lo - A.tl), Math.max(0, hi - A.tl));
      }
    }
  }
  // lo~hi = 주로 안 레인, rocks = [{d, y, r}] 구르는 바위, snap = 건너뛴 뒤: 흔들림 없이 바로 비킨 자리로
  function step(list, n, dt, lo, hi, rocks, rockN, snap) {
    if (snap) for (let i = 0; i < n; i++) { const b = list[i]; b.want = b.off = b.vel = b.lean = b.leanV = 0; b.flatT = 9; }
    else if (!(dt > 0)) return;
    // 한 장면이 길면(1/60초 넘게) 나눠 풀어 프레임 속도가 달라도 거의 같게
    const cut = snap ? 1 : Math.min(8, Math.max(1, Math.round(dt * 60))), h = dt / cut;
    for (let i = 0; i < n; i++) list[i].flatT += dt;
    for (let c = 1; c <= cut; c++) {
      const back = snap ? 1 : Math.exp(-h * P.back), f = c / cut;
      for (let i = 0; i < n; i++) { const b = list[i]; b.want *= back; b.td = snap ? b.nd : b.pd + (b.nd - b.pd) * f; b.tl = snap ? b.nl : b.pl + (b.nl - b.pl) * f; b.ty = snap ? b.ny : b.py + (b.ny - b.py) * f; }
      solve(list, n, snap ? 40 : 16, lo, hi, rocks, rockN);
      follow(list, n, h, snap);
    }
    for (let i = 0; i < n; i++) { const b = list[i]; b.pd = b.nd; b.pl = b.nl; b.py = b.ny; }
    for (let i = 0; i < n; i++) { const b = list[i]; b.lean = clamp(b.lean, -P.bump.max, P.bump.max); if (!Number.isFinite(b.off + b.vel + b.lean + b.leanV + b.want)) b.off = b.vel = b.lean = b.leanV = b.want = 0; }
  }
  return { step, bump, meet };
}

// ─── 흔들뼈 ───────────────────────────────────────────
const HEAD = /^(Head|Skull)$/, TRUNK = /^(Body|Belly|Torso|Spine_[FMB])$/;
const DEFS = [['ear', 'Ear_L', 'Ear_L_Mid', 'Ear_L_Tip'], ['ear', 'Ear_R', 'Ear_R_Mid', 'Ear_R_Tip'], ['tail', 'Tail', 'Tail_2', 'Tail_3'], ['cheek', 'Cheek_L'], ['cheek', 'Cheek_R'], ['belly', 'Belly']];
const shapes = new Map();   // 동물 종류마다 한 번: 뼈 끝 자리와 머리·몸통 공(뼈 좌표)
function shapeOf(model, id) {
  if (shapes.has(id)) return shapes.get(id);
  const box = {};
  model.traverse(mesh => {
    if (!mesh.isSkinnedMesh || /_ink/i.test(mesh.name)) return;
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes, sk = mesh.skeleton;
    const mats = sk.bones.map((b, i) => (HEAD.test(b.name) || TRUNK.test(b.name) || DEFS.some(d => d.includes(b.name, 1)) ? sk.boneInverses[i].clone().multiply(mesh.bindMatrix).elements : null));
    for (let i = 0; i < position.count; i++) {
      let j = 0; for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, j)) j = k;
      const b = skinIndex.getComponent(i, j), e = mats[b]; if (!e) continue;
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i), name = sk.bones[b].name, B = box[name] || (box[name] = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9, 0]);
      for (let k = 0; k < 3; k++) { const v = e[k] * x + e[4 + k] * y + e[8 + k] * z + e[12 + k]; if (v < B[k]) B[k] = v; if (v > B[3 + k]) B[3 + k] = v; }
      B[6]++;
    }
  });
  const S = { ball: {}, end: {} };
  for (const name in box) { const B = box[name], c = [(B[0] + B[3]) / 2, (B[1] + B[4]) / 2, (B[2] + B[5]) / 2]; S.end[name] = c.map(v => v * 1.8); S.ball[name] = { c, r: 0.42 * (B[3] - B[0] + B[4] - B[1] + B[5] - B[2]) / 3, n: B[6] }; }
  shapes.set(id, S); return S;
}
// 사원수: out[o..o+3] = a × b (배열 자리로 — 할당 없음)
function qmul(out, o, a, i, b, j) {
  const ax = a[i], ay = a[i + 1], az = a[i + 2], aw = a[i + 3], bx = b[j], by = b[j + 1], bz = b[j + 2], bw = b[j + 3];
  out[o] = ax * bw + aw * bx + ay * bz - az * by; out[o + 1] = ay * bw + aw * by + az * bx - ax * bz; out[o + 2] = az * bw + aw * bz + ax * by - ay * bx; out[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
function qrot(out, o, q, i, x, y, z) {
  const a = q[i], b = q[i + 1], c = q[i + 2], w = q[i + 3], tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  out[o] = x + w * tx + b * tz - c * ty; out[o + 1] = y + w * ty + c * tx - a * tz; out[o + 2] = z + w * tz + a * ty - b * tx;
}
const T4 = new Float64Array(16), T3 = new Float64Array(12);

// model = 몸 모형(piv 의 자식), piv = 몸 축. 몸마다 하나. 좌표: x = 옆(절대 — 옆으로 밀리면 관성이 생긴다), y = 높이, z = 앞뒤(그 동물 기준 — 달리는 빠르기는 빼고 가속만 힘으로)
export function makeJiggle(model, piv, id) {
  const S = shapeOf(model, id), bones = {}, nodes = [], at = new Map(), chains = [], balls = [];
  model.traverse(o => { if (o.isBone) bones[o.name] = o; });
  const add = o => { if (o === piv) return -1; if (at.has(o)) return at.get(o); const up = add(o.parent); at.set(o, nodes.length); nodes.push({ o, up }); return nodes.length - 1; };
  const big = re => Object.keys(S.ball).filter(n => re.test(n) && bones[n]).sort((a, b) => S.ball[b].n - S.ball[a].n)[0];
  for (const name of [big(HEAD), big(TRUNK)]) if (name) balls.push({ node: add(bones[name]), c: S.ball[name].c, r: S.ball[name].r, x: 0, y: 0, z: 0, R: 0 });
  let n = 0;
  for (const [kind, ...names] of DEFS) {
    const list = names.map(k => bones[k]).filter(Boolean), last = list[list.length - 1]; if (!last || !S.end[last.name]) continue;
    const K = SWAY[id === 'pufferfish' && kind === 'tail' ? 'fin' : list.length > 1 ? (kind === 'ear' ? 'longEar' : 'longTail') : kind];   // 복어 꼬리는 헤엄치는 힘이라 뻣뻣하게
    chains.push({ K, at: n, seg: list.map((o, k) => ({ o, node: add(o), end: k < list.length - 1 ? null : S.end[last.name] })) }); n += list.length;
  }
  const M = nodes.length, Q = new Float64Array(M * 4 + 4), X = new Float64Array(M * 3 + 3), Z = new Float64Array(M + 1), base = M * 4;
  // 낱점(마디 끝)마다: T 목표(이번), U 목표(지난 장면), p 자리, v 빠르기, o·o0 = 목표에서 벗어난 만큼(이번·지난 스텝), J·J0 = 줄기 뿌리(이번·지난 장면)
  const arr = () => new Float64Array(n * 3), T = arr(), U = arr(), p = arr(), v = arr(), o = arr(), o0 = arr(), J = new Float64Array(chains.length * 3), J0 = new Float64Array(chains.length * 3);
  const keep = new Float64Array(n * 4), keepP = arr(), hold = new Float64Array(balls.length + 4), rel = new Float64Array(2);
  let held = false, fresh = true, acc = 0, vs = 0, gain = SWAY.gain.run;
  const B0 = { a: 0, b: 0, k: 0 }, B1 = { a: 0, b: 0, k: 0 };   // 지난 장면·이번 장면의 걸음 박자
  const A = { balls, others: [], otherN: 0, reset() { fresh = true; }, restore, read, step, apply, get size() { let m = 0; for (let i = 0; i < n * 3; i++) m = Math.max(m, Math.abs(o[i])); return m; } };
  for (let k = 0; k < 4; k++) A.others.push({ x: 0, y: 0, z: 0, R: 0 });   // 가까운 다른 동물의 공(부르는 쪽이 채운다)

  // 지난 장면에 더한 흔들림을 걷어 낸다 — 자세 함수가 안 건드리는 뼈에 쌓이지 않게
  function restore() {
    if (!held) return; held = false;
    for (const c of chains) for (let k = 0; k < c.seg.length; k++) { const i = c.at + k, b = c.seg[k].o; if (c.K.soft) b.position.set(keepP[i * 3], keepP[i * 3 + 1], keepP[i * 3 + 2]); else b.quaternion.set(keep[i * 4], keep[i * 4 + 1], keep[i * 4 + 2], keep[i * 4 + 3]); }
  }
  // 자세 함수가 만든 지금 자세 읽기. side = 옆 자리, up = 발밑 높이, yaw = 주로 방향에서 더 튼 각
  function read(side, up, yaw) {
    U.set(T); J0.set(J);
    const q = piv.quaternion; T4[0] = 0; T4[1] = Math.sin(yaw / 2); T4[2] = 0; T4[3] = Math.cos(yaw / 2); T4[4] = q.x; T4[5] = q.y; T4[6] = q.z; T4[7] = q.w; qmul(Q, base, T4, 0, T4, 4);
    qrot(X, M * 3, T4, 0, piv.position.x, piv.position.y, piv.position.z); X[M * 3] += side; X[M * 3 + 1] += up; Z[M] = 1;
    for (let k = 0; k < M; k++) {
      const { o: b, up: u } = nodes[k], i = u < 0 ? M : u, r = b.quaternion, s = Z[i];
      T4[0] = r.x; T4[1] = r.y; T4[2] = r.z; T4[3] = r.w; qmul(Q, k * 4, Q, i * 4, T4, 0);
      qrot(X, k * 3, Q, i * 4, b.position.x * s, b.position.y * s, b.position.z * s); X[k * 3] += X[i * 3]; X[k * 3 + 1] += X[i * 3 + 1]; X[k * 3 + 2] += X[i * 3 + 2]; Z[k] = s * b.scale.x;
    }
    for (const b of balls) { qrot(T3, 0, Q, b.node * 4, b.c[0] * Z[b.node], b.c[1] * Z[b.node], b.c[2] * Z[b.node]); b.x = T3[0] + X[b.node * 3]; b.y = T3[1] + X[b.node * 3 + 1]; b.z = T3[2] + X[b.node * 3 + 2]; b.R = b.r * Z[b.node]; }
    for (let c = 0; c < chains.length; c++) {
      const { seg, at: a, K } = chains[c]; for (let e = 0; e < 3; e++) J[c * 3 + e] = X[seg[0].node * 3 + e];
      for (let k = 0; k < seg.length; k++) {
        const i = (a + k) * 3, nd = seg[k].node;
        if (K.soft) { T[i] = X[nd * 3]; T[i + 1] = X[nd * 3 + 1]; T[i + 2] = X[nd * 3 + 2]; }
        else if (seg[k].end) { const e = seg[k].end; qrot(T, i, Q, nd * 4, e[0] * Z[nd], e[1] * Z[nd], e[2] * Z[nd]); T[i] += X[nd * 3]; T[i + 1] += X[nd * 3 + 1]; T[i + 2] += X[nd * 3 + 2]; }
        else { const m = seg[k + 1].node * 3; T[i] = X[m]; T[i + 1] = X[m + 1]; T[i + 2] = X[m + 2]; }
      }
    }
    if (fresh) { U.set(T); J0.set(J); p.set(T); v.fill(0); o.fill(0); o0.fill(0); acc = 0; }
  }
  // dt = 지난 장면부터 흐른 경주 초, speed = 달리는 빠르기, want = 상태별 세기(SWAY.gain), beat = 걸음 박자(js/derby-motion.js pose.beat)
  function step(dt, speed, want, beat) {
    Object.assign(B0, B1); Object.assign(B1, beat);
    if (fresh) { fresh = false; vs = speed; gain = want; return; }
    if (!(dt > 0)) return;
    gain += (want - gain) * (1 - Math.exp(-dt * SWAY.gainRate));
    const h = SWAY.step; let t = h - acc, count = Math.floor((acc + dt) / h);
    acc = acc + dt - count * h;
    if (count > SWAY.most) { t += (count - SWAY.most) * h; count = SWAY.most; }   // 밀린 스텝은 버린다
    for (; count > 0; count--, t += h) tick(h, Math.min(1, t / dt), speed);
  }
  function tick(h, u, speed) {
    o0.set(o); vs += (speed - vs) * (1 - Math.exp(-h * SWAY.speed));
    const az = -clamp((speed - vs) * SWAY.speed, -30, 30), k = B0.k + (B1.k - B0.k) * u, b = B0.b + (B1.b - B0.b) * u, hop = -k * Math.cos(b), surge = k * Math.cos(b + 0.6), sway = k * Math.sin(B0.a + (B1.a - B0.a) * u);
    for (let c = 0; c < chains.length; c++) {
      const { seg, at: a, K } = chains[c], damp = Math.exp(-2 * K.z * K.w * h), ww = K.w * K.w * h, cl = Math.cos(K.lim), sl = Math.sin(K.lim);
      let ox = J0[c * 3] + (J[c * 3] - J0[c * 3]) * u, oy = J0[c * 3 + 1] + (J[c * 3 + 1] - J0[c * 3 + 1]) * u, oz = J0[c * 3 + 2] + (J[c * 3 + 2] - J0[c * 3 + 2]) * u;   // 부모 마디(자세)
      let px = ox, py = oy, pz = oz;   // 부모 마디(흔들린 자리)
      for (let k = 0; k < seg.length; k++) {
        const i = (a + k) * 3, tx = U[i] + (T[i] - U[i]) * u, ty = U[i + 1] + (T[i + 1] - U[i + 1]) * u, tz = U[i + 2] + (T[i + 2] - U[i + 2]) * u;
        let dx = tx - ox, dy = ty - oy, dz = tz - oz; const L = K.soft ? 0 : Math.hypot(dx, dy, dz) || 1e-6;   // 목표 마디
        const gx = K.soft ? tx : px + dx, gy = K.soft ? ty : py + dy, gz = K.soft ? tz : pz + dz;
        // 관성 → 감쇠 → 자세로 당기기 + 걸음이 치는 힘 + 앞뒤 가속 + 중력
        v[i] = (v[i] + ww * (gx - p[i]) + sway * K.sway * h) * damp; v[i + 1] = (v[i + 1] + ww * (gy - p[i + 1]) + (hop * K.hop - K.grav) * h) * damp; v[i + 2] = (v[i + 2] + ww * (gz - p[i + 2]) + (az * K.push + surge * K.surge) * h) * damp;
        let x = p[i] + v[i] * h, y = p[i + 1] + v[i + 1] * h, z = p[i + 2] + v[i + 2] * h, rub = 1;   // rub = 부딪히거나 한계에 닿으면 빠르기를 죽인다(튕겨 떨지 않게)
        if (K.soft) {
          const ex = x - tx, ey = y - ty, ez = z - tz, l = Math.hypot(ex, ey, ez), m = K.lim; if (l > m) { x = tx + ex * m / l; y = ty + ey * m / l; z = tz + ez * m / l; }
        } else {
          for (let q = 0; q < balls.length + A.otherN; q++) {   // 공 충돌: 제 머리·몸통은 자세가 이미 파고든 만큼은 봐준다
            const B = q < balls.length ? balls[q] : A.others[q - balls.length], rr = q < balls.length ? Math.min(B.R + SWAY.tipR, Math.hypot(T[i] - B.x, T[i + 1] - B.y, T[i + 2] - B.z)) : B.R + SWAY.tipR;
            const ex = x - B.x, ey = y - B.y, ez = z - B.z, l = Math.hypot(ex, ey, ez); if (l < rr && l > 1e-5) { rub = 0.5; x = B.x + ex * rr / l; y = B.y + ey * rr / l; z = B.z + ez * rr / l; }
          }
          const floor = Math.min(SWAY.tipR, ty); if (y < floor) { y = floor; rub = 0.5; }
          dx /= L; dy /= L; dz /= L;
          let ex = x - px, ey = y - py, ez = z - pz; const l = Math.hypot(ex, ey, ez) || 1e-6; ex /= l; ey /= l; ez /= l;
          const cos = ex * dx + ey * dy + ez * dz;
          if (cos < cl) { rub = 0.5; let sx = ex - dx * cos, sy = ey - dy * cos, sz = ez - dz * cos; const s = Math.hypot(sx, sy, sz) || 1e-6; ex = dx * cl + sx * sl / s; ey = dy * cl + sy * sl / s; ez = dz * cl + sz * sl / s; }   // 각도 제한
          x = px + ex * L; y = py + ey * L; z = pz + ez * L;   // 길이 유지
        }
        if (!(Math.abs(x - tx) + Math.abs(y - ty) + Math.abs(z - tz) < 5)) { x = tx; y = ty; z = tz; p[i] = x; p[i + 1] = y; p[i + 2] = z; }
        v[i] = (x - p[i]) / h * rub; v[i + 1] = (y - p[i + 1]) / h * rub; v[i + 2] = (z - p[i + 2]) / h * rub; p[i] = x; p[i + 1] = y; p[i + 2] = z;
        o[i] = x - tx; o[i + 1] = y - ty; o[i + 2] = z - tz;
        px = x; py = y; pz = z; ox = tx; oy = ty; oz = tz;
      }
    }
  }
  // 벗어난 만큼을 지금 자세에 얹는다(스텝 사이는 이어 그린다)
  function apply() {
    const f = acc / SWAY.step; held = true;
    for (let c = 0; c < chains.length; c++) {
      const { seg, at: a, K } = chains[c];
      let px = 0, py = 0, pz = 0, ex = 0, ey = 0, ez = 0; T4[8] = T4[9] = T4[10] = 0; T4[11] = 1;   // ex.. = 앞 마디가 벗어난 만큼, T4[8..11] = 앞 마디까지 더 돈 각
      for (let k = 0; k < seg.length; k++) {
        const i = (a + k) * 3, b = seg[k].o, nd = seg[k].node, up = nodes[nd].up, gx = (o0[i] + (o[i] - o0[i]) * f) * gain, gy = (o0[i + 1] + (o[i + 1] - o0[i + 1]) * f) * gain, gz = (o0[i + 2] + (o[i + 2] - o0[i + 2]) * f) * gain;
        const w = (a + k) * 4; keep[w] = b.quaternion.x; keep[w + 1] = b.quaternion.y; keep[w + 2] = b.quaternion.z; keep[w + 3] = b.quaternion.w; keepP[i] = b.position.x; keepP[i + 1] = b.position.y; keepP[i + 2] = b.position.z;
        if (K.soft) { T4[0] = -Q[up * 4]; T4[1] = -Q[up * 4 + 1]; T4[2] = -Q[up * 4 + 2]; T4[3] = Q[up * 4 + 3]; qrot(T3, 0, T4, 0, gx / Z[up], gy / Z[up], gz / Z[up]); b.position.x += T3[0]; b.position.y += T3[1]; b.position.z += T3[2]; continue; }
        if (!k) { px = X[nd * 3]; py = X[nd * 3 + 1]; pz = X[nd * 3 + 2]; }
        // 지금 자세의 마디 방향 t 를 흔들린 방향 s 로 돌린다
        let tx = T[i] - px, ty = T[i + 1] - py, tz = T[i + 2] - pz, sx = tx + gx - ex, sy = ty + gy - ey, sz = tz + gz - ez;
        const tl = Math.hypot(tx, ty, tz) || 1e-6, l = Math.hypot(sx, sy, sz) || 1e-6; tx /= tl; ty /= tl; tz /= tl; sx /= l; sy /= l; sz /= l;
        let cx = ty * sz - tz * sy, cy = tz * sx - tx * sz, cz = tx * sy - ty * sx, cw = 1 + tx * sx + ty * sy + tz * sz; const m = 1 / (Math.hypot(cx, cy, cz, cw) || 1);
        T4[12] = cx * m; T4[13] = cy * m; T4[14] = cz * m; T4[15] = cw * m;
        // 이 뼈의 새 자세(부모 좌표) = 부모 새 자세⁻¹ × 더 돈 각 × 원래 세계 자세. 부모 새 자세 = 앞 마디 더 돈 각 × 부모 원래 자세
        qmul(T4, 0, T4, 8, Q, up * 4); T4[0] = -T4[0]; T4[1] = -T4[1]; T4[2] = -T4[2];
        qmul(T4, 4, T4, 12, Q, nd * 4); qmul(T4, 0, T4, 0, T4, 4); b.quaternion.set(T4[0], T4[1], T4[2], T4[3]);
        T4[8] = T4[12]; T4[9] = T4[13]; T4[10] = T4[14]; T4[11] = T4[15]; px = T[i]; py = T[i + 1]; pz = T[i + 2]; ex = gx; ey = gy; ez = gz;
      }
    }
  }
  return A;
}
