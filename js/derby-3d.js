// 데리스(derby) 3D 화면 — ES 모듈. 산삼 경주 대회(아티팩트)의 중계 연출을 그대로 옮기고 몸만 데구리 3D 동물로 바꿨다.
// 서버(socket/derby-sim.js)가 다 계산한 타임라인을 재생만 한다. 멈춤·느린 화면은 js/derby-timing.js(서버와 같은 계산)의 표를 읽고,
// reveal 받은 순간부터 벽시계로 따라간다(늦은 탭·느린 기기는 건너뛰어 따라붙는다 — 모두 같은 때 끝난다).
// 데리스는 화면 자막 금지 규칙의 예외(사용자 2026-12-14): 산삼의 실황 자막·도장·컷인 이름을 그대로 쓴다.
// 공정성: 결과에 닿는 값은 전부 타임라인에서 읽는다. 그림 쪽 흔들림은 고정 시드 해시만 쓴다(난수 함수 안 씀).
// js/derby.js(일반 스크립트)는 window.Derby3D 로만 부른다 — 준비되면 'derby3d-ready' 이벤트.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { AfterimagePass } from 'three/addons/postprocessing/AfterimagePass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createCharacter } from '/tools/deguri3d/crew/viewer/character.js';
import { makeMotion, STRIDE } from '/tools/deguri3d/race/motion.js';
import { buildStage, makeSky, canTex, itemMesh, disposeTree, seeded, PODIUM } from '/js/derby-3d-world.js?v=4';
import { makeCrowd, cullBodies } from '/js/derby-3d-crowd.js?v=1';

const C = window.DerbyCourse, TM = window.DerbyTiming;
const CREW = '/tools/deguri3d/crew/';
// README 3절 — 기존 시연 배율
const SCALE = { penguin: 1.21, cat: 1.06, panda: 1.11, ribbonpig: 1.21, rabbit: 1.18, hamster: 1.07, raccoon: 1.15, hedgehog: 1.04, turtle: 1.12, pufferfish: 1.10 };
// 번호판 12색(게임 그림 — 스킨과 무관). js/derby.js 결과 목록도 이 값을 쓴다
const PLATE_COLORS = ['#e8453c', '#2f7de1', '#f2b134', '#2e9e55', '#9257d6', '#ff8a2a', '#17aeb0', '#e8559a', '#5d6b82', '#8a5a36', '#23272f', '#a9b81f'];
const PLATE_INK = ['#fff', '#fff', '#2a1f14', '#fff', '#fff', '#2a1f14', '#fff', '#fff', '#fff', '#fff', '#fff', '#2a1f14'];
const PACE = C.PACE, LW = C.LANE_W, ST = TM.ST, TT = TM.T;
// 산삼 TUNE 의 화면 값(그대로). 경주 시간 값은 js/derby-timing.js, 계산 값은 socket/derby-sim.js
const V = {
    lineup: { d: 1.6, gap: 1, camD: 6.2, camY: 1.35, lookY: 0.35, fov: 36, ring: [0.42, 0.52] },
    // 출발 전(인트로): 동물은 출발문 칸 안(stallD)에서 꼼지락, 막은 문 바로 앞. front = 출발문 정면 넓게(칸 전체가 들어오게 거리를 맞춘다, 위쪽은 하늘 — 3·2·1 자리),
    // rear = 칸 뒤에서 낮게(엉덩이·꼬리), burst = 출발 직후 낮은 정면 비스듬히(side 도, 무리가 다 들어오게), pack = 그 뒤 잠깐 위에서 무리
    gate: { stallD: -0.5, front: { y: 0.95, lookD: -0.6, lookY: 1.3, fov: 38, pad: 0.7, cardBack: 4, warmBack: 2.6, warmY: 0.7 }, rear: { y: 0.62, lookD: -0.3, lookY: 0.5, fov: 44, pad: 0.3 }, nameY: 0.62 },
    // 몸 풀기(v7, 장거리 인트로 card 뒤 warm 초 — js/derby-timing.js T.intro.warm): 동물은 문 앞 lineD m 에 서 있다가 한 마리씩(gap 초 간격, 최대 gapMax)
    // outD m 로 걸어 나와(step) 몸을 풀고(act — 깡충·기지개·털기·한 바퀴 중 하나, 동물마다 고정 해시) 돌아서 제 칸으로 뛰어 들어간다(back). close = 문이 닫히는 초
    warm: { lineD: 1.2, outD: 2.8, perf: 1.7, step: 0.4, back: 0.5, turn: 0.3, gapMax: 0.6, close: 0.3 },
    // 3·2·1 동안 칸 안에서 웅크린다(v7): low = 위아래로 눌리는 비율(발은 땅에 그대로), lean = 앞으로 숙임(rad), shake = 떨림(rad), in = 낮추는 초
    crouch: { low: 0.13, lean: 0.24, shake: 0.03, in: 0.4 },
    burst: { ahead: 5.5, side: 20, y: 0.5, lookY: 0.5, fov: 42, pad: 1, hold: 1.8, pack: 2.4 },
    // 막: 출발 막은 문 앞 startD m, 높이 h. 결승 막은 평소 엷게(faint), 당첨 자리 동물이 결승 nearM m 앞에 오면 진하게
    mem: { startD: 0.3, h: 1.5, faint: 0.3, nearM: 50 },
    pop: { n: 90, v: [4, 8], life: 2.6, fall: 3.2 },
    focus: { dark: 0.72, push: 0.85, ring: 0.85, cam: [1.5, -2.5, 1.6],
        group: { throw: 'attack', boost: 'self', leap: 'self', dodge: 'guard' },
        hue: { attack: [-0.05, 0.1], self: [0.12, 0.36], guard: [0.5, 0.8] },
        rush: { dark: 0.998, n: 44, w: 0.3, len: 0.55, spd: 3.2, ang: 0, a: 0.85, run: 2.6 } },
    dodge: { off: 0.45, lean: 0.4, hop: 0.06, dip: 0.12, t: 0.55 },
    ghost: { n: 6, gap: 0.07, life: 0.4, a: 0.6 },
    wind: { rate: 20, len: [1, 2], life: 0.22, h: [0.45, 1.1], side: 0.5, follow: 0.85 },
    // 바위: 반지름은 서버 값(boulder 사건 r, 없으면 r). 바위 화면은 사건 화면(plan.shots rock)이 맡는다
    rock: { r: 0.9, puff: 0.6 },
    // 돌멩이(v7, 사용자 "바위가 안 보이는데 넘어진다"): 넘어짐·휘청(trip·stumble) 사건마다 그 동물이 그때 있는 자리(코끝 ahead m 앞)에 작은 돌.
    // 사건 pre 초(보이는 초) 전부터 post 초 뒤까지. r = 반지름 m, kick = 걸려서 앞으로 굴러가는 m(kickT 초)
    peb: { pre: 1.6, post: 2.4, ahead: 0.5, r: 0.3, kick: 1.5, kickT: 0.6 },
    cut: 9, blur: { side: 0.4 }, callTo: 0.95, callEvery: 4.2,
    final: { span: 7, pack: 7, depthK: 0.12 },
    // 단상: zoom = [앞 m, 높이, 바라보는 높이, 시작 초, 걸리는 초]. spot = 단 아래 당첨 자리(단 앞 m). board = 전광판이 나오면 단상을 옆(PC)·아래(폰)로 미는 비율
    // hero = 확정 뒤 당첨 동물 가까이: [앞 m, 높이, 바라보는 높이(몸 비율), 다가가는 초], dark = 나머지 어둡게
    podium: { cam: [6.6, 1.85, 0, 34], rest: [1.6, 0.9], zoom: [2.7, 1.45, 0.5, 0.2, 2.4], rowA: 0.5, popAt: 0.55, spot: 1.5, board: { pc: [0.24, 0], phone: [0, -0.22] }, hero: [3.6, 1.2, 0.5, 0.9], dark: 0.62 },
    heads: { life: 1.1 },   // 머리 위 아이템·기술 그림 배지 초
    // 솔방울: projS = 크기(동물 몸에 맞춰), arc = 포물선 높이 m, after = 빗나감·피함 뒤 더 날아가는 초(빗나가면 땅에 튀고, 피하면 휙 지나간다)
    item: { reach: 0.6, wind: 0.55, fly: 0.45, roll: 1, turns: 2.5, boostT: 1.8, projS: 3.4, arc: 1.1, after: 0.7 },
    spurt: 0.22, phase: [0.3, 0.68],
    skipFx: 1.5,          // 이보다 오래 지난 사건은 도장·번쩍임 없이 상태만(늦은 탭이 따라붙을 때)
    castHold: 4.2,        // 자막이 남는 초
    // 결승선 앞쪽 높은 대각선: 안쪽 잔디(바깥은 관중석 지붕)에서 결승선과 그 위 막을 비스듬히 내려다본다(막이 옆으로 납작해지지 않게). pos = [결승선에서 앞 m, 레인 m(음수 = 안쪽), 높이]
    // shortM = 단거리는 선두가 결승 이만큼(m) 앞에서부터 이 화면, hold = 마지막 동물이 들어온 뒤 이 초만큼 그대로
    // 2026-12-14 사용자 "카메라가 너무 아래 있다": 높이 9 m(약 30° 내려다봄)
    finCam: { pos: [9, -7, 8.5], look: [0, 1.5, -0.5], fov: 44, shortM: 30, hold: 1.6 },
    // 사건 화면(js/derby-timing.js plan.shots): 담을 동물(+ 바위)을 pitch° 위에서, 앞쪽으로 yaw° 비스듬히 바깥에서 내려다본다.
    // 거리 = 다 들어오게(min~max m), outMax = 카메라 레인 상한(주로 폭 + m — 바깥 관중석 처마 안쪽), smooth = 담을 동물이 바뀔 때 따라가는 빠르기
    // box = 빈 자리(V.free) 안에서 담을 것이 들어갈 비율
    // yawTall = 폰 세로 칸: 더 앞에서 뒤를 보게(주로가 화면 위아래로 놓여 동물이 덜 작아진다)
    // v7: 화면 틀은 '빈 자리'(왼쪽 순위 목록·위 막대·아래 자막을 뺀 곳 — V.free) 안에서 box 비율
    ev: { pitch: 36, yaw: 28, yawTall: 55, fov: 36, min: 6, max: 30, outMax: 2.2, box: 0.92 },
    // 경주 중 빈 자리(화면 좌표 -1~1, [왼쪽, 오른쪽, 아래, 위]): 왼쪽은 순위 목록(css .drs-rank 폭), 위는 진행 막대·내 배지, 아래는 자막(PC 작은 화면이 있을 땐 그 위).
    // 경주 내내 카메라 가운데를 이 칸 가운데로 민다(view offset — 화면마다 바뀌지 않게 하나로, 들어갈 때 ease 초에 걸쳐)
    free: { pc: [-0.56, 0.94, -0.62, 0.8], pcInset: [-0.56, 0.94, -0.3, 0.8], phone: [-0.68, 0.94, -0.72, 0.74], ease: 0.6 },
    // 카메라 움직임(v7, 사용자 "카메라 무빙이 정신없다·멀미 안 나게"): 위치·바라보는 점 모두 임계 감쇠 스프링(w = 고유 진동수 1/초) + 목표 속도 앞먹임,
    // 바라보는 방향은 초당 maxAng° 넘게 안 돈다, 화각은 초당 maxFov° 까지. 새 화면이 지금 자리에서 glideD m·glideA° 안이면 미끄러지고, 멀면 바로 끊는다(cut).
    // minShot = 평소 화면(순환·내 동물)은 이 초보다 짧게 안 바꾼다, 사건 화면 사이가 이보다 짧으면 사건 틀을 그대로 이어 간다
    cam: { w: 4, vMax: 30, vLp: 10, maxAng: 40, maxFov: 14, glideD: 3.5, glideA: 18, minShot: 3.0, shake: [0.035, 0.025] },
    // 평소 화면 높이(약 30~35° 내려다봄 — 무리 간격·순서가 읽히게). side = 바깥 처마 아래 [레인 = 주로 폭 + m, 높이], fov = 무리 폭에 맞춘 범위
    side: { out: 2.2, y: 5.4, lookY: 0.3, pad: 5, fov: [24, 48] },
    // 앞 무리 화면(v7 평소 바탕): 선두에서 span m 안의 동물 최대 maxWho 마리를 사건 화면 틀로
    packCam: { span: 6, maxWho: 3, minH: 0.07, minHTall: 0.08 },
    // 내 동물 순위가 바뀌면(보는 사람마다, 시간은 안 바뀜): 같은 사건 화면 틀로 hold 초. settle = 바뀐 순서가 이만큼(경주 초) 그대로여야, gap = 다시 걸리기까지 초
    // v7: 큰 화면이 내 동물을 잘 보여 주지 않을 때만(V.inset.well) 화면을 바꾼다, hold 3초, 다시 걸리기까지 6초
    mine: { hold: 3.0, settle: 0.3, gap: 6, chip: 1.4 },
    // 내 동물 작은 화면(PC 오른쪽 아래): 칸 너비 minW px 이상일 때만. 뒤 back·바깥 side·높이 y 에서 앞 ahead m 를 본다
    // v7(사용자 "내꺼 보는 카메라는 내꺼 아닌 거 볼 때만"): 큰 화면에 내 동물이 잘 보이면(빈 자리 안, 키가 화면 높이 well 이상) 숨긴다.
    // 바뀌려는 상태가 settle 초(숨길 땐 settleOff 초 — 잠깐 보였다 사라지는 내 동물에 깜빡이지 않게) 이어지고 앞 바뀜에서 hold 초 지나야 바뀐다, fade 초에 걸쳐 나타나고 사라진다
    inset: { minW: 640, back: 3.6, side: 1.8, y: 2.5, ahead: 1.8, lookY: 0.35, fov: 44, well: 0.09, settle: 0.25, settleOff: 0.6, hold: 1.0, fade: 0.3 }
};
// 평소 순환(v7): 앞 무리를 사건 화면과 같은 틀(약 36° 위, 바깥 앞쪽에서)로 따라가는 pack 을 바탕으로 가끔 옆·위 —
// 사건 화면과 같은 각도라 사건이 오고 가도 대개 미끄러져 옮겨 간다(끊김이 적다). 마지막 직선은 director 가 front(당첨 다툼 무리)로
const CYCLE = ['pack', 'side', 'pack', 'high'];
const MOBILE = matchMedia('(pointer: coarse)').matches || innerWidth <= 760;
const DPR_CAP = MOBILE ? 1.5 : 2;
const TAU = Math.PI * 2;
// 땅 높이(v7): 흙 주로 면(js/derby-3d-world.js ribbon y 0.04). 동물·돌멩이·바위는 이 위에 선다(전에는 y 0 에 서서 발이 흙에 2 cm 묻혔다)
const GROUND = 0.04;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const ease3 = u => u * u * (3 - 2 * u);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const fxRand = seeded(90210);   // 그림 쪽 흔들림(먼지·불똥) — 결과와 무관
const R01 = () => fxRand();
// 화면이 지금 사는 창(PiP 작은 창으로 옮기면 그 창) — 그리기 반복·타이머는 그 창 것을 쓴다(가려진 원래 탭은 느려진다)
const win = () => (container && container.ownerDocument && container.ownerDocument.defaultView) || window;

// ─── 상태 ─────────────────────────────────────────────
let renderer = null, scene = null, cam = null, container = null, composer = null, blurPass = null;
let stage = null, stageNL = 0, paintSky = null, sun = null;
let assets = null;
const speciesFiles = new Map();
let runners = [];
let bench = [];              // 아무도 안 고른 동물(달리지 않음)
let mode = 'empty';          // empty | lineup | show
let SH = null;               // 지금 재생하는 판
let me = '', myPick = '', finishCb = null, buildToken = 0;
let lastNow = 0, clock = 0;
const fpsLog = { frames: 0, since: 0, fps: 0, cpu: 0, n: 0 };   // cpu·n = 한 프레임 갱신+그리기(CPU) ms 누적 — debug()
const hud = {};
let crowd = null, crowdKey = '';

function loader() { return loader.l || (loader.l = new GLTFLoader()); }
function loadAssets() {
    if (assets) return assets;
    const ld = p => loader().loadAsync(CREW + p);
    assets = Promise.all([fetch(CREW + 'catalog.json').then(r => r.json()), ld('gear/hat.glb'), ld('gear/bow.glb'), document.fonts ? document.fonts.load("40px 'Black Han Sans'").catch(() => null) : null])
        .then(([cat, hat, bow]) => ({ animals: cat.animals, hat, bow }));
    return assets;
}
function loadSpecies(id) {
    if (!speciesFiles.has(id)) speciesFiles.set(id, loader().loadAsync(CREW + 'models/' + id + '.glb'));
    return speciesFiles.get(id);
}

// ─── 효과(산삼 HF — fx.gltf 조각은 단순 도형으로) ───────────────────
const lin = h => new THREE.Color(h).convertSRGBToLinear();
const HC = { cream: lin(0xfff3d1), gold: lin(0xffc95a), orange: lin(0xff7a1a), red: lin(0xe8300f), yellow: lin(0xffe066) };
const SMOKE = lin(0x3a2a22);
const UPV = new THREE.Vector3(0, 1, 0);
const HVS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
const HSH = {
    star: 'uniform vec3 c1,c2;uniform float shape,soft,a;varying vec2 vUv;void main(){vec2 u=abs(vUv*2.-1.);float v=clamp(pow(u.x,shape)+pow(u.y,shape),0.,2.);v=smoothstep(.95,.95-soft,v);gl_FragColor=vec4(mix(c2,c1,v),v*a);}',
    core: 'uniform vec3 c1,c2;uniform float grow,a,seed;varying vec2 vUv;void main(){vec2 c=vUv*2.-1.;float r=length(c),g=atan(c.x,c.y);float f=grow*4.-1.;float o=abs(sin(g*3.5+seed))*r+sin(g*10.)*r*.1;r+=o*.5;float v=1.-abs(r*2.-f);v*=pow(max(1.-r,0.),.1);v=smoothstep(.25,.51,v);gl_FragColor=vec4(mix(c2,c1,v),v*a);}'
};
const hquad = new THREE.PlaneGeometry(1, 1);
const FXG = {};
{
    const st = new THREE.Shape();
    for (let k = 0; k < 10; k++) { const a = k / 10 * TAU + Math.PI / 2, r = k % 2 ? 0.45 : 1; if (k) st.lineTo(Math.cos(a) * r, Math.sin(a) * r); else st.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
    FXG.star = new THREE.ShapeGeometry(st);
    FXG.ring = new THREE.RingGeometry(0.8, 1, 24);
    FXG.chunk = [new THREE.TetrahedronGeometry(1), new THREE.DodecahedronGeometry(1, 0), new THREE.OctahedronGeometry(1)];
    FXG.puff = [new THREE.IcosahedronGeometry(1, 0), new THREE.DodecahedronGeometry(1, 0), new THREE.IcosahedronGeometry(1, 1)];
}
const HF = { live: [] };
function hq(kind, u) { return new THREE.ShaderMaterial({ vertexShader: HVS, fragmentShader: HSH[kind], uniforms: Object.fromEntries(Object.entries(u).map(([k, v]) => [k, { value: v }])), transparent: true, depthTest: false, depthWrite: false }); }
function hadd(obj, life, upd, face = true) { obj.renderOrder = 10; scene.add(obj); HF.live.push({ obj, t: 0, life, upd, face }); }
function hsolid(geo, col, lit) { return new THREE.Mesh(geo, lit ? new THREE.MeshLambertMaterial({ color: col, transparent: true }) : new THREE.MeshBasicMaterial({ color: col, transparent: true, depthTest: false })); }
const hpop = k => Math.sin(Math.min(1, k) * Math.PI);
HF.hit = (at, s = 1.6) => {   // 맞음: 네 갈래 빛·퍼지는 둥근 빛·만화 별·고리·튀는 부스러기
    let m = new THREE.Mesh(hquad, hq('star', { c1: HC.cream, c2: HC.orange, shape: 2, soft: 0.15, a: 1 })); m.position.copy(at); m.scale.setScalar(0.2 * s);
    hadd(m, 0.16, (k, o) => { o.material.uniforms.shape.value = 0.4 + 1.6 * (1 - k); o.material.uniforms.a.value = 1 - k; o.scale.setScalar(0.2 * s * (1 + 0.5 * k)); });
    m = new THREE.Mesh(hquad, hq('core', { c1: HC.cream, c2: HC.orange, grow: 0.15, a: 1, seed: R01() * 6 })); m.position.copy(at); m.scale.setScalar(0.42 * s);
    hadd(m, 0.24, (k, o) => { o.material.uniforms.grow.value = 0.15 + 0.85 * k; o.material.uniforms.a.value = 1 - k * k; });
    m = hsolid(FXG.star, HC.gold); m.position.copy(at); const roll = R01() * 6; hadd(m, 0.2, (k, o) => { o.scale.setScalar(0.15 * s * hpop(k * 1.3)); o.rotateZ(roll); });
    m = hsolid(FXG.ring, HC.gold); m.position.copy(at); hadd(m, 0.26, (k, o) => { o.scale.setScalar(0.18 * s + 0.3 * s * k); o.material.opacity = 0.85 * (1 - k); });
    for (let i = 0, n = Math.round(4 * s); i < n; i++) {
        const c = hsolid(FXG.chunk[i % 3], i % 2 ? HC.cream : HC.gold); c.position.copy(at);
        const v = new THREE.Vector3((R01() - 0.5) * 2 * s, (R01() * 1.4 + 0.2) * s, (R01() - 0.5) * 2 * s), sz = 0.03 * (0.7 + R01() * 0.6) * Math.sqrt(s);
        hadd(c, 0.36, (k, o, dt) => { v.y -= 5 * dt; o.position.addScaledVector(v, dt); o.scale.setScalar(sz * (1 - k * 0.6)); o.rotation.x += dt * 9; }, false);
    }
};
HF.dust = (p, s = 1) => {   // 흙 터짐
    for (let i = 0, n = Math.round(5 * s); i < n; i++) {
        const c = hsolid(FXG.puff[i % 3], i % 2 ? 0xa98a66 : 0x8f7352, true); const a = R01() * TAU, r = 0.05 + R01() * 0.12 * s;
        c.position.set(p.x + Math.cos(a) * r, p.y + 0.03, p.z + Math.sin(a) * r);
        const v = new THREE.Vector3(Math.cos(a) * 0.5 * s, 0.15 + R01() * 0.25, Math.sin(a) * 0.5 * s), sz = (0.14 + R01() * 0.08) * s;
        hadd(c, 0.55 + R01() * 0.25, (k, o, dt) => { o.position.addScaledVector(v, dt); v.multiplyScalar(Math.pow(0.05, dt)); o.scale.setScalar(sz * (0.5 + k * 1.1)); o.material.opacity = 0.85 * (1 - k); }, false);
    }
    const ring = hsolid(FXG.ring, 0xd9bd8a, true); ring.position.set(p.x, p.y + 0.03, p.z); ring.rotation.x = -Math.PI / 2;
    hadd(ring, 0.4, (k, o) => { o.scale.setScalar(0.25 * s + 0.8 * s * k); o.material.opacity = 0.8 * (1 - k); }, false);
};
HF.flame = (p, bx, bz) => {   // 발 불꽃
    const c = hsolid(FXG.puff[Math.floor(R01() * 3)], HC.yellow); c.position.set(p.x + (R01() - 0.5) * 0.06, p.y + 0.04, p.z + (R01() - 0.5) * 0.06);
    const v = new THREE.Vector3(bx * (0.7 + R01() * 0.5) + (R01() - 0.5) * 0.4, 0.35 + R01() * 0.6, bz * (0.7 + R01() * 0.5) + (R01() - 0.5) * 0.4), sz = 0.1 + R01() * 0.06, col = new THREE.Color();
    c.quaternion.setFromUnitVectors(UPV, v.clone().normalize());
    hadd(c, 0.34 + R01() * 0.12, (k, o, dt) => {
        o.position.addScaledVector(v, dt); const q = sz * (k < 0.3 ? 0.6 + k * 2.2 : 1.26 - (k - 0.3) * 0.9); o.scale.set(q * 0.8, q * 1.9, q * 0.8);
        col.copy(HC.yellow).lerp(HC.orange, Math.min(1, k * 2.5)); if (k > 0.4) col.lerp(HC.red, Math.min(1, (k - 0.4) * 3)); if (k > 0.72) col.lerp(SMOKE, (k - 0.72) * 3.5);
        o.material.color.copy(col); o.material.opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
    }, false);
};
const windG = new THREE.BoxGeometry(1, 1, 1), windM = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false });
HF.wind = (p, tx, tz, v) => {   // 빨라질 때 몸 뒤로 그어지는 바람 줄
    const W = V.wind, m = new THREE.Mesh(windG, windM.clone()), L = W.len[0] + R01() * (W.len[1] - W.len[0]), sx = -tz, sz = tx, o = (R01() - 0.5) * 2 * W.side;
    m.position.set(p.x + sx * o - tx * 0.3, W.h[0] + R01() * (W.h[1] - W.h[0]), p.z + sz * o - tz * 0.3); m.rotation.y = Math.atan2(tx, tz);
    const th = 0.012 + R01() * 0.008; m.position.x -= tx * L * 0.5; m.position.z -= tz * L * 0.5;
    hadd(m, W.life, (k, ob, dt) => { ob.position.x += tx * v * W.follow * dt; ob.position.z += tz * v * W.follow * dt; ob.scale.set(th, th, L * (0.3 + k * 0.8)); ob.material.opacity = 0.9 * Math.sin(Math.PI * Math.min(1, k * 1.4)); }, false);
};
HF.glow = (p, s = 0.35, c = HC.orange) => { const m = new THREE.Mesh(hquad, hq('core', { c1: HC.yellow, c2: c, grow: 0.15, a: 0.9, seed: R01() * 6 })); m.position.copy(p); m.scale.setScalar(s); m.material.blending = THREE.AdditiveBlending; hadd(m, 0.2, (k, o) => { o.material.uniforms.grow.value = 0.15 + 0.85 * k; o.material.uniforms.a.value = 0.9 * (1 - k); }); };
function hfTick(dt) {
    for (let i = HF.live.length - 1; i >= 0; i--) {
        const e = HF.live[i]; e.t += dt; const k = Math.min(1, e.t / e.life);
        if (e.face) e.obj.lookAt(cam.position);
        e.upd(k, e.obj, dt);
        if (k >= 1) { scene.remove(e.obj); e.obj.material.dispose(); HF.live.splice(i, 1); }
    }
}
const jetG = [[0.13, 0.75, 0xff5a14, 0.85], [0.075, 0.48, 0xffe14a, 1]].map(([r, h, c, a]) => { const g = new THREE.ConeGeometry(r, h, 8, 1, true); g.translate(0, h / 2, 0); return { g, m: new THREE.MeshBasicMaterial({ color: lin(c), transparent: true, opacity: a, side: THREE.DoubleSide, depthWrite: false }) }; });
function jet() { const g = new THREE.Group(); for (const j of jetG) { const m = new THREE.Mesh(j.g, j.m); m.renderOrder = 9; g.add(m); } g.visible = false; scene.add(g); return g; }
// 먼지 낱장
let dustT = null; const dust = [];
function puff(x, z, n = 2, col = 0xc9a37a, sz = 1, bx = 0, bz = 0) {
    for (let k = 0; k < n; k++) {
        const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustT, color: col, transparent: true, opacity: 0.7, depthWrite: false }));
        m.position.set(x + (R01() - 0.5) * 0.4, 0.15, z + (R01() - 0.5) * 0.4);
        m.userData = { t: 0, l: 0.6 + R01() * 0.4, vx: bx + (R01() - 0.5) * 0.8, vy: 0.4 + R01() * 0.5, vz: bz + (R01() - 0.5) * 0.8, s: sz * 0.5 };
        scene.add(m); dust.push(m);
    }
}
function dustTick(dt) {
    for (let k = dust.length - 1; k >= 0; k--) {
        const m = dust[k], u = m.userData; u.t += dt; const a = u.t / u.l;
        m.position.x += u.vx * dt; m.position.y += u.vy * dt; m.position.z += u.vz * dt; m.scale.setScalar(u.s * (0.6 + a * 1.8)); m.material.opacity = 0.6 * (1 - a); u.vx *= 1 - 2 * dt; u.vz *= 1 - 2 * dt;
        if (a >= 1) { scene.remove(m); m.material.dispose(); dust.splice(k, 1); }
    }
}
// 폭죽: 빛 고리·불똥 + 오방색 종이 조각
const ringG = new THREE.RingGeometry(0.55, 0.72, 32), sparkG = new THREE.TetrahedronGeometry(0.07), fx = [];
function boom(at) {
    const r = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, depthTest: false, side: THREE.DoubleSide })); r.position.copy(at); r.renderOrder = 9; r.userData = { t: 0, l: 0.32, ring: 1 }; scene.add(r); fx.push(r);
    for (let k = 0; k < 10; k++) { const m = new THREE.Mesh(sparkG, new THREE.MeshBasicMaterial({ color: k % 2 ? 0xffffff : 0xffd24a, transparent: true, depthTest: false })); m.position.copy(at); m.renderOrder = 9; const a = R01() * TAU, e = (R01() - 0.3) * 1.6; m.userData = { t: 0, l: 0.45, v: new THREE.Vector3(Math.cos(a) * 3.2, e * 2.4 + 1, Math.sin(a) * 3.2) }; scene.add(m); fx.push(m); }
}
function fxTick(dt) {
    for (let k = fx.length - 1; k >= 0; k--) {
        const m = fx[k], u = m.userData; u.t += dt; const a = u.t / u.l;
        if (u.ring) { m.lookAt(cam.position); m.scale.setScalar(0.4 + a * 2.6); } else { m.position.addScaledVector(u.v, dt); u.v.y -= 9 * dt; m.rotation.x += dt * 12; }
        m.material.opacity = 1 - a; if (a >= 1) { scene.remove(m); m.material.dispose(); fx.splice(k, 1); }
    }
}
const OBANG = [0x2f5fa8, 0xc0392b, 0xe0b02e, 0xf2efe6, 0x2a2a2a];
const confG = new THREE.PlaneGeometry(0.12, 0.18), CONF = [];
function confetti(at, dir, n = V.pop.n) {
    const Cp = V.pop; boom(at); dir.normalize();
    for (let k = 0; k < n; k++) {
        const m = new THREE.Mesh(confG, new THREE.MeshBasicMaterial({ color: [...OBANG, 0xe0a82e, 0xe84a6a][k % 7], side: THREE.DoubleSide, transparent: true }));
        m.position.copy(at); m.rotation.set(R01() * 6, R01() * 6, 0);
        const v = dir.clone().add(new THREE.Vector3(R01() - 0.5, R01() - 0.5, R01() - 0.5).multiplyScalar(0.9)).normalize().multiplyScalar(Cp.v[0] + R01() * (Cp.v[1] - Cp.v[0]));
        m.userData = { t: 0, v, s: R01() * 6 }; scene.add(m); CONF.push(m);
    }
}
function confTick(dt) {
    const Cp = V.pop;
    for (let k = CONF.length - 1; k >= 0; k--) {
        const m = CONF[k], u = m.userData; u.t += dt; u.v.multiplyScalar(Math.max(0, 1 - 3 * dt)); u.v.y = Math.max(u.v.y - 9 * dt, -Cp.fall); m.position.addScaledVector(u.v, dt); m.position.x += Math.sin(u.t * 5 + u.s) * 0.4 * dt; m.rotation.x += dt * 7; m.rotation.y += dt * 4;
        const a = u.t / Cp.life; m.material.opacity = a < 0.75 ? 1 : (1 - a) / 0.25;
        if (a >= 1 || m.position.y < 0) { scene.remove(m); m.material.dispose(); CONF.splice(k, 1); }
    }
}
function clearFx() {
    for (const e of HF.live) { scene.remove(e.obj); e.obj.material.dispose(); } HF.live.length = 0;
    for (const m of dust) { scene.remove(m); m.material.dispose(); } dust.length = 0;
    for (const m of fx) { scene.remove(m); m.material.dispose(); } fx.length = 0;
    for (const m of CONF) { scene.remove(m); m.material.dispose(); } CONF.length = 0;
}

// ─── 비눗방울 막(출발선·결승선) ──────────────────────────────
// 주로를 가로질러 선 얇은 막 한 장(그림 한 번). 무지갯빛 얇은 막 + 둥근 테두리 + 닿은 자리 물결·작은 방울 — 그림 파일 없이 셰이더로.
// hit(world, 세기) = 몸이 닿은 자리(막 앞으로 살짝 부풀었다 물결). pop = 0→1 터짐(출발). vis = 막 진하기(테두리는 늘 보인다)
const MEM_HITS = 6;
const MEM_VS = `uniform vec4 hits[${MEM_HITS}];uniform float time,W;varying vec2 vP;varying vec3 vV,vN;
void main(){vec3 p=position;vP=vec2(p.x+W*.5,p.y);float b=0.;
for(int k=0;k<${MEM_HITS};k++){vec4 h=hits[k];float g=time-h.z;if(g<0.||g>2.)continue;float r=length(vP-h.xy);
 b+=h.w*(.2*exp(-r*r*4.)*exp(-g*6.)+.035*sin(r*10.-g*16.)*exp(-g*2.5)*exp(-r*.9));}
p.z+=b;vec4 w=modelMatrix*vec4(p,1.);vV=cameraPosition-w.xyz;vN=normalize(mat3(modelMatrix)*vec3(0.,0.,1.));gl_Position=projectionMatrix*viewMatrix*w;}`;
const MEM_FS = `uniform vec4 hits[${MEM_HITS}];uniform float time,W,H,vis,pop;varying vec2 vP;varying vec3 vV,vN;
vec3 hue(float h){return clamp(abs(mod(h*6.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.);}
float hs(float x){return fract(sin(x*127.1)*43758.5453);}
void main(){vec2 c=vP-vec2(W,H)*.5;float R=min(.45,H*.3);vec2 q=abs(c)-vec2(W,H)*.5+R;float sd=length(max(q,0.))+min(max(q.x,q.y),0.)-R;
if(sd>0.)discard;
if(pop>0.&&hs(floor(vP.x*5.)+floor(vP.y*5.)*31.)<pop*1.5)discard;
float ndv=abs(dot(normalize(vN),normalize(vV))),fr=pow(1.-ndv,2.);
float sw=sin(vP.x*1.3+sin(vP.y*2.1+time*.6)*1.4+time*.35)*.5+sin(vP.y*3.2-vP.x*.7+time*.5)*.3;
vec3 film=mix(vec3(1.),hue(fract(.55+sw*.3+vP.y*.09+fr*.7+time*.03)),.6);
float rim=smoothstep(-.12,-.02,sd),line=1.-smoothstep(0.,.03,abs(sd+.05));
float st=smoothstep(.93,1.,sin(vP.x*.33+vP.y*.95-time*.25)*.5+.5);
float rip=0.;
for(int k=0;k<${MEM_HITS};k++){vec4 h=hits[k];float g=time-h.z;if(g<0.||g>1.8)continue;float r=length(vP-h.xy),f=1.-g/1.8;
 rip+=h.w*f*(exp(-pow((r-g*2.2)*8.,2.))+.6*exp(-pow((r-g*1.2)*10.,2.)));
 for(int j=0;j<6;j++){float fj=float(j)+h.z*7.;vec2 b=h.xy+vec2((hs(fj)-.5)*1.6*g,g*(.35+hs(fj+3.)*.7));float br=.025+.03*hs(fj+5.);rip+=h.w*f*(1.-smoothstep(0.,.012,abs(length(vP-b)-br)));}}
float a=vis*(.08+fr*.35+st*.14)+rim*.4*max(vis,.55)+line*.8*max(vis,.6)+min(rip,1.2)*.85;
vec3 col=film*(.9+st*.4)+vec3(line*.35)+vec3(1.,.96,.82)*min(rip,1.);
gl_FragColor=vec4(col,clamp(a*(1.-pop),0.,1.));}`;
function makeMembrane() {
    const u = { hits: { value: Array.from({ length: MEM_HITS }, () => new THREE.Vector4(0, 0, -99, 0)) }, time: { value: 0 }, W: { value: 1 }, H: { value: V.mem.h }, vis: { value: 1 }, pop: { value: 0 } };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: u, vertexShader: MEM_VS, fragmentShader: MEM_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    m.frustumCulled = false; m.renderOrder = 4; m.visible = false; m.userData = { u, k: 0, W: 0 }; scene.add(m);
    return m;
}
// 막을 주로 u 자리에 가로로 세운다(난간 안쪽 끝에서 바깥 끝까지). 너비가 바뀌면 판을 다시 만든다
function placeMembrane(m, u) {
    const l0 = -1, l1 = stage.TW + 0.05, W = l1 - l0, o = C.path(u, (l0 + l1) / 2, P4);
    if (m.userData.W !== W) { m.geometry.dispose(); const g = new THREE.PlaneGeometry(W, V.mem.h, 40, 10); g.translate(0, V.mem.h / 2, 0); m.geometry = g; m.userData.W = W; m.userData.u.W.value = W; }
    m.position.set(o.x, 0, o.z); m.rotation.set(0, Math.atan2(o.tx, o.tz), 0); m.updateMatrixWorld(true);
    m.userData.u.pop.value = 0; m.userData.u.hits.value.forEach(h => h.set(0, 0, -99, 0));
}
function memHit(m, world, s, t) {
    const p = m.worldToLocal(tv2.copy(world)), d = m.userData;
    d.u.hits.value[d.k].set(p.x + d.W / 2, clamp(p.y, 0.15, V.mem.h - 0.1), t, s); d.k = (d.k + 1) % MEM_HITS;
}
// 작은 비눗방울 낱알(점 하나 그림 — 테두리만 무지갯빛인 동그라미). 막이 터질 때·몸이 뚫고 지날 때
const BUB_N = 160;
const BUB = { pts: null, pos: null, aux: null, v: [], life: new Float32Array(BUB_N), age: new Float32Array(BUB_N), live: 0, k: 0 };
function buildBubbles() {
    const g = new THREE.BufferGeometry();
    BUB.pos = new Float32Array(BUB_N * 3); BUB.aux = new Float32Array(BUB_N * 3);   // aux = 크기, 남은 비율, 빛깔
    g.setAttribute('position', new THREE.BufferAttribute(BUB.pos, 3)); g.setAttribute('aux', new THREE.BufferAttribute(BUB.aux, 3));
    for (let k = 0; k < BUB_N; k++) BUB.v.push(new THREE.Vector3());
    BUB.pts = new THREE.Points(g, new THREE.ShaderMaterial({
        uniforms: { scale: { value: 400 } }, transparent: true, depthWrite: false,
        vertexShader: 'attribute vec3 aux;uniform float scale;varying vec3 vA;void main(){vA=aux;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=aux.y>0.?aux.x*scale/-mv.z:0.;gl_Position=projectionMatrix*mv;}',
        fragmentShader: 'varying vec3 vA;vec3 hue(float h){return clamp(abs(mod(h*6.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.);}void main(){vec2 c=gl_PointCoord-.5;float d=length(c)*2.;if(d>1.)discard;float ring=smoothstep(.62,.9,d)*(1.-smoothstep(.92,1.,d)),spot=1.-smoothstep(0.,.18,length(c-vec2(-.17,-.17)));vec3 col=mix(vec3(1.),hue(fract(vA.z+d*.5)),.55);gl_FragColor=vec4(col,(ring*.85+spot*.9+.06)*min(1.,vA.y*2.5));}'
    }));
    BUB.pts.frustumCulled = false; BUB.pts.renderOrder = 11; BUB.pts.visible = false; scene.add(BUB.pts);
}
// at 근처에 n 알: v = 기본 속도(바깥으로 spread 만큼 흩어진다)
function bubbles(at, n, v, spread, size = 0.12) {
    for (let q = 0; q < n; q++) {
        const k = BUB.k; BUB.k = (BUB.k + 1) % BUB_N;
        BUB.pos[k * 3] = at.x + (R01() - 0.5) * spread * 0.6; BUB.pos[k * 3 + 1] = Math.max(0.1, at.y + (R01() - 0.5) * spread * 0.6); BUB.pos[k * 3 + 2] = at.z + (R01() - 0.5) * spread * 0.6;
        BUB.v[k].set(v.x + (R01() - 0.5) * spread * 2, v.y + 0.3 + R01() * 0.8, v.z + (R01() - 0.5) * spread * 2);
        BUB.life[k] = 0.7 + R01() * 0.7; BUB.age[k] = 0; BUB.aux[k * 3] = size * (0.5 + R01()); BUB.aux[k * 3 + 1] = 1; BUB.aux[k * 3 + 2] = R01();
    }
    BUB.live = BUB_N;
}
function bubbleTick(dt) {
    if (!BUB.live) return;
    let any = 0;
    for (let k = 0; k < BUB_N; k++) {
        if (BUB.aux[k * 3 + 1] <= 0) continue;
        BUB.age[k] += dt; const f = 1 - BUB.age[k] / BUB.life[k];
        if (f <= 0) { BUB.aux[k * 3 + 1] = 0; continue; }
        any++; const v = BUB.v[k]; v.multiplyScalar(Math.max(0, 1 - 2.2 * dt)); v.y += 0.25 * dt;
        BUB.pos[k * 3] += v.x * dt; BUB.pos[k * 3 + 1] += v.y * dt; BUB.pos[k * 3 + 2] += v.z * dt; BUB.aux[k * 3 + 1] = f;
    }
    BUB.live = any; BUB.pts.visible = any > 0;
    BUB.pts.geometry.attributes.position.needsUpdate = true; BUB.pts.geometry.attributes.aux.needsUpdate = true;
    BUB.pts.material.uniforms.scale.value = renderer.domElement.height / (2 * Math.tan(cam.fov * Math.PI / 360));
}
function clearBubbles() { BUB.aux.fill(0); BUB.live = 0; if (BUB.pts) { BUB.pts.visible = false; BUB.pts.renderOrder = 11; } }
let memStart = null, memFin = null;
// 막이 터진다: 판이 구멍 나며 사라지고, 막 자리 곳곳에서 방울이 앞으로 튄다
function popMembrane(m, loud) {
    m.userData.popAt = clock;
    if (!loud) { m.visible = false; return; }
    const W = m.userData.W, o = {};
    for (let k = 0; k < 9; k++) {
        const l = -1 + W * (k + 0.5) / 9; C.path(SH.start + V.mem.startD, l, o);
        bubbles(tv.set(o.x, 0.3 + (k % 3) * 0.45, o.z), 7, tv2.set(o.tx * 2.2, 0.2, o.tz * 2.2), 0.9, 0.16);
    }
}
function membraneTick(dt) {
    for (const m of [memStart, memFin]) {
        if (!m || !m.visible) continue;
        const u = m.userData.u; u.time.value = clock;
        if (m.userData.popAt != null) { const k = (clock - m.userData.popAt) / 0.28; u.pop.value = Math.min(1, k); if (k >= 1) { m.visible = false; m.userData.popAt = null; } }
    }
}

// 아이템 발동 멈춤: 판 전체를 어둡게, 쓴 동물만 어둠 위에 밝게, 발밑에 무지개빛 팔각 무늬(산삼 그대로)
let dark = null, aura = null;
function buildFocusFx() {
    dark = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        uniforms: { a: { value: 0 }, ln: { value: 0 }, t: { value: 0 }, n: { value: 44 }, w: { value: 0.3 }, len: { value: 0.3 }, spd: { value: 2 }, ang: { value: 0 } },
        vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader: 'uniform float a,ln,t,n,w,len,spd,ang;varying vec2 vUv;float h(float x){return fract(sin(x*127.1)*43758.5453);}void main(){vec2 p=vUv-.5;float c=cos(ang),s=sin(ang);p=vec2(c*p.x-s*p.y,s*p.x+c*p.y);float k=floor((p.x+.75)*n),r=h(k),x=abs(fract((p.x+.75)*n)-.5)*2.;float y=fract(p.y/(1.+r)+t*spd*(.6+r*.8)/(1.+r)+r*9.);float L=ln*step(.4,r)*(1.-smoothstep(w*r*.5,w*r,x))*(1.-smoothstep(0.,len,y))*(.5+.5*r);float A=max(a,L);gl_FragColor=vec4(vec3(L/max(A,1e-4)),A);}',
        transparent: true, depthTest: false, depthWrite: false
    }));
    dark.frustumCulled = false; dark.renderOrder = 50; dark.visible = false; scene.add(dark);
    const HUE = 'vec3 hue(float h){return clamp(abs(mod(h*6.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.);}';
    const auraM = fs => new THREE.ShaderMaterial({ uniforms: { a: { value: 1 }, t: { value: 0 }, h0: { value: 0 }, h1: { value: 1 } }, vertexShader: 'varying vec3 p;varying vec2 vUv;void main(){p=position;vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform float a,t,h0,h1;varying vec3 p;varying vec2 vUv;' + HUE + 'vec3 band(float x){return hue(h0+(h1-h0)*(.5+.5*sin(6.2832*x)));}' + fs, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    aura = new THREE.Group(); aura.visible = false; scene.add(aura);
    const ring = 'void main(){gl_FragColor=vec4(band(atan(p.y,p.x)/6.2832+t),a);}';
    for (const [r0, r1] of [[0.82, 1], [0.5, 0.6]]) { const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 8, 1), auraM(ring)); m.rotation.x = -Math.PI / 2; m.renderOrder = 61; aura.add(m); }
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.82, 1.2, 8, 1, true), auraM('void main(){gl_FragColor=vec4(band(vUv.x+t),a*.35*(1.-vUv.y)*(1.-vUv.y));}')); col.position.y = 0.6; col.renderOrder = 61; aura.add(col);
}
function lift(R, onOff) {
    if (!R || R.lifted === onOff) return; R.lifted = onOff;
    R.g.traverse(o => {
        if (!o.material || o.isSprite) return;
        for (const m of [].concat(o.material)) { if (!('tr' in m.userData)) m.userData.tr = m.transparent; m.transparent = onOff ? true : m.userData.tr; }
        if (onOff) { if (o.userData.ro == null) o.userData.ro = o.renderOrder; o.renderOrder = 60; } else if (o.userData.ro != null) o.renderOrder = o.userData.ro;
    });
}

// ─── 동물 ─────────────────────────────────────────────
function shortName(n, max) { const a = Array.from(String(n || '')); return a.length > max ? a.slice(0, max).join('') + '…' : a.join(''); }
function spriteTex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
function numSprite(R, mine) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    g.fillStyle = '#2a1f14'; g.beginPath(); g.arc(32, 32, 30, 0, 7); g.fill();
    g.fillStyle = PLATE_COLORS[R.colorIdx % 12]; g.beginPath(); g.arc(32, 32, 25, 0, 7); g.fill();
    if (mine) { g.strokeStyle = '#e0a82e'; g.lineWidth = 5; g.beginPath(); g.arc(32, 32, 27, 0, 7); g.stroke(); }
    g.fillStyle = PLATE_INK[R.colorIdx % 12]; g.font = "bold 34px 'Black Han Sans',sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(R.no, 32, 35);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: spriteTex(c), depthTest: false, sizeAttenuation: false, transparent: true }));
    s.scale.set(0.032, 0.032, 1); s.renderOrder = 5; return s;
}
// 고른 사람(출발 뒤에만 공개된다 — 대기 줄엔 pickers 가 없다)
function whoText(R) { return R.pickers && R.pickers.length ? R.pickers.join(', ') : ''; }
// 출발문 이름: 한 명 = 이름, 여럿 = '민수 외 2명'(긴 이름은 줄인다)
function whoShort(R) { const p = R.pickers || []; return !p.length ? '' : p.length > 1 ? shortName(p[0], 5) + ' 외 ' + (p.length - 1) + '명' : shortName(p[0], 7); }
function makeStars() {
    const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: 0xffe066, depthTest: false, side: THREE.DoubleSide });
    for (let k = 0; k < 4; k++) { const s = new THREE.Mesh(FXG.star, m); s.scale.setScalar(0.09); s.userData.a = k / 4 * TAU; s.renderOrder = 6; g.add(s); }
    g.visible = false; return g;
}
function makeRunner(spec, file, gear, info) {
    const actor = createCharacter(file, spec, gear, 4);
    actor.setSkin('base');
    const s = SCALE[spec.id] || 1.1;
    actor.model.scale.setScalar(s);
    actor.model.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = !/_ink/i.test(o.name); } });   // 외곽선 껍질은 몸과 같은 그림자 — 그림자 그리기에서 뺀다
    const top = Math.max(0.8, actor.dressedBounds.max.y * s);
    const g = new THREE.Group(), piv = new THREE.Group();
    piv.position.y = top * 0.45; g.add(piv); piv.add(actor.model); actor.model.position.y = -top * 0.45;   // 구를 때 몸 가운데를 축으로
    scene.add(g);
    const R = {
        // gate = 출발 칸(출전 번호 0부터), no = 번호판 숫자. 계산 순번 i 와 다를 수 있다(안 고른 동물은 달리지 않아 빠진다)
        i: info.i, gate: info.gate != null ? info.gate : info.i, no: (info.gate != null ? info.gate : info.i) + 1, bench: !!info.bench,
        owner: info.owner, creature: spec.id, colorIdx: info.colorIdx, dim: !!info.dim, pickers: info.pickers || null, pk: (info.pickers || []).join(','),
        spec, actor, g, piv, model: actor.model, top, pose: makeMotion(actor.model, spec.id, info.i),
        head: actor.model.getObjectByName('Head'), tail: actor.model.getObjectByName('Tail'), jets: [jet(), jet()], ghosts: [], face: ''
    };
    R.tag = numSprite(R, false); R.tag.position.y = top + 0.42; g.add(R.tag);
    R.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.3, 4), new THREE.MeshBasicMaterial({ color: 0xe0a82e })); R.arrow.rotation.x = Math.PI; R.arrow.position.y = top + 0.9; g.add(R.arrow);
    R.stars = makeStars(); R.stars.position.y = top + 0.15; g.add(R.stars);
    groundPts(R);
    return R;
}
function disposeRunner(R) {
    lift(R, false); scene.remove(R.g);
    for (const j of R.jets) scene.remove(j);
    for (const h of R.ghosts) scene.remove(h);
    if (R.held) scene.remove(R.held);
    R.g.traverse(o => { if (o.isSprite && o.material.map) { o.material.map.dispose(); o.material.dispose(); } });
}
function markMe() {
    for (const R of runners) {
        // 내 동물: 출발 뒤엔 고른 사람 목록, 대기 줄엔 내가 고른 동물(서버가 나에게만 알려 준다), 사람 이름표 미리보기(개발 도구)는 주인 이름
        const mine = R.pickers ? !!me && R.pickers.includes(me) : myPick ? R.creature === myPick : !!me && R.owner === me;
        if (R.mine !== mine) { R.mine = mine; R.g.remove(R.tag); R.tag.material.map.dispose(); R.tag = numSprite(R, mine); R.tag.position.y = R.top + 0.42; R.g.add(R.tag); }
        R.arrow.visible = mine;
    }
}

// list: [{i, gate, owner, creature, colorIdx, dim, pickers}] — 같은 자리·같은 동물·같은 주인이면 그대로 둔다.
// benchList: 아무도 안 고른 동물 [{gate, owner, creature, colorIdx}] — 경주 내내 출발문에 앉아 있다(경마 unbetted_stop)
async function setRunners(list, benchList = []) {
    const token = ++buildToken;
    const gear = await loadAssets();
    await Promise.all([...new Set(list.concat(benchList).map(p => p.creature))].map(loadSpecies));
    if (token !== buildToken) return false;
    const keyOf = r => (r.bench ? 'b' : '') + r.i + '|' + r.gate + '|' + r.creature + '|' + r.owner;
    const keep = new Map(runners.concat(bench).map(r => [keyOf(r), r]));
    const next = [], nextBench = [];
    for (const info of list.concat(benchList.map((b, k) => ({ ...b, i: 100 + k, bench: true })))) {
        if (info.gate == null) info.gate = info.i;
        const key = keyOf(info);
        let R = keep.get(key);
        if (R) keep.delete(key);
        else {
            const spec = gear.animals.find(a => a.id === info.creature) || gear.animals[0];
            R = makeRunner(spec, await loadSpecies(spec.id), { hat: gear.hat, bow: gear.bow }, info);
            R.face = portrait(R);
        }
        R.dim = !!info.dim; R.mine = undefined;
        const pk = (info.pickers || []).join(',');
        if (R.pk !== pk) { R.pk = pk; R.pickers = info.pickers || null; }
        R.g.visible = true;
        (info.bench ? nextBench : next).push(R);
    }
    for (const R of keep.values()) disposeRunner(R);
    runners = next; bench = nextBench;
    markMe();
    ensureStage(C.laneCount(runners.length));
    bakeCrowd();
    return true;
}

// 얼굴 그림: 머리만 따로 찍어 순위 목록·컷인·전광판에 쓴다(산삼 portraits)
const pScene = new THREE.Scene(), pCam = new THREE.PerspectiveCamera(22, 1, 0.05, 20);
let pRT = null;
function grabPixels(rt, w, h) {
    const buf = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf);
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) img.data.set(buf.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    g.putImageData(img, 0, 0); return c;
}
function withAlone(R, fn) {   // 몸만 따로 찍는 장면에 옮겨 fn, 끝나면 제자리로
    const m = R.model, parent = m.parent, keep = m.position.clone();
    pScene.add(m); m.position.set(0, 0, 0);
    try { fn(m); } finally { parent.add(m); m.position.copy(keep); }
}
function portrait(R) {
    if (!pRT) pRT = new THREE.WebGLRenderTarget(256, 256, { colorSpace: THREE.SRGBColorSpace });
    let fg = null;
    withAlone(R, m => {
        R.pose('idle', 0.4, 0, 0); m.updateMatrixWorld(true);
        const s = SCALE[R.creature] || 1.1, top = R.actor.dressedBounds.max.y * s, hp = new THREE.Vector3();
        if (R.head) R.head.getWorldPosition(hp); else hp.set(0, top * 0.7, 0);
        const lo = Math.max(0, hp.y - top * 0.3), mid = new THREE.Vector3(0, (lo + top) / 2, hp.z * 0.5);
        pCam.position.set(0.14, 0.06, 1).normalize().multiplyScalar((top - lo) / 2 * 1.12 / Math.tan(11 * Math.PI / 180)).add(mid); pCam.lookAt(mid);
        renderer.setRenderTarget(pRT); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(pScene, pCam);
        fg = grabPixels(pRT, 256, 256); renderer.setRenderTarget(null);
    });
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    const col = PLATE_COLORS[R.colorIdx % 12], gr = g.createRadialGradient(128, 110, 20, 128, 128, 170);
    gr.addColorStop(0, col === '#23272f' ? '#6a6a72' : col); gr.addColorStop(1, '#2a1f14'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    g.drawImage(fg, 0, 0);
    return c.toDataURL('image/png');
}

// 머리 위 배지 그림: 경주에 나오는 물건(솔방울·고추)과 기술 별을 한 번씩 찍어 둔다
const ICON = {};
let iScene = null;
function iconOf(kind) {
    if (ICON[kind] !== undefined) return ICON[kind];
    if (!renderer) return '';
    if (!pRT) pRT = new THREE.WebGLRenderTarget(256, 256, { colorSpace: THREE.SRGBColorSpace });
    if (!iScene) { iScene = new THREE.Scene(); iScene.add(new THREE.HemisphereLight(0xfff2d8, 0x6a5a40, 2.6)); const l = new THREE.DirectionalLight(0xffffff, 2); l.position.set(1, 2, 3); iScene.add(l); }
    const obj = kind === 'skill' ? new THREE.Mesh(FXG.star, new THREE.MeshBasicMaterial({ color: 0xffd24a, side: THREE.DoubleSide })) : itemMesh(kind);
    if (kind === 'skill') obj.scale.setScalar(0.1); else obj.rotation.set(0.35, 0.6, kind === 'boost' ? 0.7 : 0);
    iScene.add(obj);
    pCam.position.set(0, 0, 0.62); pCam.lookAt(0, 0, 0);
    renderer.setRenderTarget(pRT); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(iScene, pCam);
    const c = grabPixels(pRT, 256, 256); renderer.setRenderTarget(null);
    iScene.remove(obj); if (kind === 'skill') obj.material.dispose(); else disposeTree(obj);
    const s = document.createElement('canvas'); s.width = s.height = 96; s.getContext('2d').drawImage(c, 0, 0, 96, 96);
    return (ICON[kind] = s.toDataURL('image/png'));
}

// 관중: 달리는 동물 종류(+ 스킨 입은 변형)를 'win' 자세 두 장면으로 찍은 낱장 + 안마당 놀이 무리 — js/derby-3d-crowd.js
function bakeCrowd() {
    if (!stage || !runners.length) return;
    const kinds = [...new Set(runners.map(R => R.creature))];
    const key = stageNL + '|' + kinds.join(',');
    if (key === crowdKey) return;
    crowdKey = key;
    if (crowd) crowd.dispose();
    crowd = makeCrowd({ renderer, scene, stage, runners, withAlone, grabPixels, mobile: MOBILE, scale: SCALE, load: () => Promise.all([loadAssets(), ...kinds.map(loadSpecies)]) });
}

function ensureStage(NL) {
    if (stage && stageNL === NL) return;
    if (stage) { if (crowd) crowd.dispose(); scene.remove(stage.group); disposeTree(stage.group); crowd = null; crowdKey = ''; }
    stage = buildStage(NL); stageNL = NL; scene.add(stage.group);
    stage.placeGate(C.startOf(C.COURSES[SH ? SH.tl.course : 0]));
    bakeCrowd();
}

// ─── HUD(산삼 화면 글·칩·막대·컷인·도장·전광판) ─────────────────
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; }
function buildHud(root) {
    const L = el('div', 'drs');
    L.innerHTML = '<div class="drs-rush"></div><div class="drs-hush"></div><div class="drs-lbx"></div>' +
        '<div class="drs-bar"><span class="rn"></span><div class="trk"><span class="fin"></span></div><span class="left"></span></div>' +
        '<div class="drs-my"></div><div class="drs-ff">빨리 감기 <b>▶▶</b></div>' +
        '<div class="drs-rank"></div><div class="drs-cast"><span class="ln"></span></div>' +
        '<div class="drs-inset"><span class="lb"><i class="plate"></i>내 동물</span></div>' +
        '<div class="drs-gnames"></div><div class="drs-heads"></div>' +
        '<div class="drs-stamp"></div><div class="drs-count"></div>' +
        '<div class="drs-intro"><div class="in"><span class="a"></span><span class="b"></span><span class="c"></span></div></div>' +
        '<div class="drs-tags"></div><div class="drs-places"></div>' +
        '<div class="drs-cut"><div class="dim"></div><div class="slab"></div><div class="streak"></div><div class="por"></div><div class="who"></div><div class="nm"></div></div>' +
        '<div class="drs-flash"></div><div class="drs-dip"></div>' +
        '<div class="drs-board"><div class="led"><h2></h2><span class="kak">확정</span><div class="rows"></div></div></div><div class="drs-pay"><span class="res"></span></div>';
    root.appendChild(L);
    const q = s => L.querySelector(s);
    Object.assign(hud, { root: L, rush: q('.drs-rush'), hush: q('.drs-hush'), lbx: q('.drs-lbx'), bar: q('.drs-bar'), rn: q('.drs-bar .rn'), trk: q('.trk'), left: q('.drs-bar .left'),
        my: q('.drs-my'), ff: q('.drs-ff'), rank: q('.drs-rank'), cast: q('.drs-cast'), ln: q('.drs-cast .ln'), stamp: q('.drs-stamp'), count: q('.drs-count'), intro: q('.drs-intro'),
        gnames: q('.drs-gnames'), heads: q('.drs-heads'), headEl: [],
        tags: q('.drs-tags'), places: q('.drs-places'), placeEl: [], cut: q('.drs-cut'), flash: q('.drs-flash'), dip: q('.drs-dip'), board: q('.drs-board'), rows: q('.drs-board .rows'), kak: q('.drs-board .kak'),
        pay: q('.drs-pay'), res: q('.drs-pay .res'), bTitle: q('.drs-board h2'), rowEl: [], dotEl: [], inset: q('.drs-inset'), insetNo: q('.drs-inset .plate') });
}
const on = (e, v) => e.classList.toggle('on', !!v);
function hudReset() {
    for (const k of ['rush', 'hush', 'lbx', 'bar', 'my', 'ff', 'rank', 'cast', 'cut', 'board', 'pay', 'kak', 'gnames']) on(hud[k], false);
    hud.stamp.className = 'drs-stamp'; hud.count.className = 'drs-count'; hud.intro.className = 'drs-intro'; hud.board.classList.remove('hero');
    hud.dip.style.transition = 'none'; hud.dip.style.opacity = 0; hud.flash.style.opacity = 0; hud.tags.innerHTML = ''; hud.tags.dataset.key = ''; hud.ln.innerHTML = ''; hud.places.innerHTML = ''; hud.placeEl = [];
    hud.gnames.innerHTML = ''; hud.heads.innerHTML = ''; hud.headEl = []; hud.my.innerHTML = ''; hud.my.dataset.key = '';
    insetLayout(false); INS.show = INS.want = false; INS.a = 0; insetFade();
}
// 순위 목록(v7 — 사용자 "순위가 누군지 안 보인다, 랭킹 순서가 어딘가에"): 왼쪽에 1등부터 꼴찌까지 한 줄씩(등수·번호판·얼굴·동물 이름·고른 사람·힘 막대).
// 순서가 바뀌면 줄이 위아래로 미끄러진다. 당첨 등수 줄은 빨간 틀과 'N등 당첨' 딱지가 늘 그 자리에 있다 — 동물이 그 줄로 들어오고 나가는 게 보인다
function hudBuildRace() {
    const N = runners.length;
    hud.rank.innerHTML = ''; hud.trk.querySelectorAll('.dot,.ph,.sp').forEach(e => e.remove()); hud.rowEl = []; hud.dotEl = [];
    for (const f of V.phase) { const e = el('span', 'ph'); e.style.width = f * 100 + '%'; hud.trk.append(e); }
    const sp = el('span', 'sp'); sp.style.width = V.spurt * 100 + '%'; hud.trk.append(sp);
    hud.rank.style.setProperty('--n', Math.max(4, N));
    if (N > 1) { const slot = el('div', 'slot', `<span class="tg">${tgtWord()} 당첨</span>`); slot.style.setProperty('--k', SH.target - 1); hud.rank.append(slot); }
    runners.forEach(R => {
        const ink = PLATE_INK[R.colorIdx % 12], bg = PLATE_COLORS[R.colorIdx % 12], who = whoShort(R);
        const c = el('div', 'row' + (R.mine ? ' me' : ''), `<span class="rk"></span><span class="face" style="background-image:url(${R.face})"><i class="plate" style="background:${bg};color:${ink}">${R.no}</i></span><span class="tx"><b></b>${who ? '<small></small>' : ''}<span class="hp"><i></i></span></span>`);
        c.querySelector('b').textContent = shortName(R.owner, 6); if (who) c.querySelector('small').textContent = who;
        hud.rank.append(c); hud.rowEl[R.i] = c;
        const pe = el('span', 'pl'); hud.places.append(pe); hud.placeEl[R.i] = pe;
        const he = el('span', 'hb'); hud.heads.append(he); hud.headEl[R.i] = he;
        const d = el('span', 'dot' + (R.mine ? ' me' : '')); d.style.background = bg; d.style.color = ink; d.textContent = R.no; hud.trk.append(d); hud.dotEl[R.i] = d;
    });
}
let castTimer = 0, castWin = window, quiet = false;   // quiet = 화면에 없는 사건 — 자막·도장을 안 낸다(react)
function say(html) {
    if (quiet) return;
    const b = hud.ln; b.innerHTML = html; b.classList.remove('new', 'old'); void b.offsetWidth; b.classList.add('new');
    castWin.clearTimeout(castTimer); castWin = win(); castTimer = castWin.setTimeout(() => b.classList.add('old'), V.castHold * 1000);
}
function nm(i) { const R = SH.byIdx[i]; if (!R) return ''; const n = esc(shortName(R.owner, 8)); return R.mine ? `<span class="me">${n}</span>` : `<b>${n}</b>`; }
// 머리 위 작은 배지(1초 남짓): 아이템·기술은 그림, 나머지는 짧은 글. cls = attack | self | guard (색)
function headBadge(i, kind, txt, cls) {
    const e = hud.headEl[i]; if (!e) return;
    const ic = kind ? iconOf(kind) : '';
    e.innerHTML = (ic ? `<i style="background-image:url(${ic})"></i>` : '') + (txt ? `<span>${esc(txt)}</span>` : '');
    e.className = 'hb ' + (cls || 'self'); void e.offsetWidth; e.classList.add('on');
    e._until = clock + V.heads.life;
}
function stamp(t, cls = '') { if (quiet) return; const s = hud.stamp; s.className = 'drs-stamp'; void s.offsetWidth; s.textContent = t; s.className = 'drs-stamp on ' + cls; }
function flash(a = 0.7) { const f = hud.flash; f.style.transition = 'none'; f.style.opacity = a; win().requestAnimationFrame(() => { f.style.transition = 'opacity .5s'; f.style.opacity = 0; }); }
function cutin(i, name) {
    const R = SH.byIdx[i], c = hud.cut;
    c.querySelector('.slab').style.background = `linear-gradient(90deg,${PLATE_COLORS[R.colorIdx % 12]},#2a1f14)`;
    c.querySelector('.por').style.backgroundImage = `url(${R.face})`; c.querySelector('.nm').textContent = name; c.querySelector('.who').textContent = shortName(R.owner + (whoText(R) ? ' · ' + whoText(R) : ''), 18);
    c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); flash(0.5);
}

// ─── 재생 ─────────────────────────────────────────────
// 판 하나: 타임라인 + 재생 계획 + 사건 묶음(던지기·불꽃·바위) + 진행 표시 상태
function prepareShow(payload) {
    const tl = payload, pl = TM.plan(tl), N = tl.frames[0].length / 3, course = C.COURSES[tl.course], ev = tl.events;
    const evAt = (pred, from) => { for (let k = from; k < ev.length; k++) if (pred(ev[k])) return k; return -1; };
    const projs = [], fires = [], winds = [], acts = [], pebs = [], P0 = {};
    let boulder = null;
    ev.forEach((e, k) => {
        const t = e.t / 1000;
        // 넘어짐·휘청의 원인 돌멩이: 그때 그 동물 자리(코끝 조금 앞, 같은 레인). 보이는 시각 D 기준으로 앞뒤에 놓인다
        if (e.k === 'trip' || e.k === 'stumble') { TM.posAt(tl, e.i, t, P0); pebs.push({ q: k, i: e.i, d: P0.d + V.peb.ahead, lane: P0.lane, D: pl.evDisp[k], big: e.k === 'trip' }); }
        if (e.k === 'throw') {
            const land = evAt(x => (x.k === 'hitItem' && x.i === e.i && x.j === e.j) || (x.k === 'dodge' && x.i === e.j && x.j === e.i) || (x.k === 'miss' && x.i === e.i && x.j === e.j), k + 1);
            projs.push({ from: e.i, j: e.j, t0: t, t1: land >= 0 ? ev[land].t / 1000 : t + V.item.fly, res: land >= 0 ? ev[land].k : 'miss', landD: land >= 0 ? pl.evDisp[land] : 0 });
        } else if (e.k === 'boost') fires.push({ i: e.i, t0: t, t1: t + V.item.boostT });
        else if (e.k === 'skill') winds.push({ i: e.i, t0: t, t1: t + (e.dur || 3) });
        else if (e.k === 'item') acts.push({ i: e.i, kind: e.kind, t0: t, t1: t + V.item.reach + (e.kind === 'throw' ? V.item.wind : 0.15) });
        else if (e.k === 'boulder') boulder = { t0: t, d: e.d, y: e.y, vy: e.vy, r: e.r || V.rock.r };
    });
    const place = []; tl.finishOrder.forEach((idx, k) => { place[idx] = k + 1; });
    // 당첨 등수(서버 투표 룰렛) — 재생 계획과 같은 값(js/derby-timing.js targetOf). 결과가 없는 미리보기(개발 도구)는 꼴찌
    const res = tl.result && tl.result.outcome ? tl.result : null, target = pl.target;
    return {
        tl, pl, N, course, L: tl.L, start: C.startOf(course), NL: tl.laneCount, place, res, target,
        projs, fires, winds, acts, pebs, pebM: new Map(), boulder, shotEv: new Set(pl.shots.flatMap(s => s.ev)),
        ek: 0, phase: '', fin: 0, finCall: 0, lastPos: 0, sayFlip: 0, cutIdx: 0, cutShown: -1, cnt: -1, finished: new Array(N).fill(false), touched: new Array(N).fill(false),
        projM: new Map(), rockM: null, rockOn: false, spot: null, boardShown: false, podT: 0, focusR: null, focusW: 0, startAt: 0, byIdx: [],
        photoShown: false, done: false, D: 0, blur: 0, dgAt: -1, burstDone: false, heroOn: false, si: 0, pk: 0, my: null
    };
}
const P3 = {}, P4 = {}, tv = new THREE.Vector3(), tv2 = new THREE.Vector3();
// 지금 경주 시각의 모든 주자 상태
const RS = { t: 0, run: [], order: [] };
function stateOf(i, tMs) {
    const a = SH.tl.states[i]; let lo = 0, hi = a.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (a[m][0] <= tMs) lo = m; else hi = m - 1; }
    const nx = a[lo + 1];
    return { code: a[lo][1], since: a[lo][0] / 1000, until: nx ? nx[0] / 1000 : Infinity };
}
function readRace(rt) {
    const tl = SH.tl, N = SH.N; RS.t = rt;
    for (let i = 0; i < N; i++) {
        const r = RS.run[i] || (RS.run[i] = {});
        TM.posAt(tl, i, rt, r);
        r.v = (TM.posAt(tl, i, rt + 0.05, P4).d - TM.posAt(tl, i, Math.max(0, rt - 0.05), P3).d) / 0.1;
        const s = stateOf(i, rt * 1000); r.st = ST[s.code]; r.since = s.since; r.until = s.until;
        r.fin = SH.finished[i];
        const hk = Math.min(tl.hp[i].length - 1, Math.floor(rt * 1000 / tl.hpMs)); r.hp = tl.hp[i][Math.max(0, hk)];
    }
    RS.run.length = N;
    RS.order = RS.run.map((r, i) => i).sort((a, b) => {
        const A = RS.run[a], B = RS.run[b];
        if (A.fin && B.fin) return SH.place[a] - SH.place[b];
        if (A.fin) return -1; if (B.fin) return 1;
        return B.d - A.d || a - b;
    });
}
function packD() {
    let ld = -1e9; for (const r of RS.run) if (r.d > ld) ld = r.d;
    let sd = 0, sl = 0, n = 0; for (const r of RS.run) if (r.d > ld - 7 * PACE) { sd += r.d; sl += r.lane; n++; }
    return [sd / n, ld, sl / n];
}
// 당첨 등수 다툼: 지금 순서에서 당첨 칸과 그 앞뒤(3등 당첨 → 2~4위, 꼴찌 당첨 → 마지막 두 마리, 1등 당첨 → 1·2위)
function tgtGroup() {
    const o = RS.order, N = SH.N, K = SH.target - 1;
    if (N < 2) return o.slice(0, 1);
    const a = K >= N - 1 ? N - 2 : Math.max(0, K - 1), b = K >= N - 1 ? N - 1 : K + 1;
    return o.slice(a, b + 1);
}
// 다툼 무리 중 아직 안 들어온 동물의 [앞 거리, 뒤 거리, 레인 평균] (다 들어왔으면 당첨 칸 동물)
function tgtSpan() {
    let hi = -1e9, lo = 1e9, sl = 0, n = 0;
    for (const i of tgtGroup()) { const r = RS.run[i]; if (r.fin) continue; hi = Math.max(hi, r.d); lo = Math.min(lo, r.d); sl += r.lane; n++; }
    if (!n) { const r = RS.run[RS.order[SH.target - 1]]; return [r.d, r.d, r.lane]; }
    return [hi, lo, sl / n];
}
function groupSpan(n) { const ds = RS.run.filter(r => !r.fin).map(r => r.d).sort((a, b) => b - a); return ds.length < 2 ? 0 : Math.min(V.final.span * PACE, ds[0] - ds[Math.min(n, ds.length) - 1]); }

// ─── 카메라(산삼 camWant·director 그대로) ─────────────────────
// whoSet = 사건·내 동물 화면에 담을 동물, rock = 바위도 담기(담을 동물이 바뀌면 카메라 스프링이 부드럽게 옮겨 간다)
// cut = 이번 그림에서 바로 끊는다, auto = 새 화면 — 지금 자리와 가까우면 미끄러지고 멀면 끊는다(camera() 가 정한다)
const CAM = { shot: 'lineup', who: -1, t: 0, pos: new THREE.Vector3(), look: new THREE.Vector3(), cut: true, auto: false, shake: 0, fovOv: 0, ev: null, whoSet: [], rock: false };
// 스프링 상태: p·v = 카메라 자리·속도, l·lv = 바라보는 점·속도, wp·wl = 앞 그림의 목표(목표 속도 tv·tl 을 잰다), dir = 실제 바라보는 방향, fov, off = 경주 화면 밀기(0~1)
const CS = { p: new THREE.Vector3(), v: new THREE.Vector3(), l: new THREE.Vector3(), lv: new THREE.Vector3(), wp: new THREE.Vector3(), wl: new THREE.Vector3(), tv: new THREE.Vector3(), tl: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), fov: 40, off: 0 };
let camOff = null;
// snap: true = 바로 끊기, 'auto' = 가까우면 미끄러지기·멀면 끊기, false = 그대로 따라가기
function camShot(s, snap = false, who = -1) {
    CAM.shot = s; CAM.who = who; CAM.t = 0; if (s !== 'ev') CAM.ev = null;
    if (snap === true) { CAM.cut = true; camOff = null; } else if (snap === 'auto') { CAM.auto = true; camOff = null; }
}
const at = (d, l, y) => { const o = C.path((SH ? SH.start : C.startOf(C.COURSES[0])) + d, l, P3); return new THREE.Vector3(o.x, y, o.z); };
// 가로 w m 가 화면 폭에 들어오는 거리(camera() 의 폰 화각 보정과 같은 계산)
function fitDist(w, fov) {
    const k = Math.pow(Math.max(1, 1.6 / cam.aspect), 0.6), tV = Math.min(Math.tan(40 * Math.PI / 180), Math.tan(fov * Math.PI / 360) * k);
    return w / 2 / (tV * cam.aspect);
}
// 출발문: 쓰는 칸 범위(달리는 동물 + 쉬는 동물)
function stallSpan() { let lo = 1e9, hi = -1e9; for (const R of runners.concat(bench)) { lo = Math.min(lo, R.gate); hi = Math.max(hi, R.gate); } return lo > hi ? [0, 5] : [lo, hi]; }
// 사건 화면 틀: 담을 동물(+ 바위)이 다 들어오는 거리에서 V.ev.pitch° 내려다본다(바깥쪽에서 앞으로 yaw° 비스듬히 — 달리는 방향은 왼쪽 → 오른쪽 그대로)
// 거리는 실제로 비춰 보고 맞춘다: 담을 것(발·머리)이 빈 자리(V.free — 왼쪽 순위 목록·위 막대·아래 자막을 뺀 곳)의 V.ev.box 안에 들게.
// 카메라 가운데는 camera() 가 빈 자리 가운데로 민다(view offset) — 여기서도 같은 밀기로 비춰 본다
const FC = new THREE.PerspectiveCamera(), fv = new THREE.Vector3();
function freeBox() { const F = V.free; return MOBILE || cam.aspect < 1.1 ? F.phone : INS.layout ? F.pcInset : F.pc; }
// 경주 화면 밀기: 빈 자리 가운데가 카메라 가운데가 되게(화면 픽셀). k = 0~1(경주에 들어갈 때 서서히)
function viewShift(c, w, h, k) { const B = freeBox(), cx = (B[0] + B[1]) / 2, cy = (B[2] + B[3]) / 2; c.setViewOffset(w, h, -cx * w / 2 * k, cy * h / 2 * k, w, h); }
function effFov(fov) { const k = Math.pow(Math.max(1, 1.6 / cam.aspect), 0.6); return Math.min(80, 2 * Math.atan(Math.tan(fov * Math.PI / 360) * k) * 180 / Math.PI); }
// hOut 이 있으면 hOut.min = 담은 동물 중 가장 작게 보이는 키(화면 높이 비율) — 앞 무리 화면이 너무 멀어지지 않게(packWho)
function evFrame(set, rock, TW, hOut) {
    const E = V.ev, P = E.pitch * Math.PI / 180, Y = (cam.aspect < 1.1 ? E.yawTall : E.yaw) * Math.PI / 180, pts = [];
    let lo = 1e9, hi = -1e9, l0 = 1e9, l1 = -1e9, jy = 0;
    const take = (d, l, h) => { lo = Math.min(lo, d); hi = Math.max(hi, d); l0 = Math.min(l0, l); l1 = Math.max(l1, l); pts.push(at(d, l, 0), at(d, l, h)); };
    for (const i of set) { const r = RS.run[i], R = SH.byIdx[i]; if (r && R) { take(r.d, r.lane, R.top + r.y + 0.5); jy = Math.max(jy, r.y); } }
    if (rock && SH.boulder) { const B = SH.boulder; take(B.d, clamp(B.y + B.vy * Math.max(0, RS.t - B.t0), -1, TW), B.r * 2); }
    if (!pts.length) { const [, ld, lc] = packD(); take(ld, lc, 1.2); }
    const dc = (lo + hi) / 2, lc = (l0 + l1) / 2, look = at(dc, lc, 0.35 + jy * 0.6);
    let side = Math.cos(P) * Math.cos(Y), fwd = Math.cos(P) * Math.sin(Y), up = Math.sin(P);
    FC.fov = effFov(E.fov); FC.aspect = cam.aspect; viewShift(FC, container.clientWidth || 16, container.clientHeight || 10, 1); FC.updateProjectionMatrix();
    const B = freeBox(), bx = (B[0] + B[1]) / 2, by = (B[2] + B[3]) / 2, hx = (B[1] - B[0]) / 2 * E.box, hy = (B[3] - B[2]) / 2 * E.box;
    let dist = E.min, pos = null;
    for (let it = 0; it < 4; it++) {
        // 처마 안쪽에 머물게: 바깥으로 cap m 넘으면 같은 거리만큼 앞으로 더 비스듬히
        let sd = side * dist, fd = fwd * dist; const cap = TW + E.outMax - lc;
        if (sd > cap) { fd = Math.sqrt(fd * fd + sd * sd - cap * cap); sd = cap; }
        pos = at(dc + fd, lc + sd, up * dist + 0.35);
        FC.position.copy(pos); FC.lookAt(look); FC.updateMatrixWorld();
        let m = 0;
        for (const p of pts) { fv.copy(p).project(FC); if (fv.z >= 1) { m = 2; break; } m = Math.max(m, Math.abs(fv.x - bx) / hx, Math.abs(fv.y - by) / hy); }
        const nd = clamp(dist * Math.max(0.5, m), E.min, E.max);
        if (Math.abs(nd - dist) < 0.05) break;
        dist = nd;
    }
    if (hOut) {
        hOut.min = 9;
        for (let k = 0; k < pts.length; k += 2) { fv.copy(pts[k]).project(FC); const y0 = fv.y; fv.copy(pts[k + 1]).project(FC); hOut.min = Math.min(hOut.min, (fv.y - y0) / 2); }
    }
    return [pos, look];
}
function evWant(TW) {
    CAM.fovOv = V.ev.fov;
    return evFrame(CAM.whoSet, CAM.rock, TW);
}
function camWant() {
    let pos, look; CAM.fovOv = 0;
    const TW = stage.TW, NL = SH ? SH.NL : stageNL || 6, D = SH ? SH.D : 0;
    if (CAM.shot === 'lineup') {
        const Lu = V.lineup, n = Math.max(1, runners.length), midL = (Math.max(n, 6) - 1) * LW / 2, span = (n - 1) * Lu.gap + 1.6, dist = Math.max(Lu.camD, span * 0.95 + 1.5);
        pos = at(Lu.d + dist, midL, Lu.camY + (dist - Lu.camD) * 0.12); look = at(Lu.d, midL, Lu.lookY); CAM.fovOv = Lu.fov;
    } else if (CAM.shot === 'gateFront') {
        // 출발문 정면 넓게: 칸 전체가 폭에 들어오고 위쪽은 하늘(3·2·1 자리). 카드 동안 살짝 다가온다
        const G = V.gate, F = G.front, mid = (NL - 1) * LW / 2, I = SH ? SH.pl.intro : TT.intro, u = I.card ? clamp(D / I.card) : 1, e = 1 - (1 - u) * (1 - u) * (1 - u);
        // 몸 풀기 동안(동물이 문 앞에 나와 있다)은 warmBack m 더 뒤·warmY m 더 위에서, 이름 단계에 원래 자리로
        const wb = I.warm ? 1 - ease3(clamp((D - I.card - I.warm) / Math.max(0.3, I.names))) : 0;
        const dist = fitDist(NL * LW + 2 * F.pad, F.fov) + (1 - e) * F.cardBack + wb * F.warmBack;
        pos = at(G.stallD + dist, mid, F.y + (1 - e) * 0.6 + wb * F.warmY); look = at(F.lookD + wb * 1.2, mid, F.lookY - wb * 0.3); CAM.fovOv = F.fov;
    } else if (CAM.shot === 'gateRear') {
        // 칸 뒤에서 낮게: 엉덩이·꼬리(고른 동물 칸만 들어오게)
        const G = V.gate, F = G.rear, [g0, g1] = stallSpan(), mid = (g0 + g1) / 2 * LW, dist = fitDist((g1 - g0 + 1) * LW + 2 * F.pad, F.fov);
        pos = at(G.stallD - dist, mid, F.y); look = at(G.stallD + 1.2, mid, F.lookY); CAM.fovOv = F.fov;
    } else if (CAM.shot === 'burst') {
        // 문이 열린 직후: 낮은 정면을 side 도 비스듬히, 무리 전체가 폭에 들어오게. 앞장선 동물과 같이 움직인다
        const B = V.burst, [, ld, lc] = packD(), a = B.side * Math.PI / 180;
        let l0 = 1e9, l1 = -1e9; for (const r of RS.run) { l0 = Math.min(l0, r.lane); l1 = Math.max(l1, r.lane); }
        const dist = Math.max(B.ahead, fitDist(l1 - l0 + B.pad, B.fov));
        pos = at(ld + dist * Math.cos(a), lc + dist * Math.sin(a), B.y); look = at(ld - 0.8, (l0 + l1) / 2, B.lookY); CAM.fovOv = B.fov;
    } else if (CAM.shot === 'podium') {
        const c = V.podium.cam, z = V.podium.zoom, u = SH.pl.short ? 1 : clamp((SH.podT - z[3]) / z[4]), e = ease3(u), d0 = C.FIN - SH.start + PODIUM.at, PL = stage.PODL, back = Math.max(0, SH.N - 6) * 0.35;
        pos = at(d0 + z[0] + (c[0] + back - z[0]) * e, PL, PODIUM.h[0] + z[1] + (c[1] - PODIUM.h[0] - z[1]) * e); look = at(d0 - back * 0.3 * e, PL - c[2] * e, PODIUM.h[0] + z[2] + (0.35 - z[2]) * e); CAM.fovOv = c[3];
        if (SH.heroW > 0) {   // 확정 뒤: 당첨 동물 앞으로 다가간다
            const H = V.podium.hero, R = SH.hero, p = R.g.position, o = C.path(C.FIN + PODIUM.at, PL, P4), h = ease3(SH.heroW);
            pos.lerp(tv2.set(p.x + o.tx * H[0], p.y + H[1], p.z + o.tz * H[0]), h); look.lerp(tv2.set(p.x, p.y + R.top * H[2], p.z), h);
        }
    } else if (CAM.shot === 'ev' || CAM.shot === 'mine' || CAM.shot === 'front' || CAM.shot === 'pack') {
        // 사건·내 동물·마지막 직선(당첨 다툼 무리 — director 가 whoSet 을 채운다)·앞 무리: 담을 동물이 다 들어오게 약 36° 위에서
        if (CAM.shot === 'pack') packWho();
        [pos, look] = evWant(TW);
    } else if (CAM.shot === 'stopWide') {
        const ds = RS.run.map(r => r.d), lo = Math.min(...ds), hi = Math.max(...ds), c = (lo + hi) / 2, sp = Math.max(10, hi - lo + 6);
        pos = at(c - sp * 0.1, -4 - sp * 0.3, 5 + sp * 0.3); look = at(c, TW / 2 - 1, 0.3);
    } else {
        const [c0, ld, lc] = packD(); if (camOff == null) camOff = c0 - ld; const c = ld + camOff;
        if (CAM.shot === 'side') {   // 바깥 처마 아래에서 약 30° 내려다본다(달리는 방향은 산삼처럼 왼쪽 → 오른쪽). 화각 = 앞 무리 폭
            const Sd = V.side, lat = TW + Sd.out - lc, dist = Math.hypot(lat, Sd.y - Sd.lookY);
            let lo = ld; for (const r of RS.run) if (r.d > ld - 7 * PACE && r.d < lo) lo = r.d;
            const B = freeBox(), hf = Math.atan((ld - lo + Sd.pad) / 2 / dist / ((B[1] - B[0]) / 2)), vf = 2 * Math.atan(Math.tan(hf) / Math.max(1, cam.aspect)) * 180 / Math.PI;
            pos = at(c + 0.3, TW + Sd.out, Sd.y); look = at(c + 0.3, lc, Sd.lookY); CAM.fovOv = clamp(vf, Sd.fov[0], Sd.fov[1]);
        } else if (CAM.shot === 'high') { pos = at(c - 9, -11, 10.5); look = at(c + 2, TW / 2 - 1, 0); }
        else if (CAM.shot === 'back') { pos = at(c - 10, TW / 2 + 1, 6.5); look = at(c + 3, TW / 2 - 1, 0.5); }
        else if (CAM.shot === 'finish') {
            // 결승선 위 높은 대각선(2D 위에서 보기처럼): 결승선을 사이에 두고 들어오는 무리와 넘은 동물의 간격이 한눈에 보인다
            const F = V.finCam;
            pos = at(SH.L + F.pos[0], F.pos[1], F.pos[2]); look = at(SH.L + F.look[0], TW / 2 + F.look[1], F.look[2]); CAM.fovOv = F.fov;
        } else {   // follow — 앞 바깥 약간 위(약 30°)
            const r = RS.run[CAM.who >= 0 ? CAM.who : RS.order[0]], jy = r.y;
            pos = at(r.d + 2.6, r.lane + 3.4, 3.1 + jy * 0.5); look = at(r.d - 0.3, r.lane, 0.3 + jy * 0.7);
        }
    }
    return [pos, look];
}
const qa = new THREE.Quaternion(), qi = new THREE.Quaternion(), tv3 = new THREE.Vector3();
// 스프링 한 걸음(임계 감쇠 + 목표 속도 앞먹임): x 가 목표 want 를 지연 없이 따라가되 급하게 꺾이지 않는다
// fresh: 'cut' = 끊은 그림(목표 그대로, 속도 0), 'seed' = 끊은 다음 그림(목표 속도를 그대로 받아 바로 같이 움직인다)
function springTo(x, v, want, wPrev, tvel, dt, fresh) {
    const C = V.cam, w = C.w;
    if (fresh === 'cut') { x.copy(want); v.set(0, 0, 0); tvel.set(0, 0, 0); wPrev.copy(want); return; }
    if (dt > 0) {   // 목표 속도(낮은 주파수만): 목표가 한 번에 크게 뛰면(담을 동물이 바뀜) 앞먹임하지 않는다
        tv3.subVectors(want, wPrev).divideScalar(dt);
        if (tv3.length() > C.vMax) tv3.copy(tvel);
        if (fresh === 'seed') { tvel.copy(tv3); v.copy(tv3); } else tvel.lerp(tv3, 1 - Math.exp(-dt * C.vLp));
    }
    wPrev.copy(want);
    // v += (w²(목표 − x) + 2w(목표 속도 − v))·dt — 한 그림 dt 가 길어도(최대 0.1초) w·dt ≤ .34 라 안정
    tv3.subVectors(want, x).multiplyScalar(w * w).addScaledVector(tv2.subVectors(tvel, v), 2 * w);
    v.addScaledVector(tv3, dt); x.addScaledVector(v, dt);
}
function camera(dt, focusW, focusR) {
    if (SH && RS.run.length && camOff != null && SH.phase === 'race') { const [c0, ld] = packD(); camOff += (c0 - ld - camOff) * (1 - Math.exp(-dt * 1.5)); }
    const [p, l] = camWant();
    CAM.pos.copy(p); CAM.look.copy(l);
    if (focusR && focusW > 0) {
        const g = focusR.g, a = g.rotation.y, [cf, cs, ch] = V.focus.cam;
        CAM.pos.lerp(tv.set(Math.sin(a) * cf + Math.cos(a) * cs, ch, Math.cos(a) * cf - Math.sin(a) * cs).add(g.position), focusW);
        CAM.look.lerp(tv.copy(g.position).setY(0.6), focusW);
    }
    let fov = CAM.fovOv || { follow: 38, front: 32, finish: 26 }[CAM.shot] || 40;
    if (focusR) fov += (30 - fov) * focusW;
    fov = effFov(fov);   // 폰 세로 칸: 가로로 담는 폭을 산삼(16:9)에 가깝게
    // 새 화면: 지금 카메라와 가까우면 미끄러지고(스프링), 멀면 바로 끊는다(빠르게 훑는 움직임은 멀미가 난다)
    const C = V.cam;
    if (CAM.auto && !CAM.cut) { tv.subVectors(CAM.look, CAM.pos).normalize(); if (CAM.pos.distanceTo(CS.p) > C.glideD || tv.angleTo(CS.dir) > C.glideA * Math.PI / 180) CAM.cut = true; }
    CAM.auto = false;
    if (CAM.cut) {
        springTo(CS.p, CS.v, CAM.pos, CS.wp, CS.tv, dt, 'cut'); springTo(CS.l, CS.lv, CAM.look, CS.wl, CS.tl, dt, 'cut');
        CS.dir.subVectors(CAM.look, CAM.pos).normalize(); CS.fov = fov; CS.seed = true;
    } else {
        const f = CS.seed && dt > 0 ? 'seed' : null; if (dt > 0) CS.seed = false;
        springTo(CS.p, CS.v, CAM.pos, CS.wp, CS.tv, dt, f); springTo(CS.l, CS.lv, CAM.look, CS.wl, CS.tl, dt, f);
        // 바라보는 방향: 초당 maxAng° 보다 빨리 돌지 않는다(수평은 lookAt 이 지킨다 — 옆으로 기울지 않음)
        tv.subVectors(CS.l, CS.p).normalize();
        const ang = CS.dir.angleTo(tv), mx = C.maxAng * Math.PI / 180 * dt;
        if (ang > mx && ang > 1e-6) { qa.setFromUnitVectors(CS.dir, tv); qi.identity().slerp(qa, mx / ang); CS.dir.applyQuaternion(qi).normalize(); }
        else CS.dir.copy(tv);
        CS.fov += clamp(fov - CS.fov, -C.maxFov * dt, C.maxFov * dt);
    }
    cam.position.copy(CS.p); cam.lookAt(tv.copy(CS.p).add(CS.dir));
    // 경주: 카메라 가운데를 빈 자리(왼쪽 순위 목록·위·아래 글자를 뺀 곳) 가운데로 민다 — 모든 화면 같은 양(들어갈 때만 서서히)
    // 단상 + 전광판: 단상 그림을 전광판 반대쪽(PC 왼쪽·폰 아래)으로 민다. 당첨 조명 때는 다시 가운데
    const race = SH && SH.phase === 'race', bw = SH && SH.phase === 'podium' ? (SH.boardW || 0) * (1 - ease3(SH.heroW || 0)) : 0;
    // 결승 화면(고정 카메라 — 결승선과 들어오는 무리)은 밀지 않는다: 들어오는 동물이 화면 오른쪽 끝에서 밀려 나가지 않게. 바뀔 때도 서서히
    const offT = race && CAM.shot !== 'finish' ? 1 : 0;
    CS.off = !race ? 0 : CAM.cut ? offT : CS.off + clamp(offT - CS.off, -dt / V.free.ease, dt / V.free.ease);
    const w = container.clientWidth, h = container.clientHeight;
    if (race) viewShift(cam, w, h, ease3(CS.off));
    else if (bw > 0) { const [ox, oy] = cam.aspect < 1.1 ? V.podium.board.phone : V.podium.board.pc; cam.setViewOffset(w, h, w * ox * bw, h * oy * bw, w, h); }
    else if (cam.view && cam.view.enabled) cam.clearViewOffset();
    cam.fov = CS.fov;
    if (CAM.shake > 0) {   // 부딪힘 흔들림: 작게, 매끈한 사인(그림마다 튀는 난수 흔들림은 멀미가 난다)
        CAM.shake -= dt; const k = clamp(CAM.shake / 0.3);
        cam.position.x += Math.sin(clock * 31) * C.shake[0] * k; cam.position.y += Math.sin(clock * 23 + 1) * C.shake[1] * k;
    }
    cam.updateProjectionMatrix();
    sun.position.set(CS.l.x + 25, 40, CS.l.z + 18); sun.target.position.copy(CS.l);
}
// 지금 사건 화면(plan.shots — 겹치지 않게 계획돼 있다). 점검용 seek 으로 뒤로 가면 처음부터 다시 찾는다
function curShot(rd) {
    const sh = SH.pl.shots;
    let s = SH.si;
    if (s > 0 && rd < sh[s - 1].b) s = 0;
    while (s < sh.length && sh[s].b <= rd) s++;
    SH.si = s;
    return s < sh.length && sh[s].a <= rd ? sh[s] : null;
}
// 사건 화면 안에서 지금 담을 동물: 가장 최근 사건(지난 지 hold 초 안)과 lead 초 안에 올 사건들의 동물 — 더 앞선 사건은 놓아 준다(틈이면 다음 사건)
function shotWho(S, rd) {
    const w = [], add = x => { for (const i of x.who) if (w.indexOf(i) < 0) w.push(i); if (x.r) w.rock = true; };
    let cur = null;
    for (const x of S.seq) if (x.D <= rd && rd <= x.D + x.h) cur = x;
    if (cur) add(cur);
    for (const x of S.seq) if (x.D > rd && x.D - TM.DIR.lead <= rd) add(x);
    if (!w.length) add(S.seq.find(x => x.D > rd) || S.seq[S.seq.length - 1]);
    return w;
}
// 평소 화면으로: 사건·내 동물 화면 뒤엔 바탕 화면(side)으로 돌아가고, side 를 오래 본 뒤에만 다음 순환 화면으로(v7 — 끊김을 줄인다)
function nextCycle(front, rotate) {
    if (front) { frontWho(); return; }
    if (rotate) SH.cutIdx = (SH.cutIdx + 1) % CYCLE.length; else SH.cutIdx = 0;
    camShot(CYCLE[SH.cutIdx], 'auto');
}
// 다음 사건 화면(지금 시각 뒤에 시작하는 첫 화면)
function nextShot(rd) { for (const S of SH.pl.shots) if (S.a > rd) return S; return null; }
// 큰 화면에 이 동물이 잘 보이나: 몸 가운데가 빈 자리(V.free) 안이고, 키(발 ~ 머리)가 화면 높이의 minH 이상
function wellShown(i, minH) {
    const R = SH.byIdx[i]; if (!R) return false;
    const B = freeBox();
    tv.copy(R.g.position); tv.y += R.top * 0.5; tv.project(cam);
    if (tv.z >= 1 || tv.x < B[0] || tv.x > B[1] || tv.y < B[2] || tv.y > B[3]) return false;
    tv.copy(R.g.position).project(cam); const y0 = tv.y; tv.copy(R.g.position); tv.y += R.top; tv.project(cam);
    return (tv.y - y0) / 2 >= minH;
}
function director(dt, rd) {
    CAM.t += dt;
    const L = SH.L, fz = TT.finZone * PACE;
    if (SH.finished.every(Boolean)) {
        if (CAM.shot === 'finish' && clock - (SH.allFinClock || 0) < V.finCam.hold) return;   // 마지막 'N등'까지 결승선 위에서 보여 준다
        const w = RS.order[0];
        if (RS.run[w].st === 'stop') { if (CAM.shot !== 'stopWide') camShot('stopWide', 'auto'); }
        else if (CAM.shot !== 'follow' || CAM.who !== w) camShot('follow', 'auto', w);
        return;
    }
    if (CAM.shot === 'finish') return;
    // 결승 화면·마지막 직선은 1등이 아니라 당첨 등수 다툼 무리가 가까워질 때
    const [gd] = tgtSpan();
    if (gd > L - (SH.pl.short ? V.finCam.shortM : fz * 0.55)) { camShot('finish', 'auto'); return; }
    // 사건 화면(모두 같은 때 — js/derby-timing.js plan.shots): 계획된 구간이면 그 사건 동물(·바위)을 담는다. 무엇보다 먼저.
    // 사건 lead 초 전에 시작하므로 끊어서 들어가도(멀면) 사건 전에 자리가 잡혀 있다. 담을 동물이 바뀌면 스프링이 옮겨 간다
    const S = curShot(rd);
    if (S) {
        const w = shotWho(S, rd), rock = !!w.rock && !!SH.boulder && (SH.rockOn || RS.t < SH.boulder.t0);
        if (CAM.shot !== 'ev' || CAM.ev !== S) { if (CAM.shot !== 'ev') camShot('ev', 'auto'); CAM.ev = S; }
        CAM.whoSet = w; CAM.rock = rock;
        return;
    }
    const front = gd > L - fz * 2.2;
    if (CAM.shot === 'ev') {
        // 다음 사건 화면이 곧(minShot 초 안) 오면 사건 틀을 그대로 두고 다음 동물로 옮겨 간다(평소 화면으로 갔다가 금방 다시 끊지 않게)
        const nx = nextShot(rd);
        if (nx && nx.a - rd < V.cam.minShot) { const w = shotWho(nx, nx.seq[0].D); CAM.whoSet = w; CAM.rock = !!w.rock && !!SH.boulder && (SH.rockOn || RS.t < SH.boulder.t0); return; }
        CAM.ev = null; SH.burstDone = true; nextCycle(front); return;
    }
    if (CAM.shot === 'burst') { if (CAM.t > V.burst.hold) camShot('high', true); return; }   // 출발 → 잠깐 위에서 무리 → 보통 순서
    if (CAM.shot === 'high' && !SH.burstDone) {   // 첫 사건 화면이 곧(minShot 초 안) 오면 그때까지 위에서 무리를 그대로
        if (CAM.t > V.burst.pack) { const nx = nextShot(rd); if (nx && nx.a - rd < V.cam.minShot) return; SH.burstDone = true; camShot(CYCLE[SH.cutIdx], 'auto'); }
        return;
    }
    // 내 동물(보는 사람마다 — 시간은 안 바뀐다): 순위가 바뀌었는데 큰 화면에 내 동물·상대가 잘 안 보이면 잠깐 그 둘. 당첨 다툼 느린 화면(SH.fin) 중엔 안 끊는다.
    // 지금 화면이 minShot 초도 안 됐으면 바꾸지 않는다(목록 ▲▼ 와 작은 화면이 알려 준다)
    const M = SH.my;
    if (CAM.shot === 'mine') { if (CAM.t < V.mine.hold && !SH.fin) return; nextCycle(front); return; }
    if (M && M.chg != null && !SH.fin && !front && rd - M.chg < 0.25 && rd - M.shown > V.mine.gap && CAM.t >= V.cam.minShot
        && !(wellShown(M.i, V.inset.well) && (M.other == null || wellShown(M.other, V.inset.well)))) {
        M.shown = rd; camShot('mine', 'auto'); CAM.whoSet = M.other != null ? [M.i, M.other] : [M.i]; CAM.rock = false; return;
    }
    if (front) { frontWho(); return; }
    if (CAM.t > (SH.cutIdx === 0 ? V.cut : V.cut / 2)) nextCycle(false, true);
}
// 앞 무리 화면: 선두부터 V.packCam.span m 안의 아직 안 들어온 동물(최대 maxWho 마리). 다 담으면 동물이 화면 높이 minH(폰 minHTall)보다
// 작아지면 뒤쪽부터 뺀다(뒤처진 동물은 왼쪽 순위 목록이 알려 준다). 무리가 바뀌면 스프링이 옮겨 간다
const PH = {};
function packWho() {
    const o = RS.order.filter(i => !RS.run[i].fin), ld = o.length ? RS.run[o[0]].d : 0, P = V.packCam, minH = cam.aspect < 1.1 ? P.minHTall : P.minH;
    const set = o.filter(i => RS.run[i].d > ld - P.span).slice(0, P.maxWho);
    while (set.length > 1) { evFrame(set, false, stage.TW, PH); if (PH.min >= minH) break; set.pop(); }
    CAM.whoSet = set; CAM.rock = false;
}
// 마지막 직선 화면: 당첨 다툼 무리 중 아직 안 들어온 동물(다 들어왔으면 당첨 칸 동물). 무리가 바뀌면 스프링이 옮겨 간다
function frontWho() {
    let w = tgtGroup().filter(i => !RS.run[i].fin); if (!w.length) w = [RS.order[SH.target - 1]];
    if (CAM.shot !== 'front') camShot('front', 'auto');
    CAM.whoSet = w; CAM.rock = false;
}
// 내 동물 순위(보는 사람마다): 바뀐 순서가 V.mine.settle 초(경주 시각) 그대로면 '바뀜' — 순위 목록에 화살표, 카메라는 director 가
function trackMine(rd) {
    const M = SH.my; if (!M || SH.finished[M.i]) return;
    const rk = RS.order.indexOf(M.i);
    if (M.rk < 0) { M.rk = rk; return; }
    if (rk === M.rk) { M.pend = -1; return; }
    if (rk !== M.pend) { M.pend = rk; M.since = RS.t; return; }
    if (RS.t - M.since < V.mine.settle) return;
    const down = rk > M.rk, other = RS.order[down ? rk - 1 : rk + 1];
    M.rk = rk; M.pend = -1; M.chg = rd; M.other = other != null ? other : null;
    chipMark(M.i, down ? 'dn' : 'up'); if (M.other != null) chipMark(M.other, down ? 'up' : 'dn');
}
// 순위 목록 화살표(내 줄이 밀리면 ▼, 제친 동물 줄 ▲ — 잠깐 번쩍)
function chipMark(i, cls) {
    const e = hud.rowEl[i]; if (!e) return;
    e.classList.remove('up', 'dn'); void e.offsetWidth; e.classList.add(cls); e._mk = clock + V.mine.chip;
}

// ─── 경주 중 사건을 화면으로(산삼 react·TALK) ─────────────────
const TALK = {
    trip: i => [`앗, ${nm(i)} 돌멩이에 걸려 넘어졌습니다!`, '꽈당!'], stumble: i => [`${nm(i)} 돌멩이를 밟고 휘청!`, '휘청!'], dizzy: i => [`${nm(i)} 어지러운지 비틀비틀 맴돕니다!`, '빙글빙글'],
    knock: i => [`바위에 ${nm(i)} 나가떨어집니다!`, '쾅!'], jump: i => [`${nm(i)} 바위를 훌쩍 뛰어넘습니다!`, '훌쩍!'], boulder: () => ['안쪽에서 바위가 굴러 나옵니다!', '바위다!'],
    taunt: i => [`${nm(i)} 멈춰 서서 뒤를 보고 약을 올립니다! 이래도 되나요?`, '약 올리기'], tired: i => [`${nm(i)} 다리가 무거워졌습니다.`, null],
    boost: i => [`${nm(i)}, 고추 한 입! 발에서 불꽃이 튑니다!`, '불꽃 질주!'], leap: i => [`${nm(i)}, 훌쩍 날아올라 앞을 넘어갑니다!`, '훌쩍!']
};
// 머리 위 배지: 아이템은 그 물건 그림, 기술은 별 + 기술 이름, 나머지는 짧은 글. 색 = 공격(빨강)·자기(금)·막기(청록)
const BADGE = {
    trip: ['', '꽈당', 'attack'], stumble: ['', '휘청', 'attack'], dizzy: ['', '빙글', 'attack'], knock: ['', '쾅', 'attack'], jump: ['', '훌쩍', 'self'],
    taunt: ['', '메롱', 'self'], boost: ['boost', '', 'self'], leap: ['', '훌쩍', 'self']
};
function react(e, loud) {
    const i = e.i;
    if (e.k === 'finish') {   // 결승선을 넘는 순간 머리 위에 'N등' — 당첨 등수는 빨갛게 'N등 ★당첨'
        SH.finished[i] = true;
        if (SH.finished.every(Boolean)) SH.allFinClock = clock;
        const pe = hud.placeEl[i]; if (pe) { pe.textContent = e.place + '등' + (e.place === SH.target ? ' ★당첨' : ''); pe.className = 'pl on' + (e.place === SH.target ? ' sel' : ''); }
        if (e.place === SH.target) { SH.fin = 2; on(hud.rush, false); }   // 느린 화면·멈춤도 당첨 등수에서 끝난다(js/derby-timing.js)
    }
    if (!loud) return;
    const R = SH.byIdx[i];
    if (e.k === 'skill') { say(`${nm(i)} 「${esc(e.name)}」!`); if (!e.big || SH.pl.short) headBadge(i, 'skill', shortName(e.name, 6), 'self'); return; }
    if (e.k === 'item') {
        say(e.kind === 'throw' ? `${nm(i)}, 등 뒤에서 솔방울을 꺼냅니다!` : `${nm(i)}, 뭔가 꺼냅니다!`);
        headBadge(i, e.kind, '', e.kind === 'boost' ? 'self' : 'attack');
        return;
    }
    if (e.k === 'throw') {   // 던지는 순간 손 쪽이 번쩍
        stamp('휙!', 'red'); say(`솔방울을 던졌습니다! ${nm(e.j)}를 노립니다!`);
        const p = R.g.position, yaw = R.g.rotation.y; tv.set(p.x + Math.sin(yaw) * 0.35, R.top * 0.85, p.z + Math.cos(yaw) * 0.35); HF.glow(tv.clone(), 0.8, HC.gold); HF.hit(tv.clone(), 0.7);
        return;
    }
    if (e.k === 'hitItem') {
        const v = SH.byIdx[e.j]; tv.copy(v.g.position); tv.y = v.top * 0.6; HF.hit(tv.clone(), 2.4); HF.glow(tv.clone(), 1, HC.orange); HF.dust(v.g.position, 1.3); CAM.shake = 0.35; flash(0.35);
        stamp('데굴데굴!', 'red'); headBadge(e.j, 'throw', '데굴', 'attack'); say(`${nm(e.j)}, 솔방울에 맞고 데굴데굴 굴러갑니다!`); return;
    }
    if (e.k === 'dodge') { stamp('피했다!', 'gold'); headBadge(i, '', '피함', 'guard'); say(`${nm(i)}, 휙 피합니다!`); return; }
    if (e.k === 'miss') { say('솔방울이 빗나갑니다.'); return; }
    if (e.k === 'late') { say(`${nm(i)} 출발이 늦었습니다!`); stamp('늦은 출발', 'red'); headBadge(i, '', '늦음', 'attack'); return; }
    if (e.k === 'lead') { say(`선두가 바뀝니다! ${nm(i)} 앞으로!`); if (R && R.mine) stamp('선두!', 'gold'); return; }
    if (e.k === 'finish') {
        const T = SH.target, tg = e.place === T && SH.N > 1;
        if (e.place === 1 && !tg) { say(`${nm(i)} 1등으로 들어옵니다!`); flash(0.3); }
        else if (e.place <= 3 && !tg) say(`${e.place}등은 ${nm(i)}.`);
        if (tg) {   // 당첨 등수로 들어온 동물: 번쩍 + 금빛 터짐 + 큰 도장(사진 판정이면 그 도장)
            const who = R && whoText(R);
            flash(0.55); CAM.shake = 0.25;
            if (SH.pl.photo) { SH.photoShown = true; stamp('사진 판정!', 'gold'); }
            else stamp(`${e.place}등 ★당첨`, 'sel');
            say(!who ? `${e.place}등 ${nm(i)}!` : R.pickers.length > 1 ? `${e.place}등 ${nm(i)}! ${esc(who)}님 동점입니다!` : `${e.place}등 ${nm(i)}! ${esc(who)}님 당첨입니다!`);
        }
        return;
    }
    const t = TALK[e.k]; if (!t) return;
    const [line, st] = t(i, e.j); say(line);
    if (st) stamp(st, ['jump', 'boost', 'leap'].includes(e.k) ? 'gold' : 'red');
    const b = BADGE[e.k]; if (b && i != null) headBadge(i, b[0], b[1], b[2]);
    if (e.k === 'knock' || e.k === 'trip') puff(R.g.position.x, R.g.position.z, 8, 0xc9a37a, 1.4);
    if (e.k === 'leap') HF.dust(R.g.position, 1.1);
}
// 동물(·주로 위 한 점)이 지금 화면 안인가(바로 앞 그림의 카메라로)
function inView(v) { v.project(cam); return v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05; }
function onScreen(i) { const R = SH.byIdx[i]; if (!R) return false; tv.copy(R.g.position); tv.y += R.top * 0.5; return inView(tv); }
function onScreenAt(d, lane, y) { return inView(at(d, Math.max(-1, lane), y)); }
// 당첨 자리 주인이 바뀜(js/derby-timing.js passes): 'A가 B를 제쳤습니다! 이제 3등은 A!' + 머리 위 ▲·▼
function passCall(p) {
    const tw = tgtWord();
    say(`${nm(p.up)}, ${nm(p.down)}를 제칩니다! 이제 ${tw}는 ${nm(p.slot)}!`);
    headBadge(p.up, '', '▲', 'self'); headBadge(p.down, '', '▼', 'attack');
}
function callPositions() {
    const o = RS.order, a = RS.run[o[0]], b = RS.run[o[1]];
    if (!b) return;
    const pick = x => x[Math.floor(hash(SH.lastPos * 13.7 + o[0]) * x.length)];
    const g = (a.d - b.d) / PACE;
    let line = g < 0.8 ? pick([`${nm(o[0])}와 ${nm(o[1])}, 나란히 달립니다!`, `선두 ${nm(o[0])}, ${nm(o[1])}가 바짝 붙었습니다!`])
        : g < 3 ? pick([`선두는 ${nm(o[0])}! ${nm(o[1])}가 뒤를 쫓습니다.`, `${nm(o[0])}가 앞, ${nm(o[1])}가 그 뒤!`])
            : pick([`${nm(o[0])}, 혼자 크게 앞서 나갑니다!`, `${nm(o[0])}가 저만치 달아납니다!`]);
    const mine = runners.find(R => R.mine);
    if ((SH.sayFlip ^= 1)) {
        if (mine) {
            const k = o.indexOf(mine.i), mi = mine.i;
            line = k === 0 ? `${nm(mi)}가 앞에서 끌고 갑니다!` : k <= 2 ? pick([`${nm(mi)}는 앞쪽에서 기회를 노립니다.`, `${nm(mi)}, 선두가 눈앞입니다!`])
                : SH.target && k === SH.target - 1 ? `${nm(mi)}, 지금 ${SH.target}등! 이대로면 당첨입니다!` : pick([`${nm(mi)}는 가운데서 힘을 아낍니다.`, `${nm(mi)}, 뒤에서 따라붙어야 합니다!`]);
        } else if (SH.N > 2 && SH.target) line = `지금 ${SH.target}등은 ${nm(o[SH.target - 1])}, 이대로면 당첨입니다!`;
    }
    say(line);
}

// ─── 몸 맞추기 ─────────────────────────────────────────
function placeAt(R, d, lane, y) { const o = C.path(SH.start + d, lane, P3); R.g.position.set(o.x, y + GROUND, o.z); R.g.rotation.set(0, Math.atan2(o.tx, o.tz), 0); return { tx: o.tx, tz: o.tz }; }
function resetBody(R) { R.piv.rotation.set(0, 0, 0); R.piv.position.set(0, R.top * 0.45, 0); R.piv.scale.set(1, 1, 1); R.stars.visible = false; }
// 몸 돌리기·숙이기(넘어짐·구르기·휘청·어지럼·웅크림·기지개·피하기) 뒤: 보이는 몸의 가장 낮은 점이 땅(GROUND) 아래면 그만큼 들어 올린다.
// 전부 훑지 않고 makeRunner 가 고른 '끝점'(묶음 방향마다 가장 바깥 꼭짓점 — groundPts)만 본다. 기본 자세(돌리기 없음)는 건너뛴다
function groundFix(R) {
    const pv = R.piv;
    if (Math.abs(pv.rotation.x) + Math.abs(pv.rotation.z) < 1e-4 && pv.position.y >= R.top * 0.45 - 1e-4 && pv.scale.y === 1 && !pv.position.x) return;
    R.g.updateMatrixWorld(true);
    for (const sk of R.gSk) sk.update();
    let lo = Infinity;
    for (const [m, ks] of R.gPts) {
        if (!m.visible) continue;
        for (const k of ks) { m.getVertexPosition(k, tv3).applyMatrix4(m.matrixWorld); if (tv3.y < lo) lo = tv3.y; }
    }
    const base = R.g.position.y > GROUND ? R.g.position.y : GROUND;   // 점프 중이면 그 높이 아래로만 안 가게(공중 자세는 그대로)
    if (lo < GROUND && lo < base) pv.position.y += GROUND - lo + 0.003;
}
// 몸 꼭짓점 중 '끝점'만 고른다: 방향 GROUND_DIRS 개마다 묶음 자세(bind)에서 가장 바깥 꼭짓점(외곽선 껍질 포함 — 서 있을 때도 껍질이 땅에 닿는다)
const GROUND_DIRS = (() => { const a = [], n = 64; for (let k = 0; k < n; k++) { const y = 1 - 2 * (k + 0.5) / n, r = Math.sqrt(1 - y * y), t = k * 2.39996; a.push(new THREE.Vector3(Math.cos(t) * r, y, Math.sin(t) * r)); } return a; })();
function groundPts(R) {
    R.gPts = []; R.gSk = [];
    R.model.traverse(o => {
        if (!o.isMesh || !o.geometry.attributes.position) return;
        const P = o.geometry.attributes.position, best = GROUND_DIRS.map(() => [-Infinity, -1]);
        for (let k = 0; k < P.count; k++) { tv3.fromBufferAttribute(P, k); GROUND_DIRS.forEach((d, j) => { const v = tv3.dot(d); if (v > best[j][0]) { best[j][0] = v; best[j][1] = k; } }); }
        R.gPts.push([o, [...new Set(best.map(b => b[1]).filter(k => k >= 0))]]);
        if (o.isSkinnedMesh && R.gSk.indexOf(o.skeleton) < 0) R.gSk.push(o.skeleton);
    });
}
function feetAt(R, k, out) { const f = R.g.position, s = k ? 1 : -1, yaw = R.g.rotation.y; return out.set(f.x + Math.cos(yaw) * 0.12 * s - Math.sin(yaw) * 0.1, f.y + 0.05, f.z - Math.sin(yaw) * 0.12 * s - Math.cos(yaw) * 0.1); }
function poseRunner(R, r, rt, D, rush) {
    const o = placeAt(R, r.d, r.lane, r.y);
    resetBody(R);
    const st = r.st, u = r.until < Infinity ? clamp((rt - r.since) / (r.until - r.since)) : 0, el0 = rt - r.since;
    const vn = r.v / PACE * 1.45, intensity = clamp((vn - 2.45) / 2.65), load = clamp(0.19 + 0.77 * clamp((vn - 2.9) / 2.45)) * clamp(vn / 2.25);
    const runPose = (k = 1) => R.pose('run', rt, (r.d + (rush || 0)) * STRIDE, intensity * k, load * k);
    if (st === 'gate') R.pose('ready', clock + R.i * 0.37, 0, 0);
    else if (st === 'run' || st === 'jump' || st === 'leap') runPose();
    else if (st === 'trip') {   // 앞으로 넘어졌다 일어난다
        const fall = ease3(clamp(el0 / 0.22)), up = ease3(clamp((u - 0.72) / 0.28));
        R.pose('rest', rt, 0, 0); R.piv.rotation.x = 1.35 * fall * (1 - up); R.piv.position.y -= R.top * 0.3 * fall * (1 - up);
    } else if (st === 'knock') {   // 뒤로 나가떨어졌다 일어난다
        const fall = ease3(clamp(el0 / 0.18)), up = ease3(clamp((u - 0.75) / 0.25)), bounce = Math.abs(Math.sin(clamp(el0 / 0.6) * Math.PI * 2)) * 0.12 * (1 - clamp(el0 / 0.6));
        R.pose('rest', rt, 0, 0); R.piv.rotation.x = -1.45 * fall * (1 - up); R.piv.position.y += bounce - R.top * 0.3 * fall * (1 - up);
    } else if (st === 'tumble') {   // 솔방울: 뒤로 데굴데굴(산삼 그대로) → 일어남
        const uu = clamp(el0 / V.item.roll); R.piv.rotation.x = -(1 - (1 - uu) * (1 - uu)) * V.item.turns * TAU;
        R.pose(uu < 1 ? 'ready' : 'rest', rt, 0, 0);
    } else if (st === 'stumble') {   // 비틀: 뒤로 젖혔다 옆으로 휘청
        runPose(0.4); R.piv.rotation.x = -0.45 * Math.sin(Math.PI * u); R.piv.rotation.z = Math.sin(u * Math.PI * 3) * 0.22 * (1 - u);
    } else if (st === 'dizzy') {   // 어지럼: 숨 고르기 자세 + 머리 위 별
        R.pose('rest', rt, 0, 0); R.piv.rotation.z = Math.sin(el0 * 9) * 0.16; R.g.rotation.y += Math.sin(el0 * 5) * 0.5;
        R.stars.visible = true; R.stars.children.forEach(s => { const a = s.userData.a + el0 * 6; s.position.set(Math.cos(a) * 0.32, Math.sin(el0 * 8 + s.userData.a) * 0.05, Math.sin(a) * 0.32); s.lookAt(cam.position); });
    } else if (st === 'taunt') {   // 건방 떨기: 뒤돌아 승리 자세
        R.g.rotation.y += Math.PI * ease3(clamp(el0 / 0.25)) * (1 - ease3(clamp((u - 0.85) / 0.15)));
        R.pose('win', el0, 0, 0);
    } else if (st === 'out') runPose(0.8);
    else R.pose(el0 < 1.6 ? 'rest' : 'idle', el0, 0, 0);   // stop
    // 솔방울 피하기: 날아오는 쪽에서 먼 옆으로 비키며 기울고 살짝 뜬다(멈춤 동안 보이는 시간으로)
    if (R.dg) {
        const q = R.dg, k = clamp((D - q.at) / V.dodge.t), e = k < 0.2 ? 1 - Math.pow(1 - k / 0.2, 3) : 1 - ease3((k - 0.2) / 0.8);
        if (D >= q.at) { R.piv.position.x = -q.side * V.dodge.off * e; R.piv.position.y += V.dodge.hop * Math.sin(Math.PI * Math.min(1, k / 0.5)) - V.dodge.dip * e; R.piv.rotation.z = q.side * V.dodge.lean * e; }
        if (k >= 1) R.dg = null;
    }
    groundFix(R);
    return o;
}
function gateDoors(open, dt) { if (!stage) return; for (const d of stage.doors) { const b = d.userData.base; d.rotation.y = open ? Math.min(b + 1.45, d.rotation.y + dt * 6) : b; } }

// 한 장면 — D = 인트로 시작부터 보이는 초
function showTick(D, dt) {
    const pl = SH.pl, introS = pl.introS, raceEnd = introS + pl.raceS, podStart = raceEnd + pl.dipS;
    SH.D = D;
    if (D < introS) { introTick(D, dt); return; }
    if (D < raceEnd) { raceTick(D - introS, dt); return; }
    if (D < podStart) {   // 모두 선 뒤 잠깐 어두워졌다가 단상으로
        if (SH.phase !== 'dip') { if (SH.phase !== 'race') raceTick(pl.raceS - 1e-6, 0); SH.phase = 'dip'; insetLayout(false); INS.show = INS.want = false; INS.a = 0; insetFade(); hud.dip.style.transition = `opacity ${pl.dipS}s`; hud.dip.style.opacity = 1; }
        raceHold(dt); return;
    }
    podiumTick(D - podStart, dt);
}
function enterIntro() {
    SH.phase = 'intro'; hudReset(); on(hud.lbx, true);
    const c = SH.course, it = hud.intro, I = SH.pl.intro;
    it.querySelector('.a').textContent = '데리스 경주'; it.querySelector('.b').textContent = c.name; it.querySelector('.c').textContent = `${Math.round(SH.L)}m · ${c.sky} · ${tgtWord()} 당첨`;
    it.style.animationDuration = I.card + 's'; it.style.animationDelay = -SH.D + 's';
    it.classList.remove('on'); if (I.card && SH.D < I.card) { void it.offsetWidth; it.classList.add('on'); }   // 늦게 들어오면 카드는 건너뛴다
    stage.podium.visible = false; stage.gate.visible = true;
    camShot('gateFront', true); on(hud.cast, true);
    runners.forEach(R => { R.tag.material.opacity = 1; });
    warmPlan();
    // 출발문엔 안 고른 동물(쉬는 동물)도 앉아 있다 — 보이는 수와 달리는 수를 같이 말한다
    const run = bench.length ? `${SH.N + bench.length}마리 중 ${SH.N}마리가 달립니다` : `${SH.N}마리가 달립니다`;
    say(SH.res && SH.res.redistributed ? '모두 같은 동물이라 무작위로 다시 나눴어요!' : SH.pl.short ? `단거리! ${run}. 바로 출발!` : `${esc(c.name)}, ${run}.`);
}
function tgtWord() { return SH.target === SH.N && SH.N > 1 ? '꼴찌' : SH.target + '등'; }
// 몸 풀기 순서(출발 칸 왼쪽부터)·간격과 이름표가 나오는 때(인트로 초): 장거리 = 그 동물이 앞으로 나올 때, 단거리 = 이름 단계에서 왼쪽부터 nameGap 초 간격
function warmPlan() {
    const I = SH.pl.intro, W = V.warm, list = runners.slice().sort((a, b) => a.gate - b.gate), n = list.length;
    const room = I.warm - W.close - W.turn - W.perf, gap = n > 1 ? clamp(room / (n - 1), 0, W.gapMax) : 0;
    SH.warm = { gap, s0: Math.max(0, (room - (n - 1) * gap) / 2), k: new Map(list.map((R, k) => [R, k])) };
    SH.tagAt = [];
    list.forEach((R, k) => { SH.tagAt[R.i] = I.warm ? I.card + SH.warm.s0 + k * gap : I.card + I.warm + k * I.nameGap; });
}
// 출발문 칸마다 고른 사람 이름(나오는 때 SH.tagAt 부터, 톡 튀어나온다 — 몸 풀 때는 동물을 따라다닌다). 안 고른 동물 칸엔 없다
function gateNames(D) {
    const box = hud.gnames;
    if (!box.children.length) {
        runners.forEach(R => {
            const e = el('span', 'gn wait' + (R.mine ? ' me' : ''), `<i class="plate" style="background:${PLATE_COLORS[R.colorIdx % 12]};color:${PLATE_INK[R.colorIdx % 12]}">${R.no}</i><b class="an"></b><b></b>`);
            e.querySelector('.an').textContent = shortName(R.owner, 5); e.querySelector('b:last-child').textContent = whoShort(R); e.dataset.i = R.i;
            box.append(e);
        });
    }
    for (const e of box.children) {
        const at0 = SH.tagAt[e.dataset.i], show = D >= at0;
        if (show === !e.classList.contains('wait')) continue;
        e.classList.toggle('wait', !show);
        if (show && D - at0 < 1.2) e.classList.add('pop');
    }
    on(box, true);
    cam.updateMatrixWorld();
    // 겹치지 않게: 왼쪽부터 놓으며 앞 이름표와 닿으면 한 줄 위로 올린다(PC·폰 같은 규칙). 칸 밖으로 나가면 안쪽으로 민다
    const W = box.clientWidth, H = box.clientHeight, items = [], rowEnd = [];
    for (const e of box.children) { if (e.classList.contains('wait')) continue; const R = SH.byIdx[e.dataset.i]; tv.copy(R.g.position); tv.y = R.top + V.gate.nameY; tv.project(cam); items.push([(tv.x + 1) / 2 * W, (1 - tv.y) / 2 * H, e]); }
    items.sort((a, b) => a[0] - b[0]);
    for (const [x, y, e] of items) {
        const w = e.offsetWidth, h = e.offsetHeight, gap = h * 0.2, cx = clamp(x, w / 2 + 2, Math.max(w / 2 + 2, W - w / 2 - 2));
        let r = 0; while (rowEnd[r] != null && rowEnd[r] + gap > cx - w / 2) r++;
        rowEnd[r] = cx + w / 2;
        e.style.left = cx + 'px'; e.style.top = (y - r * (h + gap)) + 'px';
    }
}
// 출발문 안: 꼼지락(앞뒤로 들썩), 가끔 코가 막에 닿아 작은 물결. wig = 엉덩이·꼬리 흔들기 세기(뒷모습에서 크게)
// crouch = 0~1, 3·2·1 동안 몸을 낮추고 앞으로 숙인 채 살짝 떤다(v7 — 문이 열리면 튀어 나간다)
function gatePose(R, wig, crouch = 0) {
    const ph = clock * 2.1 + R.i * 1.9, lean = Math.pow(Math.max(0, Math.sin(ph)), 3) * (1 - crouch), Cr = V.crouch;
    placeAt(R, V.gate.stallD + lean * 0.07, R.gate * LW, 0); resetBody(R); R.pose('ready', clock + R.i * 0.37, 0, 0);
    R.piv.rotation.z = Math.sin(clock * 9 + R.i * 1.3) * 0.05 * wig; R.piv.rotation.y = Math.sin(clock * 4.6 + R.i) * 0.09 * wig;
    if (R.tail) { R.tail.rotation.z += Math.sin(clock * 15 + R.i * 2.1) * 0.55 * wig; R.tail.rotation.y += Math.sin(clock * 11 + R.i) * 0.35 * wig; }
    if (crouch > 0) {   // 발은 땅에 둔 채 위아래로 눌리고(발 높이는 그대로 — 축이 몸 가운데라 그만큼 내린다) 앞으로 숙인다
        const q = Cr.low * crouch; R.piv.scale.set(1 + q * 0.5, 1 - q, 1 + q * 0.5); R.piv.position.y -= R.top * 0.45 * q; R.piv.rotation.x += Cr.lean * crouch;
        R.piv.rotation.z += Math.sin(clock * 47 + R.i * 2.3) * Cr.shake * crouch; R.piv.position.x += Math.sin(clock * 53 + R.i) * 0.012 * crouch;
    }
    groundFix(R);
    const up = lean > 0.9;
    if (up && !R.poked && memStart.visible) { tv.copy(R.g.position); tv.y = R.top * 0.6; memHit(memStart, tv, 0.35, clock); }
    R.poked = up;
}
// 몸 풀기(장거리 인트로, u = warm 시작부터 초 — 카드 동안은 음수): 문 앞에 서 있다가 차례가 오면 앞으로 걸어 나와 몸을 풀고, 돌아서 제 칸으로 뛰어 들어가 다시 앞을 본다.
// 동작은 데구리 몸이 할 수 있는 것만(자세 idle·ready·run·win·rest + 몸통 돌리기·들기): 깡충깡충 / 앞으로 쭉 기지개 / 부르르 털기 / 제자리 한 바퀴(win 점프)
function warmPose(R, u) {
    const W = V.warm, Z = SH.warm, t = u - Z.s0 - Z.k.get(R) * Z.gap, lane = R.gate * LW, act = W.perf - W.step - W.back;
    if (t >= W.perf) {   // 칸 안: 앞으로 돌아선다
        gatePose(R, 0.35); R.g.rotation.y += Math.PI * (1 - ease3(clamp((t - W.perf) / W.turn))); return;
    }
    resetBody(R);
    if (t < 0) { placeAt(R, W.lineD, lane, 0); R.pose('idle', clock + R.i * 0.53, 0, 0); return; }
    if (t < W.step) { const d = W.lineD + (W.outD - W.lineD) * ease3(t / W.step); placeAt(R, d, lane, 0); R.pose('run', t, d * STRIDE * 1.6, 0.2, 0.15); return; }
    if (t >= W.perf - W.back) {   // 돌아서 제 칸으로
        const k = (t - (W.perf - W.back)) / W.back, d = W.outD + (V.gate.stallD - W.outD) * ease3(k);
        placeAt(R, d, lane, 0); R.g.rotation.y += Math.PI * ease3(clamp(k / 0.35)); R.pose('run', t, -d * STRIDE * 1.6, 0.55, 0.4); return;
    }
    placeAt(R, W.outD, lane, 0);
    const tau = t - W.step, env = Math.sin(Math.PI * clamp(tau / act)), kind = Math.floor(hash(R.gate * 7.3 + R.creature.length * 1.7) * 4);
    if (kind === 0) { R.pose('ready', clock + R.i * 0.37, 0, 0); R.piv.position.y += Math.abs(Math.sin(tau * Math.PI * 3.3)) * 0.2 * R.top * env; }   // 깡충깡충
    else if (kind === 1) { R.pose('rest', tau, 0, 0); R.piv.rotation.x = 0.55 * env; }   // 앞으로 쭉 기지개(groundFix 가 땅 위로)
    else if (kind === 2) { R.pose('idle', tau, 0, 0); R.piv.rotation.z = Math.sin(tau * 38) * 0.2 * env; if (R.tail) R.tail.rotation.z += Math.sin(tau * 30) * 0.8 * env; }   // 부르르 털기
    else R.pose('win', tau, 0, 0);   // 제자리 한 바퀴(승리 점프)
    groundFix(R);
}
// 출발 전 몸들: 장거리는 몸 풀기가 끝날 때까지 warmPose, 그 뒤(와 단거리)는 칸 안에서 꼼지락 → 3·2·1 동안 웅크림
function introBodies(D, wig) {
    const I = SH.pl.intro, tC = I.card + I.warm + I.names + I.rear + I.hold;
    const crouch = D >= tC ? ease3(clamp((D - tC) / V.crouch.in)) : 0;
    runners.forEach(R => { if (I.warm && D < I.card + I.warm) warmPose(R, D - I.card); else gatePose(R, wig, crouch); });
    // 문: 몸 풀기 동안 열려 있다가 마지막 동물이 들어가면 닫힌다(close 초). 출발 막도 그때 나타난다
    const open = I.warm ? 1 - ease3(clamp((D - (I.card + I.warm - V.warm.close)) / V.warm.close)) : 0;
    if (stage) for (const d of stage.doors) d.rotation.y = d.userData.base + 1.45 * open;
    const memOn = !I.warm || open < 1;
    if (memOn && !memStart.visible && D > 0) { const o = C.path(SH.start + V.mem.startD, (SH.NL - 1) * LW / 2, P4); memHit(memStart, tv.set(o.x, 0.8, o.z), 0.8, clock); }
    memStart.visible = memOn;
}
function introTick(D, dt) {
    if (SH.phase !== 'intro') enterIntro();
    const I = SH.pl.intro, tW = I.card, tN = tW + I.warm, tR = tN + I.names, tF = tR + I.rear, tC = tF + I.hold;
    const want = D >= tR && D < tF ? 'gateRear' : 'gateFront';
    if (CAM.shot !== want) {
        camShot(want, true);
        if (want === 'gateRear') say('꼬리가 들썩들썩… 출발을 기다립니다.');
        else { on(hud.hush, true); say('준비를 마쳤습니다…'); }
    }
    if (I.warm && D >= tW && !SH.warmSaid) { SH.warmSaid = true; if (D < tN) say('출발 전에 몸 풀기!'); }
    if (D >= tC) { const k = Math.floor((D - tC) / I.count); if (k < 3 && k !== SH.cnt) { SH.cnt = k; const e = hud.count; e.textContent = 3 - k; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); CAM.shake = 0.08; } }
    introBodies(D, want === 'gateRear' ? 1 : 0.35);
    if (crowd) crowd.excite = D > tN ? 0 : 0.25;
    camera(dt, 0, null);
    runners.forEach(R => { R.tag.material.opacity = want === 'gateRear' ? 0.4 : 1; });
    if (want === 'gateFront' && D >= Math.min(...SH.tagAt.filter(x => x != null))) gateNames(D); else on(hud.gnames, false);
}
function enterRace(loud) {
    SH.phase = 'race'; on(hud.hush, false); hud.count.className = 'drs-count'; hud.intro.className = 'drs-intro'; on(hud.gnames, false);
    runners.forEach(R => { R.tag.material.opacity = 1; });
    hudBuildRace(); ['bar', 'rank', 'cast', 'my'].forEach(k => on(hud[k], true)); hud.rn.textContent = SH.course.name;
    popMembrane(memStart, loud);
    if (loud) {
        camShot('burst', true);
        flash(0.5); CAM.shake = 0.3; stamp('출발!', 'gold'); say('출발했습니다!');
        win().setTimeout(() => { if (SH && !SH.fin) on(hud.lbx, false); }, 450);
        const o = {}, o2 = {};
        for (const l of [-1.4, stage.TW + 0.6]) { C.path(SH.start - 0.6, l, o); C.path(SH.start - 0.6, l < 0 ? l + 1 : l - 1, o2); confetti(new THREE.Vector3(o.x, 1.9, o.z), new THREE.Vector3((o2.x - o.x) * 0.55 + o.tx * 0.35, 1, (o2.z - o.z) * 0.55 + o.tz * 0.35)); }
    } else { on(hud.lbx, false); SH.burstDone = true; camShot(CYCLE[0], true); }
}
// 내 배지(왼쪽 위, 작게): 고른 사람 = '목표 3등 · 지금 2위'(들어오면 'N등 확정'), 구경하는 사람 = '당첨 3등'
function myBadge() {
    const mine = runners.find(R => R.mine), T = SH.target, tw = tgtWord();
    let key, html, hit = false;
    if (mine) {
        const fin = SH.finished[mine.i], rk = fin ? SH.place[mine.i] : RS.order.indexOf(mine.i) + 1; hit = rk === T;
        key = mine.i + '|' + rk + '|' + fin;
        html = `<i class="plate" style="background:${PLATE_COLORS[mine.colorIdx % 12]};color:${PLATE_INK[mine.colorIdx % 12]}">${mine.no}</i><span>목표 ${tw}</span><em>·</em><span class="now">${fin ? rk + '등 확정' : '지금 ' + rk + '위'}</span>`;
    } else { key = 's' + T; html = `<span>당첨 ${tw}</span>`; }
    if (hud.my.dataset.key === key) return;
    hud.my.dataset.key = key; hud.my.innerHTML = html; hud.my.classList.toggle('hit', hit);
}
// 결승 막: 코끝이 막에 닿는 순간 그 자리에 물결·방울·반짝(당첨 등수는 크게, 금빛 터짐)
function finTouch(R, loud) {
    SH.touched[R.i] = true;
    if (!loud) return;
    const tg = SH.place[R.i] === SH.target && SH.N > 1, p = R.g.position, o = C.path(SH.start + SH.L, 0, P4);
    tv.set(p.x, R.top * 0.55, p.z); memHit(memFin, tv, tg ? 1.7 : 1, clock);
    bubbles(tv, tg ? 26 : 9, tv2.set(o.tx * 1.6, 0.1, o.tz * 1.6), tg ? 0.9 : 0.5, tg ? 0.15 : 0.11);
    HF.glow(tv.clone(), tg ? 0.9 : 0.5, tg ? HC.gold : HC.cream);
    if (tg) HF.hit(tv.clone(), 2.2);
}
// 경주 — rd = 출발부터 보이는 초
function raceTick(rd, dt) {
    const pl = SH.pl, tl = SH.tl, L = SH.L;
    if (SH.phase !== 'race') enterRace(rd < 1);
    const rt = TM.raceAt(pl, rd);
    // 사건: 보이는 시각이 지난 것 차례로(오래 지난 것은 상태만). 자막·도장은 화면에 있는 사건만 — 계획이 뺀 사건(evMute)은 없음,
    // 사건 화면(plan.shots) 밖 사건(출발·결승 다툼 중·들어옴)은 그 동물이 지금 화면 안일 때만
    while (SH.ek < tl.events.length && pl.evDisp[SH.ek] <= rd) {
        const q = SH.ek, e = tl.events[q];
        quiet = !!pl.evMute[q] || (!SH.shotEv.has(q) && !(e.k === 'finish' && e.place === SH.target) && (e.k === 'boulder' ? !onScreenAt(e.d, e.y, 0.9) : e.i != null && !onScreen(e.i)));
        react(e, rd - pl.evDisp[q] < V.skipFx);
        quiet = false; SH.ek++;
    }
    // 당첨 자리 주인이 바뀜(계획이 고른 것 — 사건 화면에 담겨 있다)
    while (SH.pk < pl.passes.length && pl.passes[SH.pk].D <= rd) { if (rd - pl.passes[SH.pk].D < V.skipFx) passCall(pl.passes[SH.pk]); SH.pk++; }
    readRace(rt);
    trackMine(rd);
    // 멈춤(아이템)·컷인 — 보이는 시간으로
    let F = null;
    for (let k = pl.focus.length - 1; k >= 0; k--) { const f = pl.focus[k]; if (f.at <= rd) { if (rd < f.at + f.dur + TT.focusOut) F = f; break; } }
    let Cu = null;
    for (let k = pl.cuts.length - 1; k >= 0; k--) { const c = pl.cuts[k]; if (c.at <= rd) { if (rd < c.at + TT.cutin) Cu = { c, k }; break; } }
    if (Cu && SH.cutShown !== Cu.k) { SH.cutShown = Cu.k; if (rd - Cu.c.at < V.skipFx) cutin(Cu.c.i, Cu.c.name); }
    if (!Cu && hud.cut.classList.contains('on')) on(hud.cut, false);
    if (F && F.k === 'dodge' && SH.dgAt !== F.at) {
        SH.dgAt = F.at; const p = SH.projs.find(q => q.res === 'dodge' && q.j === F.i && Math.abs(q.landD - F.at) < 0.05), a = p ? RS.run[p.from] : null;
        SH.byIdx[F.i].dg = { at: F.at + V.dodge.t * 0.1, side: a && RS.run[F.i].lane < a.lane ? -1 : 1 };
    }
    // 결승 앞
    const [, ld] = packD(), o = RS.order, K = SH.target - 1, slot = RS.run[o[K]];
    if (rd - SH.lastPos > V.callEvery && ld < L * V.callTo && !SH.fin && rd > 1.5 && CAM.shot !== 'ev' && CAM.shot !== 'mine') { SH.lastPos = rd; callPositions(); }
    if (!SH.finCall && ld > L - C.S * 0.75 && !C.isCurve(SH.start + ld)) { SH.finCall = 1; say('마지막 직선! 여기서부터 승부입니다!'); stamp('마지막 직선', 'gold'); }
    // 결승 앞 긴장(느린 화면과 같은 때 — js/derby-timing.js): 당첨 칸 동물이 결승 앞에 오면. 1등이 아니라 당첨 등수 다툼을 부른다
    if (!SH.fin && !slot.fin && slot.d > L - TT.finZone * PACE) {
        SH.fin = 1; on(hud.lbx, true); on(hud.rush, true);
        const g = tgtGroup().filter(i => !RS.run[i].fin), tw = tgtWord();
        say(g.length > 1 ? `${tw} 자리를 두고 ${nm(g[0])}와 ${nm(g[1])}! 누가 ${tw}이냐!` : `${nm(o[K])}, 이대로 ${tw}인가!`);
    }
    director(dt, rd);
    if (stage.gate.visible && RS.run.every(r => r.d > 6)) stage.gate.visible = false;
    gateDoors(true, dt);
    // 몸
    const rush = F && F.k === 'boost' && rd < F.at + F.dur ? (rd - F.at) * V.focus.rush.run * 6 : 0;
    const moved = rt > (SH.lastRt || 0); SH.lastRt = rt;
    runners.forEach(R => {
        const r = RS.run[R.i];
        const o2 = poseRunner(R, r, rt, rd, F && F.i === R.i ? rush : 0);
        R.arrow.position.y = R.top + 0.85 + Math.sin(clock * 5.5) * 0.06;
        if ((r.st === 'run' || r.st === 'out') && r.v > 1 && moved) {
            R.pf = (R.pf || 0) + dt * r.v;
            if (R.pf > 0.75 * PACE) { R.pf = 0; const bk = -r.v * 0.35; puff(R.g.position.x, R.g.position.z, 1, SH.course.mud ? 0x6a4a30 : 0xd8b892, SH.course.mud ? 0.9 : 0.6, o2.tx * bk, o2.tz * bk); }
        }
        const fire = SH.fires.some(f => f.i === R.i && rt >= f.t0 && rt < f.t1);
        const windy = fire || SH.winds.some(w => w.i === R.i && rt >= w.t0 && rt < w.t1) || (r.d > L * (1 - V.spurt) && !r.fin);
        if (windy && (r.st === 'run' || r.st === 'leap') && moved) { R.wf = (R.wf || 0) + dt * V.wind.rate; while (R.wf > 1) { R.wf--; HF.wind(R.g.position, o2.tx, o2.tz, r.v); } }
        fireFx(R, fire, o2, dt, moved || (F && F.i === R.i));
        if (!SH.touched[R.i] && r.d + R.top * 0.32 >= L) finTouch(R, r.d < L + 1.5 && rd - (SH.lastRd || 0) < V.skipFx);
    });
    SH.lastRd = rd;
    // 결승 막: 평소 엷게, 당첨 다툼이 가까워지면 진하게
    { const u = memFin.userData.u, want = SH.fin || tgtSpan()[0] > L - V.mem.nearM ? 1 : V.mem.faint; u.vis.value += (want - u.vis.value) * Math.min(1, dt * 3); }
    worldItems(rt, rd, dt);
    focusFx(F, rd);
    // HUD
    hud.left.innerHTML = ld < L ? `${Math.max(0, Math.ceil(L - ld))}<small>m</small>` : '결승';
    const N = SH.N;
    myBadge();
    // 빨리 감기(js/derby-timing.js plan.ffs — 조용한 구간을 빨리 돌리는 동안): 작은 표시 하나. 하이라이트 장면엔 안 낸다
    on(hud.ff, !SH.hl && (pl.ffs || []).some(f => rd >= f[0] && rd < f[1]));
    RS.run.forEach((r, i) => {
        hud.dotEl[i].style.left = clamp(r.d / L * 100, 0, 100) + '%';
        const rk = o.indexOf(i), e = hud.rowEl[i], last = r.fin && SH.place[i] === SH.target && N > 1;
        if (e._rk !== rk) { e._rk = rk; e.style.setProperty('--k', rk); }
        const rt2 = r.fin && SH.place[i] === N && N > 1 ? '꼴찌' : (rk + 1) + (r.fin ? '등' : '');
        if (e._rt !== rt2) { e._rt = rt2; e.querySelector('.rk').textContent = rt2; }
        e.classList.toggle('r1', rk === 0); e.classList.toggle('last', last); e.classList.toggle('tg', rk === K && N > 1); e.classList.toggle('fin', !!r.fin);
        e.classList.toggle('out', r.st !== 'run' && r.st !== 'gate' && r.st !== 'out' && r.st !== 'stop');
        e.querySelector('.hp i').style.width = r.hp + '%';
        if (e._mk && clock > e._mk) { e._mk = 0; e.classList.remove('up', 'dn'); }
    });
    if (crowd) crowd.excite = SH.fin ? 1 : 0.6;
    camera(dt, SH.focusW, SH.focusR);
    insetTick(Cu, F, dt);
    placeTags();
    SH.blur = !CAM.cut && !F && dt > 0 && V.blur[CAM.shot] ? Math.pow(V.blur[CAM.shot], dt * 60) : 0;
}
// 내 동물 작은 화면(PC — 칸 너비 V.inset.minW 이상, 내가 고른 동물이 달릴 때): 같은 렌더러로 그림 한 장(작은 렌더 타깃)을 더 그려 오른쪽 아래 칸에 겹친다
// (그림자 다시 안 그림, 뒤처리 없음). v7: 큰 화면에 내 동물이 이미 잘 보이면 숨긴다(wellShown) — 바뀌려는 상태가 settle 초 이어지고
// 앞 바뀜에서 hold 초 지나야 바뀌고, fade 초에 걸쳐 나타나고 사라진다(INS.a). 출발 전·단상·하이라이트엔 없다.
// 컷인 동안·내 동물이 들어온 뒤·큰 화면이 이미 내 동물('mine')이거나 결승 화면일 땐 바로 사라진다, 아이템 멈춤 동안은 숨기는 쪽(머무름 규칙은 그대로).
// 칸이 있을 수 있는 동안(layout) 자막은 왼쪽으로 비켜 있다(css .drs.inset-on)
const INS = { cam: new THREE.PerspectiveCamera(V.inset.fov, 4 / 3, 0.1, 400), layout: false, show: false, want: false, wantAt: 0, flipAt: -9, a: 0, rect: null, calls: 0, off: false, rt: null, qs: null, qc: null, qm: null };
function insetLayout(v) { if (INS.layout === v) return; INS.layout = v; INS.rect = null; hud.root.classList.toggle('inset-on', v); }
function insetFade() { const e = hud.inset; e.style.opacity = INS.a; e.style.display = INS.a > 0 ? 'block' : ''; }
function insetTick(Cu, F, dt) {
    const M = SH.my, layout = !!M && !INS.off && !MOBILE && !HL && SH.phase === 'race' && container.clientWidth >= V.inset.minW, I = V.inset;
    insetLayout(layout);
    const force = !layout || !!Cu || !!F || SH.finished[M.i] || CAM.shot === 'mine' || CAM.shot === 'finish';   // 결승 화면(고정 — 들어오는 무리가 오른쪽 아래로 온다)도 가리지 않는다
    const want = !force && !wellShown(M.i, I.well);
    if (want !== INS.want) { INS.want = want; INS.wantAt = clock; }
    if (force) { if (INS.show) { INS.show = false; INS.flipAt = clock; } }
    else if (INS.show !== INS.want && clock - INS.wantAt >= (INS.want ? I.settle : I.settleOff) && clock - INS.flipAt >= I.hold) {
        INS.show = INS.want; INS.flipAt = clock;
        if (INS.show) { const R = SH.byIdx[M.i]; hud.inset.style.borderColor = PLATE_COLORS[R.colorIdx % 12]; hud.insetNo.textContent = R.no; hud.insetNo.style.background = PLATE_COLORS[R.colorIdx % 12]; hud.insetNo.style.color = PLATE_INK[R.colorIdx % 12]; }
    }
    // 컷인·아이템 멈춤 화면은 큰 화면이 주인공 — 작은 화면은 바로 끈다(사용자 2026-12-14: "내가 보이는데 왜 카메라가 또 보임")
    const a = (force && !layout) || Cu || F ? 0 : clamp(INS.a + (INS.show ? 1 : -1) * dt / I.fade);
    if (a !== INS.a) { INS.a = a; insetFade(); }
    if (!INS.a) return;
    const r = RS.run[M.i];
    INS.cam.position.copy(at(r.d - I.back, r.lane + I.side, I.y + r.y * 0.5));
    INS.cam.lookAt(at(r.d + I.ahead, r.lane, I.lookY + r.y * 0.6));
}
// 큰 그림 다음에: 작은 렌더 타깃에 그리고, 칸 자리(테두리 안쪽)에 INS.a 만큼 비치게 겹친다. 칸 자리는 크기가 바뀔 때만 다시 잰다
function renderInset() {
    if (!INS.rect) {
        const c = renderer.domElement.getBoundingClientRect(), r = hud.inset.getBoundingClientRect(), b = hud.inset.clientLeft;
        INS.rect = [r.left - c.left + b, c.bottom - r.bottom + b, hud.inset.clientWidth, hud.inset.clientHeight];
    }
    const [x, y, w, h] = INS.rect;
    if (w < 8 || h < 8) return;
    const pr = renderer.getPixelRatio(), W = Math.round(w * pr), Hh = Math.round(h * pr);
    if (!INS.rt) {
        INS.rt = new THREE.WebGLRenderTarget(W, Hh, { samples: 4 });
        INS.qm = new THREE.MeshBasicMaterial({ map: INS.rt.texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
        INS.qs = new THREE.Scene(); INS.qs.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), INS.qm)); INS.qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    }
    if (INS.rt.width !== W || INS.rt.height !== Hh) INS.rt.setSize(W, Hh);
    INS.cam.aspect = w / h; INS.cam.updateProjectionMatrix();
    const c0 = renderer.info.render.calls, au = renderer.shadowMap.autoUpdate, ac = renderer.autoClear;
    renderer.shadowMap.autoUpdate = false;
    const dv = dark.visible, av = aura.visible; dark.visible = aura.visible = false;
    renderer.setRenderTarget(INS.rt); renderer.render(scene, INS.cam); renderer.setRenderTarget(null);
    dark.visible = dv; aura.visible = av;
    INS.qm.opacity = INS.a; renderer.autoClear = false;
    renderer.setScissorTest(true); renderer.setScissor(x, y, w, h); renderer.setViewport(x, y, w, h);
    renderer.render(INS.qs, INS.qc);
    renderer.setScissorTest(false); renderer.setViewport(0, 0, container.clientWidth, container.clientHeight);
    renderer.autoClear = ac; renderer.shadowMap.autoUpdate = au;
    INS.calls = renderer.info.render.calls - c0;
}
// 머리 위 글자 자리: 들어온 동물의 순위('N등'), 아이템·기술 배지(1초 남짓 — 번호판 위)
function placeTags() {
    cam.updateMatrixWorld();
    const put = (e, R, y) => {
        tv.copy(R.g.position); tv.y += y; tv.project(cam);
        e.style.visibility = tv.z < 1 && Math.abs(tv.x) < 1.1 && Math.abs(tv.y) < 1.1 ? '' : 'hidden';
        e.style.left = ((tv.x + 1) / 2 * 100) + '%'; e.style.top = ((1 - tv.y) / 2 * 100) + '%';
    };
    runners.forEach(R => {
        const e = hud.placeEl[R.i]; if (e && SH.finished[R.i]) put(e, R, R.top + 0.75);
        const h = hud.headEl[R.i]; if (!h || !h._until) return;
        if (clock > h._until) { h.classList.remove('on'); h._until = 0; return; }
        put(h, R, R.top + (R.arrow.visible ? 1.2 : 0.8));
    });
}
function raceHold(dt) {   // 어두워지는 동안: 마지막 자리 그대로
    runners.forEach(R => poseRunner(R, RS.run[R.i], RS.t, SH.D, 0));
    focusFx(null, 0);
    camera(dt, 0, null);
    placeTags();
}
// 아이템 발동 멈춤 그림
function focusFx(F, rd) {
    const prev = SH.focusR;
    if (!F) { if (prev) lift(prev, false); SH.focusR = null; SH.focusW = 0; dark.visible = aura.visible = false; return; }
    const R = SH.byIdx[F.i]; if (prev && prev !== R) lift(prev, false);
    const T = V.focus, t = rd - F.at, u = Math.min(1, t / F.dur), out = t > F.dur ? Math.min(1, (t - F.dur) / TT.focusOut) : 0, e = 1 - Math.pow(1 - u, 3);
    lift(R, out < 1); SH.focusR = R;
    let w = T.push * (1 - Math.pow(1 - Math.min(1, t / (F.dur * 0.6)), 3)) * (1 - out * out * (3 - 2 * out));
    if (out > 0 && CAM.who !== F.i && !(CAM.shot === 'ev' && CAM.whoSet.includes(F.i))) w = 0;   // 멈춤이 풀릴 때 카메라가 그 동물 화면이면 천천히 물러난다
    SH.focusW = w;
    const B = T.rush, rush = F.k === 'boost', du = dark.material.uniforms, fade = Math.min(1, t / 0.12) * (1 - out);
    dark.visible = aura.visible = true;
    du.a.value = (rush ? B.dark : T.dark) * fade; du.ln.value = rush ? B.a * fade : 0; du.t.value = t; du.n.value = B.n; du.w.value = B.w; du.len.value = B.len; du.spd.value = B.spd; du.ang.value = B.ang;
    const [h0, h1] = T.hue[T.group[F.k]];
    aura.position.copy(R.g.position); aura.position.y = R.g.position.y + 0.06; aura.scale.setScalar(T.ring * (0.15 + 0.85 * e)); aura.children[0].rotation.z = t * 1.6; aura.children[1].rotation.z = -t * 2.4;
    for (const c of aura.children) { const U = c.material.uniforms; U.a.value = 1 - out; U.t.value = t * 0.9; U.h0.value = h0; U.h1.value = h1; }
}
// 발 불꽃·잔상
function fireFx(R, fire, o, dt, live) {
    R.jets.forEach((j, k) => {
        j.visible = fire; if (!fire) return;
        feetAt(R, k, j.position); tv2.set(-o.tx, 0.35, -o.tz).normalize(); j.quaternion.setFromUnitVectors(UPV, tv2); j.scale.set(1, 0.8 + hash(clock * 31 + k) * 0.5, 1);
    });
    if (fire && dt > 0 && live) {
        R.ff = (R.ff || 0) + dt; while (R.ff > 1 / 40) { R.ff -= 1 / 40; for (let k = 0; k < 2; k++) HF.flame(feetAt(R, k, tv), -o.tx * 2.4, -o.tz * 2.4); }
        R.gt = (R.gt || 0) + dt; if (R.gt >= V.ghost.gap) { R.gt = 0; ghost(R); }
    }
    for (const h of R.ghosts) { if (!h.visible) continue; h.userData.t += dt; const k = h.userData.t / V.ghost.life; h.userData.mat.opacity = V.ghost.a * (1 - k); if (k >= 1) h.visible = false; }
}
function ghost(R) {   // 불꽃 질주 잔상: 몸을 본뜬 붉은 그림자(자세는 그때 뼈를 옮겨 적는다)
    let h = R.ghosts.find(x => !x.visible);
    if (!h && R.ghosts.length >= V.ghost.n) h = R.ghosts.reduce((a, b) => (a.userData.t > b.userData.t ? a : b));
    if (!h) {
        const c = skClone(R.model), mat = new THREE.MeshBasicMaterial({ color: lin(0xff3a1a), transparent: true, depthWrite: false });
        h = new THREE.Group(); h.matrixAutoUpdate = false; h.add(c); c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); c.scale.set(1, 1, 1);
        c.traverse(q => { if (q.isMesh) { q.material = mat; q.castShadow = false; q.renderOrder = 8; } });
        h.userData = { mat, bones: [], t: 0 }; c.traverse(q => { if (q.isBone) h.userData.bones.push(q); });
        scene.add(h); R.ghosts.push(h);
    }
    if (!R.bones) { R.bones = []; R.model.traverse(q => { if (q.isBone) R.bones.push(q); }); }
    R.g.updateMatrixWorld(true); h.matrix.copy(R.model.matrixWorld); h.matrixWorldNeedsUpdate = true;
    h.userData.bones.forEach((b, k) => { const s = R.bones[k]; if (!s) return; b.position.copy(s.position); b.quaternion.copy(s.quaternion); b.scale.copy(s.scale); });
    h.userData.t = 0; h.visible = true;
}
// 돌멩이 하나: 납작한 돌 두세 개 + 먹선 껍질(동물과 같은 그림체). 모양·기울기는 사건 번호 해시(난수 함수 안 씀)
const pebG = [new THREE.DodecahedronGeometry(1, 0), new THREE.IcosahedronGeometry(1, 0)], pebMat = new THREE.MeshLambertMaterial({ color: 0xb3aa9a, flatShading: true }),
    pebInk = new THREE.MeshBasicMaterial({ color: 0x2a1f14, side: THREE.BackSide });
function pebble(q, s) {
    const g = new THREE.Group(), r = V.peb.r * s;
    for (let k = 0; k < 3; k++) {
        const h1 = hash(q * 7.1 + k * 3.3), h2 = hash(q * 2.9 + k * 5.7), sz = r * [1, 0.55, 0.42][k];
        const st = new THREE.Mesh(pebG[k % 2], pebMat); st.scale.set(sz * (1.1 + h1 * 0.3), sz * 0.62, sz * (0.9 + h2 * 0.3)); st.rotation.set(h1 * 0.5, h2 * 6.28, h2 * 0.4);
        st.position.set(k ? (h1 - 0.5) * r * 1.6 : 0, sz * 0.5, k ? (k === 1 ? 1 : -1) * r * (0.8 + h2 * 0.4) : 0); st.castShadow = true;
        const ink = new THREE.Mesh(st.geometry, pebInk); ink.scale.setScalar(1.12); st.add(ink);
        g.add(st);
    }
    return g;
}
// 솔방울·바위·꺼낸 물건·돌멩이
function worldItems(rt, rd, dt) {
    const IT = V.item;
    for (const p of SH.projs) {
        const live = rt >= p.t0 && rt < p.t1, after = p.res !== 'hitItem' && rt >= p.t1 && rd >= p.landD && rd - p.landD < IT.after;
        let m = SH.projM.get(p);
        if (!live && !after) { if (m) { scene.remove(m); SH.projM.delete(p); } continue; }
        if (!m) { m = itemMesh('throw'); m.scale.setScalar(IT.projS); scene.add(m); SH.projM.set(p, m); }
        const A = SH.byIdx[p.from], V2 = SH.byIdx[p.j], B = V2.g.position, ay = A.top * 0.85, by = V2.top * 0.6;
        if (live) {   // 포물선 + 빛 꼬리
            const u = (rt - p.t0) / (p.t1 - p.t0);
            m.position.set(A.g.position.x + (B.x - A.g.position.x) * u, ay + (by - ay) * u + Math.sin(Math.PI * u) * IT.arc, A.g.position.z + (B.z - A.g.position.z) * u);
        } else {
            const k = (rd - p.landD) / IT.after; tv.set(B.x - A.g.position.x, 0, B.z - A.g.position.z).normalize();
            if (p.res === 'dodge') {   // 휙 지나간다(바람 줄)
                m.position.set(B.x + tv.x * 2.6 * k, by + 0.15 - k * 0.25, B.z + tv.z * 2.6 * k);
                if (dt > 0 && k < 0.5) HF.wind(m.position, tv.x, tv.z, 6);
            } else {   // 빗나감: 땅에 떨어져 한 번 튄다(닿을 때 흙)
                const y = k < 0.45 ? by * (1 - (k / 0.45) * (k / 0.45)) : 0.32 * Math.sin(Math.PI * (k - 0.45) / 0.55);
                m.position.set(B.x + tv.x * 1.8 * k, 0.12 + Math.max(0, y), B.z + tv.z * 1.8 * k);
                if (k >= 0.45 && !p.landed) { p.landed = true; HF.dust(m.position.clone().setY(0), 0.7); }
            }
        }
        if (dt > 0) {
            m.rotation.x += dt * 16; m.rotation.z += dt * 10;
            p.tr = (p.tr || 0) + dt; while (p.tr > 1 / 45) { p.tr -= 1 / 45; HF.glow(m.position.clone(), live ? 0.42 : 0.3, HC.gold); }
        }
    }
    // 바위: 안쪽 잔디에서 주로를 가로질러 구른다(크기 = 서버 값). 구르는 동안 흙먼지, 그림자
    const B = SH.boulder;
    let rockOn = false;
    if (B && rt >= B.t0) {
        const y = B.y + B.vy * (rt - B.t0);
        if (y <= LW * SH.NL + 3) {
            rockOn = true;
            if (!SH.rockM) { SH.rockM = new THREE.Mesh(new THREE.IcosahedronGeometry(B.r, 1), new THREE.MeshLambertMaterial({ color: 0x8a8478, flatShading: true })); SH.rockM.castShadow = true; scene.add(SH.rockM); }
            const o = C.path(SH.start + B.d, y, P4); SH.rockM.position.set(o.x, GROUND + B.r * 0.92, o.z);
            SH.rockM.rotation.set(0, 0, 0); SH.rockM.rotateOnWorldAxis(tv2.set(o.tx, 0, o.tz).normalize(), (y - B.y) / B.r);
            if (dt > 0 && rt > (SH.rockRt || 0)) { SH.rockP = (SH.rockP || 0) + B.vy * (rt - (SH.rockRt || rt)); if (SH.rockP > V.rock.puff) { SH.rockP = 0; puff(o.x, o.z, 3, 0xc9a37a, 1.6 * B.r); } }
            SH.rockRt = rt;
        }
    }
    SH.rockOn = rockOn;
    if (SH.rockM) SH.rockM.visible = rockOn;
    // 돌멩이: 사건 pre 초 전부터 post 초 뒤까지 주로 위에. 걸리는 순간 앞으로 조금 튀어 구른다(흙먼지)
    const Pb = V.peb;
    for (const b of SH.pebs) {
        const live = rd >= b.D - Pb.pre && rd < b.D + Pb.post;
        let m = SH.pebM.get(b);
        if (!live) { if (m) m.visible = false; continue; }
        if (!m) { m = pebble(b.q, b.big ? 1 : 0.8); scene.add(m); SH.pebM.set(b, m); }
        const k = clamp((rd - b.D) / Pb.kickT), kd = Pb.kick * (1 - (1 - k) * (1 - k)) * (b.big ? 1 : 0.6);
        const o = C.path(SH.start + b.d + kd, b.lane, P4);
        m.position.set(o.x, GROUND + Math.abs(Math.sin(Math.PI * 2 * k)) * (1 - k) * 0.45 * (b.big ? 1 : 0.6), o.z); m.rotation.y = Math.atan2(o.tx, o.tz); m.rotation.x = kd / (Pb.r * 0.8);
        m.visible = true;
        if (rd >= b.D && !b.hit) { b.hit = true; if (rd - b.D < V.skipFx) HF.dust(m.position.clone().setY(0), 0.6); }
    }
    // 꺼낸 물건: 머리 위 앞에서 반짝
    for (const R of runners) {
        const A = SH.acts.find(x => x.i === R.i && rt >= x.t0 + V.item.reach * 0.8 && rt < x.t1);
        if (A) {
            if (!R.held || R.heldK !== A.kind) { if (R.held) scene.remove(R.held); R.held = itemMesh(A.kind); R.held.scale.setScalar(1.6); scene.add(R.held); R.heldK = A.kind; R.popped = false; }
            R.held.visible = true; const yaw = R.g.rotation.y; R.held.position.set(R.g.position.x + Math.sin(yaw) * 0.3, R.top * 0.95, R.g.position.z + Math.cos(yaw) * 0.3); R.held.rotation.y += 0.05;
            if (!R.popped) { R.popped = true; HF.glow(R.held.position, 0.5, HC.gold); }
        } else if (R.held) { R.held.visible = false; R.popped = false; }
    }
}

// 단상 세리머니: 1·2·3등은 단 위에서 승리 자세, 나머지는 단 뒤에 선다. 당첨 동물은 조명 아래(단 위가 아니면 단 바로 앞 가운데).
// 전광판은 단상과 다른 자리(PC 오른쪽·폰 위)에 줄이 차례로 → 확정 도장 → 당첨 동물 가까이 조명(hero), 나머지는 어둡게
let spot = null;
function buildSpot() {
    const vs = 'varying vec2 vUv;varying vec3 vN,vV;void main(){vUv=uv;vec4 w=modelMatrix*vec4(position,1.);vN=normalize(mat3(modelMatrix)*normal);vV=cameraPosition-w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}';
    const mk = fs => new THREE.ShaderMaterial({ uniforms: { a: { value: 0.5 } }, vertexShader: vs, fragmentShader: 'uniform float a;varying vec2 vUv;varying vec3 vN,vV;' + fs, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const cg = new THREE.CylinderGeometry(0.28, 0.95, 6, 28, 1, true); cg.translate(0, 3, 0);
    const cone = new THREE.Mesh(cg, mk('void main(){float e=pow(abs(dot(normalize(vN),normalize(vV))),1.6);gl_FragColor=vec4(vec3(1.,.93,.72)*a*e*mix(.3,.04,vUv.y),1.);}'));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.05, 40), mk('void main(){float r=length(vUv-.5)*2.;gl_FragColor=vec4(vec3(1.,.9,.6)*a*(1.-smoothstep(.25,1.,r))*.9,1.);}'));
    disc.rotation.x = -Math.PI / 2; disc.position.y = 0.06;
    cone.renderOrder = disc.renderOrder = 62;
    spot = new THREE.Group(); spot.add(cone, disc); spot.visible = false; scene.add(spot);
}
function heroAt() { const P = SH.pl.pod; return P.board + (SH.pl.photo ? P.judge : 0) + P.pre + SH.N * P.row + P.kak; }
function enterPodium(skip) {
    SH.phase = 'podium'; clearItems(); clearFx(); clearBubbles();
    ['bar', 'rank', 'ff', 'cast', 'lbx', 'rush', 'hush', 'cut', 'my'].forEach(k => on(hud[k], false));
    hud.places.innerHTML = ''; hud.placeEl = []; hud.heads.innerHTML = ''; hud.headEl = [];
    hud.dip.style.transition = 'opacity .6s'; hud.dip.style.opacity = 0;
    stage.podium.visible = true; stage.gate.visible = false; memStart.visible = memFin.visible = false;
    focusFx(null, 0);
    const order = SH.tl.finishOrder, n = order.length, Pd = PODIUM, PL = stage.PODL, o = {}, T = SH.target - 1;
    const rest = order.filter((idx, k) => k >= 3 && k !== T);
    order.forEach((idx, k) => {
        const R = SH.byIdx[idx]; let d = C.FIN + Pd.at, l = PL, y = 0;
        if (k < 3) { l += [0, 1, -1][k] * Pd.w; y = Pd.h[k]; }
        else if (k === T) d += V.podium.spot;   // 당첨 자리: 단 바로 앞 가운데
        else { const j = rest.indexOf(idx); d -= V.podium.rest[0]; l += (j - (rest.length - 1) / 2) * V.podium.rest[1]; }
        C.path(d, l, o); R.g.position.set(o.x, y || GROUND, o.z); R.g.rotation.set(0, Math.atan2(o.tx, o.tz), 0); resetBody(R);   // 단 위(높이 y) 아니면 흙 위
        R.podK = k;
    });
    const sel = SH.byIdx[order[T]];
    SH.hero = n > 1 ? sel : null;
    spot.visible = !!SH.hero; if (SH.hero) { spot.position.set(sel.g.position.x, sel.g.position.y, sel.g.position.z); spot.children.forEach(c => { c.material.uniforms.a.value = 0.45; }); }
    SH.boardW = 0; SH.heroW = 0; SH.heroOn = false;
    camShot('podium', true);
    C.path(C.FIN + Pd.at, PL, o);
    SH.popAt = V.podium.zoom[3] + V.podium.zoom[4] * V.podium.popAt; SH.popped = skip;
    SH.popPos = [new THREE.Vector3(o.x, Pd.h[0] + 1.6, o.z), new THREE.Vector3(o.tx * 0.3, 1, o.tz * 0.3)];
}
function podiumTick(t, dt) {
    if (SH.phase !== 'podium') enterPodium(t > 2);
    SH.podT = t;
    const n = SH.N, hA = heroAt();
    runners.forEach(R => {
        const k = R.podK;
        if (R === SH.hero && SH.heroOn) R.pose('win', t * 1.15, 0, 0);
        else if (k < 3) R.pose('win', t + k * 0.13, 0, 0);
        else if (R === SH.hero) R.pose('ready', clock + R.i * 0.3, 0, 0);
        else R.pose('idle', t + R.i * 0.4, 0, 0);
        R.arrow.position.y = R.top + 0.85 + Math.sin(clock * 5.5) * 0.06;
    });
    if (!SH.popped && t >= SH.popAt) { SH.popped = true; confetti(SH.popPos[0], SH.popPos[1].clone()); }
    if (!SH.boardShown && !SH.hl && t >= SH.pl.pod.board) showBoard(t - SH.pl.pod.board);   // 하이라이트 조명 장면엔 전광판 없음
    if (SH.boardShown) SH.boardW = Math.min(1, SH.boardW + dt * 3);
    if (!SH.heroOn && SH.hero && t >= hA) enterHero(t - hA);
    if (SH.heroOn) {
        SH.heroW = clamp((t - hA) / V.podium.hero[3]);
        const e = ease3(SH.heroW), du = dark.material.uniforms;
        dark.visible = true; du.a.value = V.podium.dark * e; du.ln.value = 0;
        spot.children.forEach(c => { c.material.uniforms.a.value = 0.45 + 0.55 * e; });
    }
    if (crowd) crowd.excite = 1;
    camera(dt, 0, null);
    if (!SH.done && t >= SH.pl.podiumS) { SH.done = true; if (finishCb) try { finishCb(); } catch (e) { console.error(e); } }
}
// 확정 뒤: 전광판은 물러나고 당첨 동물만 밝게(어둠 위로 들어 올림) + 조명 + 방울 + 위쪽에 '당첨 ○○'
function enterHero(late) {
    SH.heroOn = true;
    hud.board.classList.add('hero');
    hud.res.innerHTML = resultLine(SH.res, SH.tl.finishOrder, SH.N); on(hud.pay, true);
    lift(SH.hero, true);
    if (late < 1) { const p = SH.hero.g.position; BUB.pts.renderOrder = 63; bubbles(tv.set(p.x, p.y + SH.hero.top * 0.8, p.z), 30, tv2.set(0, 0.6, 0), 1.1, 0.16); flash(0.25); }
}
function showBoard(late) {
    SH.boardShown = true;
    const P = SH.pl.pod, order = SH.tl.finishOrder, n = order.length, rows = hud.rows;
    hud.bTitle.textContent = `${SH.course.name} · ${Math.round(SH.L)}m`;
    rows.innerHTML = order.map((idx, k) => {
        const R = SH.byIdx[idx], last = k === n - 1 && n > 1, sel = k === SH.target - 1 && n > 1, who = whoText(R);
        return `<div class="row${R.mine ? ' me' : ''}${sel ? ' sel' : ''}"><span>${last ? '꼴찌' : (k + 1) + '등'}</span><span class="ic" style="background-image:url(${R.face})"></span><span class="nmv">${esc(shortName(R.owner, 6))}${who ? ` <small>${esc(shortName(who, 14))}</small>` : ''}</span><span class="gp">${sel ? '★당첨' : (SH.tl.finT[idx] / 1000).toFixed(2) + '초'}</span></div>`;
    }).join('');
    hud.root.style.setProperty('--rowA', V.podium.rowA);
    hud.root.style.setProperty('--rows', n);
    on(hud.board, true); on(hud.kak, false); on(hud.pay, false);
    const W = SH.pl.photo ? P.judge : 0, ms = s => Math.max(0, (s - late) * 1000);
    const tw = win();   // PiP 작은 창이면 그 창 타이머(가려진 원래 탭 타이머는 1초에 한 번으로 느려진다)
    if (W && late < W) { const j = el('div', 'judge', '사진 판정 중'); rows.prepend(j); tw.setTimeout(() => j.remove(), ms(W)); }
    [...rows.querySelectorAll('.row')].forEach((e, k) => tw.setTimeout(() => e.classList.add('on'), ms(W + P.pre + k * P.row)));
    tw.setTimeout(() => { on(hud.kak, true); if (late < 1) flash(0.2); }, ms(W + P.pre + n * P.row));
}
// 전광판 아래 한 줄: 당첨자(한 명) · 동점(재경기) · 고른 사람 없음 · 모두 같음. result 가 없으면(개발 미리보기) 꼴찌 주인
function resultLine(res, order, n) {
    if (n < 2) return '혼자 달렸어요';
    const meTag = names => (me && names.includes(me) ? ' <span class="me">(나)</span>' : '');
    if (!res) { const sel = SH.byIdx[order[n - 1]]; return `당첨 <b>${esc(shortName(sel.owner, 10))}</b>${sel.mine ? ' <span class="me">(나)</span>' : ''}`; }
    const w = res.winners || [];
    if (res.outcome === 'single') return `당첨 <b>${esc(shortName(w[0], 10))}</b>${meTag(w)}`;
    if (res.outcome === 'tie') return `동점 <b>${esc(shortName(w.join(', '), 16))}</b>${meTag(w)} · 재경기`;
    return `${res.targetRank}등은 고른 사람이 없어요 · 재경기`;
}
function clearItems() {
    if (!SH) return;
    for (const m of SH.projM.values()) scene.remove(m); SH.projM.clear();
    for (const m of SH.pebM.values()) scene.remove(m); SH.pebM.clear();
    if (SH.rockM) SH.rockM.visible = false;
    for (const R of runners) { if (R.held) R.held.visible = false; R.jets.forEach(j => { j.visible = false; }); R.ghosts.forEach(h => { h.visible = false; }); lift(R, false); R.dg = null; R.stars.visible = false; }
}
function endShow() {
    if (!SH) return;
    clearItems(); if (SH.rockM) scene.remove(SH.rockM);
    SH = null; hudReset(); clearFx(); clearBubbles();
    if (stage) { stage.podium.visible = false; stage.gate.visible = true; stage.placeGate(C.startOf(C.COURSES[0])); }
    if (dark) dark.visible = aura.visible = false;
    if (spot) spot.visible = false;
    if (memStart) memStart.visible = memFin.visible = false;
    if (cam && cam.view) cam.clearViewOffset();
}

// 안 고른 동물: 제 출발 칸에 앉아 있기만(번호판만, 이름표·순위 없음). 단상에선 감춘다
function benchTick() {
    const show = SH && SH.phase !== 'podium';
    for (const R of bench) {
        R.g.visible = !!show; if (!show) continue;
        placeAt(R, V.gate.stallD, R.gate * LW, 0); resetBody(R); R.pose('rest', clock + R.gate * 0.41, 0, 0);
        R.tag.material.opacity = 0.75; R.arrow.visible = false;
    }
}
// 대기 화면: 출발문 앞에 한 줄로(1번이 왼쪽), 머리 위 번호·이름표. 내 동물은 발밑 금 고리
let meRing = null;
function lineupTick(dt) {
    const n = runners.length, Lu = V.lineup, u0 = C.startOf(C.COURSES[0]) + Lu.d, o = C.path(u0, 0, P4), face = Math.atan2(o.tx, o.tz), mid = (Math.max(n, 6) - 1) * LW / 2;
    runners.forEach((R, k) => {
        const q = C.path(u0 - (R.dim ? 1.2 : 0), mid + ((n - 1) / 2 - k) * Lu.gap, P3);
        R.g.position.set(q.x, GROUND, q.z); R.g.rotation.set(0, face, 0); resetBody(R);
        R.pose(R.mine ? 'ready' : 'idle', clock + k * 0.53, 0, 0);
        R.arrow.position.y = R.top + 0.85 + Math.sin(clock * 5.5) * 0.06;
        R.tag.material.opacity = 0;
        R.jets.forEach(j => { j.visible = false; });
    });
    const mine = runners.find(R => R.mine);
    meRing.visible = !!mine; if (mine) meRing.position.set(mine.g.position.x, 0.07, mine.g.position.z);
    if (CAM.shot !== 'lineup') camShot('lineup', true);
    if (crowd) crowd.excite = 0.25;
    camera(dt, 0, null);
    lineupTags();
}
function lineupTags() {
    const box = hud.tags, key = runners.map(R => R.i + R.owner + (R.mine ? '*' : '') + (R.dim ? '-' : '')).join('|');
    if (box.dataset.key !== key) {
        box.dataset.key = key;
        box.classList.toggle('many', runners.length > 6);
        box.innerHTML = runners.map(R => `<div class="ptag${R.mine ? ' on' : ''}${R.dim ? ' dim' : ''}">${R.mine ? '<span class="mt">나</span>' : ''}<span class="nm"><span class="plate" style="background:${PLATE_COLORS[R.colorIdx % 12]};color:${PLATE_INK[R.colorIdx % 12]}">${R.no}</span><span class="nmt">${esc(shortName(R.owner, 6))}</span></span></div>`).join('');
    }
    cam.updateMatrixWorld();
    runners.forEach((R, k) => {
        const e = box.children[k]; if (!e) return;
        tv.copy(R.g.position); tv.y = R.top + 0.08; tv.project(cam);
        e.style.left = ((tv.x + 1) / 2 * 100) + '%'; e.style.top = ((1 - tv.y) / 2 * 100) + '%';
    });
}

// ─── 하이라이트(js/derby-highlight.js 가 고른 장면만 평소 연출 그대로) ───────────
// 장면마다 판을 새로 준비하고 재생 시계를 그 장면 시작으로 옮긴다(앞 사건은 도장·자막 없이 상태만). 장면 끝·처음은 어둡게,
// 마지막은 단상의 당첨 조명(전광판 없이) → 끝나면 경주 끝 화면(단상·조명)으로 돌아온다
let HL = null;   // { payload, scenes, k, t0, out, onEnd }
function beginShow(show, startAtMs) {
    endShow();
    SH = show; SH.startAt = startAtMs;
    runners.forEach(R => { SH.byIdx[R.i] = R; R.pf = 0; R.dg = null; });
    const mine = runners.find(R => R.mine);   // 내 동물(보는 사람마다): 순위 바뀜 카메라·목록 화살표·작은 화면
    SH.my = mine ? { i: mine.i, rk: -1, pend: -1, since: 0, chg: null, other: null, shown: -99 } : null;
    ensureStage(show.NL);
    stage.placeGate(show.start); paintSky(show.course.tint); stage.dirtMat.color.set(show.course.mud ? 0x8a6a4a : 0xffffff);
    placeMembrane(memStart, show.start + V.mem.startD); placeMembrane(memFin, C.FIN);
    memStart.userData.popAt = null;
    memStart.visible = memFin.visible = true; memStart.userData.u.vis.value = 1; memFin.userData.u.vis.value = V.mem.faint;
    ['throw', 'boost', 'skill'].forEach(iconOf);   // 머리 위 배지 그림(경주 중 멈칫하지 않게 미리)
    mode = 'show'; camShot('gateFront', true);
}
function hlDip(to, s) {   // 화면 전체 어둡게(to = 1) / 밝게(to = 0), s 초 동안
    const d = hud.dip;
    if (!s) { d.style.transition = 'none'; d.style.opacity = to; return; }
    d.style.transition = `opacity ${s}s`; d.style.opacity = to;
}
// 장면 시작 a(보이는 경주 초)까지 조용히 따라잡는다: 출발 연출 없이 경주로, 그 앞 사건은 상태만, '마지막 직선' 외침은 이미 지났으면 생략
function hlCatchUp(a, k) {
    enterRace(false);
    const pl = SH.pl, ev = SH.tl.events;
    while (SH.ek < ev.length && pl.evDisp[SH.ek] < a) react(ev[SH.ek++], false);
    SH.lastRd = a; SH.lastPos = a - V.callEvery + 0.4;   // 자리 중계는 장면 시작 0.4초 뒤 한 번
    readRace(TM.raceAt(pl, a));
    const ld = packD()[1];
    if (ld > SH.L - C.S * 0.75 && !C.isCurve(SH.start + ld)) SH.finCall = 1;
    SH.cutIdx = k % CYCLE.length; camShot(CYCLE[SH.cutIdx], true);
}
function hlScene(k, now) {
    const sc = HL.scenes[k];
    HL.k = k; HL.t0 = now; HL.out = false;
    beginShow(prepareShow(HL.payload), now);
    SH.hl = true; SH.done = true;   // 끝 알림(onFinish)은 진짜 경주에서만
    const pl = SH.pl;
    if (sc.kind === 'spot') SH.startAt = now - (pl.introS + pl.raceS + pl.dipS + heroAt() - sc.lead) * 1000;
    else {
        SH.startAt = now - (pl.introS + sc.a) * 1000;
        if (sc.a >= 1) hlCatchUp(sc.a, k);   // 0 이면 출발(문 열림·막 터짐)부터 평소대로
    }
    hlDip(1, 0);
    win().requestAnimationFrame(() => { if (HL && HL.k === k) hlDip(0, HL.dip); });
}
function hlTick(now) {
    const sc = HL.scenes[HL.k], t = (now - HL.t0) / 1000;
    if (!HL.out && t >= sc.len - HL.dip) { HL.out = true; hlDip(1, HL.dip); }
    if (t < sc.len) return;
    if (HL.k + 1 < HL.scenes.length) hlScene(HL.k + 1, now);
    else hlEnd(true);
}
// 끝(다 봤거나 그만 보기): 경주 끝 화면으로(늦게 들어온 탭과 같은 모습), 어둠에서 밝아진다
function hlEnd(done) {
    const h = HL; HL = null;
    const show = prepareShow(h.payload), now = performance.now();
    beginShow(show, now - (show.pl.totalS + 1) * 1000);
    SH.done = true;
    hlDip(1, 0);
    win().requestAnimationFrame(() => { if (!HL) hlDip(0, 0.4); });
    if (h.onEnd) try { h.onEnd(done); } catch (e) { console.error(e); }
}

// ─── 돌리기 ───────────────────────────────────────────
let rafId = 0, rafWin = window, ro = null;
function frame() {
    rafId = rafWin.requestAnimationFrame(frame);
    if (!renderer) return;
    const now = performance.now();   // 이 창의 시계(SH.startAt·하이라이트 기준과 같다). PiP 창의 그리기 시각은 기준점이 달라 쓰지 않는다
    const dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0;
    lastNow = now; clock += dt;
    const cpu0 = performance.now();
    fpsLog.frames++;
    if (now - fpsLog.since >= 1000) { fpsLog.fps = fpsLog.frames * 1000 / (now - fpsLog.since); fpsLog.frames = 0; fpsLog.since = now; }
    if (SH) SH.blur = 0;
    if (HL) hlTick(now);
    if (mode === 'show' && SH) {
        const D = (now - SH.startAt) / 1000;
        if (D < 0) {
            if (SH.phase !== 'pre') { SH.phase = 'pre'; hudReset(); camShot('gateFront', true); warmPlan(); }
            introBodies(0, 0.35);
            SH.D = 0; camera(dt, 0, null);
        } else showTick(D, dt);
        benchTick();
        meRing.visible = false;
    } else if (mode === 'lineup') lineupTick(dt);
    else { meRing.visible = false; if (CAM.shot !== 'lineup') camShot('lineup', true); camera(dt, 0, null); }
    if (stage) stage.tick(clock);
    if (crowd) crowd.tick(dt, clock, cam);
    dustTick(dt); fxTick(dt); hfTick(dt); confTick(dt); bubbleTick(dt); membraneTick(dt);
    renderer.info.reset();
    fpsLog.hid = cullBodies(cam, runners, bench);   // 화면 밖 몸은 이 그리기에서만 뺀다
    const blur = SH ? SH.blur : 0;
    if (blur > 0) { blurPass.damp = CAM.cut || !CAM.blurring ? 0 : blur; CAM.blurring = true; composer.render(); }
    else { CAM.blurring = false; renderer.render(scene, cam); }
    cullBodies(null, runners, bench);
    if (INS.a > 0 && mode === 'show' && SH && SH.phase === 'race') renderInset(); else INS.calls = 0;
    CAM.cut = false;
    fpsLog.cpu += performance.now() - cpu0; fpsLog.n++;
}

function resize() {
    if (!renderer || !container) return;
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    const pr = Math.min(devicePixelRatio || 1, DPR_CAP, Math.sqrt(2600000 / (w * h)));
    renderer.setPixelRatio(pr); renderer.setSize(w, h, false);
    composer.setPixelRatio(pr); composer.setSize(w, h);
    cam.aspect = w / h; cam.updateProjectionMatrix();
    INS.rect = null;
}

// ─── 공개 API ───────────────────────────────────────────
const Derby3D = {
    PLATE_COLORS,
    init(el0) {
        if (renderer) return;
        container = el0;
        renderer = new THREE.WebGLRenderer({ antialias: !MOBILE || devicePixelRatio < 2, powerPreference: 'high-performance' });
        renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.info.autoReset = false;   // 그림 호출 수는 한 장면(뒤처리 단계 포함) 전체로 센다 — debug()
        renderer.domElement.className = 'derby-canvas';
        renderer.domElement.setAttribute('aria-label', '데리스 경주 화면');
        container.appendChild(renderer.domElement);
        scene = new THREE.Scene();
        cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 900);
        paintSky = makeSky(scene); paintSky(C.COURSES[0].tint);
        scene.add(new THREE.HemisphereLight(0xfff2d8, 0x4a5a32, 2.4));
        sun = new THREE.DirectionalLight(0xfff0d0, 2.6); sun.castShadow = true; sun.shadow.mapSize.set(MOBILE ? 1024 : 2048, MOBILE ? 1024 : 2048);
        Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 120 }); sun.shadow.bias = -0.0004;
        scene.add(sun, sun.target);
        scene.fog = new THREE.Fog(0xd8e0c0, 70, 340);
        dustT = canTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,.9)'); r.addColorStop(0.45, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
        composer = new EffectComposer(renderer);
        composer.addPass(new RenderPass(scene, cam));
        blurPass = new AfterimagePass(0);   // 옆에서 나란히 따라갈 때 앞 장면을 조금 남긴다(산삼 blur)
        blurPass.compFsMaterial.fragmentShader = 'uniform float damp;uniform sampler2D tOld;uniform sampler2D tNew;varying vec2 vUv;void main(){gl_FragColor=mix(texture2D(tNew,vUv),texture2D(tOld,vUv),damp);}';
        blurPass.compFsMaterial.needsUpdate = true;
        composer.addPass(blurPass); composer.addPass(new OutputPass());
        buildFocusFx(); buildBubbles(); buildSpot();
        memStart = makeMembrane(); memFin = makeMembrane();
        meRing = new THREE.Mesh(new THREE.RingGeometry(V.lineup.ring[0], V.lineup.ring[1], 40), new THREE.MeshBasicMaterial({ color: 0xffd75a, side: THREE.DoubleSide })); meRing.rotation.x = -Math.PI / 2; meRing.visible = false; scene.add(meRing);
        buildHud(container);
        ensureStage(6);
        resize();
        ro = new ResizeObserver(resize); ro.observe(container);
        loadAssets();
        rafId = rafWin.requestAnimationFrame(frame);
    },
    // 화면 칸을 다른 창(PiP 작은 창)으로 옮겼거나 되돌린 뒤: 그리기 반복·크기 감시를 칸이 지금 있는 창으로 다시 건다
    rehost() {
        if (!renderer) return;
        if (rafId) rafWin.cancelAnimationFrame(rafId);
        rafWin = win(); rafId = rafWin.requestAnimationFrame(frame);
        if (ro) ro.disconnect();
        ro = new (rafWin.ResizeObserver || ResizeObserver)(resize); ro.observe(container);
        resize();
    },
    resize() { resize(); },
    // 점검용: 내 동물 작은 화면 끄기·켜기(성능 비교)
    setInset(v) { INS.off = !v; },
    // 대기 화면 — players: [{id|owner, creature, colorIdx, dim}] (서버 preview.players)
    showLineup(players) {
        endShow(); mode = 'lineup';
        paintSky(C.COURSES[0].tint); if (stage) stage.dirtMat.color.set(0xffffff);
        const list = (players || []).slice(0, C.MAX_PLAYERS).map((p, k) => ({ i: p.idx != null ? p.idx : k, owner: p.owner || p.id, creature: p.creature, colorIdx: p.colorIdx != null ? p.colorIdx : k, dim: p.dim }));
        return setRunners(list);
    },
    // 경주 — startAtMs = 인트로 시작(performance.now 기준). 이미 지났으면 그 시각부터(늦은 탭·다시 보기)
    playReveal(payload, startAtMs) {
        const list = (payload.players || []).map((p, k) => ({ i: p.idx != null ? p.idx : k, gate: p.gate != null ? p.gate : (p.idx != null ? p.idx : k), owner: p.owner || p.id, creature: p.creature, colorIdx: p.colorIdx != null ? p.colorIdx : k, pickers: p.pickers || null }));
        const benchList = (payload.bench || []).map(b => ({ gate: b.gate, owner: b.owner || b.id, creature: b.creature, colorIdx: b.colorIdx != null ? b.colorIdx : b.gate }));
        const show = prepareShow(payload);
        show.gMax = Math.max(0, ...list.map(p => p.gate));
        if (HL) { HL = null; hlDip(1, 0); }   // 하이라이트 중 새 판·다시 보기 — 바로 끊는다(동물 준비되는 동안 어둡게)
        return setRunners(list, benchList).then(ok => {
            if (!ok) return false;
            beginShow(show, startAtMs);
            return true;
        });
    },
    // 하이라이트 — hl = DerbyHighlight.pick(payload). onEnd(done) = 다 봤으면 true, 그만 보기·끊김이면 부르지 않거나 false
    playHighlight(payload, hl, onEnd) {
        return Derby3D.playReveal(payload, performance.now()).then(ok => {
            if (!ok) return false;
            HL = { payload, scenes: hl.scenes.concat(hl.spot ? [hl.spot] : []), dip: hl.dip || 0.3, k: 0, onEnd };
            hlScene(0, performance.now());
            return true;
        });
    },
    stopHighlight() { if (HL) hlEnd(false); },
    stop() { HL = null; endShow(); bench.forEach(R => { R.g.visible = false; }); mode = runners.length ? 'lineup' : 'empty'; camShot('lineup', true); },
    setMe(name) { me = name || ''; markMe(); },
    setMyPick(creature) { myPick = creature || ''; markMe(); },   // 대기 줄에서 내 동물 표시(고르기는 비밀이라 나만 안다)
    onFinish(cb) { finishCb = cb; },
    isRacing() { return mode === 'show' && !!SH && !HL && (performance.now() - SH.startAt) / 1000 < SH.pl.totalS; },
    totalMs(payload) { return TM.plan(payload).totalMs; },
    // 점검용: 지금 판을 보이는 시각 s 로 옮긴다(재생 시계 = 벽시계라 시작 시각만 바꾼다)
    seek(s) { if (SH) SH.startAt = performance.now() - s * 1000; },
    // 점검용(AutoTest·영상 확인): 지금 카메라에서 동물마다 화면 위치(가운데 기준 ±1, 화면 앞이면 v=1)·바위 위치 — 사건이 화면에 있었는지 프레임마다 센다
    probe() {
        if (!SH || !cam) return null;
        cam.updateMatrixWorld();
        const scr = {};
        for (const R of runners) {   // [x, y, 화면 앞이면 1, 키(화면 높이 비율)]
            tv.copy(R.g.position).project(cam); const y0 = tv.y; tv.copy(R.g.position); tv.y += R.top; tv.project(cam); const hh = (tv.y - y0) / 2;
            tv.copy(R.g.position); tv.y += R.top * 0.5; tv.project(cam); scr[R.i] = [+tv.x.toFixed(3), +tv.y.toFixed(3), tv.z < 1 ? 1 : 0, +hh.toFixed(3)];
        }
        let rock = null; if (SH.rockM && SH.rockM.visible) { tv.copy(SH.rockM.position); tv.project(cam); rock = [+tv.x.toFixed(3), +tv.y.toFixed(3), tv.z < 1 ? 1 : 0]; }
        const peb = []; for (const [b, m] of SH.pebM) if (m.visible) { tv.copy(m.position); tv.project(cam); peb.push([+tv.x.toFixed(3), +tv.y.toFixed(3), tv.z < 1 ? 1 : 0, b.q]); }
        const q = cam.quaternion, p = cam.position;
        return { D: SH.D, phase: SH.phase, shot: CAM.shot, who: CAM.whoSet.slice(), scr, rock, peb, ff: hud.ff.classList.contains('on'), inset: INS.a > 0.5, focus: !!SH.focusR, cut: hud.cut.classList.contains('on'),
            cam: [p.x, p.y, p.z, q.x, q.y, q.z, q.w, cam.fov], clk: clock,
            lag: [+CAM.pos.distanceTo(CS.p).toFixed(2), +(tv2.subVectors(CAM.look, CAM.pos).normalize().angleTo(CS.dir) * 180 / Math.PI).toFixed(1)] };
    },
    debug() {
        return {
            mode, fps: fpsLog.fps, runners: runners.length, phase: SH ? SH.phase : null, hl: HL ? { k: HL.k, n: HL.scenes.length, kind: HL.scenes[HL.k].kind } : null, D: SH ? SH.D : null, shot: CAM.shot, hero: SH ? !!SH.heroOn : false, dark: dark ? [dark.visible, dark.material.uniforms.a.value] : null,
            calls: renderer ? renderer.info.render.calls : 0, insetCalls: INS.calls, inset: INS.show, insetLayout: INS.layout, my: SH && SH.my ? { i: SH.my.i, rk: SH.my.rk, chg: SH.my.chg } : null, ev: CAM.ev ? { a: CAM.ev.a, b: CAM.ev.b, who: CAM.whoSet.slice() } : null, triangles: renderer ? renderer.info.render.triangles : 0, cpu: fpsLog.cpu, frames: fpsLog.n, hid: fpsLog.hid, vig: crowd ? crowd.stats() : null,
            plan: SH ? { introS: SH.pl.introS, raceS: SH.pl.raceS, dipS: SH.pl.dipS, podiumS: SH.pl.podiumS, totalS: SH.pl.totalS, focus: SH.pl.focus, cuts: SH.pl.cuts, evDisp: SH.pl.evDisp, events: SH.tl.events, shots: SH.pl.shots, passes: SH.pl.passes, evMute: SH.pl.evMute } : null
        };
    }
};
window.Derby3D = Derby3D;
window.dispatchEvent(new Event('derby3d-ready'));
