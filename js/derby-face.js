// 얼굴 표정: 눈·입이 머리 그림(부품 Mesh_Head 의 무늬)에 그려져 있어서, 그 그림을 바탕으로 원래 눈·입을 얼굴색으로 덮고
// 새 표정을 그린 그림을 미리 만들어 두었다가 그 자리 그림만 바꿔 낀다 — 얼굴에 붙어 굽고, 그리기 호출·셰이더는 그대로다.
// 그림은 종마다 한 벌(같은 동물끼리 나눠 씀), 무늬 목록(pics — derby-character.js)은 몸마다 따로라 서로 다른 표정을 지을 수 있다.
import * as THREE from 'three';

const SIZE = 512, INK = '#3b1810', TAU = Math.PI * 2;

// 그리는 좌표: 코 위 한가운데가 (0, 0), 가로 1 = 원본 그림 1px. 세로는 머리에 감기며 눌리는 만큼(squeeze) 미리 늘려 그린다
const line = (g, w, pts, color = INK) => {
    g.lineWidth = w; g.strokeStyle = color; g.beginPath();
    pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
};
const disc = (g, x, y, rx, ry, fill, w = 0) => {
    g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.fillStyle = fill; g.fill();
    if (w) { g.lineWidth = w; g.strokeStyle = INK; g.stroke(); }
};
const wavy = (g, w, x0, x1, y, amp, n) => line(g, w, Array.from({ length: 41 }, (_, k) => [x0 + (x1 - x0) * k / 40, y + amp * Math.sin(k / 40 * n * TAU)]));
const tongue = (g, x, y, w, h) => {
    g.beginPath(); g.moveTo(x - w, y); g.lineTo(x - w, y + h - w); g.arc(x, y + h - w, w, Math.PI, 0, true); g.lineTo(x + w, y); g.closePath();
    g.fillStyle = '#ff7d8c'; g.fill(); g.lineWidth = 13; g.strokeStyle = INK; g.stroke();
    line(g, 7, [[x, y + 6], [x, y + h - w * 1.1]], '#c8485e');
};
const lip = (g, F) => { if (F.lip) g.transform(...F.lip); };   // 입만 옮기고 늘리기(눈을 다 그린 뒤 부른다)
const DRAW = {
    // 맞는 순간: 눈 질끈, 이 악물기
    ouch(g, F) {
        for (const s of [-1, 1]) line(g, 25, [[s * 168, -66], [s * 66, -12], [s * 168, 40]], F.eye);
        lip(g, F); g.beginPath(); g.roundRect(-78, 66, 156, 66, 26); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 17; g.strokeStyle = INK; g.stroke();
        line(g, 8, [[-70, 99], [70, 99]]); for (const x of [-38, 0, 38]) line(g, 8, [[x, 70], [x, 128]]);
    },
    // 공중: 짝짝이로 튀어나온 눈, 목젖이 보이는 비명
    scream(g, F) {
        disc(g, -108, -34, 84, 84, '#fff', 17); disc(g, 106, -30, 72, 72, '#fff', 17);
        disc(g, -100, -30, 15, 15, INK); disc(g, 100, -28, 13, 13, INK);
        lip(g, F); disc(g, 0, 134, 74, 74, '#6b1a1c', 17);
        g.save(); g.beginPath(); g.ellipse(0, 134, 66, 66, 0, 0, TAU); g.clip(); disc(g, 0, 196, 56, 44, '#ff7d8c'); g.restore();
    },
    // 뻗음: X 눈에 혀 빼꼼
    ko(g, F) {
        for (const s of [-1, 1]) { line(g, 25, [[s * 112 - 50, -62], [s * 112 + 50, 38]], F.eye); line(g, 25, [[s * 112 + 50, -62], [s * 112 - 50, 38]], F.eye); }
        lip(g, F); tongue(g, 34, 84, 29, 92); wavy(g, 17, -72, 78, 82, 8, 1);
    },
    // 어질어질: 소용돌이 눈, 물결 입
    swirl(g, F) {
        for (const s of [-1, 1]) {
            disc(g, s * 108, -22, 76, 76, '#fff', 15);
            line(g, 13, Array.from({ length: 70 }, (_, k) => { const a = k / 69 * TAU * 2.4 * s, r = 4 + 58 * k / 69; return [s * 108 + r * Math.cos(a), -22 + r * Math.sin(a)]; }));
        }
        lip(g, F); wavy(g, 18, -86, 86, 98, 15, 2);
    },
    // 일어나는 중: 반쯤 감긴 멍한 눈(따로 노는 눈동자), 헤 벌린 입에 침
    groggy(g, F) {
        for (const s of [-1, 1]) {
            const x = s * 106, r = 66;
            disc(g, x, -16, r, r, '#fff'); disc(g, x + (s < 0 ? -20 : 26), s < 0 ? 18 : 8, 21, 21, INK);
            g.beginPath(); g.ellipse(x, -16, r, r, 0, Math.PI, TAU); g.closePath(); g.fillStyle = F.fur; g.fill();
            g.lineWidth = 16; g.strokeStyle = INK; g.beginPath(); g.ellipse(x, -16, r, r, 0, 0, TAU); g.stroke();
            line(g, 20, [[x - r, -16 + s * 5], [x + r, -16 - s * 5]]);
        }
        lip(g, F); disc(g, -4, 98, 44, 25, '#6b1a1c', 15);
        g.beginPath(); g.moveTo(44, 104); g.quadraticCurveTo(76, 150, 50, 156); g.quadraticCurveTo(24, 150, 44, 104); g.fillStyle = '#8fd8ff'; g.fill(); g.lineWidth = 9; g.strokeStyle = INK; g.stroke();
    },
    // 약 올리기: 한쪽 눈 찡긋, 실눈으로 흘겨보기, 혀 메롱
    tease(g, F) {
        line(g, 24, [[-166, -8], [-112, -58], [-58, -8]], F.eye);
        disc(g, 108, -22, 64, 64, '#fff', 15); disc(g, 84, -16, 24, 24, INK); line(g, 20, [[38, -46], [178, -56]]);
        lip(g, F); line(g, 15, [[-72, 76], [0, 100], [72, 76]]); tongue(g, 14, 86, 30, 86);
    }
};
// 종마다: 머리 메시 이름(없으면 Mesh_Head), 그림 한 변을 몇 칸으로 보나(표정 크기가 여기에 맞는다), 한가운데, 세로 배율, 입만 따로 옮기고 늘리기(없으면 그대로), 얼굴색·털색·선 눈색(없으면 INK), 덮을 자리 [x, y, 반너비, 반높이, 색(없으면 얼굴색)]
// belly: 몸통 그림에 구워진 팔 그림자 — 팔을 치켜들면 배에 뚫린 구멍처럼 보여서, 표정을 짓는 동안만 지운 그림(한 장)으로 바꾼다
// hide: 표정을 짓는 동안 감출 메시 이름(눈이 따로 된 동물)
// warp: 세로로 고르지 않게 펴진 그림 — 고른 눈금에 그린 표정을 [고른 높이, 그림 높이] 매듭 사이마다 띠로 옮겨 붙인다
const FACE = {
    cat: { size: 1536, at: [768, 860], squeeze: 2.1, skin: '#fbe7d6', fur: '#fc9f4b', cover: [[662, 838, 55, 120], [874, 838, 55, 120], [768, 985, 62, 98]] },
    // 검은 눈 가면 위라 선으로 그리는 눈(질끈·X)은 밝은색, 눈 자리는 가면색으로 덮는다
    raccoon: { mesh: 'head', size: 1200, at: [600, 690], squeeze: 1.5, skin: '#decdc1', fur: '#877168', eye: '#fff4e2', lip: [1.2, 0, 0, 1.6, 0, -56], cover: [[493, 653, 72, 113, '#3d3634'], [707, 653, 72, 113, '#3d3634'], [600, 865, 42, 48]] },
    ribbonpig: { size: 1536, at: [768, 690], squeeze: 1.9, skin: '#fcc9c4', fur: '#f79799', lip: [1.25, 0, 0, 1.15, 0, 60], cover: [[654, 681, 56, 124], [882, 681, 56, 124]] },
    rabbit: { mesh: 'head', size: 1176, at: [588, 572], squeeze: 2.13, skin: '#f7ebe1', fur: '#f5d0c6', lip: [.88, 0, 0, .9, 0, -14], cover: [[480, 535, 44, 110], [696, 535, 44, 110], [588, 690, 34, 40]] },
    turtle: { size: 1024, at: [512, 518], squeeze: 1.75, skin: '#a5cf93', fur: '#8abf7a', cover: [[398, 485, 42, 92], [626, 485, 42, 92], [512, 572, 52, 62]] },
    // 검은 눈 무늬를 눈 크기만큼 넓혀 칠하고(가린 볼터치는 다시 찍는다) 그 위에 밝은 선·흰 눈을 얹는다
    panda: { mesh: 'head', size: 1400, at: [700, 478], squeeze: 1.7, skin: '#fbede0', fur: '#3f3635', eye: '#fff4e2', lip: [1, 0, 0, 1, 0, 14], cover: [[583, 444, 88, 158, '#3f3635'], [817, 444, 88, 158, '#3f3635'], [505, 580, 46, 70, '#f2a4a0'], [895, 580, 46, 70, '#f2a4a0']],
        belly: { mesh: 'body', size: 768, skin: '#fbede0', cover: [[280, 351, 60, 138], [488, 351, 60, 138], [146, 351, 100, 160, '#3f3635'], [622, 351, 100, 160, '#3f3635']] } },
    // 눈이 따로 된 메시라 표정을 짓는 동안 감추고(눈썹도) 몸 그림에 그린다
    hamster: { mesh: 'body', size: 1475, at: [737, 301], squeeze: 1.75, skin: '#fce3c6', fur: '#fca744', hide: ['eyeL', 'eyeR', 'SprintBrows'], warp: [[63, 140], [157, 187], [233, 234], [1475, 1475]], cover: [[737, 430, 46, 54]] },
    hedgehog: { mesh: 'head', size: 1019, at: [510, 537], squeeze: 2.1, skin: '#fddab4', fur: '#b0592f', lip: [.75, 0, 0, .5, 0, 44], cover: [[402, 491, 34, 80], [617, 491, 34, 80], [510, 718, 30, 26]] },
    // 얼굴이 그림 위쪽에 몰려 있고 부리 아래는 세로로 길게 펴져 있다. 부리가 따로 된 메시라 입은 그 아래에 작게
    penguin: { mesh: 'body', size: 1459, at: [730, 346], squeeze: 1, skin: '#faf5ed', fur: '#272933', lip: [.6, 0, 0, .6, 0, 36],
        warp: [[94, 73], [170, 121], [243, 171], [318, 219], [368, 267], [390, 317], [410, 365], [428, 413], [443, 462], [454, 511], [473, 608], [495, 705], [521, 754], [559, 802], [598, 851], [1459, 1459]], cover: [[620, 248, 56, 64], [839, 248, 56, 64]] },
    // 입술이 따로 된 메시(툭 튀어나온 동그란 입)라 눈만 바꾼다 — 입은 크기 0
    pufferfish: { mesh: 'Puff', size: 1385, at: [692, 619], squeeze: 1.8, skin: '#ffd94e', fur: '#e3a52c', lip: [0, 0, 0, 0, 0, 0], cover: [[585, 579, 54, 156], [800, 579, 54, 156]] }
};

const sets = new Map();   // 원본 그림 → { 표정 이름: 그림 }
function build(F, map, names = Object.keys(DRAW)) {
    const out = {};
    for (const name of names) {
        const c = document.createElement('canvas'); c.width = c.height = SIZE;
        const g = c.getContext('2d'), k = SIZE / F.size;
        g.drawImage(map.image, 0, 0, SIZE, SIZE);
        g.setTransform(k, 0, 0, k, 0, 0); for (const [x, y, rx, ry, fill = F.skin] of F.cover) disc(g, x, y, rx, ry, fill);
        if (DRAW[name]) {
            const f = F.warp ? Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }).getContext('2d') : g;
            f.setTransform(k, 0, 0, k * F.squeeze, F.at[0] * k, F.at[1] * k); f.lineCap = f.lineJoin = 'round'; DRAW[name](f, F);
            if (F.warp) { g.resetTransform(); F.warp.map(p => p.map(v => Math.round(v * k))).reduce(([a, b], p) => { g.drawImage(f.canvas, 0, a, SIZE, p[0] - a, 0, b, SIZE, p[1] - b); return p; }); }
        }
        const t = new THREE.CanvasTexture(c);
        t.flipY = map.flipY; t.colorSpace = map.colorSpace; t.channel = map.channel; t.anisotropy = map.anisotropy;
        t.wrapS = map.wrapS; t.wrapT = map.wrapT; t.minFilter = map.minFilter; t.magFilter = map.magFilter;
        out[name] = t;
    }
    return out;
}
// 표정 바꾸개: look('ko') · look() = 원래 얼굴. 표정이 없는 동물은 null. 그림은 여기서 GPU 까지 올려 둔다
export function makeFace(model, id, renderer) {
    const F = FACE[id]; if (!F) return null;
    const { pics, at } = model.getObjectByName('Skin').material.userData, head = at[F.mesh || 'Mesh_Head'], own = pics[head];
    if (!sets.has(own)) sets.set(own, build(F, own));
    const set = sets.get(own); for (const k in set) renderer.initTexture(set[k]);
    if (F.belly) {
        const coat = at[F.belly.mesh], worn = pics[coat];
        if (!sets.has(worn)) sets.set(worn, build(F.belly, worn, ['bare']));
        const { bare } = sets.get(worn); renderer.initTexture(bare);
        return name => { pics[head] = set[name] || own; pics[coat] = set[name] ? bare : worn; };
    }
    if (F.hide) {
        const [brows, ...eyes] = F.hide.map(n => model.getObjectByName(n)).reverse();   // 눈썹은 달리기 자세가 매 프레임 다시 켠다(derby-motion.js)
        return name => { pics[head] = set[name] || own; for (const e of eyes) e.visible = !set[name]; if (set[name]) brows.visible = false; };
    }
    return name => { pics[head] = set[name] || own; };
}
