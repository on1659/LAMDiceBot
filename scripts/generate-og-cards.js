// 링크 미리보기(og:image)용 게임별 카드 이미지 생성기.
//
// 실행:  node scripts/generate-og-cards.js [slug …]   (slug 를 주면 그 카드만 — 이모지 카드는 OS 글꼴에 따라 모양이 달라진다)
// 출력:  assets/og/{slug}.jpg (1200x630) + assets/og/free.jpg (기본 카드)
//
// 런타임 의존이 아니라 빌드용 일회성 스크립트다. 생성된 JPG는 커밋해서
// express.static이 /assets/og/*.jpg로 서빙한다.
// PNG는 그라데이션 때문에 장당 300KB를 넘어 저장소가 무거워진다 — JPEG 92로 굽는다.
// 게임 색상은 js/free.js의 GAME_GRADIENT와 같은 값을 유지할 것.

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const OUT_DIR = path.join(__dirname, '..', 'assets', 'og');

const WIDTH = 1200;
const HEIGHT = 630;
const ICON_COLS = 10;    // 아틀라스 한 줄 칸 수
const ICON_SIZE = 256;   // 카드에 그리는 아이콘 크기(원본 128px 의 2배)
const ICON_ATLAS = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '..', 'assets', 'ui', 'icons.png')).toString('base64');

const CARDS = [
    { slug: 'free',        emoji: '🎮', label: '친구랑 같이 놀기', gradient: ['#667eea', '#764ba2'] },
    { slug: 'dice',        emoji: '🎲', label: '주사위',           gradient: ['#667eea', '#764ba2'] },
    { slug: 'roulette',    emoji: '🎰', label: '룰렛',             gradient: ['#7c4dff', '#536dfe'] },
    { slug: 'horse',       emoji: '🐎', label: '경마',             gradient: ['#d2691e', '#8B4513'] },
    { slug: 'bridge',      emoji: '🌉', label: '다리건너기',       gradient: ['#42edff', '#1ec8da'] },
    { slug: 'ladder',      emoji: '🪜', label: '사다리타기',       gradient: ['#f59e0b', '#d97706'] },
    { slug: 'spin-arena',  emoji: '⚔️', label: '회전 칼날',        gradient: ['#7c5cff', '#22d3ee'] },
    { slug: 'pirate',      emoji: '🏴‍☠️', label: '해적 룰렛',        gradient: ['#0ea5e9', '#0f4c81'] },
    // cell = 공용 아이콘 아틀라스(assets/ui/icons.png) 칸 번호 — 게임 아이콘 그림이 있는 게임은 이모지 대신 이걸 쓴다
    { slug: 'deguri',      cell: 0,    label: '데구리',           gradient: ['#6cbf5a', '#2f9e6b'] },
    { slug: 'dodong',      cell: 98,   label: '둥둥라이더',       gradient: ['#7cc4f2', '#3d7fe0'] },
    { slug: 'deris',       cell: 99,   label: '데리스',           gradient: ['#9cc45a', '#5f8f2a'] }
];

function cardHtml({ emoji, cell, label, gradient }) {
    const icon = cell === undefined
        ? `<div class="emoji">${emoji}</div>`
        : `<div class="icon" style="background-position: -${(cell % ICON_COLS) * ICON_SIZE}px -${Math.floor(cell / ICON_COLS) * ICON_SIZE}px"></div>`;
    return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    width: ${WIDTH}px; height: ${HEIGHT}px;
    background: linear-gradient(135deg, ${gradient[0]} 0%, ${gradient[1]} 100%);
    font-family: 'Malgun Gothic', 'Segoe UI', sans-serif;
    color: #fff;
    display: flex; flex-direction: column;
    align-items: center; justify-content: center;
    position: relative; overflow: hidden;
  }
  /* 배경 장식 — 살짝 비치는 원 두 개 */
  .blob { position: absolute; border-radius: 50%; background: rgba(255,255,255,.10); }
  .blob-1 { width: 520px; height: 520px; top: -190px; right: -140px; }
  .blob-2 { width: 380px; height: 380px; bottom: -170px; left: -110px; }
  .emoji {
    font-size: 210px; line-height: 1;
    font-family: 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif;
    filter: drop-shadow(0 12px 28px rgba(0,0,0,.28));
  }
  .icon {
    width: ${ICON_SIZE}px; height: ${ICON_SIZE}px;
    background: url(${ICON_ATLAS}) 0 0 / ${ICON_COLS * ICON_SIZE}px auto no-repeat;
    image-rendering: pixelated;
    filter: drop-shadow(0 12px 28px rgba(0,0,0,.28));
  }
  .label {
    margin-top: 34px;
    font-size: 84px; font-weight: 800; letter-spacing: -2px;
    text-shadow: 0 6px 20px rgba(0,0,0,.30);
  }
  .brand {
    position: absolute; bottom: 46px;
    font-size: 34px; font-weight: 700; letter-spacing: 4px;
    opacity: .88;
  }
</style></head>
<body>
  <div class="blob blob-1"></div>
  <div class="blob blob-2"></div>
  ${icon}
  <div class="label">${label}</div>
  <div class="brand">LAMDICE</div>
</body></html>`;
}

(async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage({
        viewport: { width: WIDTH, height: HEIGHT },
        deviceScaleFactor: 1
    });

    const only = process.argv.slice(2);
    for (const card of CARDS.filter(c => !only.length || only.includes(c.slug))) {
        await page.setContent(cardHtml(card), { waitUntil: 'load' });
        const out = path.join(OUT_DIR, `${card.slug}.jpg`);
        await page.screenshot({ path: out, type: 'jpeg', quality: 92 });
        console.log(`생성: ${out}`);
    }

    await browser.close();
})().catch(err => {
    console.error('OG 카드 생성 실패:', err);
    process.exit(1);
});
