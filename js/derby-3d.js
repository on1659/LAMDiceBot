// 데리스(derby) 3D 화면 — ES 모듈. 서버(socket/derby-sim.js)가 정한 타임라인을 재생만 한다.
// 주로 모양은 js/derby-course.js(window.DerbyCourse, 서버와 같은 파일), 동물·동작·부스터는 tools/deguri3d(README).
// js/derby.js(일반 스크립트)는 window.Derby3D 로만 부른다 — 준비되면 'derby3d-ready' 이벤트.
// 공정성: 결과에 닿는 값은 전부 타임라인에서 읽는다. 물방울·풍경 배치 같은 그림도 고정 시드 해시로 그린다(난수 함수 안 씀).
// 화면에 글자 없음(사용자 규칙 2026-11-24): 번호판·진행 막대·순위 칩·3·2·1 숫자만.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCharacter } from '/tools/deguri3d/crew/viewer/character.js';
import { makeMotion, STRIDE } from '/tools/deguri3d/race/motion.js';
import { makeBoostsAt } from '/tools/deguri3d/race/boosts.js';

const C = window.DerbyCourse;
const CREW = '/tools/deguri3d/crew/';
// README 3절 — 기존 시연 배율
const SCALE = { penguin: 1.21, cat: 1.06, panda: 1.11, ribbonpig: 1.21, rabbit: 1.18, hamster: 1.07, raccoon: 1.15, hedgehog: 1.04, turtle: 1.12, pufferfish: 1.10 };
// 번호판 12색(게임 그림 — 스킨과 무관). js/derby.js 결과 목록도 이 값을 쓴다
const PLATE_COLORS = ['#e8453c', '#2f7de1', '#f2b134', '#2e9e55', '#9257d6', '#ff8a2a', '#17aeb0', '#e8559a', '#5d6b82', '#8a5a36', '#23272f', '#a9b81f'];
const INNER = -0.8;                    // 안쪽 난간 = 반지름 RA 인 lane 값(path 의 r = RA + 0.8 + lane)
const OUTER = C.TRACK_W - 0.8;         // 바깥 난간
const COUNT_S = 4;                     // 3·2·1 (서버 countdownMs 4000)
const SLOW_RATE = 0.4, SLOW_SPAN = 1.0, CATCH_RATE = 1.5;   // 첫 골인 앞뒤 1초를 0.4배 → 1.5배로 따라잡기
const FINAL_CUT_D = C.LENGTH - 26;     // 선두가 여기 오면 마지막 직선 카메라로 자른다
const PODIUM_HOLD_S = 2.6;
const RANK_HOLD_MS = 400;             // 순위 칩 자리 바꿈 최소 간격             // 시상대 뒤 onFinish 까지
const PODIUM_U = C.FIN + 9, PODIUM_LANE = 6;
const MOBILE = matchMedia('(pointer: coarse)').matches || innerWidth <= 760;
const DPR_CAP = MOBILE ? 1.5 : 2;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
const TAU = Math.PI * 2;

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, t) => { const u = clamp((t - a) / (b - a)); return u * u * (3 - 2 * u); };
const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
function seeded(seed) { return () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296); }

// 동물 피부에 넓은 빛 띠 하나(시연 Race 와 같은 방식 — createCharacter 의 light 훅, 재질·외곽선은 그대로)
function sunlight(shader) {
    shader.vertexShader = 'varying float vLight;\n' + shader.vertexShader.replace('#include <defaultnormal_vertex>', `
    #include <defaultnormal_vertex>
    vec3 worldN = transformDirectionByInverseViewMatrix(normalize(transformedNormal), viewMatrix);
    vLight = dot(worldN, normalize(vec3(.52,1.,.46)));
 `);
    shader.fragmentShader = 'varying float vLight;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
    #include <color_fragment>
    diffuseColor.rgb *= mix(vec3(.68,.64,.69),vec3(1.08,1.055,1.01),smoothstep(-.68,.5,vLight));
    diffuseColor.rgb += .018 * smoothstep(.65,1.,vLight);
 `);
}

function canvasTexture(w, h, paint, repeat) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    paint(c.getContext('2d'), w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
}

// ─── 풍경 ─────────────────────────────────────────────
function buildWorld(scene) {
    const rand = seeded(2417);
    const pick = a => a[Math.floor(rand() * a.length)];
    scene.background = new THREE.Color(0xbfe9fb);
    scene.fog = new THREE.Fog(0xe9f5df, 70, 210);
    const sun = new THREE.DirectionalLight(0xffebca, 2.0);
    sun.position.set(30, 60, 20);
    scene.add(sun, new THREE.HemisphereLight(0xfffaff, 0xd9c7a2, 1.9));
    const sky = new THREE.Mesh(new THREE.SphereGeometry(320, 24, 14), new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        vertexShader: 'varying float h; void main(){h=normalize(position).y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `varying float h;
      void main(){gl_FragColor=vec4(mix(vec3(.80,.95,.93),vec3(.22,.62,.95),smoothstep(-.02,.45,h)),1.);
      #include <colorspace_fragment>
      }`
    }));
    sky.renderOrder = -20;
    scene.add(sky);

    // 풀밭
    const grass = canvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#a6d55a'; ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 1400; i++) {
            ctx.fillStyle = pick(['#86c24a40', '#f2ec7840', '#6aae4430']);
            ctx.beginPath(); ctx.ellipse(rand() * w, rand() * h, 1 + rand() * 7, 1 + rand() * 3, 0, 0, TAU); ctx.fill();
        }
    }, true);
    grass.repeat.set(40, 30);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 300), new THREE.MeshBasicMaterial({ map: grass }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02;
    scene.add(ground);

    // 흙 주로 — path 를 따라 한 장
    const dirt = canvasTexture(256, 512, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, w, 0);
        g.addColorStop(0, '#e6b073'); g.addColorStop(.05, '#f5cc8e'); g.addColorStop(.95, '#f5cc8e'); g.addColorStop(1, '#e6b073');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 2600; i++) {
            ctx.fillStyle = pick(['#fff0bc50', '#bd764130', '#cc80411e', '#f1a65c4a']);
            const r = rand() ** 4;
            ctx.beginPath(); ctx.ellipse(rand() * w, rand() * h, 1 + 6 * r, 1 + 3 * r, rand() - .5, 0, TAU); ctx.fill();
        }
        ctx.fillStyle = '#fff1c740';   // 레인 경계 옅은 선
        for (let k = 0; k <= C.MAX_LANES; k++) {
            const x = ((k - 0.5) * C.LANE_W - INNER) / (OUTER - INNER) * w;
            ctx.fillRect(x - 1, 0, 2, h);
        }
    }, true);
    scene.add(new THREE.Mesh(flatStrip(INNER, OUTER, 0.005, 8), new THREE.MeshBasicMaterial({ map: dirt, side: THREE.DoubleSide })));
    // 안쪽 풀밭 가장자리 띠(흰 석회선)
    scene.add(new THREE.Mesh(flatStrip(INNER - 0.25, INNER, 0.006, 8), new THREE.MeshBasicMaterial({ color: 0xfff6dc, side: THREE.DoubleSide })));
    scene.add(new THREE.Mesh(flatStrip(OUTER, OUTER + 0.25, 0.006, 8), new THREE.MeshBasicMaterial({ color: 0xfff6dc, side: THREE.DoubleSide })));

    // 난간 — 가로대는 띠, 기둥은 인스턴스
    const railMat = new THREE.MeshLambertMaterial({ color: 0xfffaf0, side: THREE.DoubleSide });
    for (const lane of [INNER - 0.12, OUTER + 0.12]) {
        scene.add(new THREE.Mesh(wallStrip(lane, 0.78, 0.9), railMat));
        scene.add(new THREE.Mesh(wallStrip(lane, 0.42, 0.5), railMat));
    }
    const batch = new Batch();
    const p = {};
    for (let u = 0; u < C.P; u += 2.4) {
        for (const lane of [INNER - 0.12, OUTER + 0.12]) {
            C.path(u, lane, p);
            batch.add(BOX, 0xfffaf0, p.x, 0.45, p.z, 0.1, 0.9, 0.1, Math.atan2(p.tx, p.tz));
        }
    }
    // 깃발 — 바깥 난간을 따라
    const FLAG_COLORS = [0xf8694e, 0xffc445, 0x4bb4d4, 0x45c49e, 0xff92aa];
    let fi = 0;
    for (let u = 4; u < C.P; u += 13) {
        C.path(u, OUTER + 1.2, p);
        batch.add(BOX, 0xf3ead8, p.x, 1.6, p.z, 0.07, 3.2, 0.07, 0);
        batch.add(PENNANT, FLAG_COLORS[fi++ % FLAG_COLORS.length], p.x, 2.85, p.z, 0.9, 0.55, 1, Math.atan2(p.tx, p.tz));
    }
    // 관중석 — 앞 직선 바깥
    const zr = C.RA + 0.8 + OUTER;
    for (let s = 0; s < 4; s++) {
        const z = zr + 4 + s * 1.3, y = 0.35 + s * 0.6;
        batch.add(BOX, s % 2 ? 0x2c7d66 : 0x3b9a7c, 0, y, z, 40, 1.4, 1.3, 0);
        for (let x = -19; x <= 19; x += 0.9) {
            if (rand() < 0.22) continue;
            const c = pick([0xf8694e, 0xffc445, 0x4bb4d4, 0x45c49e, 0xff92aa, 0xfff3d6, 0x8c6cf0]);
            batch.add(BOX, c, x + (rand() - .5) * .2, y + 0.65, z, 0.42, 0.5, 0.35, 0);
            batch.add(BALL, 0xffd9b0, x, y + 1.05, z, 0.3, 0.3, 0.3, 0);
        }
    }
    batch.add(BOX, 0xc94744, 0, 4.2, zr + 6.5, 42, 0.25, 6.5, 0);   // 지붕
    for (const x of [-20.5, 0, 20.5]) batch.add(BOX, 0xfffaf0, x, 2.1, zr + 8.7, 0.3, 4.2, 0.3, 0);
    // 나무 — 바깥 둘레와 안쪽 풀밭
    const treeAt = (x, z, s) => {
        batch.add(TRUNK, 0x9b6043, x, 0.6 * s, z, 0.35 * s, 1.2 * s, 0.35 * s, 0);
        batch.add(CROWN, pick([0x4fae4a, 0x63bd52, 0x3f9a45, 0x7cc65a]), x, 1.7 * s, z, 1.5 * s, 1.4 * s, 1.5 * s, rand() * TAU);
    };
    for (let u = 0; u < C.P; u += 5.5) {
        C.path(u, OUTER + 6 + rand() * 14, p);
        if (Math.abs(p.x) < 23 && p.z > 0) continue;   // 관중석 자리는 비운다
        treeAt(p.x, p.z, 1 + rand() * 0.9);
    }
    for (let i = 0; i < 14; i++) treeAt(-18 + rand() * 36, -9 + rand() * 18, 0.8 + rand() * 0.5);
    // 안쪽 꽃밭
    for (let i = 0; i < 90; i++) {
        const x = -22 + rand() * 44, z = -10 + rand() * 20;
        batch.add(BALL, pick([0xffffff, 0xffc445, 0xff92aa, 0xf8694e]), x, 0.08, z, 0.16, 0.16, 0.16, 0);
    }

    // 출발 게이트(d=0) — 칸막이는 레인 경계, 위 가로대
    const g0 = C.at(0, 0, {}), yaw0 = Math.atan2(g0.tx, g0.tz);
    for (let k = 0; k <= C.MAX_LANES; k++) {
        C.at(-0.5, (k - 0.5) * C.LANE_W, p);
        batch.add(BOX, k % 2 ? 0x2c7d66 : 0xfffaf0, p.x, 0.6, p.z, 0.08, 1.2, 1.5, yaw0);
    }
    for (const lane of [-1.1, (C.MAX_LANES - 0.5) * C.LANE_W + 0.4]) {
        C.at(-0.5, lane, p);
        batch.add(BOX, 0x2c7d66, p.x, 1.1, p.z, 0.3, 2.2, 0.3, yaw0);
    }
    const gm = C.at(-0.2, (C.MAX_LANES - 1) * C.LANE_W / 2, {});
    // 가로대는 주로를 가로지르는 방향(법선) — 길이축 x 가 법선이 되게 yaw0 그대로
    batch.add(BOX, 0x2c7d66, gm.x, 2.15, gm.z, C.MAX_LANES * C.LANE_W + 1.6, 0.3, 0.35, yaw0);

    // 결승선(FIN, 앞 직선) — 바닥 체크무늬 + 아치
    const fin = C.path(C.FIN, 0, {});
    const check = canvasTexture(512, 64, (ctx) => {
        for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { ctx.fillStyle = (i + j) % 2 ? '#224e48' : '#fffcee'; ctx.fillRect(i * 16, j * 16, 16, 16); }
    });
    const zIn = C.RA, zOut = C.RA + C.TRACK_W;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(zOut - zIn, 0.7), new THREE.MeshBasicMaterial({ map: check }));
    line.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    line.position.set(fin.x, 0.012, (zIn + zOut) / 2);
    scene.add(line);
    for (const z of [zIn - 0.4, zOut + 0.4]) {
        batch.add(ROUND, 0xc94744, fin.x, 1.6, z, 0.4, 3.2, 0.4, 0);
        batch.add(BALL, 0xffc445, fin.x, 3.4, z, 0.3, 0.3, 0.3, 0);
    }
    // 아치 가로대 — 붉은 대 + 앞뒤 체크무늬 판
    const beamLen = zOut - zIn + 1.2;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.55, beamLen), new THREE.MeshLambertMaterial({ color: 0xc94744 }));
    beam.position.set(fin.x, 3.05, (zIn + zOut) / 2);
    scene.add(beam);
    const beamCheck = canvasTexture(1024, 64, (ctx) => {
        for (let i = 0; i < 64; i++) for (let j = 0; j < 4; j++) { ctx.fillStyle = (i + j) % 2 ? '#c94744' : '#fffcee'; ctx.fillRect(i * 16, j * 16, 16, 16); }
    });
    for (const sgn of [-1, 1]) {
        const face = new THREE.Mesh(new THREE.PlaneGeometry(beamLen - 0.2, 0.36), new THREE.MeshBasicMaterial({ map: beamCheck }));
        face.rotation.y = sgn * Math.PI / 2;
        face.position.set(fin.x + sgn * 0.205, 3.05, (zIn + zOut) / 2);
        scene.add(face);
    }

    batch.build(scene);
}

// 주로 띠 — lane0~lane1 을 path 따라 바닥에 깐다(uv: x=가로 비율, y=길이/repeatM)
function flatStrip(lane0, lane1, y, repeatM) {
    const seg = Math.ceil(C.P / 0.5), pos = [], uv = [], idx = [], a = {}, b = {};
    for (let s = 0; s <= seg; s++) {
        const u = s / seg * C.P;
        C.path(u, lane0, a); C.path(u, lane1, b);
        pos.push(a.x, y, a.z, b.x, y, b.z);
        uv.push(0, u / repeatM, 1, u / repeatM);
        if (s) { const k = s * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
}
function wallStrip(lane, y0, y1) {
    const seg = Math.ceil(C.P / 0.6), pos = [], idx = [], a = {};
    for (let s = 0; s <= seg; s++) {
        C.path(s / seg * C.P, lane, a);
        pos.push(a.x, y0, a.z, a.x, y1, a.z);
        if (s) { const k = s * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
}

const BOX = new THREE.BoxGeometry();
const BALL = new THREE.SphereGeometry(0.5, 10, 7);
const TRUNK = new THREE.CylinderGeometry(0.38, 0.5, 1, 8);
const CROWN = new THREE.DodecahedronGeometry(0.6, 0);
const ROUND = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
const PENNANT = (() => {   // 막대에서 뒤로 나부끼는 세모 깃발
    const s = new THREE.Shape(); s.moveTo(0, 0.5); s.lineTo(0, -0.5); s.lineTo(1, 0); s.closePath();
    const g = new THREE.ShapeGeometry(s); g.rotateY(-Math.PI / 2); return g;
})();
// 정적 풍경 — 모양별 InstancedMesh 하나(그리기 호출을 모양 수로)
class Batch {
    constructor() { this.items = []; }
    add(geo, color, x, y, z, sx, sy, sz, ry) { this.items.push({ geo, color, x, y, z, sx, sy, sz, ry }); }
    build(scene) {
        const groups = new Map();
        for (const it of this.items) { if (!groups.has(it.geo)) groups.set(it.geo, []); groups.get(it.geo).push(it); }
        const o = new THREE.Object3D(), col = new THREE.Color();
        for (const [geo, list] of groups) {
            const mat = new THREE.MeshLambertMaterial({ side: geo === PENNANT ? THREE.DoubleSide : THREE.FrontSide });
            const mesh = new THREE.InstancedMesh(geo, mat, list.length);
            list.forEach((it, i) => {
                o.position.set(it.x, it.y, it.z); o.rotation.set(0, it.ry || 0, 0); o.scale.set(it.sx, it.sy, it.sz); o.updateMatrix();
                mesh.setMatrixAt(i, o.matrix); mesh.setColorAt(i, col.setHex(it.color));
            });
            mesh.computeBoundingSphere();
            scene.add(mesh);
        }
    }
}

// ─── 시상대 ─────────────────────────────────────────────
function buildPodium(scene) {
    const group = new THREE.Group();
    const p = C.path(PODIUM_U, PODIUM_LANE, {});
    group.position.set(p.x, 0, p.z);
    group.rotation.y = Math.atan2(p.tx, p.tz);
    const steps = [[0, 0.9, 0xffc445], [1.4, 0.6, 0xd8dde6], [-1.4, 0.42, 0xd99a5b]];   // 가운데 1등, 왼쪽 2등, 오른쪽 3등(카메라에서 보면 로컬 +x 가 왼쪽)
    for (const [x, h, c] of steps) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(1.35, h, 1.35), new THREE.MeshLambertMaterial({ color: c }));
        m.position.set(x, h / 2, 0);
        group.add(m);
        const rim = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.08, 1.42), new THREE.MeshLambertMaterial({ color: 0xfffaf0 }));
        rim.position.set(x, h + 0.04, 0);
        group.add(rim);
    }
    group.visible = false;
    scene.add(group);
    // 자리: 로컬 x(가로)·y(높이)·z(앞뒤). 동물은 카메라(로컬 -z 쪽)를 본다
    return { group, steps };
}

// ─── 모듈 상태 ─────────────────────────────────────────
let renderer = null, scene = null, camera = null, container = null, hud = null;
let world = null, podium = null, boosts = null, fx = null;
let assets = null;                     // Promise<{animals, hat, bow}>
const speciesFiles = new Map();        // id → Promise<gltf>
let runners = [];                      // 화면에 선 동물
let mode = 'empty';                    // empty | lineup | race
let tl = null, raceStartAt = 0, finishCb = null, finishFired = false;
let me = '';
let buildToken = 0;
let lastNow = 0, clock = 0;
const eye = new THREE.Vector3(), look = new THREE.Vector3(), eyeGoal = new THREE.Vector3(), lookGoal = new THREE.Vector3();
let camCut = true;
const fpsLog = { frames: 0, since: 0, fps: 0 };

function loader() { return loader.l || (loader.l = new GLTFLoader()); }
function loadAssets() {
    if (assets) return assets;
    const ld = p => loader().loadAsync(CREW + p);
    assets = Promise.all([fetch(CREW + 'catalog.json').then(r => r.json()), ld('gear/hat.glb'), ld('gear/bow.glb')])
        .then(([cat, hat, bow]) => ({ animals: cat.animals, hat, bow }));
    return assets;
}
function loadSpecies(id) {
    if (!speciesFiles.has(id)) speciesFiles.set(id, loader().loadAsync(CREW + 'models/' + id + '.glb'));
    return speciesFiles.get(id);
}

function plateTexture(num, color) {
    return canvasTexture(128, 128, (ctx) => {
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(64, 64, 60, 0, TAU); ctx.fill();
        ctx.fillStyle = color; ctx.beginPath(); ctx.arc(64, 64, 52, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.font = '900 66px "Pretendard", Arial Black, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(num), 64, 68);
    });
}
const shadowTex = canvasTexture(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(60,45,20,.55)'); g.addColorStop(.6, 'rgba(60,45,20,.3)'); g.addColorStop(1, 'rgba(60,45,20,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
});
const SHADOW_GEO = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const RING_GEO = new THREE.RingGeometry(0.5, 0.64, 40).rotateX(-Math.PI / 2);
const ARROW_GEO = new THREE.ConeGeometry(0.13, 0.26, 4).rotateX(Math.PI);

function makeRunner(spec, file, gear, info) {
    const actor = createCharacter(file, spec, gear, 4, sunlight);
    actor.setSkin('base');
    const s = SCALE[spec.id] || 1.1;
    actor.model.scale.setScalar(s);
    actor.model.traverse(o => { if (o.isMesh) o.frustumCulled = false; });
    const group = new THREE.Group();
    group.add(actor.model);
    const h = Math.max(0.9, actor.bodyBounds.max.y * s);
    const shadow = new THREE.Mesh(SHADOW_GEO, new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
    shadow.scale.set(1.0, 1, 1.2); shadow.position.y = 0.012; shadow.renderOrder = 1;
    group.add(shadow);
    const plateMat = new THREE.SpriteMaterial({ map: plateTexture(info.i + 1, PLATE_COLORS[info.colorIdx % 12]), depthWrite: false });
    const plate = new THREE.Sprite(plateMat);
    plate.scale.setScalar(0.42); plate.position.y = h + 0.32; plate.renderOrder = 3;
    group.add(plate);
    const ring = new THREE.Mesh(RING_GEO, new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, opacity: 0.95, depthWrite: false }));
    ring.position.y = 0.02; ring.renderOrder = 2;
    const arrow = new THREE.Mesh(ARROW_GEO, new THREE.MeshBasicMaterial({ color: 0xffc83d }));
    arrow.position.y = h + 0.72;
    group.add(ring, arrow);
    scene.add(group);
    return {
        i: info.i, owner: info.owner, creature: spec.id, colorIdx: info.colorIdx, dim: !!info.dim,
        spec, actor, group, plate, ring, arrow, h,
        pose: makeMotion(actor.model, spec.id, info.i),
        boostActor: { spec, i: info.i, x: 0, z: 0, distance: 0, yaw: 0, boosts: [] }
    };
}
function disposeRunner(r) {
    scene.remove(r.group);
    r.group.traverse(o => {
        if (!o.material) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) { if (m.map && o.isSprite) m.map.dispose(); m.dispose(); }
    });
}

// list: [{i, owner, creature, colorIdx, dim}] — 같은 자리·같은 동물이면 그대로 둔다
async function setRunners(list) {
    const token = ++buildToken;
    const gear = await loadAssets();
    await Promise.all([...new Set(list.map(p => p.creature))].map(loadSpecies));
    if (token !== buildToken) return false;
    const keep = new Map(runners.map(r => [r.i + '|' + r.creature, r]));
    const next = [];
    for (const info of list) {
        const key = info.i + '|' + info.creature;
        let r = keep.get(key);
        if (r) keep.delete(key);
        else {
            const spec = gear.animals.find(a => a.id === info.creature) || gear.animals[0];
            r = makeRunner(spec, await loadSpecies(spec.id), { hat: gear.hat, bow: gear.bow }, info);
        }
        r.owner = info.owner; r.dim = !!info.dim;
        next.push(r);
    }
    for (const r of keep.values()) disposeRunner(r);
    runners = next;
    markMe();
    return true;
}
function markMe() {
    for (const r of runners) { const mine = !!me && r.owner === me; r.ring.visible = mine; r.arrow.visible = mine; r.mine = mine; }
    if (hud) hud.rebuild();
}

// ─── 타임라인 읽기 ─────────────────────────────────────
function sample(i, tMs, out) {
    const f = tl.frames, n = f.length, s = tl.sampleMs || 100;
    if (n < 2) { const A = f[0][i]; out.d = A[0]; out.lane = A[1]; out.y = A[2]; out.v = 0; return out; }
    let x = tMs / s; if (x < 0) x = 0; if (x > n - 1) x = n - 1;
    const k = Math.min(n - 2, Math.floor(x)), a = x - k;
    const A = f[k][i], B = f[k + 1][i];
    out.d = A[0] + (B[0] - A[0]) * a; out.lane = A[1] + (B[1] - A[1]) * a; out.y = A[2] + (B[2] - A[2]) * a;
    const v1 = (B[0] - A[0]), v0 = k > 0 ? (A[0] - f[k - 1][i][0]) : v1;
    out.v = (tMs < 0 ? 0 : (v0 * (1 - a) + v1 * a)) / (s / 1000);
    return out;
}
// 실제 경과(초) → 화면 경주 시각(초). 첫 골인 앞뒤만 느리게, 뒤에 1.5배로 따라잡아 전체 시각은 서버와 맞는다
function warp(r) {
    if (!tl || tl.slowAt == null || REDUCED.matches) return r;
    const a = tl.slowAt, slowReal = SLOW_SPAN / SLOW_RATE, b = a + SLOW_SPAN;
    if (r < a) return r;
    if (r < a + slowReal) return a + (r - a) * SLOW_RATE;
    const t = b + (r - a - slowReal) * CATCH_RATE;
    return Math.min(t, r);
}

function prepareTimeline(payload) {
    const t = {
        frames: payload.frames, sampleMs: payload.sampleMs || 100, events: payload.events || [],
        durationS: (payload.durationMs || (payload.frames.length - 1) * (payload.sampleMs || 100)) / 1000,
        players: payload.players || [], finishT: {}, place: {}, throws: [], splashes: [], dodges: [], boosts: {}
    };
    for (const e of t.events) {
        if (e.k === 'finish') { t.finishT[e.i] = e.t / 1000; t.place[e.i] = e.place; }
        else if (e.k === 'boost') (t.boosts[e.i] = t.boosts[e.i] || []).push({ t: e.t / 1000, dur: (e.dur || 1600) / 1000 });
        else if (e.k === 'splash') t.splashes.push({ t: e.t / 1000, i: e.i, j: e.j, dur: (e.dur || 1200) / 1000 });
        else if (e.k === 'dodge') t.dodges.push({ t: e.t / 1000, i: e.i, j: e.j });
    }
    for (const e of t.events) {
        if (e.k !== 'throw') continue;
        const ts = e.t / 1000, fly = (e.fly || 450) / 1000;
        const hit = t.splashes.find(s => s.j === e.j && s.i === e.i && s.t >= ts - 0.05 && s.t <= ts + fly + 0.3);
        t.throws.push({ t: ts, i: e.i, j: e.j, fly, hit: !!hit || !t.dodges.some(d => d.j === e.j && d.t >= ts - 0.05 && d.t <= ts + fly + 0.3) });
    }
    const firsts = Object.values(t.finishT);
    const first = firsts.length ? Math.min(...firsts) : null;
    t.slowAt = first == null ? null : first - SLOW_SPAN / 2;
    const last = firsts.length ? Math.max(...firsts) : t.durationS;
    t.podiumT = Math.max(t.durationS, last + 1);
    t.order = Object.keys(t.place).map(Number).sort((a, b) => t.place[a] - t.place[b]);
    return t;
}

// ─── 물풍선·물방울 ─────────────────────────────────────
function buildFx() {
    const balloonMat = new THREE.MeshPhongMaterial({ color: 0x46b4ff, transparent: true, opacity: 0.78, shininess: 90, specular: 0xffffff });
    const knotMat = new THREE.MeshLambertMaterial({ color: 0x2a86d6 });
    const balloons = [];
    for (let k = 0; k < 10; k++) {
        const g = new THREE.Group();
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), balloonMat);
        b.scale.set(1, 1.12, 1);
        const knot = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.08, 6), knotMat);
        knot.position.y = -0.22; knot.rotation.x = Math.PI;
        g.add(b, knot); g.visible = false; scene.add(g);
        balloons.push(g);
    }
    const MAXD = 260;
    const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 6, 4), new THREE.MeshBasicMaterial({ color: 0x8fd3ff, transparent: true, opacity: 0.9 }), MAXD);
    drops.frustumCulled = false; drops.count = 0; scene.add(drops);
    const puddleTex = canvasTexture(64, 64, (ctx) => {   // 가장자리가 진하고 가운데가 옅은 물웅덩이
        const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
        g.addColorStop(0, 'rgba(255,255,255,.35)'); g.addColorStop(.75, 'rgba(255,255,255,.7)'); g.addColorStop(.9, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    });
    const puddles = [];
    for (let k = 0; k < 8; k++) {
        const m = new THREE.Mesh(new THREE.CircleGeometry(0.5, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: puddleTex, color: 0x5fb9f0, transparent: true, depthWrite: false }));
        m.position.y = 0.015; m.visible = false; m.renderOrder = 1; scene.add(m);
        puddles.push(m);
    }
    return { balloons, drops, puddles, MAXD };
}
const tmpA = {}, tmpB = {}, tmpP = {}, tmpQ = {};
const o3 = new THREE.Object3D();
function worldAt(i, tS, out) { sample(i, tS * 1000, tmpA); C.at(tmpA.d, tmpA.lane, out); out.y = tmpA.y; return out; }

function updateFx(T) {
    let bi = 0, di = 0, pi = 0;
    for (const b of fx.balloons) b.visible = false;
    for (const p of fx.puddles) p.visible = false;
    if (!tl) { fx.drops.count = 0; return; }
    const burst = (x, y, z, s, seed, n, spread) => {   // 터짐 물방울 — 시각만, 고정 해시
        const life = 0.7; if (s < 0 || s > life) return;
        for (let k = 0; k < n && di < fx.MAXD; k++) {
            const a = hash(seed + k) * TAU, up = 1.4 + hash(seed + k * 3.1) * 2.2, sp = (0.8 + hash(seed + k * 7.7) * 1.6) * spread;
            const py = y + up * s - 4.9 * s * s;
            if (py < 0.02) continue;
            o3.position.set(x + Math.cos(a) * sp * s, py, z + Math.sin(a) * sp * s);
            o3.scale.setScalar(1 - s / life * 0.6); o3.rotation.set(0, 0, 0); o3.updateMatrix();
            fx.drops.setMatrixAt(di++, o3.matrix);
        }
    };
    const puddle = (x, z, s, seed) => {
        if (s < 0 || s > 1.4 || pi >= fx.puddles.length) return;
        const m = fx.puddles[pi++];
        m.visible = true; m.position.x = x; m.position.z = z;
        m.scale.setScalar(0.4 + 0.9 * smooth(0, 0.45, s)); m.rotation.y = seed;
        m.material.opacity = 0.6 * (1 - smooth(0.5, 1.4, s));
    };
    for (const th of tl.throws) {
        const s = T - th.t;
        const extra = th.hit ? 0 : 0.32;
        if (s < 0 || s > th.fly + extra + 1.4) continue;
        const from = worldAt(th.i, th.t, tmpP);
        const fx0 = from.x, fz0 = from.z, fy0 = (from.y || 0) + 0.9;
        let to = worldAt(th.j, th.t + th.fly, tmpQ), tx = to.x, tz = to.z, ty = (to.y || 0) + 0.55;
        if (!th.hit) { tx += to.tx * 1.6; tz += to.tz * 1.6; ty = 0.05; }
        const flyAll = th.fly + extra;
        if (s < flyAll && bi < fx.balloons.length) {
            const u = s / flyAll, b = fx.balloons[bi++];
            const dist = Math.hypot(tx - fx0, tz - fz0);
            b.visible = true;
            b.position.set(fx0 + (tx - fx0) * u, fy0 + (ty - fy0) * u + (0.7 + dist * 0.12) * 4 * u * (1 - u), fz0 + (tz - fz0) * u);
            b.rotation.set(u * 5, 0, u * 3);
        } else if (s >= flyAll) {
            const seed = th.t * 13.7 + th.j;
            burst(tx, Math.max(0.1, ty), tz, s - flyAll, seed, th.hit ? 16 : 9, th.hit ? 1 : 0.7);
            const gp = th.hit ? worldAt(th.j, th.t + flyAll, tmpQ) : { x: tx, z: tz };
            puddle(gp.x, gp.z, s - flyAll, seed);
        }
    }
    fx.drops.count = di;
    fx.drops.instanceMatrix.needsUpdate = true;
}
// 맞은 동물 — 몸 전체를 잠깐 찌그러뜨리고 기우뚱(뼈 동작 없음)
function splashBody(i, T) {
    let sq = 0, roll = 0;
    for (const s of tl.splashes) {
        if (s.j !== i) continue;
        const e = T - s.t;
        if (e < 0 || e > s.dur) continue;
        const a = clamp(e / 0.55);
        sq = Math.max(sq, Math.sin(a * Math.PI) * (1 - a * 0.3));
        roll = 0.16 * Math.sin(e * 11) * (1 - smooth(0.3, s.dur, e));
    }
    return { sq, roll };
}

// ─── HUD(DOM) — 진행 막대·순위 칩·3·2·1 ──────────────────
function makeHud(root) {
    const el = document.createElement('div'); el.className = 'derby-hud';
    el.innerHTML = '<div class="derby-progress"><div class="derby-progress__track"></div><div class="derby-progress__goal"></div></div>' +
        '<ol class="derby-ranks"></ol><div class="derby-count" aria-hidden="true"></div>';
    root.appendChild(el);
    const bar = el.querySelector('.derby-progress'), ranks = el.querySelector('.derby-ranks'), count = el.querySelector('.derby-count');
    let dots = [], chips = [], lastRank = '', lastRankAt = 0, lastCount = '';
    return {
        el,
        rebuild() {
            bar.querySelectorAll('.derby-dot').forEach(d => d.remove());
            ranks.innerHTML = '';
            dots = runners.map(r => {
                const d = document.createElement('span');
                d.className = 'derby-dot' + (r.mine ? ' is-me' : '');
                d.style.background = PLATE_COLORS[r.colorIdx % 12];
                bar.appendChild(d); return d;
            });
            chips = runners.map(r => {
                const li = document.createElement('li');
                li.className = 'derby-chip' + (r.mine ? ' is-me' : '');
                const num = document.createElement('span'); num.className = 'derby-chip__num';
                num.style.background = PLATE_COLORS[r.colorIdx % 12]; num.textContent = String(r.i + 1);
                const name = document.createElement('span'); name.className = 'derby-chip__name';
                name.textContent = Array.from(r.owner || '').slice(0, 4).join('');
                li.append(num, name);
                ranks.appendChild(li); return li;
            });
            lastRank = ''; lastRankAt = 0;
        },
        show(on) { el.classList.toggle('is-on', !!on); },
        update(progress, order, countText) {
            dots.forEach((d, k) => { d.style.left = (clamp(progress[k] || 0) * 100).toFixed(2) + '%'; });
            const key = order.join(','), nowMs = performance.now();
            if (key !== lastRank && nowMs - lastRankAt >= RANK_HOLD_MS) {   // 나란히 달릴 때 칩이 떨지 않게 잠깐씩만 바꾼다
                lastRankAt = nowMs;
                lastRank = key;
                order.forEach((ri, pos) => { const c = chips[ri]; if (c) c.style.transform = 'translateY(' + (pos * 100) + '%)'; });
            }
            if (countText !== lastCount) { lastCount = countText; count.textContent = countText; count.classList.toggle('is-on', !!countText); }
        }
    };
}

// ─── 카메라 ─────────────────────────────────────────────
const vA = new THREE.Vector3(), vB = new THREE.Vector3();
function fitDistance(halfWidth, halfHeight) {
    const vf = THREE.MathUtils.degToRad(camera.fov / 2), hf = Math.atan(Math.tan(vf) * camera.aspect);
    return Math.max(halfWidth / Math.tan(hf), halfHeight / Math.tan(vf));
}
function setGoal(ex, ey, ez, lx, ly, lz) { eyeGoal.set(ex, ey, ez); lookGoal.set(lx, ly, lz); }

function lineupCamera() {
    const n = Math.max(1, runners.length), mid = (n - 1) * C.LANE_W / 2;
    const half = n * C.LANE_W / 2 + 1.2;
    const dist = clamp(fitDistance(half, 1.4), 5, 26);
    const sway = REDUCED.matches ? 0 : Math.sin(clock * 0.35) * 0.18;
    const c = C.at(dist * 0.92, mid + sway * half, tmpP), t = C.at(0, mid, tmpQ);
    setGoal(c.x, 1.2 + dist * 0.22, c.z, t.x, 0.55, t.z);
}
function raceCamera(T, pos) {
    const n = runners.length;
    if (T < 0) {   // 게이트를 따라 쓸기
        const p = REDUCED.matches ? 0.5 : smooth(-COUNT_S, 0, T);
        const maxL = (n - 1) * C.LANE_W, mid = maxL / 2;
        const lane = maxL + 3 - (maxL + 6) * p;
        const c = C.at(3.4 + n * 0.15, lane, tmpP), t = C.at(0, lane * 0.8 + mid * 0.2, tmpQ);
        setGoal(c.x, 1.35, c.z, t.x, 0.55, t.z);
        return;
    }
    if (T >= tl.podiumT) {
        const p = C.path(PODIUM_U - 5.2, PODIUM_LANE, tmpP), q = C.path(PODIUM_U, PODIUM_LANE, tmpQ);
        const back = clamp(fitDistance(3.1, 1.6) - 5.2, 0, 8);
        setGoal(p.x - p.tx * back, 1.6 + back * 0.25, p.z - p.tz * back, q.x, 0.95, q.z);
        return;
    }
    // 선두와 내 동물(없으면 가운데 순위)
    let lead = 0, leadD = -1e9;
    pos.forEach((s, k) => { if (s.d > leadD) { leadD = s.d; lead = k; } });
    const live = pos.map((s, k) => k).filter(k => tl.finishT[runners[k].i] == null || T < tl.finishT[runners[k].i]);
    const byD = (live.length ? live : pos.map((s, k) => k)).slice().sort((a, b) => pos[b].d - pos[a].d);
    const meK = runners.findIndex(r => r.mine);
    const other = meK >= 0 ? meK : byD[Math.floor((byD.length - 1) / 2)];
    if (leadD >= FINAL_CUT_D) {   // 마지막 직선 — 결승선 너머 바깥에서 들어오는 무리를 본다
        const focusK = byD.length ? byD[0] : lead;
        const fa = pos[focusK], fb = pos[meK >= 0 && (tl.finishT[runners[meK].i] == null || T < tl.finishT[runners[meK].i]) ? meK : byD[byD.length - 1] ?? focusK];
        // 앞쪽 바깥에서 들어오는 무리를 마주 본다(결승 아치가 무리 앞에 걸리게)
        const t = C.at((fa.d + fb.d) / 2, 6, tmpP);
        vA.set(t.tx * 0.8 - t.tz * 0.55, 0.3, t.tz * 0.8 + t.tx * 0.55).normalize();
        const lx = (fa.x + fb.x) / 2, lz = (fa.z + fb.z) / 2;
        const dist = fitPoints(vA, lx, 0.6, lz, [fa, fb], 7, 30);
        setGoal(lx + vA.x * dist, Math.min(2.4, 0.6 + vA.y * dist), lz + vA.z * dist, lx, 0.6, lz);   // 아치 가로대(2.8m) 아래로
        if (!raceCamera.final) { raceCamera.final = true; camCut = true; }
        return;
    }
    raceCamera.final = false;
    const A = pos[lead], B = pos[other];
    const fx_ = (A.x + B.x) / 2, fz_ = (A.z + B.z) / 2;
    // 세로 화면은 뒤쪽에서 주로를 따라 보게(무리가 화면 위로 달린다), 가로 화면은 바깥 옆·뒤에서
    const narrow = camera.aspect < 0.9;
    const md = (A.d + B.d) / 2, t = C.at(md, 6, tmpP);
    const side = narrow ? 0.42 : 0.78, back = narrow ? 0.9 : 0.62, lift = narrow ? 0.95 : 1.0;
    vA.set(-t.tz * side - t.tx * back, lift, t.tx * side - t.tz * back).normalize();
    const lx = fx_ + t.tx * 1.2, lz = fz_ + t.tz * 1.2;
    const dist = fitPoints(vA, lx, 0.6, lz, [A, B], narrow ? 8 : 10, 34);
    setGoal(lx + vA.x * dist, 0.6 + vA.y * dist, lz + vA.z * dist, lx, 0.6, lz);
}
// 방향 dir 로 focus 를 볼 때 pts(발·머리)가 화면 안쪽 여백 안에 드는 가장 가까운 거리(이분 탐색)
const fitCam = new THREE.PerspectiveCamera();
function fitPoints(dir, fx, fy, fz, pts, minD, maxD) {
    fitCam.fov = camera.fov; fitCam.aspect = camera.aspect; fitCam.updateProjectionMatrix();
    const inside = d => {
        fitCam.position.set(fx + dir.x * d, fy + dir.y * d, fz + dir.z * d);
        fitCam.lookAt(fx, fy, fz); fitCam.updateMatrixWorld();
        for (const p of pts) for (const y of [0, 1.4]) {
            vB.set(p.x, y, p.z).project(fitCam);
            if (Math.abs(vB.x) > 0.78 || vB.y > 0.62 || vB.y < -0.85 || vB.z > 1) return false;
        }
        return true;
    };
    if (inside(minD)) return minD;
    let lo = minD, hi = maxD;
    for (let k = 0; k < 9; k++) { const m = (lo + hi) / 2; if (inside(m)) hi = m; else lo = m; }
    return hi;
}

// ─── 프레임 ─────────────────────────────────────────────
const posBuf = [];
function frame(now) {
    requestAnimationFrame(frame);
    if (!renderer) return;
    const dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0;
    lastNow = now; clock += dt;
    fpsLog.frames++;
    if (now - fpsLog.since >= 1000) { fpsLog.fps = fpsLog.frames * 1000 / (now - fpsLog.since); fpsLog.frames = 0; fpsLog.since = now; }
    const reduced = REDUCED.matches;

    if (mode === 'race' && tl) {
        const r = (now - raceStartAt) / 1000;
        const T = r < 0 ? r : warp(r);
        while (posBuf.length < runners.length) posBuf.push({});
        const progress = [], podiumOn = T >= tl.podiumT;
        podium.group.visible = podiumOn;
        for (let k = 0; k < runners.length; k++) {
            const R = runners[k], s = posBuf[k];
            sample(R.i, T * 1000, s);
            const p = C.at(s.d, s.lane, s);   // s 에 x,z,tx,tz 를 더 싣는다
            const yaw = Math.atan2(p.tx, p.tz);
            progress[k] = s.d / C.LENGTH;
            if (podiumOn) { placeOnPodium(R, T - tl.podiumT); continue; }
            const fin = tl.finishT[R.i];
            const done = fin != null && T >= fin;
            const v = s.v;
            const ahead = sample(R.i, T * 1000 + 300, tmpB).v;
            const push = clamp((ahead - v) * 1.6);
            const load = clamp(.19 + .77 * smooth(2.9, 5.35, v) + .26 * push) * smooth(.22, 2.25, v);
            const intensity = clamp((v - 2.45) / 2.65);
            const { sq, roll } = splashBody(R.i, T);
            R.group.position.set(s.x, Math.max(0, s.y || 0), s.z);
            R.group.rotation.set(0, yaw, roll, 'YXZ');
            R.group.scale.set(1 + 0.22 * sq, 1 - 0.3 * sq, 1 + 0.22 * sq);
            if (T < 0) R.pose('ready', clock + R.i * 0.37, 0, 0);
            else if (done && v < 0.7) R.pose('rest', T - fin, 0, 0);
            else if (v > 0.12) R.pose('run', T, s.d * STRIDE, intensity, load);
            else R.pose('ready', clock, 0, 0);
            R.arrow.position.y = R.h + 0.72 + (reduced ? 0 : Math.sin(clock * 4) * 0.06);
            const ba = R.boostActor;
            ba.x = s.x; ba.z = s.z; ba.distance = s.d; ba.yaw = yaw;
        }
        boosts(runners.map(R => R.boostActor), podiumOn ? -1 : T, reduced || podiumOn || T < 0);
        updateFx(podiumOn ? -99 : T);
        // 순위 — 들어온 동물은 들어온 순서, 나머지는 거리순
        const order = runners.map((R, k) => k).sort((a, b) => {
            const fa = tl.finishT[runners[a].i], fb = tl.finishT[runners[b].i];
            const da = fa != null && T >= fa, db = fb != null && T >= fb;
            if (da && db) return tl.place[runners[a].i] - tl.place[runners[b].i];
            if (da !== db) return da ? -1 : 1;
            return posBuf[b].d - posBuf[a].d;
        });
        const countText = T < 0 && T >= -COUNT_S ? String(Math.min(3, Math.ceil(-T))) : '';
        hud.update(progress, order, countText);
        hud.show(!podiumOn);
        raceCamera(T, posBuf);
        if (podiumOn && !finishFired && T - tl.podiumT >= PODIUM_HOLD_S) { finishFired = true; if (finishCb) try { finishCb(); } catch (e) { console.error(e); } }
    } else {
        podium.group.visible = false;
        boosts([], 0, true);
        updateFx(-99);
        runners.forEach((R, k) => {
            const p = C.at(R.dim ? -1.6 : 0, R.i * C.LANE_W, tmpP);
            R.group.position.set(p.x, 0, p.z);
            R.group.rotation.set(0, Math.atan2(p.tx, p.tz), 0);
            R.group.scale.set(1, 1, 1);
            R.pose('idle', clock + k * 0.53, 0, 0);
            R.arrow.position.y = R.h + 0.72 + (reduced ? 0 : Math.sin(clock * 4) * 0.06);
        });
        hud.show(false);
        lineupCamera();
    }
    if (camCut) { eye.copy(eyeGoal); look.copy(lookGoal); camCut = false; }
    else { const a = 1 - Math.exp(-dt * 2.6); eye.lerp(eyeGoal, a); look.lerp(lookGoal, 1 - Math.exp(-dt * 4)); }
    camera.position.copy(eye); camera.lookAt(look);
    renderer.render(scene, camera);
}
function placeOnPodium(R, e) {
    const k = tl.order.indexOf(R.i);
    const g = podium.group;
    if (k >= 0 && k < 3) {
        const st = podium.steps[k];
        vB.set(st[0], st[1], 0);
    } else {
        const rest = tl.order.filter((x, q) => q >= 3), q = rest.indexOf(R.i), m = Math.max(1, rest.length);
        vB.set((q - (m - 1) / 2) * 1.0, 0, 2.8);
    }
    vB.applyMatrix4(g.matrixWorld);
    R.group.position.copy(vB);
    R.group.rotation.set(0, g.rotation.y + Math.PI, 0);   // 카메라(앞) 쪽을 본다
    R.group.scale.set(1, 1, 1);
    if (k >= 0 && k < 3) R.pose('win', REDUCED.matches ? 2.3 : e + k * 0.25, 0, 0);
    else R.pose('rest', e, 0, 0);
}

function resize() {
    if (!renderer || !container) return;
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, DPR_CAP, Math.sqrt(2400000 / (w * h))));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = camera.aspect < 0.9 ? 58 : 46;
    camera.updateProjectionMatrix();
}

// ─── 공개 API ───────────────────────────────────────────
const Derby3D = {
    PLATE_COLORS,
    init(el) {
        if (renderer) return;
        container = el;
        renderer = new THREE.WebGLRenderer({ antialias: !MOBILE || devicePixelRatio < 2, powerPreference: 'high-performance' });
        renderer.domElement.className = 'derby-canvas';
        renderer.domElement.setAttribute('aria-label', '데리스 경주 화면');
        container.appendChild(renderer.domElement);
        scene = new THREE.Scene();
        camera = new THREE.PerspectiveCamera(46, 1, 0.1, 500);
        world = buildWorld(scene);
        podium = buildPodium(scene);
        boosts = makeBoostsAt(scene);
        fx = buildFx();
        hud = makeHud(container);
        resize();
        new ResizeObserver(resize).observe(container);
        lineupCamera(); camCut = true;
        loadAssets();
        requestAnimationFrame(frame);
    },
    // 대기 화면 — players: [{id|owner, creature, colorIdx, dim}] (서버 preview.players)
    showLineup(players) {
        mode = 'lineup'; tl = null; camCut = true;
        const list = (players || []).slice(0, C.MAX_LANES).map((p, k) => ({ i: p.idx != null ? p.idx : k, owner: p.owner || p.id, creature: p.creature, colorIdx: p.colorIdx != null ? p.colorIdx : k, dim: p.dim }));
        return setRunners(list);
    },
    // 경주 — startAtMs = 출발(경주 0초)의 performance.now() 값. 이미 지났으면 그 시각부터(중간 입장·다시 보기)
    playReveal(payload, startAtMs) {
        const list = (payload.players || []).map((p, k) => ({ i: p.idx != null ? p.idx : k, owner: p.owner || p.id, creature: p.creature, colorIdx: p.colorIdx != null ? p.colorIdx : k }));
        const t = prepareTimeline(payload);
        for (const r of list) r.boosts = t.boosts[r.i] || [];
        return setRunners(list).then(ok => {
            if (!ok) return false;
            for (const R of runners) R.boostActor.boosts = t.boosts[R.i] || [];
            tl = t; raceStartAt = startAtMs; finishFired = false; mode = 'race'; camCut = true; raceCamera.final = false;
            hud.rebuild();
            return true;
        });
    },
    stop() { mode = runners.length ? 'lineup' : 'empty'; tl = null; camCut = true; },
    setMe(name) { me = name || ''; markMe(); },
    onFinish(cb) { finishCb = cb; },
    isRacing() { return mode === 'race'; },
    debug() {
        return {
            mode, fps: fpsLog.fps, runners: runners.length, species: [...speciesFiles.keys()],
            calls: renderer ? renderer.info.render.calls : 0, triangles: renderer ? renderer.info.render.triangles : 0,
            raceT: tl ? warp((performance.now() - raceStartAt) / 1000) : null, podiumT: tl ? tl.podiumT : null
        };
    }
};
window.Derby3D = Derby3D;
window.dispatchEvent(new Event('derby3d-ready'));
