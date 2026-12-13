# 새 게임 추가 절차

새 게임 추가 작업 시 읽을 것. 순서대로 진행.

## 0. 권장 시작점 — horse-race 단순 복사 (2026-04-27 bridge-cross v2 검증 패턴)

새 게임은 **horse-race-multiplayer.html을 base로 복사**한 후 게임 전용 마크업만 교체한다. mockup이나 별도 prototype을 base로 쓰면 공통 시스템(Ready/Order/Chat/ControlBar/AdSense/passwordModal/historySection/resultOverlay/SoundManager) 통합이 구조적으로 어려워진다 (v1 폐기 사유).

```bash
cp horse-race-multiplayer.html [game]-multiplayer.html
cp js/horse-race.js js/[game].js   # 또는 새로 작성
```

복사 후 변경:
- 메타 태그 (title / description / og / canonical / JSON-LD URL)
- `<link rel="stylesheet" href="/css/horse-race.css">` 유지 + `/css/[game].css` 추가
- `<script src="/js/horse-race.js">` 등 horse-race 고유 스크립트 4개 → `/js/[game].js` 1개로 교체
- HORSE_RACE_TUTORIAL_STEPS 블록 통째 제거 (튜토리얼은 이후 추가)
- horse-race 고유 마크업(`horseSelectionSection`, `raceTrackWrapper`) 통째 제거 → 빈 placeholder div
- inline `var(--horse-*)` → `var(--[game]-*)` 일괄 치환 (sed/replace_all)
- horse-race specific 함수 호출(startHorseRace/clearHorseRaceData/sessionStorage horseActiveRoom) → game 이름으로 치환

## 1. 서버 파일 생성

```
socket/[game].js        ← 소켓 핸들러 (기존 dice.js / horse.js / bridge-cross.js 패턴 참조)
[game]-multiplayer.html ← 클라이언트 UI
js/[game].js            ← 클라이언트 로직 (horse-race.js 진입 패턴 mimic)
css/[game].css          ← 게임 전용 스타일 + 공통 변수 alias
```

## 2. 등록 (16곳)

### 서버
| 파일 | 할 일 |
|------|-------|
| `socket/index.js` | `require('./[game]')` import + setupSocketHandlers 내부 register 함수 호출 |
| `socket/rooms.js` | ① gameType allowlist에 `'[game]'` 추가 ② leaveRoom 시 게임별 베팅/선택 데이터 cleanup ③ **`getCurrentRoom` 재진입 마스킹**: server-only 필드(정답/trigger/seed 등)를 가진 게임은 화이트리스트에 명시 마스킹 필수 — 안 하면 reveal 전 평문 누출 (`lessons/_common.md` C-20) |
| `socket/chat.js` | (진짜 disconnect 경로) leaveRoom과 **짝으로** 게임별 점유(claim/lane/skin) cleanup 추가 — 한쪽만 넣으면 유령 점유 잔존 (`lessons/_common.md` C-19) |
| `utils/room-helpers.js` | `createRoomGameState()` 에 게임별 gameState 필드 초기화 |
| `routes/api.js` | ① `/[game]` 라우트 ② `/[game]-multiplayer.html` 301 리다이렉트 ③ `defaultGameStats` 항목 ④ `FREE_GAME_SLUGS` 에 `'[game]'` ⑤ `SERVER_ROOM_DIRECT_PATHS` 에 `'/[game]'` (④⑤ 누락 시 방 공유 다이렉트 링크 미동작) 공개 URL 슬러그는 gameType 과 다를 수 있다(데구리: gameType `deguri`, 경로·슬러그 `deguri`, 2026-09-29) — 슬러그를 정하거나 바꿀 땐 ④⑤ + `utils/og-meta.js` GAME_LABELS + `js/free.js`(GAME_LABELS·GAME_ICON·GAME_GRADIENT·GAME_PATH_TO_SLUG·GAME_PATH_BY_TYPE) + `js/shared/free-invite.js` 두 맵 + dice 로비 href 가 한 세트, 옛 경로는 301 |

### 클라이언트 진입점 (dice 로비)
| 파일 | 할 일 |
|------|-------|
| `dice-game-multiplayer.html` | `.room-item.game-[game]` CSS, `<label id="[game]Label">` 라디오, gameType colorMap, 방카드 분기, joinRoomDirectly/finalizeRoomCreation/joinSelectedRoom 3곳에 redirect (localStorage `pending[Game]Room`/`pending[Game]Join` 저장 → `/[game]?createRoom=true` 또는 `?joinRoom=true`) |
| `index.html` | 게임 링크 추가 (선택) |

모바일 공개 시 `js/mobile-games.js`의 `MOBILE_GAMES`에 서버 `gameType`을 키로 한 항목을 추가한다. `name`, `icon`, `path`와 게임 페이지가 읽는 `nameKey`·`createKey`·`joinKey`를 지정한다. 등록 순서대로 `/mobile` 첫 화면과 방 만들기에 표시되며, 열린 방에서도 같은 이름과 아이콘을 사용한다. 전용 카드 그림은 선택 사항이다. `mobile.html`에 `gameArt-[gameType]` 템플릿이 있으면 그 그림을 사용하고, 기본 카드는 등록한 아이콘을 사용한다.

### 공유 시스템
| 파일 | 할 일 |
|------|-------|
| `css/theme.css` | `--[game]-500/-600/-accent/-rgb` light + dark 양쪽, `--game-type-[game]` |
| `js/shared/tutorial-shared.js` | `FLAG_BITS.[game]` = 다음 free 비트. **값은 코드에서 직접 확인** (2026-10-21 현재: lobby1/dice2/roulette4/horse8/bridge32/ladder64/spin-arena128/pirate256/deguri512/balloon1024/derby2048 사용 → 다음 = 4096). **16은 재사용 금지** — 삭제된 인형뽑기가 쓰던 비트라 `users.flags`에 과거 값이 남아 있고, 재사용하면 해당 유저에게 튜토리얼이 이미 본 것으로 처리된다 |
| `js/shared/server-select-shared.js` | `localStorage.setItem('[game]UserName', name)` 동기화 |
| `assets/sounds/sound-config.json` | `[game]_*` 사운드 키 placeholder |

### 16곳 밖에서 실제로 더 손댄 곳 (둥둥라이더 2026-10-18~19 기준)
위 표만 채우면 빠지는 것들. 둥둥라이더(`balloon`) 때 커밋을 모아 보니 아래도 다 손댔다. 새 게임도 `grep -rn "balloon"` 으로 같은 자리를 찾아 한 줄씩 넣으면 된다.

| 파일 | 할 일 |
|------|-------|
| `config/index.js` | 개발 중엔 `DEV_GATED_GAMES` 에 넣어 실서버 방 생성을 막는다(테스트 서버는 `DEV_GAMES=1`). 공개할 때 빼고 로비 배지 "베타" |
| `utils/og-meta.js` | `GAME_LABELS` 공유 미리보기 이름 |
| `js/free.js` | GAME_LABELS·GAME_ICON·GAME_GRADIENT·GAME_PATH_TO_SLUG·pending 키·ActiveRoom 키 (6곳) — 자유플레이 링크 |
| `js/shared/free-invite.js` | 경로↔슬러그 두 맵 |
| `js/shared/ranking-shared.js` | 랭킹 달력 라벨(아이콘·이름·`--rank-game-[game]`) — 없으면 "기타 게임" |
| `js/mobile-game.js` | `ROOM_KEYS` 에 `[game]ActiveRoom`, 폰 화면 제목 |
| `socket/scheduled-start.js` | 예약 시작 핸들러 맵 — 없으면 예약 시작이 안 걸린다 |
| `socket/shared.js` | 나간 사람 투표·선택 정리(게임에 그런 상태가 있으면) |
| `css/theme.css` (추가) | `--free-loading-[game]`(자유플레이 로딩 바탕)·`--rank-game-[game]` |
| `css/ui-icons.css` + `assets/ui/icons.png` | 게임 아이콘 칸(`.ui-[game]`) — 로비 라디오·랭킹에 쓴다 |
| `db/stats.js` · `db/init.js` | 통계 기본값, 게임 전용 표(예: 하이라이트 반응 표) |

## 3. HTML 필수 구성

### Script 태그 (순서 중요)
```html
<script src="/socket.io/socket.io.js"></script>
<script src="/js/shared/page-history-shared.js"></script>
<script src="/js/shared/chat-shared.js"></script>
<script src="/js/shared/ready-shared.js"></script>
<script src="/js/shared/order-shared.js"></script>
<script src="/js/shared/ranking-shared.js"></script>
<script src="/js/shared/countdown-shared.js"></script>
<script src="/assets/sounds/sound-manager.js"></script>
<script src="/js/[game].js"></script>
```

### CSS link 순서 (cascade 우선)
```html
<link rel="stylesheet" href="/css/theme.css">
<script src="https://cdn.tailwindcss.com"></script>  <!-- ⚠️ 함정: §4-1 참조 -->
<link rel="stylesheet" href="/css/horse-race.css">   <!-- 공통 layout (.container, .users-section, .chat-section, .history-section, .result-overlay 등) -->
<link rel="stylesheet" href="/css/[game].css">       <!-- 게임 전용 + 변수 alias -->
```

### 필수 HTML 요소 ID
- ControlBar: `controlBarMount`
- ReadyModule: `readySection`, `readyUsersList`, `readyCount`, `readyButton`
- ChatModule: `chatMessages`, `chatInput`
- OrderModule: → `docs/GameGuide/02-shared-systems/ORDER-MODULE.md` 참조
- 공통: `gameSection`, `usersSection`, `usersList`, `usersCount`, `dragHint`, `gameStatus`, `historySection`, `historyList`, `resultOverlay`, `resultRankings`, `passwordModal`, `loadingScreen`

### css/[game].css에 들어갈 함정 대응 (§4 함정 참조)
```css
:root {
    /* 게임 전용 토큰 */
    --[game]-gradient: linear-gradient(135deg, #PRIMARY 0%, #SECONDARY 100%);

    /* horse-race.css가 사용하는 var(--horse-*)를 game 색으로 alias.
       페이지별 stylesheet link라 horse-race 페이지엔 무영향 */
    --horse-500: var(--[game]-500);
    --horse-600: var(--[game]-600);
    --horse-accent: var(--[game]-accent);
    --horse-gradient: var(--[game]-gradient);
    --horse-50: rgba(var(--[game]-500-rgb), 0.08);
    --horse-100: rgba(var(--[game]-500-rgb), 0.16);
    --horse-200: rgba(var(--[game]-500-rgb), 0.24);
    --horse-700: var(--[game]-600);
}

/* ⚠️ Tailwind CDN의 .container responsive(데스크톱 1280px)가 horse-race.css 800px override → 강제 */
.container {
    max-width: 800px !important;
}

/* ⚠️ horse-race.css는 .game-section { display: none } + .active 토글 패턴.
   페이지 진입 즉시 표시하려면 강제 block 또는 roomCreated/roomJoined에서 classList.add('active') */
.game-section {
    display: block;
}
```

## 4. 함정 (반드시 체크)

모든 게임 공통 함정 5개(C-1 Tailwind override, C-2 `.game-section.active`, C-3 `updateUsers` 형식, C-4 `horse-race.css` 의존, C-5 URL 진입 흐름)는 [`docs/GameGuide/lessons/_common.md`](lessons/_common.md)로 이동했다.

**새 게임 작업 시작 전 반드시 읽어라.** Claude는 자동으로 lessons 폴더를 읽지만, 사용자가 직접 검토하면 함정을 더 빨리 인지할 수 있다.

게임별 함정/lesson은 [`docs/GameGuide/lessons/{game}.md`](lessons/) 참조 (horse-race / bridge-cross / dice / roulette).

새 함정을 발견하면:
- 모든 게임에 적용되면 → `_common.md`에 C-6, C-7… 으로 추가
- 특정 게임에만 적용되면 → 해당 게임의 `{game}.md`에 추가

## 5. 클라이언트 로직 패턴 (js/[game].js)

### 5-1. 진입 IIFE
```javascript
(function() {
    var urlParams = new URLSearchParams(window.location.search);
    var fromDice = urlParams.get('createRoom') === 'true' || urlParams.get('joinRoom') === 'true';

    var activeRoom = sessionStorage.getItem('[game]ActiveRoom');
    if (!fromDice && activeRoom) {
        // 새로고침 재입장
        socket.on('connect', () => socket.emit('joinRoom', {...}));
        return;
    }
    if (!fromDice) {
        window.location.replace('/game');
        return;
    }
    // pending* localStorage에서 serverId/serverName 읽어 setServerId emit
})();
```

### 5-2. 모듈 초기화 (roomJoined / roomCreated 내)
```javascript
socket.on('roomJoined', (data) => {
    currentRoomId = data.roomId;
    currentUser = data.userName;
    window.isHost = !!data.isHost;
    isHost = !!data.isHost;
    sessionStorage.setItem('[game]ActiveRoom', JSON.stringify({...}));

    document.getElementById('loadingScreen').style.display = 'none';
    const gameSection = document.getElementById('gameSection');
    if (gameSection) gameSection.classList.add('active');  // §4-2

    initChatModule();    // ChatModule.init
    initReadyModule();   // ReadyModule.init
    initOrderModule();   // OrderModule.init
    if (typeof RankingModule !== 'undefined') {
        RankingModule.init(currentServerId, currentUser);
        RankingModule.setHost(isHost);
    }
    if (typeof SoundManager !== 'undefined') SoundManager.loadConfig();
    if (typeof TutorialModule !== 'undefined' && TutorialModule.setUser) {
        TutorialModule.setUser(socket, currentUser);
    }

    const hostControls = document.getElementById('hostControls');
    if (hostControls) hostControls.style.display = isHost ? 'block' : 'none';
});
```

### 5-3. renderUsersList (horse-race 패턴)
```javascript
function renderUsersList(userArray) {
    const usersList = document.getElementById('usersList');
    const usersCount = document.getElementById('usersCount');
    if (!usersList || !usersCount) return;

    usersCount.textContent = userArray.length;
    usersList.innerHTML = '';

    const dragHint = document.getElementById('dragHint');
    if (dragHint) {
        dragHint.style.display = (isHost && !isGameActive) ? 'inline' : 'none';
    }

    userArray.forEach(user => {
        const tag = document.createElement('span');
        tag.className = 'user-tag';
        if (user.isHost) tag.classList.add('host');
        if (user.name === currentUser) tag.classList.add('me');
        let content = escapeHtml(user.name);
        if (user.isHost) content += ' 👑';
        if (user.name === currentUser) content += ' (나)';
        tag.innerHTML = content;
        usersList.appendChild(tag);
    });
}
```

### 5-4. 글로벌 함수 (HTML onclick용)
```javascript
function sendMessage() { ChatModule.sendMessage(); }
function handleChatKeypress(event) { ChatModule.handleChatKeypress(event); }
function leaveRoom() {
    showCustomConfirm('방을 나가시겠습니까?').then(result => {
        if (result) socket.emit('leaveRoom');
    });
}
function closePasswordModal() { /* ... */ }
function submitPassword() { /* ... */ }
function closeResultOverlay() {
    document.getElementById('resultOverlay').classList.remove('visible');
}
```

## 6. 소켓 핸들러 패턴 (socket/[game].js)

```javascript
const { recordGamePlay } = require('../db/stats');
const { recordServerGame, recordGameSession, generateSessionId } = require('../db/servers');

module.exports = (socket, io, ctx) => {
    const { updateRoomsList, getCurrentRoom, getCurrentRoomGameState } = ctx;
    const checkRateLimit = ctx.checkRateLimit || (() => true);

    socket.on('[game]:eventName', (data) => {
        if (!checkRateLimit()) return;
        const room = getCurrentRoom();
        const gameState = getCurrentRoomGameState();
        if (!room || !gameState) return;
        if (room.gameType !== '[game]') return;

        // 비즈니스 로직 ...
        updateRoomsList(); // 방 상태 변경 시 필수
    });

    // 호스트 disconnect grace 처리
    socket.on('disconnect', (reason) => {
        if (!socket.currentRoomId || !socket.isHost) return;
        const waitTime = (reason === 'transport close') ? DISCONNECT_WAIT_REDIRECT : DISCONNECT_WAIT_DEFAULT;
        setTimeout(() => {
            const room = ctx.rooms[socket.currentRoomId];
            if (!room) return;
            // 재접속 확인 + phase별 분기
        }, waitTime);
    });
};
```

### DB 기록 (게임 종료 시)
```javascript
recordGamePlay('[game]', participantCount, room.serverId || null);

if (room.serverId) {
    const sessionId = generateSessionId('[game]', room.serverId);
    Promise.all(participants.map(([userName, ...]) => {
        const isWinner = winners.includes(userName);
        const rank = isWinner ? 1 : 2;
        return recordServerGame(room.serverId, userName, rank, '[game]', isWinner, sessionId, rank);
    })).then(() => recordGameSession({
        serverId: room.serverId,
        sessionId,
        gameType: '[game]',
        gameRules: '...',
        winnerName: winners[0] || null,
        participantCount: participants.length
    })).catch(e => console.warn('[게임명] DB 기록 실패:', e.message));
}
```

## 7. 공정성 원칙

- **클라이언트 `Math.random()` 0회** (camera shake jitter 같은 외관 효과 외)
- 게임 결과는 **서버에서만 결정**. 클라이언트는 시각화만
- deviceId/tabId 생성 등 비공정성 영역의 Math.random은 OK
- 검증: `grep -c "Math.random" js/[game].js` 결과는 deviceId/tabId 생성용만

## 8. 완료 체크리스트

### 기본 골격 (Phase A/B/C)
- [ ] `[game]-multiplayer.html` (horse-race base 복사 후 게임 마크업만 교체)
- [ ] `js/[game].js` (진입 IIFE + roomCreated/roomJoined + 모듈 init + renderUsersList + 글로벌 함수)
- [ ] `css/[game].css` (`--game-*` 토큰 + `--horse-*` alias + `.container !important` + `.game-section block`)
- [ ] `socket/[game].js` (이벤트 핸들러 + DB 기록 + disconnect grace)

### 등록 (16곳)
- [ ] `socket/index.js` import + register
- [ ] `socket/rooms.js` gameType allowlist + leaveRoom cleanup + **getCurrentRoom server-only 마스킹** (C-20)
- [ ] `socket/chat.js` disconnect 경로 점유 cleanup (leaveRoom과 짝, C-19)
- [ ] `utils/room-helpers.js` gameState 초기화
- [ ] `routes/api.js` 라우트 + 301 리다이렉트 + **FREE_GAME_SLUGS** + **SERVER_ROOM_DIRECT_PATHS**
- [ ] `dice-game-multiplayer.html` 5개 hunk (CSS, 라디오, colorMap, 방카드, 3곳 redirect)
- [ ] `css/theme.css` 색상 변수 light + dark
- [ ] `js/shared/tutorial-shared.js` FLAG_BITS 비트 (다음 free 비트 — 코드 확인)
- [ ] `js/shared/server-select-shared.js` localStorage 동기화
- [ ] §2 "16곳 밖" 표 (개발 잠금·og·자유 링크·랭킹 라벨·폰 화면·예약 시작·아이콘)
- [ ] 데구리 모듈을 빌렸다면 §10 전역·서버 계약

### Phase D (DB / 사운드 / 통계 / 랭킹)
- [ ] `db/stats.js` DEFAULT_GAME_STATS
- [ ] `routes/api.js` defaultGameStats
- [ ] `db/ranking.js` **`getFullRanking`만** 추가 (최신 관례 — spin-arena/ladder는 getMyRank/getTop3Badges 미등록; per-game 쿼리 비용 커서 필요 시에만 추가)
- [ ] `assets/sounds/sound-config.json` 사운드 키 + mp3 파일

### 검증
- [ ] `node -c socket/[game].js socket/index.js socket/rooms.js utils/room-helpers.js js/[game].js server.js routes/api.js`
- [ ] 클라이언트 Math.random grep 검증 (deviceId/tabId 외 0회)
- [ ] 로컬 5173 서버 + 2탭 테스트:
  - [ ] dice 로비 → 라디오 선택 (게임 색상 강조 확인)
  - [ ] 방 생성 → /[game] redirect → LoadingScreen 닫힘
  - [ ] **`getComputedStyle(document.querySelector('.container')).width` = 800px 확인** (§4-1)
  - [ ] **#usersCount 갱신 확인** (§4-3)
  - [ ] 채팅 / 준비 / 주문 동작
  - [ ] 게임 시작 → 결과 → 히스토리 누적
  - [ ] 호스트 새로고침 → hostControls 유지

## 9. 참고 문서

- 공유 모듈 시그니처: `docs/GameGuide/02-shared-systems/shared-modules.md`
- 주문 모듈 상세: `docs/GameGuide/02-shared-systems/ORDER-MODULE.md`
- 사운드 추가: `docs/GameGuide/02-shared-systems/SOUND-SYSTEM.md`
- 꾸미기 상점 추가 (선택): `docs/GameGuide/02-shared-systems/shared-modules.md` §ShopModule.init — `config/{game}/cosmetics.json` + 어댑터 + hook (셸 복사 불필요)
- bridge-cross v2 작업 산출물 (실제 적용 예시): commit `17ff30c` (`feat/bridge-cross-v2`)

## 10. 데구리 모듈 빌려 쓰기 (상점·뽑기·옷장·하이라이트·다시 보기 GIF)

둥둥라이더가 데구리 파일을 그대로 불러 쓴다(`balloon-multiplayer.html` 스크립트 목록). 이 모듈들은 데구리 페이지를 가정하고 짜여 있어서, **게임 쪽이 아래 전역을 내놓지 않으면 오류 없이 기능만 사라진다**(2026-10-21 PiP 하이라이트 사고 — `lessons/deguri.md`). 붙이기 전에 쓸 모듈 안의 `window.` 를 grep 해서 이 표와 맞는지 다시 본다.

### 게임 JS 가 내놓아야 하는 전역 (`js/balloon.js` 가 하는 그대로)
| 전역 | 쓰는 모듈 | 내용 |
|------|-----------|------|
| `window.deguriState` | shop·closet | 게임 상태 객체(`balloonState`) |
| `window.DEGURI_CREATURES` | shop·closet | 고를 수 있는 동물 목록 |
| `window.onDeguriSkinChanged` | shop | 장착 직후 선택 버튼 갱신 함수 |
| `window.deguriRendererForShop` | shop·closet | 카드 미리보기용 렌더러(`drawCreatureIcon`·`drawBalloonIcon`) — 렌더러 만든 뒤 대입 |
| `window.deguriEl` | highlight | id 로 요소 찾기 — 원래 문서 → 없으면 PiP 작은 창 문서. **PiP 를 안 써도 넣는다** |
| `currentUser` (최상위 `var`) | shop·closet·highlight | 내 이름. `let`/`const` 로 쓰면 `window.currentUser` 가 안 생긴다 |

### 연결 호출
- `DeguriShop.connect(socket)`, `DeguriGacha.connect(socket)` — 소켓 만든 뒤 한 번
- `DeguriHighlight.connect(socket, { prefix: '[game]', reveal, me, shortName, createRenderer, reasons, creatureName, fileName, shareTitle })` — `prefix` 로 소켓 이벤트 이름이 `[game]:highlight`·`[game]:highlight:feedback` 가 된다. 결과 카드 열고 닫을 때 `onResultOpen`/`onResultClose`, 새 경주 때 `onReveal`, 경주 끝(`gameEnd`) 때 `onGameEnd` — 경주 중 하이라이트를 못 받았으면 이걸로 만든다

### 서버 쪽
- 지갑(코인·스킨·뽑기): `socket/deguri.js` `WALLET_GAMES` 에 `'[game]'` 추가. `stateUpdated` 를 요청 소켓에 보낼 땐 `myEquip`(`deguri.equippedIds`)을 같이 싣는다 — 없으면 새로고침 뒤 상점 장착 표시가 틀린다
- 하이라이트: `socket/[game]-highlight.js`(장면 고르기·Jev 요청), 반응 표 `db/[game]-highlight-feedback.js`(`db/deguri-highlight-feedback.js` 의 `create` 재사용) + `db/init.js` 표
- 지갑은 서버(scope)마다 따로 — `lessons/deguri.md` 2026-10-15

### PiP 작은 창을 넣는다면
- 옮길 요소 id 목록에 결과 카드뿐 아니라 **캔버스 위에 뜨는 배지·배너**(예약 시간·다시 보기·꼴등 배너)도 넣는다(`BALLOON_PIP_MOVE_IDS`)
- 옮겨 다니는 버튼은 인라인 `onclick` 금지, 스타일은 `cloneNode` 말고 `cssRules` 복사 — `lessons/deguri.md` 2026-10-14 두 건
- 검증: 작은 창을 **먼저 열고**, 원래 탭을 다른 탭으로 가린 채 경주를 끝까지 돌려 하이라이트 자동 재생·👍/👎 가 작은 창에 뜨는지 본다
