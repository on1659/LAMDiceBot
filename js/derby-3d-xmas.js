// 데리스 크리스마스 트리 — 관리자 이벤트 문자열이 1225 일 때만 경기장에 세운다(js/derby-3d.js setChristmas). 그림뿐이라 결과·시간표와 무관하다.
// 나무 한 그루 = 몸(잎 층·눈·방울·선물 상자, 꼭짓점 색) + 불빛(전구·별, 전구마다 깜빡이는 때가 다르다). 나무 무리 하나가 그림 호출 2번이다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const C = window.DerbyCourse;
// 잎 층(아래부터): [반지름, 높이, 밑면 높이, 방울 수, 전구 수] m — 별까지 약 4.6 m
const TIERS = [[1.5, 1.6, 0.5, 7, 11], [1.2, 1.4, 1.4, 6, 9], [0.9, 1.2, 2.25, 5, 7], [0.6, 1, 3, 3, 5]];
const SEG = 14, SNOW = 0.64;   // 층 둘레 조각 수(짝수 — 하나 걸러 들쭉날쭉), 눈이 덮는 비율(층 꼭대기부터)
const LEAF = [0x17573a, 0x2c8a52], WHITE = 0xdfe9ee, TRUNK = 0x6a4a2a, GOLD = 0xffd24a;
const BALLS = [0xd8362a, 0xf0b428, 0x3f78d8, 0xe9e2f2], BULBS = [0xffe27a, 0xff6a5a, 0x7ad0ff, 0xffa8d8, 0x9cf08a];
const GIFTS = [[0.95, 0.4, 0.5, 0xc8322a, GOLD], [2.3, 0.35, 0.42, 0x2f6fc4, WHITE], [3.9, 0.45, 0.46, 0xe8b23a, 0xc8322a], [5.3, 0.34, 0.4, 0x8a4ac0, GOLD]];   // [둘레 각, 높이, 너비, 상자, 끈]
// 자리 [한 바퀴 위치 u m, 레인(음수 = 안마당, m), 크기 배율]. 결승 카메라가 서는 자리(결승선 앞뒤)와 놀이 무리(u 10·215·290)는 비운다
const RING = [22, 38, 54, 92, 112, 132, 152, 172, 190, 205, 228, 246, 264, 306, 322].map((u, k) => [u, -4.6, 1 + (k % 3) * 0.12]);
const BIG = [C.FIN + 2, -26, 2.7];                       // 안마당 한가운데 큰 나무
const BACK = 9, SIDE = [-3.7, 2.3];                      // 출발문·단상 양옆 한 쌍: 뒤로 m, [안쪽 레인, 바깥 난간에서 밖으로 m]

const col = new THREE.Color(), low = new THREE.Color();
// 도형 조각을 옮기고 칠한다(edge 를 주면 아래쪽 꼭짓점은 그 색). ph = 깜빡이는 때(-1 = 늘 켜짐, 없으면 몸 조각)
function bit(g, x, y, z, hex, { edge, ph, ry = 0 } = {}) {
    g = g.index ? g.toNonIndexed() : g;
    g.computeBoundingBox();
    const p = g.attributes.position, n = p.count, c = new Float32Array(n * 3), y0 = g.boundingBox.min.y, y1 = g.boundingBox.max.y;
    for (let i = 0; i < n; i++) {
        col.set(hex); if (edge != null) col.lerp(low.set(edge), (y1 - p.getY(i)) / (y1 - y0));
        col.toArray(c, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv');
    if (ph != null) g.setAttribute('ph', new THREE.BufferAttribute(new Float32Array(n).fill(ph), 1));
    return g.rotateY(ry).translate(x, y, z);
}
// 밑단이 들쭉날쭉한 고깔(잎·눈): 하나 걸러 한 꼭짓점을 안으로 당기고 올린다
function skirt(r, h, dip) {
    const g = new THREE.ConeGeometry(r, h, SEG), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), z = p.getZ(i); if (p.getY(i) > -h / 2 + 1e-4 || Math.hypot(x, z) < r * 0.5) continue;
        if (Math.round(Math.atan2(x, z) / (Math.PI * 2) * SEG + SEG) % 2) p.setXYZ(i, x * (1 - dip), p.getY(i) + h * dip * 0.9, z * (1 - dip));
    }
    return g;
}
// 별: 두께가 있는 오각별 둘을 엇갈려 어느 쪽에서 봐도 별로 보이게
function starBits(y, r) {
    const pos = [], P = k => { const a = k / 10 * Math.PI * 2, q = k % 2 ? r * 0.45 : r; return [Math.sin(a) * q, Math.cos(a) * q, 0]; };
    for (const s of [1, -1]) for (let k = 0; k < 10; k++) pos.push(0, 0, s * r * 0.34, ...P(s > 0 ? k + 1 : k), ...P(s > 0 ? k : k + 1));
    return [0, Math.PI / 2].map(ry => {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
        const b = bit(g, 0, y, 0, GOLD, { ph: -1, ry }), c = b.attributes.color;
        for (let i = 0; i < c.count; i++) if (Math.floor(i / 3) % 2) c.setXYZ(i, c.getX(i) * 0.82, c.getY(i) * 0.7, c.getZ(i) * 0.5);   // 면을 번갈아 어둡게 — 각진 별
        return b;
    });
}
function treeGeometry() {
    const body = [bit(new THREE.CylinderGeometry(1.75, 2, 0.1, 18), 0, 0.05, 0, WHITE), bit(new THREE.CylinderGeometry(0.17, 0.24, 0.6, 7), 0, 0.3, 0, TRUNK)], glow = [];
    TIERS.forEach(([r, h, y, balls, bulbs], k) => {
        const mid = y + h / 2, sh = h * SNOW, sr = r * SNOW;
        body.push(bit(skirt(r, h, 0.16), 0, mid, 0, LEAF[0], { edge: LEAF[1], ry: k * 0.4 }));
        body.push(bit(skirt(sr * 1.05, sh, 0.22), 0, y + h - sh / 2 + 0.03, 0, WHITE, { ry: k * 0.4 + 0.2 }));
        for (let i = 0; i < balls; i++) { const a = (i + k * 0.37) / balls * Math.PI * 2; body.push(bit(new THREE.IcosahedronGeometry(0.12, 1), Math.sin(a) * r * 0.9, y + 0.02, Math.cos(a) * r * 0.9, BALLS[(i + k) % BALLS.length])); }
        for (let i = 0; i < bulbs; i++) { const a = (i + 0.5 + k * 0.21) / bulbs * Math.PI * 2, q = 0.76 + (i % 2) * 0.1; glow.push(bit(new THREE.IcosahedronGeometry(0.07, 0), Math.sin(a) * r * q, y + h * (1 - q) + 0.07, Math.cos(a) * r * q, BULBS[(i + k) % BULBS.length], { ph: (i * 0.37 + k * 0.21) % 1 })); }
    });
    for (const [a, h, w, box, band] of GIFTS) {
        const x = Math.sin(a) * 1.35, z = Math.cos(a) * 1.35, y = 0.1 + h / 2;
        body.push(bit(new THREE.BoxGeometry(w, h, w), x, y, z, box, { ry: a }), bit(new THREE.BoxGeometry(w * 0.2, h + 0.03, w + 0.03), x, y, z, band, { ry: a }), bit(new THREE.BoxGeometry(w + 0.03, h + 0.03, w * 0.2), x, y, z, band, { ry: a }));
    }
    const [, h, y] = TIERS[TIERS.length - 1]; glow.push(...starBits(y + h + 0.26, 0.4));
    return [mergeGeometries(body), mergeGeometries(glow)];
}

// 경기장 stage(js/derby-3d-world.js buildStage)에 트리를 세운다. 반환: { root(보이기), atGate(출발 위치), tick(시계 초) }
export function buildXmas(stage) {
    const root = new THREE.Group(), time = { value: 0 }, [bodyG, glowG] = treeGeometry();
    const bodyM = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), glowM = new THREE.MeshBasicMaterial({ vertexColors: true });
    glowM.onBeforeCompile = s => {
        s.uniforms.xt = time;
        s.vertexShader = 'attribute float ph;uniform float xt;\n' + s.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nif(ph>=0.)vColor.rgb*=fract(xt*.6+ph)<.5?1.:.3;');
    };
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), o = {};
    const place = (grove, list) => {
        list.forEach(([u, lane, size], k) => {
            C.path(u, lane, o); m.compose(p.set(o.x, 0, o.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, u * 1.7 + lane), s.setScalar(size));
            for (const im of grove.children) im.setMatrixAt(k, m);
        });
        for (const im of grove.children) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); }
    };
    const grove = list => { const g = new THREE.Group(); g.add(new THREE.InstancedMesh(bodyG, bodyM, list.length), new THREE.InstancedMesh(glowG, glowM, list.length)); place(g, list); root.add(g); return g; };
    const pair = u => [[u - BACK, SIDE[0], 1.05], [u - BACK, stage.TW + SIDE[1], 1.05]];
    const ring = grove([...RING, BIG]), gate = grove(pair(0)), podium = grove(pair(C.FIN + 4));
    stage.inner.push(...ring.children);   // 안쪽 난간 곁이라 위에서 보는 화면에서는 깃대·나무와 같이 빠진다
    stage.group.add(root);
    return {
        root,
        atGate(start) { place(gate, pair(start)); },
        tick(t) { time.value = t; gate.visible = stage.gate.visible; podium.visible = stage.podium.visible; }   // 바깥 난간 쪽 나무는 옆에서 찍는 카메라 길이라 출발·단상 화면에만 세운다
    };
}
