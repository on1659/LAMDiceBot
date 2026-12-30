// 데리스 경기장 — 산삼 경주 대회의 경기장(흙 주로·난간·거리 기둥·결승 문·관중석·깃발·덤불·꽃밭·전광판·연못·정자·숲·천막·먼 산·출발문·단상)을
// three 0.187 로 옮겼다. 주로 폭은 레인 수(max(6, 인원))로 정한다. 배치 흔들림은 고정 시드 난수(결과와 무관한 그림)만 쓴다.
// 그림자는 달리는 동물·단상만 드리운다(꾸밈은 받기만). 여러 번 되풀이되는 꾸밈(기둥·깃발·천·산·천막·출발문 벽)은 인스턴스 한 덩어리 = 그림 호출 1번.
import * as THREE from 'three';

const C = window.DerbyCourse;
const OBANG = [0x2f5fa8, 0xc0392b, 0xe0b02e, 0xf2efe6, 0x2a2a2a];   // 오방색: 청·적·황·백·흑
const STAND = [{ side: 1, from: 0.04, to: 0.96, rows: 7 }, { side: -1, from: 0.18, to: 0.82, rows: 4 }];
const SEAT = { gap: 5, depth: 1.5, rise: 0.6, step: 0.66, fill: 0.8 };
export const PODIUM = { h: [0.75, 0.5, 0.32], w: 1.1, at: 6 };
const BOARD_TEXT = window.DeguriI18n.t('derby.title');   // 안마당 꽃밭 판 글자(사전)
const UP = new THREE.Vector3(0, 1, 0);

export function seeded(seed) { return () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296); }

export function canTex(w, h, fn, rep) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    fn(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (rep) t.repeat.set(rep[0], rep[1]);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
}

// 하늘(세로 그러데이션 캔버스) — 코스마다 색을 다시 칠한다
export function makeSky(scene) {
    const c = document.createElement('canvas'); c.width = 4; c.height = 256;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    scene.background = tex;
    return tint => {
        const g = c.getContext('2d'), l = g.createLinearGradient(0, 0, 0, 256);
        l.addColorStop(0, '#' + tint[0].toString(16).padStart(6, '0'));
        l.addColorStop(0.62, '#' + tint[1].toString(16).padStart(6, '0'));
        l.addColorStop(1, '#cfd8b0');
        g.fillStyle = l; g.fillRect(0, 0, 4, 256); tex.needsUpdate = true;
    };
}

// 경기장 전체. NL = 레인 수. 반환: { group, TW, crowdSpots, tick(시계 초 — 깃발 펄럭), innerTrees(굽이 안 나무 [잎, 줄기] — 놀이 무리 자리는 비운다), inner[안쪽 난간 곁의 키 큰 것 — 깃대·거리 기둥·결승문·나무, 카메라가 그 뒤에 서는 화면에서 감춘다], dirtMat, gate, doors, placeGate, podium, PODL, board }
export function buildStage(NL) {
    const rnd = seeded(7331 + NL);
    const group = new THREE.Group(), inner = [];
    const skin = {};   // 크리스마스 이벤트 때 색을 바꿀 것들(js/derby-3d-xmas.js dress)
    const add = (...o) => { group.add(...o); return o[0]; };
    const lam = c => new THREE.MeshLambertMaterial({ color: c });
    const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s4 = new THREE.Vector3(), p4 = new THREE.Vector3(), c4 = new THREE.Color();
    // 같은 모양 여러 개 → 인스턴스 하나. list = [[x, y, z, 높이 배율?, 색?, 돌림 y?], …]
    const inst = (geo, mat, list) => {
        const im = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach(([x, y, z, sy, col, ry], k) => { q4.setFromAxisAngle(UP, ry || 0); m4.compose(p4.set(x, y, z), q4, s4.set(1, sy || 1, 1)); im.setMatrixAt(k, m4); if (col != null) im.setColorAt(k, c4.set(col)); });
        return add(im);
    };
    const TW = C.trackW(NL), P = C.P, S = C.S, RA = C.RA, FIN = C.FIN, path = C.path;

    // 땅 색(사용자 2026-12-15 — 우리 게임에 맞게): 2D 경주판 풀밭(assets/marble/stage/meadow-tile 주색 #789848·밝은 #78a848·어두운 #588838)과
    // 하늘 그림 지평선 크림(sky-far #f8e8a8)·나무 판 밝은 쪽(pieces/start-platform-mid #d89858)에서 뽑았다. 잔 점 대신 큰 부드러운 얼룩.
    const blot = (g, w, h, n, r0, r1, cols) => {   // 둥근 얼룩을 n 개 — 가장자리에서 넘친 몫은 맞은편에 다시 그려 이음매 없이 되풀이
        for (let i = 0; i < n; i++) {
            const x = rnd() * w, y = rnd() * h, r = r0 + rnd() * (r1 - r0), col = cols[i % cols.length];
            for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
                const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
                gr.addColorStop(0, col); gr.addColorStop(1, col.replace(/[\d.]+\)$/, '0)'));
                g.fillStyle = gr; g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
            }
        }
    };
    const grassT = canTex(256, 256, (g, w, h) => { g.fillStyle = '#7a9c4a'; g.fillRect(0, 0, w, h); blot(g, w, h, 14, 30, 60, ['rgba(124,170,74,0.45)', 'rgba(92,136,58,0.35)']); for (let i = 0; i < 260; i++) { g.fillStyle = rnd() < 0.5 ? '#86ae50' : '#668c3e'; g.fillRect(rnd() * w, rnd() * h, 2, 4); } }, [60, 60]);
    const ground = add(new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshLambertMaterial({ map: grassT })));
    skin.ground = ground; ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    // 안쪽 잔디 줄무늬
    const stripeT = canTex(256, 32, (g, w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#8ab454' : '#7ca44c'; g.fillRect(i * 32, 0, 32, h); } }, [3, 1]);
    const shape = new THREE.Shape(), o = {};
    for (let k = 0; k <= 160; k++) { path(k / 160 * P, -0.9, o); if (k) shape.lineTo(o.x, -o.z); else shape.moveTo(o.x, -o.z); }
    const infield = add(new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshLambertMaterial({ map: stripeT })));
    skin.infield = infield; infield.rotation.x = -Math.PI / 2; infield.position.y = 0.02; infield.receiveShadow = true;
    // 흙 주로 — 따뜻한 모래색 바탕에 큰 얼룩 몇 개와 드문 자갈(진흙 판은 derby-3d.js 가 색을 곱해 어둡게 한다). 조명 합이 1 을 넘어서 이보다 밝으면 바닥이 하얗게 떠 눈부시다(사용자 2026-12-23)
    const dirtT = canTex(256, 256, (g, w, h) => { g.fillStyle = '#c89d69'; g.fillRect(0, 0, w, h); blot(g, w, h, 12, 40, 80, ['rgba(218,184,130,0.55)', 'rgba(178,132,84,0.3)']); for (let i = 0; i < 70; i++) { g.fillStyle = rnd() < 0.5 ? '#b08257' : '#d8bb8c'; g.beginPath(); g.arc(rnd() * w, rnd() * h, 1.5 + rnd() * 1.5, 0, 7); g.fill(); } });
    const dirtMat = new THREE.MeshLambertMaterial({ map: dirtT, side: THREE.DoubleSide });
    add(ribbon(-1, TW, 0.04, dirtMat, 320));
    // 레인 선(사용자 2026-12-15 — 육상 트랙처럼): 칸 사이·양 끝 모두 끊김 없는 흰 실선. 줄 NL + 1 개를 한 덩어리(그리기 1번),
    // 줄마다 이웃 조각이 꼭짓점을 같이 쓰고 한 바퀴 끝은 처음 꼭짓점으로 닫아 굽이에서도 틈·겹침이 없다
    {
        const pos = [], idx = [], q = {}, n = 640, hw = 0.045;
        for (let b = 0; b <= NL; b++) {
            const l = (b - 0.5) * C.LANE_W, base = pos.length / 3;
            for (let k = 0; k < n; k++) {
                const u = k / n * P;
                for (const s of [-hw, hw]) { path(u, l + s, q); pos.push(q.x, 0.05, q.z); }
                const a = base + k * 2, c = base + (k + 1) % n * 2;
                idx.push(a, a + 1, c, a + 1, c + 1, c);
            }
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
        const lines = add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0xfbf8f0, side: THREE.DoubleSide })));
        lines.receiveShadow = true;
    }
    // 눈금(사용자 2026-12-21 '속도감이 안 느껴진다'): 레인 선마다 2 m 간격으로 가로지르는 짧은 흰 금 — 땅이 지나가는 게 바로 보이게. 인스턴스 하나 = 그리기 1번
    {
        const n = Math.round(P / 2), list = [];
        for (let k = 0; k < n; k++) for (let b = 0; b <= NL; b++) { path(k / n * P, (b - 0.5) * C.LANE_W, o); list.push([o.x, 0.052, o.z, 1, null, Math.atan2(o.tx, o.tz)]); }
        inst(new THREE.PlaneGeometry(0.5, 0.13).rotateX(-Math.PI / 2), lam(0xfbf8f0), list).receiveShadow = true;
    }
    // 난간: 흰 기둥과 가로대
    skin.posts = []; skin.rails = [];
    const postG = new THREE.BoxGeometry(0.12, 1.05, 0.12), railMat = new THREE.MeshLambertMaterial({ color: 0xf8f6ee });
    for (const [l, n] of [[-1.05, Math.round(220 * C.PACE)], [TW + 0.1, Math.round(260 * C.PACE)]]) {
        const posts = new THREE.InstancedMesh(postG, railMat, n), m = new THREE.Matrix4();
        for (let k = 0; k < n; k++) { path(k / n * P, l, o); m.makeTranslation(o.x, 0.52, o.z); posts.setMatrixAt(k, m); }
        skin.posts.push(add(posts));
        const pts = [];
        for (let k = 0; k < 300; k++) { path(k / 300 * P, l, o); pts.push(new THREE.Vector3(o.x, 1.02, o.z)); }
        skin.rails.push(add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 600, 0.07, 6, true), railMat)));
    }
    // 거리 기둥(20m마다, 붉은 띠)
    { const ps = [], bs = [];
        for (let d = 0; d < P; d += 20) { path(FIN - d, -1.4, o); ps.push([o.x, 1.2, o.z]); bs.push([o.x, 2.1, o.z]); }
        inner.push(inst(new THREE.CylinderGeometry(0.09, 0.09, 2.4, 8), lam(0xffffff), ps), inst(new THREE.CylinderGeometry(0.1, 0.1, 0.4, 8), lam(0xc83a2c), bs)); }
    // 결승선과 문
    {
        path(FIN, 0, o); const ang = Math.atan2(o.tx, o.tz);
        const line = add(new THREE.Mesh(new THREE.PlaneGeometry(TW + 1, 0.35), new THREE.MeshBasicMaterial({ map: canTex(64, 8, g => { for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#111' : '#fff'; g.fillRect(i * 4, 0, 4, 4); g.fillStyle = i % 2 ? '#fff' : '#111'; g.fillRect(i * 4, 4, 4, 4); } }) })));
        line.rotation.x = -Math.PI / 2; line.rotation.z = ang; path(FIN, TW / 2 - 1, o); line.position.set(o.x, 0.06, o.z);
        for (const l of [-1.4, TW + 0.6]) { path(FIN, l, o); const p = add(new THREE.Mesh(new THREE.BoxGeometry(0.35, 5.2, 0.35), lam(0xf0ece0))); p.position.set(o.x, 2.6, o.z); inner.push(p); }
        path(FIN, TW / 2 - 0.4, o);
        const top = add(new THREE.Mesh(new THREE.BoxGeometry(TW + 2.4, 1, 0.3), new THREE.MeshLambertMaterial({ map: canTex(256, 32, (g, w, h) => { g.fillStyle = '#b0362a'; g.fillRect(0, 0, w, h); g.fillStyle = '#efe3c6'; for (let i = 0; i < w; i += 16) { g.beginPath(); g.arc(i + 8, h / 2, 5, 0, 7); g.fill(); } }) })));
        top.position.set(o.x, 5.2, o.z); top.rotation.y = ang; inner.push(top);
    }
    // 관중석: 양쪽 직선 바깥(기와지붕·붉은 기둥·오방색 천)
    const crowdSpots = [], pillars = [], banners = [];
    const z0 = RA + 0.8 + TW + 0.1;
    skin.roofs = [];
    for (const st of STAND) {
        const x0 = -S / 2 + S * st.from, x1 = -S / 2 + S * st.to, len = x1 - x0, cx = (x0 + x1) / 2, sd = st.side, zf = z0 + SEAT.gap;
        for (let k = 0; k < st.rows; k++) {
            const h = 0.45 + k * SEAT.rise, z = sd * (zf + k * SEAT.depth + SEAT.depth / 2);
            const b = add(new THREE.Mesh(new THREE.BoxGeometry(len, h, SEAT.depth), lam(k % 2 ? 0xcdbf9f : 0xdccfb0))); b.position.set(cx, h / 2, z); b.receiveShadow = true;
            for (let x = x0 + 1.4; x < x1 - 1.4; x += SEAT.step * (0.8 + rnd() * 0.5)) if (rnd() < SEAT.fill) crowdSpots.push([x + (rnd() - 0.5) * 0.3, h, z + (rnd() - 0.5) * 0.35]);
        }
        const front = add(new THREE.Mesh(new THREE.BoxGeometry(len, 0.9, 0.25), lam(0x8a3a2a))); front.position.set(cx, 0.45, sd * (zf - 0.15));
        const top = 0.45 + st.rows * SEAT.rise + 2.6, zb = zf + st.rows * SEAT.depth;
        for (let x = x0; x <= x1 + 0.01; x += len / Math.round(len / 8)) for (const zz of [zf - 0.1, zb]) pillars.push([x, top / 2, sd * zz, top]);
        const roofW = zb - zf + 2.4, roof = add(new THREE.Mesh(new THREE.BoxGeometry(len + 2, 0.35, roofW), lam(0x3b4048))); skin.roofs.push(roof); roof.position.set(cx, top + 0.35, sd * (zf + (zb - zf) / 2)); roof.rotation.x = sd * 0.12;
        const eave = add(new THREE.Mesh(new THREE.BoxGeometry(len + 2.6, 0.28, 2.2), lam(0x2f3338))); skin.roofs.push(eave); eave.position.set(cx, top + 0.75, sd * (zf - 1.6)); eave.rotation.x = -sd * 0.32;
        const tiles = add(new THREE.Mesh(new THREE.BoxGeometry(len + 2.6, 0.12, 0.18), lam(0xd8d2c4))); tiles.position.set(cx, top + 1.05, sd * (zf - 2.6));
        const ridge = add(new THREE.Mesh(new THREE.BoxGeometry(len + 2.4, 0.5, 0.5), lam(0x2a2e33))); ridge.position.set(cx, top + 0.9, sd * (zf + (zb - zf) * 0.62));
        const beam = add(new THREE.Mesh(new THREE.BoxGeometry(len + 1, 0.45, 0.3), lam(0xa8382a))); beam.position.set(cx, top - 0.2, sd * (zf - 0.1));
        const n = Math.round(len / 2.2);
        for (let k = 0; k < n; k++) banners.push([x0 + (k + 0.5) * len / n, top - 1.6, sd * (zf - 0.3), 1, OBANG[k % 5]]);
    }
    inst(new THREE.CylinderGeometry(0.16, 0.18, 1, 8), lam(0xa8382a), pillars);
    skin.banners = inst(new THREE.PlaneGeometry(1.1, 2.2), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), banners);
    // 안쪽 난간을 따라 꽂은 오방색 깃발 — 펄럭임은 tick 에서 인스턴스 행렬만 고친다
    const flag = { at: [], yaw: [], ph: [] };
    { const fg = new THREE.PlaneGeometry(1.1, 0.75), poles = [], cols = []; fg.translate(0.55, 0, 0); let k = 0;
        for (let u = 0; u < P; u += 12 * C.PACE / 2) {
            path(u, -1.9, o); poles.push([o.x, 2.1, o.z]);
            flag.at.push(new THREE.Vector3(o.x, 3.75, o.z)); flag.yaw.push(Math.atan2(o.tx, o.tz) + Math.PI / 2); flag.ph.push(rnd() * 6); cols.push(OBANG[k++ % 5]);
        }
        inner.push(inst(new THREE.CylinderGeometry(0.05, 0.05, 4.2, 6), lam(0xe8e2d2), poles));
        flag.mesh = inst(fg, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), flag.at.map((p, j) => [p.x, p.y, p.z, 1, cols[j], flag.yaw[j]])); inner.push(flag.mesh); skin.flags = flag.mesh; }
    const eul = new THREE.Euler();
    const tick = t => {
        for (let k = 0; k < flag.at.length; k++) { q4.setFromEuler(eul.set(0, flag.yaw[k], Math.sin(t * 3 + flag.ph[k]) * 0.12)); flag.mesh.setMatrixAt(k, m4.compose(flag.at[k], q4, s4.set(1, 1, 1))); }
        flag.mesh.instanceMatrix.needsUpdate = true;
    };
    // 안쪽 난간 뒤 덤불과 꽃 무더기
    { const n = Math.round(P / 2.4), bm = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.55, 0), new THREE.MeshLambertMaterial({}), n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
        for (let k = 0; k < n; k++) {
            path(k / n * P + rnd(), -2.6 - rnd() * 1.2, o); const s_ = 0.55 + rnd() * 0.5; sc.set(s_ * 1.3, s_ * 0.8, s_); p.set(o.x, 0.3 * s_, o.z); q.setFromAxisAngle(up, rnd() * 6); m.compose(p, q, sc); bm.setMatrixAt(k, m);
            if (rnd() < 0.22) col.set([0xe84a6a, 0xf2c230, 0xb05ad0, 0xff8a3d][k % 4]); else col.setHSL(0.27 + rnd() * 0.07, 0.45, 0.28 + rnd() * 0.12);
            bm.setColorAt(k, col);
        }
        bm.instanceColor.needsUpdate = true; skin.bushes = add(bm); }
    // 안마당: 결승선 맞은편 꽃밭과 전광판
    let board;
    { path(FIN, -6, o); const cols = [0xe84a6a, 0xf2c230, 0xf2efe6, 0xb05ad0, 0xff8a3d], fl = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.16, 0), new THREE.MeshLambertMaterial(), 600), m = new THREE.Matrix4(), col = new THREE.Color();
        for (let k = 0; k < 600; k++) { const x = o.x + (rnd() - 0.5) * S * 0.5, z = o.z - rnd() * 5; m.makeTranslation(x, 0.12, z); fl.setMatrixAt(k, m); fl.setColorAt(k, col.set(cols[Math.abs(Math.floor(x * 0.35)) % 5])); }
        fl.instanceColor.needsUpdate = true; skin.flowers = add(fl);
        path(FIN - 18 * C.PACE / 2, -24, o);
        const bd = add(new THREE.Mesh(new THREE.BoxGeometry(14, 5.2, 0.5), lam(0x2a1f14))); bd.position.set(o.x, 4.2, o.z);
        board = add(new THREE.Mesh(new THREE.PlaneGeometry(13, 4.4), new THREE.MeshBasicMaterial({ map: canTex(512, 176, (g, w, h) => { g.fillStyle = '#1d3a2a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#e0a82e'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16); g.fillStyle = '#efe3c6'; g.font = "bold 80px 'Black Han Sans',sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(BOARD_TEXT, w / 2, h / 2 + 4); }) })));
        board.position.set(o.x, 4.2, o.z + 0.26);
        for (const dx of [-5, 5]) { const lg = add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 2, 0.4), lam(0x2a1f14))); lg.position.set(o.x + dx, 0.9, o.z); } }
    // 안마당 연못과 정자, 굽이 안쪽 나무숲, 맞은편 관중석 양옆 장터 천막
    let innerTrees;
    {
        const pond = add(new THREE.Mesh(new THREE.CircleGeometry(1, 40), lam(0x5a9ec4))); pond.scale.set(S * 0.17, RA * 0.38, 1); pond.rotation.x = -Math.PI / 2; pond.position.set(-S * 0.1, 0.04, -RA * 0.15); pond.receiveShadow = true;
        const rim = add(new THREE.Mesh(new THREE.RingGeometry(1, 1.06, 40), lam(0xb8ad96))); rim.scale.copy(pond.scale); rim.rotation.x = -Math.PI / 2; rim.position.set(pond.position.x, 0.05, pond.position.z);
        const g = add(new THREE.Group()); g.position.set(-S * 0.1 + S * 0.17 * 0.75, 0, -RA * 0.15 - RA * 0.38 * 0.4);
        const fl = new THREE.Mesh(new THREE.BoxGeometry(5, 0.5, 5), lam(0x9a7a52)); fl.position.y = 0.25; g.add(fl);
        { const pp = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.16, 2.6, 8), lam(0xa8382a), 4);
            [[-2.1, -2.1], [2.1, -2.1], [-2.1, 2.1], [2.1, 2.1]].forEach(([dx, dz], k) => pp.setMatrixAt(k, m4.makeTranslation(dx, 1.8, dz))); g.add(pp); }
        const rf = new THREE.Mesh(new THREE.ConeGeometry(4.4, 1.8, 4), lam(0x3b4048)); rf.position.y = 3.9; rf.rotation.y = Math.PI / 4; g.add(rf);
        const n = 36, tm = new THREE.InstancedMesh(new THREE.ConeGeometry(1.6, 4.2, 7), lam(0x4a7a3a), n), tr = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.25, 1.2, 6), lam(0x6a4a2a), n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
        for (let k = 0; k < n; k++) { const sd = k % 2 ? 1 : -1, a = rnd() * Math.PI * 2, r = 4 + rnd() * (RA - 8); const x = sd * S / 2 + Math.cos(a) * r * 0.8, z = Math.sin(a) * r; const s_ = 0.7 + rnd() * 0.6; sc.set(s_, s_, s_);
            p.set(x, 1.2 * s_ + 2.1 * s_, z); m.compose(p, q, sc); tm.setMatrixAt(k, m); tm.setColorAt(k, col.setHSL(0.28 + rnd() * 0.06, 0.38, 0.3 + rnd() * 0.1)); p.set(x, 0.6 * s_, z); m.compose(p, q, sc); tr.setMatrixAt(k, m); }
        add(tm, tr); innerTrees = [tm, tr]; inner.push(tm, tr);
        const tb = [], tr2 = []; let k = 0;
        for (const [a, b] of [[0.05, 0.16], [0.84, 0.95]]) for (let u = a; u <= b + 0.001; u += (b - a) / 2) { const x = -S / 2 + S * u, z = -(z0 + 5 + (k % 2) * 3); tb.push([x, 0.7, z]); tr2.push([x, 2.3, z, 1, [0xc0392b, 0x2f5fa8, 0xe0b02e][k % 3]]); k++; }
        inst(new THREE.CylinderGeometry(1.7, 1.7, 1.4, 8, 1, true), new THREE.MeshLambertMaterial({ color: 0xf2efe6, side: THREE.DoubleSide }), tb);
        skin.tents = inst(new THREE.ConeGeometry(2.1, 1.8, 8), new THREE.MeshLambertMaterial(), tr2);
    }
    // 타원형 숲의 안쪽 경계가 가장 바깥 레인·관중석과 겹치지 않게 한다.
    const forestX = S / 2 + RA + TW + 18, forestZ = RA + TW + 34;
    { const n = 240, tm = new THREE.InstancedMesh(new THREE.ConeGeometry(2.2, 6, 7), lam(0x3f6b34), n), tr = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.3, 1.6, 6), lam(0x6a4a2a), n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
        for (let k = 0; k < n; k++) { const a = rnd() * Math.PI * 2, r = rnd() * 90, x = Math.cos(a) * (forestX + r), z = Math.sin(a) * (forestZ + r); const sc = 0.7 + rnd() * 0.9; s.set(sc, sc * (0.8 + rnd() * 0.5), sc); p.set(x, 3 * s.y + 1.4, z); m.compose(p, q, s); tm.setMatrixAt(k, m); tm.setColorAt(k, col.setHSL(0.27 + rnd() * 0.06, 0.35, 0.25 + rnd() * 0.12)); p.set(x, 0.8, z); s.set(sc, sc, sc); m.compose(p, q, s); tr.setMatrixAt(k, m); }
        add(tm, tr); skin.pines = [innerTrees[0], tm];
        const mts = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6), new THREE.MeshLambertMaterial(), 14);
        for (let k = 0; k < 14; k++) { const a = k / 14 * Math.PI * 2, r = 330 + rnd() * 60, h = 40 + rnd() * 60, w = 55 + rnd() * 40; mts.setMatrixAt(k, m4.compose(p4.set(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r), q4.identity(), s4.set(w, h, w))); mts.setColorAt(k, c4.setHSL(0.3, 0.18, 0.36 + rnd() * 0.08)); }
        skin.hills = add(mts); }
    // 출발문(레인 수만큼 칸)
    const gate = add(new THREE.Group()), doors = [];
    const wg = new THREE.BoxGeometry(0.12, 1.6, 1.4), wm = lam(0x2f7a4a), dg = new THREE.BoxGeometry(C.LANE_W * 0.96, 0.09, 0.06), dm = lam(0xd8e0d0), walls = new THREE.InstancedMesh(wg, wm, NL + 1);
    const top = new THREE.Mesh(new THREE.BoxGeometry(C.LANE_W * NL + 0.4, 0.4, 1.6), lam(0x245e38));
    skin.gate = [walls, top];
    const placeGate = start => {
        gate.clear(); gate.visible = true; doors.length = 0; path(start, 0, o); const ang = Math.atan2(o.tx, o.tz);
        q4.setFromAxisAngle(UP, ang);
        for (let k = 0; k <= NL; k++) { path(start - 0.6, k * C.LANE_W - C.LANE_W / 2, o); walls.setMatrixAt(k, m4.compose(p4.set(o.x, 0.8, o.z), q4, s4.set(1, 1, 1))); }
        walls.instanceMatrix.needsUpdate = true; walls.computeBoundingSphere(); gate.add(walls);
        path(start - 0.6, (NL - 1) * C.LANE_W / 2, o);
        top.position.set(o.x, 1.8, o.z); top.rotation.y = ang; gate.add(top);
        for (let k = 0; k < NL; k++) { path(start + 0.05, k * C.LANE_W, o); const piv = new THREE.Group(); piv.position.set(o.x, 0, o.z); piv.rotation.y = ang; piv.userData.base = ang; const d = new THREE.Mesh(dg, dm); d.position.y = 0.3; piv.add(d); gate.add(piv); doors.push(piv); }
    };
    // 단상: 결승선 뒤 주로 가운데, 1·2·3등 단. 2등은 1등 왼쪽, 3등은 오른쪽(카메라에서 보아)
    const PODL = TW / 2 - 1.2, podium = add(new THREE.Group()); podium.visible = false;
    { const Pd = PODIUM; path(FIN + Pd.at, PODL, o); podium.position.set(o.x, 0, o.z); podium.rotation.y = Math.atan2(o.tx, o.tz);
        Pd.h.forEach((h, k) => {
            const face = new THREE.MeshLambertMaterial({ map: canTex(128, Math.max(32, Math.round(128 * h / Pd.w)), (g, w, hh) => { g.fillStyle = k ? '#efe3c6' : '#e0a82e'; g.fillRect(0, 0, w, hh); g.strokeStyle = '#2a1f14'; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, hh - 8); g.fillStyle = '#2a1f14'; g.font = `${Math.min(hh * 0.7, 80)}px 'Black Han Sans',sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(k + 1, w / 2, hh / 2 + 4); }) }), side = lam(k ? 0xcdbf9f : 0xc89428);
            const b = new THREE.Mesh(new THREE.BoxGeometry(Pd.w, h, Pd.w), [side, side, lam(k ? 0xdccfb0 : 0xe8b84a), side, face, side]); b.position.set([0, -1, 1][k] * Pd.w, h / 2, 0); b.castShadow = b.receiveShadow = true; podium.add(b);
        }); }
    return { group, TW, crowdSpots, tick, innerTrees, inner, dirtMat, gate, doors, placeGate, podium, PODL, board, skin };

    function ribbon(l0, l1, y, mat, n) {
        const pos = [], uv = [], idx = [], q = {};
        for (let k = 0; k <= n; k++) {
            const u = k / n * P;
            for (const [j, l] of [[0, l0], [1, l1]]) { path(u, l, q); pos.push(q.x, y, q.z); uv.push(u / 6, j * (l1 - l0) / 6); }
            if (k) { const a = (k - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
        const m = new THREE.Mesh(g, mat); m.receiveShadow = true; return m;
    }
}

export function disposeTree(root) {
    root.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        for (const m of [].concat(o.material || [])) { if (m.map) m.map.dispose(); m.dispose(); }
    });
}

// 아이템 모양(로우폴리): 솔방울·고추
export function itemMesh(k) {
    const g = new THREE.Group(), lam = c => new THREE.MeshLambertMaterial({ color: c });
    if (k === 'throw') {
        const b = new THREE.Mesh(new THREE.DodecahedronGeometry(0.075, 0), lam(0xc07a32)); b.scale.set(1, 1.4, 1); g.add(b);
        for (let i = 0; i < 6; i++) { const sc = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.05, 4), lam(0x6b4220)); const a = i / 6 * Math.PI * 2; sc.position.set(Math.cos(a) * 0.06, (i % 2 ? 0.03 : -0.03), Math.sin(a) * 0.06); sc.lookAt(sc.position.clone().multiplyScalar(3)); sc.rotateX(Math.PI / 2); g.add(sc); }
    } else {
        const b = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.17, 6), lam(0xd8281c)); b.rotation.x = Math.PI; g.add(b);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.025, 0.025, 6), lam(0x3f8a2a)); cap.position.y = 0.09; g.add(cap);
    }
    g.traverse(q => { if (q.isMesh) q.castShadow = true; });
    return g;
}
