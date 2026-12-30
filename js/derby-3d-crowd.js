// 데리스 관중 — 관중석 낱장 관중(달리는 종 + 스킨 입은 동물을 한 장 아틀라스에, 그림 호출 1번) + 안마당 놀이 무리(주사위 돗자리·룰렛) + 화면 밖 몸 숨기기.
// 전부 그림이다: 결과·시간표와 무관. 주사위 눈·룰렛 칸·누가 기뻐할지는 고정 시드 해시를 시계에서 계산한다(안 보일 때 건너뛰어도 이어진다 — 난수 함수 안 씀).
// 아낌: 무리마다 화면 안(절두체)인지 보고 밖이면 숨기고 자세 계산을 건너뛴다. 멀면 3D 동물 대신 관중석과 같은 낱장(같은 그림 호출)으로 바꾼다. 그림자는 안 드리운다.
import * as THREE from 'three';
import { createCharacter, freeBody } from './derby-character.js';
import { makeMotion } from './derby-motion.js';
import { canTex } from './derby-3d-world.js';

const C = window.DerbyCourse;
const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const ease3 = u => u * u * (3 - 2 * u);
// 낱장 한 칸 크기(px)·한 줄 칸 수·'win' 두 장면 시각·스킨 입은 변형 수. fill = 관중석 자리 채우는 비율(폰은 덜)
const ATLAS = { cw: 128, ch: 208, cols: 4, frames: [0.39, 1.15], skins: 6, fill: { pc: 1, phone: 0.6 } };
// 놀이 무리. near = 이 거리(m) 안이고 화면 안일 때만 3D(밖이면 낱장), hyst = 넘나들 때 흔들림 막는 폭, r = 화면 안 판정 공 반지름
// spots: [종류, 한 바퀴 위치 u(m), 레인(음수 = 안마당 쪽, m)] — 경주 카메라(옆 따라가기·마지막 직선 정면·출발)에 실제로 걸리는 자리(docs/goal/deguri-race-3d.md)
// phone = 폰에서 쓰는 무리 수. scale = 시연 배율에 곱하는 몸 크기(관중이라 조금 작게)
const VIG = {
    near: { pc: 42, phone: 30 }, hyst: 3, r: 2.6, scale: 0.86, phone: 2, clear: 5,   // clear = 무리 자리에서 이 반지름(m) 안 굽이 나무는 치운다
    // 2026-12-14 측정(장거리 74초·단거리 34초를 실제 시간으로 재생해 무리마다 화면에 걸린 프레임): 앞 직선 초입 = 옆·따라가기·단상(장·단 모두),
    // 왼쪽 굽이 안 = 단거리 출발·장거리 따라가기, 뒤 직선 연못가 = 장거리 중반 옆·정면. 폰은 앞 두 무리만
    spots: [['dice', 10, -6], ['wheel', 290, -8], ['dice', 215, -7]],
    dice: { period: 6.5, roll: 1.3, cheer: 2.2, size: 0.24, jump: 0.85, spin: 15, mat: [3.0, 2.2], seats: [[-0.95, -0.25], [0.95, -0.25], [0, -0.8]] },
    wheel: { period: 7.5, spin: 4.2, cheer: 2.4, turns: 3, seg: 8, r: 0.62, h: 1.3, hop: 0.12, seats: [[-1.3, 0.75], [1.3, 0.75], [-0.55, 1.55]] }
};
const SEG_COLORS = ['#c0392b', '#f2efe6', '#2f5fa8', '#e0b02e', '#c0392b', '#f2efe6', '#3f8a2a', '#e0b02e'];

const _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sp = new THREE.Sphere(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _ax = new THREE.Vector3();
function frustumOf(cam) { cam.updateMatrixWorld(); _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); return _fr.setFromProjectionMatrix(_pm); }

// 화면 밖 동물 몸 숨기기 — 그리기 바로 앞에 cam 으로 부르고, 그린 뒤 cam=null 로 다시 다 보이게(다른 곳에서 따로 찍는 장면에 영향 없게).
// 그림자가 화면 안으로 들어올 수 있어 판정 공을 몸보다 넉넉히 잡는다. 반환 = 숨긴 수
export function cullBodies(cam, ...lists) {
    const fr = cam && frustumOf(cam); let hid = 0;
    for (const list of lists) for (const R of list) {
        if (!fr) { R.piv.visible = true; continue; }
        _sp.center.copy(R.g.position); _sp.center.y += R.top * 0.5; _sp.radius = R.top + 1.6;
        R.piv.visible = fr.intersectsSphere(_sp); if (!R.piv.visible) hid++;
    }
    return hid;
}

// 관중 한 벌: runners = 달리는 동물(낱장 찍는 몸), withAlone·grabPixels = derby-3d.js 의 따로 찍기, load() → [gear, …종 파일](kinds 순서)
export function makeCrowd({ renderer, scene, stage, runners, withAlone, grabPixels, mobile, scale, load }) {
    const kinds = [...new Set(runners.map(R => R.creature))];
    const bodyOf = id => runners.find(R => R.creature === id);
    // 낱장 변형: 종마다 기본 + 스킨 입은 변형 ATLAS.skins 개(종을 돌아가며, 고를 수 있는 스킨 중 해시로)
    const xmas = runners[0].skin === 'xmas';   // 크리스마스 이벤트에는 관중도 모두 산타·루돌프 차림
    const vars = kinds.map(id => ({ id, skin: bodyOf(id).skin }));
    if (!xmas) for (let i = 0; i < ATLAS.skins; i++) {
        const id = kinds[i % kinds.length], spec = bodyOf(id).spec, opts = [spec.skin, 'gentleman', ...(spec.styles || []).map(s => s.id)];
        for (let k = 0; k < opts.length; k++) { const skin = opts[(Math.floor(hash(i * 13.7 + kinds.length) * opts.length) + k) % opts.length]; if (!vars.some(v => v.id === id && v.skin === skin)) { vars.push({ id, skin }); break; } }
    }
    // 한 렌더 타깃에 칸마다 그리고 한 번에 읽는다
    const { cw, ch, cols } = ATLAS, rows = Math.ceil(vars.length * 2 / cols), W = cw * cols, H = ch * rows;
    const rt = new THREE.WebGLRenderTarget(W, H, { colorSpace: THREE.SRGBColorSpace });
    rt.scissorTest = true; renderer.setClearColor(0, 0);
    let maxH = 1;
    vars.forEach((v, k) => {
        const R = bodyOf(v.id), h = R.top * 1.18, w = h * cw / ch; maxH = Math.max(maxH, h);
        const oc = new THREE.OrthographicCamera(-w / 2, w / 2, h, 0, 0.1, 20); oc.position.set(0, 0, 4); oc.updateMatrixWorld();
        R.actor.setSkin(v.skin);
        withAlone(R, m => {
            ATLAS.frames.forEach((t, f) => {
                R.pose('win', t, 0, 0); m.updateMatrixWorld(true);
                const cell = k * 2 + f, x = (cell % cols) * cw, y = H - (Math.floor(cell / cols) + 1) * ch;
                rt.viewport.set(x, y, cw, ch); rt.scissor.set(x, y, cw, ch);
                renderer.setRenderTarget(rt); renderer.clear(); renderer.render(m.parent, oc);
            });
        });
        R.actor.setSkin(R.skin || 'base');
    });
    const atlas = grabPixels(rt, W, H);
    renderer.setRenderTarget(null); rt.dispose();
    const tex = new THREE.CanvasTexture(atlas); tex.colorSpace = THREE.SRGBColorSpace;
    const cellH = Math.min(1.55, maxH * 0.95), cellW = cellH * cw / ch;

    // 놀이 무리 자리·동물(3D 를 만들기 전에 정해 낱장 자리도 같이 잡는다)
    const nearM = mobile ? VIG.near.phone : VIG.near.pc;
    const skinned = vars.map((v, k) => k).filter(k => vars[k].skin !== 'base');
    const groups = (mobile ? VIG.spots.slice(0, VIG.phone) : VIG.spots).map(([kind, u, lane], g) => {
        const o = C.path(u, lane), out = new THREE.Vector3(-o.tz, 0, o.tx), yaw = Math.atan2(out.x, out.z), Kd = VIG[kind];
        const pos = new THREE.Vector3(o.x, 0, o.z), rot = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
        const seats = Kd.seats.map(([x, z], j) => {
            const vi = skinned.length && j < 2 ? skinned[(g * 2 + j) % skinned.length] : (g + j) % vars.length;
            const local = new THREE.Vector3(x, 0, z), face = kind === 'dice' ? Math.atan2(-x, -z) : Math.atan2(-x, -(z - 0.05));
            return { vi, local, face, world: local.clone().applyQuaternion(rot).add(pos), ph: hash(g * 7 + j * 3.3) };
        });
        return { kind, g, pos, yaw, seats, center: pos.clone().setY(0.8), near: false, seen: 0, nearN: 0, px: 0, root: null, props: null, members: [], slot: 0 };
    });

    // 무리 자리를 가리는 굽이 안 나무는 크기 0(인스턴스 행렬만 — 경기장은 그대로)
    if (stage.innerTrees) {
        const [leaf, trunk] = stage.innerTrees, m = new THREE.Matrix4(), p = new THREE.Vector3(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
        for (let k = 0; k < leaf.count; k++) {
            leaf.getMatrixAt(k, m); p.setFromMatrixPosition(m);
            if (groups.some(G => Math.hypot(G.pos.x - p.x, G.pos.z - p.z) < VIG.clear)) { leaf.setMatrixAt(k, zero); trunk.setMatrixAt(k, zero); }
        }
        leaf.instanceMatrix.needsUpdate = trunk.instanceMatrix.needsUpdate = true;
    }
    // 관중석 + 놀이 무리 낱장 자리(가까우면 크기 0 으로 숨김) — 한 인스턴스 덩어리
    const fill = mobile ? ATLAS.fill.phone : ATLAS.fill.pc;
    const spots = stage.crowdSpots.filter((p, k) => hash(k * 2.7 + 0.5) < fill);
    const seatsAll = groups.flatMap(G => G.seats.map(s => ({ G, s })));
    const n = spots.length + seatsAll.length;
    const base = new THREE.PlaneGeometry(1, 1); base.translate(0, 0.5, 0);
    const geo = new THREE.InstancedBufferGeometry(); geo.index = base.index; geo.setAttribute('position', base.attributes.position); geo.setAttribute('uv', base.attributes.uv);
    const off = new Float32Array(n * 3), cellA = new Float32Array(n), ph = new Float32Array(n), sc = new Float32Array(n), scOn = new Float32Array(n);
    spots.forEach((p, k) => { off.set(p, k * 3); cellA[k] = Math.floor(hash(k * 3.1) * vars.length) * 2; ph[k] = hash(k * 7.7); sc[k] = (0.8 + hash(k * 1.3) * 0.35) * (hash(k * 5.9) < 0.5 ? -1 : 1); });
    seatsAll.forEach(({ G, s }, j) => {
        const k = spots.length + j, v = vars[s.vi];
        if (!j || seatsAll[j - 1].G !== G) G.slot = k;
        off.set([s.world.x, 0.03, s.world.z], k * 3); cellA[k] = s.vi * 2; ph[k] = s.ph;
        scOn[k] = bodyOf(v.id).top * VIG.scale * 1.18 / cellH * (s.local.x < 0 ? 1 : -1); sc[k] = scOn[k];
    });
    const scAttr = new THREE.InstancedBufferAttribute(sc, 1);
    geo.setAttribute('iOff', new THREE.InstancedBufferAttribute(off, 3)); geo.setAttribute('iCell', new THREE.InstancedBufferAttribute(cellA, 1));
    geo.setAttribute('iPh', new THREE.InstancedBufferAttribute(ph, 1)); geo.setAttribute('iSc', scAttr); geo.instanceCount = n;
    const uni = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: null }, time: { value: 0 }, excite: { value: 0.3 }, cw: { value: cellW }, ch: { value: cellH } }]);
    uni.map.value = tex;
    const mat = new THREE.ShaderMaterial({
        uniforms: uni, fog: true,
        vertexShader: `attribute vec3 iOff;attribute float iCell,iPh,iSc;uniform float time,excite,cw,ch;varying vec2 vUv;
#include <common>
#include <fog_pars_vertex>
void main(){float fr=mod(floor(time*(2.+5.*excite)+iPh*9.),2.);float cell=iCell+fr;float col=mod(cell,${cols}.),row=floor(cell/${cols}.);
 vUv=vec2((col+uv.x)/${cols}.,1.-(row+1.-uv.y)/${rows}.);
 vec3 r=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0]));float hop=max(0.,sin(time*(4.+7.*excite)+iPh*6.2832))*.16*excite;
 vec3 p=iOff+r*(position.x*cw*iSc)+vec3(0.,position.y*ch*abs(iSc)+hop,0.);vec4 mvPosition=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mvPosition;
#include <fog_vertex>
}`,
        fragmentShader: `uniform sampler2D map;varying vec2 vUv;
#include <common>
#include <fog_pars_fragment>
void main(){vec4 c=texture2D(map,vUv);if(c.a<.5)discard;gl_FragColor=vec4(c.rgb,1.);
#include <fog_fragment>
#include <colorspace_fragment>
}`
    });
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; stage.group.add(mesh);
    const impostor = (G, on) => { for (let j = 0; j < G.seats.length; j++) sc[G.slot + j] = on ? scOn[G.slot + j] : 0; scAttr.needsUpdate = true; };

    // 3D 놀이 무리(종 파일이 오면)
    const vroot = new THREE.Group(); vroot.name = 'derby-vignettes'; scene.add(vroot);
    const own = [];   // 직접 만든 도형·재질·그림(치울 때 버림). 동물 몸은 원본과 나눠 쓰는 것이라 버리지 않는다
    const keep = o => { own.push(o); return o; };
    let dead = false;
    load().then(([gear, ...files]) => {
        if (dead) return;
        for (const G of groups) buildGroup(G, gear, id => files[kinds.indexOf(id)]);
    }).catch(() => {});

    function buildGroup(G, gear, fileOf) {
        G.root = new THREE.Group(); G.props = new THREE.Group();
        for (const grp of [G.root, G.props]) { grp.position.copy(G.pos); grp.rotation.y = G.yaw; vroot.add(grp); }
        if (G.kind === 'dice') buildDice(G); else buildWheel(G);
        G.seats.forEach((s, j) => {
            const v = vars[s.vi], R = bodyOf(v.id), actor = createCharacter(fileOf(v.id), R.spec, { hat: gear.hat, bow: gear.bow }, 2);
            actor.setSkin(v.skin);
            actor.model.scale.setScalar((scale[v.id] || 1.1) * VIG.scale);
            actor.model.traverse(o => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
            actor.model.position.copy(s.local); actor.model.rotation.y = s.face;
            G.root.add(actor.model);
            G.members.push({ model: actor.model, pose: makeMotion(actor.model, v.id, 7 + G.g * 3 + j), y: s.local.y, ph: s.ph });
        });
        still(G, true);
    }
    function still(G, on) { G.root.visible = !on; G.root.traverse(o => { o.matrixAutoUpdate = !on; }); }   // 안 보일 때는 행렬 계산도 쉰다(숨기기만 하면 장면마다 뼈까지 다시 계산한다)
    function buildDice(G) {
        const D = VIG.dice;
        const gingham = keep(canTex(128, 128, (g, w, h) => { g.fillStyle = '#fbf6ec'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(200,58,44,.55)'; for (let i = 0; i < 8; i += 2) { g.fillRect(i * 16, 0, 16, h); g.fillRect(0, i * 16, w, 16); } }, [3, 2]));
        const mat = new THREE.Mesh(keep(new THREE.PlaneGeometry(D.mat[0], D.mat[1])), keep(new THREE.MeshLambertMaterial({ map: gingham })));
        mat.rotation.x = -Math.PI / 2; mat.position.y = 0.03; mat.receiveShadow = true; G.props.add(mat);
        // 주사위: 한 그림(3×2 칸)에 여섯 면 — 그림 호출 1번. 면 번호 +x3 −x4 +y1 −y6 +z2 −z5(마주 보는 면 합 7), 1은 붉은 큰 눈
        const pipT = keep(canTex(384, 256, (g) => {
            const P = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
            for (let f = 1; f <= 6; f++) {
                const cx = ((f - 1) % 3) * 128 + 64, cy = Math.floor((f - 1) / 3) * 128 + 64;
                g.fillStyle = '#fbfbf6'; g.fillRect(cx - 64, cy - 64, 128, 128); g.strokeStyle = '#d8d2c4'; g.lineWidth = 6; g.strokeRect(cx - 61, cy - 61, 122, 122);
                g.fillStyle = f === 1 ? '#d8281c' : '#2a1f14';
                for (const [a, b] of P[f]) { g.beginPath(); g.arc(cx + a * 32, cy + b * 32, f === 1 ? 22 : 12, 0, 7); g.fill(); }
            }
        }));
        pipT.wrapS = pipT.wrapT = THREE.ClampToEdgeWrapping;
        const box = keep(new THREE.BoxGeometry(D.size, D.size, D.size)), uv = box.attributes.uv, FACE = [3, 4, 1, 6, 2, 5];
        for (let i = 0; i < uv.count; i++) { const f = FACE[Math.floor(i / 4)] - 1, c = f % 3, r = Math.floor(f / 3); uv.setXY(i, (c + uv.getX(i)) / 3, (1 - r + uv.getY(i)) / 2); }
        G.dice = new THREE.Mesh(box, keep(new THREE.MeshLambertMaterial({ map: pipT }))); G.dice.position.y = D.size / 2 + 0.03; G.root.add(G.dice);
    }
    function buildWheel(G) {
        const Wh = VIG.wheel;
        const faceT = keep(canTex(256, 256, (g, w) => {
            const c = w / 2, a0 = -Math.PI / 2 - Math.PI / Wh.seg;
            for (let k = 0; k < Wh.seg; k++) { g.fillStyle = SEG_COLORS[k % SEG_COLORS.length]; g.beginPath(); g.moveTo(c, c); g.arc(c, c, c, a0 + k * 2 * Math.PI / Wh.seg, a0 + (k + 1) * 2 * Math.PI / Wh.seg); g.closePath(); g.fill(); }
            g.strokeStyle = '#2a1f14'; g.lineWidth = 5; for (let k = 0; k < Wh.seg; k++) { const a = a0 + k * 2 * Math.PI / Wh.seg; g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(a) * c, c + Math.sin(a) * c); g.stroke(); }
            g.lineWidth = 14; g.beginPath(); g.arc(c, c, c - 7, 0, 7); g.stroke(); g.fillStyle = '#e0a82e'; g.beginPath(); g.arc(c, c, 22, 0, 7); g.fill();
        }));
        faceT.wrapS = faceT.wrapT = THREE.ClampToEdgeWrapping;
        const wood = keep(new THREE.MeshLambertMaterial({ color: 0x8a5a36 }));
        const post = new THREE.Mesh(keep(new THREE.BoxGeometry(0.14, Wh.h, 0.14)), wood); post.position.set(0, Wh.h / 2, -0.12); G.props.add(post);
        const foot = new THREE.Mesh(keep(new THREE.BoxGeometry(0.9, 0.1, 0.5)), wood); foot.position.set(0, 0.05, -0.12); G.props.add(foot);
        const pin = new THREE.Mesh(keep(new THREE.ConeGeometry(0.09, 0.22, 4)), keep(new THREE.MeshLambertMaterial({ color: 0xd8281c }))); pin.rotation.x = Math.PI; pin.position.set(0, Wh.h + Wh.r + 0.06, 0.03); G.props.add(pin);
        // 바퀴: 원기둥 하나(옆면도 같은 그림 — 테두리가 색 띠로 보인다). 축은 앞(+z)
        G.wheel = new THREE.Group(); G.wheel.position.set(0, Wh.h, -0.02); G.props.add(G.wheel);
        const disc = new THREE.Mesh(keep(new THREE.CylinderGeometry(Wh.r, Wh.r, 0.08, 32)), keep(new THREE.MeshLambertMaterial({ map: faceT }))); disc.rotation.x = Math.PI / 2; G.wheel.add(disc);
    }

    // 주사위 판: 시계로 몇 번째 판인지 → 나온 눈(해시), 굴러가는 중이면 튀며 돈다. 끝나면 눈 번호에 맞는 동물이 기뻐한다
    const UPS = { 1: [0, 0, 0], 6: [Math.PI, 0, 0], 2: [-Math.PI / 2, 0, 0], 5: [Math.PI / 2, 0, 0], 3: [0, 0, Math.PI / 2], 4: [0, 0, -Math.PI / 2] }, eu = new THREE.Euler();
    function diceTick(G, clock, near) {
        const D = VIG.dice, T = clock + G.g * 2.1, c = Math.floor(T / D.period), t = T - c * D.period, face = 1 + Math.floor(hash(c * 3.7 + G.g) * 6);
        let cheer = -1, ct = 0;
        if (t > D.roll && t < D.roll + D.cheer) { cheer = (face - 1) % G.members.length; ct = t - D.roll; }
        if (near && G.dice) {
            const u = Math.min(1, t / D.roll), up = UPS[face];
            _q.setFromEuler(eu.set(up[0], 0, up[2])); _q2.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, hash(c * 1.9) * 6.28); _q.premultiply(_q2);
            _ax.set(hash(c * 2.3) - 0.5, 0.6, hash(c * 5.1) - 0.5).normalize(); _q2.setFromAxisAngle(_ax, (1 - u) * (1 - u) * D.spin);
            G.dice.quaternion.copy(_q).multiply(_q2);
            G.dice.position.set(Math.sin(u * 3) * 0.15 * (1 - u), D.size / 2 + 0.03 + D.jump * Math.abs(Math.sin(Math.PI * 2.5 * u)) * Math.pow(1 - u, 1.3), 0.1);
        }
        return [cheer, ct, t < D.roll];
    }
    // 룰렛 판: 칸 s(c)에 멈춘다 — 앞 판 칸에서 이어 3바퀴 + 칸 차이만큼 돌아 늦춰지며 선다. 도는 동안 동물은 들썩, 선 뒤 칸 번호의 동물이 기뻐한다
    function wheelTick(G, clock) {
        const Wh = VIG.wheel, T = clock + G.g * 1.7, c = Math.floor(T / Wh.period), t = T - c * Wh.period, seg = 2 * Math.PI / Wh.seg;
        const s0 = Math.floor(hash((c - 1) * 4.3 + G.g) * Wh.seg), s1 = Math.floor(hash(c * 4.3 + G.g) * Wh.seg), u = Math.min(1, t / Wh.spin);
        if (G.wheel) G.wheel.rotation.z = s0 * seg + (Wh.turns * 2 * Math.PI + (s1 - s0) * seg) * (1 - Math.pow(1 - u, 3));
        let cheer = -1, ct = 0;
        if (t > Wh.spin && t < Wh.spin + Wh.cheer) { cheer = s1 % Math.max(1, G.members.length); ct = t - Wh.spin; }
        return [cheer, ct, t < Wh.spin];
    }

    const stats = { frames: 0 };
    const crowd = {
        mesh, uni, tex, excite: 0.25,
        tick(dt, clock, cam) {
            uni.time.value = clock; uni.excite.value += (crowd.excite - uni.excite.value) * Math.min(1, dt * 3);
            stats.frames++;
            const fr = frustumOf(cam), tanH = Math.tan(cam.fov * Math.PI / 360), hpx = renderer.domElement.height / renderer.getPixelRatio();
            for (const G of groups) {
                _sp.center.copy(G.center); _sp.radius = VIG.r;
                const seen = fr.intersectsSphere(_sp), d = cam.position.distanceTo(G.center);
                const near = seen && !!G.root && d < nearM + (G.near ? VIG.hyst : -VIG.hyst);
                if (near !== G.near) { G.near = near; still(G, !near); impostor(G, !near); }
                if (!seen) continue;
                G.seen++; if (near) G.nearN++; G.px = Math.max(G.px, VIG.r / Math.max(0.1, d) / tanH * hpx / 2);
                const [cheer, ct, busy] = G.kind === 'dice' ? diceTick(G, clock, near) : wheelTick(G, clock);
                if (!near) continue;
                G.members.forEach((M, j) => {
                    const tt = clock + M.ph * 5;
                    if (j === cheer) { M.pose('win', ct, 0, 0); M.model.position.y = M.y; }
                    else if (G.kind === 'wheel' && busy) { M.pose('ready', tt, 0, 0); M.model.position.y = M.y + Math.abs(Math.sin(tt * 7)) * VIG.wheel.hop; }
                    else { M.pose('idle', tt, 0, 0); M.model.position.y = M.y; }
                });
            }
        },
        stats() { return { frames: stats.frames, groups: groups.map(G => ({ kind: G.kind, at: [+G.pos.x.toFixed(1), +G.pos.z.toFixed(1)], seen: G.seen, near: G.nearN, px: Math.round(G.px), on: G.near })), crowd: spots.length, cells: vars.length * 2, skins: vars.filter(v => v.skin !== 'base').map(v => v.id + '/' + v.skin) }; },
        resetStats() { stats.frames = 0; for (const G of groups) { G.seen = G.nearN = 0; G.px = 0; } },
        dispose() {
            dead = true;
            if (mesh.parent) mesh.parent.remove(mesh); geo.dispose(); base.dispose(); mat.dispose(); tex.dispose();
            scene.remove(vroot); for (const o of own) o.dispose();
            for (const G of groups) for (const M of G.members) freeBody(M.model);
        }
    };
    return crowd;
}
