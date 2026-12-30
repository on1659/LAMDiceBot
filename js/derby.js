/* 데리스(derby) 클라이언트 — 방 부트스트랩 + 출전 동물 고르기(비밀)·등수 투표·경주 방식 + 3D 재생 연결. docs/goal/deguri-race-3d.md
   js/balloon.js 를 줄여 옮겼다(상점·뽑기·PiP·예약·GIF 는 v1 범위 밖. 하이라이트는 데구리 GIF 가 아니라 3D 장면 다시 틀기 — js/derby-highlight.js). 페이지 DOM id 는 데구리·둥둥라이더 것을 그대로 써서
   css/deguri.css·모바일 틀(js/mobile-game.js)이 같이 먹는다. 3D 화면은 js/derby-3d.js(ES 모듈, window.Derby3D).
   공정성: 결과는 100% 서버(socket/derby.js + derby-sim.js). 난수는 deviceId/tabId 생성에만. */

// ─── 공유 상수 (socket/derby.js 와 같은 값) ───
var DERBY_MIN_PLAYERS = 2;            // 서버가 stateUpdated.minPlayers 로 덮는다(로컬 개발 서버는 1)
var DERBY_COUNTDOWN_MS = 1000;        // reveal.countdownMs 가 없을 때(socket/derby.js COUNTDOWN_MS 와 같은 값 — 3·2·1 은 3D 인트로 안에 있다)
var DERBY_CREATURE_NAMES = { hedgehog: '고슴도치', turtle: '거북이', panda: '판다', hamster: '햄스터', pufferfish: '복어', raccoon: '너구리', rabbit: '토끼', ribbonpig: '돼지', cat: '고양이', penguin: '펭귄' };   // socket/derby.js 와 같은 값
var DERBY_MODE_NAMES = { long: '장거리', short: '단거리' };
var REDIST_BANNER_MS = 3500;          // "모두 같아서 다시 나눴어요" 안내가 경주 화면 위에 떠 있는 시간
var SCHEDULE_TICK_MS = 500;
var ACTIVE_ROOM_KEY = 'derbyActiveRoom';
var RESULT_NAME_MAX = 12;
var REVEAL_SCROLL_RETRY_MS = 500;
var REPLAY_END_GRACE_MS = 600;
var HIGHLIGHT_AUTO_MS = 6500;         // 결과 카드가 뜨고 이만큼 뒤 하이라이트 자동 한 번(당첨자 확인·캡처 여유, [확인] 누르면 즉시 닫힘)
var HIGHLIGHT_END_GRACE_MS = 1500;    // 하이라이트 길이 + 이만큼 지나면 끝난 것으로(가려진 탭은 그림이 멈춘다)
// 소리 — 켜고 끄기·음량은 컨트롤 바(derbySoundEnabled/derbySoundVolume), 처음엔 꺼져 있다. 장면별 설명은 assets/sounds/SOUND-NOTES.md
var START_SOUND_LEAD_S = 0;           // start.mp3 는 맨 앞이 총소리다 — 문이 열리는 순간에 튼다
var MY_SOUND_GAIN = 1.5, MY_SOUND_MAX = 0.9;   // 내 동물 소리는 더 크게, 겹침 간격 제한 없이
var LOOP_VOLS = { derby_bgm: 0.35, derby_stride: 0.3, derby_crowd: 0.22 };   // 진짜 경주에서만 도는 반복 소리
var CROWD_BATTLE_VOL = 0.35;          // 결승 다툼 화면부터 관중 크기
var SOUNDS = {                        // 키: [크기, 같은 소리 최소 간격 ms, 변주(_2)와 번갈아]
    derby_count: [0.6, 500], derby_start: [0.85, 0], derby_gate: [0.45, 0], derby_ooh: [0.45, 4000], derby_lose: [0.8, 0],
    derby_item: [0.4, 250, true], derby_throw: [0.45, 250], derby_hit: [0.85, 200, true], derby_swish: [0.45, 250], derby_soft: [0.4, 420, true],
    derby_stumble: [0.5, 600], derby_fall: [0.6, 300, true], derby_bonk: [0.75, 300], derby_quake: [0.6, 1000], derby_boost: [0.5, 400],
    derby_skill: [0.4, 380, true], derby_boing: [0.55, 480], derby_goal: [0.7, 250], derby_goal_2: [0.35, 350],
    derby_cutin: [0.7, 1500], derby_pop: [0.45, 0], derby_roll: [0.5, 0], derby_board: [0.35, 120], derby_stamp: [0.7, 0], derby_win: [0.6, 0]
};
var EVENT_SOUNDS = {                  // 3D 화면 알림(js/derby-3d.js onEvent): 소리 키. 첫 줄 = 출발·관중, 가운데 = 경주 사건, 끝 줄 = 단상
    count: 'derby_count', startRun: 'derby_gate', battle: 'derby_ooh', pass: 'derby_ooh', cutin: 'derby_cutin',
    item: 'derby_item', throw: 'derby_throw', hitItem: 'derby_hit', dodge: 'derby_swish', jump: 'derby_swish', bump: 'derby_soft', trip: 'derby_stumble', stumble: 'derby_stumble', dizzy: 'derby_stumble',
    fall: 'derby_fall', knock: 'derby_bonk', boulder: 'derby_quake', boost: 'derby_boost', skill: 'derby_skill', leap: 'derby_boing', finish: 'derby_goal',
    pop: 'derby_pop', judge: 'derby_roll', row: 'derby_board', kak: 'derby_stamp', hero: 'derby_win'
};
// 선택 버튼 2D 아이콘 — 데구리 동물 시트 서기 줄(js/deguri-render.js CELL·sheetUrl 과 같은 값)
var SPRITE_CELL = 160;
var SPRITE_URL = function (id) { return '/assets/deguri/creatures/' + id + '.webp?v=9'; };
function lookOf(c) { return derbyState.christmas ? c + '-xmashat' : c; }   // 크리스마스 이벤트 — 3D 경주 차림(모자·뿔)과 같은 그림. 둥둥라이더의 -xmas 는 몸 전체가 바뀐 그림이라 다르다
var XMAS_SANTAS = ['penguin', 'ribbonpig'];   // 이벤트에 산타가 되는 동물 — 나머지는 루돌프(js/derby-headwear.js XMAS 와 같다)
var PICKER_ICON_FRAMES = [0, 1, 0, 1, 0, 1, 2, 3], PICKER_ICON_MS = 230;

var isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' || window.location.hostname === '';
function addDebugLog(message) { if (isLocalhost) console.log('[derby] ' + message); }

// 탭 세션 ID (공용 키). 식별자 생성용(게임 결과 무관)
if (!sessionStorage.getItem('tabId')) sessionStorage.setItem('tabId', Math.random().toString(36).substr(2, 9) + Date.now());
function getTabId() { return sessionStorage.getItem('tabId'); }
function getDeviceId() {
    var deviceId = localStorage.getItem('derbyDeviceId');
    if (!deviceId) {
        deviceId = 'device_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
        localStorage.setItem('derbyDeviceId', deviceId);
    }
    return deviceId;
}

// 상태 변수
var currentRoomId = null;
var currentRoomPassword = '';
var currentUser = '';
var isHost = false;
var readyUsers = [];
var users = [];
var currentUsers = [];
var everPlayedUsers = [];
var isOrderActive = false;
var isDerbyActive = false;      // 경주 재생 중
var pendingRoomId = null;
var pendingUserName = null;
var chatModuleInitialized = false;
var readyModuleInitialized = false;
var orderModuleInitialized = false;

var derbyState = {
    phase: 'idle',      // idle | playing | finished
    picks: {},          // 내 고르기만 { 나: creatureId } — 남의 고르기는 출발 전까지 비밀(서버가 안 보낸다)
    pickedUsers: [],    // 고른 사람 이름(무엇을 골랐는지는 없음)
    votes: {},          // { userName: N } "N등 당첨" 투표(공개)
    lineup: [],         // 이번 판 출전 동물(1번부터)
    mode: 'long',       // 방장이 고른 경주 방식
    rematch: false,     // 다음 판이 재경기(단거리)
    scheduledStartAt: null,
    minPlayers: null,
    reveal: null,       // 마지막 reveal
    preview: null       // 대기 화면 { players }
};
var localHistory = [];

var socket = io({ reconnection: true, reconnectionAttempts: 10, reconnectionDelay: 1000 });
window.socket = socket;
var currentServerId = null;
var currentServerName = null;

function runWhenSocketConnected(callback) {
    if (socket.connected) { callback(); return; }
    socket.on('connect', function onConnect() { socket.off('connect', onConnect); callback(); });
}
// 3D 모듈은 type=module(지연 실행)이라 이 파일보다 늦게 준비된다
function withDerby3D(cb) {
    if (window.Derby3D) { cb(window.Derby3D); return; }
    window.addEventListener('derby3d-ready', function () { cb(window.Derby3D); }, { once: true });
}

// 방에 있었다면 자동 재입장(순단 재연결)
socket.on('connect', function () {
    if (!currentRoomId) return;
    var activeRoom = sessionStorage.getItem(ACTIVE_ROOM_KEY);
    if (!activeRoom) return;
    try {
        var ar = JSON.parse(activeRoom);
        if (currentServerId) socket.emit('setServerId', { serverId: currentServerId, userName: ar.userName });
        socket.emit('joinRoom', { roomId: ar.roomId, userName: ar.userName, isHost: false, password: ar.password || '', deviceId: getDeviceId(), tabId: getTabId() });
    } catch (e) {
        sessionStorage.removeItem(ACTIVE_ROOM_KEY);
    }
});
var reconnectGaveUp = false;
socket.io.on('reconnect_failed', function () { reconnectGaveUp = true; });
function reviveSocketIfGaveUp() {
    if (!reconnectGaveUp || socket.connected) return;
    reconnectGaveUp = false;
    socket.connect();
}
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') reviveSocketIfGaveUp(); });
window.addEventListener('online', reviveSocketIfGaveUp);

// ============================================
// 진입
// ============================================
(function () {
    var urlParams = new URLSearchParams(window.location.search);
    var fromDice = urlParams.get('createRoom') === 'true' || urlParams.get('joinRoom') === 'true';
    var activeRoom = sessionStorage.getItem(ACTIVE_ROOM_KEY);
    if (!fromDice && activeRoom) {
        try {
            var rd = JSON.parse(activeRoom);
            currentServerId = rd.serverId || null;
            currentServerName = rd.serverName || null;
            if (currentServerId) socket.emit('setServerId', { serverId: currentServerId, userName: rd.userName });
            if (rd.serverName) document.title = rd.serverName + ' - 데리스';
            runWhenSocketConnected(function () {
                socket.emit('joinRoom', { roomId: rd.roomId, userName: rd.userName, isHost: false, password: rd.password || '', deviceId: getDeviceId(), tabId: getTabId() });
            });
        } catch (e) {
            sessionStorage.removeItem(ACTIVE_ROOM_KEY);
            window.location.replace('/game');
        }
        return;
    }
    if (!fromDice) { window.location.replace('/game'); return; }
    var pending = localStorage.getItem('pendingDerbyRoom') || localStorage.getItem('pendingDerbyJoin');
    if (pending) {
        try {
            var pd = JSON.parse(pending);
            currentServerId = pd.serverId || null;
            currentServerName = pd.serverName || null;
            if (currentServerId) {
                socket.emit('setServerId', { serverId: currentServerId, userName: pd.userName });
                if (pd.serverName) document.title = pd.serverName + ' - 데리스';
            }
        } catch (e) { /* 무시 */ }
    }
})();

// 진입 거부 serverError와 짝으로 오는 roomError 1회 억제 플래그
var entrySuppressRoomError = false;
(function () {
    var settled = false, redirectTimer = null;
    function settle() {
        if (settled) return;
        settled = true;
        socket.off('serverError', onEntryServerError);
        socket.off('roomCreated', settle); socket.off('roomJoined', settle); socket.off('roomError', settle);
    }
    function cancelRedirect() { if (redirectTimer) { clearTimeout(redirectTimer); redirectTimer = null; } entrySuppressRoomError = false; }
    function onEntryServerError(message) {
        if (settled) return;
        settle();
        entrySuppressRoomError = true;
        showCustomAlert((typeof message === 'string' && message) ? message : '서버에 들어가지 못했어요.', 'error');
        try { sessionStorage.removeItem(ACTIVE_ROOM_KEY); } catch (e) { /* 무시 */ }
        redirectTimer = setTimeout(function () { window.location.replace('/game'); }, 3000);
        socket.once('roomCreated', cancelRedirect);
        socket.once('roomJoined', cancelRedirect);
    }
    socket.on('serverError', onEntryServerError);
    socket.on('roomCreated', settle); socket.on('roomJoined', settle); socket.on('roomError', settle);
})();

// URL 파라미터 처리: 방 생성 / 입장 emit
window.addEventListener('DOMContentLoaded', function () {
    var savedName = localStorage.getItem('derbyUserName');
    if (savedName) { var input = document.getElementById('globalUserNameInput'); if (input) input.value = savedName; }
    var urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('createRoom') === 'true') {
        var pendingRoom = localStorage.getItem('pendingDerbyRoom');
        if (pendingRoom) {
            var roomData = JSON.parse(pendingRoom);
            currentRoomPassword = (roomData.isPrivate && roomData.password) || '';
            localStorage.removeItem('pendingDerbyRoom');
            runWhenSocketConnected(function () {
                socket.emit('createRoom', {
                    userName: roomData.userName, roomName: roomData.roomName, isPrivate: roomData.isPrivate, password: roomData.password,
                    gameType: 'derby', expiryHours: roomData.expiryHours, blockIPPerUser: roomData.blockIPPerUser,
                    deviceId: getDeviceId(), serverId: roomData.serverId || currentServerId, serverName: roomData.serverName || currentServerName, tabId: getTabId()
                });
            });
            window.history.replaceState({}, document.title, window.location.pathname);
        }
    }
    if (urlParams.get('joinRoom') === 'true') {
        var pendingJoin = localStorage.getItem('pendingDerbyJoin');
        if (pendingJoin) {
            var joinData = JSON.parse(pendingJoin);
            localStorage.removeItem('pendingDerbyJoin');
            var jinput = document.getElementById('globalUserNameInput');
            if (jinput) jinput.value = joinData.userName;
            runWhenSocketConnected(function () {
                if (joinData.isPrivate) {
                    pendingRoomId = joinData.roomId; pendingUserName = joinData.userName;
                    document.getElementById('passwordModal').style.display = 'flex';
                    document.getElementById('roomPasswordInput').focus();
                } else {
                    socket.emit('joinRoom', { roomId: joinData.roomId, userName: joinData.userName, isHost: false, password: '', deviceId: getDeviceId(), tabId: getTabId() });
                }
            });
            window.history.replaceState({}, document.title, window.location.pathname);
        }
    }
    [['deguriReplayButton', replayRace], ['derbyHighlightButton', toggleHighlight], ['deguriResetButton', resetDerbyRound], ['deguriResultClose', closeResultOverlay], ['derbySoundBtn', toggleDerbySound]].forEach(function (b) {
        var el = document.getElementById(b[0]); if (el) el.addEventListener('click', function () { b[1](); });
    });
    initDerbySoundSync();
    initPickerIcons();
    if ('documentPictureInPicture' in window) {   // PiP 를 지원하는 데스크톱 브라우저만 [작은 창] 버튼(데구리와 같음)
        var pipBtn = document.getElementById('deguriPipBtn');
        if (pipBtn) pipBtn.hidden = false;
        if (typeof SoundManager !== 'undefined' && SoundManager.setFocusBypass) SoundManager.setFocusBypass(derbyPipOpen);   // 원래 탭이 가려져도 작은 창으로 보는 중이면 소리
    }
    document.addEventListener('fullscreenchange', syncResultOverlayHost);
    document.addEventListener('webkitfullscreenchange', syncResultOverlayHost);
    var view = document.getElementById('derbyView');
    withDerby3D(function (D) {
        if (!view) return;
        D.init(view);
        D.setMe(currentUser);
        D.onFinish(function () { stopDerbyLoop('derby_crowd'); });   // 단상 끝. 결과 카드는 서버 gameEnd 로 연다
        D.onStart(function () { playDerbySound('derby_start'); }, START_SOUND_LEAD_S);
        D.onEvent(playEventSound);
        D.onFinale(function () { stopRunLoops(); playDerbySound('derby_lose'); });   // 당첨 등수가 들어온 순간
        if (derbyState.preview) D.showLineup(derbyState.preview.players);
    });
});

// ── 소리 ──
var lastSoundAt = {}, soundTurn = {};
function isDerbySoundOn() { return typeof ControlBar !== 'undefined' && !!ControlBar.getSoundEnabled(); }
function syncDerbySoundBtn() {
    var btn = derbyEl('derbySoundBtn');
    if (!btn) return;
    var on = isDerbySoundOn();
    btn.classList.toggle('is-on', on);
    btn.textContent = on ? '🔊' : '🔇 소리 켜기';
    btn.setAttribute('aria-label', on ? '소리 끄기' : '소리 켜기');
    btn.title = on ? '소리 끄기' : '소리 켜기';
}
function toggleDerbySound() {
    if (typeof ControlBar === 'undefined') return;
    if (typeof SoundManager !== 'undefined' && SoundManager.ensureContext) SoundManager.ensureContext();
    var wasOn = isDerbySoundOn();
    ControlBar.toggleMute();
    if (!wasOn && !isDerbySoundOn()) ControlBar.setMasterVolume(50);   // 저장 음량이 0 이었어도 버튼 클릭 시 확실히 켠다
    if (!wasOn && isDerbySoundOn() && isDerbyActive) {
        // 자동재생 정책으로 멈춰 있었거나 아직 안 켜진 경주 루프를 사용자 클릭 제스처로 즉시 재개
        stopDerbyLoops();
        startDerbyLoops();
    }
    syncDerbySoundBtn();
}
function initDerbySoundSync() {
    syncDerbySoundBtn();
    var vBtn = document.getElementById('volumeBtn'), vSlider = document.getElementById('volumeSlider');
    var deferSync = function () { setTimeout(syncDerbySoundBtn, 0); };
    if (vBtn) vBtn.addEventListener('click', deferSync);
    if (vSlider) { vSlider.addEventListener('input', deferSync); vSlider.addEventListener('change', deferSync); }
}
function playDerbySound(key, mine) {
    if (typeof SoundManager === 'undefined') return;
    var s = SOUNDS[key], now = performance.now();
    if (!mine && now - (lastSoundAt[key] || -Infinity) < s[1]) return;
    lastSoundAt[key] = now;
    soundTurn[key] = !soundTurn[key];
    SoundManager.playSound(s[2] && !soundTurn[key] ? key + '_2' : key, ControlBar.getSoundEnabled(), mine ? Math.min(MY_SOUND_MAX, s[0] * MY_SOUND_GAIN) : s[0]);
}
// 반복 소리는 꺼져 있어도 크기 0 으로 틀어 둔다(SoundManager) — 경주 중에 켜거나 음량을 바꾸면 컨트롤 바가 바로 맞춘다
function startDerbyLoops() {
    if (typeof SoundManager === 'undefined') return;
    Object.keys(LOOP_VOLS).forEach(function (key) { SoundManager.playLoop(key, ControlBar.getSoundEnabled(), LOOP_VOLS[key]); });
}
function stopDerbyLoop(key) { if (typeof SoundManager !== 'undefined') SoundManager.stopLoop(key); }
function stopRunLoops() { stopDerbyLoop('derby_bgm'); stopDerbyLoop('derby_stride'); }
function stopDerbyLoops() { Object.keys(LOOP_VOLS).forEach(stopDerbyLoop); }
function playEventSound(e) {
    if (e.type === 'podium') { stopRunLoops(); return; }   // 결승 순간에 탭이 가려져 있었으면 onFinale 없이 단상으로 온다
    if (e.type === 'skill' && e.cut) return;               // 컷인이 뜨는 기술은 컷인 소리만
    if (e.type === 'battle' && typeof SoundManager !== 'undefined') SoundManager.setVolume('derby_crowd', CROWD_BATTLE_VOL);
    var key = EVENT_SOUNDS[e.type];
    if (!key) return;
    var rv = derbyState.reveal, idx = e.type === 'hitItem' ? e.j : e.i;   // 솔방울은 맞은 동물의 소리
    if (e.type === 'finish' && e.place !== 1 && !(rv && rv.result && rv.result.targetRank === e.place)) key = 'derby_goal_2';
    var p = idx != null && rv ? rv.players[idx] : null;
    playDerbySound(key, !!p && (p.pickers || []).indexOf(currentUser) >= 0);
    if (e.type === 'startRun' && isDerbyActive) startDerbyLoops();   // 다시 보기·하이라이트는 한 번 나는 소리만(반복 소리 없음). 총·문 소리 뒤에 — 먼저 틀면 그만큼 늦게 난다
}

// 비밀번호 모달
function closePasswordModal() {
    document.getElementById('passwordModal').style.display = 'none';
    var input = document.getElementById('roomPasswordInput');
    if (input) input.value = '';
    pendingRoomId = null; pendingUserName = null;
}
function submitPassword() {
    var password = document.getElementById('roomPasswordInput').value;
    currentRoomPassword = password;
    if (pendingRoomId && pendingUserName) socket.emit('joinRoom', { roomId: pendingRoomId, userName: pendingUserName, isHost: false, password: password, deviceId: getDeviceId(), tabId: getTabId() });
    closePasswordModal();
}
function leaveRoom() { showCustomConfirm('방을 나가시겠습니까?').then(function (result) { if (result) socket.emit('leaveRoom'); }); }

// 공통 모듈 init (1회 가드)
function initChatModule() {
    if (chatModuleInitialized) return;
    chatModuleInitialized = true;
    ChatModule.init(socket, currentUser, {
        gameType: 'derby',
        systemGradient: 'var(--deguri-gradient)',
        themeColor: 'var(--text-primary)',
        myColor: 'var(--derby-600)',
        myBgColor: 'rgba(var(--derby-500-rgb), 0.12)',
        myBorderColor: 'var(--derby-500)',
        getRoomUsers: function () { return users; }
    });
}
function initReadyModule() {
    if (readyModuleInitialized) return;
    readyModuleInitialized = true;
    ReadyModule.init(socket, currentUser, {
        isHost: isHost,
        isGameActive: function () { return isDerbyActive; },
        onReadyChanged: function (rUsers) { readyUsers = rUsers; updateStartButton(); renderPickStatus(); }
    });
}
function initOrderModule() {
    if (orderModuleInitialized) return;
    orderModuleInitialized = true;
    OrderModule.init(socket, currentUser, {
        isHost: function () { return isHost; },
        isGameActive: function () { return isDerbyActive; },
        getEverPlayedUsers: function () { return everPlayedUsers; },
        getUsersList: function () { return currentUsers; },
        showCustomAlert: function (msg, type) { showCustomAlert(msg, type); },
        onOrderStarted: function () { isOrderActive = true; var ob = document.getElementById('deguriOrderRow'); if (ob) ob.style.display = ''; },
        onOrderEnded: function () { isOrderActive = false; var ob = document.getElementById('deguriOrderRow'); if (ob) ob.style.display = 'none'; },
        onOrdersUpdated: function () { }
    });
}

// ─── 동물 선택 버튼 2D 아이콘(데구리 시트 서기 줄) ───
var spriteImgs = {};
function spriteImg(id) {
    if (!spriteImgs[id]) { var im = new Image(); im.src = SPRITE_URL(id); spriteImgs[id] = im; }
    return spriteImgs[id];
}
function drawCreatureIcon(cv, id, col) {
    var im = spriteImg(lookOf(id)), c = cv.getContext('2d');
    if (!im.complete) { im.addEventListener('load', function () { drawCreatureIcon(cv, id, col); }, { once: true }); return; }
    c.clearRect(0, 0, cv.width, cv.height);
    if (!im.naturalWidth) return;
    c.imageSmoothingEnabled = false;
    c.drawImage(im, (col || 0) * SPRITE_CELL, 0, SPRITE_CELL, SPRITE_CELL, 0, 0, cv.width, cv.height);
}
var pickerIconTimer = null;
function initPickerIcons() {
    if (pickerIconTimer || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    var section = document.getElementById('deguriPickSection');
    pickerIconTimer = setInterval(function () {
        if (document.hidden || (section && section.style.display === 'none')) return;
        var step = Math.floor(performance.now() / PICKER_ICON_MS);
        Array.prototype.slice.call(document.querySelectorAll('.deguri-creature-btn')).forEach(function (btn, i) {
            var ic = btn.querySelector('.deguri-creature-icon'); if (!ic) return;
            drawCreatureIcon(ic, btn.getAttribute('data-creature'), PICKER_ICON_FRAMES[(step + i * 3) % PICKER_ICON_FRAMES.length]);
        });
    }, PICKER_ICON_MS);
}

// 글로벌 함수 (HTML onclick)
function sendMessage() { ChatModule.sendMessage(); }
function handleChatKeypress(event) { ChatModule.handleChatKeypress(event); }
function toggleReady() { ReadyModule.toggleReady(); }
function closeResultOverlay() {
    var overlay = derbyEl('resultOverlay');
    if (overlay) overlay.classList.remove('visible');
}
// 경주 시작 — 준비했는데 동물 안 고른 사람이 있으면 자동 배정할지 묻는다
function startDerby() {
    var unpicked = unpickedReadyNames();
    if (!unpicked.length) { socket.emit('derby:start'); return; }
    showCustomConfirm(escapeHtml(unpicked.join(', ')) + '님이 아직 동물을 안 골랐어요.<br>동물을 자동으로 배정하고 바로 시작할까요?')
        .then(function (ok) { if (ok) socket.emit('derby:start', { force: true }); });
}
function unpickedReadyNames() {
    var picked = derbyState.pickedUsers || [];
    return (readyUsers || []).filter(function (n) { return (currentUsers || []).some(function (u) { return u.name === n; }) && picked.indexOf(n) < 0; });
}
function amReady() { return (readyUsers || []).indexOf(currentUser) >= 0; }
// 고르기·투표 — 준비한 사람만. 같은 걸 다시 누르면 취소(서버가 판정)
function pickCreature(id) {
    if ((derbyState.lineup || []).indexOf(id) < 0) return;
    if (derbyState.phase === 'playing' || isDerbyActive) { showCustomAlert('경주 중에는 동물을 고를 수 없어요.', 'warning'); return; }
    if (!amReady()) { showCustomAlert('먼저 준비를 해주세요!', 'warning'); return; }
    socket.emit('derby:pick', { creatureId: id });
}
function voteRank(rank) {
    if (derbyState.phase === 'playing' || isDerbyActive) return;
    if (!amReady()) { showCustomAlert('먼저 준비를 해주세요!', 'warning'); return; }
    socket.emit('derby:vote', { rank: rank });
}
function setDerbyMode(mode) { if (isHost && DERBY_MODE_NAMES[mode]) socket.emit('derby:setMode', { mode: mode }); }
window.voteRank = voteRank;
window.setDerbyMode = setDerbyMode;
function toggleDerbyFullscreen() {
    var box = document.getElementById('deguriCanvasBox');
    if (!box) return;
    if (!document.fullscreenEnabled && !document.webkitFullscreenEnabled) {   // iPhone Safari: 의사 전체화면(css .is-pseudo-fs)
        var on = !box.classList.contains('is-pseudo-fs'), stage = box.parentElement;
        stage.style.minHeight = on ? stage.offsetHeight + 'px' : '';
        box.classList.toggle('is-pseudo-fs', on);
        document.body.classList.toggle('deguri-pseudo-fs', on);
        syncResultOverlayHost();
        return;
    }
    if (document.fullscreenElement || document.webkitFullscreenElement) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
    if (box.requestFullscreen) box.requestFullscreen().catch(function () { /* 무시 */ });
    else if (box.webkitRequestFullscreen) box.webkitRequestFullscreen();
}
// 결과 카드(#resultOverlay)는 페이지 맨 아래라 전체화면(캔버스 박스만 뜬다)에선 안 보인다 — 전체화면인 동안만 박스 안으로 옮기고,
// 나오면 주석 자리로 되돌린다(js/deguri.js syncResultOverlayHost 와 같은 방식)
var resultOverlayHome = null;
function syncResultOverlayHost() {
    var box = document.getElementById('deguriCanvasBox'), overlay = document.getElementById('resultOverlay');
    if (!box || !overlay) return;
    var fsEl = document.fullscreenElement || document.webkitFullscreenElement || null;
    var inFs = fsEl === box || box.classList.contains('is-pseudo-fs');
    if (inFs && overlay.parentNode !== box) {
        if (!resultOverlayHome) { resultOverlayHome = document.createComment('resultOverlay-placeholder'); overlay.parentNode.insertBefore(resultOverlayHome, overlay); }
        box.appendChild(overlay);
    } else if (!inFs && resultOverlayHome) {
        resultOverlayHome.parentNode.insertBefore(overlay, resultOverlayHome);
        resultOverlayHome.remove(); resultOverlayHome = null;
    }
}
// PiP 작은 창 — js/deguri.js toggleDeguriPip 를 3D 화면에 맞게 옮겼다(Document Picture-in-Picture, 데스크톱 크롬·엣지에서만 버튼이 보인다).
// 3D 화면 칸(#derbyView = 캔버스 + 경주 글자)을 통째로 창에 옮긴다. WebGL 문맥은 캔버스를 따라가므로 렌더러·모형은 그대로 쓰고,
// Derby3D.rehost() 가 그리기 반복·크기 감시를 그 창으로 다시 건다(가려진 원래 탭의 반복·타이머는 느려진다). 결과 카드·경주 뒤 버튼 줄·
// 다시 보기 배지·재분배 안내도 같이 옮기고(찾을 땐 derbyEl), 창을 닫으면(창의 '탭으로 돌아가기' 포함) 전부 제자리로 돌아온다.
// 데리스는 가로 경주라 창도 가로(16:10). 폰 글자 크기 규칙(derby.css @media max-width 760)은 좁은 가로 창에도 걸려 글이 너무 커지므로, 창에 옮기는 시트에선 세로 창에만 걸리게 바꾼다
var DERBY_PIP_W = 560, DERBY_PIP_H = 350;
var DERBY_PIP_MOVE_IDS = ['derbyView', 'derbyRedistBanner', 'deguriReplayBadge', 'resultOverlay', 'deguriAfterRace'];
var DERBY_PIP_PHONE_MEDIA = '@media (max-width: 760px)';
var derbyPipWin = null, derbyPipOpening = false;
function derbyPipOpen() { return !!(derbyPipWin && !derbyPipWin.closed); }
// PiP 창으로 옮겨 다니는 요소(DERBY_PIP_MOVE_IDS 와 그 안) 찾기 — 이 문서에 없으면 PiP 문서에서
function derbyEl(id) { return document.getElementById(id) || (derbyPipOpen() ? derbyPipWin.document.getElementById(id) : null); }
function toggleDerbyPip() {
    if (derbyPipOpen()) { derbyPipWin.close(); return; }
    if (!('documentPictureInPicture' in window) || derbyPipOpening || !window.Derby3D) return;
    var box = document.getElementById('deguriCanvasBox'), view = document.getElementById('derbyView');
    if (!box || !view) return;
    derbyPipOpening = true;
    documentPictureInPicture.requestWindow({ width: DERBY_PIP_W, height: DERBY_PIP_H }).then(function (pipWin) {
        derbyPipOpening = false;
        derbyPipWin = pipWin;
        var pdoc = pipWin.document;
        // 스타일: 읽을 수 있는 시트는 규칙 글자를 <style> 로(상대 주소 <link> 는 PiP 문서에서 안 읽힌다 — 데구리 2026-10-14 실측), 다른 출처 시트(글꼴)만 절대 주소 <link> 로
        Array.prototype.forEach.call(document.styleSheets, function (sheet) {
            var css = null, derbySheet = !!sheet.href && sheet.href.indexOf('/css/derby.css') >= 0;
            try {
                css = Array.prototype.map.call(sheet.cssRules, function (r) {
                    return derbySheet && r.cssText.indexOf(DERBY_PIP_PHONE_MEDIA) === 0 ? r.cssText.replace(DERBY_PIP_PHONE_MEDIA, DERBY_PIP_PHONE_MEDIA + ' and (orientation: portrait)') : r.cssText;
                }).join('\n');
            } catch (e) { /* 다른 출처 — 규칙을 못 읽는다 */ }
            var n;
            if (css != null) { n = pdoc.createElement('style'); n.textContent = css; }
            else if (sheet.href) { n = pdoc.createElement('link'); n.rel = 'stylesheet'; n.href = sheet.href; }
            if (n) { if (sheet.media && sheet.media.mediaText) n.media = sheet.media.mediaText; pdoc.head.appendChild(n); }
        });
        ['data-theme', 'data-skin'].forEach(function (a) { var v = document.documentElement.getAttribute(a); if (v) pdoc.documentElement.setAttribute(a, v); });
        var fix = pdoc.createElement('style');
        fix.textContent = 'body{margin:0;overflow:hidden;background:var(--deguri-sky);}#derbyView{position:fixed;inset:0;border-radius:0;}#deguriReplayBadge{position:fixed;}'
            + '#deguriAfterRace{position:fixed;left:12px;right:12px;bottom:12px;margin:0;z-index:5;}';   // 경주 뒤 버튼 줄은 창 아래에 떠 있게
        pdoc.head.appendChild(fix);
        var note = document.createElement('div');
        note.className = 'deguri-pip-note';
        note.textContent = '작은 창에서 보는 중이에요';   // 되돌리기는 바로 위 도구 줄 [원래 화면으로]
        box.insertBefore(note, view);
        box.classList.add('is-pip');
        var homes = DERBY_PIP_MOVE_IDS.map(function (id) {
            var el = document.getElementById(id); if (!el) return null;
            var ph = document.createComment(id + '-pip-placeholder'); el.parentNode.insertBefore(ph, el);
            pdoc.body.appendChild(el);
            return { el: el, ph: ph };
        });
        window.Derby3D.rehost();
        pipWin.addEventListener('pagehide', function () {
            note.remove();
            homes.forEach(function (h) { if (!h) return; h.ph.parentNode.insertBefore(h.el, h.ph); h.ph.remove(); });
            box.classList.remove('is-pip');
            derbyPipWin = null;
            window.Derby3D.rehost();
            updatePipButton();
        }, { once: true });
        updatePipButton();
    }).catch(function () { derbyPipOpening = false; });
}
function updatePipButton() {
    var btn = document.getElementById('deguriPipBtn'), fsBtn = document.getElementById('deguriFullscreenOpenBtn');
    if (btn) btn.innerHTML = derbyPipOpen() ? '<i class="ui ui-tv"></i> 원래 화면으로' : '<i class="ui ui-tv"></i> 작은 창';
    if (fsBtn) fsBtn.hidden = derbyPipOpen();   // 화면이 PiP 에 가 있는 동안 전체화면은 빈 박스만 띄운다
}
window.startDerby = startDerby;
window.pickCreature = pickCreature;
window.toggleDerbyFullscreen = toggleDerbyFullscreen;
window.toggleDerbyPip = toggleDerbyPip;

function escapeHtml(str) {
    if (str == null) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ============================================
// UI
// ============================================
function readyCount() {
    return (readyUsers || []).filter(function (n) { return (currentUsers || []).some(function (u) { return u.name === n; }); }).length;
}
function updateStartButton() {
    var startBtn = document.getElementById('startDeguriButton');
    var rc = readyCount();
    var minP = derbyState.minPlayers || DERBY_MIN_PLAYERS;
    var canStart = isHost && derbyState.phase !== 'playing' && !isDerbyActive && rc >= minP;
    if (startBtn) {
        startBtn.disabled = !canStart;
        startBtn.innerHTML = '<i class="ui ui-derby"></i> ' + (rc < minP ? '경주 시작 (' + minP + '명 이상 준비)' : '경주 시작');
    }
}
// 출전 동물 버튼(번호판·그림·이름) — 내 것만 표시. 남이 무엇을 골랐는지는 출발 전까지 모른다(고른 사람 이름만)
function renderPicker(locked) {
    var box = document.getElementById('deguriPicker');
    if (!box) return;
    var lineup = derbyState.lineup || [], mine = (derbyState.picks || {})[currentUser];
    var key = lineup.map(lookOf).join(',');
    if (box.dataset.key !== key) {
        box.dataset.key = key;
        var colors = (window.Derby3D && window.Derby3D.PLATE_COLORS) || null;
        box.innerHTML = lineup.map(function (c, i) {
            var bg = colors ? ' style="background:' + colors[i % colors.length] + '"' : '';
            return '<button type="button" class="deguri-creature-btn" data-creature="' + c + '" onclick="pickCreature(\'' + c + '\')"><span class="derby-plate derby-pick-plate"' + bg + '>' + (i + 1) + '</span><canvas class="deguri-creature-icon" width="56" height="56"></canvas><span>' + escapeHtml(DERBY_CREATURE_NAMES[c] || c) + '</span>' + (derbyState.christmas ? '<span class="skin-badge is-xmas">' + (XMAS_SANTAS.indexOf(c) >= 0 ? '산타' : '루돌프') + '</span>' : '') + '</button>';
        }).join('');
        box.querySelectorAll('.deguri-creature-btn').forEach(function (btn) { var ic = btn.querySelector('.deguri-creature-icon'); if (ic) drawCreatureIcon(ic, btn.getAttribute('data-creature'), 0); });
    }
    var off = locked || !amReady();
    box.querySelectorAll('.deguri-creature-btn').forEach(function (btn) {
        btn.classList.toggle('selected', mine === btn.getAttribute('data-creature'));
        btn.classList.toggle('is-off', off);
        btn.disabled = locked;
    });
}
// "N등 당첨" 투표 — 표 수는 모두에게 보인다(경마와 같이). 아무도 안 하면 고른 동물 중 꼴등
function renderVotes(locked) {
    var box = document.getElementById('derbyVoteRow');
    if (!box) return;
    var n = (derbyState.lineup || []).length, votes = derbyState.votes || {}, mine = votes[currentUser], counts = {};
    Object.keys(votes).forEach(function (k) { counts[votes[k]] = (counts[votes[k]] || 0) + 1; });
    var html = '';
    for (var r = 1; r <= n; r++) {
        html += '<button type="button" class="derby-vote-btn' + (mine === r ? ' selected' : '') + '" onclick="voteRank(' + r + ')"' + (locked ? ' disabled' : '') + '>' + (r === n ? '꼴등' : r + '등') +
            (counts[r] ? '<span class="derby-vote-count">' + counts[r] + '</span>' : '') + '</button>';
    }
    box.innerHTML = html;
}
function renderMode() {
    var mode = derbyState.mode || 'long';
    var chip = document.getElementById('derbyModeChip');
    if (chip) chip.textContent = derbyState.rematch ? '다음 판: 단거리 재경기' : DERBY_MODE_NAMES[mode];
    document.querySelectorAll('.derby-mode-btn').forEach(function (b) {
        b.classList.toggle('selected', b.getAttribute('data-mode') === mode);
        b.disabled = derbyState.phase === 'playing' || isDerbyActive;
    });
}
function renderNameList(sectionId, listId, names) {
    var sec = document.getElementById(sectionId), list = document.getElementById(listId);
    if (!sec || !list) return;
    list.innerHTML = '';
    names.slice().sort(function (a, b) { return a.localeCompare(b, 'ko'); }).forEach(function (name) {
        var tag = document.createElement('div');
        tag.className = 'not-rolled-tag';
        tag.textContent = name + (name === currentUser ? ' (나)' : '');
        list.appendChild(tag);
    });
    sec.style.display = names.length ? 'block' : 'none';
}
function renderPickStatus() {
    var locked = derbyState.phase === 'playing' || isDerbyActive;
    renderPicker(locked);
    renderVotes(locked);
    renderMode();
    var status = document.getElementById('deguriPickStatus');
    if (status) status.textContent = locked ? '경주 중에는 바꿀 수 없어요' : (!amReady() ? '준비하면 동물을 고를 수 있어요' : '');
    var picked = locked ? [] : (derbyState.pickedUsers || []).filter(function (n) { return (readyUsers || []).indexOf(n) >= 0; });
    renderNameList('pickedSection', 'pickedList', picked);
    renderNameList('notPickedSection', 'notPickedList', locked ? [] : unpickedReadyNames());
    withDerby3D(function (D) { if (D.setMyPick) D.setMyPick((derbyState.picks || {})[currentUser] || ''); });
}
function setGameStatus(text, cls, icon) {
    var el = document.getElementById('gameStatus');
    if (!el) return;
    el.hidden = !text;
    el.textContent = text || ''; el.className = 'game-status ' + (cls || 'waiting');
    if (text && icon) el.insertAdjacentHTML('afterbegin', '<i class="mi mi-' + icon + '"></i> ');
}
// 경주 화면이 다 보이게 스크롤
function revealStage() {
    var stage = document.getElementById('deguriStage');
    if (!stage || !stage.scrollIntoView) return;
    var fits = stage.getBoundingClientRect().height <= window.innerHeight, block = fits ? 'center' : 'end', y0 = window.scrollY;
    try { stage.scrollIntoView({ behavior: 'smooth', block: block }); } catch (e) { return; }
    setTimeout(function () {
        var r = stage.getBoundingClientRect(), inView = fits ? r.top >= 0 && r.bottom <= window.innerHeight : Math.abs(r.bottom - window.innerHeight) < 2;
        if (window.scrollY === y0 && !inView) stage.scrollIntoView({ block: block });
    }, REVEAL_SCROLL_RETRY_MS);
}
// 경주 중엔 동물 피커만 숨긴다(3D 화면은 대기 중에도 출발 게이트를 보여 준다)
function showStage(show) {
    var pick = document.getElementById('deguriPickSection');
    if (pick) pick.style.display = show ? 'none' : '';
}
function showAfterRace(show) {
    var box = derbyEl('deguriAfterRace');
    if (box) box.style.display = show ? '' : 'none';
    var reset = derbyEl('deguriResetButton');
    if (reset) reset.style.display = (show && isHost) ? '' : 'none';
}
function goToOrders() {
    var sec = document.getElementById('ordersSection');
    if (sec) { sec.classList.add('active'); sec.style.display = 'block'; sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    var input = document.getElementById('myOrderInput');
    if (input && !input.disabled) setTimeout(function () { input.focus(); }, 500);
}
window.goToOrders = goToOrders;
function resetDerbyRound() { socket.emit('derby:reset'); }
window.resetDerbyRound = resetDerbyRound;
// 대기 화면 — 서버 preview 의 동물을 출발 게이트에 세운다
function showLineup() {
    withDerby3D(function (D) { D.setMe(currentUser); D.showLineup(derbyState.preview ? derbyState.preview.players : []); });
}

// ── 경주 다시 보기 — 받은 타임라인을 혼자 처음부터(카운트다운 없이) ──
var replaying = false, replayEndTimer = null;
// 3D 화면 아래 가운데 배지(다시 보기·하이라이트가 같이 쓴다). html 이 없으면 숨김
function setViewBadge(html) {
    var badge = derbyEl('deguriReplayBadge');
    if (!badge) return;
    if (html) badge.innerHTML = html;
    badge.style.display = html ? '' : 'none';
}
function setReplayUi(on) {
    var btn = derbyEl('deguriReplayButton');
    if (btn) btn.innerHTML = on ? '<i class="mi mi-stop"></i> 그만 보기' : '<i class="mi mi-play"></i> 경주 다시 보기';
    setViewBadge(on ? '<i class="mi mi-replay"></i> 다시 보는 중 — 나만 보여요' : null);
}
function replayRace() {
    if (!derbyState.reveal) return;
    if (replaying) {   // 그만 보기: 배지만 끄면 3D 는 계속 돈다 — 경주 끝 화면으로 건너뛴다
        stopReplay();
        var rv = derbyState.reveal;
        withDerby3D(function (D) { D.playReveal(rv, performance.now() - rv.durationMs - 1000); });
        return;
    }
    stopHighlight(true);   // 하이라이트와 같이 못 튼다 — 3D 화면은 바로 아래 playReveal 이 넘겨받는다
    replaying = true;
    closeResultOverlay();
    setReplayUi(true);
    withDerby3D(function (D) { D.playReveal(derbyState.reveal, performance.now()); });
    clearTimeout(replayEndTimer);
    replayEndTimer = setTimeout(stopReplay, derbyState.reveal.durationMs + REPLAY_END_GRACE_MS);   // durationMs = 인트로·경주·단상·전광판까지
    revealStage();
}
function stopReplay() {
    clearTimeout(replayEndTimer); replayEndTimer = null;
    if (!replaying) return;
    replaying = false;
    setReplayUi(false);
}
window.replayRace = replayRace;

// ── 하이라이트 — 받은 타임라인에서 고른 장면 몇 개(js/derby-highlight.js: 모두 같은 장면)를 3D 화면에서 혼자 본다.
//    결과 카드가 뜨고 3초 뒤 한 번 자동(다시 보는 중이 아니면). 새 판·재경기 시작·초기화·나가기에 바로 멈춘다. 다시 보기와 같이 못 튼다 ──
var highlighting = false, highlightEndTimer = null, highlightAutoTimer = null;
function setHighlightUi(on) {
    var btn = derbyEl('derbyHighlightButton');
    if (btn) btn.innerHTML = on ? '<i class="mi mi-stop"></i> 그만 보기' : '<i class="mi mi-medal"></i> 하이라이트';
    setViewBadge(on ? '<i class="mi mi-medal"></i> 하이라이트 — 나만 보여요' : null);
}
function toggleHighlight() { if (highlighting) stopHighlight(); else playHighlight(true); }
function isTypingInput() {
    var ae = document.activeElement;
    if (!ae) return false;
    var tag = ae.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || !!ae.isContentEditable;
}
function scrollDerbyViewIntoView() {
    if (derbyPipOpen() || isTypingInput()) return;
    var view = document.getElementById('derbyView');
    if (!view || !view.scrollIntoView || view.offsetParent === null) return;
    try { view.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { /* 무시 */ }
}
function playHighlight(manual) {
    var rv = derbyState.reveal;
    if (!rv || !window.DerbyHighlight || isDerbyActive) return;
    clearTimeout(highlightAutoTimer); highlightAutoTimer = null;
    stopReplay();
    var hl = window.DerbyHighlight.pick(rv);
    highlighting = true;
    closeResultOverlay();
    setHighlightUi(true);
    withDerby3D(function (D) { D.playHighlight(rv, hl, finishHighlight); });
    clearTimeout(highlightEndTimer);
    highlightEndTimer = setTimeout(function () { stopHighlight(); }, hl.totalMs + HIGHLIGHT_END_GRACE_MS);
    if (manual) revealStage();
    else scrollDerbyViewIntoView();
}
function finishHighlight() {
    clearTimeout(highlightEndTimer); highlightEndTimer = null;
    if (!highlighting) return;
    highlighting = false;
    setHighlightUi(false);
}
// keep3d = 바로 뒤에 3D 화면을 다른 것(새 판·다시 보기·대기 줄)이 넘겨받을 때 — 경주 끝 화면으로 되돌리지 않는다
function stopHighlight(keep3d) {
    clearTimeout(highlightAutoTimer); highlightAutoTimer = null;
    var was = highlighting;
    finishHighlight();
    if (was && !keep3d) withDerby3D(function (D) { D.stopHighlight(); });
}
function scheduleAutoHighlight() {
    clearTimeout(highlightAutoTimer);
    highlightAutoTimer = setTimeout(function () {
        highlightAutoTimer = null;
        if (replaying || highlighting || isDerbyActive || derbyState.phase !== 'finished') return;
        playHighlight(false);
    }, HIGHLIGHT_AUTO_MS);
}
window.toggleHighlight = toggleHighlight;

// ── 결과 카드 (gameEnd). 순위 줄 동물·번호판은 reveal.players 에서 주인 이름으로 찾는다 ──
function resultShortName(name) { var chars = Array.from(String(name || '')); return chars.length > RESULT_NAME_MAX ? chars.slice(0, RESULT_NAME_MAX).join('') + '…' : chars.join(''); }
function plateHtml(idx) {
    var colors = (window.Derby3D && window.Derby3D.PLATE_COLORS) || null;
    var bg = colors ? colors[idx % colors.length] : '';
    return '<span class="derby-plate"' + (bg ? ' style="background:' + bg + '"' : '') + '>' + (idx + 1) + '</span>';
}
// 결과 한 줄 — 당첨(한 명) · 동점(재경기) · 그 등수를 아무도 안 고름(재경기)
function outcomeText(d) {
    var w = d.winners || [];
    if (d.outcome === 'single') return '당첨: ' + w[0];
    if (d.outcome === 'tie') return '동점! ' + w.join(', ') + (d.rematchAt === null ? ' — 동점자가 나가서 재경기는 없어요' : ' — 단거리 재경기');
    if (d.outcome === 'none') return '당첨자가 없어요';
    return '';
}
// 결과 카드: 당첨 등수·이유, 당첨자, 동물 순위(번호·그림·이름·고른 사람 — 이제 공개)
function showResultOverlay(data) {
    var box = derbyEl('resultRankings');
    if (box) {
        var rk = (data.rankings || []).slice().sort(function (a, b) { return a.rank - b.rank; });
        var target = rk.filter(function (r) { return r.rank === data.targetRank; })[0];
        var html = '<div class="deguri-result-selected">' + (target ? '<canvas class="deguri-result-sprite" width="112" height="112" data-creature="' + escapeHtml(target.creature) + '" aria-hidden="true"></canvas>' : '') +
            '<div class="deguri-result-selected-name"><i class="mi mi-target"></i> ' + (data.targetRank ? data.targetRank + '등 당첨' : '') + '</div>' +
            '<div class="derby-result-outcome">' + escapeHtml(outcomeText(data)) + '</div>' +
            (data.reason ? '<div class="derby-result-reason">' + escapeHtml(data.reason) + '</div>' : '') + '</div>';
        if (rk.length) {
            html += '<ol class="deguri-result-ranks">' + rk.map(function (r) {
                var isTarget = r.rank === data.targetRank, pk = r.pickers || [], isMe = pk.indexOf(currentUser) >= 0;
                if (isMe) pk = [currentUser].concat(pk.filter(function (n) { return n !== currentUser; }));   // 내 이름 먼저
                return '<li class="' + (isTarget ? 'is-winner' : '') + (isMe ? ' is-me' : '') + '"><span class="rk">' + (r.rank === rk.length && rk.length > 1 ? '꼴찌' : r.rank + '등') + '</span>' +
                    plateHtml(r.gate != null ? r.gate : r.idx) +
                    '<canvas class="deguri-result-icon" width="56" height="56" data-creature="' + escapeHtml(r.creature) + '" aria-hidden="true"></canvas>' +
                    '<b>' + escapeHtml(r.name) + '</b><span class="derby-result-pickers" title="' + escapeHtml(pk.join(', ')) + '">' + (isMe ? '<b class="derby-result-me">' + escapeHtml(resultShortName(currentUser)) + ' (나)</b>' + (pk.length > 1 ? ', ' : '') : '') + escapeHtml((isMe ? pk.slice(1) : pk).map(resultShortName).join(', ')) + '</span>' +
                    (isTarget ? '<i class="mi mi-target"></i>' : '') + '</li>';
            }).join('') + '</ol>';
        }
        var bench = (derbyState.reveal && derbyState.reveal.bench) || [];
        if (bench.length) html += '<div class="derby-result-reason">안 고른 동물은 안 달렸어요: ' + bench.map(function (b) { return escapeHtml(b.owner); }).join(', ') + '</div>';
        box.innerHTML = html;
        box.querySelectorAll('canvas[data-creature]').forEach(function (cv) { drawCreatureIcon(cv, cv.getAttribute('data-creature'), 0); });
    }
    var overlay = derbyEl('resultOverlay');
    if (overlay) overlay.classList.add('visible');
    var row = box && box.querySelector('.is-winner');
    if (row && row.scrollIntoView) { var y = window.scrollY; row.scrollIntoView({ block: 'center' }); if (window.scrollY !== y) window.scrollTo(0, y); }
}
function renderHistory(history) {
    var list = document.getElementById('historyList');
    if (!list) return;
    if (!history || !history.length) { list.innerHTML = '<div class="derby-history-empty">아직 게임 기록이 없습니다</div>'; return; }
    var html = '';
    for (var i = history.length - 1; i >= 0; i--) {
        var h = history[i];
        var txt = h.outcome === 'single' ? (h.winners || [])[0] : h.outcome === 'tie' ? '동점 ' + (h.winners || []).join(', ') : '당첨 없음';
        html += '<div class="derby-history-row"><span>' + h.round + '판 · ' + (h.targetRank || '-') + '등</span><b><i class="mi mi-target"></i> ' + escapeHtml(txt || '-') + '</b></div>';
    }
    list.innerHTML = html;
}

function showRoomName(roomName) {
    var el = document.getElementById('roomNameDisplay');
    if (el) el.textContent = roomName || '데리스 방';
}

// ============================================
// 소켓 이벤트 — 공통
// ============================================
function saveActiveRoom(roomId) {
    sessionStorage.setItem(ACTIVE_ROOM_KEY, JSON.stringify({ roomId: roomId, userName: currentUser, serverId: currentServerId, serverName: currentServerName, password: currentRoomPassword }));
}
socket.on('roomCreated', function (data) {
    currentRoomId = data.roomId;
    currentUser = data.userName || '';
    showRoomName(data.roomName);
    window.isHost = true; isHost = true;
    readyUsers = data.readyUsers || [];
    everPlayedUsers = Array.isArray(data.everPlayedUsers) ? data.everPlayedUsers.slice() : [];
    saveActiveRoom(data.roomId);
    initModules();
    addDebugLog('방 생성: ' + data.roomId);
    if (window.FreeInvite && data.shortcode) window.FreeInvite.init({ shortcode: data.shortcode, serverId: data.serverId });
});
socket.on('roomJoined', function (data) {
    currentRoomId = data.roomId;
    var globalInput = document.getElementById('globalUserNameInput');
    currentUser = data.userName || (globalInput && globalInput.value) || '';
    if (globalInput) globalInput.value = currentUser;
    showRoomName(data.roomName);
    window.isHost = !!data.isHost; isHost = !!data.isHost;
    readyUsers = data.readyUsers || [];
    everPlayedUsers = Array.isArray(data.everPlayedUsers) ? data.everPlayedUsers.slice() : [];
    saveActiveRoom(data.roomId);
    initModules();
    if (data.isOrderActive) {
        isOrderActive = true;
        if (typeof OrderModule !== 'undefined' && OrderModule.setIsOrderActive) OrderModule.setIsOrderActive(true);
        var osec = document.getElementById('ordersSection');
        if (osec) { osec.classList.add('active'); osec.style.display = 'block'; }
        var oin = document.getElementById('myOrderInput'), osave = document.getElementById('orderSaveButton');
        if (oin) oin.disabled = false;
        if (osave) osave.disabled = false;
        var ob = document.getElementById('deguriOrderRow');
        if (ob) ob.style.display = '';
        if (isHost) {
            var sb = document.getElementById('startOrderButton'), eb = document.getElementById('endOrderButton');
            if (sb) sb.style.display = 'none';
            if (eb) eb.style.display = 'block';
        }
    } else {
        isOrderActive = false;
        if (typeof OrderModule !== 'undefined' && OrderModule.setIsOrderActive) OrderModule.setIsOrderActive(false);
    }
    // 재진입 복원 (서버 마스킹: phase/picks/round/history 만)
    if (data.gameState && data.gameState.derby) {
        var dg = data.gameState.derby;
        derbyState.phase = dg.phase || 'idle';
        derbyState.picks = dg.picks || {};   // 서버가 내 것만 준다
        localHistory = dg.history || [];
        renderHistory(localHistory);
        renderPickStatus();
        if (dg.phase === 'playing' && window.Derby3D && window.Derby3D.isRacing() && derbyState.reveal) {
            isDerbyActive = true;   // 보던 중 순단 — 재생 시계는 그대로 흐른다
        } else if (dg.phase === 'playing') {
            // 진행 중 입장 — 타임라인은 서버에만 있어 이번 판은 못 본다
            isDerbyActive = true;
            derbyState.reveal = null;
            showStage(true);
            setGameStatus('경주가 진행 중이에요 — 다음 판부터 함께 볼 수 있어요', 'active');
        } else if (dg.phase === 'finished') {
            var lastEntry = localHistory.length ? localHistory[localHistory.length - 1] : null;
            setGameStatus('');
            if (lastEntry && lastEntry.outcome) showResultOverlay({ targetRank: lastEntry.targetRank, winners: lastEntry.winners, outcome: lastEntry.outcome, rankings: [] });
            showAfterRace(true);
        }
    }
    addDebugLog('방 입장: ' + data.roomId + ' (host=' + isHost + ')');
    if (window.FreeInvite && data.shortcode) window.FreeInvite.init({ shortcode: data.shortcode, serverId: data.serverId });
});
function initModules() {
    document.getElementById('loadingScreen').style.display = 'none';
    var gameSection = document.getElementById('gameSection');
    if (gameSection) gameSection.classList.add('active');
    try { localStorage.setItem('derbyUserName', currentUser); } catch (e) { /* 무시 */ }
    initChatModule();
    initReadyModule();
    initOrderModule();
    if (typeof RankingModule !== 'undefined') { RankingModule.init(currentServerId, currentUser); RankingModule.setHost(isHost); }
    if (typeof SoundManager !== 'undefined' && SoundManager.loadConfig) SoundManager.loadConfig();
    if (typeof TutorialModule !== 'undefined' && TutorialModule.setUser) TutorialModule.setUser(socket, currentUser);
    var hostControls = document.getElementById('hostControls');
    if (hostControls) hostControls.style.display = isHost ? 'block' : 'none';
    withDerby3D(function (D) { D.setMe(currentUser); });
    renderPickStatus();
    updateStartButton();
    socket.emit('derby:requestState');
}
function renderUsersList(userArray) {
    var usersList = document.getElementById('usersList'), usersCount = document.getElementById('usersCount');
    if (!usersList || !usersCount) return;
    usersCount.textContent = userArray.length;
    usersList.innerHTML = '';
    var dragHint = document.getElementById('dragHint');
    if (dragHint) dragHint.style.display = (isHost && !isDerbyActive) ? 'inline' : 'none';
    userArray.forEach(function (user) {
        var tag = document.createElement('span');
        tag.className = 'user-tag';
        if (user.isHost) tag.classList.add('host');
        if (user.name === currentUser) tag.classList.add('me');
        var content = escapeHtml(user.name);
        if (user.isHost) content += ' <i class="mi mi-crown"></i>';
        if (user.name === currentUser) content += ' (나)';
        tag.innerHTML = content;
        if (isHost && user.name !== currentUser) {
            tag.style.cursor = 'pointer';
            tag.title = '클릭하여 호스트임명 또는 제외';
            tag.addEventListener('click', function () {
                showPlayerActionDialog(user.name).then(function (action) {
                    if (action === 'host') socket.emit('transferHost', user.name);
                    else if (action === 'kick') showCustomConfirm(escapeHtml(user.name) + '님을 게임에서 제외하시겠습니까?').then(function (ok) { if (ok) socket.emit('kickPlayer', user.name); });
                });
            });
        }
        if (isHost && !isDerbyActive) {   // 호스트 드래그 → 준비 목록에 놓으면 준비 처리
            tag.draggable = true;
            tag.style.cursor = 'grab';
            tag.setAttribute('data-user-name', user.name);
            tag.addEventListener('dragstart', function (e) { e.dataTransfer.setData('text/plain', user.name); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('source', 'users'); tag.style.opacity = '0.5'; });
            tag.addEventListener('dragend', function () { tag.style.opacity = '1'; });
        }
        usersList.appendChild(tag);
    });
}
function showPlayerActionDialog(playerName) {
    return new Promise(function (resolve) {
        var existing = document.getElementById('derbyPlayerActionDialog');
        if (existing) existing.remove();
        var overlay = document.createElement('div');
        overlay.id = 'derbyPlayerActionDialog';
        overlay.className = 'derby-dialog';
        var content = document.createElement('div');
        content.className = 'derby-dialog__box';
        var msg = document.createElement('div');
        msg.className = 'derby-dialog__msg';
        msg.textContent = playerName + '님에게 어떤 행동을 하시겠습니까?';
        var box = document.createElement('div');
        box.className = 'derby-dialog__actions';
        var close = function (val) { overlay.remove(); document.removeEventListener('keydown', esc); resolve(val); };
        var esc = function (e) { if (e.key === 'Escape') close('cancel'); };
        function mkBtn(text, cls, val) {
            var b = document.createElement('button');
            b.type = 'button'; b.textContent = text; b.className = 'derby-dialog__btn ' + cls;
            b.onclick = function () { close(val); };
            return b;
        }
        document.addEventListener('keydown', esc);
        overlay.onclick = function (e) { if (e.target === overlay) close('cancel'); };
        box.appendChild(mkBtn('호스트임명', 'is-host', 'host'));
        box.appendChild(mkBtn('제외시키기', 'is-kick', 'kick'));
        box.appendChild(mkBtn('취소', 'is-cancel', 'cancel'));
        content.appendChild(msg); content.appendChild(box); overlay.appendChild(content);
        document.body.appendChild(overlay);
    });
}
function leaveToLobby(delay) {
    stopDerbyLoops();
    stopHighlight(true);
    sessionStorage.removeItem(ACTIVE_ROOM_KEY);
    sessionStorage.setItem('returnToLobby', JSON.stringify({ serverId: currentServerId, serverName: currentServerName }));
    setTimeout(function () { window.location.replace('/game'); }, delay || 0);
}
socket.on('kicked', function (message) {
    stopDerbyLoops();
    showCustomAlert(typeof message === 'string' ? message : '방에서 제외되었습니다.', 'info');
    sessionStorage.removeItem(ACTIVE_ROOM_KEY);
    setTimeout(function () { location.reload(); }, 800);
});
socket.on('sessionTakenOver', function (message) {
    stopDerbyLoops();
    try { sessionStorage.removeItem(ACTIVE_ROOM_KEY); } catch (e) { /* 무시 */ }
    try { socket.disconnect(); } catch (e) { /* 무시 */ }
    showCustomAlert(message || '다른 곳에서 접속하여 연결이 종료되었습니다.', 'info');
    setTimeout(function () { window.location.replace('/game'); }, 2500);
});
socket.on('roomLeft', function () { leaveToLobby(0); });
socket.on('updateUsers', function (data) {
    var userArray = Array.isArray(data) ? data : (data && data.users) || [];
    users = userArray; currentUsers = userArray; window.roomUsers = userArray;
    var myUser = userArray.find(function (u) { return u.name === currentUser; });
    if (myUser && myUser.isHost !== isHost) {
        isHost = myUser.isHost; window.isHost = isHost;
        if (typeof ReadyModule !== 'undefined' && ReadyModule.setHost) ReadyModule.setHost(isHost);
        if (typeof RankingModule !== 'undefined') RankingModule.setHost(isHost);
        var hostControls = document.getElementById('hostControls');
        if (hostControls) hostControls.style.display = isHost ? 'block' : 'none';
        if (derbyState.phase === 'finished') showAfterRace(!derbyState.scheduledStartAt);
    }
    if (typeof ChatModule !== 'undefined' && ChatModule.updateConnectedUsers) ChatModule.updateConnectedUsers(userArray);
    renderUsersList(userArray);
    updateStartButton();
});
socket.on('hostDelegated', function (data) {
    if (!data || !data.newHostSocketId) return;
    var wasHost = isHost;
    isHost = (data.newHostSocketId === socket.id); window.isHost = isHost;
    var hostControls = document.getElementById('hostControls');
    if (hostControls) hostControls.style.display = isHost ? 'block' : 'none';
    updateStartButton();
    if (derbyState.phase === 'finished') showAfterRace(!derbyState.scheduledStartAt);
    if (!wasHost && isHost) showCustomAlert('호스트 권한을 받았습니다!', 'success');
});
socket.on('roomDeleted', function (data) { showCustomAlert((data && data.message) || '방이 삭제되었습니다.', 'info'); leaveToLobby(1500); });
socket.on('forceLeave', function (data) {
    stopDerbyLoops();
    sessionStorage.removeItem(ACTIVE_ROOM_KEY);
    if (data && data.message) showCustomAlert(data.message, 'warning');
    setTimeout(function () { window.location.replace('/game'); }, 800);
});
socket.on('joinError', function (data) {
    showCustomAlert((data && data.message) || '입장에 실패했습니다.', 'error');
    sessionStorage.removeItem(ACTIVE_ROOM_KEY);
    setTimeout(function () { window.location.replace('/game'); }, 1500);
});
// C-40: 방 생성·입장 거부(실서버 DEV 게이트 포함) — 로딩 화면을 걷고 안내 뒤 로비로
socket.on('roomError', function (message) {
    if (entrySuppressRoomError) { entrySuppressRoomError = false; return; }
    var ls = document.getElementById('loadingScreen'); if (ls) ls.style.display = 'none';
    showCustomAlert(typeof message === 'string' ? message : '방 입장에 실패했습니다.', 'error');
    sessionStorage.removeItem(ACTIVE_ROOM_KEY);
    try { localStorage.removeItem('pendingDerbyRoom'); localStorage.removeItem('pendingDerbyJoin'); } catch (e) { /* 무시 */ }
    setTimeout(function () { window.location.replace('/game'); }, 1500);
});
socket.on('readyUsersUpdated', function (rUsers) {
    readyUsers = rUsers || [];
    updateStartButton(); renderPickStatus();
    if (derbyState.phase !== 'playing' && !isDerbyActive) socket.emit('derby:requestState');   // 대기 화면은 준비 인원으로 그린다
});

// ============================================
// 소켓 이벤트 — 데리스 전용
// ============================================
socket.on('derby:error', function (message) { showCustomAlert(typeof message === 'string' ? escapeHtml(message) : '오류가 발생했습니다.', 'error'); });   // 안 고른 사람 이름이 들어온다

// 3D 화면에 대기 줄을 세울 때 — 대기 단계이거나, 이 화면에 본 판이 없을 때
function showsLineup() { return (derbyState.phase === 'idle' && !isDerbyActive) || !derbyState.reveal; }
socket.on('derby:stateUpdated', function (data) {
    if (!data) return;
    if (data.refresh) { if (derbyState.phase !== 'playing') socket.emit('derby:requestState'); return; }   // 누가 나갔다 — 내 몫을 다시 받는다
    if (isDerbyActive || derbyState.phase === 'playing') {   // 연결이 끊긴 사이 경주가 끝났다 — 놓친 이벤트를 받은 것과 같이 정리
        if (data.phase === 'finished' && data.gameEnd) onGameEnd(data.gameEnd);
        else if (data.phase === 'idle') onRoundReset();
    }
    derbyState.picks = data.picks || {};          // 내 것만(비밀)
    derbyState.pickedUsers = data.pickedUsers || [];
    derbyState.votes = data.votes || {};
    if (Array.isArray(data.lineup)) derbyState.lineup = data.lineup;
    if (data.mode) derbyState.mode = data.mode;
    derbyState.rematch = !!data.rematch;
    if (data.scheduledStartAt) setSchedule(data.scheduledStartAt);
    if (typeof data.minPlayers === 'number') derbyState.minPlayers = data.minPlayers;
    derbyState.christmas = !!data.christmas;
    withDerby3D(function (D) { D.setChristmas(data.christmas); });   // 관리자 이벤트 1225 — 경기장에 크리스마스 트리
    var previewChanged = data.preview !== undefined;
    if (previewChanged) derbyState.preview = data.preview;
    if (data.phase === 'playing' && !isDerbyActive && derbyState.phase !== 'playing') {
        derbyState.phase = 'playing';
        setGameStatus('경주가 진행 중이에요 — 다음 판부터 함께 볼 수 있어요', 'active');
    }
    renderPickStatus();
    updateStartButton();
    if (previewChanged && showsLineup() && !replaying && !highlighting) showLineup();
});
// reveal → 4초 카운트다운 포함 재생. 결과 카드는 gameEnd(서버 타이머)에서
socket.on('derby:reveal', function (data) {
    if (!data) return;
    stopReplay();
    stopHighlight(true);   // 재경기 자동 시작 포함 — 3D 화면은 아래 playReveal 이 넘겨받는다
    var startAt = performance.now() + (typeof data.countdownMs === 'number' ? data.countdownMs : DERBY_COUNTDOWN_MS);
    derbyState.phase = 'playing';
    derbyState.reveal = data;
    isDerbyActive = true;
    if (Array.isArray(data.everPlayedUsers)) { everPlayedUsers = data.everPlayedUsers.slice(); OrderModule.renderOrders(); }
    if (document.body) document.body.classList.add('race-running');
    closeResultOverlay();
    showAfterRace(false);
    showStage(true);
    renderPickStatus();
    updateStartButton();
    var dragHint = document.getElementById('dragHint');
    if (dragHint) dragHint.style.display = 'none';
    // 이번 판 규칙 한 줄(경마 룰렛 결과 자리): 당첨 등수와 이유. 모두 같아서 다시 나눴으면 그것도
    var r = data.result || {};
    var mine = (data.players || []).filter(function (p) { return (p.pickers || []).indexOf(currentUser) >= 0; })[0];
    setGameStatus((data.mode === 'short' ? '단거리' : '장거리') + (r.rematch ? ' 재경기' : '') + ' · ' + (r.targetRank ? r.targetRank + '등 당첨' : '') + (r.reason ? ' — ' + r.reason : '') +
        (r.redistributed ? ' · 모두 같은 동물이라 무작위로 다시 나눴어요' + (mine ? ' (내 동물: ' + (mine.gate + 1) + '번 ' + mine.owner + ')' : '') : ''), 'active', 'target');
    if (r.redistributed) showRedistBanner(mine);
    withDerby3D(function (D) { D.setMe(currentUser); D.playReveal(data, startAt); });
    revealStage();
});
// 모두 같은 동물 → 무작위로 다시 나눔: 경주 화면 위에 잠깐 알린다(왜 내 동물이 바뀌었는지)
var redistTimer = null;
function showRedistBanner(mine) {
    var el = derbyEl('derbyRedistBanner');
    if (!el) return;
    el.innerHTML = '<b>모두 같은 동물을 골랐어요</b><span>무작위로 다시 나눴어요' + (mine ? ' — 내 동물: ' + (mine.gate + 1) + '번 ' + escapeHtml(mine.owner) : '') + '</span>';
    el.classList.add('on');
    clearTimeout(redistTimer);
    redistTimer = setTimeout(function () { el.classList.remove('on'); }, REDIST_BANNER_MS);
}
// 재경기 자동 시작 카운트다운(socket/scheduled-start.js scheduledStartUpdated)
var scheduleTimer = null;
function setSchedule(at) {
    derbyState.scheduledStartAt = at || null;
    clearInterval(scheduleTimer); scheduleTimer = null;
    // 재경기를 기다리는 동안엔 '경주 뒤' 줄을 접는다 — 폰 틀(js/mobile-game.js)이 그 줄을 보고 결과 화면으로 여겨 동물 고르기를 숨긴다
    if (derbyState.phase === 'finished' && !isDerbyActive) showAfterRace(!at);
    if (!at) { derbyState.rematch = false; renderMode(); if (derbyState.phase !== 'playing') setGameStatus(''); return; }   // 예약이 풀리면 다음 판은 재경기가 아니다
    var tick = function () {
        var left = Math.ceil((derbyState.scheduledStartAt - Date.now()) / 1000);
        if (left < 0 || derbyState.phase === 'playing') { clearInterval(scheduleTimer); scheduleTimer = null; return; }
        setGameStatus('단거리 재경기 ' + left + '초 뒤 자동 시작 — 동물을 고르세요(안 고르면 자동)', 'active', 'clock');
    };
    tick();
    scheduleTimer = setInterval(tick, SCHEDULE_TICK_MS);
}
socket.on('scheduledStartUpdated', function (data) { setSchedule(data && data.scheduledStartAt); });
function onGameEnd(data) {
    if (derbyState.reveal && derbyState.reveal.round !== data.round) derbyState.reveal = null;   // 끊긴 사이 다른 판이 끝났다 — 옛 타임라인은 이 결과와 안 맞는다
    derbyState.phase = 'finished';
    isDerbyActive = false;
    stopDerbyLoops();   // 가려진 탭은 결승 순간(onFinale)이 안 온다
    if (document.body) document.body.classList.remove('race-running');
    localHistory.push({ round: data.round, targetRank: data.targetRank, winners: data.winners, outcome: data.outcome });
    renderHistory(localHistory);
    if (!derbyState.scheduledStartAt) setGameStatus('');
    showResultOverlay(data);
    if (derbyState.reveal) scheduleAutoHighlight();   // 이 판을 본 화면만(진행 중에 들어온 사람은 타임라인이 없다)
    showStage(false);
    showAfterRace(!derbyState.scheduledStartAt);
    renderPickStatus();
    updateStartButton();
}
socket.on('derby:gameEnd', onGameEnd);
socket.on('derby:gameAborted', function (data) {
    isDerbyActive = false;
    stopDerbyLoops();
    derbyState.phase = 'idle';
    stopReplay();
    stopHighlight(true);
    if (document.body) document.body.classList.remove('race-running');
    withDerby3D(function (D) { D.stop(); });
    showStage(false);
    setGameStatus((data && data.reason) || '게임이 중단되었습니다.', 'waiting');
    renderPickStatus();
    updateStartButton();
    socket.emit('derby:requestState');
});
function onRoundReset() {
    stopReplay();
    stopHighlight(true);
    derbyState.phase = 'idle';
    derbyState.reveal = null;
    isDerbyActive = false;
    stopDerbyLoops();
    if (document.body) document.body.classList.remove('race-running');
    withDerby3D(function (D) { D.stop(); });
    showStage(false);
    showAfterRace(false);
    closeResultOverlay();
    setGameStatus('');
    renderPickStatus();
    updateStartButton();
    socket.emit('derby:requestState');
}
socket.on('derby:roundReset', onRoundReset);
