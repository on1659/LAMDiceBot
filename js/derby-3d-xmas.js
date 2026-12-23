// 데리스 크리스마스 경기장(트리·눈·빨간 장식) — 관리자 이벤트 문자열이 1225 일 때만 꾸민다(js/derby-3d.js setChristmas). 그림뿐이라 결과·시간표와 무관하다.
// 나무 한 그루 = 몸(물결치는 잎 네 겹·금줄·방울·선물 상자, 꼭짓점 색) + 불빛(전구·별, 전구마다 밝아지는 때가 다르다). 나무 무리 하나가 그림 호출 2번이다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canTex, seeded } from './derby-3d-world.js';

const C = window.DerbyCourse;
// 잎 층(아래부터): [반지름, 밑단 높이, 높이, 물결 수] m, 마지막에 TREE 배 — 별 끝까지 약 4.8 m
const TIERS = [[1.3, 0.63, 1.4, 9], [1.05, 1.23, 1.26, 8], [0.81, 1.83, 1.12, 7], [0.56, 2.43, 0.98, 6]], TREE = 1.2;
// 잎 옆모습(아래→위): [반지름 비율, 높이 비율, 색] — 밑단 속은 어둡고 배가 밝고 위층 아래는 그늘
const LEAF = [[0.72, 0.02, 0x142f23], [1, 0.08, 0x3a7f3e], [0.94, 0.21, 0x56a357], [0.62, 0.53, 0x37824a], [0, 1, 0x205849]], TIP = 0x82be5b;
const TRUNK = 0x854526, GOLD = 0xffbf2c, BERRY = 0xed3543, ORANGE = 0xff8909, CREAM = 0xffefb3, TEAL = 0x198b91;
const GIFTS = [[-0.86, 0.77, 0.53, 0.42, -0.23, BERRY, GOLD], [-0.33, 1.15, 0.36, 0.31, 0.21, CREAM, BERRY], [0.8, 0.82, 0.46, 0.47, 0.27, TEAL, GOLD], [0.28, -1.12, 0.42, 0.36, -0.26, BERRY, CREAM], [-0.7, -0.9, 0.4, 0.42, 0.3, TEAL, GOLD]];   // [x, z, 너비, 높이, 돌림, 상자, 리본]
// 자리 [한 바퀴 위치 u m, 레인(음수 = 안마당, m), 크기 배율]. 결승·도착 뒤 카메라가 서는 자리(결승선 앞~뒤 40 m)와 놀이 무리(u 10·215·290)는 비운다
const RING = [22, 38, 54, 112, 132, 152, 172, 190, 205, 228, 246, 264, 306, 322].map((u, k) => [u, -4.6, 1 + (k % 3) * 0.12]);
const BIG = [C.FIN + 2, -26, 2.7];                       // 안마당 한가운데 큰 나무
// 두 굽이 바깥(관중석 없는 곳)에 둘러선 숲: [u, 바깥 난간에서 밖으로 m, 크기]. 옆에서 찍는 카메라보다 멀리 둔다
const BEND = C.S + Math.PI * C.RA / 2;
const OUTER = [0, C.P / 2].flatMap(at => [-4, -3, -2, -1, 0, 1, 2, 3, 4].map(k => [(BEND + at + k * 9) % C.P, 13 + (k & 1) * 4, 1.5 + (k & 1) * 0.35]));
const BACK = 9, SIDE = [-3.7, 2.3];                      // 출발문·단상 양옆 한 쌍: 뒤로 m, [안쪽 레인, 바깥 난간에서 밖으로 m]
// 대기 화면(늘 코스 0 출발문) 뒤로 굽이 바깥에 늘어선 줄: [문 뒤 m, 바깥 난간에서 밖으로 m, 크기]
const LINE = [[2.5, 2.7, 1], [7, 3.3, 1.1], [10.5, 2.5, 1], [14.5, 3.7, 1.2], [18.5, 2.7, 1.05], [23, 4.1, 1.2]];

const col = new THREE.Color(), dir = a => [Math.sin(a), Math.cos(a)];
// 도형 조각을 옮기고 한 색으로 칠한다. ph = 전구가 밝아지는 때(0~1, -1 = 늘 켜짐, 없으면 몸 조각)
function bit(g, x, y, z, hex, { ph, ry = 0 } = {}) {
    g = g.index ? g.toNonIndexed() : g;
    const n = g.attributes.position.count, c = new Float32Array(n * 3); col.set(hex); for (let i = 0; i < n; i++) col.toArray(c, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv');
    if (ph != null) g.setAttribute('ph', new THREE.BufferAttribute(new Float32Array(n).fill(ph), 1));
    return g.rotateY(ry).translate(x, y, z);
}
const ball = (r, near) => { const g = near ? new THREE.OctahedronGeometry(r, 1) : new THREE.IcosahedronGeometry(r, 0); g.setAttribute('normal', g.attributes.position.clone()); g.normalizeNormals(); return g; };   // 면은 적고 둥글게 보이게
const wave = (a, k) => 0.06 * Math.cos((a + 0.18 * k) * TIERS[k][3]) + 0.027 * Math.sin(a * 5 + 0.18 * k);   // 밑단 물결(+ = 처진 자락)
// 잎 한 층: 옆모습을 한 바퀴 돌리고 밑단을 물결로 늘어뜨린다. seg = 자락 하나를 나누는 조각 수
function skirt(k, seg) {
    const [R, y, h, lobes] = TIERS[k], n = lobes * seg, pos = [], c = [], idx = [];
    LEAF.forEach(([pr, py, hex], j) => {
        for (let i = 0; i < n; i++) {
            const a = i / n * Math.PI * 2 - 0.18 * k, [sx, cz] = dir(a), w = wave(a, k), r = R * pr * (1 + 0.53 * w);
            pos.push(sx * r, y + py * h - w * pr, cz * r);
            col.set(k === 3 && j === LEAF.length - 1 ? TIP : hex).multiplyScalar(1 + Math.cos((a + 0.18 * k) * lobes) * 0.16).toArray(c, c.length);
        }
    });
    for (let j = 0; j < LEAF.length - 1; j++) for (let i = 0; i < n; i++) {
        const a = j * n + i, b = j * n + (i + 1) % n; idx.push(a, b, a + n); if (j < LEAF.length - 2) idx.push(b, b + n, a + n);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g.toNonIndexed();
}
// 금줄이 지나는 자리(전구도 여기 단다)
function cord(k, a) {
    const [R, y, h] = TIERS[k], drop = 0.29 - 0.082 * Math.cos((a + 0.18 * k) * (6 - k)), [x, z] = dir(a), r = R * (1.15 - drop - 0.35 * wave(a, k)) + 0.06;
    return [x * r, y + drop * h, z * r];
}
function ribbon(k, steps) {
    const pos = [];
    for (let i = 0; i < steps; i++) {
        const p = cord(k, i / steps * Math.PI * 2), q = cord(k, (i + 1) / steps * Math.PI * 2), w = 0.022;
        pos.push(p[0], p[1] - w, p[2], q[0], q[1] - w, q[2], p[0], p[1] + w, p[2], q[0], q[1] - w, q[2], q[0], q[1] + w, q[2], p[0], p[1] + w, p[2]);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return bit(g, 0, 0, 0, GOLD);
}
// 별: 두께가 있는 오각별 둘을 엇갈려 어느 쪽에서 봐도 별로 보이게
function starBits(y, r) {
    const pos = [], P = k => { const a = k / 10 * Math.PI * 2, q = k % 2 ? r * 0.48 : r; return [Math.sin(a) * q, Math.cos(a) * q, 0]; };
    for (const s of [1, -1]) for (let k = 0; k < 10; k++) pos.push(0, 0, s * r * 0.36, ...P(s > 0 ? k + 1 : k), ...P(s > 0 ? k : k + 1));
    return [0, Math.PI / 2].map(ry => {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
        const b = bit(g, 0, y, 0, 0xffe05a, { ph: -1, ry }), c = b.attributes.color;
        for (let i = 0; i < c.count; i++) if (Math.floor(i / 3) % 2) c.setXYZ(i, c.getX(i), c.getY(i) * 0.6, c.getZ(i) * 0.25);   // 면을 번갈아 어둡게 — 각진 별
        return b;
    });
}
// near = 출발문·단상·대기 화면처럼 가까이 보이는 나무. 둘레 나무는 자락과 줄을 덜 나누고 상자 뚜껑·매듭을 뺀다
function treeGeometry(near) {
    const body = [bit(new THREE.CylinderGeometry(0.17, 0.2, 0.9, 8, 1, true), 0, 0.45, 0, TRUNK)], glow = [];
    TIERS.forEach(([R, y, h, lobes], k) => {
        body.push(skirt(k, near ? 4 : 2), ribbon(k, (18 - k * 3) * (near ? 2 : 1)));
        for (let i = 0; i < lobes; i++) { const [x, z] = dir(i / lobes * Math.PI * 2 - 0.18 * k), odd = (i + k) % 2, r = (odd ? 0.1 : 0.125) - k * 0.008; body.push(bit(ball(r, near), x * (R + 0.02), y + 0.03, z * (R + 0.02), odd ? BERRY : ORANGE)); }
        const n = 9 - k; for (let i = 0; i < n; i++) { const p = cord(k, i / n * Math.PI * 2), big = i % 3 ? 1 : 1.5; glow.push(bit(new THREE.OctahedronGeometry(0.052).scale(big, big * 1.25, big), ...p, 0xffffff, { ph: (i + k) % 3 / 3 })); }
    });
    for (const [x, z, w, h, ry, box, band] of GIFTS) {
        const put = (sx, sy, sz, y, hex) => body.push(bit(new THREE.BoxGeometry(sx, sy, sz), x, y, z, hex, { ry: 0 }).translate(-x, 0, -z).rotateY(ry).translate(x, 0, z));
        put(w, h, w, h / 2, box); put(w * 0.18, h * 1.02, w * 1.08, h * 0.51, band); put(w * 1.08, h * 1.03, w * 0.18, h * 0.51, band);
        if (near) { put(w * 1.06, h * 0.2, w * 1.06, h * 0.9, box); for (const s of [-1, 1]) body.push(bit(ball(0.1, true).scale(1.7 * w * 2, 0.7 * w * 2, w * 2), x + s * w * 0.16, h + w * 0.1, z, band)); }
    }
    const [, y, h] = TIERS[3]; glow.push(...starBits(y + h + 0.27, 0.36));
    return [mergeGeometries(body).scale(TREE, TREE, TREE), mergeGeometries(glow).scale(TREE, TREE, TREE)];
}

// 경기장 stage(js/derby-3d-world.js buildStage)에 트리를 세운다. 반환: { show(켜기·끄기 — 트리·눈·경기장 색), atGate(출발 위치), tick(시계 초, 출발 직후인지) }
// 경기장 옷 갈아입히기 — 눈밭, 빨강·흰·금 천과 깃발, 사탕 줄무늬 난간, 빨간 출발문·지붕, 눈 쌓인 나무. on=false 면 원래 색으로 되돌린다
const RED = 0xc4161f, WINE = 0x9c1420, SNOW = 0xf4f8fc, GREEN = 0x1f7a3f, CLOTH = [RED, SNOW, RED, GOLD];
function dresser(k, dirtMat) {
    const swaps = [];
    const paint = (m, hex, map = m.map) => swaps.push([[hex, map], [m.color.getHex(), m.map], ([h, t]) => { m.color.setHex(h); m.map = t; }]);
    const tint = (im, pick) => {
        const n = im.count, was = im.instanceColor ? im.instanceColor.array.slice() : new Float32Array(n * 3).fill(1), now = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) col.set(pick(i)).toArray(now, i * 3);
        if (!im.instanceColor) im.instanceColor = new THREE.InstancedBufferAttribute(was.slice(), 3);
        swaps.push([now, was, a => { im.instanceColor.array.set(a); im.instanceColor.needsUpdate = true; }]);
    };
    const snowT = rep => canTex(256, 256, (g, w, h) => {
        g.fillStyle = '#e4edf6'; g.fillRect(0, 0, w, h);
        for (let i = 0; i < 90; i++) { const x = i * 97 % w, y = i * 151 % h; g.fillStyle = i % 3 ? 'rgba(255,255,255,0.6)' : 'rgba(178,200,224,0.45)'; g.beginPath(); g.ellipse(x, y, 5 + i % 9, 2 + i % 4, 0, 0, 7); g.fill(); }
    }, rep);
    const old = k.ground.material.map.repeat;
    paint(k.ground.material, 0xffffff, snowT([old.x, old.y])); paint(k.infield.material, 0xffffff, snowT([0.08, 0.08]));
    // 빨간 주로 — 무늬만 바꾼다(색은 진흙 판에서 js/derby-3d.js 가 곱한다)
    const track = canTex(256, 256, (g, w, h) => {
        g.fillStyle = '#a5423a'; g.fillRect(0, 0, w, h);
        for (let i = 0; i < 80; i++) { const x = i * 89 % w, y = i * 167 % h; g.fillStyle = i % 4 ? 'rgba(146,48,44,0.45)' : 'rgba(240,226,220,0.5)'; g.beginPath(); g.ellipse(x, y, 3 + i % 6, 2 + i % 3, 0, 0, 7); g.fill(); }
    });
    swaps.push([track, dirtMat.map, t => { dirtMat.map = t; }]);
    const candy = canTex(32, 32, (g, w, h) => { g.fillStyle = '#fffaf4'; g.fillRect(0, 0, w, h); g.fillStyle = '#d0141f'; g.beginPath(); g.moveTo(0, 0); g.lineTo(16, 0); g.lineTo(32, 32); g.lineTo(16, 32); g.fill(); }, [Math.round(C.P / 1.6), 1]);
    const candyM = new THREE.MeshLambertMaterial({ map: candy });
    for (const r of k.rails) swaps.push([candyM, r.material, m => { r.material = m; }]);
    for (const im of k.posts) tint(im, i => i % 2 ? RED : 0xffffff);
    for (const m of k.roofs) paint(m.material, m === k.roofs[0] || m === k.roofs[2] ? WINE : SNOW);
    for (const im of [k.banners, k.flags]) tint(im, i => CLOTH[i % 4]);
    tint(k.tents, i => i % 2 ? RED : GREEN);
    tint(k.bushes, i => i % 5 === 0 ? RED : i % 5 === 3 ? 0x2f7a45 : SNOW);
    tint(k.flowers, i => [RED, SNOW, GOLD, RED, GREEN][i % 5]);
    for (const im of k.pines) { paint(im.material, 0xffffff); tint(im, i => [0x2f6b4a, 0xdfeaf2, 0x3b7a55, 0xb9d3cf][i % 4]); }
    tint(k.hills, i => i % 2 ? 0xe6eef6 : 0xd3e0ee);
    paint(k.gate[0].material, RED); paint(k.gate[1].material, WINE);
    return on => { for (const [now, was, set] of swaps) set(on ? now : was); };
}
// 내리는 눈 — 카메라 둘레 상자 안에서만 돌고 도는 점 700 개(그림 호출 1번, 자리는 셰이더가 시계로 계산)
function snowfall(time) {
    const rnd = seeded(1225), n = 700, pos = new Float32Array(n * 3).map(() => rnd());
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(g, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: { t: time },
        vertexShader: `uniform float t;varying float a;const vec3 B=vec3(44.,20.,44.);
            void main(){vec3 p=position*B;p.y-=t*(1.6+position.x*1.2);p.x+=sin(t*.7+position.z*40.)*.6;p=mod(p-cameraPosition+B*.5,B)-B*.5+cameraPosition;
            vec4 v=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*v;a=smoothstep(3.,7.,-v.z)*.85;gl_PointSize=clamp(150./-v.z,3.5,13.);}`,
        fragmentShader: 'varying float a;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(1.,1.,1.,a*(1.-smoothstep(.3,.5,d)));}'
    }));
    pts.frustumCulled = false; return pts;
}

export function buildXmas(stage) {
    const root = new THREE.Group(), time = { value: 0 }, near = treeGeometry(true), far = treeGeometry(false);
    const bodyM = new THREE.MeshLambertMaterial({ vertexColors: true }), glowM = new THREE.MeshBasicMaterial({ vertexColors: true });
    glowM.onBeforeCompile = s => {
        s.uniforms.xt = time;
        s.vertexShader = 'attribute float ph;uniform float xt;\n' + s.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nif(ph>=0.)vColor.rgb=mix(vec3(1.,.42,.04),vec3(1.,1.,.72),.5+.5*sin(xt*3.9+ph*6.2832));');
    };
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), o = {};
    const place = (grove, list) => {
        list.forEach(([u, lane, size], k) => {
            C.path(u, lane, o); m.compose(p.set(o.x, 0, o.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, u * 1.7 + lane), s.setScalar(size));
            for (const im of grove.children) im.setMatrixAt(k, m);
        });
        for (const im of grove.children) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); }
    };
    const grove = (geo, list) => { const g = new THREE.Group(); g.add(new THREE.InstancedMesh(geo[0], bodyM, list.length), new THREE.InstancedMesh(geo[1], glowM, list.length)); place(g, list); root.add(g); return g; };
    const pair = u => [[u - BACK, SIDE[0], 1.05], [u - BACK, stage.TW + SIDE[1], 1.05]];
    const wait = C.startOf(C.COURSES[0]), line = LINE.map(([back, out, size]) => [wait - back, stage.TW + out, size]);
    // 대기 줄은 문이 코스 0 자리일 때만. 그때 바깥쪽 한 쌍은 줄과 겹치니 줄 나무가 대신한다
    const atGate = start => start === wait ? [pair(start)[0], ...line] : pair(start);
    const ring = grove(far, [...RING, BIG, ...OUTER.map(([u, out, size]) => [u, stage.TW + out, size])]), gate = grove(near, atGate(wait)), podium = grove(near, pair(C.FIN + 4));
    stage.inner.push(...ring.children);   // 안쪽 난간 곁이라 위에서 보는 화면에서는 깃대·나무와 같이 빠진다
    root.add(snowfall(time));
    stage.group.add(root);
    const dress = dresser(stage.skin, stage.dirtMat);
    return {
        show(on) { root.visible = on; dress(on); },
        atGate(start) { const list = atGate(start); for (const im of gate.children) im.count = list.length; place(gate, list); },
        // starting = 출발 직후 정면 화면. 문은 컷보다 조금 먼저 사라지므로 나무는 컷이 바뀔 때까지 둔다
        tick(t, starting) { time.value = t; gate.visible = stage.gate.visible || (starting && gate.visible); podium.visible = stage.podium.visible; }   // 바깥 난간 쪽 나무는 옆에서 찍는 카메라 길이라 출발·단상 화면에만 세운다
    };
}
