// 데리스(derby) 3D 화면 — ES 모듈. 산삼 경주 대회(아티팩트)의 중계 연출을 그대로 옮기고 몸만 데구리 3D 동물로 바꿨다.
// 서버가 계산한 타임라인(derby:reveal)을 재생만 한다. 느린 화면(큰 기술 컷인)은 js/derby-timing.js 의 표를 벽시계로 읽어 모든 사람이 같은 순간을 본다.
// 데리스는 화면 자막 금지 규칙의 예외(사용자 2026-12-14): 산삼의 실황 자막·도장·컷인 이름을 쓴다 — 글자는 사전(js/derby-text.js derby.*, 이 방 게임에만 있는 것은 derby.room.*).
// 몸·움직임·카메라는 데구리 단독판(/derby)에서 다듬은 것을 그대로 가져왔다. 이 방 게임에만 있는 것: 내 동물 표시(이름표·순위 목록·작은 화면), 안 고른 동물(출발문에 앉아 있다),
// 고른 사람 목록, 출발 전 몸 풀기, 돌멩이, 단거리 재경기, 하이라이트, 작은 창(PiP) — 단독판을 다시 가져올 때 남긴다.
// 공정성: 결과에 닿는 값은 전부 타임라인에서 읽는다. 그림 쪽 흔들림은 고정 시드 해시만 쓴다(난수 함수 안 씀).
// js/derby.js(일반 스크립트)는 window.Derby3D 로만 부른다 — 준비되면 'derby3d-ready' 이벤트.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';   // 동물·장비 GLB 는 meshopt 압축(tools/deguri3d/crew/optimize.mjs)
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { AfterimagePass } from 'three/addons/postprocessing/AfterimagePass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createCharacter, freeBody } from './derby-character.js';
import { makeFace } from './derby-face.js';
import { makeMotion, STRIDE, TRIP_S, TUMBLE_S, KNOCK_S, STUMBLE_S, DIZZY_S, TAUNT_S, JUMP_IN, JUMP_OUT } from './derby-motion.js';
import { PACK, SWAY, makeBody, makePack, makeJiggle } from './derby-jiggle.js';
import { buildStage, makeSky, canTex, itemMesh, disposeTree, seeded, PODIUM } from './derby-3d-world.js';
import { makeCrowd, cullBodies } from './derby-3d-crowd.js';
import { buildXmas } from './derby-3d-xmas.js';

const C = window.DerbyCourse, TM = window.DerbyTiming;
const tr = (key, params) => window.DeguriI18n.t(key, params);
// 모델·옷 그림(tools/deguri3d/crew 에서 만든다). 페이지 주소가 /deris 라 절대 경로. 같은 이름으로 바꾸면 ASSET_VER 를 올린다
const CREW = '/assets/derby/', ASSET_VER = '20261220a';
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
    // 몸 풀기(출발 전 — 사용자 2026-12-14 "시작 전에 준비 모션"): 동물은 문 앞 lineD m 에 서 있다가 한 마리씩 outD m 까지 나와 perf 초 동안 몸을 풀고, 마지막에 문 안(stallD)으로 돌아간다(step·back 초, turn = 돌아서는 초).
    // 다음 동물은 gapMax 초 이하 간격, close = 다 들어간 뒤 문이 닫히는 초
    warm: { lineD: 1.2, outD: 2.8, perf: 1.7, step: 0.4, back: 0.5, turn: 0.3, gapMax: 0.6, close: 0.3 },
    // 3·2·1 웅크림: 도움닫기 움츠림(뜀 자세의 뜨기 전)을 w 만큼 겹치고 몸을 low 만큼 더 납작하게, 3 이 뜨고 in 초 안에. 발은 땅에 붙어 있다
    crouch: { at: -0.55, w: 1, low: 0.05, in: 0.4 },
    // 넘어짐·휘청의 원인 돌멩이: 사건 때 그 동물 앞발 자리(코끝에서 ahead m 뒤)에 pre 초 전부터 post 초 뒤까지 있다. 넘어짐은 부딪힌 돌이 kick m 앞으로 구른다(kickT 초)
    peb: { pre: 1.6, post: 2.4, ahead: -0.12, r: 0.2, kick: 1.5, kickT: 0.6 },
    // 순위 목록 ▲▼: 내 동물의 바뀐 순위가 settle(경주 초) 그대로면 chip 초 동안
    mine: { settle: 0.3, chip: 1.4 },
    // 내 동물 작은 화면(PC): 오른쪽 위. 큰 화면에 내 동물이 잘 안 보일 때만. minW = 이보다 좁은 칸엔 없음, back = 동물 뒤 m, side = 옆으로 m, ahead = 바라보는 곳(동물 앞 m).
    // well = 큰 화면에서 이 키(칸 높이 비율) 이상이면 잘 보이는 것, settle·settleOff = 켜기·끄기 전 기다리는 초, hold = 켜진 뒤 적어도 이만큼, fade = 켜고 끄는 초
    inset: { minW: 640, back: 3.6, side: 1.8, y: 2.5, ahead: 1.8, lookY: 0.35, fov: 44, well: 0.09, settle: 0.25, settleOff: 0.25, hold: 1.0, fade: 0.3 },
    burst: { ahead: 5.5, side: 20, y: 0.5, lookY: 0.5, fov: 42, pad: 1, hold: 1.8, pack: 2.4 },
    // 막: 출발 막은 문 앞 startD m, 높이 h. 결승 막은 평소 엷게(faint), 당첨 자리 동물이 결승 nearM m 앞에 오면 진하게
    mem: { startD: 0.3, h: 1.5, faint: 0.3, nearM: 50 },
    pop: { n: 90, v: [4, 8], life: 2.6, fall: 3.2 },
    // 피하기: off = 옆으로 비키는 최대 m(그쪽 이웃 동물과 몸이 겹치지 않을 만큼만 — min 까지 줄인다), t = 전체 경주 초(솔방울이 닿기 t×out 초 전에 비키기 시작해 닿는 순간 가장 멀리),
    // out = 비키는 데 쓰는 비율(t 중), ghosts = 잔상을 남기는 때(t 비율), life = 잔상 초
    dodge: { off: 0.7, min: 0.35, out: 0.28, t: 0.55, ghosts: [0, 0.06, 0.12, 0.2], life: 0.5 },
    // 잔상(크레이지 아케이드 '쉐도우'): 몸을 그 순간 화면에서 본 실루엣으로 찍은 판(번호판 색 + 흰 테). n = 판 수(4×4 한 장에 px 칸씩), r = 찍는 반경(몸 키 비율),
    // gap = 부스터 동안 잔상 간격 초(처음 burst[0] 초는 burst[1]), life = 사라지는 초, a = 진하기, lunge = 부스터를 쓰는 순간 앞으로 튀어 나가는 [m, 오르는 초, 돌아오는 초]
    ghost: { n: 16, px: 256, r: 0.8, gap: 0.07, burst: [0.3, 0.04], life: 0.4, a: 0.6, lunge: [0.22, 0.1, 0.5] },
    wind: { rate: 20, len: [0.8, 1.5], life: 0.22, h: [0.45, 1.1], side: 0.35, follow: 0.85 },
    // 바위: 반지름은 서버 값(boulder 사건 r, 없으면 r). 바위 화면은 사건 화면(plan.shots rock)이 맡는다
    // 맞아 나가떨어지는 동물을 가리는 동안만 바위가 see 만큼 비친다(fade = 따라가는 초)
    rock: { r: 0.9, puff: 0.6, see: 0.16, fade: 0.05 },
    // 카메라 앞을 가리는 동물(담는 동물 아님): 화면 높이의 big[0]~big[1] 배로 커질수록, 또는 담는 동물 앞을 가로막을수록 see 까지 사라진다. t = 다 바뀌는 초
    veil: { big: [0.36, 0.5], see: 0, t: 0.2 },
    blur: {} /* 화면별 잔상 — 땅·난간이 빨리 지나가 겹쳐 보여 껐다(2026-12-21) */, callTo: 0.95, callEvery: 4.2,
    final: { span: 7, pack: 7, depthK: 0.12 },
    // 단상: zoom = [앞 m, 높이, 바라보는 높이, 시작 초, 걸리는 초]. spot = 4등 아래 당첨 자리 [단 앞 m, 2등 바깥쪽 옆 m] — 1~3등을 가리지 않게, wide = 그때 카메라 [더 뒤로 m, 옆으로 m]. glow = 당첨 동물 조명 세기[단상, 확정 뒤 더하는 만큼]. board = 전광판이 나오면 단상을 옆(PC)·아래(폰)로 미는 비율
    // hero = 확정 뒤 당첨 동물 가까이: [앞 m, 높이, 바라보는 높이(몸 비율), 다가가는 초], dark = 나머지 어둡게
    podium: { cam: [6.6, 1.85, 0, 34], rest: [1.6, 0.9, 0.8], zoom: [2.7, 1.45, 0.5, 0.2, 2.4], rowA: 0.5, popAt: 0.55, spot: [0.9, 1.95], wide: [2.7, 0.5], glow: [0.2, 0.25], board: { pc: [0.24, 0], phone: [0, -0.22] }, hero: [3.6, 1.2, 0.5, 0.9], dark: 0.62 },
    heads: { life: 1.1 },   // 머리 위 아이템·기술 그림 배지 초
    who: { fit: 8.6, max: 8, turn: 1.8 },   // 순위 목록의 고른 사람(whoPages): 한 번에 보일 글자 수(한글 1·영문 0.6 — .drs-chips .tx 너비), 이름 최대 글자, 다음 사람으로 바뀌는 초
    tag: { y: 0.08, bob: 0.05, h: 0.032, me: 1.25, t: 0.32, max: 6 },   // 머리 위 이름표(아래끝 기준): 머리 끝 위 y m, 머리가 bob m 넘게 솟으면 따라 오른다, 화면 높이 h(내 동물은 me 배), t = 이 화각(세로 반각 탄젠트)보다 좁아지면 같은 크기로, 이름 max 글자
    // 불붙은 솔방울(메테오): meteor = 크기(던지는 동물 키 비율), grow = 머리 위에서 쑥 커지는 초, arc = 포물선 높이 m, after = 빗나감·피함 뒤 땅에 떨어지는 초,
    // miss·pass = 빗나감·피함 때 맞을 동물 너머 떨어지는 거리 m, trail = 불꼬리 알 수/초, hit = 맞은 자리 [빛 크기, 흙 크기](맞은 동물 몸 너비 안쪽)
    item: { reach: 0.6, wind: 0.55, fly: 0.45, boostT: 1.8, meteor: 0.75, grow: 0.28, arc: 1.3, after: 0.7, miss: 0.9, pass: 1.6, trail: 70, hit: [0.85, 0.4] },
    // 거북이 밟기(그림만 — 사용자 2026-12-15): 뛰어넘기(leap) 때 바로 앞(near m·줄 차 lane m 안 — 시뮬 막힘과 같은 폭)에 있던 거북이를 win 초 안에 같은 줄 폭 안에서 앞지르는 순간 밟는다.
    // 거북이 = 등껍질 속으로 [넣는 초, 숨는 초, 나오는 초], spin = 숨는 동안 도는 바퀴. 밟는 쪽 = press 초 동안 등(shell = 거북이 키 비율)으로 내려(max m 까지만)·옆으로 pull 만큼 당겨 딛고,
    // popT 초 동안 pop m 더 튄다. fx = [흙 크기, 별 크기]
    stomp: { near: 3, win: 0.8, lane: 0.75, tuck: [0.12, 1.1, 0.25], spin: 1, press: 0.12, shell: 0.7, max: 0.6, pull: 0.8, popT: 0.3, pop: 0.2, fx: [0.6, 0.45] },
    // 뛰어넘기(leap) 이유 보이기(그림만 — 사용자 2026-12-15 '앞에 아무도 없는데 뛴다'): 뛰는 순간 바로 앞(near m·줄 차 lane m 안 — 시뮬 막힘 폭, 거북이 밟기와 같은 판정)에 있던 동물을
    // 떠 있는 동안 앞지르면 그 동물 줄 쪽으로 pull 만큼 붙어 위로 넘는다. 그런 동물이 없으면 높이를 low 배로 낮춰 '깡충 가속'처럼(자막도 derby.cast.leapHop)
    leap: { near: 3.2, lane: 0.8, pull: 0.7, low: 0.3 },
    spurt: 0.22, phase: [0.3, 0.68],
    skipFx: 1.5,          // 이보다 오래 지난 사건은 도장·번쩍임 없이 상태만(늦은 탭이 따라붙을 때)
    castHold: 4.2,        // 자막이 남는 초
    // 결승선 앞쪽 높은 대각선: 안쪽 잔디(바깥은 관중석 지붕)에서 결승선과 그 위 막을 비스듬히 내려다본다(막이 옆으로 납작해지지 않게). pos = [결승선에서 앞 m, 레인 m(음수 = 안쪽), 높이]
    // shortM = 단거리는 선두가 결승 이만큼(m) 앞에서부터 이 화면(더 일찍 끊으면 1초 넘게 빈 결승선만 보인다), hold = 마지막 동물이 들어온 뒤 이 초만큼 그대로
    // 2026-12-14 사용자 "카메라가 너무 아래 있다": 높이 9 m(약 30° 내려다봄)
    finCam: { pos: [9, -7, 8.5], look: [0, 1.5, -0.5], fov: 44, shortM: 17, hold: 1.6 },
    // 사건 화면(js/derby-timing.js plan.shots): 담을 동물(+ 바위)을 바깥에서 앞쪽으로 yaw° 비스듬히 본다.
    // box = 담을 것이 들어갈 화면 틀(가로·세로 ±, 남은 자리 가운데 기준 — clear 만큼 줄인다)
    // clear = 경주 중 그림이 비켜 줄 자리 [왼쪽 순위 목록 폭, 아래 자막 높이](칸 너비·높이 비율, css/derby.css .drs-chips·.drs-cast 와 맞춘다) — PC·폰(세로 칸)
    // yawTall = 폰 세로 칸: 더 앞에서 뒤를 보게(주로가 화면 위아래로 놓여 동물이 덜 작아진다)
    // nearLead = 그동안 다음 사건 동물은 이 초 전에야 담는다(맞은 동물을 먼저 본다), back = 나가떨어지는 몸이 뒤로 밀려 그려지는 만큼 화면 가운데도 뒤로(몸 키 비율)
    // drop = 담을 동물을 화면 가운데보다 위로(화면 반 높이 비율, 음수 = 아래로)
    ev: { nearLead: 0.65, back: 0.6, box: [0.8, 0.72], clear: { pc: [0.15, 0.07], tall: [0.15, 0.1], row: [28, 0.039, 5.4] } },   // row = PC 순위 목록 한 줄 [최소 px, 최대 칸 너비 비율, 목록 폭 ÷ 줄 높이] — 좁은 칸에선 목록이 그만큼 넓어진다
    // 경주 중 카메라 각도(사용자 2026-12-21 '달리는 느낌이 안 든다' → 2026-12-22 '옆에서 보여주는 거 오래 보여줄 필요 없다'): 한 컷은 한 각도, 바꿀 때는 컷으로만. 고르는 곳은 camPlan.
    // side = 바깥 난간 너머(레인 = 주로 폭 + out m)에서 나란히, 짧은 컷만. 나머지는 주로 위 — 담을 동물 맨 앞(뒤)에서 r m, az° = 달리는 방향에서 바깥쪽으로 돈 각(0 = 정면 앞, 180 = 바로 뒤).
    // 넷 다 무리 바깥쪽에 있어 어느 각도든 왼쪽 → 오른쪽으로 달린다. azTall·yawTall = 폰 세로 칸, y = 높이, fov = 세로 ° [가장 좁게, 가장 넓게]
    // 2026-12-22 사용자 '카메라가 너무 낮다'·'앞에서 볼 땐 더 뒤로 빼서 멀리': 넷 다 올리고 앞 화면(face·slant)은 8 m 남짓 뒤로 — 앞 동물이 화면을 막지 않게
    ang: {
        side: { out: 4.2, y: 3.2, yaw: 14, yawTall: 30, fov: [21, 44], near: 18, drop: 0.12 },
        face: { az: 16, r: 8.5, y: 3.2, fov: [40, 62], drop: -0.1 },
        slant: { az: 42, azTall: 28, r: 8, y: 3.2, fov: [36, 60], drop: -0.1 },
        chase: { az: 164, r: 4.5, y: 2.8, fov: [44, 64], drop: -0.15 }
    },
    // 컷 나누기(보이는 초): min = 한 컷 최소, side = 옆 화면 최대, every = 사건 없는 동안 한 컷 길이쯤, pack = 사건 없는 동안 담는 무리 길이 m, long·front = 사건을 뒤에서 쫓기로·앞에서 담을 수 있는 앞뒤 길이 m, see = 사건 뒤 적어도 이만큼은 그 동물을 본다, zoom = 화각이 바뀌는 가장 빠른 정도(반각 탄젠트/초 — 급한 줌 금지),
    // 순서대로 먼저 볼 각도: run = 평소, 나머지는 사건 종류(plan.shots kind — 없으면 etc)
    // mine = 내 동물 작은 화면이 없는 칸(폰·작은 창)에서 내 동물을 같이 담는 거리: 담을 동물 맨 앞·맨 뒤에서 [이 m 안이면 넣고, 넣은 뒤로는 이 m 까지, 그때 화각을 더 넓힐 수 있는 배수, 출발 뒤 위에서 볼 때 화면 가운데에서 떨어질 수 있는 m]
    cam: {
        mine: [15, 17, 1.25, 2.2],
        min: 1.9, side: 3.1, every: 3.3, pack: 7, long: 5, front: 25, see: 0.8, zoom: 0.2,
        run: ['chase', 'side', 'face', 'slant'],
        of: { throw: ['chase', 'side', 'slant', 'face'], boulder: ['slant', 'face', 'side'], boost: ['chase', 'face', 'slant'], leap: ['chase', 'slant', 'side'], lead: ['chase', 'slant', 'side'], pass: ['chase', 'slant', 'side'], etc: ['slant', 'face', 'side', 'chase'] }
    },
    high: [-6, -5.8, 5.2],   // 출발 뒤 위에서 무리: 무리 가운데에서 [앞 m, 레인 m, 높이] — 안쪽 난간 너머에서 관중석을 뒤에 두고
    // 옆바람 줄(그림만): 달리는 동물마다 n 줄이 몸 옆 공중에 남아 뒤로 스친다. rate = 줄마다 초당 횟수, from = 이 빠르기(보이는 m/s)부터 짙어짐, len·th = 길이·굵기 m, h = 몸 키 비율, near = 카메라에서 이 m 안이면 가늘어져 사라짐(화면을 가로막지 않게)
    air: { n: 3, rate: 1.7, from: [4.5, 7.5], len: 1.8, th: 0.03, h: [0.2, 1.05], side: 0.5, a: 0.7, near: [2.5, 5] }
};
const MOBILE = matchMedia('(pointer: coarse)').matches || innerWidth <= 760;
const DPR_CAP = MOBILE ? 1.5 : 2;
const TAU = Math.PI * 2;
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
let boxW = 1, boxH = 1;      // 칸 크기 px(resize 가 적는다) — 장면마다 clientWidth 를 읽으면 HUD 를 쓴 직후라 그때마다 자리를 다시 계산한다
let stage = null, stageNL = 0, paintSky = null, sun = null;
let assets = null;
const speciesFiles = new Map();
let runners = [], bench = [];   // bench = 안 고른 동물(출발문 칸에 앉아 있다, 순위 없음)
let mode = 'empty';          // empty | lineup | show
let SH = null;               // 지금 재생하는 판
let me = null, myPick = null;   // 보는 사람 이름(인게임)·대기 줄에서 내가 고른 동물
let buildToken = 0, revealTok = 0, finishCb = null, finaleCb = null, eventCb = null, startCb = null, startLead = 0;
const emitCue = (type, i) => { if (eventCb) try { eventCb({ type, i }); } catch (err) { console.error(err); } };   // 화면 연출 소리 알림(js/derby.js) — count·battle·pass·cutin·fall(몸이 땅에 닿음)·podium·pop·judge·row·kak·hero
let lastNow = 0, clock = 0;
const fpsLog = { frames: 0, since: 0, fps: 0, cpu: 0, n: 0 };   // cpu·n = 한 프레임 갱신+그리기(CPU) ms 누적 — debug()
const hud = {};
let crowd = null, crowdKey = '';

function loader() { return loader.l || (loader.l = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)); }
function loadAssets() {
    if (assets) return assets;
    const ld = p => loader().loadAsync(CREW + p + '?v=' + ASSET_VER);
    assets = Promise.all([fetch(CREW + 'catalog.json?v=' + ASSET_VER).then(r => r.json()), ld('gear/hat.glb'), ld('gear/bow.glb')])
        .then(([cat, hat, bow]) => ({ animals: cat.animals, hat, bow }));
    return assets;
}
function loadSpecies(id) {
    if (!speciesFiles.has(id)) speciesFiles.set(id, loader().loadAsync(CREW + 'models/' + id + '.glb?v=' + ASSET_VER));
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
// 효과 재질 한 벌씩은 늘 장면에 둔다(안 보임): 효과가 끝나며 재질을 다 버리면 셰이더까지 지워져, 맞음·빛·흙이 날 때마다 새로 만드느라 멈칫한다
function keepFx() { for (const m of [new THREE.Mesh(hquad, hq('star', {})), new THREE.Mesh(hquad, hq('core', {})), hsolid(FXG.ring, 0, true)]) { m.visible = false; scene.add(m); } }
const hpop = k => Math.sin(Math.min(1, k) * Math.PI);
HF.hit = (at, s = 1.6) => {   // 맞음: 네 갈래 빛·퍼지는 둥근 빛·만화 별·고리·튀는 부스러기
    let m = new THREE.Mesh(hquad, hq('star', { c1: HC.cream, c2: HC.orange, shape: 2, soft: 0.15, a: 1 })); m.position.copy(at); m.scale.setScalar(0.2 * s);
    hadd(m, 0.16, (k, o) => { o.material.uniforms.shape.value = 0.4 + 1.6 * (1 - k); o.material.uniforms.a.value = 1 - k; o.scale.setScalar(0.2 * s * (1 + 0.5 * k)); });
    m = new THREE.Mesh(hquad, hq('core', { c1: HC.cream, c2: HC.orange, grow: 0.15, a: 1, seed: R01() * 6 })); m.position.copy(at); m.scale.setScalar(0.42 * s);
    hadd(m, 0.24, (k, o) => { o.material.uniforms.grow.value = 0.15 + 0.85 * k; o.material.uniforms.a.value = 1 - k * k; });
    m = hsolid(FXG.star, HC.gold); m.position.copy(at); const roll = R01() * 6; hadd(m, 0.2, (k, o) => { o.scale.setScalar(0.15 * s * hpop(k * 1.3)); o.rotateZ(roll); });
    m = hsolid(FXG.ring, HC.gold); m.position.copy(at); hadd(m, 0.26, (k, o) => { o.scale.setScalar(0.18 * s + 0.3 * s * k); o.material.opacity = 0.85 * (1 - k); });
    for (let i = 0, n = Math.round(4 * s); i < n; i++) {
        const c = hsolid(FXG.chunk[i % 3], i % 2 ? HC.cream : HC.gold); c.material.depthTest = true; c.material.depthWrite = false; c.position.copy(at);   // 튀는 부스러기는 다른 동물 몸에 가려지게(사용자 2026-12-15)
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
// 발 불꽃: bx·bz = 뒤로 튀는 속도, fx·fz = 몸을 따라가는 속도(달리는 동안 — 불꼬리가 뒤 동물 몸까지 길게 늘어지지 않게).
// 다른 동물 몸에 가려지게 깊이 검사를 켠다(사용자 2026-12-15 — 앞 동물 위로 불꽃 줄기가 덮였다)
HF.flame = (p, bx, bz, fx = 0, fz = 0) => {
    const c = hsolid(FXG.puff[Math.floor(R01() * 3)], HC.yellow); c.material.depthTest = true; c.material.depthWrite = false; c.position.set(p.x + (R01() - 0.5) * 0.06, p.y + 0.04, p.z + (R01() - 0.5) * 0.06);
    const v = new THREE.Vector3(bx * (0.7 + R01() * 0.5) + (R01() - 0.5) * 0.3 + fx, 0.3 + R01() * 0.45, bz * (0.7 + R01() * 0.5) + (R01() - 0.5) * 0.3 + fz), sz = 0.075 + R01() * 0.04, col = new THREE.Color();
    c.quaternion.setFromUnitVectors(UPV, v.clone().normalize());
    hadd(c, 0.24 + R01() * 0.08, (k, o, dt) => {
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
// 옆바람 줄(V.air): 경주 시각만 보고 자리를 정한다(난수·누적 없음 — 되감아도 같다). 모두 인스턴스 하나 = 그림 호출 1번
let air = null;
function buildAir() {
    air = new THREE.InstancedMesh(windG, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: V.air.a, depthWrite: false }), C.MAX_PLAYERS * V.air.n);
    air.frustumCulled = false; air.visible = false; scene.add(air);
}
const airM = new THREE.Matrix4(), airQ = new THREE.Quaternion(), airS = new THREE.Vector3();
function airTick(rt, rate) {
    const A = V.air; let n = 0;
    for (const R of runners) {
        const r = RS.run[R.i], w = r.st === 'run' && !r.fin ? clamp((r.v * rate - A.from[0]) / (A.from[1] - A.from[0])) * R.veil : 0;   // 가려서 지운 동물(nearFade)은 바람 줄도 같이 사라진다
        if (!w) continue;
        for (let k = 0; k < A.n; k++) {
            const u = rt * A.rate + hash(R.i * 7 + k) + k / A.n, c = Math.floor(u), f = u - c, q = c * 13 + R.i * 7 + k, e = Math.sin(Math.PI * f) * w;
            const o = C.path(SH.start + bodyD(R, r.d) - R.hl * 0.3 - A.len / 2 - f * r.v / A.rate * 0.5, r.lane + (hash(q) - 0.5) * 2 * A.side, P4);   // 얼굴을 긋지 않게 등 뒤에서 나타나 몸이 가는 거리 절반만큼 뒤로 흐른다
            tv.set(o.x, r.y + R.top * (A.h[0] + hash(q + 5) * (A.h[1] - A.h[0])), o.z); const th = A.th * e * clamp((tv.distanceTo(cam.position) - A.near[0]) / (A.near[1] - A.near[0]));
            airS.set(th, th, A.len * e);
            air.setMatrixAt(n++, airM.compose(tv, airQ.setFromAxisAngle(UPV, Math.atan2(o.tx, o.tz)), airS));
        }
    }
    air.count = n; air.visible = n > 0; air.instanceMatrix.needsUpdate = true;
}
HF.glow = (p, s = 0.35, c = HC.orange) => { const m = new THREE.Mesh(hquad, hq('core', { c1: HC.yellow, c2: c, grow: 0.15, a: 0.9, seed: R01() * 6 })); m.position.copy(p); m.scale.setScalar(s); m.material.blending = THREE.AdditiveBlending; hadd(m, 0.2, (k, o) => { o.material.uniforms.grow.value = 0.15 + 0.85 * k; o.material.uniforms.a.value = 0.9 * (1 - k); }); };
function hfTick(dt) {
    for (let i = HF.live.length - 1; i >= 0; i--) {
        const e = HF.live[i]; e.t += dt; const k = Math.min(1, e.t / e.life);
        if (e.face) e.obj.lookAt(cam.position);
        e.upd(k, e.obj, dt);
        if (k >= 1) { scene.remove(e.obj); e.obj.material.dispose(); HF.live.splice(i, 1); }
    }
}
const jetG = [[0.11, 0.55, 0xff5a14, 0.85], [0.065, 0.36, 0xffe14a, 1]].map(([r, h, c, a]) => { const g = new THREE.ConeGeometry(r, h, 8, 1, true); g.translate(0, h / 2, 0); return { g, m: new THREE.MeshBasicMaterial({ color: lin(c), transparent: true, opacity: a, side: THREE.DoubleSide, depthWrite: false }) }; });
function jet() { const g = new THREE.Group(); for (const j of jetG) { const m = new THREE.Mesh(j.g, j.m); m.renderOrder = 9; g.add(m); } g.visible = false; scene.add(g); return g; }
// 낱장(먼지·폭죽 종이·불똥)은 하나하나 메시로 두지 않고 종류마다 인스턴스 하나로 그린다(그리기 1번, 낱장마다 재질을 새로 만드느라 멈칫하지 않는다).
// 낱장 = 장면에 넣지 않은 Object3D + userData.c 색·userData.a 진하기. 겹치는 차례가 따로 그릴 때와 같게 먼 것부터 줄 세운다
const SHEET_N = 512, camZ = new THREE.Vector3();
function makeSheet(geo, mat, order = 0) {
    geo.setAttribute('color', new THREE.InstancedBufferAttribute(new Float32Array(SHEET_N * 4), 4));
    const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ transparent: true, vertexColors: true, forceSinglePass: true, ...mat }), SHEET_N);
    m.frustumCulled = false; m.boundingSphere = new THREE.Sphere(); m.renderOrder = order; m.visible = false; scene.add(m); return m;
}
function drawSheet(m, list, face) {   // face = 늘 카메라를 본다(먼지)
    const n = Math.min(list.length, SHEET_N), col = m.geometry.attributes.color; m.visible = n > 0; if (!n) return;
    cam.getWorldDirection(camZ); for (const o of list) o.userData.z = o.position.dot(camZ);
    list.sort((a, b) => b.userData.z - a.userData.z);
    for (let k = 0; k < n; k++) {
        const o = list[k], u = o.userData; if (face) o.quaternion.copy(cam.quaternion);
        o.updateMatrix(); m.setMatrixAt(k, o.matrix); col.setXYZW(k, u.c.r, u.c.g, u.c.b, u.a);
    }
    m.count = n; m.boundingSphere.center.copy(list[n >> 1].position); m.instanceMatrix.needsUpdate = col.needsUpdate = true;   // 다른 비치는 것과는 가운데 낱장 깊이로 차례를 정한다
}
// 먼지 낱장
let dustT = null, dustM = null; const dust = [];
function puff(x, z, n = 2, col = 0xc9a37a, sz = 1, bx = 0, bz = 0) {
    for (let k = 0; k < n; k++) {
        const m = new THREE.Object3D();
        m.position.set(x + (R01() - 0.5) * 0.4, 0.15, z + (R01() - 0.5) * 0.4);
        m.userData = { t: 0, l: 0.6 + R01() * 0.4, vx: bx + (R01() - 0.5) * 0.8, vy: 0.4 + R01() * 0.5, vz: bz + (R01() - 0.5) * 0.8, s: sz * 0.5, c: new THREE.Color(col), a: 0.7 };
        dust.push(m);
    }
}
function dustTick(dt) {
    for (let k = dust.length - 1; k >= 0; k--) {
        const m = dust[k], u = m.userData; u.t += dt; const a = u.t / u.l;
        m.position.x += u.vx * dt; m.position.y += u.vy * dt; m.position.z += u.vz * dt; m.scale.setScalar(u.s * (0.6 + a * 1.8)); u.a = 0.6 * (1 - a); u.vx *= 1 - 2 * dt; u.vz *= 1 - 2 * dt;
        if (a >= 1) dust.splice(k, 1);
    }
    drawSheet(dustM, dust, true);
}
// 폭죽: 빛 고리·불똥 + 오방색 종이 조각
const ringG = new THREE.RingGeometry(0.55, 0.72, 32), sparkG = new THREE.TetrahedronGeometry(0.07), fx = [], SPARK = [];
let sparkM = null, confM = null;
function boom(at) {
    const r = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, depthTest: false, side: THREE.DoubleSide })); r.position.copy(at); r.renderOrder = 9; r.userData = { t: 0, l: 0.32 }; scene.add(r); fx.push(r);
    for (let k = 0; k < 10; k++) { const m = new THREE.Object3D(); m.position.copy(at); const a = R01() * TAU, e = (R01() - 0.3) * 1.6; m.userData = { t: 0, l: 0.45, v: new THREE.Vector3(Math.cos(a) * 3.2, e * 2.4 + 1, Math.sin(a) * 3.2), c: new THREE.Color(k % 2 ? 0xffffff : 0xffd24a), a: 1 }; SPARK.push(m); }
}
function fxTick(dt) {
    for (let k = fx.length - 1; k >= 0; k--) {
        const m = fx[k], u = m.userData; u.t += dt; const a = u.t / u.l;
        m.lookAt(cam.position); m.scale.setScalar(0.4 + a * 2.6);
        m.material.opacity = 1 - a; if (a >= 1) { scene.remove(m); m.material.dispose(); fx.splice(k, 1); }
    }
    for (let k = SPARK.length - 1; k >= 0; k--) {
        const m = SPARK[k], u = m.userData; u.t += dt; u.a = 1 - u.t / u.l;
        m.position.addScaledVector(u.v, dt); u.v.y -= 9 * dt; m.rotation.x += dt * 12;
        if (u.a <= 0) SPARK.splice(k, 1);
    }
    drawSheet(sparkM, SPARK);
}
const OBANG = [0x2f5fa8, 0xc0392b, 0xe0b02e, 0xf2efe6, 0x2a2a2a];
const confG = new THREE.PlaneGeometry(0.12, 0.18), CONF = [];
function confetti(at, dir, n = V.pop.n) {
    const Cp = V.pop; boom(at); dir.normalize();
    for (let k = 0; k < n; k++) {
        const m = new THREE.Object3D();
        m.position.copy(at); m.rotation.set(R01() * 6, R01() * 6, 0);
        const v = dir.clone().add(new THREE.Vector3(R01() - 0.5, R01() - 0.5, R01() - 0.5).multiplyScalar(0.9)).normalize().multiplyScalar(Cp.v[0] + R01() * (Cp.v[1] - Cp.v[0]));
        m.userData = { t: 0, v, s: R01() * 6, c: new THREE.Color([...OBANG, 0xe0a82e, 0xe84a6a][k % 7]), a: 1 }; CONF.push(m);
    }
}
function confTick(dt) {
    const Cp = V.pop;
    for (let k = CONF.length - 1; k >= 0; k--) {
        const m = CONF[k], u = m.userData; u.t += dt; u.v.multiplyScalar(Math.max(0, 1 - 3 * dt)); u.v.y = Math.max(u.v.y - 9 * dt, -Cp.fall); m.position.addScaledVector(u.v, dt); m.position.x += Math.sin(u.t * 5 + u.s) * 0.4 * dt; m.rotation.x += dt * 7; m.rotation.y += dt * 4;
        const a = u.t / Cp.life; u.a = a < 0.75 ? 1 : (1 - a) / 0.25;
        if (a >= 1 || m.position.y < 0) CONF.splice(k, 1);
    }
    drawSheet(confM, CONF);
}
function clearFx() {
    for (const e of HF.live) { scene.remove(e.obj); e.obj.material.dispose(); } HF.live.length = 0;
    for (const m of fx) { scene.remove(m); m.material.dispose(); } fx.length = 0;
    dust.length = SPARK.length = CONF.length = 0;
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

// 판 전체를 어둡게(당첨 동물 조명 — 산삼 아이템 멈춤 그림에서 남은 것). 그 동물만 어둠 위에 밝게(lift)
let dark = null;
function buildDark() {
    dark = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        uniforms: { a: { value: 0 }, ln: { value: 0 }, t: { value: 0 }, n: { value: 44 }, w: { value: 0.3 }, len: { value: 0.3 }, spd: { value: 2 }, ang: { value: 0 } },
        vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader: 'uniform float a,ln,t,n,w,len,spd,ang;varying vec2 vUv;float h(float x){return fract(sin(x*127.1)*43758.5453);}void main(){vec2 p=vUv-.5;float c=cos(ang),s=sin(ang);p=vec2(c*p.x-s*p.y,s*p.x+c*p.y);float k=floor((p.x+.75)*n),r=h(k),x=abs(fract((p.x+.75)*n)-.5)*2.;float y=fract(p.y/(1.+r)+t*spd*(.6+r*.8)/(1.+r)+r*9.);float L=ln*step(.4,r)*(1.-smoothstep(w*r*.5,w*r,x))*(1.-smoothstep(0.,len,y))*(.5+.5*r);float A=max(a,L);gl_FragColor=vec4(vec3(L/max(A,1e-4)),A);}',
        transparent: true, depthTest: false, depthWrite: false
    }));
    dark.frustumCulled = false; dark.renderOrder = 50; dark.visible = false; scene.add(dark);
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
// 고른 사람(출발 뒤에만 공개된다 — 대기 줄엔 pickers 가 없다)
function whoText(R) { return whoList(R).join(', '); }
// 보는 사람 이름을 맨 앞으로 — '이더 외 3명'에 묻혀 내가 고른 동물을 못 알아봤다(사용자 2026-12-23)
function meFirst(list) { return me && list.includes(me) ? [me, ...list.filter(n => n !== me)] : list; }
function whoList(R) { return meFirst(R.pickers || []); }
// 순위 목록의 고른 사람: 한 줄에 들어가는 만큼(V.who.fit 글자)씩 나눠 V.who.turn 초마다 다음 사람들로 바뀐다 — 모두의 이름이 돌아가며 나온다
function whoPages(R) {
    const pages = []; let w = 0;
    for (const name of whoList(R)) {
        const s = shortName(name, V.who.max), n = Array.from(s).reduce((a, ch) => a + (ch.charCodeAt(0) < 128 ? 0.6 : 1), 0);
        if (pages.length && w + 0.8 + n <= V.who.fit) { pages[pages.length - 1] += ', ' + s; w += 0.8 + n; } else { pages.push(s); w = n; }
    }
    return pages;
}
// 출발문·순위 목록 이름: 한 명 = 이름, 여럿 = '민수 외 2명'(긴 이름은 줄인다)
function whoShort(R) { const p = whoList(R); return !p.length ? '' : p.length > 1 ? tr('derby.room.others', { name: shortName(p[0], 5), n: p.length - 1 }) : shortName(p[0], 7); }
// 머리 위 이름표: 번호판 색 알약에 동물 이름, 내 동물은 금색 알약에 '나 · 거북이'. hot = 당첨 경계 다툼(빨강 — 내 동물은 금테). 그림 두 장을 만들어 두고 바꿔 끼운다(tagHot)
function tagTex(R, hot) {
    const c = document.createElement('canvas'), g = c.getContext('2d'), H = 64, name = (R.mine ? tr('derby.room.me') + ' · ' : '') + shortName(R.owner, V.tag.max), font = "34px 'Black Han Sans',sans-serif";
    g.font = font; const W = Math.ceil(g.measureText(name).width) + 36;
    c.width = W; c.height = H;
    const pill = (x, y, w, h) => { const r = h / 2; g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); g.fill(); };
    g.fillStyle = R.mine ? hot ? '#ffd23f' : '#fff' : hot ? '#fff' : '#2a1f14'; pill(1, 3, W - 2, H - 6);
    g.fillStyle = hot ? '#b0362a' : R.mine ? '#ffd23f' : PLATE_COLORS[R.colorIdx % 12]; pill(6, 8, W - 12, H - 16);
    g.font = font; g.fillStyle = hot ? '#fff' : R.mine ? '#2a1f14' : PLATE_INK[R.colorIdx % 12]; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, W / 2, H / 2 + 2);
    return spriteTex(c);
}
function nameSprite(R) {
    R.tagMaps = [tagTex(R, false), tagTex(R, true)]; R.hot = false;
    const img = R.tagMaps[0].image, s = new THREE.Sprite(new THREE.SpriteMaterial({ map: R.tagMaps[0], depthTest: false, sizeAttenuation: false, transparent: true }));
    const h = V.tag.h * (R.mine ? V.tag.me : 1); s.scale.set(h * img.width / img.height, h, 1); s.renderOrder = R.mine ? 6 : 5; s.center.set(0.5, 0); return s;
}
function tagHot(R, hot) { if (R.hot === hot) return; R.hot = hot; R.tag.material.map = R.tagMaps[hot ? 1 : 0]; R.tag.material.needsUpdate = true; }
function makeStars() {
    const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: 0xffe066, depthTest: false, side: THREE.DoubleSide });
    for (let k = 0; k < 4; k++) { const s = new THREE.Mesh(FXG.star, m); s.scale.setScalar(0.09); s.userData.a = k / 4 * TAU; s.renderOrder = 6; g.add(s); }
    g.visible = false; return g;
}
// 어지러움 눈(사용자 2026-12-15 — 빙글 도는 게 어색했다): 도는 동안 얼굴(slot_face 관절) 앞에 X 두 개 판을 띄운다. 판·재질은 모두 한 벌을 같이 쓰고(그리기 1번), 어지러울 때만 보인다.
// DAZE = [너비(몸 키 비율), 위(몸 키 비율), 앞(몸 키 비율)] — 동물마다 눈 사이가 달라 따로 둔다
const dazeGeo = new THREE.PlaneGeometry(1, 0.5);
let dazeMat = null;
const DAZE = { base: [0.3, 0.02, 0.06], hedgehog: [0.36, 0.02, 0.06], turtle: [0.46, 0.02, 0.06], hamster: [0.5, 0.02, 0.06], pufferfish: [0.45, 0.02, 0.06], raccoon: [0.46, 0.02, 0.06],
    rabbit: [0.5, 0.02, 0.06], ribbonpig: [0.5, 0.02, 0.06], cat: [0.48, 0.02, 0.06], penguin: [0.34, 0.02, 0.06] };   // 눈 사이가 넓은 동물은 판을 넓게(대기 줄 정면 사진으로 맞춤)
function dazeEyes(R) {
    const face = R.model.getObjectByName('slot_face'); if (!face) return null;
    if (!dazeMat) dazeMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: canTex(128, 64, g => {
        g.lineCap = 'round';
        for (const [w, c] of [[15, '#fff'], [8, '#2a1f14']]) { g.lineWidth = w; g.strokeStyle = c; for (const x of [32, 96]) { g.beginPath(); g.moveTo(x - 17, 15); g.lineTo(x + 17, 49); g.moveTo(x + 17, 15); g.lineTo(x - 17, 49); g.stroke(); } }
    }) });
    const [w, up, fwd] = DAZE[R.creature] || DAZE.base, m = new THREE.Mesh(dazeGeo, dazeMat);
    R.g.updateMatrixWorld(true); face.getWorldPosition(m.position);   // 막 만든 몸이라 무리는 원점·정면(+Z)
    m.position.y += up * R.top; m.position.z += fwd * R.top; m.scale.setScalar(w * R.top);
    m.updateMatrixWorld(true); face.attach(m);
    m.visible = false; m.renderOrder = 6; m.frustumCulled = false;
    return m;
}
// 이름표를 머리 바로 위에: 몸만 잰 키(R.crown — R.top 은 안 쓴 모자·장식까지 든 키라 최대 24cm 높다) + 머리가 솟은 만큼(단상 폴짝·복어 둥실). 달리며 까딱이는 정도(bob)는 따라가지 않는다
function tagAt(R) { R.head.getWorldPosition(tv); R.tag.position.y = R.crown + V.tag.y + Math.max(0, tv.y - R.g.position.y - R.headY - V.tag.bob); }
// 내 동물 화살표를 이름표 바로 위에, 이름표와 같이 화면에서 늘 같은 크기로(h = 이름표 크기. 거리 z 에 비례)
function arrowAt(R, h) {
    tv.copy(R.g.position); tv.y += R.top; const z = Math.max(0.5, tv.sub(cam.position).dot(tv2.copy(CAM.look).sub(CAM.pos).normalize())), s = z * h * 0.85 / 0.3;
    R.arrow.scale.setScalar(s); R.arrow.position.y = R.tag.position.y + z * h * ((mode === 'lineup' ? 2.2 : 1.6) + Math.sin(clock * 5.5) * 0.12);   // 대기 줄은 '나' 글자 위
}
const arrowG = new THREE.ConeGeometry(0.16, 0.3, 4), arrowM = new THREE.MeshBasicMaterial({ color: 0xe0a82e });   // 내 동물 머리 위 화살표
function makeRunner(spec, file, gear, info) {
    const actor = createCharacter(file, spec, gear, 4), xmas = !!info.xmas && !!actor.xmasTop, skin = xmas ? 'xmas' : 'base';   // 크리스마스 이벤트 차림(산타·루돌프) — 있는 동물만
    actor.setSkin(skin);
    const s = SCALE[spec.id] || 1.1;
    actor.model.scale.setScalar(s);
    actor.model.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = o.name === 'Skin'; o.layers.enable(GHOST_LAYER); } });   // 그림자는 합친 살 하나만(한 마리 한 번) — 외곽선 껍질·햄스터 눈은 같은 그림자라 뺀다. 잔상 찍기는 몸만(GHOST_LAYER)
    const top = Math.max(0.8, actor.dressedBounds.max.y * s, xmas ? actor.xmasTop * s : 0), bb = actor.bodyBounds, head = actor.model.getObjectByName('Head');
    actor.model.updateMatrixWorld(true); const headY = head.getWorldPosition(tv).y;   // 처음 자세(서 있는 키) 머리 뼈 높이 — tagAt
    const g = new THREE.Group(), piv = new THREE.Group();
    piv.position.y = top * 0.45; g.add(piv); piv.add(actor.model); actor.model.position.y = -top * 0.45;   // 구를 때 몸 가운데를 축으로
    scene.add(g);
    const R = {
        // gate = 출발 칸(출전 번호 0부터), no = 번호판 숫자. 계산 순번 i 와 다를 수 있다(안 고른 동물은 달리지 않아 빠진다)
        i: info.i, gate: info.gate != null ? info.gate : info.i, no: (info.gate != null ? info.gate : info.i) + 1, bench: !!info.bench,
        owner: info.owner, creature: spec.id, colorIdx: info.colorIdx, dim: !!info.dim, pickers: info.pickers || null, pk: (info.pickers || []).join(','), mine: false,
        spec, actor, g, piv, model: actor.model, s, top, crown: Math.max(bb.max.y, xmas ? actor.xmasTop : 0) * s, headY, skin, xmas: !!info.xmas, pose: makeMotion(actor.model, spec.id, info.i, s),
        head, tail: actor.model.getObjectByName('Tail'), jets: [jet(), jet()], face: '',
        hw: (bb.max.x - bb.min.x) * s / 2, hl: (bb.max.z - bb.min.z) * s / 2,   // 몸 반너비·반길이 m
        nose: Math.max(0, bb.max.z * s)   // 몸 가운데(무리 원점)에서 코끝까지 m — bodyD
    };
    R.veil = 1; R.shade = true; R.casts = []; actor.model.traverse(o => { if (o.castShadow) R.casts.push(o); });   // 가릴 때 지우기(nearFade)
    R.body = makeBody(R.hw, R.hl, spec.id); R.sway = makeJiggle(R.model, piv, spec.id); R.side = R.yaw = 0;   // 몸 충돌·흔들뼈(js/derby-jiggle.js)
    R.tag = nameSprite(R); g.add(R.tag);
    R.arrow = new THREE.Mesh(arrowG, arrowM); R.arrow.rotation.x = Math.PI; R.arrow.position.y = top + 1; R.arrow.visible = false; g.add(R.arrow);
    R.stars = makeStars(); R.stars.position.y = top + 0.15; g.add(R.stars);
    R.look = makeFace(R.model, spec.id, renderer);   // 표정이 있는 동물은 X 눈도 표정으로
    R.daze = R.look ? null : dazeEyes(R);
    R.pose.tumble.fit(1, {});   // 몸 모양 재기(첫 부름에 한 번)를 경주 중이 아니라 여기서 — 첫 넘어짐에 화면이 한 장 밀리지 않게
    return R;
}
function disposeRunner(R) {
    lift(R, false); scene.remove(R.g);
    for (const j of R.jets) scene.remove(j);
    if (R.held) { scene.remove(R.held); disposeTree(R.held); }
    R.tagMaps.forEach(t => t.dispose());
    R.g.traverse(o => { if (o.isSprite && o.material.map) { o.material.map.dispose(); o.material.dispose(); } });
    freeBody(R.model);
}

function markMe() {
    for (const R of runners) {
        // 내 동물: 출발 뒤엔 고른 사람 목록, 대기 줄엔 내가 고른 동물(서버가 나에게만 알려 준다), 사람 이름표 미리보기(개발 도구)는 주인 이름
        const mine = R.pickers ? !!me && R.pickers.includes(me) : myPick ? R.creature === myPick : !!me && R.owner === me;
        if (R.mine !== mine) { R.mine = mine; R.g.remove(R.tag); R.tagMaps.forEach(t => t.dispose()); R.tag.material.dispose(); R.tag = nameSprite(R); R.g.add(R.tag); }
        R.arrow.visible = mine;
    }
}

// list: [{i, gate, owner, creature, colorIdx, dim, pickers}] — 같은 자리·같은 동물·같은 주인이면 그대로 둔다.
// benchList: 아무도 안 고른 동물 [{gate, owner, creature, colorIdx}] — 경주 내내 출발문에 앉아 있다(경마 unbetted_stop)
async function setRunners(list, benchList = []) {
    const token = ++buildToken;
    const gear = await loadAssets();
    const specOf = id => gear.animals.find(a => a.id === id) || gear.animals[0];   // 3D 모형이 없는 동물(숨긴 동물)은 첫 모형으로
    const all = list.concat(benchList.map((b, k) => ({ ...b, i: 100 + k, bench: true })));
    all.forEach(info => { info.creature = specOf(info.creature).id; info.xmas = christmas; });
    const font = document.fonts ? document.fonts.load("34px 'Black Han Sans'", all.map(p => p.owner).join('')).catch(() => null) : null;   // 글꼴은 글자 묶음마다 따로 받는다 — 이름표 그림을 그리기 전에 그 이름 글자까지
    await Promise.all([font, ...[...new Set(all.map(p => p.creature))].map(loadSpecies)]);
    if (token !== buildToken) return false;
    const keyOf = r => (r.bench ? 'b' : '') + (r.xmas ? 'x' : '') + r.i + '|' + r.gate + '|' + r.creature + '|' + r.owner;
    const keep = new Map(runners.concat(bench).map(r => [keyOf(r), r]));
    const next = [], nextBench = [];
    for (const info of all) {
        if (info.gate == null) info.gate = info.i;
        const spec = specOf(info.creature);
        const key = keyOf(info);
        let R = keep.get(key);
        if (R) keep.delete(key);
        else {
            R = makeRunner(spec, await loadSpecies(spec.id), { hat: gear.hat, bow: gear.bow }, info);
            R.face = portrait(R);
        }
        R.dim = !!info.dim;
        const pk = (info.pickers || []).join(',');
        if (R.pk !== pk) { R.pk = pk; R.pickers = info.pickers || null; }
        R.g.visible = true; R.tag.visible = !info.bench;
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
        const s = SCALE[R.creature] || 1.1, top = Math.max(R.actor.dressedBounds.max.y, R.skin === 'xmas' ? R.actor.xmasTop : 0) * s, hp = new THREE.Vector3();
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
    const key = stageNL + '|' + kinds.join(',') + '|' + runners[0].skin;
    if (key === crowdKey) return;
    crowdKey = key;
    if (crowd) crowd.dispose();
    crowd = makeCrowd({ renderer, scene, stage, runners, withAlone, grabPixels, mobile: MOBILE, scale: SCALE, load: () => Promise.all([loadAssets(), ...kinds.map(loadSpecies)]) });
}

function ensureStage(NL) {
    if (stage && stageNL === NL) return;
    if (stage) { if (crowd) crowd.dispose(); scene.remove(stage.group); disposeTree(stage.group); crowd = null; crowdKey = ''; }
    stage = buildStage(NL); stageNL = NL; scene.add(stage.group);
    stage.group.traverse(o => { o.updateMatrix(); o.matrixAutoUpdate = false; });   // 안 움직이는 무대는 행렬을 장면마다 다시 계산하지 않는다(출발문 속은 아래 placeGate 가 넣어 그대로 움직인다)
    placeGate(C.startOf(C.COURSES[SH ? SH.tl.course : 0]));
    dressStage();
    bakeCrowd();
}
let gateAt = 0, christmas = false;
function placeGate(start) { gateAt = start; stage.placeGate(start); if (stage.xmas) stage.xmas.atGate(start); }
// 크리스마스 이벤트: 트리는 켜졌을 때 한 번 만들고, 꺼지면 숨긴다
function dressStage() {
    if (christmas && !stage.xmas) { stage.xmas = buildXmas(stage); stage.xmas.atGate(gateAt); }
    if (stage.xmas) stage.xmas.show(christmas);
}

// ─── HUD(산삼 화면 글·칩·막대·컷인·도장·전광판) ─────────────────
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; }
function buildHud(root) {
    const L = el('div', 'drs');
    L.innerHTML = '<div class="drs-rush"></div><div class="drs-hush"></div><div class="drs-lbx"></div>' +
        '<div class="drs-bar"><span class="rn"></span><div class="trk"><span class="fin"></span></div><span class="left"></span></div>' +
        '<div class="drs-my"></div>' +
        '<div class="drs-chips"></div><div class="drs-cast"><span class="ln"></span></div>' +
        '<div class="drs-inset"><span class="lb"><i class="plate"></i><b></b></span></div>' +
        '<div class="drs-gnames"></div><div class="drs-heads"></div>' +
        '<div class="drs-stamp"></div><div class="drs-count"></div>' +
        '<div class="drs-intro"><div class="in"><span class="a"></span><span class="b"></span><span class="c"></span></div></div>' +
        '<div class="drs-tags"></div><div class="drs-places"></div>' +
        '<div class="drs-cut"><div class="dim"></div><div class="slab"></div><div class="streak"></div><div class="por"></div><div class="who"></div><div class="nm"></div></div>' +
        '<div class="drs-flash"></div><div class="drs-dip"></div>' +
        '<div class="drs-board"><div class="led"><h2></h2><span class="kak"></span><div class="rows"></div></div></div><div class="drs-pay"><span class="res"></span></div>';
    root.appendChild(L);
    const q = s => L.querySelector(s);
    q('.drs-board .kak').textContent = tr('derby.board.confirm'); q('.drs-inset .lb b').textContent = tr('derby.room.inset');
    Object.assign(hud, { root: L, rush: q('.drs-rush'), hush: q('.drs-hush'), lbx: q('.drs-lbx'), bar: q('.drs-bar'), rn: q('.drs-bar .rn'), trk: q('.trk'), left: q('.drs-bar .left'),
        my: q('.drs-my'), chips: q('.drs-chips'), cast: q('.drs-cast'), ln: q('.drs-cast .ln'), stamp: q('.drs-stamp'), count: q('.drs-count'), intro: q('.drs-intro'),
        gnames: q('.drs-gnames'), heads: q('.drs-heads'), headEl: [],
        tags: q('.drs-tags'), places: q('.drs-places'), placeEl: [], cut: q('.drs-cut'), flash: q('.drs-flash'), dip: q('.drs-dip'), board: q('.drs-board'), rows: q('.drs-board .rows'), kak: q('.drs-board .kak'),
        pay: q('.drs-pay'), res: q('.drs-pay .res'), bTitle: q('.drs-board h2'), chipEl: [], dotEl: [], inset: q('.drs-inset'), insetNo: q('.drs-inset .plate') });
}
const on = (e, v) => e.classList.toggle('on', !!v);
function hudReset() {
    for (const k of ['rush', 'hush', 'lbx', 'bar', 'my', 'chips', 'cast', 'cut', 'board', 'pay', 'kak', 'gnames']) on(hud[k], false);
    hud.stamp.className = 'drs-stamp'; hud.count.className = 'drs-count'; hud.intro.className = 'drs-intro'; hud.board.classList.remove('hero');
    hud.dip.style.transition = 'none'; hud.dip.style.opacity = 0; hud.flash.style.opacity = 0; hud.tags.innerHTML = ''; hud.tags.dataset.key = ''; hud.ln.innerHTML = ''; hud.places.innerHTML = ''; hud.placeEl = [];
    hud.gnames.innerHTML = ''; hud.heads.innerHTML = ''; hud.headEl = []; hud.my.innerHTML = ''; hud.my.dataset.key = '';
    insetLayout(false); INS.show = INS.want = false; INS.a = 0; insetFade();
}
// 순위 목록(사용자 "순위가 누군지 안 보인다"): 왼쪽에 1등부터 꼴찌까지 한 줄씩(등수·얼굴·번호·동물 이름·고른 사람 — 폰은 등수·얼굴·번호만). 순서가 바뀌면 줄이 위아래로 미끄러진다.
// 당첨 등수 칸은 테두리와 '당첨' 딱지가 늘 그 자리에 있다 — 동물이 그 칸으로 들어오고 나가는 게 보인다
function chipY(rk) { return `calc(var(--row) * ${rk})`; }
function hudBuildRace() {
    const N = runners.length;
    hud.chips.innerHTML = ''; hud.trk.querySelectorAll('.dot,.ph,.sp').forEach(e => e.remove()); hud.chipEl = []; hud.dotEl = [];
    for (const f of V.phase) { const e = el('span', 'ph'); e.style.width = f * 100 + '%'; hud.trk.append(e); }
    const sp = el('span', 'sp'); sp.style.width = V.spurt * 100 + '%'; hud.trk.append(sp);
    hud.chips.style.setProperty('--rows', N);   // 한 줄 높이는 css 가 인원에 맞춰(--row)
    if (N > 1) { const slot = el('div', 'slot', `<span class="tg">${esc(tr('derby.chip.slot', { target: tgtWord() }))}</span>`); slot.style.top = chipY(SH.target - 1); hud.chips.append(slot); }
    runners.forEach(R => {
        const ink = PLATE_INK[R.colorIdx % 12], bg = PLATE_COLORS[R.colorIdx % 12], who = whoPages(R);
        const c = el('div', 'chip' + (R.mine ? ' me' : ''), `<span class="rk"></span><div class="face" style="background-image:url(${R.face});border-color:${bg}"></div><i class="plate" style="background:${bg};color:${ink}">${R.no}</i><span class="tx"><b>${R.mine ? `<em>${esc(tr('derby.room.me'))}</em>` : ''}${esc(shortName(R.owner, 6))}</b>${who.length ? `<small>${esc(who[0])}</small>` : ''}</span><div class="hp"><i></i></div>`);
        c._who = who; c._pg = 0;
        hud.chips.append(c); hud.chipEl[R.i] = c;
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
// 자막 속 이름 = 동물 이름. 머리 위 이름표와 같은 번호판 색 알약, 내 동물은 금색 알약
function animalName(i) { const R = SH.byIdx[i]; return R ? R.owner : ''; }
function nm(i) { const R = SH.byIdx[i]; if (!R) return ''; const k = R.colorIdx % 12; return R.mine ? `<b class="an me">${esc(R.owner)}</b>` : `<b class="an" style="background:${PLATE_COLORS[k]};color:${PLATE_INK[k]}">${esc(R.owner)}</b>`; }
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
    emitCue('cutin', i);
    const R = SH.byIdx[i], c = hud.cut;
    c.querySelector('.slab').style.background = `linear-gradient(90deg,${PLATE_COLORS[R.colorIdx % 12]},#2a1f14)`;
    c.querySelector('.por').style.backgroundImage = `url(${R.face})`; c.querySelector('.nm').textContent = name; c.querySelector('.who').textContent = shortName(R.owner + (whoText(R) ? ' · ' + whoText(R) : ''), 18);
    c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); flash(0.5);
}

// ─── 재생 ─────────────────────────────────────────────
// 판 하나: 타임라인 + 재생 계획 + 사건 묶음(던지기·불꽃·바위) + 진행 표시 상태
const plans = new WeakMap();   // 같은 판을 다시 준비할 때(다시 보기·하이라이트 장면마다) 재생 계획을 다시 훑지 않는다
function prepareShow(payload) {
    const tl = payload, N = tl.frames[0].length / 3, course = C.COURSES[tl.course], ev = tl.events;
    if (!plans.has(tl)) plans.set(tl, TM.plan(tl));
    const pl = plans.get(tl), skillId = {};
    const evAt = (pred, from) => { for (let k = from; k < ev.length; k++) if (pred(ev[k])) return k; return -1; };
    const projs = [], fires = [], winds = [], acts = [], pebs = [], P0 = {};
    const rocks = [];   // 한 판에 바위가 여러 번 나올 수 있다 — m = 모형, on = 구르는 중
    ev.forEach((e, k) => {
        const t = e.t / 1000;
        // 넘어짐·휘청의 원인 돌멩이: 그때 그 동물 앞발 자리(같은 레인). 보이는 시각 D 기준으로 앞뒤에 놓인다
        if (e.k === 'trip' || e.k === 'stumble') { TM.posAt(tl, e.i, t, P0); pebs.push({ q: k, i: e.i, d: P0.d + V.peb.ahead, lane: P0.lane, D: pl.evDisp[k], big: e.k === 'trip' }); }
        if (e.k === 'throw') {
            const land = evAt(x => (x.k === 'hitItem' && x.i === e.i && x.j === e.j) || (x.k === 'dodge' && x.i === e.j && x.j === e.i) || (x.k === 'miss' && x.i === e.i && x.j === e.j), k + 1);
            projs.push({ from: e.i, j: e.j, t0: t, t1: land >= 0 ? ev[land].t / 1000 : t + V.item.fly, res: land >= 0 ? ev[land].k : 'miss', landD: land >= 0 ? pl.evDisp[land] : 0 });
        } else if (e.k === 'boost') fires.push({ i: e.i, t0: t, t1: t + V.item.boostT });
        else if (e.k === 'skill') { winds.push({ i: e.i, t0: t, t1: t + (e.dur || 3) }); skillId[e.name] = e.id; }
        else if (e.k === 'item') acts.push({ i: e.i, kind: e.kind, t0: t, t1: t + V.item.reach + (e.kind === 'throw' ? V.item.wind : 0.15) });
        else if (e.k === 'boulder') rocks.push({ t0: t, d: e.d, y: e.y, vy: e.vy, r: e.r || V.rock.r, m: null, on: false, rt: 0, puff: 0 });
    });
    // 거북이 밟기(그림만): 뛰어넘는 동물이 떠 있는 동안 바로 앞 같은 줄 거북이(달리는 중)를 앞지르는 첫 순간 — 재생 기록(프레임)으로만 판정한다
    const stomps = [], turtles = (tl.players || []).filter(p => p.creature === 'turtle').map(p => p.idx), SP = V.stomp, pa = {}, pb = {};
    if (turtles.length) ev.forEach(e => {
        if (e.k !== 'leap') return;
        const t0 = e.t / 1000;
        for (const j of turtles) {
            if (j === e.i) continue;
            for (let s = 0; s <= SP.win + 1e-6; s += 0.05) {
                const a = TM.posAt(tl, e.i, t0 + s, pa), b = TM.posAt(tl, j, t0 + s, pb);
                if (s === 0 && (b.d <= a.d || b.d - a.d > SP.near || Math.abs(a.lane - b.lane) >= SP.lane)) break;   // 처음에 바로 앞(막힘 거리·줄 안)에 없으면 아님
                if (a.d < b.d) continue;
                const st = tl.states[j]; let c = st[0][1]; for (const x of st) { if (x[0] > (t0 + s) * 1000) break; c = x[1]; }
                if (Math.abs(a.lane - b.lane) < SP.lane && ST[c] === 'run') stomps.push({ i: e.i, j, t: t0 + s });
                break;
            }
        }
    });
    stomps.sort((x, y) => x.t - y.t);
    // 뛰어넘기: 막은 동물(떠 있는 동안 앞지르는 바로 앞 동물)이 있으면 over = 그 동물, 없으면 -1(낮게 깡충) — V.leap
    const leaps = [], LP = V.leap;
    ev.forEach((e, q) => {
        if (e.k !== 'leap') return;
        const t0 = e.t / 1000, a = TM.posAt(tl, e.i, t0, pa), st = tl.states[e.i];
        let t1 = t0 + 0.8; for (const x of st) if (x[0] > e.t) { t1 = x[0] / 1000; break; }
        let over = -1, best = Infinity;
        for (let j = 0; j < N; j++) {
            if (j === e.i) continue;
            const b = TM.posAt(tl, j, t0, pb), g = b.d - a.d;
            if (g <= 0 || g >= LP.near || Math.abs(a.lane - b.lane) >= LP.lane || g >= best) continue;
            const a1 = TM.posAt(tl, e.i, t1, P3).d, b1 = TM.posAt(tl, j, t1, P4).d;
            if (a1 >= b1) { over = j; best = g; }   // 떠 있는 동안 앞지른다
        }
        leaps.push({ i: e.i, q, t0, t1, over });
    });
    const leapLow = {}; for (const x of leaps) if (x.over < 0) leapLow[x.q] = 1;
    // 뜀(jump·leap) 그림: 주자마다 떠 있는 시각 t0~t1 — 미리 뽑아 두어 뜨기 전 웅크림을 앞당겨 그린다(jumpPose). in = 웅크릴 수 있는 초(앞이 달리기일 때만),
    // h = 시뮬 포물선 높이(0.1초 표본에서 되짚는다, 떠 있다 맞아 끊긴 뜀은 0). cut = 맞아 끊긴 때(나가떨어짐이 0.05초에 덮는 동안 함께 걷는다 — 고양이는 승인받은 그림 그대로 두느라 뺐다). 시뮬 leap 은 상태가 남기 한 틱 전에 뜬다
    const jumps = tl.states.map((st, i) => {
        const out = [];
        st.forEach((b, k) => {
            const s = ST[b[1]], at = b[0] / 1000; if (s !== 'jump' && s !== 'leap') return;
            const nx = st[k + 1], cut = !nx || ST[nx[1]] !== 'run', t0 = s === 'leap' ? at - 1 / 60 : at, t1 = cut ? t0 + 0.8 : nx[0] / 1000;
            let a = 0, c = 0;
            if (!cut) for (let f = Math.ceil(t0 * 1000 / tl.sampleMs); f * tl.sampleMs < t1 * 1000; f++) { const u = (f * tl.sampleMs / 1000 - t0) / (t1 - t0), q = 4 * u * (1 - u); a += q * tl.frames[f][i * 3 + 2] / 100; c += q * q; }
            out.push({ t0, t1, cut: cut && nx && tl.players[i].creature !== 'cat' ? nx[0] / 1000 : Infinity, in: ST[st[k - 1][1]] === 'run' ? Math.min(JUMP_IN, t0 - st[k - 1][0] / 1000) : 0, h: c ? a / c : 0, low: leaps.some(x => x.i === i && x.t0 === at && x.over < 0) });
        });
        return out;
    });
    const place = []; tl.finishOrder.forEach((idx, k) => { place[idx] = k + 1; });
    // 당첨 등수(서버 투표 룰렛) — 재생 계획과 같은 값(js/derby-timing.js targetOf). 결과가 없는 미리보기(개발 도구)는 꼴찌
    const res = tl.result && tl.result.outcome ? tl.result : null, target = pl.target;
    return {
        tl, pl, N, course, ci: tl.course, skillId, L: tl.L, start: C.startOf(course), NL: tl.laneCount, place, res, target,
        projs, fires, winds, acts, pebs, pebM: new Map(), rocks, shotEv: new Set(pl.shots.flatMap(s => s.ev)), cutQ: new Set(pl.cuts.map(c => c.q)),
        ek: 0, phase: '', fin: 0, finCall: 0, lastPos: 0, sayFlip: 0, cutShown: -1, cnt: -1, finished: new Array(N).fill(false), touched: new Array(N).fill(false),
        projM: new Map(), spot: null, boardShown: false, podT: 0, byIdx: [],
        photoShown: false, cue: false, done: false, hl: false, startAt: 0, my: null, warm: null, tagAt: [], D: 0, blur: 0, heroOn: false, pk: 0, stomps, sk: 0, leaps, leapLow, jumps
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
// 뛰어넘기 그림(V.leap): 막은 동물이 있으면 그 줄 쪽으로 붙어 위로 넘고, 없으면 낮게 깡충 — 위치(r.d)는 그대로, 높이·옆 자리만
function leapFix(rt) {
    for (const x of SH.leaps) {
        if (rt < x.t0 || rt >= x.t1) continue;
        const r = RS.run[x.i]; if (!r || r.st !== 'leap') continue;
        if (x.over < 0) { r.y *= V.leap.low; continue; }
        const u = (rt - x.t0) / (x.t1 - x.t0), b = RS.run[x.over];
        r.lane += (b.lane - r.lane) * V.leap.pull * Math.sin(Math.PI * u);
    }
}
// 몸 충돌(그림만 — js/derby-jiggle.js PACK): 옆자리와 부딪힘은 계산(js/derby-sim.js TUNE.body·bump)이 정한다. 여기서는 동물마다 다른 몸 크기 때문에 남는 몇 cm 만 비켜 그리고(R.body.off), 부딪힌 순간에는 맞닿게 붙이고(R.body.pull) 기울인다(R.body.lean)
const pack = makePack(), BODIES = [], ROCKS = [], NEXT = {}, PREV = {};
const LYING = { trip: 1, knock: 1, tumble: 1 }, FINE = { run: 1, jump: 1, leap: 1, out: 1, stop: 1 };
function separate(dt, snap) {
    const N = SH.N; let k = 0;
    for (let i = 0; i < N; i++) {
        const R = SH.byIdx[i], r = RS.run[i], b = BODIES[i] = R.body, u = SH.start + r.d, q = snap ? r : TM.posAt(SH.tl, i, RS.t + PACK.ahead, NEXT), e = snap ? 1 : 1 - Math.exp(-dt * 12);
        b.lv = (r.lane - TM.posAt(SH.tl, i, RS.t - 0.1, PREV).lane) / 0.1; b.pull = 0;   // 옆 빠르기는 지난 0.1초로 — 앞을 보면 맞기 전부터 몸을 튼다
        b.on = r.st !== 'gate'; b.d = bodyD(R, r.d); b.lane = r.lane; b.y = r.y; b.v = r.v; b.nd = bodyD(R, q.d); b.nl = q.lane; b.ny = q.y; b.scale = C.isCurve(u) ? (C.RA + 0.8 + r.lane) / C.RA : 1;
        b.lie = !!LYING[r.st]; b.len += ((b.lie ? Math.max(b.hl, R.top / 2) : b.hl) - b.len) * e;
        // 넘어지거나 피하느라 자세가 몸을 옮긴 만큼(지난 장면의 몸통 자리)
        const ball = R.sway.balls[1], moved = !snap && ball && (!FINE[r.st] || R.dg);
        b.c += ((moved ? ball.z : 0) - b.c) * e; b.cl += ((moved ? -ball.x - R.side : 0) - b.cl) * e;
    }
    for (const B of SH.rocks) if (B.on) { const q = ROCKS[k] || (ROCKS[k] = {}); k++; q.d = B.d; q.y = B.y + B.vy * (RS.t + PACK.ahead - B.t0); q.r = B.r; }
    pack.step(BODIES, N, dt, -0.45, (SH.NL - 0.5) * LW, ROCKS, k, snap);
    for (const e of SH.tl.events) {
        const u = RS.t - e.t / 1000; if (e.k !== 'bump' || u < -PACK.bump.near[0] || u > PACK.bump.near[1]) continue;
        const a = TM.posAt(SH.tl, e.i, e.t / 1000, PREV), b = TM.posAt(SH.tl, e.j, e.t / 1000, NEXT);
        pack.meet(BODIES[e.i], BODIES[e.j], e.s, (bodyD(SH.byIdx[e.j], b.d) - bodyD(SH.byIdx[e.i], a.d)) * BODIES[e.i].scale, b.lane - a.lane, u);
    }
    for (let i = 0; i < N; i++) RS.run[i].lane += BODIES[i].off + BODIES[i].pull;
}
// 흔들뼈(js/derby-jiggle.js SWAY): 모두의 자세를 맞춘 뒤 한꺼번에. dt = 경주 시각
function swayAll(dt, snap) {
    const N = SH.N;
    for (let i = 0; i < N; i++) { const R = SH.byIdx[i], r = RS.run[i]; R.side = r.lane; if (snap) R.sway.reset(); R.sway.read(-r.lane, R.g.position.y, R.g.rotation.y - R.yaw); }
    for (let i = 0; i < N; i++) {
        const R = SH.byIdx[i], r = RS.run[i], J = R.sway; J.otherN = 0;
        for (let j = 0; j < N && J.otherN < 4; j++) {   // 가까운 동물의 머리·몸통 공
            if (j === i) continue; const q = RS.run[j], dz = (BODIES[j].d - BODIES[i].d) * BODIES[i].scale; if (dz > 1.5 || dz < -1.5 || Math.abs(q.lane - r.lane) > 1.2) continue;
            for (const b of SH.byIdx[j].sway.balls) { if (J.otherN > 3) break; const o = J.others[J.otherN++]; o.x = b.x; o.y = b.y; o.z = b.z + dz; o.R = b.R; }
        }
        J.step(dt, r.v, SWAY.gain[r.st] || SWAY.gain.run, R.pose.beat); J.apply();
    }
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
// whoSet = 사건·내 동물 화면에 담을 동물, rock = 같이 담을 바위(SH.rocks 의 하나, 없으면 null), whoPrev·whoAt = 담을 동물이 바뀌면 0.6초 동안 앞 틀에서 넘어간다
const CAM = { shot: 'lineup', who: -1, pos: new THREE.Vector3(), look: new THREE.Vector3(), off: new THREE.Vector3(), offOn: false, tan: 0.2, tanS: 0.2, cut: true, fovOv: 0, whoSet: [], rock: null, whoPrev: null, rockPrev: null, whoAt: 0, ang: 'side', seg: null, gap: new THREE.Vector3(), gapAt: 0, offK: 3 };

let camOff = null;
function camShot(s, snap = false, who = -1) { CAM.gap.set(0, 0, 0); if (snap) CAM.offOn = false; CAM.shot = s; CAM.who = who; CAM.seg = null; if (snap) { CAM.cut = true; camOff = null; } }
const at = (d, l, y) => { const o = C.path((SH ? SH.start : C.startOf(C.COURSES[0])) + d, l, P3); return new THREE.Vector3(o.x, y, o.z); };
// 가로 w m 가 화면 폭에 들어오는 거리(camera() 의 폰 화각 보정과 같은 계산)
function fitDist(w, fov) {
    const k = Math.pow(Math.max(1, 1.6 / cam.aspect), 0.6), tV = Math.min(Math.tan(40 * Math.PI / 180), Math.tan(fov * Math.PI / 360) * k);
    return w / 2 / (tV * cam.aspect);
}
// 출발문: 쓰는 칸 범위
function stallSpan() { let lo = 1e9, hi = -1e9; for (const R of runners) { lo = Math.min(lo, R.gate); hi = Math.max(hi, R.gate); } return lo > hi ? [0, 5] : [lo, hi]; }
// 경주 화면 틀: 그 각도(V.ang)의 자리에서 담을 동물(+ 바위)이 다 들어오는 화각을 고른다
// 실제로 비춰 보고 맞춘다: 담을 것(발·머리)이 화면 틀 V.ev.box 안에 들게(왼쪽 순위 목록·아래 자막 자리는 camera() 가 그림을 비켜 민다 — 틀도 그만큼 좁힌다)
const FC = new THREE.PerspectiveCamera(), fv = new THREE.Vector3();
const CLR = [0, 0];
function clearOf() {
    const K = V.ev.clear; if (cam.aspect < 1.1) return K.tall;
    CLR[0] = Math.max(K.pc[0], Math.min(K.row[0] / boxW, K.row[1]) * K.row[2]); CLR[1] = K.pc[1];
    return CLR;
}
function effFov(fov) { const k = Math.pow(Math.max(1, 1.6 / cam.aspect), 0.6); return Math.min(80, 2 * Math.atan(Math.tan(fov * Math.PI / 360) * k) * 180 / Math.PI); }
// 주로 위 각도의 카메라 자리 [거리 m, 레인 m] — lo·hi = 담을 동물 맨 뒤·맨 앞, lc = 레인 가운데. 난간에는 닿지 않는다
function angAt(A, lo, hi, lc, TW, az = A.az) { const a = az * Math.PI / 180, c = Math.cos(a); return [(c > 0 ? hi : lo) + A.r * c, Math.min(TW - 0.7, lc + A.r * Math.sin(a))]; }
// 앞에서 볼 때 물러설 기준: 담을 동물 맨 앞(hi)보다 조금 앞서 달리는 동물들까지 — 담지 않는 동물이 카메라 코앞에 걸리지 않게(사용자 2026-12-22). 멀리 앞선 동물은 서서히 뺀다
function ahead(hi, ds) { let m = 0; for (const d of ds) { const x = d - hi; if (x > 0) m = Math.max(m, x * clamp((V.cam.pack + 4 - x) / 4)); } return hi + m; }
function evFrame(set, rock, TW) {
    const E = V.ev, A = V.ang[CAM.ang], pts = [];
    let lo = 1e9, hi = -1e9, l0 = 1e9, l1 = -1e9, jy = 0;
    const take = (d, l, h) => { lo = Math.min(lo, d); hi = Math.max(hi, d); l0 = Math.min(l0, l); l1 = Math.max(l1, l); pts.push(at(d, l, 0), at(d, l, h)); };
    for (const i of set) {
        const r = RS.run[i], R = SH.byIdx[i]; if (!r || !R) continue;
        let d = r.d; if (set.near && r.st === 'knock') { const k = (RS.t - r.since) / (r.until - r.since); d -= E.back * R.top * ease3(clamp(k / 0.2)) * (1 - ease3(clamp((k - 0.65) / 0.35))); }
        take(d, r.lane, R.top + r.y + 0.5); jy = Math.max(jy, r.y);
    }
    if (rock) { const B = rock; take(B.d, clamp(B.y + B.vy * Math.max(0, RS.t - B.t0), -1, TW), B.r * 2); }
    if (!pts.length) { const [, ld, lc] = packD(); take(ld, lc, 1.2); }
    if (set.all) for (const i of set.all) { lo = Math.min(lo, RS.run[i].d); hi = Math.max(hi, RS.run[i].d); }
    const dc = (lo + hi) / 2, lc = (l0 + l1) / 2, mid = at(dc, lc, 0.35 + jy * 0.6), look = mid.clone();
    const pos = A.out ? at(dc + (TW + A.out - lc) * Math.tan((cam.aspect < 1.1 ? A.yawTall : A.yaw) * Math.PI / 180), TW + A.out, A.y) : at(...angAt(A, lo, ahead(hi, RS.run.map(r => r.d)), lc, TW, cam.aspect < 1.1 && A.azTall || A.az), A.y);
    const [cx, cy] = clearOf(), bx = E.box[0] * (1 - cx), by = E.box[1] * (1 - cy), t0 = Math.tan(effFov(set.near && A.near || A.fov[0]) * Math.PI / 360), t1 = Math.tan(effFov(A.fov[1]) * Math.PI / 360) * (set.includes(mineIn()) ? V.cam.mine[2] : 1);
    FC.aspect = cam.aspect; FC.position.copy(pos); let t = t0;
    for (let it = 0; it < 4; it++) {
        look.y = mid.y - A.drop * t * pos.distanceTo(mid);
        FC.fov = Math.atan(t) * 360 / Math.PI; FC.updateProjectionMatrix(); FC.lookAt(look); FC.updateMatrixWorld();
        let m = 0; for (const p of pts) { fv.copy(p).project(FC); m = Math.max(m, Math.abs(fv.x) / bx, Math.abs(fv.y) / by); }
        const nt = clamp(t * Math.max(0.5, m), t0, t1);
        if (Math.abs(nt - t) < 0.002) break;
        t = nt;
    }
    return [pos, look, t];
}
function evWant(TW) {
    let [p, l, t] = evFrame(CAM.whoSet, CAM.rock, TW); const u = CAM.whoPrev ? (clock - CAM.whoAt) / 0.6 : 1;
    if (u < 1) { const [p0, l0, t0] = evFrame(CAM.whoPrev, CAM.rockPrev, TW), e = ease3(clamp(u)); p = p0.lerp(p, e); l = l0.lerp(l, e); t = t0 + (t - t0) * e; }
    const g = 1 - ease3(clamp((clock - CAM.gapAt) / 0.6)); p.addScaledVector(CAM.gap, g); l.addScaledVector(CAM.gap, g);
    CAM.tan = t;
    return [p, l];
}
// 사건 화면에 담을 것 바꾸기. 앞 넘김이 끝나기 전에 또 바뀌면(바위 연속 충돌) 그 순간 보던 자리와의 차이(gap)를 0.6초에 걸쳐 푼다 — 화면이 튀지 않게
function evSwitch(w, rock) {
    const l = evWant(stage.TW)[1];
    CAM.whoPrev = CAM.whoSet; CAM.rockPrev = CAM.rock; CAM.whoAt = clock; CAM.whoSet = w; CAM.rock = rock; CAM.gap.set(0, 0, 0);
    const g = l.sub(evWant(stage.TW)[1]); CAM.gap.copy(g); CAM.gapAt = clock;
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
        const wb = I.warm ? 1 - ease3(clamp((D - I.card - I.warm) / I.names)) : 0;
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
        const c = V.podium.cam, z = V.podium.zoom, u = SH.pl.short ? 1 : clamp((SH.podT - z[3]) / z[4]), e = ease3(u), d0 = C.FIN - SH.start + PODIUM.at, out = SH.target > 3 ? 1 : 0, PL = stage.PODL + V.podium.wide[1] * out * e, back = Math.max(Math.max(0, SH.N - 6) * 0.35, V.podium.wide[0] * out);
        pos = at(d0 + z[0] + (c[0] + back - z[0]) * e, PL, PODIUM.h[0] + z[1] + (c[1] - PODIUM.h[0] - z[1]) * e); look = at(d0 - back * 0.3 * e, PL - c[2] * e, PODIUM.h[0] + z[2] + (0.35 - z[2]) * e); CAM.fovOv = c[3];
        if (SH.heroW > 0) {   // 확정 뒤: 당첨 동물 앞으로 다가간다
            const H = V.podium.hero, R = SH.hero, p = R.g.position, o = C.path(C.FIN + PODIUM.at, PL, P4), h = ease3(SH.heroW);
            pos.lerp(tv2.set(p.x + o.tx * H[0], p.y + H[1], p.z + o.tz * H[0]), h); look.lerp(tv2.set(p.x, p.y + R.top * H[2], p.z), h);
        }
    } else if (CAM.shot === 'ev' || CAM.shot === 'run') {
        // 사건·평소(마지막 직선은 당첨 다툼 무리): 담을 동물(director 가 whoSet 을 채운다)이 다 들어오게 이 컷의 각도(CAM.ang)로
        [pos, look] = evWant(TW);
    } else if (CAM.shot === 'stopWide') {
        const ds = RS.run.map(r => r.d), lo = Math.min(...ds), hi = Math.max(...ds), c = (lo + hi) / 2, sp = Math.max(10, hi - lo + 6);
        pos = at(c - sp * 0.1, -4 - sp * 0.3, 5 + sp * 0.3); look = at(c, TW / 2 - 1, 0.3);
    } else {
        const [c0, ld, lc] = packD(); if (camOff == null) camOff = c0 - ld; let c = ld + camOff;
        if (CAM.shot === 'high') { const m = mineIn(), k = V.cam.mine[3]; if (m >= 0) c = clamp(c, RS.run[m].d - k, RS.run[m].d + k); pos = at(c + V.high[0], V.high[1], V.high[2]); look = at(c + 1, TW / 2 - 1, 0); }
        else if (CAM.shot === 'finish') {
            // 결승선 위 높은 대각선(2D 위에서 보기처럼): 결승선을 사이에 두고 들어오는 무리와 넘은 동물의 간격이 한눈에 보인다
            const F = V.finCam;
            pos = at(SH.L + F.pos[0], F.pos[1], F.pos[2]); look = at(SH.L + F.look[0], TW / 2 + F.look[1], F.look[2]); CAM.fovOv = F.fov;
        } else {   // follow — 앞 바깥 약간 위(약 30°)
            const r = RS.run[CAM.who >= 0 ? CAM.who : RS.order[0]], jy = r.y;
            pos = at(r.d + 2.6, r.lane + 3.4, 3.1 + jy * 0.5); look = at(r.d - 0.3, r.lane, 0.7 + jy * 0.7);   // 0.7: 'N등 ★당첨' 표와 이름표가 위쪽 검은 띠에 안 걸리게
        }
    }
    return [pos, look];
}
function camera(dt) {
    if (SH && RS.run.length && camOff != null && SH.phase === 'race') { const [c0, ld] = packD(); camOff += (c0 - ld - camOff) * (1 - Math.exp(-dt * 1.5)); }
    const [p, l] = camWant();
    // 사건·평소 화면: 보는 점은 그대로 따라가고 카메라 거리·각도(카메라 − 보는 점)만 부드럽게 — 담는 동물이 벌어졌다 좁혀질 때 화면이 들썩이지 않게(사용자 2026-12-15)
    const ride = CAM.shot === 'ev' || CAM.shot === 'run';
    if (ride) {
        tv.subVectors(p, l);
        if (CAM.cut || !CAM.offOn) { CAM.off.copy(tv); CAM.tanS = CAM.tan; CAM.offOn = true; CAM.offK = 3; }
        else { CAM.offK += ((CAM.whoSet.near ? 6 : 3) - CAM.offK) * Math.min(1, dt * 4); const k = 1 - Math.exp(-dt * CAM.offK); CAM.off.lerp(tv, k); CAM.tanS += clamp((CAM.tan - CAM.tanS) * k, -V.cam.zoom * dt, V.cam.zoom * dt); }   // 바위에 맞은 동물에게는 조금 더 빨리 다가간다(서서히 빨라지게)
        p.copy(l).add(CAM.off);
    } else CAM.offOn = false;
    CAM.pos.copy(p); CAM.look.copy(l);
    for (const o of stage.inner) o.visible = CAM.shot !== 'high';   // 출발 뒤 위에서 볼 때는 안쪽 깃대·거리 기둥·결승문·나무가 카메라 코앞을 지나간다 — 그 화면 동안만 뺀다
    cam.position.copy(CAM.pos); cam.lookAt(CAM.look);
    // 단상 + 전광판: 단상 그림을 전광판 반대쪽(PC 왼쪽·폰 아래)으로 민다. 당첨 조명 때는 다시 가운데
    const bw = SH && SH.phase === 'podium' ? (SH.boardW || 0) * (1 - ease3(SH.heroW || 0)) : 0;
    if (SH && SH.phase === 'race') { const w = boxW, h = boxH, [cx, cy] = clearOf(); cam.setViewOffset(w, h, -w * cx / 2, h * cy / 2, w, h); }   // 그림 가운데를 순위 목록·자막 밖 남은 자리 가운데로
    else if (bw > 0) { const w = boxW, h = boxH, [ox, oy] = cam.aspect < 1.1 ? V.podium.board.phone : V.podium.board.pc; cam.setViewOffset(w, h, w * ox * bw, h * oy * bw, w, h); }
    else if (cam.view && cam.view.enabled) cam.clearViewOffset();
    let fov = CAM.fovOv || { follow: 38, finish: 26 }[CAM.shot] || 40;
    cam.fov = ride ? Math.atan(CAM.tanS) * 360 / Math.PI : effFov(fov);   // 폰 세로 칸: 가로로 담는 폭을 산삼(16:9)에 가깝게
    cam.updateProjectionMatrix();
    { const h0 = V.tag.h * Math.min(1, Math.tan(cam.fov * Math.PI / 360) / V.tag.t); for (const R of runners) { const m = R.tag.material.map.image, h = h0 * (R.mine ? V.tag.me : 1); R.tag.scale.set(h * m.width / m.height, h, 1); tagAt(R); if (R.mine) arrowAt(R, h); } }   // 화각이 좁아도 이름표가 화면에서 커지지 않게
    sun.position.set(CAM.look.x + 25, 40, CAM.look.z + 18); sun.target.position.copy(CAM.look);
}
// 경주 중 컷 계획(판마다 한 번, 경주 기록과 재생 계획만 읽어 되감아도 같다): 출발 화면 뒤부터 결승 화면 앞까지를 컷으로 나누고 컷마다 각도를 고른다.
// 컷 = { a, b(보이는 초), S(사건 화면, 없으면 평소), tgt(마지막 직선 — 당첨 다툼 무리), ang, set(평소 화면이 담을 동물 — 컷 동안 그대로) }
function camPlan(sh) {
    const K = V.cam, pl = sh.pl, tl = sh.tl, N = sh.N, TW = C.trackW(sh.NL), fz = TT.finZone * PACE, P = [], buf = {}, segs = [];
    const pos = rd => { const t = TM.raceAt(pl, rd); for (let i = 0; i < N; i++) P[i] = TM.posAt(tl, i, t, P[i]); return t; };
    const slot = [Math.max(0, Math.min(sh.target - 2, N - 2)), Math.min(N, sh.target + 1)];   // 당첨 다툼 무리 등수(tgtGroup 과 같다)
    // 그 무리가 결승 m 앞에 오는 때
    const when = m => {
        for (let rd = 0; rd < pl.raceS; rd += 0.05) { const t = pos(rd), o = TM.orderAt(tl, t, sh.place, buf).slice(slot[0], slot[1]).filter(i => tl.finT[i] > t * 1000); if (!o.length || Math.max(...o.map(i => P[i].d)) > sh.L - m) return rd; }
        return pl.raceS;
    };
    const T0 = V.burst.hold + V.burst.pack, end = when(pl.short ? V.finCam.shortM : fz * 0.55), str = when(fz * 2.2);
    // 사건 사이가 한 컷보다 짧으면 앞 컷을 늘리고, 길면 every 초쯤으로 고르게 나눈다
    const fill = (a, b) => {
        const g = segs[segs.length - 1];
        if (b - a < K.min) { if (!g || g.S && g.b < g.S.b) return a; g.b = b; return b; }   // 일찍 끊은 사건 화면은 다시 늘리지 않고 다음 컷을 당긴다
        for (let n = Math.max(1, Math.round((b - a) / K.every)), k = 0; k < n; k++) segs.push({ a: a + (b - a) * k / n, b: a + (b - a) * (k + 1) / n, S: null });
        return b;
    };
    // 사건 화면이 끝나는 때: 볼 것을 보여 준 뒤(see 초) 담는 동물이 무리에서 떨어지면 거기서 끊는다 — 넘어진 동물에 남아 빈 주로만 비추지 않게(사용자 2026-12-22 '카메라가 불필요한 것을 본다'). 큰 기술 컷인은 그대로
    const left = (S, a) => {
        if (S.ev.some(q => sh.cutQ.has(q))) return S.b;
        for (let rd = a + K.min; rd < S.b; rd += 0.1) {
            const past = S.seq.filter(x => x.D <= rd), x = past[past.length - 1]; if (!x || rd < x.D + K.see) continue;
            pos(rd); const lone = i => P.filter(p => p.d > P[i].d + K.pack).length > N / 2;
            // 남은 사건도 처진 동물끼리의 일이면 기다리지 않는다
            if ((x.who.length ? x.who : S.who).some(lone) && S.seq.every(y => y.D <= rd || y.who.length && y.who.every(lone))) return rd;
        }
        return S.b;
    };
    let c = 0;
    for (const S of pl.shots) { if (S.a >= end) break; c = segs.length || S.a > T0 ? fill(Math.max(c, T0), S.a) : S.a; segs.push({ a: c, b: c = left(S, c), S }); }
    fill(Math.max(c, T0), end);
    // 컷 동안 w 를 이 각도로 찍을 때 못 보는 비율(0~1): 0.25초마다 너무 멀어졌거나, 카메라 → 담을 동물 줄에서 0.6 m 안에 다른 동물·바위가 있나
    const hidden = (g, A, all) => {
        let bad = 0, n = 0; const far = A === V.ang.chase ? K.long : g.S && !A.out ? K.front : K.pack + 1;   // 뒤에서 쫓기는 길게 벌어지면 앞쪽이 점처럼 작아진다. 앞에서는 앞쪽(맞을 동물·무리)이 크게 보여 더 길어도 된다
        for (let rd = g.a; rd < g.b; rd += 0.25) {
            const t = pos(rd), hit = g.S && hitOf(g.S, rd, sh), w = hit ? [hit.j] : all, ds = w.map(i => P[i].d), ls = w.map(i => P[i].lane), [cd, cl] = A.out ? [0, 0] : angAt(A, Math.min(...ds), ahead(Math.max(...ds), P.map(p => p.d)), (Math.min(...ls) + Math.max(...ls)) / 2, TW);
            const Q = P.concat(sh.rocks.map(B => ({ d: t >= B.t0 ? B.d : 1e9, lane: B.y + B.vy * (t - B.t0) })));
            for (const i of w) {
                const x = P[i].d - cd, y = P[i].lane - cl, q = x * x + y * y; n++;
                if (Math.max(...ds) - P[i].d > far || P[i].d - Math.min(...ds) > far || !A.out && Q.some(p => { if (p === P[i]) return false; const u = ((p.d - cd) * x + (p.lane - cl) * y) / q; return u > 0 && u < 0.95 && Math.hypot(p.d - cd - u * x, p.lane - cl - u * y) < 0.6; })) bad++;
            }
        }
        return n ? bad / n : 0;
    };
    // 던지기는 뒤에서 — 던진 쪽 너머로 날아가 맞고, 맞은 동물이 뒤로 밀려 카메라 앞에 남는다(앞에서 보면 제치고 가는 동물들에 가린다)
    const like = g => K.of[g.S.ev.some(q => tl.events[q].k === 'throw') ? 'throw' : g.S.kind] || K.of.etc;
    let turn = 0, prev = '';
    segs.forEach((g, n) => {
        g.tgt = !g.S && (g.a + g.b) / 2 >= str;
        const o = TM.orderAt(tl, pos(g.a), sh.place, buf).slice(), at0 = P.map(p => p.d);
        // 평소 화면이 담을 무리: pack m 안에 모인 동물이 많고 덜 가려지는 쪽(마지막 직선은 당첨 다툼)
        const packs = g.S ? [g.S.who] : g.tgt ? [o.slice(slot[0], slot[1])] : o.map(k => o.filter(i => at0[i] <= at0[k] && at0[i] > at0[k] - K.pack));
        const L = g.S ? like(g) : K.run.map((_, k) => K.run[(turn + k) % K.run.length]);
        const next = !g.S && segs[n + 1] && segs[n + 1].S ? like(segs[n + 1])[0] : ''; let bv = 9;   // 다음 사건이 먼저 쓸 각도는 비워 둔다
        for (const name of L) {
            if (name === prev || name === next || (name === 'side' && g.b - g.a > K.side)) continue;
            let set = null, v = 9, top = -1;
            for (const w of packs) { const h = hidden(g, V.ang[name], w), q = w.length * (1 - h); if (q > top) { top = q; set = w; v = h; } }
            if (v < bv - 0.15) { g.ang = name; g.set = set; bv = v; }
        }
        prev = g.ang; if (!g.S) turn = K.run.indexOf(g.ang) + 1;
    });
    return segs;
}
// 이 사건 화면에서 지금까지 솔방울에 맞은 일(마지막 것, 없으면 undefined) — 맞은 뒤로는 던진 쪽을 놓아 주고 맞은 동물만 담는다(던진 쪽이 달려가 버려 맞은 동물이 멀어진다)
function hitOf(S, rd, sh) { const q = S.ev.filter(q => sh.tl.events[q].k === 'hitItem' && sh.pl.evDisp[q] <= rd).pop(); return sh.tl.events[q]; }
// 사건 화면 안에서 지금 담을 동물: 가장 최근 사건(지난 지 hold 초 안)과 lead 초 안에 올 사건들의 동물 — 더 앞선 사건은 놓아 준다(틈이면 다음 사건)
function shotWho(S, rd) {
    const hit = hitOf(S, rd, SH), w = [], add = x => { for (const i of x.who) if (w.indexOf(i) < 0 && !(hit && x.D <= rd && i === hit.i && x.who.includes(hit.j))) w.push(i); if (x.r) w.rock = true; };
    let cur = null;
    for (const x of S.seq) if (x.D <= rd && rd <= x.D + x.h) cur = x;
    if (cur) add(cur);
    // 바위에 누가 맞은 뒤로는 이 화면이 끝날 때까지 틀에서 바위를 빼고 맞은 동물 쪽으로 다가간다(다음 동물도 바위 곁에서 맞으니 바위는 어차피 보인다)
    const near = S.ev.some(q => SH.tl.events[q].k === 'knock' && SH.pl.evDisp[q] <= rd);
    for (const x of S.seq) if (x.D > rd && x.D - (near ? V.ev.nearLead : TM.DIR.lead) <= rd) add(x);
    if (!w.length) add(S.seq.find(x => x.D > rd) || S.seq[S.seq.length - 1]);
    if (!w.length) w.push(...S.who);   // 바위만 있는 사건: 아직 멀거나 나오기 전이라 맞을 동물도 같이 담는다
    if (near) { w.rock = false; w.near = true; }
    return w;
}
// 바위가 카메라와 지금 나가떨어지는 동물(머리·몸) 사이를 가로막으면 비치게, 벗어나면 되돌린다. 얼마나 가리는지는 그 순간 자리로 정하고 조금 늦게 따라간다(화면이 바뀌거나 이동하면 바로)
function rockFade(dt) {
    for (const B of SH.rocks) {
        const M = B.m, u = M.userData; if (!B.on) { u.a = null; continue; }
        let hide = 0;
        for (const R of runners) {
            if (RS.run[R.i].st !== 'knock') continue;
            for (const o of [R.head, R.model]) {
                o.getWorldPosition(tv).sub(cam.position); if (o === R.model) tv.y += R.top * 0.3;
                tv2.copy(M.position).sub(cam.position); const k = tv2.dot(tv) / tv.lengthSq(); if (k <= 0 || k >= 1) continue;
                hide = Math.max(hide, 1 - ease3(clamp((tv2.addScaledVector(tv, -k).length() - B.r) / (R.top * 0.5))));
            }
        }
        const want = 1 - (1 - V.rock.see) * hide;
        u.a = u.a == null || CAM.cut ? want : u.a + (want - u.a) * (1 - Math.exp(-dt / V.rock.fade));
        M.material.opacity = u.a; M.material.depthWrite = u.a > 0.99; M.castShadow = u.a > 0.6;   // 비치는데 그림자만 진하면 땅에 구멍처럼 보인다
    }
}
// 경주 화면에서 담는 동물(CAM.whoSet)이 아닌 동물이 카메라 코앞에 크게 오거나 담는 동물 앞을 가로막으면 이름표·장비·그림자까지 지웠다가 벗어나면 되돌린다. 컷이 바뀌면 바로 그 값으로(rockFade 와 같은 꼴)
function nearFade(dt) {
    const K = V.veil, shot = CAM.shot === 'ev' || CAM.shot === 'run', tan = Math.tan(cam.fov * Math.PI / 360);
    for (const R of runners) {
        let hide = 0;
        if (shot && !CAM.whoSet.includes(R.i)) {
            tv2.copy(R.g.position).sub(cam.position); tv2.y += R.top * 0.5;
            hide = ease3(clamp((R.top / (2 * tan * tv2.length()) - K.big[0]) / (K.big[1] - K.big[0])));
            for (const i of CAM.whoSet) {
                const T = SH.byIdx[i]; tv.copy(T.g.position).sub(cam.position); tv.y += T.top * 0.5;
                const k = tv2.dot(tv) / tv.lengthSq(); if (k <= 0 || k >= 0.92) continue;
                hide = Math.max(hide, 1 - ease3(clamp((tv.multiplyScalar(k).distanceTo(tv2) - R.top * 0.35) / (R.top * 0.35))));
            }
        }
        const want = 1 - (1 - K.see) * hide, a = R.veil;
        setVeil(R, CAM.cut || CAM.whoSet.includes(R.i) ? want : a + clamp(want - a, -dt / K.t, dt / K.t));
    }
}
function setVeil(R, a) {
    R.veil = R.actor.veil.value = R.tag.material.opacity = a; R.arrow.visible = R.mine && a > 0.5;
    if (R.shade !== a > 0.5) { R.shade = a > 0.5; R.casts.forEach(o => { o.castShadow = R.shade; }); }
    if (R.shade) return;
    R.stars.visible = false; if (R.daze) R.daze.visible = false; if (R.held) R.held.visible = false;
    R.jets.forEach(j => { j.visible = false; });
}
function director(rd) {
    const L = SH.L, fz = TT.finZone * PACE;
    if (SH.finished.every(Boolean)) {
        if (CAM.shot === 'finish' && clock - (SH.allFinClock || 0) < V.finCam.hold && runners.some(R => onScreen(R.i))) return;   // 마지막 'N등'까지 결승선 위에서 보여 준다(다 나가고 빈 트랙만 남으면 바로 넘어간다)
        const w = SH.tl.finishOrder[SH.target - 1];   // 당첨 동물(단독판은 1등) — 이 방은 N등이 당첨이라
        if (RS.run[w].st === 'stop') { if (CAM.shot !== 'stopWide') camShot('stopWide', true); }
        else if (CAM.shot !== 'follow' || CAM.who !== w) camShot('follow', true, w);
        return;
    }
    if (CAM.shot === 'finish') return;
    // 결승 화면·마지막 직선은 1등이 아니라 당첨 등수 다툼 무리가 가까워질 때
    if (tgtSpan()[0] > L - (SH.pl.short ? V.finCam.shortM : fz * 0.55)) { camShot('finish', true); return; }
    // 컷 계획(camPlan — 모두 같은 때): 사건 화면이면 그 사건 동물(·바위)을, 아니면 그 컷의 무리를 담는다
    let g = null; for (const x of SH.pl.segs) if (x.a <= rd) g = x;
    if (!g) { const s = rd < V.burst.hold ? 'burst' : 'high'; if (CAM.shot !== s) camShot(s, true); return; }   // 출발 → 잠깐 위에서 무리
    const S = g.S, w = withMine(S ? shotWho(S, rd) : packOf(g.tgt ? frontWho() : CAM.seg === g ? CAM.whoSet : g.set), S || g.tgt), B = w.rock && SH.rocks.find(b => b.d === S.rock), rock = B && (B.on || RS.t < B.t0 && RS.t > B.t0 - 1.2) ? B : null;   // 바위는 나오기 직전부터 틀에 넣는다(더 일찍 넣으면 빈 자리만 비춘다)
    if (S && S.rock != null && g.ang !== 'side') w.all = S.who;
    if (CAM.seg !== g) { camShot(S ? 'ev' : 'run', true); CAM.seg = g; CAM.ang = g.ang; CAM.whoSet = w; CAM.rock = rock; CAM.whoPrev = null; }
    else if (w.join() !== CAM.whoSet.join() || rock !== CAM.rock) evSwitch(w, rock);
}
// 큰 화면에 이 동물이 잘 보이나: 몸 가운데가 순위 목록·자막 밖이고, 키(발 ~ 머리)가 화면 높이의 minH 이상이고, 가려서 지우지 않았을 때
function wellShown(i, minH) {
    const R = SH.byIdx[i], [cx, cy] = clearOf(); if (!R || R.veil < 0.5) return false;
    tv.copy(R.g.position); tv.y += R.top * 0.5; tv.project(cam);
    if (tv.z >= 1 || tv.x < 2 * cx - 1 || tv.x > 0.95 || tv.y < 2 * cy - 1 || tv.y > 0.85) return false;
    tv.copy(R.g.position).project(cam); const y0 = tv.y; tv.copy(R.g.position); tv.y += R.top; tv.project(cam);
    return (tv.y - y0) / 2 >= minH;
}
// 내 동물 순위: 바뀐 순서가 V.mine.settle 초(경주 시각) 그대로면 순위 목록에 화살표
function trackMine() {
    const M = SH.my; if (!M || SH.finished[M.i]) return;
    const rk = RS.order.indexOf(M.i);
    if (M.rk < 0) { M.rk = rk; return; }
    if (rk === M.rk) { M.pend = -1; return; }
    if (rk !== M.pend) { M.pend = rk; M.since = RS.t; return; }
    if (RS.t - M.since < V.mine.settle) return;
    const down = rk > M.rk, other = RS.order[down ? rk - 1 : rk + 1];
    M.rk = rk; M.pend = -1;
    chipMark(M.i, down ? 'dn' : 'up'); if (other != null) chipMark(other, down ? 'up' : 'dn');
}
// 순위 목록 화살표(내 줄이 밀리면 ▼, 제친 동물 줄 ▲ — 잠깐 번쩍)
function chipMark(i, cls) {
    const e = hud.chipEl[i]; if (!e) return;
    e.classList.remove('up', 'dn'); void e.offsetWidth; e.classList.add(cls); e._mk = clock + V.mine.chip;
}
// 평소 컷 도중 혼자 처진 동물(넘어짐 등)은 놓아 준다 — 무리가 작아지지 않게
function packOf(w) { const ds = w.map(i => RS.run[i].d).sort((a, b) => a - b), m = ds[ds.length >> 1]; return w.filter(i => RS.run[i].d > m - V.cam.pack); }
const mineIn = () => SH.my && !INS.layout && !SH.hl && !SH.finished[SH.my.i] ? SH.my.i : -1;   // 큰 화면에 꼭 담을 내 동물
// 작은 화면(V.inset)이 없는 칸(폰·작은 창)에서는 내 동물을 큰 화면에 같이 담는다(사용자 2026-12-23 '내 말이 뭔지 알 수가 없어'). 사건·당첨 다툼(keep)에서 너무 멀면 그대로 두고, 평소 화면이면 내 동물 둘레 무리로 바꾼다
function withMine(w, keep) {
    const m = mineIn(); if (m < 0 || w.includes(m)) return w;
    const d = RS.run[m].d, ds = w.map(i => RS.run[i].d), far = V.cam.mine[CAM.whoSet.includes(m) ? 1 : 0];
    if (d > Math.min(...ds) - far && d < Math.max(...ds) + far) w.push(m);
    else if (!keep) return RS.order.filter(i => Math.abs(RS.run[i].d - d) < V.cam.pack);
    return w;
}
// 마지막 직선 화면: 당첨 다툼 무리 중 아직 안 들어온 동물(다 들어왔으면 당첨 칸 동물)
function frontWho() { const w = tgtGroup().filter(i => !RS.run[i].fin); return w.length ? w : [RS.order[SH.target - 1]]; }
// ─── 경주 중 사건을 화면으로(산삼 react·TALK) ─────────────────
// 받침에 맞춘 조사만 — 사전 문장의 {iga}·{eulreul}·{eunneun} 자리에 넘긴다. 한글이 아니면 '이(가)' 꼴
function particle(word, withFinal, without) {
    const ch = String(word).charCodeAt(String(word).length - 1);
    if (!(ch >= 0xac00 && ch <= 0xd7a3)) return withFinal + '(' + without + ')';
    return (ch - 0xac00) % 28 ? withFinal : without;
}
// 자막 속 이름 하나: {name} + 그 이름 뒤 조사(동물 이름 기준)
function who(i) {
    const n = animalName(i);
    return { name: nm(i), iga: particle(n, '이', '가'), eulreul: particle(n, '을', '를'), eunneun: particle(n, '은', '는') };
}
// 실황 한 줄(사전 derby.cast.<종류>) — 이름 하나짜리 사건. 도장(derby.stamp)·머리 위 짧은 글(derby.badge)은 있는 것만
const TALK = { trip: 1, stumble: 1, dizzy: 1, knock: 1, jump: 1, boulder: 1, taunt: 1, tired: 1, boost: 1, leap: 1 };
const STAMP = { trip: 'red', stumble: 'red', dizzy: 'red', knock: 'red', jump: 'gold', boulder: 'red', taunt: 'red', boost: 'gold', leap: 'gold' };
// 머리 위 배지: 아이템은 그 물건 그림, 기술은 별 + 기술 이름, 나머지는 짧은 글(derby.badge). 색 = 공격(빨강)·자기(금)·막기(청록)
const BADGE = {
    trip: ['', 'attack'], stumble: ['', 'attack'], dizzy: ['', 'attack'], knock: ['', 'attack'], jump: ['', 'self'],
    taunt: ['', 'self'], boost: ['boost', 'self'], leap: ['', 'self']
};
const skillName = name => tr('derby.skill.' + (SH.skillId[name] || 'lead'));
function react(e, loud, q) {
    const i = e.i;
    if (e.k === 'finish') {   // 결승선을 넘는 순간 머리 위에 'N등' — 당첨 등수는 빨갛게 'N등 ★당첨'
        SH.finished[i] = true;
        if (SH.finished.every(Boolean)) SH.allFinClock = clock;
        const pe = hud.placeEl[i]; if (pe) { pe.textContent = tr(e.place === SH.target ? 'derby.place.win' : 'derby.place.rank', { n: e.place }); pe.className = 'pl on' + (e.place === SH.target ? ' sel' : ''); }
        if (e.place === SH.target) { SH.fin = 2; on(hud.rush, false); }   // 결승 다툼 화면도 당첨 등수에서 끝난다
    }
    if (!loud) return;
    if (!quiet && eventCb) try { eventCb({ type: e.k, i, j: e.j, place: e.place, cut: SH.cutQ.has(q) }); } catch (err) { console.error(err); }   // 효과음(js/derby.js) — i·j = 그 동물·상대
    const R = SH.byIdx[i];
    if (e.k === 'skill') { const sn = skillName(e.name); say(tr('derby.cast.skill', { name: nm(i), skill: esc(sn) })); if (!SH.cutQ.has(q)) headBadge(i, 'skill', shortName(sn, 7), 'self'); return; }   // 컷인 없는 기술(작은 기술·화면을 못 받은 큰 기술)은 머리 위 배지
    if (e.k === 'item') {
        say(tr(e.kind === 'throw' ? 'derby.cast.itemThrow' : 'derby.cast.itemOther', { name: nm(i) }));
        headBadge(i, e.kind, '', e.kind === 'boost' ? 'self' : 'attack');
        return;
    }
    if (e.k === 'throw') {   // 던지는 순간 손 쪽이 번쩍
        stamp(tr('derby.stamp.throw'), 'red'); say(tr('derby.cast.throw', who(e.j)));
        const S = R.top * V.item.meteor; headTop(R, S, tv); HF.glow(tv.clone(), S * 2, HC.gold); HF.hit(tv.clone(), 0.6);   // 머리 위 메테오가 봉 하고 떠난다
        return;
    }
    if (e.k === 'hitItem') {
        const v = SH.byIdx[e.j], H = V.item.hit; tv.copy(v.g.position); tv.y = v.top * 0.6; HF.hit(tv.clone(), H[0]); HF.glow(tv.clone(), 0.6, HC.orange); HF.dust(v.g.position, H[1]); flash(0.35);   // 충격은 맞은 동물 몸 너비 안쪽만
        stamp(tr('derby.stamp.hit'), 'red'); headBadge(e.j, 'throw', tr('derby.badge.hit'), 'attack'); say(tr('derby.cast.hit', { name: nm(e.j) })); return;
    }
    if (e.k === 'dodge') { stamp(tr('derby.stamp.dodge'), 'gold'); headBadge(i, '', tr('derby.badge.dodge'), 'guard'); say(tr('derby.cast.dodge', { name: nm(i) })); return; }
    if (e.k === 'miss') { say(tr('derby.cast.miss')); return; }
    if (e.k === 'late') { say(tr('derby.cast.late', { name: nm(i) })); stamp(tr('derby.stamp.late'), 'red'); headBadge(i, '', tr('derby.badge.late'), 'attack'); return; }
    if (e.k === 'lead') { say(tr('derby.cast.lead', { name: nm(i) })); if (R.mine) stamp(tr('derby.room.lead'), 'gold'); return; }
    if (e.k === 'finish') {
        const T = SH.target, tg = e.place === T && SH.N > 1;
        if (e.place === 1 && !tg) { say(tr('derby.cast.first', { name: nm(i) })); flash(0.3); }
        else if (e.place <= 3 && e.place < T) say(tr('derby.cast.placed', { n: e.place, name: nm(i) }));   // 당첨 뒤에 들어온 등수는 말하지 않는다 — 'N등 ○○! ○○님 당첨입니다!' 를 덮어 버린다
        if (tg) {   // 당첨 등수로 들어온 동물: 번쩍 + 금빛 터짐 + 큰 도장(사진 판정이면 그 도장)
            flash(0.55);
            if (SH.pl.photo) { SH.photoShown = true; stamp(tr('derby.stamp.photo'), 'gold'); }
            else stamp(tr('derby.place.win', { n: e.place }), 'sel');
            const p = whoText(R); say(tr('derby.room.' + (!p ? 'finish' : R.pickers.length > 1 ? 'finishTie' : 'finishWin'), { n: e.place, name: nm(i), who: esc(p) }));
            if (finaleCb) try { finaleCb(); } catch (err) { console.error(err); }   // 효과음 — 당첨 확정 순간
        }
        return;
    }
    if (e.k === 'bump') {   // 몸 부딪힘(계산이 정한 밀린 쪽 i·민 쪽 j): 밀린 쪽은 바깥으로 기울며 눌리고 민 쪽은 어깨를 들이민다. 맞닿은 자리에 작은 별·발밑 먼지(달리는 둘을 따라간다), 머리 위 '밀림!' — 화면은 빼앗지 않는다
        const W = SH.byIdx[e.j], hard = e.p > 1; pack.bump(R.body, W.body, e.s, hard); headBadge(i, '', tr('derby.badge.bump'), 'attack');
        if (!RS.run.length || Math.abs(RS.t - e.t / 1000) > 0.3) return;   // 건너뛰어 온 장면이면 몸이 아직 옛 자리라 별·먼지는 띄우지 않는다
        const a = R.g.position, b = W.g.position, v = RS.run[e.j].v * TM.DIR.pace, vx = Math.sin(W.yaw) * v, vz = Math.cos(W.yaw) * v, n = HF.live.length;
        HF.hit(tv.copy(a).add(b).multiplyScalar(0.5).setY(a.y + (R.top + W.top) * 0.28).clone(), hard ? 1.35 : 0.95);
        for (const h of HF.live.slice(n)) { const u = h.upd; h.upd = (k, o, dt) => { u(k, o, dt); o.position.x += vx * dt; o.position.z += vz * dt; }; }
        puff((a.x + b.x) / 2, (a.z + b.z) / 2, hard ? 6 : 4, SH.course.mud ? 0x6a4a30 : 0xd8b892, hard ? 1 : 0.7, vx * 0.7, vz * 0.7);
        return;
    }
    if (!TALK[e.k]) return;
    say(tr('derby.cast.' + (e.k === 'leap' && SH.leapLow[q] ? 'leapHop' : e.k), i != null ? { name: nm(i) } : null));   // 막은 동물이 없던 뛰기는 '깡충 가속'(V.leap)
    if (STAMP[e.k]) stamp(tr('derby.stamp.' + e.k), STAMP[e.k]);
    const b = BADGE[e.k]; if (b && i != null) headBadge(i, b[0], b[0] ? '' : tr('derby.badge.' + e.k), b[1]);
    if (e.k === 'knock') puff(R.g.position.x, R.g.position.z, 3, 0xc9a37a, 0.9);   // 맞는 순간 작게 — 큰 흙먼지는 엉덩방아 순간(knockFx), 넘어짐은 땅에 닿는 순간(tripFx)
    if (e.k === 'leap') HF.dust(R.g.position, SH.leapLow[q] ? 0.6 : 1.1);
}
// 동물(·주로 위 한 점)이 지금 화면 안인가(바로 앞 그림의 카메라로)
function inView(v) { v.project(cam); return v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05; }
function onScreen(i) { const R = SH.byIdx[i]; if (!R) return false; tv.copy(R.g.position); tv.y += R.top * 0.5; return inView(tv); }
function onScreenAt(d, lane, y) { return inView(at(d, Math.max(-1, lane), y)); }
// 당첨 자리 주인이 바뀜(js/derby-timing.js passes): 'A가 B를 제쳤습니다! 이제 3등은 A!' + 머리 위 ▲·▼
function passCall(p) {
    emitCue('pass');
    const tw = tgtWord();
    say(tr('derby.cast.pass', { up: nm(p.up), down: nm(p.down), eulreul: who(p.down).eulreul, target: tw, eunneun: particle(tw, '은', '는'), slot: nm(p.slot) }));
    headBadge(p.up, '', '▲', 'self'); headBadge(p.down, '', '▼', 'attack');
}
// 자리 중계(산삼 그대로 고정 해시로 문장 고르기). 번갈아 내 동물(고른 사람에게만 — 없으면 마지막 구간에 당첨 자리 주인)도 부른다
function callPositions() {
    const o = RS.order, a = RS.run[o[0]], b = RS.run[o[1]];
    if (!b) return;
    const pick = x => x[Math.floor(hash(SH.lastPos * 13.7 + o[0]) * x.length)];
    const g = (a.d - b.d) / PACE, A = who(o[0]), B = who(o[1]);
    const pair = { a: A.name, b: B.name, iga: B.iga }, one = { name: A.name, iga: A.iga };
    let line = g < 0.8 ? pick([tr('derby.cast.side', pair), tr('derby.cast.close', pair)])
        : g < 3 ? pick([tr('derby.cast.chase', pair), tr('derby.cast.behind', pair)])
            : pick([tr('derby.cast.alone', one), tr('derby.cast.away', one)]);
    if ((SH.sayFlip ^= 1)) {
        const M = SH.my, k = M ? o.indexOf(M.i) : -1, me1 = M && { ...who(M.i), target: tgtWord() };
        if (M && !SH.finished[M.i]) line = k === 0 ? tr('derby.room.meLead', me1) : k === SH.target - 1 ? tr('derby.room.meSlot', me1)
            : k <= 2 && k < SH.N - 1 ? pick([tr('derby.room.meNear', me1), tr('derby.room.meClose', me1)]) : pick([tr('derby.room.meMid', me1), tr('derby.room.meBack', me1)]);
        // '지금 꼴찌는 ○○' 은 마지막 구간(선두가 V.spurt — 진행 막대의 스퍼트 칸)에서만 — 초반엔 뜻이 없다(사용자 2026-12-15)
        else if (SH.N > 2 && a.d > SH.L * (1 - V.spurt)) { const tw = tgtWord(); line = tr('derby.cast.slotNow', { target: tw, eunneun: particle(tw, '은', '는'), name: nm(o[SH.target - 1]) }); }
    }
    say(line);
}

// ─── 몸 맞추기 ─────────────────────────────────────────
const DIRT = 0.045;   // 흙길 윗면 높이 m(derby-3d-world.js 흙 0.04·흰 줄 0.05) — 동물은 이 위에 선다(0 에 세우면 발이 묻힌다, 사용자 2026-12-20)
// 화면 = 결과(사용자 2026-12-22): 계산의 d 는 몸 가운데가 아니라 코끝으로 그린다 — 동물마다 코 길이(R.nose)가 달라 큰 동물 코가 먼저 결승선에 닿아 보이면 안 된다.
// 출발문 안에서는 몸 가운데(칸에 맞게), 출발 뒤 NOSE_RAMP m 동안 서서히 코끝으로 옮긴다(그림만 — 계산·순서는 그대로)
const NOSE_RAMP = 20;
const bodyD = (R, d) => d - R.nose * clamp(d / NOSE_RAMP);
function placeAt(R, d, lane, y) { const o = C.path(SH.start + bodyD(R, d), lane, P3); R.g.position.set(o.x, DIRT + y, o.z); R.g.rotation.set(0, R.yaw = Math.atan2(o.tx, o.tz), 0); return { tx: o.tx, tz: o.tz }; }
function resetBody(R) { R.sway.restore(); R.piv.rotation.set(0, 0, 0); R.piv.position.set(0, R.top * 0.45, 0); R.model.scale.setScalar(R.s); R.stars.visible = false; if (R.daze) R.daze.visible = false; if (R.look) R.look(); if (R.pose.tuck) R.pose.tuck(0); }
function feetAt(R, k, out) { const f = R.g.position, s = k ? 1 : -1, yaw = R.g.rotation.y; return out.set(f.x + Math.cos(yaw) * 0.12 * s - Math.sin(yaw) * 0.1, f.y + 0.05, f.z - Math.sin(yaw) * 0.12 * s - Math.cos(yaw) * 0.1); }
// 방향 바꿈(달리기 생기 — 그림만): 경주 기록에서 dt 초 뒤(앞이면 +, 지나온 길이면 −) 자리가 몸 방향에서 옆으로 꺾인 각. 머리는 갈 쪽을 먼저 보고 꼬리는 지나온 쪽에 남는다(되감기에도 같다)
const TURN = { ahead: 0.35, behind: 0.3, min: 1.2, p: {}, o: {} };
function turnAt(R, rt, dt, tx, tz) {
    const p = TM.posAt(SH.tl, R.i, Math.max(0, rt + dt), TURN.p), o = C.path(SH.start + bodyD(R, p.d), p.lane, TURN.o), g = R.g.position, s = Math.sign(dt);
    const dx = (o.x - g.x) * s, dz = (o.z - g.z) * s;
    return Math.atan2(dx * tz - dz * tx, Math.max(TURN.min, dx * tx + dz * tz));
}
// 걸음 세기: 느리면(출발·다시 출발) 보폭이 짧아 잰걸음 — STEPS.v 아래에서만, 평소엔 거리 그대로. 경주 기록에서 한 번 세어 두므로 되감기에도 같다. 돌려주는 것 [달린 거리를 걸음으로 친 값, 지금 몇 배 잰걸음인지]
const STEPS = { v: 6, pow: 0.8, min: 0.5 };
function stepsAt(R, rt) {
    const tl = SH.tl, F = tl.frames, n = F.length - 1, o = R.i * 3, D = k => F[clamp(k, 0, n)][o] / 100;
    if (!R.steps || R.steps.tl !== tl) {
        const Q = F.map((_, k) => Math.max(1, STEPS.v / Math.max(STEPS.min, Math.abs(D(k + 1) - D(k - 1)) * 500 / tl.sampleMs)) ** STEPS.pow), S = [0];
        for (let k = 0; k < n; k++) S.push(S[k] + (D(k + 1) - D(k)) * (Q[k] + Q[k + 1]) / 2);
        R.steps = { tl, Q, S };
    }
    const { Q, S } = R.steps, x = clamp(rt * 1000 / tl.sampleMs, 0, n), k = Math.min(n - 1, Math.floor(x)), u = x - k, dq = Q[k + 1] - Q[k];
    return [S[k] + (D(k + 1) - D(k)) * u * (Q[k] + dq * u / 2), Q[k] + dq * u];
}
function poseRunner(R, r, rt, calm = 1) {
    const o = placeAt(R, r.d, r.lane, r.y);
    resetBody(R);
    const st = r.st, u = r.until < Infinity ? clamp((rt - r.since) / (r.until - r.since)) : 0, el0 = rt - r.since;
    const vn = r.v / PACE * 1.45, intensity = clamp((vn - 2.45) / 2.65), load = clamp(0.19 + 0.77 * clamp((vn - 2.9) / 2.45)) * clamp(vn / 2.25);
    const b = R.body, T = PACK.turn, G = PACK.bump, turn = st === 'run' || st === 'out' ? clamp((b.lv + b.vel) / Math.max(r.v, 3) * T[0], -T[1], T[1]) : 0;   // 옆으로 가는 쪽으로 몸을 트는 각(아래 몸 충돌) — 발 길도 그만큼 비스듬히
    const runPose = (k = 1, life = 1) => {   // calm = 불꽃 질주 동안 몸 들썩임 줄이기, life = 달리기 생기 몫(넘어짐 등은 표가 덮는 만큼 뺀다)
        // 디딘 발이 붙박이게 몸이 땅 위를 실제로 간 거리를 알려 준다: 바로 뒤 1m 의 화면 거리(굽은 길 바깥 줄은 길다) ÷ 잰걸음
        const [steps, quick] = stepsAt(R, rt), p = C.path(SH.start + bodyD(R, r.d) - 1, r.lane, TURN.o), ground = Math.hypot(R.g.position.x - p.x, R.g.position.z - p.z) / quick;
        R.pose('run', rt, steps * STRIDE, intensity * k, load * k, calm, life, life ? turnAt(R, rt, TURN.ahead, o.tx, o.tz) + turn : 0, life ? turnAt(R, rt, -TURN.behind, o.tx, o.tz) + turn : 0, ground);
        if (R.pose.jump) jumpPose(R, r, rt);
    };
    if (st === 'gate') R.pose('ready', clock + R.i * 0.37, 0, 0);
    else if (st === 'run' || st === 'jump' || st === 'leap') runPose();
    else if (st === 'trip') {   // 발이 걸려 허우적대다 철퍼덕 → 엎드려 버둥 → 짚고 일어나 도리도리 → 달리기(js/derby-motion.js TRIP_RIG — 처음·끝은 달리기 자세와 섞는다)
        const s = u * TRIP_S, w = ease3(clamp(s / 0.07)) * (1 - ease3(clamp((s - TRIP_S + 0.22) / 0.22)));
        runPose(1, 1 - w); const q = R.pose.trip(s, w);
        R.model.scale.set(R.s * (1 + q * 0.5), R.s * (1 - q), R.s * (1 + q * 0.5));   // 땅에 닿는 순간 납작(발밑 기준)
        if (R.look) R.look(R.pose.trip.face(s));
    } else if (st === 'tumble') {   // 솔방울: 움찔 → 공처럼 웅크려 뒤로 밀린 거리만큼 데굴데굴 → 철퍼덕 → 털고 일어나 달리기(js/derby-motion.js TUMBLE_RIG)
        const s = u * TUMBLE_S, w = ease3(clamp(s / 0.07)) * (1 - ease3(clamp((s - TUMBLE_S + 0.22) / 0.22))), T = tumbleFit(R, r);
        runPose(1, 1 - w); const q = R.pose.tumble(s, w, clamp((T.top - r.d) / T.D), T);
        R.model.scale.set(R.s * (1 + q * 0.5), R.s * (1 - q), R.s * (1 + q * 0.5));   // 맞는 순간·떨어지는 순간 납작(발밑 기준)
        if (R.look) R.look(R.pose.tumble.face(s));
    } else if (st === 'knock') {   // 쾅 맞아 뒤로 꺾여 날아감 → 엉덩방아·통 튐 → 벌렁 누워 버둥(X 눈) → 굴러 일어나 털고 → 달리기(js/derby-motion.js KNOCK)
        const s = u * KNOCK_S, w = ease3(clamp(s / 0.05)) * (1 - ease3(clamp((s - KNOCK_S + 0.25) / 0.25))), dz = R.pose.knock.daze;
        runPose(1, 1 - w); const q = R.pose.knock(s, w);
        R.model.scale.set(R.s * (1 + q * 0.5), R.s * (1 - q), R.s * (1 + q * 0.5));   // 엉덩이가 닿는 순간 납작(발밑 기준)
        if (R.daze && s > dz[0] && s < dz[1]) R.daze.visible = true;
        if (R.look && R.pose.knock.face) R.look(R.pose.knock.face(s));
    } else if (st === 'stumble') {   // 비틀: 발이 걸려 앞으로 휘청 → 앞발 휘저으며 한 발로 깡충깡충 균형 잡기 → 휴 → 달리기(js/derby-motion.js STUMBLE — 넘어지지 않는다, 처음·끝은 달리기 자세와 섞는다)
        const s = u * STUMBLE_S, w = ease3(clamp(s / 0.08)) * (1 - ease3(clamp((s - STUMBLE_S + 0.2) / 0.2)));
        runPose(1, 1 - w); const q = R.pose.stumble(s, w, r.v / R.s);
        R.model.scale.set(R.s * (1 + q * 0.5), R.s * (1 - q), R.s * (1 + q * 0.5));   // 깡충 디딜 때 살짝 납작(발밑 기준)
    } else if (st === 'dizzy') {   // 어지럼: 머리가 먼저 빙글 돌고 몸이 따라 비틀 → 멈춰 서다 무릎이 풀려 주저앉을 뻔 → 버티고 도리도리 → 달리기(js/derby-motion.js DIZZY_RIG — 처음·끝은 달리기 자세와 섞는다) + 머리 위 별
        const s = u * DIZZY_S, w = ease3(clamp(s / 0.14)) * (1 - ease3(clamp((s - DIZZY_S + 0.2) / 0.2)));
        runPose(1, 1 - w); const q = R.pose.dizzy(s, w);
        R.model.scale.set(R.s * (1 + q * 0.5), R.s * (1 - q), R.s * (1 + q * 0.5));
        if (R.daze) R.daze.visible = true;   // 표정이 없는 동물의 X 눈
        if (R.look) R.look(R.pose.dizzy.face(s));
        R.stars.visible = true; R.stars.children.forEach(s => { const a = s.userData.a + el0 * 6; s.position.set(Math.cos(a) * 0.32, Math.sin(el0 * 8 + s.userData.a) * 0.05, Math.sin(a) * 0.32); s.lookAt(cam.position); });
    } else if (st === 'taunt') {   // 건방 떨기: 조금 더 달리다 멈칫 → 휙 뒤돌아 동물마다 다르게 약 올리기 → 휙 돌아 달리기(js/derby-motion.js TAUNT_RIG). 도중에 끊기면 그때까지만
        const s = Math.min(el0, TAUNT_S), w = ease3(clamp(s / 0.08)) * (1 - ease3(clamp((s - TAUNT_S + 0.2) / 0.2)));
        runPose(1, 1 - w); const q = R.pose.taunt(s, w);
        R.model.scale.set(R.s * (1 + q * 0.5), R.s * (1 - q), R.s * (1 + q * 0.5));
        if (R.look) R.look(R.pose.taunt.face(s));
    } else if (st === 'out') runPose(0.8);
    else R.pose(el0 < 1.6 ? 'rest' : 'idle', el0, 0, 0);   // stop
    // 솔방울 피하기: 날아오는 쪽에서 먼 옆으로 휙 비킨다(경주 시각으로 — 컷인 느린 화면이면 같이 느리게) — 먼 쪽 다리로 박차 낮게 뛰어 가까운 다리로 디디며 웅크렸다 달린다(js/derby-motion.js DODGE). 비키는 길에 잔상을 남긴다
    if (R.dg) {
        const q = R.dg, G = V.dodge, k = clamp((rt - q.at) / G.t), e = k < G.out ? 1 - Math.pow(1 - k / G.out, 3) : 1 - ease3((k - G.out) / (1 - G.out));
        if (rt >= q.at) {
            R.piv.position.x = -q.side * q.off * e; const sq = R.pose.dodge(k, -q.side);
            R.model.scale.x *= 1 + sq * 0.5; R.model.scale.y *= 1 - sq; R.model.scale.z *= 1 + sq * 0.5;
            while (q.gk < G.ghosts.length && k >= G.ghosts[q.gk]) { q.gk++; ghost(R, G.life); }
        }
        if (k >= 1) R.dg = null;
    }
    // 몸 충돌: 실제로 옆으로 가는 쪽(계산 + 그림 보정)으로 살짝 틀고, 부딪힌 반대쪽으로 발을 디딘 채 기울며 맞은 순간 옆으로 눌린다
    R.g.rotation.y -= turn;
    if (b.lean) { R.piv.rotation.z += b.lean; R.piv.position.x -= Math.sin(b.lean) * R.piv.position.y; }
    if (b.flatT < G.t) { const q = b.flat * Math.sin(Math.PI * b.flatT / G.t); R.model.scale.x *= 1 - q; R.model.scale.y *= 1 + q * 0.5; R.model.scale.z *= 1 + q * 0.5; }
    return o;
}
// 뜀: 웅크림 → 박차기 → 공중 → 앞발부터 착지를 달리기 자세 위에 얹는다(js/derby-motion.js JUMP — 표가 있는 동물만).
// 높이 표본(r.y)은 0.1초마다 꺾여 뜨기 전부터 몸이 들리므로, 그 포물선(h)과의 차이만큼 몸을 옮겨 그린다(r.y 는 그대로)
function jumpPose(R, r, rt) {
    let y = r.y, on = false;
    for (const x of SH.jumps[R.i]) {
        if (!x.h || rt < x.t0 - 0.1 || rt > x.t1 + 0.1) continue;
        if (!on) { on = true; y = 0; }
        const u = clamp((rt - x.t0) / (x.t1 - x.t0)); y += 4 * x.h * u * (1 - u) * (x.low ? V.leap.low : 1);
    }
    for (const x of SH.jumps[R.i]) {
        const a = rt - x.t0, b = rt - x.t1; if (a < -x.in || b > JUMP_OUT || rt > x.cut + 0.05) continue;
        const s = a < 0 ? a / JUMP_IN : b > 0 ? 1 + b / JUMP_OUT : a / (x.t1 - x.t0);
        const q = R.pose.jump(s, ease3(clamp((a + x.in) / 0.08)) * (1 - ease3(clamp((b - 0.07) / (JUMP_OUT - 0.07)))) * (1 - ease3(clamp((rt - x.cut) / 0.05))), -r.y / R.s, (y - r.y) / R.s, x.low);
        if (q) R.model.scale.set(R.s * (1 + q * 0.5), R.s * (1 - q), R.s * (1 + q * 0.5));   // 웅크릴 때·디딜 때 살짝 납작(발밑 기준)
    }
}
// 데굴데굴 한 번의 굴림: 맞은 뒤 가장 앞선 자리(top)부터 떨어지는 순간(pose.tumble.hit)까지 뒤로 밀린 거리(D)를
// 웅크린 몸이 미끄러지지 않고 구르는 거리로 바꿔 도는 각과 일어나며 되돌릴 나머지 각(land)을 정한다 — 그 판 그 데굴데굴마다(since) 한 번, 경주 기록에서만 읽어 되감기에도 같다
const PT = {};
function tumbleFit(R, r) {
    const T = R.tum || (R.tum = { since: null, top: 0, D: 1, roll: 0, land: 0 });
    if (T.since === r.since) return T;
    const tl = SH.tl, dur = (r.until < Infinity ? r.until - r.since : TUMBLE_S), step = tl.sampleMs / 1000;
    let top = TM.posAt(tl, R.i, r.since, PT).d;
    for (let k = Math.ceil(r.since / step); k * step < r.since + 0.4; k++) top = Math.max(top, TM.posAt(tl, R.i, k * step, PT).d);
    T.since = r.since; T.top = top; T.D = Math.max(0.05, top - TM.posAt(tl, R.i, r.since + R.pose.tumble.hit / TUMBLE_S * dur, PT).d);
    R.pose.tumble.fit(T.D / R.s, T);
    return T;
}
// 데굴데굴 흙먼지: 공이 펴지며 땅에 떨어지는 순간(pose.tumble.hit) 한 번
function tumbleFx(R, r, rt, tx, tz) {
    if (r.st !== 'tumble' || R.tumAt === r.since) return;
    if ((rt - r.since) / (r.until - r.since) * TUMBLE_S < R.pose.tumble.hit) return;
    R.tumAt = r.since;
    if ((rt - r.since) / (r.until - r.since) * TUMBLE_S - R.pose.tumble.hit < V.skipFx) puff(R.g.position.x - tx * R.top * 0.2, R.g.position.z - tz * R.top * 0.2, 8, 0xc9a37a, 1.2);
    if ((rt - r.since) / (r.until - r.since) * TUMBLE_S - R.pose.tumble.hit < V.skipFx && onScreen(R.i)) emitCue('fall', R.i);
}
// 넘어짐 흙먼지: 몸이 땅에 닿는 순간(pose.trip.hit) 한 번 — 그 판 그 넘어짐마다(since), 오래 지난 것은 건너뛴다
function tripFx(R, r, rt, tx, tz) {
    if (r.st !== 'trip' || R.tripAt === r.since) return;
    const s = (rt - r.since) / (r.until - r.since) * TRIP_S - R.pose.trip.hit;
    if (s < 0) return;
    R.tripAt = r.since;
    if (s < V.skipFx) puff(R.g.position.x + tx * R.top * 0.35, R.g.position.z + tz * R.top * 0.35, 8, 0xc9a37a, 1.4);
    if (s < V.skipFx && onScreen(R.i)) emitCue('fall', R.i);
}
// 나가떨어짐 흙먼지: 엉덩이가 땅에 닿는 순간(pose.knock.hit) 한 번, 몸 조금 뒤(고양이는 턱이 박히는 앞쪽 — pose.knock.dust)에서
function knockFx(R, r, rt, tx, tz) {
    if (r.st !== 'knock' || R.knockAt === r.since) return;
    const s = (rt - r.since) / (r.until - r.since) * KNOCK_S - R.pose.knock.hit;
    if (s < 0) return;
    R.knockAt = r.since;
    const at = R.pose.knock.dust * R.top;
    if (s < V.skipFx) puff(R.g.position.x + tx * at, R.g.position.z + tz * at, 8, 0xc9a37a, 1.4);
    if (s < V.skipFx && onScreen(R.i)) emitCue('fall', R.i);
}
// 거북이 밟기(그림만 — 자리는 시뮬 값 그대로): 밟힌 거북이는 등껍질 속으로 쏙 들어가 빙글 미끄러지다 다시 나오고,
// 밟는 쪽은 밟는 순간 등 높이로 살짝 내려 딛었다가 통 튄다
function stompPose(R, r, rt) {
    const S = V.stomp, [tin, hold, tout] = S.tuck;
    for (let k = SH.stomps.length - 1; k >= 0; k--) {
        const p = SH.stomps[k], s = rt - p.t;
        if (s < -S.press) continue;
        if (p.j === R.i && R.pose.tuck && s >= 0 && s < tin + hold + tout) {
            const u = ease3(clamp(s / tin)) * (1 - ease3(clamp((s - tin - hold) / tout)));
            R.pose.tuck(u, r.st === 'trip' || r.st === 'tumble'); R.piv.rotation.y += S.spin * TAU * ease3(clamp(s / (tin + hold + tout)));
            break;
        }
        if (p.i === R.i && s < S.popT) {
            const T = SH.byIdx[p.j], b = RS.run[p.j], w = s < 0 ? ease3(1 + s / S.press) : 1 - ease3(clamp(s / S.press));
            const dy = T ? clamp(T.top * S.shell - r.y, -S.max, S.max * 0.5) : 0, o = C.path(SH.start + bodyD(T || R, b.d), b.lane, P4);
            R.g.position.x += (o.x - R.g.position.x) * w * S.pull; R.g.position.z += (o.z - R.g.position.z) * w * S.pull;   // 옆 줄이면 등 쪽으로 살짝 당겨 딛는다
            R.g.position.y += dy * w + (s > 0 ? S.pop * Math.sin(Math.PI * s / S.popT) : 0);
            break;
        }
        if (s > tin + hold + tout + S.popT) break;
    }
}
function gateDoors(open, dt) { if (!stage) return; for (const d of stage.doors) { const b = d.userData.base; d.rotation.y = open ? Math.min(b + 1.45, d.rotation.y + dt * 6) : b; } }

// 출발 소리(onStart): 문이 열리기 startLead 초 전에 한 번 — 단거리 인트로(3.7초)보다 길 수 있어 재생 시작 전(D < 0)에도 본다. 늦게 따라붙어 이미 지났으면(LATE 초 넘게) 내지 않는다
const LATE = 0.5;
function startCue(D) {
    const late = D - (SH.pl.introS - startLead); if (SH.cue || !startCb || late < 0) return;
    SH.cue = true; if (late < LATE) try { startCb(); } catch (err) { console.error(err); }
}
// 한 장면 — D = 인트로 시작부터 보이는 초
function showTick(D, dt) {
    const pl = SH.pl, introS = pl.introS, raceEnd = introS + pl.raceS, podStart = raceEnd + pl.dipS;
    SH.D = D;
    if (D < introS) { introTick(D, dt); return; }
    if (D < raceEnd) { raceTick(D - introS, dt); return; }
    if (D < podStart) {   // 모두 선 뒤 잠깐 어두워졌다가 단상으로
        if (SH.phase !== 'dip') { if (SH.phase !== 'race') raceTick(pl.raceS - 1e-6, 0); SH.phase = 'dip'; hud.dip.style.transition = `opacity ${pl.dipS}s`; hud.dip.style.opacity = 1; }
        raceHold(dt); return;
    }
    podiumTick(D - podStart, dt);
}
function enterIntro() {
    SH.phase = 'intro'; hudReset(); on(hud.lbx, true);
    const c = SH.course, it = hud.intro, I = SH.pl.intro;
    it.querySelector('.a').textContent = tr('derby.intro.title'); it.querySelector('.b').textContent = SH.pl.short ? tr(SH.res && SH.res.rematch ? 'derby.room.rematch' : 'derby.room.sprint') : courseName(); it.querySelector('.c').textContent = tr('derby.intro.info', { m: Math.round(SH.L), sky: tr('derby.sky.' + SH.ci), target: tgtWord() });
    it.style.animationDuration = I.card + 's'; it.style.animationDelay = -SH.D + 's';
    it.classList.remove('on'); if (I.card && SH.D < I.card) { void it.offsetWidth; it.classList.add('on'); }   // 늦게 들어오면 카드는 건너뛴다
    stage.podium.visible = false; stage.gate.visible = true;
    camShot('gateFront', true); on(hud.cast, true);
    warmPlan();
    // 출발문엔 안 고른 동물도 앉아 있다 — 보이는 수와 달리는 수를 같이 말한다
    const run = tr(bench.length ? 'derby.room.runOf' : 'derby.room.run', { all: SH.N + bench.length, n: SH.N });
    say(SH.res && SH.res.redistributed ? tr('derby.room.redist') : SH.pl.short ? tr('derby.room.short', { run }) : tr('derby.room.long', { course: esc(courseName()), run }));
}
function tgtWord() { return SH.target === SH.N && SH.N > 1 ? tr('derby.word.last') : tr('derby.word.rank', { n: SH.target }); }
const courseName = () => tr('derby.course.' + SH.ci);
// 출발문 이름표는 한 줄 높이 — 가장 큰 동물 머리에 맞춘다(동물마다 키가 달라 들쭉날쭉했다, 사용자 2026-12-15)
const gateTop = () => runners.reduce((m, R) => Math.max(m, R.top), 0);
// 몸 풀기 순서(출발 칸 왼쪽부터)·간격과 이름표가 나오는 때(인트로 초): 장거리 = 그 동물이 앞으로 나올 때, 단거리 = 이름 단계에서 왼쪽부터 nameGap 초 간격
function warmPlan() {
    const I = SH.pl.intro, W = V.warm, list = runners.slice().sort((a, b) => a.gate - b.gate), n = list.length;
    const room = I.warm - W.close - W.turn - W.perf, gap = n > 1 ? clamp(room / (n - 1), 0, W.gapMax) : 0;
    SH.warm = { gap, s0: Math.max(0, (room - (n - 1) * gap) / 2), k: new Map(list.map((R, k) => [R, k])) };
    list.forEach((R, k) => { SH.tagAt[R.i] = I.warm ? I.card + SH.warm.s0 + k * gap : I.card + I.warm + k * I.nameGap; });
}
// 출발문 칸마다 번호·동물 이름·고른 사람(나오는 때 SH.tagAt 부터 톡 튀어나온다 — 몸 풀 때는 동물을 따라다닌다). 안 고른 동물 칸엔 없다
function gateNames(D) {
    const box = hud.gnames;
    if (!box.children.length) runners.forEach(R => {
        const e = el('span', 'gn wait' + (R.mine ? ' me' : ''), `<i class="plate" style="background:${PLATE_COLORS[R.colorIdx % 12]};color:${PLATE_INK[R.colorIdx % 12]}">${R.no}</i><b class="an">${esc(shortName(R.owner, 5))}</b><b>${esc(whoShort(R))}</b>`);
        e.dataset.i = R.i; box.append(e);
    });
    for (const e of box.children) {
        const at0 = SH.tagAt[e.dataset.i];
        if (D >= at0 && e.classList.contains('wait')) { e.classList.remove('wait'); if (D - at0 < 1.2) e.classList.add('pop'); }
    }
    on(box, true);
    cam.updateMatrixWorld();
    // 겹치지 않게 한 줄로(사용자 2026-12-15 — 화면 왼쪽 끝은 원근으로 칸이 좁아 이름표가 한 칸 위로 올라갔다): 먼저 글자를 조금(GN.minScale 까지) 줄이고
    // 좌우로 밀어(GN.shift × 이름표 너비까지) 한 줄을 지킨다. 그래도 안 되면 하나 걸러 두 줄, 그것도 안 되면 예전처럼 앞 이름표와 닿는 것만 한 줄 위로. 칸 밖으로 나가면 안쪽으로 민다
    const W = box.clientWidth, H = box.clientHeight, items = GN.items; items.length = 0;
    for (const e of box.children) { if (e.classList.contains('wait')) continue; const R = SH.byIdx[e.dataset.i]; tv.copy(R.g.position); tv.y = gateTop() + V.gate.nameY; tv.project(cam); items.push([(tv.x + 1) / 2 * W, (1 - tv.y) / 2 * H, e, e.offsetWidth, e.offsetHeight, 0]); }
    items.sort((a, b) => a[0] - b[0]);
    if (!items.length) return;
    const h = items[0][4], gap = h * 0.2, n = items.length;
    // 한 줄(step 1) → 안 되면 하나 걸러 두 줄(step 2 — 폰처럼 칸이 좁을 때 엇갈려). 줄마다: 글자 크기 sc, 왼쪽부터 밀고 오른쪽 끝에서 되밀어 칸 안에, 원래 자리에서 GN.shift 넘게 밀리면 실패
    const fit = (step, off) => {
        let sum = 0, m = 0; for (let k = off; k < n; k += step) { sum += items[k][3]; m++; }
        const sc = clamp((W - 4) / (sum + gap * (m - 1)), GN.minScale, 1);
        let prev = null; for (let k = off; k < n; k += step) { const it = items[k], w = it[3] * sc; it[5] = clamp(it[0], w / 2 + 2, W - w / 2 - 2); if (prev) it[5] = Math.max(it[5], prev[5] + (prev[3] + it[3]) * sc / 2 + gap); prev = it; }
        let next = null; for (let k = off + Math.floor((n - 1 - off) / step) * step; k >= off; k -= step) { const it = items[k], w = it[3] * sc; it[5] = Math.min(it[5], W - w / 2 - 2); if (next) it[5] = Math.min(it[5], next[5] - (next[3] + it[3]) * sc / 2 - gap); next = it; }
        let ok = items[off][5] >= items[off][3] * sc / 2 + 1;
        for (let k = off; k < n; k += step) if (Math.abs(items[k][5] - items[k][0]) > GN.shift * items[k][3]) ok = false;
        return ok ? sc : 0;
    };
    let rows = 1, sc = fit(1, 0);
    if (!sc && n > 1) { const a = fit(2, 0), b = a && fit(2, 1); if (a && b) { rows = 2; sc = Math.min(a, b); } }
    box.style.setProperty('--gs', sc || 1);
    const rowEnd = GN.rowEnd; rowEnd.length = 0;
    items.forEach((it, k) => {
        const [x, y, e, w] = it;
        if (sc) { e.style.left = it[5] + 'px'; e.style.top = (y - (rows === 2 && k % 2 ? (h + gap) * sc : 0)) + 'px'; return; }
        const cx = clamp(x, w / 2 + 2, Math.max(w / 2 + 2, W - w / 2 - 2));
        let r = 0; while (rowEnd[r] != null && rowEnd[r] + gap > cx - w / 2) r++;
        rowEnd[r] = cx + w / 2;
        e.style.left = cx + 'px'; e.style.top = (y - r * (h + gap)) + 'px';
    });
}
const GN = { items: [], rowEnd: [], minScale: 0.8, shift: 0.6 };
// 출발문 안: 꼼지락(앞뒤로 들썩), 가끔 코가 막에 닿아 작은 물결. wig = 엉덩이·꼬리 흔들기 세기(뒷모습에서 크게)
// crouch = 0~1, 3·2·1 동안 뛰쳐나갈 듯 웅크린다(떨림은 멀미가 나서 뺐다, 사용자 2026-12-16)
function gatePose(R, wig, crouch = 0) {
    const ph = clock * 2.1 + R.i * 1.9, lean = Math.pow(Math.max(0, Math.sin(ph)), 3) * (1 - crouch), Cr = V.crouch;
    placeAt(R, V.gate.stallD + lean * 0.07, R.gate * LW, 0); resetBody(R); R.pose('ready', clock + R.i * 0.37, 0, 0);
    R.piv.rotation.z = Math.sin(clock * 9 + R.i * 1.3) * 0.05 * wig; R.piv.rotation.y = Math.sin(clock * 4.6 + R.i) * 0.09 * wig;
    if (R.tail) { R.tail.rotation.z += Math.sin(clock * 15 + R.i * 2.1) * 0.55 * wig; R.tail.rotation.y += Math.sin(clock * 11 + R.i) * 0.35 * wig; }
    if (crouch > 0) squash(R, R.pose.jump(Cr.at, Cr.w * crouch, 0, 0) + Cr.low * crouch);
    const up = lean > 0.9;
    if (up && !R.poked && memStart.visible) { tv.copy(R.g.position); tv.y = R.top * 0.6; memHit(memStart, tv, 0.35, clock); }
    R.poked = up;
}
const squash = (R, q) => R.model.scale.set(R.s * (1 + q * 0.5), R.s * (1 - q), R.s * (1 + q * 0.5));   // 납작(발밑 기준)
// 몸 풀기(장거리 인트로, u = warm 시작부터 초 — 카드 동안은 음수): 문 앞에 서 있다가 차례가 오면 앞으로 걸어 나와 몸을 풀고, 돌아서 제 칸으로 뛰어 들어가 다시 앞을 본다.
// 깡충깡충 / 앉았다 일어서기 / 부르르 털기 / 제자리 한 바퀴(승리 점프) — 발이 땅에서 뜨거나 묻히지 않게 뜀 자세(R.pose.jump)와 세로축 돌리기만 쓴다
function warmPose(R, u) {
    const W = V.warm, Z = SH.warm, t = u - Z.s0 - Z.k.get(R) * Z.gap, lane = R.gate * LW, act = W.perf - W.step - W.back, Q = 1.6;   // Q = 짧은 거리라 잰걸음
    if (t >= W.perf) {   // 칸 안: 앞으로 돌아선다
        gatePose(R, 0.35); R.g.rotation.y += Math.PI * (1 - ease3(clamp((t - W.perf) / W.turn))); return;
    }
    const k = (t - (W.perf - W.back)) / W.back, d = t < 0 ? W.lineD : k < 0 ? W.lineD + (W.outD - W.lineD) * ease3(clamp(t / W.step)) : W.outD + (V.gate.stallD - W.outD) * ease3(k);
    placeAt(R, d, lane, 0); resetBody(R);
    if (t < 0) { R.pose('idle', clock + R.i * 0.53, 0, 0); return; }
    if (t < W.step) { R.pose('run', t, d * STRIDE * Q, 0.2, 0.15, 1, 0, 0, 0, 1 / Q); return; }
    if (k >= 0) { R.g.rotation.y += Math.PI * ease3(clamp(k / 0.35)); R.pose('run', t, -d * STRIDE * Q, 0.55, 0.4, 1, 0, 0, 0, 1 / Q); return; }   // 돌아서 제 칸으로
    const tau = t - W.step, env = Math.sin(Math.PI * clamp(tau / act)), kind = Math.floor(hash(R.gate * 7.3 + R.creature.length * 1.7) * 4);
    if (kind === 0) {
        const f = tau * 3.3 % 1, y = Math.sin(Math.PI * f) * 0.2 * R.top * env; R.g.position.y += y;
        R.pose('ready', clock + R.i * 0.37, 0, 0); squash(R, R.pose.jump(f, Math.sin(Math.PI * f) * env, -y / R.s, 0));
    } else if (kind === 1) { R.pose('ready', clock + R.i * 0.37, 0, 0); squash(R, R.pose.jump(V.crouch.at, Math.sin(TAU * clamp(tau / act)) ** 2, 0, 0)); }
    else if (kind === 2) { R.pose('idle', tau, 0, 0); R.g.rotation.y += Math.sin(tau * 38) * 0.16 * env; if (R.tail) R.tail.rotation.z += Math.sin(tau * 30) * 0.8 * env; }
    else R.pose('win', tau, 0, 0);
}
// 출발 전 몸들: 장거리는 몸 풀기가 끝날 때까지 warmPose, 그 뒤(와 단거리)는 칸 안에서 꼼지락 → 3·2·1 동안 웅크림
function introBodies(D, wig) {
    const I = SH.pl.intro, tN = I.card + I.warm, crouch = ease3(clamp((D - tN - I.names - I.rear - I.hold) / V.crouch.in));
    runners.forEach(R => { if (I.warm && D < tN) warmPose(R, D - I.card); else gatePose(R, wig, crouch); });
    // 문: 몸 풀기 동안 열려 있다가 마지막 동물이 들어가면 닫힌다(close 초). 출발 막도 그때 나타난다
    const open = I.warm ? 1 - ease3(clamp((D - tN + V.warm.close) / V.warm.close)) : 0, memOn = open < 1;
    for (const d of stage.doors) d.rotation.y = d.userData.base + 1.45 * open;
    if (I.warm && memOn && !memStart.visible) { const o = C.path(SH.start + V.mem.startD, (SH.NL - 1) * LW / 2, P4); memHit(memStart, tv.set(o.x, 0.8, o.z), 0.8, clock); }
    memStart.visible = memOn;
}
function introTick(D, dt) {
    if (SH.phase !== 'intro') enterIntro();
    const I = SH.pl.intro, tN = I.card + I.warm, tR = tN + I.names, tF = tR + I.rear, tC = tF + I.hold;
    const want = D >= tR && D < tF ? 'gateRear' : 'gateFront';
    if (CAM.shot !== want) {
        camShot(want, true);
        if (want === 'gateRear') say(tr('derby.cast.rear'));
        else { on(hud.hush, true); say(tr('derby.cast.ready')); }
    }
    if (I.warm && D >= I.card && !SH.warmSaid) { SH.warmSaid = true; if (D < tN) say(tr('derby.room.warm')); }
    if (D >= tC) { const k = Math.floor((D - tC) / I.count); if (k < 3 && k !== SH.cnt) { SH.cnt = k; const e = hud.count; e.textContent = 3 - k; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); } }
    if (SH.cnt !== SH.cntCue) { SH.cntCue = SH.cnt; if (SH.cnt >= 0) emitCue('count'); }
    introBodies(D, want === 'gateRear' ? 1 : 0.35);
    if (crowd) crowd.excite = D > tN ? 0 : 0.25;
    camera(dt);
    const front = want === 'gateFront';   // 출발문 이름표가 뜬 동물은 머리 위 이름표를 감춘다(같은 이름이 두 번)
    runners.forEach(R => { const a = !front ? 0.4 : D >= SH.tagAt[R.i] ? 0 : 1; R.tag.material.opacity = a; R.arrow.visible = R.mine && a > 0; });
    if (front && D >= Math.min(...SH.tagAt)) gateNames(D); else on(hud.gnames, false);
}
function enterRace(loud) {
    SH.phase = 'race'; on(hud.hush, false); hud.count.className = 'drs-count'; hud.intro.className = 'drs-intro'; on(hud.gnames, false);
    runners.forEach(R => setVeil(R, 1));
    hudBuildRace(); ['bar', 'chips', 'cast', 'my'].forEach(k => on(hud[k], true)); hud.rn.textContent = courseName();
    popMembrane(memStart, loud);
    if (loud && eventCb) try { eventCb({ type: 'startRun' }); } catch (err) { console.error(err); }
    if (loud) {
        camShot('burst', true);
        flash(0.5); stamp(tr('derby.stamp.go'), 'gold'); say(tr('derby.cast.go'));
        win().setTimeout(() => { if (SH && !SH.fin) on(hud.lbx, false); }, 450);
        const o = {}, o2 = {};
        for (const l of [-1.4, stage.TW + 0.6]) { C.path(SH.start - 0.6, l, o); C.path(SH.start - 0.6, l < 0 ? l + 1 : l - 1, o2); confetti(new THREE.Vector3(o.x, 1.9, o.z), new THREE.Vector3((o2.x - o.x) * 0.55 + o.tx * 0.35, 1, (o2.z - o.z) * 0.55 + o.tz * 0.35)); }
    } else on(hud.lbx, false);
}
// 내 배지(왼쪽 위, 작게): 고른 사람 = '내 거북이 · 목표 3등 · 지금 2위'(들어오면 'N등 확정'), 구경하는 사람 = '당첨 3등'
function myBadge() {
    const R = SH.my && SH.byIdx[SH.my.i], T = SH.target;
    let key = 's' + T, html = `<span>${esc(tr('derby.chip.slot', { target: tgtWord() }))}</span>`, hit = false;
    if (R) {
        const fin = SH.finished[R.i], rk = fin ? SH.place[R.i] : RS.order.indexOf(R.i) + 1; hit = rk === T;
        key = R.i + '|' + rk + '|' + fin;
        html = `<i class="plate" style="background:${PLATE_COLORS[R.colorIdx % 12]};color:${PLATE_INK[R.colorIdx % 12]}">${R.no}</i><b>${esc(tr('derby.room.mine', { name: R.owner }))}</b><em>·</em><span>${esc(tr('derby.room.goal', { target: tgtWord() }))}</span><em>·</em><span class="now">${esc(tr(fin ? 'derby.room.done' : 'derby.room.now', { n: rk }))}</span>`;
    }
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
    const pl = SH.pl, tl = SH.tl, L = SH.L, N = SH.N;
    if (SH.phase !== 'race') enterRace(rd < 1);
    const rt = TM.raceAt(pl, rd), rate = (rt - TM.raceAt(pl, rd - pl.H)) / pl.H;   // rate = 지금 재생 배율 — 보이는 시간(dt)으로 움직이는 먼지·바람·불꽃이 몸과 같은 빠르기로 가게
    // 사건: 보이는 시각이 지난 것 차례로(오래 지난 것은 상태만). 자막·도장은 화면에 있는 사건만 — 계획이 뺀 사건(evMute)은 없음,
    // 사건 화면(plan.shots) 밖 사건(출발·결승 다툼 중·들어옴)은 그 동물이 지금 화면 안일 때만
    while (SH.ek < tl.events.length && pl.evDisp[SH.ek] <= rd) {
        const q = SH.ek, e = tl.events[q];
        quiet = !!pl.evMute[q] || (!SH.shotEv.has(q) && !(e.k === 'finish' && e.place === SH.target) && (e.k === 'boulder' ? !onScreenAt(e.d, e.y, 0.9) : e.i != null && !onScreen(e.i)));
        react(e, rd - pl.evDisp[q] < V.skipFx, q);
        quiet = false; SH.ek++;
    }
    // 당첨 자리 주인이 바뀜(계획이 고른 것 — 사건 화면에 담겨 있다)
    while (SH.pk < pl.passes.length && pl.passes[SH.pk].D <= rd) { if (rd - pl.passes[SH.pk].D < V.skipFx) passCall(pl.passes[SH.pk]); SH.pk++; }
    const last = SH.lastRt, drt = last == null ? 0 : rt - last, snap = last == null || drt < 0 || drt > 0.25;   // 건너뛰기·되감기면 그림 물리를 그 자리에서 새로
    readRace(rt); leapFix(rt); separate(drt, snap); trackMine();
    // 컷인 — 보이는 시간으로
    let Cu = null;
    for (let k = pl.cuts.length - 1; k >= 0; k--) { const c = pl.cuts[k]; if (c.at <= rd) { if (rd < c.at + TT.cutin) Cu = { c, k }; break; } }
    if (Cu && SH.cutShown !== Cu.k) { SH.cutShown = Cu.k; if (rd - Cu.c.at < V.skipFx) cutin(Cu.c.i, skillName(Cu.c.name)); }
    if (!Cu && hud.cut.classList.contains('on')) on(hud.cut, false);
    // 솔방울 피하기: 닿기 t×out 초 전(경주 시각)에 비키기 시작해 닿는 순간 가장 멀리 비켜 있다(지나간 지 오래면 건너뛴다)
    for (const p of SH.projs) {
        const at = p.t1 - V.dodge.t * V.dodge.out;
        if (p.res !== 'dodge' || p.dg || rt < at) continue;
        p.dg = true; if (rt >= p.t1 + V.dodge.t) continue;
        const side = RS.run[p.j].lane < RS.run[p.from].lane ? -1 : 1;
        SH.byIdx[p.j].dg = { at, side, off: dodgeRoom(SH.byIdx[p.j], side), gk: 0 };
    }
    // 결승 앞
    const [, ld] = packD(), o = RS.order, K = SH.target - 1, slot = RS.run[o[K]];
    if (rd - SH.lastPos > V.callEvery && ld < L * V.callTo && !SH.fin && rd > 1.5 && CAM.shot !== 'ev') { SH.lastPos = rd; callPositions(); }
    if (!SH.finCall && ld > L - C.S * 0.75 && !C.isCurve(SH.start + ld)) { SH.finCall = 1; say(tr('derby.cast.finalStretch')); stamp(tr('derby.stamp.finalStretch'), 'gold'); }
    // 결승 앞 긴장(js/derby-timing.js tFin 과 같은 때): 당첨 칸 동물이 결승 앞에 오면. 1등이 아니라 당첨 등수 다툼을 부른다
    if (!SH.fin && !slot.fin && slot.d > L - TT.finZone * PACE) {
        SH.fin = 1; on(hud.lbx, true); on(hud.rush, true);
        emitCue('battle');
        const g = tgtGroup().filter(i => !RS.run[i].fin), tw = tgtWord();
        say(g.length > 1 ? tr('derby.cast.battle', { target: tw, a: nm(g[0]), b: nm(g[1]) }) : tr('derby.cast.battleOne', { target: tw, name: nm(o[K]) }));
    }
    director(rd);
    if (stage.gate.visible && RS.run.every(r => r.d > 6)) stage.gate.visible = false;
    gateDoors(true, dt);
    // 몸 — 머리 위 이름표는 결승 다툼 화면(plan tFin — 레터박스·다툼 자막과 같은 때)부터 당첨 경계 다툼(지금 당첨 칸과 그 이웃, 아직 안 들어온 동물)이면 빨강
    const hot = rt >= pl.tFin ? tgtGroup() : [];
    const moved = rt > (SH.lastRt || 0); SH.lastRt = rt;
    runners.forEach(R => {
        const r = RS.run[R.i];
        const fire = SH.fires.find(f => f.i === R.i && rt >= f.t0 && rt < f.t1);
        const o2 = poseRunner(R, r, rt, fire ? 1 - 0.5 * clamp(Math.min(rt - fire.t0, fire.t1 - rt) / 0.2) : 1);
        stompPose(R, r, rt); tripFx(R, r, rt, o2.tx, o2.tz); tumbleFx(R, r, rt, o2.tx, o2.tz); knockFx(R, r, rt, o2.tx, o2.tz);
        tagHot(R, N > 1 && !r.fin && hot.includes(R.i));
        if ((r.st === 'run' || r.st === 'out') && r.v > 1 && moved && R.veil > 0.5) {   // 가려서 지운 동물은 빈자리에 먼지만 뜨지 않게
            // 발먼지: 달린 거리만큼 모았다가 발이 땅에 닿는 순간 그 발 자리에 피워 두고 간다(발이 없는 복어는 모이는 대로)
            R.pf = (R.pf || 0) + dt * r.v * rate;
            const f = R.pose.foot, n = f && f === R.foot ? 0 : Math.floor(R.pf / (0.5 * PACE)), at = f ? f.at * R.s : 0; R.foot = f;
            if (n) { R.pf -= n * 0.5 * PACE; puff(R.g.position.x + o2.tx * at, R.g.position.z + o2.tz * at, n, SH.course.mud ? 0x6a4a30 : 0xf6e6c8, 1.4); }
        }
        if (fire) boostDash(R, rt - fire.t0, dt, moved);
        const windy = fire || SH.winds.some(w => w.i === R.i && rt >= w.t0 && rt < w.t1) || (r.d > L * (1 - V.spurt) && !r.fin);
        if (windy && (r.st === 'run' || r.st === 'leap') && moved && R.veil > 0.5 && R.g.position.distanceTo(cam.position) > V.air.near[1]) { R.wf = (R.wf || 0) + dt * V.wind.rate; while (R.wf > 1) { R.wf--; HF.wind(R.g.position, o2.tx, o2.tz, r.v * rate); } }
        fireFx(R, !!fire, o2, dt, moved, moved ? r.v * rate * 0.65 : 0);
        if (!SH.touched[R.i] && r.d >= L) finTouch(R, r.d < L + 1.5 && rd - (SH.lastRd || 0) < V.skipFx);
    });
    swayAll(drt, snap);
    while (SH.sk < SH.stomps.length && SH.stomps[SH.sk].t <= rt) {   // 거북이 밟기: 밟는 순간 등 위 흙·작은 별(오래 지난 것은 건너뛴다)
        const p = SH.stomps[SH.sk++], T = SH.byIdx[p.j];
        if (T && rt - p.t < V.skipFx) { HF.dust(T.g.position, V.stomp.fx[0]); tv.copy(T.g.position); tv.y += T.top * V.stomp.shell; HF.hit(tv.clone(), V.stomp.fx[1]); }
    }
    SH.lastRd = rd;
    // 결승 막: 평소 엷게, 당첨 다툼이 가까워지면 진하게
    { const u = memFin.userData.u, want = SH.fin || tgtSpan()[0] > L - V.mem.nearM ? 1 : V.mem.faint; u.vis.value += (want - u.vis.value) * Math.min(1, dt * 3); }
    worldItems(rt, rd, dt);
    // HUD — 바뀐 때만 쓴다(칩에 지난번 값을 적어 둔다). 점은 0.1%, 체력은 1% 눈금(css 가 그 사이를 이어 움직인다)
    const left = Math.max(0, Math.ceil(L - ld));
    if (hud.leftV !== left) { hud.leftV = left; hud.left.innerHTML = left ? `${left}<small>m</small>` : esc(tr('derby.bar.finish')); }
    myBadge();
    if (SH.whoT == null) SH.whoT = clock;   // 첫 줄(내 이름이 있는 쪽)부터
    const turn = Math.floor((clock - SH.whoT) / V.who.turn);
    RS.run.forEach((r, i) => {
        const rk = o.indexOf(i), e = hud.chipEl[i], last = r.fin && SH.place[i] === SH.target && N > 1, out = r.st !== 'run' && r.st !== 'gate' && r.st !== 'out' && r.st !== 'stop';
        const at = clamp(r.d / L * 100, 0, 100).toFixed(1), hp = Math.round(r.hp), key = rk + (out ? 'o' : '') + (r.fin ? 'f' : '');
        if (e._at !== at) { e._at = at; hud.dotEl[i].style.left = at + '%'; }
        if (e._hp !== hp) { e._hp = hp; e.querySelector('.hp i').style.width = hp + '%'; }
        if (e._who.length > 1 && e._pg !== turn % e._who.length) { e._pg = turn % e._who.length; e.querySelector('.tx small').textContent = e._who[e._pg]; }
        if (e._mk && clock > e._mk) { e._mk = 0; e.classList.remove('up', 'dn'); }
        if (e._key === key) return; e._key = key;
        e.style.top = chipY(rk);
        e.querySelector('.rk').textContent = r.fin && SH.place[i] === N && N > 1 ? tr('derby.word.last') : rk + 1;
        e.classList.toggle('r1', rk === 0); e.classList.toggle('last', last); e.classList.toggle('tg', rk === K && N > 1);
        e.classList.toggle('out', out);
    });
    if (crowd) crowd.excite = SH.fin ? 1 : 0.6;
    camera(dt); rockFade(dt); nearFade(dt); airTick(rt, rate);
    placeTags(); insetTick(!!Cu, dt);
    SH.blur = !CAM.cut && dt > 0 && V.blur[CAM.shot] ? Math.pow(V.blur[CAM.shot], dt * 60) : 0;
}
// 피하기로 비킬 거리: 비키는 쪽(몸 왼쪽·오른쪽 → 레인 방향으로 바꿔) 가까이 있는 동물과 몸이 겹치지 않게
function dodgeRoom(R, side) {
    const r = RS.run[R.i], ry = R.g.rotation.y, o0 = C.path(SH.start + r.d, r.lane, P3), x0 = o0.x, z0 = o0.z, o1 = C.path(SH.start + r.d, r.lane + 1, P4);
    const s = Math.sign(((o1.x - x0) * Math.cos(ry) - (o1.z - z0) * Math.sin(ry)) * -side) || 1;   // 몸이 비키는 쪽이 레인 + 쪽이면 1
    let room = V.dodge.off;
    for (const B of runners) {
        if (B === R) continue; const b = RS.run[B.i], dl = (b.lane - r.lane) * s;
        if (dl > 0 && Math.abs(b.d - r.d) < 1.6) room = Math.min(room, dl - (R.top + B.top) * 0.4);
    }
    return Math.max(V.dodge.min, room);
}
// 내 동물 작은 화면(PC 오른쪽 아래, V.inset): 큰 화면에 내 동물이 잘 안 보일 때만(wellShown) 켠다 — settle 초 넘게 그래야, 켜고 끈 지 hold 초 지나야 바뀌고, fade 초에 걸쳐 나타나고 사라진다(INS.a).
// 출발 전·단상·하이라이트엔 없다. 컷인 동안·내 동물이 들어온 뒤·결승 화면일 땐 바로 사라진다. 칸이 있을 수 있는 동안(layout) 자막은 왼쪽으로 비켜 있다(css .drs.inset-on)
const INS = { cam: new THREE.PerspectiveCamera(V.inset.fov, 4 / 3, 0.1, 400), layout: false, show: false, want: false, wantAt: 0, flipAt: -9, a: 0, rect: null, calls: 0, off: false, rt: null, qs: null, qc: null, qm: null };
function insetLayout(v) { if (INS.layout === v) return; INS.layout = v; INS.rect = null; hud.root.classList.toggle('inset-on', v); }
function insetFade() { const e = hud.inset; e.style.opacity = INS.a; e.style.display = INS.a > 0 ? 'block' : ''; }
function insetTick(cut, dt) {
    const M = SH.my, I = V.inset, layout = !!M && !INS.off && !MOBILE && !SH.hl && boxW >= I.minW;
    insetLayout(layout);
    const force = !layout || cut || SH.finished[M.i] || CAM.shot === 'finish';   // 결승 화면(고정 — 들어오는 무리가 오른쪽 아래로 온다)도 가리지 않는다
    const want = !force && !wellShown(M.i, I.well);
    if (want !== INS.want) { INS.want = want; INS.wantAt = clock; }
    if (force) { if (INS.show) { INS.show = false; INS.flipAt = clock; } }
    else if (INS.show !== INS.want && clock - INS.wantAt >= (INS.want ? I.settle : I.settleOff) && clock - INS.flipAt >= I.hold) {
        INS.show = INS.want; INS.flipAt = clock;
        if (INS.show) { const R = SH.byIdx[M.i], k = R.colorIdx % 12; hud.inset.style.borderColor = PLATE_COLORS[k]; hud.insetNo.textContent = R.no; hud.insetNo.style.background = PLATE_COLORS[k]; hud.insetNo.style.color = PLATE_INK[k]; }
    }
    const a = !layout || cut ? 0 : clamp(INS.a + (INS.show ? 1 : -1) * dt / I.fade);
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
    INS.cam.aspect = w / h; INS.cam.updateProjectionMatrix(); INS.cam.updateMatrixWorld();
    const c0 = renderer.info.render.calls, au = renderer.shadowMap.autoUpdate, ac = renderer.autoClear, veiled = runners.filter(R => R.veil < 1);
    renderer.shadowMap.autoUpdate = false;
    const mine = SH.byIdx[SH.my.i], arrow = mine.arrow.visible; mine.arrow.visible = false;   // 화살표 크기는 큰 화면 기준이라 여기선 뺀다
    veiled.forEach(R => { R.actor.veil.value = R.tag.material.opacity = 1; });   // 큰 화면에서 가려 지운 동물도 여기서는 보인다
    cullBodies(INS.cam, runners, bench);
    renderer.setRenderTarget(INS.rt); renderer.render(scene, INS.cam); renderer.setRenderTarget(null);
    cullBodies(null, runners, bench);
    veiled.forEach(R => { R.actor.veil.value = R.tag.material.opacity = R.veil; }); mine.arrow.visible = arrow;
    INS.qm.opacity = INS.a; renderer.autoClear = false;
    renderer.setScissorTest(true); renderer.setScissor(x, y, w, h); renderer.setViewport(x, y, w, h);
    renderer.render(INS.qs, INS.qc);
    renderer.setScissorTest(false); renderer.setViewport(0, 0, boxW, boxH);
    renderer.autoClear = ac; renderer.shadowMap.autoUpdate = au;
    INS.calls = renderer.info.render.calls - c0;
}
// 머리 위 글자 자리: 들어온 동물의 순위('N등'), 아이템·기술 배지(1초 남짓) — 이름표(내 동물은 화살표까지) 바로 위
function placeTags() {
    cam.updateMatrixWorld();
    const hp = cam.projectionMatrix.elements[5] * 50;   // 이름표 크기 1 = 화면 높이의 몇 %
    const put = (e, R) => {
        tv.copy(R.g.position); tv.y += R.tag.position.y; tv.project(cam);
        const see = tv.z < 1 && Math.abs(tv.x) < 1.1 && Math.abs(tv.y) < 1.1 && R.veil > 0.5, x = ((tv.x + 1) / 2 * 100).toFixed(2), y2 = ((1 - tv.y) / 2 * 100 - hp * R.tag.scale.y * (R.arrow.visible ? 2.3 : 1.1)).toFixed(2);
        if (e._see !== see) { e._see = see; e.style.visibility = see ? '' : 'hidden'; }
        if (e._x !== x || e._y !== y2) { e._x = x; e._y = y2; e.style.left = x + '%'; e.style.top = y2 + '%'; }
    };
    runners.forEach(R => {
        const e = hud.placeEl[R.i]; if (e && SH.finished[R.i]) put(e, R);
        const h = hud.headEl[R.i]; if (!h || !h._until) return;
        if (clock > h._until) { h.classList.remove('on'); h._until = 0; return; }
        put(h, R);
    });
}
function raceHold(dt) {   // 어두워지는 동안: 마지막 자리 그대로
    runners.forEach(R => poseRunner(R, RS.run[R.i], RS.t));
    swayAll(0, false);
    camera(dt);
    placeTags();
}
// 발 불꽃·잔상
function fireFx(R, fire, o, dt, live, follow) {
    R.jets.forEach((j, k) => {
        j.visible = fire; if (!fire) return;
        feetAt(R, k, j.position); tv2.set(-o.tx, 0.35, -o.tz).normalize(); j.quaternion.setFromUnitVectors(UPV, tv2); j.scale.set(1, 0.85 + hash(clock * 31 + k) * 0.25, 1);
    });
    if (fire && dt > 0 && live && R.veil > 0.5) {
        R.ff = (R.ff || 0) + dt; while (R.ff > 1 / 40) { R.ff -= 1 / 40; for (let k = 0; k < 2; k++) HF.flame(feetAt(R, k, tv), -o.tx * 2.4, -o.tz * 2.4, o.tx * follow, o.tz * follow); }
    }
}
// 잔상: 몸을 복제하지 않고, 그 순간 카메라에서 본 몸 실루엣을 잔상 판(GHO.rt 4×4 칸) 한 칸에 찍어 반투명 판 하나로 남긴다.
// 찍을 때만 그 동물 몸(GHOST_LAYER)을 한 번 더 그리고(흰 단색), 판은 그리기 1번씩. 판·칸·재질은 처음에 다 만들어 돌려 쓴다
const GHOST_LAYER = 1;
const GHO = { rt: null, scene: null, cam: null, pool: [], k: 0 };
function buildGhosts() {
    const G = V.ghost, S = G.px * 4;
    GHO.rt = new THREE.WebGLRenderTarget(S, S, { depthBuffer: false });
    GHO.scene = new THREE.Scene(); GHO.scene.matrixWorldAutoUpdate = false; GHO.scene.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    GHO.cam = new THREE.PerspectiveCamera(); GHO.cam.matrixAutoUpdate = GHO.cam.matrixWorldAutoUpdate = false; GHO.cam.layers.set(GHOST_LAYER);
    const geo = new THREE.PlaneGeometry(1, 1);
    // 칸 안 실루엣: 번호판 색으로 엷게 채우고 가장자리(이웃 낱점이 비는 곳)는 희게
    const fs = 'uniform sampler2D map;uniform vec2 off;uniform vec3 col;uniform float a,px;varying vec2 vUv;float s(vec2 d){return texture2D(map,off+vUv*.25+d).a;}' +
        'void main(){float c=s(vec2(0.)),n=min(min(s(vec2(px,0.)),s(vec2(-px,0.))),min(s(vec2(0.,px)),s(vec2(0.,-px)))),rim=clamp((c-n)*2.,0.,1.);gl_FragColor=vec4(mix(col,vec3(1.),rim),(c*.7+rim*.3)*a);\n#include <colorspace_fragment>\n}';
    for (let k = 0; k < G.n; k++) {
        const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: { map: { value: GHO.rt.texture }, off: { value: new THREE.Vector2((k % 4) / 4, Math.floor(k / 4) / 4) }, col: { value: new THREE.Color() }, a: { value: 0 }, px: { value: 2 / S } }, vertexShader: HVS, fragmentShader: fs, transparent: true, depthWrite: false }));
        m.renderOrder = 59; m.visible = false; m.frustumCulled = false; m.userData = { t: 0, life: 1 }; scene.add(m); GHO.pool.push(m);
    }
}
function ghost(R, life) {
    if (!GHO.rt || R.veil < 0.5) return;
    R.g.updateMatrixWorld(true); R.piv.getWorldPosition(tv);
    tv2.copy(tv).applyMatrix4(cam.matrixWorldInverse); const z = -tv2.z;
    if (z < 0.5) return;
    tv2.copy(tv).project(cam); if (Math.abs(tv2.x) > 1.2 || Math.abs(tv2.y) > 1.2) return;   // 화면 밖이면 찍지 않는다
    const k = GHO.k, m = GHO.pool[k], px = V.ghost.px, r = R.top * V.ghost.r; GHO.k = (k + 1) % GHO.pool.length;
    // 큰 카메라 투영에서 몸 둘레(±r)만 잘라 낸 투영 — 화면에 보이는 그대로의 실루엣
    const P = cam.projectionMatrix.elements, hx = r * P[0] / z, hy = r * P[5] / z, Q = GHO.cam.projectionMatrix.copy(cam.projectionMatrix).elements;
    for (let c = 0; c < 4; c++) { const w = Q[3 + c * 4]; Q[c * 4] = (Q[c * 4] - tv2.x * w) / hx; Q[1 + c * 4] = (Q[1 + c * 4] - tv2.y * w) / hy; }
    GHO.cam.projectionMatrixInverse.copy(GHO.cam.projectionMatrix).invert();
    GHO.cam.matrixWorld.copy(cam.matrixWorld); GHO.cam.matrixWorldInverse.copy(cam.matrixWorldInverse);
    const x = (k % 4) * px, y = Math.floor(k / 4) * px;
    GHO.rt.viewport.set(x, y, px, px); GHO.rt.scissor.set(x, y, px, px); GHO.rt.scissorTest = true;
    const parent = R.g.parent; GHO.scene.add(R.g);
    renderer.setRenderTarget(GHO.rt); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(GHO.scene, GHO.cam); renderer.setRenderTarget(null);
    parent.add(R.g);
    m.position.copy(tv); m.scale.set(2 * r, 2 * r, 1); m.quaternion.copy(cam.quaternion);
    m.material.uniforms.col.value.set(PLATE_COLORS[R.colorIdx % 12]); m.userData.t = 0; m.userData.life = life; m.material.uniforms.a.value = 0; m.visible = true;
}
function ghostTick(dt) {
    for (const m of GHO.pool) {
        if (!m.visible) continue;
        const u = m.userData; u.t += dt; const k = u.t / u.life;
        if (k >= 1) { m.visible = false; continue; }
        m.quaternion.copy(cam.quaternion); m.material.uniforms.a.value = V.ghost.a * Math.min(1, u.t / 0.05) * (1 - k);   // 막 찍은 판은 몸과 겹치니 잠깐 뒤에 드러난다
    }
}
// 처음 쓰는 잔상·메테오·불꼬리·바람 줄 셰이더를 출발 전에 만든다(경주 중 멈칫하지 않게)
function warmFx() {
    const R = runners[0]; if (!R || !GHO.rt) return;
    const parent = R.g.parent; GHO.cam.projectionMatrix.copy(cam.projectionMatrix); GHO.cam.matrixWorld.copy(cam.matrixWorld); GHO.cam.matrixWorldInverse.copy(cam.matrixWorldInverse);
    GHO.scene.add(R.g); renderer.setRenderTarget(GHO.rt); renderer.render(GHO.scene, GHO.cam); renderer.setRenderTarget(null); parent.add(R.g);
    const warm = [GHO.pool[0], TRL.pts, air, dustM, sparkM, confM, ...MET]; warm.forEach(o => { o.visible = true; }); renderer.compile(scene, cam); warm.forEach(o => { o.visible = false; });
}
function clearGhosts() { for (const m of GHO.pool) m.visible = false; }
// 부스터: 쓰는 순간 몸이 앞으로 튀어 나갔다 돌아오고, 달리는 동안 뒤로 잔상을 남긴다(처음엔 촘촘히)
function boostDash(R, el, dt, moved) {
    const G = V.ghost, [L, up, back] = G.lunge;
    R.piv.position.z += L * (el < up ? ease3(el / up) : 1 - ease3(clamp((el - up) / back)));
    if (!moved || dt <= 0) return;
    R.gt = (R.gt || 0) + dt;
    if (R.gt >= (el < G.burst[0] ? G.burst[1] : G.gap)) { R.gt = 0; ghost(R, G.life); }
}
// 돌멩이 하나: 납작한 돌 세 개 + 먹선 껍질(동물과 같은 그림체) — 돌 한 덩이·먹선 한 덩이로 합쳐 그리기 2번. 모양·기울기는 사건 번호 해시(난수 함수 안 씀)
const pebG = [new THREE.DodecahedronGeometry(1, 0), new THREE.IcosahedronGeometry(1, 0)], pebMat = new THREE.MeshLambertMaterial({ color: 0xb3aa9a, flatShading: true }),
    pebInk = new THREE.MeshBasicMaterial({ color: 0x2a1f14, side: THREE.BackSide });
function pebble(b) {
    const q = b.q, r = V.peb.r * (b.big ? 1 : 0.6), o = new THREE.Object3D(), geo = fat => mergeGeometries([0, 1, 2].map(k => {
        const h1 = hash(q * 7.1 + k * 3.3), h2 = hash(q * 2.9 + k * 5.7), sz = r * [1, 0.55, 0.42][k];
        o.scale.set(sz * (1.1 + h1 * 0.3) * fat, sz * 0.62 * fat, sz * (0.9 + h2 * 0.3) * fat); o.rotation.set(h1 * 0.5, h2 * TAU, h2 * 0.4);
        o.position.set(k ? (h1 - 0.5) * r * 1.6 : 0, (sz - r) * 0.5, k ? (k === 1 ? 1 : -1) * r * (0.8 + h2 * 0.4) : 0); o.updateMatrix();
        return pebG[k % 2].clone().applyMatrix4(o.matrix);
    }));
    const m = new THREE.Mesh(geo(1), pebMat); m.castShadow = true; m.add(new THREE.Mesh(geo(1.14), pebInk)); return m;
}
// 솔방울·바위·돌멩이·꺼낸 물건
// 불붙은 솔방울(메테오) 세 벌(솔방울 + 달아오른 빛 — 던지기가 겹쳐도 두셋)과 불꼬리·연기 낱알(점 하나 그림, 그리기 1번). 처음에 만들어 돌려 쓴다
const MET = [], TRL_N = 160;
const TRL = { pts: null, pos: null, aux: null, v: [], life: new Float32Array(TRL_N), age: new Float32Array(TRL_N), live: 0, k: 0 };
const backOut = u => 1 + 2.70158 * Math.pow(u - 1, 3) + 1.70158 * Math.pow(u - 1, 2);
function buildTrail() {
    const g = new THREE.BufferGeometry();
    TRL.pos = new Float32Array(TRL_N * 3); TRL.aux = new Float32Array(TRL_N * 2);   // aux = 크기 m, 나이(0~1, 0 아래면 없음)
    for (let k = 0; k < TRL_N; k++) { TRL.aux[k * 2 + 1] = -1; TRL.v.push(new THREE.Vector3()); }
    g.setAttribute('position', new THREE.BufferAttribute(TRL.pos, 3)); g.setAttribute('aux', new THREE.BufferAttribute(TRL.aux, 2));
    TRL.pts = new THREE.Points(g, new THREE.ShaderMaterial({   // 나이에 따라 노랑 → 주황 → 빨강 → 연기
        uniforms: { scale: { value: 400 } }, transparent: true, depthWrite: false,
        vertexShader: 'attribute vec2 aux;uniform float scale;varying float vG;void main(){vG=aux.y;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=aux.y>=0.?aux.x*scale/-mv.z:0.;gl_Position=projectionMatrix*mv;}',
        fragmentShader: 'varying float vG;void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;vec3 c=vG<.3?mix(vec3(1.,.93,.55),vec3(1.,.55,.15),vG/.3):vG<.6?mix(vec3(1.,.55,.15),vec3(.85,.2,.08),(vG-.3)/.3):mix(vec3(.85,.2,.08),vec3(.32,.27,.24),min(1.,(vG-.6)/.25));gl_FragColor=vec4(c,(1.-smoothstep(.35,1.,d))*(1.-vG)*(vG>.6?.6:.95));}'
    }));
    TRL.pts.frustumCulled = false; TRL.pts.renderOrder = 9; TRL.pts.visible = false; scene.add(TRL.pts);
    for (let k = 0; k < 3; k++) {
        const m = new THREE.Group(), cone = itemMesh('throw');
        cone.traverse(q => { if (q.isMesh) q.material.emissive.setHex(0xa83200); });
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustT, color: 0xff8a2a, transparent: true, opacity: 0.7, depthWrite: false }));
        glow.renderOrder = 9; m.add(cone, glow); m.visible = false; m.userData = { cone, glow, key: null, id: k, prev: new THREE.Vector3(), fresh: true, d0: null, tr: 0 };
        scene.add(m); MET.push(m);
    }
}
function trail(p, vx, vy, vz, s) {
    const k = TRL.k; TRL.k = (k + 1) % TRL_N;
    TRL.pos[k * 3] = p.x + (R01() - 0.5) * s * 0.3; TRL.pos[k * 3 + 1] = p.y + (R01() - 0.5) * s * 0.3; TRL.pos[k * 3 + 2] = p.z + (R01() - 0.5) * s * 0.3;
    TRL.v[k].set(vx + (R01() - 0.5) * 0.6, vy + R01() * 0.5, vz + (R01() - 0.5) * 0.6);
    TRL.life[k] = 0.35 + R01() * 0.25; TRL.age[k] = 0; TRL.aux[k * 2] = s * (0.7 + R01() * 0.5); TRL.aux[k * 2 + 1] = 0; TRL.live = TRL_N;
}
function trailTick(dt) {
    if (!TRL.live) return;
    let any = 0;
    for (let k = 0; k < TRL_N; k++) {
        if (TRL.aux[k * 2 + 1] < 0) continue;
        TRL.age[k] += dt; const g = TRL.age[k] / TRL.life[k];
        if (g >= 1) { TRL.aux[k * 2 + 1] = -1; continue; }
        any++; const v = TRL.v[k]; v.multiplyScalar(Math.max(0, 1 - 3 * dt)); v.y += 0.6 * dt;
        TRL.pos[k * 3] += v.x * dt; TRL.pos[k * 3 + 1] += v.y * dt; TRL.pos[k * 3 + 2] += v.z * dt; TRL.aux[k * 2 + 1] = g; TRL.aux[k * 2] *= 1 + dt * 1.2;
    }
    TRL.live = any; TRL.pts.visible = any > 0;
    TRL.pts.geometry.attributes.position.needsUpdate = true; TRL.pts.geometry.attributes.aux.needsUpdate = true;
    TRL.pts.material.uniforms.scale.value = renderer.domElement.height / (2 * Math.tan(cam.fov * Math.PI / 360));
}
function meteorFor(key) {
    let m = SH.projM.get(key); if (m) return m;
    m = MET.find(x => !x.userData.key); if (!m) return null;
    Object.assign(m.userData, { key, fresh: true, d0: null, tr: 0 }); m.visible = true; SH.projM.set(key, m); return m;
}
function freeMeteor(key) { const m = SH.projM.get(key); if (!m) return; m.visible = false; m.userData.key = null; SH.projM.delete(key); }
function clearMeteors() {
    for (const m of MET) { m.visible = false; m.userData.key = null; }
    if (SH) SH.projM.clear();
    if (TRL.pts) { for (let k = 0; k < TRL_N; k++) TRL.aux[k * 2 + 1] = -1; TRL.live = 0; TRL.pts.visible = false; }
}
function headTop(R, S, out) { return out.set(R.g.position.x, R.top + S * 0.35, R.g.position.z); }   // 메테오가 생기는 머리 위
function meteorFx(m, S, dt, spin) {   // 크기·빛 일렁임·회전·불꼬리(움직이는 반대쪽으로)
    const u = m.userData;
    u.cone.scale.setScalar(Math.max(1e-3, S / 0.21)); u.glow.scale.setScalar(S * 2.4 * (0.9 + 0.2 * hash(clock * 23 + u.id)));
    if (u.fresh) { u.fresh = false; u.prev.copy(m.position); return; }
    if (dt <= 0) return;
    u.cone.rotation.x += dt * spin; u.cone.rotation.z += dt * spin * 0.6;
    const vx = (m.position.x - u.prev.x) / dt, vy = (m.position.y - u.prev.y) / dt, vz = (m.position.z - u.prev.z) / dt;
    u.prev.copy(m.position);
    u.tr += dt * V.item.trail; while (u.tr > 1) { u.tr--; trail(m.position, -vx * 0.25, 0.4 - vy * 0.25, -vz * 0.25, S * 0.4); }
}
function worldItems(rt, rd, dt) {
    const IT = V.item;
    for (const p of SH.projs) {   // 날아가는 메테오: 던진 동물 머리 위 → 포물선 → 맞을 동물(맞음은 그 자리 충격 — react hitItem)
        const live = rt >= p.t0 && rt < p.t1, after = p.res !== 'hitItem' && rt >= p.t1 && rd >= p.landD && rd - p.landD < IT.after;
        if (!live && !after) { freeMeteor(p); p.landed = false; continue; }
        const m = meteorFor(p); if (!m) continue;
        const A = SH.byIdx[p.from], V2 = SH.byIdx[p.j], B = V2.g.position, by = V2.top * 0.55;
        let S = A.top * IT.meteor; headTop(A, S, tv);
        if (live) {
            const u = (rt - p.t0) / (p.t1 - p.t0);
            m.position.set(tv.x + (B.x - tv.x) * u, tv.y + (by - tv.y) * u + Math.sin(Math.PI * u) * IT.arc, tv.z + (B.z - tv.z) * u);
        } else {   // 빗나감(옆 땅)·피함(지나가서 땅): 떨어져 한 번 작게 튀고(닿을 때 흙) 사그라든다
            const k = (rd - p.landD) / IT.after, dist = (p.res === 'dodge' ? IT.pass : IT.miss) * Math.min(1, k * 1.6), gy = S * 0.4, fall = clamp(k / 0.4);
            const dx = B.x - tv.x, dz = B.z - tv.z, dl = Math.hypot(dx, dz) || 1;
            m.position.set(B.x + dx / dl * dist, k < 0.4 ? by + (gy - by) * fall * fall : gy + 0.25 * S * Math.sin(Math.PI * clamp((k - 0.4) / 0.3)), B.z + dz / dl * dist);
            if (k >= 0.4 && !p.landed) { p.landed = true; HF.dust(tv2.set(m.position.x, 0, m.position.z), IT.hit[1]); }
            S *= 1 - clamp((k - 0.8) / 0.2);
        }
        meteorFx(m, S, dt, live ? 16 : 8);
    }
    // 바위: 안쪽 잔디에서 주로를 가로질러 구른다(크기 = 서버 값). 구르는 동안 흙먼지, 그림자
    for (const B of SH.rocks) {
        const y = B.y + B.vy * (rt - B.t0);
        B.on = B.m.visible = rt >= B.t0 && y <= LW * SH.NL + 3;
        if (!B.on) continue;
        const o = C.path(SH.start + B.d, y, P4); B.m.position.set(o.x, B.r * 0.92, o.z);
        B.m.rotation.set(0, 0, 0); B.m.rotateOnWorldAxis(tv2.set(o.tx, 0, o.tz).normalize(), (y - B.y) / B.r);
        if (dt > 0 && rt > B.rt) { B.puff += B.vy * (rt - (B.rt || rt)); if (B.puff > V.rock.puff) { B.puff = 0; puff(o.x, o.z, 3, 0xc9a37a, 1.6 * B.r); } }
        B.rt = rt;
    }
    // 돌멩이: 사건 pre 초 전부터 post 초 뒤까지 주로 위에. 걸리는 순간 앞으로 조금 튀어 구른다(흙먼지)
    const Pb = V.peb;
    for (const [b, m] of SH.pebM) {
        m.visible = rd >= b.D - Pb.pre && rd < b.D + Pb.post; if (!m.visible) continue;
        const k = clamp((rd - b.D) / Pb.kickT), f = b.big ? 1 : 0.6, e = 1 - (1 - k) * (1 - k), kd = Pb.kick * e * f, o = C.path(SH.start + bodyD(SH.byIdx[b.i], b.d) + SH.byIdx[b.i].nose + kd, b.lane, P4);
        m.position.set(o.x, DIRT + Pb.r * f * 0.5 + Math.abs(Math.sin(TAU * k)) * (1 - k) * 0.45 * f, o.z); m.rotation.set(TAU * e, Math.atan2(o.tx, o.tz), 0, 'YXZ');
        if (rd >= b.D && !b.hit) { b.hit = true; if (rd - b.D < V.skipFx) HF.dust(tv2.set(o.x, DIRT, o.z), 0.6); }
    }
    // 꺼낸 물건: 솔방울은 머리 위에서 쑥 커지며 불붙고(메테오), 나머지는 머리 위 앞에서 반짝
    for (const A of SH.acts) if (A.kind === 'throw' && SH.projM.has(A) && !(rt >= A.t0 + IT.reach * 0.8 && rt < A.t1)) freeMeteor(A);
    for (const R of runners) {
        const A = SH.acts.find(x => x.i === R.i && rt >= x.t0 + V.item.reach * 0.8 && rt < x.t1);
        if (A && A.kind === 'throw') {
            if (R.held) { R.held.visible = false; R.popped = false; }
            const m = meteorFor(A); if (!m) continue;
            const S = R.top * IT.meteor, u = m.userData;
            if (u.d0 == null || rd < u.d0) { u.d0 = rd; HF.glow(headTop(R, S, tv).clone(), S * 1.8, HC.gold); }
            headTop(R, S, m.position); m.position.y += Math.sin(clock * 7 + u.id) * 0.03;
            meteorFx(m, S * backOut(clamp((rd - u.d0) / IT.grow)), dt, 3);
        } else if (A) {
            if (!R.held || R.heldK !== A.kind) { if (R.held) { scene.remove(R.held); disposeTree(R.held); } R.held = itemMesh(A.kind); R.held.scale.setScalar(1.6); scene.add(R.held); R.heldK = A.kind; R.popped = false; }
            R.held.visible = true; const yaw = R.g.rotation.y; R.held.position.set(R.g.position.x + Math.sin(yaw) * 0.3, R.top * 0.95, R.g.position.z + Math.cos(yaw) * 0.3); R.held.rotation.y += 0.05;
            if (!R.popped) { R.popped = true; HF.glow(R.held.position, 0.5, HC.gold); }
        } else if (R.held) { R.held.visible = false; R.popped = false; }
    }
}

// 단상 세리머니: 1·2·3등은 단 위에서 승리 자세, 나머지는 단 뒤에 선다. 당첨 동물은 조명 아래(단 위가 아니면 2등 단 바깥쪽 조금 앞).
// 전광판은 단상과 다른 자리(PC 오른쪽·폰 위)에 줄이 차례로 → 확정 도장 → 당첨 동물 가까이 조명(hero), 나머지는 어둡게
let spot = null;
function buildSpot() {
    const vs = 'varying vec2 vUv;varying vec3 vN,vV;void main(){vUv=uv;vec4 w=modelMatrix*vec4(position,1.);vN=normalize(mat3(modelMatrix)*normal);vV=cameraPosition-w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}';
    const mk = fs => new THREE.ShaderMaterial({ uniforms: { a: { value: 0.5 } }, vertexShader: vs, fragmentShader: 'uniform float a;varying vec2 vUv;varying vec3 vN,vV;' + fs, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const cg = new THREE.CylinderGeometry(0.28, 0.95, 6, 28, 1, true); cg.translate(0, 3, 0);
    const cone = new THREE.Mesh(cg, mk('void main(){float e=pow(abs(dot(normalize(vN),normalize(vV))),1.6);gl_FragColor=vec4(vec3(1.,.93,.72)*a*e*mix(.3,.04,vUv.y),1.);}'));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.05, 40), mk('void main(){float r=length(vUv-.5)*2.;gl_FragColor=vec4(vec3(1.,.9,.6)*a*(1.-smoothstep(.25,1.,r))*.9,1.);}'));
    disc.rotation.x = -Math.PI / 2; disc.position.y = 0.06;
    cone.renderOrder = disc.renderOrder = 59;   // 당첨 동물(들어 올림 60)보다 먼저 — 더하기 빛이 몸 위에 얹혀 흰 동물이 하얗게 날아가지 않게(사용자 2026-12-15). 어둠 막(50)보다는 위
    spot = new THREE.Group(); spot.add(cone, disc); spot.visible = false; scene.add(spot);
}
function heroAt() { const P = SH.pl.pod; return P.board + (SH.pl.photo ? P.judge : 0) + P.pre + SH.N * P.row + P.kak; }
function enterPodium(skip) {
    SH.phase = 'podium'; clearItems(); clearFx(); clearBubbles();
    ['bar', 'chips', 'cast', 'lbx', 'rush', 'hush', 'cut', 'my'].forEach(k => on(hud[k], false));
    hud.places.innerHTML = ''; hud.placeEl = []; hud.heads.innerHTML = ''; hud.headEl = [];
    hud.dip.style.transition = 'opacity .6s'; hud.dip.style.opacity = 0;
    stage.podium.visible = true; stage.gate.visible = false; memStart.visible = memFin.visible = false;
    dark.visible = false;
    const order = SH.tl.finishOrder, n = order.length, Pd = PODIUM, PL = stage.PODL, o = {}, T = SH.target - 1;
    const rest = order.filter((idx, k) => k >= 3 && k !== T);
    order.forEach((idx, k) => {
        const R = SH.byIdx[idx]; let d = C.FIN + Pd.at, l = PL, y = DIRT;
        if (k < 3) { l += [0, 1, -1][k] * Pd.w; y = Pd.h[k]; }
        else if (k === T) { d += V.podium.spot[0]; l += V.podium.spot[1]; }   // 당첨 자리: 2등 단 바깥쪽 조금 앞(1~3등을 가리지 않게)
        else { const j = rest.indexOf(idx), [b, w, w0] = V.podium.rest; d -= b; l += (j % 2 ? -1 : 1) * (w0 + (j >> 1) * w); }   // 단 뒤: 1등 바로 뒤는 비우고 단 사이 빈틈부터(가운데 서면 1등 다리 사이로 얼굴만 보인다)
        C.path(d, l, o); R.g.position.set(o.x, y, o.z); R.g.rotation.set(0, Math.atan2(o.tx, o.tz), 0); resetBody(R);
        R.podK = k; tagHot(R, false);
        const named = k < 3 || k === T; R.tag.material.opacity = named ? 1 : 0; R.arrow.visible = R.mine && named;   // 단 뒤 동물은 이름표를 뺀다 — 1등 몸에 겹쳐 다른 동물 이름처럼 보인다(이름은 전광판에 다 있다)
    });
    const sel = SH.byIdx[order[T]];
    SH.hero = n > 1 ? sel : null;
    spot.visible = !!SH.hero; if (SH.hero) { spot.position.set(sel.g.position.x, sel.g.position.y, sel.g.position.z); spot.children.forEach(c => { c.material.uniforms.a.value = V.podium.glow[0]; }); }
    SH.boardW = 0; SH.heroW = 0; SH.heroOn = false;
    camShot('podium', true);
    C.path(C.FIN + Pd.at, PL, o);
    SH.popAt = V.podium.zoom[3] + V.podium.zoom[4] * V.podium.popAt; SH.popped = skip;
    SH.popPos = [new THREE.Vector3(o.x, Pd.h[0] + 1.6, o.z), new THREE.Vector3(o.tx * 0.3, 1, o.tz * 0.3)];
}
function podiumTick(t, dt) {
    if (SH.phase !== 'podium') emitCue('podium');
    if (SH.phase !== 'podium') enterPodium(t > 2);
    SH.podT = t;
    const n = SH.N, hA = heroAt();
    runners.forEach(R => {
        const k = R.podK;
        if (R === SH.hero && SH.heroOn) R.pose('win', t * 1.15, 0, 0);
        else if (k < 3) R.pose('win', t + k * 0.13, 0, 0);
        else if (R === SH.hero) R.pose('ready', clock + R.i * 0.3, 0, 0);
        else R.pose('idle', t + R.i * 0.4, 0, 0);
    });
    if (!SH.popped && t >= SH.popAt) emitCue('pop');
    if (!SH.popped && t >= SH.popAt) { SH.popped = true; confetti(SH.popPos[0], SH.popPos[1].clone()); }
    if (!SH.boardShown && !SH.hl && t >= SH.pl.pod.board) showBoard(t - SH.pl.pod.board);   // 하이라이트 조명 장면엔 전광판 없음
    if (SH.boardShown) SH.boardW = Math.min(1, SH.boardW + dt * 3);
    if (!SH.heroOn && SH.hero && t >= hA) enterHero(t - hA);
    if (SH.heroOn) {
        SH.heroW = clamp((t - hA) / V.podium.hero[3]);
        const e = ease3(SH.heroW), du = dark.material.uniforms;
        dark.visible = true; du.a.value = V.podium.dark * e; du.ln.value = 0;
        spot.children.forEach(c => { c.material.uniforms.a.value = V.podium.glow[0] + V.podium.glow[1] * e; });
    }
    if (crowd) crowd.excite = 1;
    camera(dt);
    if (SH.heroOn) { cam.updateMatrixWorld(); tv.copy(SH.hero.g.position); tv.y += SH.hero.tag.position.y; hud.pay.style.top = ((1 - tv.project(cam).y) / 2 * 100).toFixed(2) + '%'; }   // '당첨 ○○' 표지를 당첨 동물 머리 바로 위에
    if (!SH.done && t >= SH.pl.podiumS) { SH.done = true; if (finishCb) try { finishCb(); } catch (err) { console.error(err); } }
}
// 확정 뒤: 전광판은 물러나고 당첨 동물만 밝게(어둠 위로 들어 올림) + 조명 + 방울 + 머리 위에 '당첨 ○○'
function enterHero(late) {
    if (late < 1) emitCue('hero');
    SH.heroOn = true;
    hud.board.classList.add('hero');
    hud.res.innerHTML = resultLine(SH.res, SH.tl.finishOrder, SH.N); on(hud.pay, true);
    lift(SH.hero, true); SH.hero.tag.material.opacity = 0; SH.hero.arrow.visible = false;   // 머리 위 이름표·화살표 자리에 '당첨 ○○ (나)' 가 크게 뜬다
    if (late < 1) { const p = SH.hero.g.position; BUB.pts.renderOrder = 63; bubbles(tv.set(p.x, p.y + SH.hero.top * 0.8, p.z), 30, tv2.set(0, 0.6, 0), 1.1, 0.16); flash(0.25); }
}
function showBoard(late) {
    SH.boardShown = true;
    const P = SH.pl.pod, order = SH.tl.finishOrder, n = order.length, rows = hud.rows;
    hud.bTitle.textContent = tr('derby.board.title', { course: courseName(), m: Math.round(SH.L) });
    rows.innerHTML = order.map((idx, k) => {
        const R = SH.byIdx[idx], last = k === n - 1 && n > 1, sel = k === SH.target - 1 && n > 1, who = whoText(R);
        return `<div class="row${R.mine ? ' me' : ''}${sel ? ' sel' : ''}"><span>${esc(last ? tr('derby.word.last') : tr('derby.word.rank', { n: k + 1 }))}</span><span class="ic" style="background-image:url(${R.face})"></span><span class="nmv">${esc(shortName(R.owner, 6))}${who ? ` <small>${esc(shortName(who, 14))}</small>` : ''}</span><span class="gp">${esc(sel ? tr('derby.board.win') : tr('derby.board.time', { s: (SH.tl.finT[idx] / 1000).toFixed(2) }))}</span></div>`;
    }).join('');
    hud.root.style.setProperty('--rowA', V.podium.rowA);
    hud.root.style.setProperty('--rows', n);
    on(hud.board, true); on(hud.kak, false); on(hud.pay, false);
    const W = SH.pl.photo ? P.judge : 0, ms = s => Math.max(0, (s - late) * 1000);
    const tw = win();   // PiP 작은 창이면 그 창 타이머(가려진 원래 탭 타이머는 1초에 한 번으로 느려진다)
    if (W && late < W) { const j = el('div', 'judge', esc(tr('derby.board.judge'))); rows.prepend(j); tw.setTimeout(() => j.remove(), ms(W)); }
    [...rows.querySelectorAll('.row')].forEach((e, k) => tw.setTimeout(() => e.classList.add('on'), ms(W + P.pre + k * P.row)));
    tw.setTimeout(() => { on(hud.kak, true); if (late < 1) flash(0.2); }, ms(W + P.pre + n * P.row));
    // 소리 알림은 이 장면을 제때 볼 때만(늦게 따라붙은 화면·그만 보기는 줄이 한꺼번에 켜진다), 그사이 판이 바뀌면 내지 않는다
    if (late < 1) {
        const sh = SH, at = (type, s) => tw.setTimeout(() => { if (SH === sh) emitCue(type); }, ms(s));
        if (W) emitCue('judge');
        order.forEach((_, k) => at('row', W + P.pre + k * P.row));
        at('kak', W + P.pre + n * P.row);
    }
}
// 당첨 조명 위 한 줄: 당첨자(한 명) · 동점(재경기) · 고른 사람 없음. result 가 없으면(개발 미리보기) 당첨 칸 동물 이름
function resultLine(res, order, n) {
    if (n < 2) return esc(tr('derby.board.solo'));
    const sel = SH.byIdx[order[SH.target - 1]], w = res ? meFirst(res.winners || []) : [sel.owner];
    if (res && res.outcome !== 'single' && res.outcome !== 'tie') return esc(tr('derby.room.none', { n: res.targetRank }));
    const mine = res ? !!me && w.includes(me) : sel.mine, tie = !!res && res.outcome === 'tie', rest = shortName((mine && res ? w.slice(1) : w).join(', '), tie ? 16 : 10);
    // '(나)'는 내 이름 바로 뒤에(동점이면 내가 맨 앞이다)
    const meTag = ` <span class="me">${esc(tr('derby.room.meTag'))}</span>`, name = mine && res ? `<b>${esc(shortName(me, 8))}</b>${meTag}` + (rest ? `<b>, ${esc(rest)}</b>` : '') : `<b>${esc(rest)}</b>` + (mine ? meTag : '');
    return tr(tie ? 'derby.room.tie' : 'derby.board.winner', { name });
}
function clearItems() {
    if (!SH) return;
    for (const B of SH.rocks) if (B.m) B.m.visible = false;
    for (const m of SH.pebM.values()) m.visible = false;
    clearGhosts(); clearMeteors();
    for (const R of runners) { if (R.held) R.held.visible = false; R.jets.forEach(j => { j.visible = false; }); lift(R, false); R.dg = null; R.stars.visible = false; }
}
function endShow() {
    if (!SH) return;
    runners.forEach(R => setVeil(R, 1));
    clearItems(); for (const m of [...SH.rocks.map(B => B.m), ...SH.pebM.values()]) { scene.remove(m); m.traverse(o => { o.geometry.dispose(); }); }
    SH = null; hudReset(); clearFx(); clearBubbles();
    if (stage) { stage.podium.visible = false; stage.gate.visible = true; placeGate(C.startOf(C.COURSES[0])); }
    if (dark) dark.visible = false;
    if (spot) spot.visible = false;
    if (air) air.visible = false;
    if (memStart) memStart.visible = memFin.visible = false;
    if (cam && cam.view) cam.clearViewOffset();
}

// 안 고른 동물: 제 출발 칸에 앉아 있기만(이름표·순위 없음). 단상에선 감춘다
function benchTick() {
    const show = SH.phase !== 'podium';
    for (const R of bench) { R.g.visible = show; if (show) { placeAt(R, V.gate.stallD, R.gate * LW, 0); resetBody(R); R.pose('rest', clock + R.gate * 0.41, 0, 0); } }
}
// 대기 화면: 출발문 앞에 한 줄로(1번이 왼쪽), 머리 위 번호·이름표. 내 동물은 화살표와 발밑 금 고리
let meRing = null;
function lineupTick(dt) {
    const n = runners.length, Lu = V.lineup, u0 = C.startOf(C.COURSES[0]) + Lu.d, o = C.path(u0, 0, P4), face = Math.atan2(o.tx, o.tz), mid = (Math.max(n, 6) - 1) * LW / 2;
    runners.forEach((R, k) => {
        const q = C.path(u0 - (R.dim ? 1.2 : 0), mid + ((n - 1) / 2 - k) * Lu.gap, P3);
        R.g.position.set(q.x, DIRT, q.z); R.g.rotation.set(0, face, 0); resetBody(R);
        R.pose(R.mine ? 'ready' : 'idle', clock + k * 0.53, 0, 0);
        R.tag.material.opacity = 0; if (R.mine) meRing.position.set(q.x, DIRT + 0.025, q.z);
        R.jets.forEach(j => { j.visible = false; });
    });
    meRing.visible = runners.some(R => R.mine);
    if (CAM.shot !== 'lineup') camShot('lineup', true);
    if (crowd) crowd.excite = 0.25;
    camera(dt);
    lineupTags();
}
function lineupTags() {
    const box = hud.tags, key = runners.map(R => R.i + R.owner + (R.mine ? '*' : '') + (R.dim ? '-' : '')).join('|');
    if (box.dataset.key !== key) {
        box.dataset.key = key;
        box.classList.toggle('many', runners.length > 6);
        box.innerHTML = runners.map(R => `<div class="ptag${R.mine ? ' on' : ''}${R.dim ? ' dim' : ''}">${R.mine ? `<span class="mt">${esc(tr('derby.room.me'))}</span>` : ''}<span class="nm"><span class="plate" style="background:${PLATE_COLORS[R.colorIdx % 12]};color:${PLATE_INK[R.colorIdx % 12]}">${R.no}</span><span class="nmt">${esc(shortName(R.owner, 6))}</span></span></div>`).join('');
    }
    cam.updateMatrixWorld();
    runners.forEach((R, k) => {
        const e = box.children[k]; if (!e) return;
        tv.copy(R.g.position); tv.y += R.tag.position.y; tv.project(cam);
        e.style.left = ((tv.x + 1) / 2 * 100) + '%'; e.style.top = ((1 - tv.y) / 2 * 100) + '%';
    });
}

// 판 시작: 재생 시계 = 벽시계 − startAt — 지난 시각이면 그만큼 건너뛰어 따라붙는다(앞 사건은 도장·자막 없이 상태만)
function beginShow(show, startAtMs) {
    if (SH) endShow(); else hudReset();   // 대기 줄 이름표도 지운다(늦게 들어온 탭은 출발 전을 건너뛴다)
    SH = show; SH.startAt = startAtMs; SH.pl.segs = SH.pl.segs || camPlan(show);
    runners.forEach(R => { SH.byIdx[R.i] = R; R.pf = 0; R.dg = null; R.tripAt = null; R.tumAt = null; R.tum = null; R.knockAt = null; tagHot(R, false); setVeil(R, 1); });
    const mine = runners.find(R => R.mine);   // 내 동물(보는 사람마다): 목록 화살표·작은 화면
    SH.my = mine ? { i: mine.i, rk: -1, pend: -1, since: 0 } : null;
    ensureStage(show.NL);
    placeGate(show.start); paintSky(show.course.tint); stage.dirtMat.color.set(show.course.mud ? 0x8a6a4a : 0xffffff);
    placeMembrane(memStart, show.start + V.mem.startD); placeMembrane(memFin, C.FIN);
    memStart.userData.popAt = null;
    memStart.visible = memFin.visible = true; memStart.userData.u.vis.value = 1; memFin.userData.u.vis.value = V.mem.faint;
    ['throw', 'boost', 'skill'].forEach(iconOf);   // 머리 위 배지 그림(경주 중 멈칫하지 않게 미리)
    for (const B of SH.rocks) { B.m = new THREE.Mesh(new THREE.IcosahedronGeometry(B.r, 1), new THREE.MeshLambertMaterial({ color: 0x8a8478, flatShading: true, transparent: true })); B.m.visible = false; scene.add(B.m); }   // 비치게 할 수 있는 재질 — 셰이더를 출발 전에 만든다
    for (const b of SH.pebs) { const m = pebble(b); m.visible = false; scene.add(m); SH.pebM.set(b, m); }
    warmFx();
    mode = 'show'; camShot('gateFront', true);
}

// ─── 하이라이트(js/derby-highlight.js 가 고른 장면만 평소 연출 그대로) ───────────
// 장면마다 판을 새로 준비하고 재생 시계를 그 장면 시작으로 옮긴다(앞 사건은 도장·자막·소리 없이 상태만). 장면 끝·처음은 어둡게,
// 마지막은 단상의 당첨 조명(전광판 없이) → 끝나면 경주 끝 화면(단상·조명)으로 돌아온다
let HL = null;   // { payload, scenes, k, t0, out, onEnd }
function hlDip(to, s) {   // 화면 전체 어둡게(to = 1) / 밝게(to = 0), s 초 동안
    const d = hud.dip;
    if (!s) { d.style.transition = 'none'; d.style.opacity = to; return; }
    d.style.transition = `opacity ${s}s`; d.style.opacity = to;
}
// 장면 시작 a(보이는 경주 초)까지 조용히 따라잡는다: 출발 연출 없이 경주로, 그 앞 사건·당첨 자리 바뀜은 상태만, '마지막 직선' 외침은 이미 지났으면 생략
function hlCatchUp(a) {
    enterRace(false);
    const pl = SH.pl, ev = SH.tl.events;
    while (SH.ek < ev.length && pl.evDisp[SH.ek] < a) react(ev[SH.ek], false, SH.ek++);
    while (SH.pk < pl.passes.length && pl.passes[SH.pk].D < a) SH.pk++;
    SH.lastRd = a; SH.lastPos = a - V.callEvery + 0.4;   // 자리 중계는 장면 시작 0.4초 뒤 한 번
    readRace(TM.raceAt(pl, a));
    const ld = packD()[1];
    if (ld > SH.L - C.S * 0.75 && !C.isCurve(SH.start + ld)) SH.finCall = 1;
}
function hlScene(k, now) {
    const sc = HL.scenes[k];
    HL.k = k; HL.t0 = now; HL.out = false;
    beginShow(prepareShow(HL.payload), now);
    SH.hl = SH.done = SH.cue = true;   // 끝 알림(onFinish)·출발 소리(onStart)는 진짜 경주에서만
    const pl = SH.pl;
    if (sc.kind === 'spot') SH.startAt = now - (pl.introS + pl.raceS + pl.dipS + heroAt() - sc.lead) * 1000;
    else {
        SH.startAt = now - (pl.introS + sc.a) * 1000;
        if (sc.a >= 1) hlCatchUp(sc.a);   // 0 이면 출발(문 열림·막 터짐)부터 평소대로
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
    const show = prepareShow(h.payload);
    beginShow(show, performance.now() - (show.pl.totalS + 1) * 1000);
    SH.done = SH.cue = true;
    hlDip(1, 0);
    win().requestAnimationFrame(() => { if (!HL) hlDip(0, 0.4); });
    if (h.onEnd) try { h.onEnd(done); } catch (err) { console.error(err); }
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
        startCue(D);
        if (D < 0) {
            if (SH.phase !== 'pre') { SH.phase = 'pre'; hudReset(); camShot('gateFront', true); warmPlan(); }
            introBodies(0, 0.35);
            SH.D = 0; camera(dt);
        } else showTick(D, dt);
        benchTick(); meRing.visible = false;
    } else if (mode === 'lineup') lineupTick(dt);
    else {
        meRing.visible = false; if (CAM.shot !== 'lineup') camShot('lineup'); camera(dt); }
    if (stage) { stage.tick(clock); if (stage.xmas) stage.xmas.tick(clock, CAM.shot === 'burst'); }
    if (crowd) crowd.tick(dt, clock, cam);
    dustTick(dt); fxTick(dt); hfTick(dt); confTick(dt); bubbleTick(dt); membraneTick(dt); ghostTick(dt); trailTick(dt);
    renderer.info.reset();
    fpsLog.hid = cullBodies(cam, runners, bench);   // 화면 밖 몸은 이 그리기에서만 뺀다
    const blur = SH ? SH.blur : 0;
    if (blur > 0) { blurPass.damp = CAM.cut || !CAM.blurring ? 0 : blur; CAM.blurring = true; composer.render(); }
    else { CAM.blurring = false; renderer.render(scene, cam); }
    cullBodies(null, runners, bench);
    if (INS.a > 0 && SH && SH.phase === 'race') renderInset(); else INS.calls = 0;
    CAM.cut = false;
    fpsLog.cpu += performance.now() - cpu0; fpsLog.n++;
}

function resize() {
    if (!renderer || !container) return;
    const w = boxW = Math.max(1, container.clientWidth), h = boxH = Math.max(1, container.clientHeight);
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
        renderer.domElement.setAttribute('aria-label', tr('derby.canvas'));
        container.appendChild(renderer.domElement);
        scene = new THREE.Scene(); scene.matrixAutoUpdate = false;   // 켜 두면 장면마다 모든 마디의 행렬을 다시 곱한다
        cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 900);
        paintSky = makeSky(scene); paintSky(C.COURSES[0].tint);
        scene.add(new THREE.HemisphereLight(0xfff2d8, 0x4a5a32, 2.15));
        sun = new THREE.DirectionalLight(0xfff0d0, 2.35); sun.castShadow = true; sun.shadow.mapSize.set(MOBILE ? 1024 : 2048, MOBILE ? 1024 : 2048);
        Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 120 }); sun.shadow.bias = -0.0004;
        scene.add(sun, sun.target);
        scene.fog = new THREE.Fog(0xd8e0c0, 70, 340);
        dustT = canTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,.9)'); r.addColorStop(0.45, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
        dustM = makeSheet(new THREE.PlaneGeometry(1, 1), { map: dustT, depthWrite: false }); sparkM = makeSheet(sparkG, { depthTest: false }, 9); confM = makeSheet(confG, { side: THREE.DoubleSide });
        composer = new EffectComposer(renderer);
        composer.addPass(new RenderPass(scene, cam));
        blurPass = new AfterimagePass(0);   // 옆에서 나란히 따라갈 때 앞 장면을 조금 남긴다(산삼 blur)
        blurPass.compFsMaterial.fragmentShader = 'uniform float damp;uniform sampler2D tOld;uniform sampler2D tNew;varying vec2 vUv;void main(){gl_FragColor=mix(texture2D(tNew,vUv),texture2D(tOld,vUv),damp);}';
        blurPass.compFsMaterial.needsUpdate = true;
        composer.addPass(blurPass); composer.addPass(new OutputPass());
        buildDark(); buildBubbles(); buildSpot(); buildGhosts(); buildTrail(); buildAir(); keepFx();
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
    // 대기 화면 — players: [{idx, id|owner, creature, colorIdx, dim}] (서버 preview.players)
    showLineup(players) {
        endShow(); mode = 'lineup';
        paintSky(C.COURSES[0].tint); if (stage) stage.dirtMat.color.set(0xffffff);
        const list = (players || []).slice(0, C.MAX_PLAYERS).map((p, k) => ({ i: p.idx != null ? p.idx : k, owner: p.owner || p.id, creature: p.creature, colorIdx: p.colorIdx != null ? p.colorIdx : k, dim: p.dim }));
        return setRunners(list);
    },
    // 경주 — startAtMs = 인트로 시작(performance.now 기준). 이미 지났으면 그 시각부터(늦은 탭·다시 보기), 아직이면 출발문 앞에서 기다린다
    playReveal(payload, startAtMs) {
        const tok = ++revealTok;
        const list = (payload.players || []).map((p, k) => ({ i: p.idx != null ? p.idx : k, gate: p.gate != null ? p.gate : (p.idx != null ? p.idx : k), owner: p.owner || p.id, creature: p.creature, colorIdx: p.colorIdx != null ? p.colorIdx : k, pickers: p.pickers || null }));
        const benchList = (payload.bench || []).map(b => ({ gate: b.gate, owner: b.owner || b.id, creature: b.creature, colorIdx: b.colorIdx != null ? b.colorIdx : b.gate }));
        const show = prepareShow(payload);
        if (HL) { HL = null; hlDip(1, 0); }   // 하이라이트 중 새 판·다시 보기 — 바로 끊는다(동물 준비되는 동안 어둡게)
        return setRunners(list, benchList).then(ok => {
            if (!ok || tok !== revealTok) return false;
            beginShow(show, startAtMs);
            return true;
        });
    },
    // 하이라이트 — hl = DerbyHighlight.pick(payload). onEnd(done) = 다 봤으면 true, 그만 보기면 false(새 판·정지로 끊기면 부르지 않는다)
    playHighlight(payload, hl, onEnd) {
        return Derby3D.playReveal(payload, performance.now()).then(ok => {
            if (!ok) return false;
            HL = { payload, scenes: hl.scenes.concat(hl.spot ? [hl.spot] : []), dip: hl.dip || 0.3, k: 0, onEnd };
            hlScene(0, performance.now());
            return true;
        });
    },
    stopHighlight() { if (HL) hlEnd(false); },
    stop() { revealTok++; HL = null; endShow(); bench.forEach(R => { R.g.visible = false; }); mode = runners.length ? 'lineup' : 'empty'; camShot('lineup', true); },
    setMe(name) { me = name || ''; markMe(); },
    setChristmas(on) { christmas = !!on; if (stage) dressStage(); },     // 관리자 이벤트 1225 — 경기장에 크리스마스 트리
    setMyPick(creature) { myPick = creature || ''; markMe(); },   // 대기 줄에서 내 동물 표시(고르기는 비밀이라 나만 안다)
    isRacing() { return mode === 'show' && !!SH && !HL && (performance.now() - SH.startAt) / 1000 < SH.pl.totalS; },
    onFinish(cb) { finishCb = cb; },                                     // 단상까지 다 끝난 순간
    onFinale(cb) { finaleCb = cb; },                                     // 당첨 등수 동물이 들어온 순간
    onEvent(cb) { eventCb = cb; },                                       // 화면에 나온 사건 { type, i, j } — 출발은 { type: 'startRun' }
    onStart(cb, leadS) { startCb = cb; startLead = leadS || 0; },        // 문이 열리기 leadS 초 전
    // 점검용(AutoTest): 지금 카메라에서 동물마다 화면 위치(가운데 기준 ±1, 화면 앞이면 1, 키(화면 높이 비율), 가림)·바위·돌멩이 위치
    probe() {
        if (!SH || !cam) return null;
        cam.updateMatrixWorld();
        const scr = {}, pt = v => { v.project(cam); return [+v.x.toFixed(3), +v.y.toFixed(3), v.z < 1 ? 1 : 0]; };
        for (const R of runners) {
            const y0 = tv.copy(R.g.position).project(cam).y; tv.copy(R.g.position); tv.y += R.top; const y1 = tv.project(cam).y;
            tv.copy(R.g.position); tv.y += R.top * 0.5; scr[R.i] = [...pt(tv), +((y1 - y0) / 2).toFixed(3), +R.veil.toFixed(2)];
        }
        const p = cam.position, q = cam.quaternion;
        return { D: SH.D, phase: SH.phase, shot: CAM.shot, ang: CAM.ang, who: CAM.whoSet.slice(), scr, rocks: SH.rocks.filter(B => B.on).map(B => pt(tv.copy(B.m.position))), pebs: [...SH.pebM].filter(x => x[1].visible).map(([b, m]) => [...pt(tv.copy(m.position)), b.q]),
            inset: INS.a > 0.5, cut: hud.cut.classList.contains('on'), cam: [p.x, p.y, p.z, q.x, q.y, q.z, q.w, cam.fov], clk: clock };
    },
    debug() {
        return {
            mode, fps: fpsLog.fps, runners: runners.length, phase: SH ? SH.phase : null, D: SH ? SH.D : null, shot: CAM.shot, hero: SH ? !!SH.heroOn : false, hl: HL ? { k: HL.k, n: HL.scenes.length, kind: HL.scenes[HL.k].kind } : null,
            inset: INS.show, insetLayout: INS.layout, insetCalls: INS.calls, my: SH && SH.my ? { i: SH.my.i, rk: SH.my.rk } : null,
            calls: renderer ? renderer.info.render.calls : 0, triangles: renderer ? renderer.info.render.triangles : 0, cpu: fpsLog.cpu, frames: fpsLog.n, hid: fpsLog.hid, vig: crowd ? crowd.stats() : null,
            sizes: runners.map(R => [R.creature, +R.top.toFixed(2), +(R.hw * 2).toFixed(2), +(R.hl * 2).toFixed(2)]),   // 몸 키·너비·길이 m
            plan: SH ? { introS: SH.pl.introS, raceS: SH.pl.raceS, dipS: SH.pl.dipS, podiumS: SH.pl.podiumS, totalS: SH.pl.totalS, tFin: SH.pl.tFin, cuts: SH.pl.cuts, evDisp: SH.pl.evDisp, evMute: SH.pl.evMute, shots: SH.pl.shots, passes: SH.pl.passes, segs: SH.pl.segs, events: SH.tl.events } : null
        };
    }
};
window.Derby3D = Derby3D;
window.dispatchEvent(new Event('derby3d-ready'));
