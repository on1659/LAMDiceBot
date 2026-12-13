// 서버 선택 UI 공유 모듈
// 상수: config/client-config.js 참조

const CREATE_SERVER_TUTORIAL_STEPS = [
    {
        target: '#ss-create-name',
        title: '서버 이름',
        content: '친구들이 알아볼 수 있는 이름을 지어주세요. 한글, 영문, 숫자 모두 가능합니다.',
        position: 'bottom'
    },
    {
        target: '#ss-create-desc',
        title: '서버 설명',
        content: '어떤 서버인지 간단히 소개해주세요. 입력하지 않아도 괜찮아요!',
        position: 'bottom'
    },
    {
        target: '#ss-create-pw',
        title: '참여코드',
        content: '설정하면 코드를 아는 사람만 가입할 수 있어요. 비워두면 누구나 가입 신청이 가능한 공개 서버가 됩니다.',
        position: 'top'
    }
];

// 가짜 서버 카드 삽입/제거 헬퍼
function _insertDemoServerCard() {
    var list = document.getElementById('ss-server-list');
    if (!list || document.getElementById('ss-demo-card')) return;
    var card = document.createElement('div');
    card.id = 'ss-demo-card';
    card.className = 'ss-server-card';
    card.style.pointerEvents = 'none';
    card.innerHTML =
        '<div class="ss-server-icon" style="background:rgba(var(--dice-500-rgb),0.1);color:var(--brand-primary);">L</div>' +
        '<div class="ss-server-info">' +
            '<div class="ss-server-name">LAMDice :) <span class="ss-server-badge private"><i class="ui ui-lock"></i></span><span class="ss-server-badge">참여 가능</span></div>' +
            '<div class="ss-server-meta">LAM \u00B7 3명</div>' +
        '</div>';
    list.prepend(card);
}
function _removeDemoServerCard() {
    var card = document.getElementById('ss-demo-card');
    if (card) card.remove();
}

// 가짜 참여코드 모달 삽입/제거 헬퍼
function _insertDemoPwModal() {
    if (document.getElementById('ss-demo-pw-modal')) return;
    var modal = document.createElement('div');
    modal.id = 'ss-demo-pw-modal';
    modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(var(--shadow-rgb),0.5);z-index:10001;display:flex;align-items:center;justify-content:center;pointer-events:none;';
    modal.innerHTML =
        '<div id="ss-demo-pw-box" style="background:var(--bg-white);border-radius:20px;padding:30px;width:340px;box-shadow:0 10px 40px rgba(var(--shadow-rgb),0.2);text-align:center;">' +
            '<h3 style="margin:0 0 16px;color:var(--text-primary);"><i class="ui ui-lock"></i> \uC608\uC2DC \uC11C\uBC84</h3>' +
            '<input type="password" disabled placeholder="\uCC38\uC5EC\uCF54\uB4DC \uC785\uB825" style="width:100%;padding:12px;border:2px solid var(--border-light);border-radius:10px;font-size:16px;text-align:center;box-sizing:border-box;margin-bottom:12px;background:var(--bg-primary);" />' +
            '<div style="display:flex;gap:10px;">' +
                '<button disabled style="flex:1;padding:12px;border:none;border-radius:10px;font-size:0.95em;background:var(--ss-demo-cancel-bg);color:var(--text-tertiary);">\uCDE8\uC18C</button>' +
                '<button disabled style="flex:1;padding:12px;border:none;border-radius:10px;font-size:0.95em;background:var(--fill-brand);color:var(--text-on-accent);">\uC785\uC7A5</button>' +
            '</div>' +
        '</div>';
    document.body.appendChild(modal);
}
function _removeDemoPwModal() {
    var modal = document.getElementById('ss-demo-pw-modal');
    if (modal) modal.remove();
}

// 승인 대기 카드 삽입/제거 헬퍼
function _insertDemoPendingCard() {
    var list = document.getElementById('ss-server-list');
    if (!list || document.getElementById('ss-demo-pending-card')) return;
    // 기존 데모 카드/모달 정리
    _removeDemoServerCard();
    _removeDemoPwModal();
    var card = document.createElement('div');
    card.id = 'ss-demo-pending-card';
    card.className = 'ss-server-card ss-card-pending';
    card.style.pointerEvents = 'none';
    card.innerHTML =
        '<div class="ss-server-icon" style="background:rgba(var(--dice-500-rgb),0.1);color:var(--brand-primary);">L</div>' +
        '<div class="ss-server-info">' +
            '<div class="ss-server-name">LAMDice :) <span class="ss-server-badge private"><i class="ui ui-lock"></i></span><span class="ss-server-badge waiting">\uC2B9\uC778 \uB300\uAE30 \uC911</span></div>' +
            '<div class="ss-server-meta">LAM \u00B7 3명</div>' +
        '</div>';
    list.prepend(card);
}
function _removeDemoPendingCard() {
    var card = document.getElementById('ss-demo-pending-card');
    if (card) card.remove();
}

// 승인 완료 카드 삽입/제거 헬퍼
function _insertDemoApprovedCard() {
    var list = document.getElementById('ss-server-list');
    if (!list || document.getElementById('ss-demo-approved-card')) return;
    _removeDemoPendingCard();
    var card = document.createElement('div');
    card.id = 'ss-demo-approved-card';
    card.className = 'ss-server-card';
    card.style.pointerEvents = 'none';
    card.innerHTML =
        '<div class="ss-server-icon" style="background:rgba(var(--dice-500-rgb),0.1);color:var(--brand-primary);">L</div>' +
        '<div class="ss-server-info">' +
            '<div class="ss-server-name">LAMDice :) <span class="ss-server-badge private"><i class="ui ui-lock"></i></span></div>' +
            '<div class="ss-server-meta">LAM \u00B7 4명</div>' +
        '</div>';
    list.prepend(card);
}
function _removeDemoApprovedCard() {
    var card = document.getElementById('ss-demo-approved-card');
    if (card) card.remove();
}

// 비로그인 시 튜토리얼용 가짜 서버섹션 주입/복원
var _savedServerSectionHTML = null;
function _injectFakeServerSection() {
    var section = document.getElementById('ss-server-section');
    if (!section) return;
    // 이미 서버 목록이 있으면 (로그인 상태) 주입 불필요
    if (document.getElementById('ss-search-input')) return;
    _savedServerSectionHTML = section.innerHTML;
    section.innerHTML =
        '<div class="ss-section-title">서버 목록</div>' +
        '<div class="ss-search-wrap">' +
            '<input type="text" id="ss-search-input" placeholder="서버 검색..." disabled />' +
            '<button class="ss-search-btn" disabled>검색</button>' +
        '</div>' +
        '<div class="ss-server-list" id="ss-server-list"></div>' +
        '<div class="ss-error" id="ss-error"></div>' +
        '<button class="ss-create-btn" disabled>+ 새 서버 만들기</button>';
}
function _restoreFakeServerSection() {
    if (_savedServerSectionHTML === null) return;
    var section = document.getElementById('ss-server-section');
    if (section) section.innerHTML = _savedServerSectionHTML;
    _savedServerSectionHTML = null;
}

const LOBBY_TUTORIAL_STEPS = [
    {
        target: '.ss-free-btn',
        title: '바로 플레이',
        content: '회원가입 없이 이름만 입력하면 바로 시작! 같은 서버의 친구들과 함께 즐기세요.',
        position: 'bottom'
    },
    {
        target: '.ss-login-btn',
        title: '서버 참여하기',
        content: '친구들과 전용 서버를 이용하려면 로그인이 필요합니다. 이름과 간단한 암호코드만 있으면 돼요!',
        position: 'bottom'
    },
    {
        target: '#ss-search-input',
        title: '서버 검색',
        content: function() {
            var inp = document.getElementById('ss-search-input');
            return inp && !inp.disabled
                ? '가입하고 싶은 서버를 이름으로 검색할 수 있어요.'
                : '로그인하면 이 화면이 나타나요. 가입하고 싶은 서버를 이름으로 검색할 수 있습니다.';
        },
        position: 'bottom',
        beforeShow: function() {
            _injectFakeServerSection();
            var input = document.getElementById('ss-search-input');
            if (input) input.value = 'LAMDice :)';
        },
        cleanup: function() {
            var input = document.getElementById('ss-search-input');
            if (input) input.value = '';
            _restoreFakeServerSection();
        }
    },
    {
        target: '#ss-demo-card',
        title: '서버 가입하기',
        content: '검색 결과에서 서버를 클릭하면 가입할 수 있어요.',
        position: 'bottom',
        beforeShow: _insertDemoServerCard,
        cleanup: _removeDemoServerCard
    },
    {
        target: '#ss-demo-pw-box',
        title: '참여코드 입력',
        content: '비공개 서버는 가입할 때 참여코드를 한 번만 입력하면 돼요. 이후에는 코드 없이 바로 입장됩니다.',
        position: 'bottom',
        beforeShow: _insertDemoPwModal,
        cleanup: _removeDemoPwModal
    },
    {
        target: '#ss-demo-pending-card',
        title: '승인 대기',
        content: '가입 신청 후에는 이렇게 "승인 대기 중" 상태가 됩니다. 서버장이 승인해주면 입장할 수 있어요.',
        position: 'bottom',
        beforeShow: _insertDemoPendingCard,
        cleanup: _removeDemoPendingCard
    },
    {
        target: '#ss-demo-approved-card',
        title: '승인 완료!',
        content: '서버장이 승인하면 바로 입장할 수 있어요. 클릭 한 번이면 게임 시작!',
        position: 'bottom',
        beforeShow: _insertDemoApprovedCard,
        cleanup: _removeDemoApprovedCard
    },
    {
        target: '.ss-create-btn',
        title: '새 서버 만들기',
        content: '나만의 서버를 만들어 친구들과 함께 즐겨보세요!',
        position: 'top'
    }
];

const ServerSelectModule = (function () {
    let _socket = null;
    let _onSelect = null;
    let _overlay = null;
    let _onBack = null;
    let _allServers = [];
    let _currentServer = null;
    let _membersInterval = null;
    let _isJoining = false;
    let _joiningTimeout = null;
    let _freeRoomCount = 0;
    let _freeSubTimer = null;
    let _freeSubTexts = null; // API 로딩 캐시

    function _buildFreeSubTexts() {
        const base = _freeSubTexts && _freeSubTexts.length ? _freeSubTexts : ['회원가입 없이 바로 시작'];
        if (_freeRoomCount <= 0) return base;
        return [...base, `현재 방 ${_freeRoomCount}개`];
    }

    function _startFreeSubRoller() {
        if (_freeSubTimer) { clearInterval(_freeSubTimer); _freeSubTimer = null; }
        const el = document.getElementById('ss-free-sub-text');
        if (!el) return;

        const _run = () => {
            let idx = 0;
            const outFx = ['sl','sr','su','sd','fade'];
            const inFx  = ['sl','sr','su','sd','fade','rise','drop'];
            const roll = () => {
                // 매번 최신 _freeRoomCount 반영
                const texts = _buildFreeSubTexts();
                if (texts.length <= 1) { el.textContent = texts[0] || '회원가입 없이 바로 시작'; return; }
                idx = (idx + 1) % texts.length;
                const out = outFx[Math.floor(Math.random() * outFx.length)];
                const inF = inFx[Math.floor(Math.random() * inFx.length)];
                el.className = 'ss-sub-out-' + out;
                setTimeout(() => {
                    el.textContent = texts[idx];
                    el.className = 'ss-sub-wait-' + inF;
                    requestAnimationFrame(() => requestAnimationFrame(() => { el.className = ''; }));
                }, 600);
            };
            if (_freeSubTimer) clearInterval(_freeSubTimer);
            _freeSubTimer = setInterval(roll, 4000);
        };

        // 캐시 있으면 바로, 없으면 API 로딩 후 시작
        if (_freeSubTexts !== null) {
            _run();
        } else {
            fetch('/api/taglines?type=free_sub')
                .then(r => r.json())
                .then(data => { _freeSubTexts = Array.isArray(data) && data.length ? data : ['회원가입 없이 바로 시작']; })
                .catch(() => { _freeSubTexts = ['회원가입 없이 바로 시작']; })
                .finally(() => _run());
        }
    }

    function _stopFreeSubRoller() {
        if (_freeSubTimer) { clearInterval(_freeSubTimer); _freeSubTimer = null; }
        const el = document.getElementById('ss-free-sub-text');
        if (el) { el.className = ''; el.textContent = '회원가입 없이 바로 시작'; }
    }

    function init(socket, onSelect, onBack) {
        _socket = socket;
        _onSelect = onSelect;
        _onBack = onBack || null;

        // 모달 CSS를 head에 주입
        if (!document.getElementById('ss-modal-styles')) {
            const style = document.createElement('style');
            style.id = 'ss-modal-styles';
            style.textContent = MODAL_CSS;
            document.head.appendChild(style);
        }

        // 소켓 이벤트
        _socket.on('serversList', (servers, extra) => {
            _allServers = servers || [];
            renderServerList(_allServers);
            if (extra && typeof extra.freeRoomCount === 'number') {
                _freeRoomCount = extra.freeRoomCount;
                _startFreeSubRoller();
            }
        });

        _socket.on('serversUpdated', () => {
            _emitGetServers();
        });

        _socket.on('serverCreated', (data) => {
            closeCreateModal();
            _selectServer(data.id, data.name);
        });

        _socket.on('serverJoined', (data) => {
            _clearJoining();
            _showToast(`${data.name} 입장!`);
            hide();
            _currentServer = { id: data.id, name: data.name, hostName: data.hostName };
            // 재방문 시 랜딩 페이지 건너뛰기용
            try { localStorage.setItem('lamdice_lastServer', JSON.stringify({ serverId: data.id, serverName: data.name, hostName: data.hostName })); } catch(e) {}
            PageHistoryManager.pushPage('lobby');
            setTimeout(() => {
                if (_onSelect) _onSelect({ serverId: data.id, serverName: data.name, hostName: data.hostName });
            }, 220);
            // 대기 멤버가 있으면 빨간점 표시 (약간 딜레이 - DOM 렌더링 대기)
            if (data.pendingCount > 0) {
                setTimeout(() => _showMembersDot(), SS_MEMBERS_DOT_DELAY);
            }
        });

        _socket.on('serverJoinRequested', () => {
            _clearJoining();
            _showToast('참여 신청이 완료되었습니다. 호스트의 승인을 기다려주세요.');
        });

        _socket.on('serverError', (msg) => {
            _clearJoining();
            _showErrorModal(msg);
            const createErr = document.getElementById('ss-create-error');
            if (createErr) { createErr.textContent = msg; createErr.style.display = 'block'; }
        });

        _socket.on('serverApproved', (data) => {
            if (typeof showCustomAlert === 'function') {
                showCustomAlert(`"${data.serverName}" 서버 입장이 승인되었습니다!`, 'success');
            } else {
                alert(`"${data.serverName}" 서버 입장이 승인되었습니다!`);
            }
        });

        _socket.on('serverRejected', (data) => {
            if (typeof showCustomAlert === 'function') {
                showCustomAlert(`"${data.serverName}" 서버 입장이 거절되었습니다.`, 'error');
            } else {
                alert(`"${data.serverName}" 서버 입장이 거절되었습니다.`);
            }
        });

        _socket.on('serverKicked', (data) => {
            if (typeof showCustomAlert === 'function') {
                showCustomAlert(`"${data.serverName}" 서버에서 강퇴되었습니다.`, 'error');
            } else {
                alert(`"${data.serverName}" 서버에서 강퇴되었습니다.`);
            }
            show();
        });

        // 멤버 변경 알림 → 참여신청 시 멤버 버튼에 빨간점
        _socket.on('memberUpdated', (data) => {
            if (data.type === 'joinRequest') {
                _showMembersDot();
            }
        });

        // 세션 복원 재동기화 — 재로그인 없이도 게임별 이름 키 드리프트 자동 교정 (1회)
        let _authRestore = null;
        try {
            _authRestore = JSON.parse(localStorage.getItem('userAuth') || 'null');
        } catch (e) {}
        if (_authRestore && _authRestore.name) {
            _saveName(_authRestore.name);
        }

        // 토큰 만료 감지 — 만료(auth 거부)면 AuthToken.renew(js/shared/auth-token-shared.js)로 자동
        // 연장을 1회 시도하고, 그래도 안 되면(유예 기간 초과) 로그아웃 + 재로그인 안내.
        // token 없는 구세대 userAuth 는 같은 경로로 로그아웃 + 재로그인 안내 — 이름만으로 토큰을 받던 길을
        // 2026-10-09 닫았다(데구리 스킨 계정 귀속). PIN 으로 한 번 다시 로그인하면 토큰이 생긴다.
        // 콜백 성공/무응답이면 아무것도 하지 않는다 (오탐 로그아웃 방지).
        const _expireLogin = () => {
            localStorage.removeItem('userAuth'); // 로그아웃 처리 (이름 키는 유지)
            const expiredInput = document.getElementById('globalUserNameInput');
            if (expiredInput) expiredInput.readOnly = false; // 로그인 잠금 해제 (logout()과 대칭)
            _updateLoginBtn(null);
            _showToast('로그인이 만료되었어요. 다시 로그인해주세요.');
            showLoginModal();
        };
        const _validateToken = (token, allowRenew) => {
            _socket.emit('socket:authenticate', { token }, function (res) {
                if (!(res && res.ok === false && res.reason === 'auth')) return;
                if (allowRenew && window.AuthToken) {
                    window.AuthToken.renew((newToken) => { if (newToken) _validateToken(newToken, false); else _expireLogin(); });
                } else {
                    _expireLogin();
                }
            });
        };
        if (_authRestore && _authRestore.token) {
            _validateToken(_authRestore.token, true);
        } else if (_authRestore && _authRestore.name) {
            _expireLogin();
        }
    }

    // ─── CSS ───

    const MAIN_CSS = `
        #serverSelectOverlay {
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: var(--brand-gradient);
            z-index: 10000; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px;
        }
        [data-theme="dark"] #serverSelectOverlay {
            background: var(--dark-ground-dice);
        }
        @keyframes ssFadeIn { from { opacity: 0; } to { opacity: 1; } }
        @keyframes ssSlideUp { from { transform: translateY(20px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
        #ss-free-sub-text { display: inline-block; transition: opacity 0.6s ease, transform 0.6s ease; transform-origin: center; }
        #ss-free-sub-text.ss-sub-out-sl { opacity: 0; transform: translateX(-20px); }
        #ss-free-sub-text.ss-sub-out-sr { opacity: 0; transform: translateX(20px); }
        #ss-free-sub-text.ss-sub-out-su { opacity: 0; transform: translateY(-16px); }
        #ss-free-sub-text.ss-sub-out-sd { opacity: 0; transform: translateY(16px); }
        #ss-free-sub-text.ss-sub-out-fade { opacity: 0; }
        #ss-free-sub-text.ss-sub-wait-sl { opacity: 0; transform: translateX(20px); }
        #ss-free-sub-text.ss-sub-wait-sr { opacity: 0; transform: translateX(-20px); }
        #ss-free-sub-text.ss-sub-wait-su { opacity: 0; transform: translateY(16px); }
        #ss-free-sub-text.ss-sub-wait-sd { opacity: 0; transform: translateY(-16px); }
        #ss-free-sub-text.ss-sub-wait-fade { opacity: 0; }
        #ss-free-sub-text.ss-sub-wait-rise { opacity: 0; transform: translateY(16px) scale(0.95); }
        #ss-free-sub-text.ss-sub-wait-drop { opacity: 0; transform: translateY(-16px) scale(0.95); }
        @keyframes ssShake {
            0%, 100% { transform: translateX(0); }
            25% { transform: translateX(-6px); }
            75% { transform: translateX(6px); }
        }

        /* ── 상단 바 ── */
        .ss-top-bar { display: flex; align-items: center; gap: 8px; }
        .ss-login-btn {
            padding: 8px 20px; border: none; border-radius: 16px;
            background: rgba(var(--highlight-rgb),0.2); cursor: pointer;
            font-size: 0.85em; color: var(--text-on-accent); font-weight: 500; transition: background 0.2s;
            white-space: nowrap;
        }
        .ss-login-btn:hover { background: rgba(var(--highlight-rgb),0.3); }
        .ss-logout-btn {
            padding: 4px 10px; border: none; border-radius: 12px;
            background: transparent; cursor: pointer;
            font-size: 0.75em; color: rgba(var(--highlight-rgb),0.6); transition: color 0.2s;
        }
        .ss-logout-btn:hover { color: rgba(var(--highlight-rgb),0.9); }

        /* ── 컨테이너 ── */
        .ss-container {
            background: var(--bg-white); border-radius: 24px; padding: 36px 32px; max-width: 440px; width: 90%;
            max-height: 85vh; overflow-y: auto; box-shadow: 0 20px 60px rgba(var(--shadow-rgb),0.3);
            animation: ssSlideUp 0.4s ease;
        }

        /* ── 헤더 ── */
        .ss-header { text-align: center; margin-bottom: 20px; position: relative; }
        .ss-header h1 { font-size: 1.6em; color: var(--text-primary); margin: 0 0 6px 0; }
        .ss-tutorial-help-btn {
            position: absolute; top: 0; right: 0;
            width: 28px; height: 28px; border-radius: 50%;
            /* 호스트 페이지(/game)의 전역 button 규칙이 샌다 — padding 12px 30px 과 모바일 최소 44px 때문에 타원으로 늘어나 제목과 겹쳤다 (C-42) */
            padding: 0; min-width: 0; min-height: 0;
            background: linear-gradient(135deg, var(--link-brand-light), var(--heading-brand));
            color: var(--text-on-accent); border: 2px solid rgba(var(--highlight-rgb),0.6);
            cursor: pointer; font-size: 0.85rem; font-weight: bold;
            box-shadow: 0 2px 8px rgba(var(--help-glow-rgb),0.4), inset 0 1px 0 rgba(var(--highlight-rgb),0.3);
            transition: transform 0.2s, box-shadow 0.2s;
            line-height: 1;
        }
        .ss-tutorial-help-btn:hover {
            transform: scale(1.12);
            box-shadow: 0 4px 14px rgba(var(--help-glow-rgb),0.5), inset 0 1px 0 rgba(var(--highlight-rgb),0.3);
        }
        /* 다크에서는 그라디언트(--link-brand-light → --heading-brand)가 밝은 연보라가 되므로 글자를 어둡게 */
        [data-theme="dark"] .ss-tutorial-help-btn { color: var(--text-on-light); }
        [data-theme="dark"] .ss-tutorial-help-btn:not(.ss-help-attention) { box-shadow: 0 1px 3px rgba(var(--shadow-rgb),0.4); }   /* 보라 발광이 어두운 바탕에서 번쩍인다 */
        .ss-tutorial-help-btn.ss-help-attention {
            animation: ssHelpPulse 2s ease-in-out infinite;
        }
        @keyframes ssHelpPulse {
            0%, 100% { transform: scale(1); box-shadow: 0 2px 8px rgba(var(--help-glow-rgb),0.4); }
            50% { transform: scale(1.25); box-shadow: 0 0 16px rgba(var(--help-glow-rgb),0.7), 0 0 32px rgba(var(--help-glow-rgb),0.3); }
        }
        /* ── 자유 플레이 버튼 ── */
        .ss-free-btn {
            width: 100%; padding: 14px 16px; border: 2px solid rgba(var(--dice-500-rgb),0.3); border-radius: 14px;
            background: var(--ss-free-bg); cursor: pointer; font-size: 1.05em; color: var(--ss-free-text);
            font-weight: 600; transition: all 0.3s; margin-bottom: 20px; text-align: center;
            box-shadow: 0 2px 8px rgba(var(--dice-500-rgb),0.15);
            position: relative;
        }
        .ss-free-btn::after {
            content: ''; position: absolute; width: 6px; height: 6px;
            border-radius: 50%; background: var(--fill-brand);
            box-shadow: 0 0 8px 2px rgba(var(--dice-500-rgb),0.6);
            offset-path: inset(-1px round 14px);
            offset-anchor: center;
            offset-rotate: 0deg;
            opacity: 0;
            animation: ssBorderRun 8s linear infinite;
        }
        @keyframes ssBorderRun {
            0% { offset-distance: 40%; opacity: 0; }
            5% { offset-distance: 40%; opacity: 1; }
            50% { offset-distance: 140%; opacity: 1; }
            55% { offset-distance: 140%; opacity: 0; }
            100% { offset-distance: 140%; opacity: 0; }
        }
        .ss-free-btn:hover { background: var(--ss-free-bg-hover); box-shadow: 0 3px 12px rgba(var(--dice-500-rgb),0.25); }

        /* ── 구분선 ── */
        .ss-divider { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; color: var(--ss-divider-text); font-size: 0.85em; }
        .ss-divider::before, .ss-divider::after { content: ''; flex: 1; height: 1px; background: var(--gray-100); }


        /* ── 로그인 필요 안내 ── */
        .ss-login-prompt {
            text-align: center; padding: 36px 20px;
            background: var(--bg-primary); border-radius: 14px;
            border: 1px solid var(--gray-100);
        }
        .ss-login-prompt-icon { font-size: 2.5em; margin-bottom: 12px; }
        .ss-login-prompt h3 { color: var(--text-primary); margin: 0 0 8px 0; font-size: 1.05em; }
        .ss-login-prompt p { color: var(--text-muted); font-size: 0.9em; margin: 0 0 20px 0; }
        .ss-login-prompt-actions {
            display: flex; gap: 8px; justify-content: center; flex-wrap: wrap;
        }
        .ss-login-prompt-btn {
            width: auto; min-width: 110px;
            padding: 12px 24px; border: none; border-radius: 10px;
            background: var(--fill-brand); color: var(--text-on-accent); font-size: 0.95em;
            font-weight: 600; cursor: pointer; transition: all 0.2s;
        }
        .ss-login-prompt-btn:hover { background: var(--ss-login-hover-bg); }

        /* ── 서버 섹션 ── */
        .ss-section-title { font-size: 0.9em; font-weight: 600; color: var(--text-secondary); margin-bottom: 12px; }
        .ss-search-wrap { display: flex; gap: 8px; margin-bottom: 12px; }
        .ss-search-wrap input {
            flex: 1; min-width: 0; padding: 10px 14px 10px 36px; border: 2px solid var(--gray-100); border-radius: 12px;
            font-size: 14px; box-sizing: border-box; transition: border-color 0.2s;
            background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='%23999' viewBox='0 0 16 16'%3E%3Cpath d='M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85zm-5.242.156a5 5 0 1 1 0-10 5 5 0 0 1 0 10z'/%3E%3C/svg%3E") 12px center no-repeat;
        }
        .ss-search-wrap input:focus { border-color: var(--brand-primary); outline: none; }
        .ss-search-btn {
            padding: 6px 10px; border: 1px solid var(--border-light); border-radius: 8px;
            background: var(--bg-white); color: var(--text-muted); font-size: 11px;
            cursor: pointer; transition: all 0.2s; white-space: nowrap;
            flex-shrink: 0; line-height: 1; min-width: 0; max-width: 50px;
        }
        .ss-search-btn:hover { background: var(--gray-100); color: var(--text-secondary); }

        .ss-server-list { display: flex; flex-direction: column; gap: 10px; max-height: 260px; overflow-y: auto; margin-bottom: 20px; }
        .ss-server-card {
            display: flex; align-items: center; padding: 14px 16px; border-radius: 14px;
            border: 2px solid var(--gray-100); cursor: pointer; transition: all 0.2s; background: var(--bg-white);
        }
        .ss-server-card:hover { border-color: var(--brand-primary); transform: translateY(-1px); box-shadow: 0 4px 12px rgba(var(--dice-500-rgb),0.15); }
        .ss-server-icon {
            width: 44px; height: 44px; border-radius: 12px; display: flex; align-items: center;
            justify-content: center; font-size: 1.4em; margin-right: 14px; flex-shrink: 0;
        }
        /* 머리글자 색은 라이트 바탕용 고정 팔레트(인라인) — 다크 카드 위에서는 밝혀서 읽히게 */
        [data-theme="dark"] .ss-server-icon { filter: brightness(1.4); }
        .ss-server-info { flex: 1; min-width: 0; }
        .ss-server-name { font-weight: 600; color: var(--text-primary); font-size: 1em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .ss-server-meta { font-size: 0.8em; color: var(--text-muted); margin-top: 2px; }
        .ss-server-badge { font-size: 0.75em; padding: 2px 8px; border-radius: 8px; background: var(--gray-100); color: var(--ss-badge-text); margin-left: 8px; }
        .ss-server-badge.private { background: var(--yellow-100); color: var(--yellow-900); }
        .ss-server-badge.pending { background: var(--fill-danger); color: var(--text-on-accent); animation: ssPulse 1.5s ease-in-out infinite; }
        .ss-server-badge.waiting { background: var(--ss-badge-waiting-bg); color: var(--text-on-accent); }
        .ss-card-pending { opacity: 0.7; border-style: dashed; }

        .ss-create-btn {
            width: 100%; padding: 14px; border: none; border-radius: 14px;
            background: var(--brand-gradient);
            color: var(--text-on-accent); font-size: 1em; font-weight: 600; cursor: pointer;
            transition: all 0.2s; box-shadow: 0 4px 15px rgba(var(--dice-500-rgb),0.3);
        }
        .ss-create-btn:hover { transform: translateY(-1px); box-shadow: 0 6px 20px rgba(var(--dice-500-rgb),0.4); }

        .ss-manage-btn {
            width: 100%; padding: 12px; border: 2px solid var(--brand-primary); border-radius: 14px;
            background: var(--bg-white); color: var(--brand-primary); font-size: 0.95em; font-weight: 600;
            cursor: pointer; transition: all 0.2s; margin-top: 8px;
        }
        .ss-manage-btn:hover { background: var(--ss-manage-hover-bg); }

        .ss-empty { text-align: center; padding: 30px; color: var(--ss-empty-text, var(--gray-300)); font-size: 0.95em; }
        .ss-loading { text-align: center; padding: 30px; color: var(--text-muted); }
        .ss-error { color: var(--red-500); font-size: 0.85em; margin-top: 8px; display: none; text-align: center; }
    `;

    const MODAL_CSS = `
        /* 가입 확인 창의 취소 버튼은 글자색을 따로 주지 않는다 — 다크에서만 고정 (라이트는 호스트 페이지 상속 그대로) */
        .ss-members-modal, .ss-myserver-modal, .ss-error-modal, .ss-joining-overlay, .ss-pw-modal, .ss-name-modal {
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(var(--shadow-rgb),0.5); z-index: 10001; display: flex;
            align-items: center; justify-content: center;
        }
        .ss-joining-overlay { background: rgba(var(--shadow-rgb),0.6); z-index: 10002; flex-direction: column; gap: 16px; }
        .ss-error-modal { z-index: 10003; }

        .ss-members-box, .ss-myserver-box {
            background: var(--bg-white); border-radius: 20px; padding: 28px; width: 400px;
            max-width: 90%; max-height: 80vh; box-shadow: 0 10px 40px rgba(var(--shadow-rgb),0.2);
            display: flex; flex-direction: column;
        }
        .ss-members-box h3, .ss-myserver-box h3 { margin: 0 0 16px 0; color: var(--text-primary); text-align: center; }
        .ss-members-list, .ss-myserver-list { flex: 1; overflow-y: auto; max-height: 400px; }
        .ss-member-item {
            display: flex; align-items: center; padding: 10px 12px; border-radius: 10px;
            margin-bottom: 6px; background: var(--bg-primary); gap: 10px;
        }
        .ss-member-dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
        .ss-member-dot.online { background: var(--green-500); }
        .ss-member-dot.offline { background: var(--gray-300); }
        .ss-member-name { flex: 1; font-size: 0.95em; color: var(--text-primary); }
        .ss-member-name .host-badge {
            font-size: 0.75em; background: var(--fill-brand); color: var(--text-on-accent); padding: 1px 6px;
            border-radius: 6px; margin-left: 6px;
        }
        .ss-member-name .pending-badge {
            font-size: 0.75em; background: var(--yellow-500); color: var(--text-on-light); padding: 1px 6px;
            border-radius: 6px; margin-left: 6px;
        }
        .ss-member-actions { display: flex; gap: 4px; }
        .ss-member-actions button {
            padding: 4px 10px; border: none; border-radius: 6px; font-size: 0.8em;
            cursor: pointer; transition: opacity 0.2s;
        }
        .ss-member-actions button:hover { opacity: 0.8; }
        .ss-btn-approve { background: var(--fill-success); color: var(--text-on-accent); }
        .ss-btn-reject { background: var(--fill-danger); color: var(--text-on-accent); }
        .ss-btn-kick { background: var(--fill-danger-soft); color: var(--text-on-accent); }
        .ss-members-close, .ss-myserver-close {
            margin-top: 14px; padding: 12px; border: none; border-radius: 10px;
            background: var(--gray-100); color: var(--text-tertiary); font-size: 0.95em; cursor: pointer; width: 100%;
        }

        .ss-error-box {
            background: var(--bg-white); border-radius: 20px; padding: 30px; width: 320px;
            box-shadow: 0 10px 40px rgba(var(--shadow-rgb),0.2); text-align: center;
        }
        .ss-error-box h3 { margin: 0 0 12px 0; color: var(--red-500); }
        .ss-error-box p { color: var(--text-secondary); font-size: 0.95em; margin: 0 0 20px 0; }
        .ss-error-box button {
            padding: 12px 40px; border: none; border-radius: 10px;
            background: var(--fill-brand); color: var(--text-on-accent); font-size: 0.95em; cursor: pointer;
        }

        .ss-pw-box, .ss-name-box {
            background: var(--bg-white); border-radius: 20px; padding: 30px; width: 340px;
            box-shadow: 0 10px 40px rgba(var(--shadow-rgb),0.2); text-align: center;
        }
        .ss-pw-box h3, .ss-name-box h3 { margin: 0 0 16px 0; color: var(--text-primary); }
        .ss-pw-box input, .ss-name-box input {
            width: 100%; padding: 12px; border: 2px solid var(--border-light); border-radius: 10px;
            font-size: 16px; text-align: center; box-sizing: border-box; margin-bottom: 12px;
        }
        .ss-pw-box input:focus, .ss-name-box input:focus { border-color: var(--brand-primary); outline: none; }
        .ss-pw-btns, .ss-name-btns { display: flex; gap: 10px; }
        .ss-pw-btns button, .ss-name-btns button {
            flex: 1; padding: 12px; border: none; border-radius: 10px;
            font-size: 0.95em; cursor: pointer;
        }
        .ss-pw-cancel, .ss-name-cancel { background: var(--gray-100); color: var(--text-tertiary); }
        .ss-pw-confirm, .ss-name-confirm { background: var(--fill-brand); color: var(--text-on-accent); }

        .ss-spinner {
            width: 40px; height: 40px; border: 4px solid rgba(var(--highlight-rgb),0.3);
            border-top-color: rgb(var(--highlight-rgb)); border-radius: 50%;
            animation: ssSpin 0.8s linear infinite;
        }
        @keyframes ssSpin { to { transform: rotate(360deg); } }
        .ss-joining-text { color: var(--text-on-accent); font-size: 1em; }
        .ss-joining-cancel {
            margin-top: 8px; padding: 8px 24px; border: 1px solid rgba(var(--highlight-rgb),0.4);
            border-radius: 10px; background: transparent; color: rgba(var(--highlight-rgb),0.8);
            font-size: 0.85em; cursor: pointer;
        }
        .ss-joining-cancel:hover { background: rgba(var(--highlight-rgb),0.1); }

        .ss-myserver-item {
            padding: 12px; border-radius: 12px; margin-bottom: 8px;
            background: var(--bg-primary); border: 1px solid var(--gray-100);
        }
        .ss-myserver-item-header {
            display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px;
        }
        .ss-myserver-item-name { font-weight: 600; color: var(--text-primary); font-size: 0.95em; }
        .ss-myserver-item-meta { font-size: 0.8em; color: var(--text-muted); }
        .ss-myserver-item-actions { display: flex; gap: 6px; margin-top: 8px; }
        .ss-myserver-item-actions button {
            padding: 6px 12px; border: none; border-radius: 8px;
            font-size: 0.8em; cursor: pointer; transition: opacity 0.2s;
        }
        .ss-myserver-item-actions button:hover { opacity: 0.8; }
        .ss-btn-members { background: var(--fill-brand); color: var(--text-on-accent); position: relative; }
        .ss-btn-delete { background: var(--fill-danger); color: var(--text-on-accent); }
        .ss-pending-dot {
            display: inline-block; width: 8px; height: 8px; background: var(--fill-danger);
            border-radius: 50%; margin-left: 4px; vertical-align: middle;
            animation: ssPulse 1.5s ease-in-out infinite;
        }
        @keyframes ssPulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }

        /* 서버 생성 모달 */
        .ss-create-modal {
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(var(--shadow-rgb),0.5); z-index: 10001; display: flex;
            align-items: center; justify-content: center;
        }
        .ss-create-box {
            background: var(--bg-white); border-radius: 20px; padding: 30px; width: 380px;
            max-width: 90%; box-shadow: 0 10px 40px rgba(var(--shadow-rgb),0.2);
        }
        .ss-create-box h3 { margin: 0 0 20px 0; color: var(--text-primary); text-align: center; }
        .ss-input-group { margin-bottom: 14px; }
        .ss-input-group label { display: block; font-size: 0.85em; color: var(--text-secondary); margin-bottom: 4px; font-weight: 500; }
        .ss-input-group input, .ss-input-group textarea {
            width: 100%; padding: 10px 12px; border: 2px solid var(--gray-100); border-radius: 10px;
            font-size: 14px; box-sizing: border-box; transition: border-color 0.2s;
        }
        .ss-input-group input:focus, .ss-input-group textarea:focus { border-color: var(--brand-primary); outline: none; }
        .ss-input-group textarea { resize: none; height: 60px; }
    `;

    // ─── show() ───

    function show() {
        if (_overlay) { _overlay.remove(); }
        _currentServer = null;
        document.body.style.overflow = 'hidden';

        const savedName = _getUserName() || '';
        const loggedIn = _isLoggedIn();

        _overlay = document.createElement('div');
        _overlay.id = 'serverSelectOverlay';
        _overlay.innerHTML = `
            <style>${MAIN_CSS}</style>

            <div class="ss-top-bar">
                ${loggedIn
                    ? `<button class="ss-login-btn logged-in" id="ss-login-btn" onclick="ServerSelectModule.showLoginModal()"><i class="ui ui-person"></i> ${escapeStr(savedName)}</button>
                       <button class="ss-logout-btn" id="ss-logout-btn" onclick="ServerSelectModule.logout()">로그아웃</button>`
                    : `<button class="ss-login-btn" id="ss-login-btn" onclick="ServerSelectModule.showLoginModal()"><i class="ui ui-key"></i> 로그인</button>
                       <button class="ss-logout-btn" id="ss-register-top-btn" onclick="ServerSelectModule.showRegisterModal()">회원가입</button>`
                }
                <span id="ss-theme-switcher"></span>
            </div>

            <div class="ss-container">
                <div class="ss-header">
                    <h1><i class="ui ui-gamepad"></i> LAMDice</h1>
                    <button class="ss-tutorial-help-btn" id="ss-tutorial-btn" title="사용법 보기" onclick="ServerSelectModule._startTutorial()">?</button>
                    <div class="ss-tagline">
                        <span class="ss-tag-in" id="ss-tagline-text">오늘 커피는 누가 쏠까?</span>
                    </div>
                </div>

                <button class="ss-free-btn" onclick="ServerSelectModule.selectFree()">
                    <i class="ui ui-dice"></i> 바로 플레이
                    <div style="font-size:0.65em;font-weight:400;margin-top:4px;opacity:0.7;overflow:hidden;height:1.3em;position:relative;"><span id="ss-free-sub-text" style="display:inline-block;transition:opacity 0.6s ease,transform 0.6s ease;transform-origin:center;">회원가입 없이 바로 시작</span></div>
                </button>

                <div class="ss-divider">또는 서버 참여</div>

                <div id="ss-server-section">
                    ${loggedIn ? _serverSectionHTML() : _loginPromptHTML()}
                </div>
            </div>

            <div style="text-align:center;padding:16px 0 20px;font-size:0.8em;color:rgba(var(--highlight-rgb),0.5);">
                <p style="margin:0 0 6px;">Copyright &copy; 2026 LAMDice. All rights reserved.</p>
                <a href="game-guides.html" style="color:rgba(var(--highlight-rgb),0.6);text-decoration:none;margin:0 6px;">게임 가이드</a> |
                <a href="about-us.html" style="color:rgba(var(--highlight-rgb),0.6);text-decoration:none;margin:0 6px;">사이트 소개</a> |
                <a href="privacy-policy.html" style="color:rgba(var(--highlight-rgb),0.6);text-decoration:none;margin:0 6px;">개인정보 처리방침</a> |
                <a href="terms-of-service.html" style="color:rgba(var(--highlight-rgb),0.6);text-decoration:none;margin:0 6px;">이용 약관</a> |
                <a href="disclaimer.html" style="color:rgba(var(--highlight-rgb),0.6);text-decoration:none;margin:0 6px;">면책 조항</a> |
                <a href="contact.html" style="color:rgba(var(--highlight-rgb),0.6);text-decoration:none;margin:0 6px;">문의하기</a> |
                <a href="statistics.html" style="color:rgba(var(--highlight-rgb),0.6);text-decoration:none;margin:0 6px;"><i class="ui ui-chart"></i> 통계</a>
                <p style="margin:8px 0 0;font-size:0.75em;opacity:0.5;">LAMDice는 실제 화폐가 사용되지 않는 무료 소셜 보드게임 서비스입니다.</p>
            </div>
        `;

        document.body.appendChild(_overlay);
        ThemeModule.mount(document.getElementById('ss-theme-switcher'));

        requestAnimationFrame(() => requestAnimationFrame(() => {
            document.documentElement.classList.remove('ss-loading');
            document.documentElement.style.opacity = '';
            document.body.style.visibility = '';
        }));
        if (typeof TaglineRoller !== 'undefined') TaglineRoller.start();
        _startFreeSubRoller();
        PageHistoryManager.replacePage('serverSelect');
        if (loggedIn) _emitGetServers();

        // 서버 방 링크에서 미로그인으로 넘어온 경우 — 로그인 모달을 바로 띄운다 (성공 시 doApiCall이 링크로 복귀).
        // 이미 로그인돼 있으면(다른 탭에서 로그인 등) 묵은 링크만 버린다.
        if (_hasReturnLink()) {
            if (loggedIn) {
                _takeReturnLink();
            } else {
                _showToast('서버 방 링크는 로그인이 필요해요. 계정이 없으면 회원가입 후 자동으로 이동해요.');
                _authModal({ title: UIIcons.tag('key') + ' 로그인하면 방으로 들어가요', confirmText: '로그인', apiUrl: '/api/auth/login' });
            }
        }

        // 튜토리얼 — 로그인: 서버 flags로 자동 시작, 비로그인: ? 버튼 애니메이션 유도
        if (typeof TutorialModule !== 'undefined') {
            if (loggedIn && _socket) {
                TutorialModule.setUser(_socket, savedName, function() {
                    TutorialModule.start('lobby', LOBBY_TUTORIAL_STEPS);
                });
            } else {
                // 비로그인: ? 버튼에 주목 애니메이션
                _startHelpBtnAnimation();
            }
        }
    }

    function _startHelpBtnAnimation() {
        var btn = document.getElementById('ss-tutorial-btn');
        if (!btn) return;
        if (!TutorialModule.shouldShow('lobby')) return;
        btn.classList.add('ss-help-attention');
        // 클릭하면 애니메이션 제거
        btn.addEventListener('click', function() {
            btn.classList.remove('ss-help-attention');
        }, { once: true });
    }

    function _serverSectionHTML() {
        return `
            <div class="ss-section-title">서버 목록</div>
            <div class="ss-search-wrap">
                <input type="text" id="ss-search-input" placeholder="서버 검색..." onkeydown="if(event.key==='Enter')ServerSelectModule.onSearch()" />
                <button class="ss-search-btn" onclick="ServerSelectModule.onSearch()">검색</button>
            </div>
            <div class="ss-server-list" id="ss-server-list">
                <div class="ss-loading">불러오는 중...</div>
            </div>
            <div class="ss-error" id="ss-error"></div>
            <button class="ss-create-btn" onclick="ServerSelectModule.showCreateModal()">+ 새 서버 만들기</button>
            <button class="ss-manage-btn" onclick="ServerSelectModule.showMyServersModal()">내 서버 관리</button>
        `;
    }

    function _loginPromptHTML() {
        return `
            <div class="ss-login-prompt" style="padding:16px 20px;">
                <p style="margin:0 0 10px;color:var(--text-muted);font-size:0.85em;">서버 참여는 로그인이 필요합니다</p>
                <div class="ss-login-prompt-actions">
                    <button class="ss-login-prompt-btn" onclick="ServerSelectModule.showLoginModal()">로그인</button>
                    <button class="ss-login-prompt-btn" onclick="ServerSelectModule.showRegisterModal()" style="background:var(--fill-success);">회원가입</button>
                </div>
            </div>
        `;
    }


    function hide() {
        _stopFreeSubRoller();
        document.body.style.overflow = '';
        if (_overlay) {
            _overlay.style.animation = 'ssFadeIn 0.2s ease reverse';
            setTimeout(() => { if (_overlay) _overlay.remove(); _overlay = null; }, 200);
        }
    }

    // ─── 이름(로그인) 관리 ───

    // 계정 이름 미러 — userName + 게임별 키(페이지 진입 프리필 계약).
    // 자유 별명 freeUserName은 여기서도 logout()에서도 절대 건드리지 않는다 (두 정체성 완전 분리).
    function _saveName(name) {
        if (!name) return;
        localStorage.setItem('userName', name);
        localStorage.setItem('diceUserName', name);
        localStorage.setItem('diceGameUserName', name);
        localStorage.setItem('horseRaceUserName', name);
        localStorage.setItem('rouletteUserName', name);
        localStorage.setItem('bridgeUserName', name);
        localStorage.setItem('ladderUserName', name);
        localStorage.setItem('spinArenaUserName', name);
        localStorage.setItem('pirateUserName', name);
        localStorage.setItem('deguriUserName', name);
        localStorage.setItem('balloonUserName', name);
        localStorage.setItem('artAuctionUserName', name);
        const globalInput = document.getElementById('globalUserNameInput');
        // 서버 모드에서만 계정 이름 대입 + 잠금. 자유 모드 입력란은 자유 별명이라 손대지 않는다
        // (세션 복원 시점엔 _currentServer가 아직 null — 서버 모드 잠금은 dice 페이지 IIFE가 맡는다).
        if (globalInput && _isLoggedIn() && _currentServer && _currentServer.id) {
            globalInput.value = name;
            globalInput.readOnly = true;
        }
        const nicknameInput = document.getElementById('nickname-input');
        if (nicknameInput) nicknameInput.value = name;
        const hostInput = document.getElementById('createRoomHostNameInput');
        if (hostInput) hostInput.value = name;
        _updateLoginBtn(name);
    }

    function _updateLoginBtn(name) {
        const btn = document.getElementById('ss-login-btn');
        if (!btn) return;
        const topBar = btn.parentElement;
        if (!topBar) return;

        const loggedIn = _isLoggedIn();

        if (loggedIn && name) {
            // 실제 로그인 상태: 이름 + 로그아웃
            btn.className = 'ss-login-btn logged-in';
            btn.innerHTML = UIIcons.tag('person') + ' ' + escapeStr(name);
        } else {
            // 비로그인 (자유 플레이 포함): 로그인 버튼
            btn.className = 'ss-login-btn';
            btn.innerHTML = UIIcons.tag('key') + ' 로그인';
        }

        const existingLogout = document.getElementById('ss-logout-btn');
        const existingRegister = document.getElementById('ss-register-top-btn');

        if (loggedIn && name) {
            if (existingRegister) existingRegister.remove();
            if (!existingLogout) {
                const lb = document.createElement('button');
                lb.className = 'ss-logout-btn';
                lb.id = 'ss-logout-btn';
                lb.textContent = '로그아웃';
                lb.onclick = () => ServerSelectModule.logout();
                topBar.appendChild(lb);
            }
        } else {
            if (existingLogout) existingLogout.remove();
            if (!existingRegister) {
                const rb = document.createElement('button');
                rb.className = 'ss-logout-btn';
                rb.id = 'ss-register-top-btn';
                rb.textContent = '회원가입';
                rb.onclick = () => ServerSelectModule.showRegisterModal();
                topBar.appendChild(rb);
            }
        }

        // 로그인 상태 변경 시 서버 섹션 업데이트
        _updateServerSection();
    }

    function _updateServerSection() {
        const section = document.getElementById('ss-server-section');
        if (!section) return;
        if (_isLoggedIn()) {
            section.innerHTML = _serverSectionHTML();
            _emitGetServers();
        } else {
            section.innerHTML = _loginPromptHTML();
        }
    }

    function logout() {
        localStorage.removeItem('userAuth');
        // _saveName이 쓰는 9키와 대칭으로 제거 (드리프트 잔존 방지). freeUserName은 자유 별명이라 유지
        localStorage.removeItem('userName');
        localStorage.removeItem('diceUserName');
        localStorage.removeItem('diceGameUserName');
        localStorage.removeItem('horseRaceUserName');
        localStorage.removeItem('rouletteUserName');
        localStorage.removeItem('bridgeUserName');
        localStorage.removeItem('ladderUserName');
        localStorage.removeItem('spinArenaUserName');
        localStorage.removeItem('pirateUserName');
        localStorage.removeItem('deguriUserName');
        localStorage.removeItem('balloonUserName');
        localStorage.removeItem('artAuctionUserName');
        const globalInput = document.getElementById('globalUserNameInput');
        if (globalInput) {
            globalInput.value = '';
            globalInput.readOnly = false; // 로그인 잠금 해제 — 자유 모드 입력 복원
        }
        const nicknameInput = document.getElementById('nickname-input');
        if (nicknameInput) nicknameInput.value = '';
        _updateLoginBtn(null);
        if (_socket) {
            _socket.emit('getRooms');
        }
    }

    function _authModal({ title, confirmText, apiUrl, onSuccess, isRegister }) {
        const confirmPinHTML = isRegister
            ? `<input type="password" id="ss-pin-confirm" placeholder="암호코드 확인" maxlength="6" inputmode="numeric" pattern="[0-9]*" style="margin-top:8px;" />`
            : '';
        const modal = document.createElement('div');
        modal.className = 'ss-pw-modal';
        modal.id = 'ss-login-modal';
        modal.innerHTML = `
            <div class="ss-pw-box">
                <h3>${title}</h3>
                <input type="text" id="ss-login-input" placeholder="이름" maxlength="20" />
                <input type="password" id="ss-pin-input" placeholder="암호코드 (4~6자리 숫자)" maxlength="6" inputmode="numeric" pattern="[0-9]*" style="margin-top:8px;" />
                ${confirmPinHTML}
                <p id="ss-login-error" style="color:var(--red-500);font-size:0.8em;margin:6px 0 0;display:none;"></p>
                <div class="ss-pw-btns">
                    <button class="ss-pw-cancel" onclick="document.getElementById('ss-login-modal').remove()">취소</button>
                    <button class="ss-pw-confirm" id="ss-login-confirm">${confirmText}</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        const nameInput = document.getElementById('ss-login-input');
        const pinInput = document.getElementById('ss-pin-input');
        const pinConfirm = document.getElementById('ss-pin-confirm');
        const errorEl = document.getElementById('ss-login-error');
        nameInput.focus();

        function showError(msg) {
            errorEl.textContent = msg;
            errorEl.style.display = 'block';
        }

        async function doApiCall(name, pin) {
            try {
                const res = await fetch(apiUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name, pin })
                });
                const result = await res.json();
                if (!res.ok) { showError(result.error); return; }
                if (result.adminToken) {
                    sessionStorage.setItem('adminToken', result.adminToken);
                    modal.remove();
                    window.location.href = '/admin';
                    return;
                }
                // result.token: socket 인증용 (지갑/상점). 로그인 응답에만 존재.
                var authData = Object.assign({}, result.user);
                if (result.token) authData.token = result.token;
                localStorage.setItem('userAuth', JSON.stringify(authData));
                modal.remove();
                // 서버 응답의 정규화 이름으로 저장 (입력값 표기 편차가 게임 키에 남지 않게)
                _saveName((result.user && result.user.name) || name);
                // 서버 방 링크에서 미로그인으로 넘어온 경우 — 로그인/가입 성공 즉시 그 링크로 복귀 (free.js가 저장)
                const returnLink = _takeReturnLink();
                if (returnLink) {
                    window.location.href = returnLink;
                    return;
                }
                _showToast(title.includes('회원') ? '회원가입 성공!' : '로그인 성공!');
                if (typeof TutorialModule !== 'undefined' && _socket) {
                    TutorialModule.setUser(_socket, name);
                }
                // 로그인 직후 socket 인증 (이미 연결돼 있으면 즉시, 지갑/상점 활성화)
                if (_socket && result.token && _socket.connected) {
                    _socket.emit('socket:authenticate', { token: result.token }, function () {});
                }
                if (_socket) {
                    _emitGetServers();
                    _socket.emit('getRooms');
                }
                if (onSuccess) onSuccess(name);
            } catch (e) {
                showError('서버 연결 실패');
            }
        }

        async function doSubmit() {
            const name = nameInput.value.trim();
            const pin = pinInput.value.trim();
            if (!name) { nameInput.style.borderColor = 'var(--red-500)'; return; }
            if (!/^\d{4,6}$/.test(pin)) { pinInput.style.borderColor = 'var(--red-500)'; showError('암호코드는 4~6자리 숫자'); return; }
            if (isRegister && pinConfirm) {
                const pinC = pinConfirm.value.trim();
                if (pin !== pinC) { pinConfirm.style.borderColor = 'var(--red-500)'; showError('암호코드가 일치하지 않습니다.'); return; }
                _showConfirm('비밀번호 찾기 기능이 없습니다.\n암호코드를 신중하게 확인해주세요.', () => doApiCall(name, pin));
                return;
            }
            doApiCall(name, pin);
        }

        if (isRegister && pinConfirm) {
            pinInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') pinConfirm.focus(); });
            pinConfirm.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSubmit(); });
        } else {
            pinInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSubmit(); });
        }
        nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') pinInput.focus(); });
        document.getElementById('ss-login-confirm').addEventListener('click', doSubmit);
        return modal;
    }

    function showLoginModal() {
        _authModal({ title: UIIcons.tag('key') + ' 로그인', confirmText: '로그인', apiUrl: '/api/auth/login' });
    }

    function showRegisterModal() {
        _authModal({ title: UIIcons.tag('memo') + ' 회원가입', confirmText: '가입하기', apiUrl: '/api/auth/register', isRegister: true });
    }

    function _isLoggedIn() {
        return !!localStorage.getItem('userAuth');
    }

    // 서버 방 링크 복귀 — js/free.js가 미로그인 진입 시 sessionStorage.lamdice_returnAfterLogin에 경로를 저장한다.
    // 같은 오리진 경로만 인정(`/`로 시작, `//` 제외). 읽는 즉시 지운다 (1회용).
    function _takeReturnLink() {
        let link = null;
        try {
            link = sessionStorage.getItem('lamdice_returnAfterLogin');
            sessionStorage.removeItem('lamdice_returnAfterLogin');
        } catch (e) {}
        if (!link || link.charAt(0) !== '/' || link.charAt(1) === '/') return null;
        return link;
    }

    function _hasReturnLink() {
        try { return !!sessionStorage.getItem('lamdice_returnAfterLogin'); } catch (e) { return false; }
    }

    function _requireName() {
        const name = _getUserName();
        if (name && _isLoggedIn()) return name;
        const btn = document.getElementById('ss-login-btn');
        if (btn) {
            btn.style.animation = 'ssShake 0.4s ease';
            setTimeout(() => { btn.style.animation = ''; }, 400);
        }
        return null;
    }

    function _requireNameThen(callback) {
        const name = _getUserName();
        if (name && _isLoggedIn()) { callback(name); return; }
        _authModal({
            title: UIIcons.tag('key') + ' 로그인이 필요합니다',
            confirmText: '로그인',
            apiUrl: '/api/auth/login',
            onSuccess: callback
        });
    }

    // ─── 검색 ───

    function onSearch() {
        renderServerList(_allServers);
    }

    function renderServerList(servers) {
        const listEl = document.getElementById('ss-server-list');
        if (!listEl) return;

        const searchInput = document.getElementById('ss-search-input');
        const query = searchInput ? searchInput.value.trim().toLowerCase() : '';

        let filtered = servers || [];
        if (query) {
            // 검색 시: 전체 서버에서 필터
            filtered = filtered.filter(s =>
                (s.name || '').toLowerCase().includes(query) ||
                (s.description || '').toLowerCase().includes(query) ||
                (s.host_name || '').toLowerCase().includes(query)
            );
        } else {
            // 기본: 가입한 서버 표시, 없으면 전체 서버 표시
            const myName = _getUserName();
            const myServers = filtered.filter(s => s.is_member || s.is_pending || s.host_name === myName);
            if (myServers.length > 0) {
                filtered = myServers;
            }
            // myServers가 비어있으면 filtered 유지 (전체 서버 표시)
        }

        if (filtered.length === 0) {
            listEl.innerHTML = query
                ? '<div class="ss-empty">검색 결과가 없어요</div>'
                : '<div class="ss-empty">참여 중인 서버가 없어요<br>가입한 서버·가입하고 싶은 서버를 검색해보세요.</div>';
            return;
        }

        const SS_AVATAR_COLORS = 6; // --ss-avatar-1-rgb ~ -6-rgb (css/theme.css)
        listEl.innerHTML = filtered.map((s, i) => {
            const color = 'var(--ss-avatar-' + (i % SS_AVATAR_COLORS + 1) + '-rgb)';
            const initial = s.name.charAt(0).toUpperCase();
            const privateBadge = s.is_private ? '<span class="ss-server-badge private"><i class="ui ui-lock"></i></span>' : '';
            const statusBadge = s.is_member ? '' : s.is_pending ? '<span class="ss-server-badge waiting">승인 대기 중</span>' : '<span class="ss-server-badge">참여 가능</span>';
            const pending = parseInt(s.pending_count, 10) || 0;
            const pendingBadge = pending > 0 ? `<span class="ss-server-badge pending">${pending}명 대기</span>` : '';
            const maskedHost = s.is_member ? escapeStr(s.host_name) : escapeStr(s.host_name.charAt(0)) + '**';
            return `
                <div class="ss-server-card${s.is_pending ? ' ss-card-pending' : ''}" onclick="ServerSelectModule.selectServer(${s.id}, '${escapeStr(s.name)}', ${!!s.is_private}, ${!!s.is_member}, ${!!s.is_pending})">
                    <div class="ss-server-icon" style="background: rgba(${color}, 0.082); color: rgb(${color});">${initial}</div>
                    <div class="ss-server-info">
                        <div class="ss-server-name">${escapeStr(s.name)} ${privateBadge}${statusBadge}${pendingBadge}</div>
                        <div class="ss-server-meta">${maskedHost} · ${s.member_count || 0}명${s.room_count > 0 ? ` · 방 ${s.room_count}개` : ''}</div>
                    </div>
                </div>
            `;
        }).join('');
    }

    // ─── 서버 선택/입장 ───

    function selectFree() {
        // 자유 모드 — /free 페이지로 이동해 별도 자유 로비로 진입한다.
        window.location.href = '/free';
    }

    function selectServer(id, name, isPrivate, isMember, isPending) {
        if (isPending) {
            _showToast('호스트의 승인을 기다리고 있습니다.');
            return;
        }
        if (isPrivate && !isMember) {
            showPasswordModal(id, name);
        } else {
            _selectServer(id, name);
        }
    }

    function _selectServer(id, name) {
        if (_isJoining) return;
        _requireNameThen((userName) => {
            _isJoining = true;
            _showJoiningOverlay(name);
            _socket.emit('joinServer', { serverId: id, userName });
            _joiningTimeout = setTimeout(() => {
                _clearJoining();
                _showErrorModal('서버 응답 시간이 초과되었습니다. 다시 시도해주세요.');
            }, SS_JOIN_TIMEOUT);
        });
    }

    function _showJoiningOverlay(serverName) {
        _removeJoiningOverlay();
        const ov = document.createElement('div');
        ov.className = 'ss-joining-overlay';
        ov.id = 'ss-joining-overlay';
        ov.innerHTML = `
            <div class="ss-spinner"></div>
            <div class="ss-joining-text">${escapeStr(serverName)} 입장 중...</div>
            <button class="ss-joining-cancel" onclick="ServerSelectModule.cancelJoining()">취소</button>
        `;
        document.body.appendChild(ov);
    }

    function _removeJoiningOverlay() {
        const ov = document.getElementById('ss-joining-overlay');
        if (ov) ov.remove();
    }

    function _clearJoining() {
        _isJoining = false;
        if (_joiningTimeout) { clearTimeout(_joiningTimeout); _joiningTimeout = null; }
        _removeJoiningOverlay();
    }

    function cancelJoining() {
        _clearJoining();
    }

    function _showErrorModal(msg) {
        const modal = document.createElement('div');
        modal.className = 'ss-error-modal';
        modal.innerHTML = `
            <div class="ss-error-box">
                <h3>입장 실패</h3>
                <p>${escapeStr(msg)}</p>
                <button onclick="this.closest('.ss-error-modal').remove()">확인</button>
            </div>
        `;
        document.body.appendChild(modal);
    }

    function showPasswordModal(serverId, serverName) {
        _requireNameThen((userName) => {
            const modal = document.createElement('div');
            modal.className = 'ss-pw-modal';
            modal.innerHTML = `
                <div class="ss-pw-box">
                    <h3><i class="ui ui-lock"></i> ${escapeStr(serverName)}</h3>
                    <input type="password" id="ss-pw-input" placeholder="참여코드 입력" maxlength="20" />
                    <div class="ss-error" id="ss-pw-error"></div>
                    <div class="ss-pw-btns">
                        <button class="ss-pw-cancel" onclick="this.closest('.ss-pw-modal').remove()">취소</button>
                        <button class="ss-pw-confirm" id="ss-pw-confirm">입장</button>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);

            const pwInput = document.getElementById('ss-pw-input');
            pwInput.focus();
            pwInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') confirmPw(); });
            document.getElementById('ss-pw-confirm').addEventListener('click', confirmPw);

            function confirmPw() {
                const password = pwInput.value;
                if (!password) return;
                if (_isJoining) return;
                modal.remove();
                _isJoining = true;
                _showJoiningOverlay(serverName);
                _socket.emit('joinServer', { serverId, userName, password });
                _joiningTimeout = setTimeout(() => {
                    _clearJoining();
                    _showErrorModal('서버 응답 시간이 초과되었습니다. 다시 시도해주세요.');
                }, SS_JOIN_TIMEOUT);
            }
        });
    }

    // ─── 서버 생성 ───

    function showCreateModal() {
        const modal = document.createElement('div');
        modal.className = 'ss-create-modal';
        modal.id = 'ss-create-modal';
        modal.innerHTML = `
            <div class="ss-create-box">
                <h3><i class="ui ui-home"></i> 새 서버 만들기</h3>
                <div class="ss-input-group">
                    <label>서버 이름 *</label>
                    <input type="text" id="ss-create-name" placeholder="2~20자, 한글/영문/숫자" maxlength="20" />
                </div>
                <div class="ss-input-group">
                    <label>설명</label>
                    <textarea id="ss-create-desc" placeholder="서버 설명 (선택, 100자 이내)" maxlength="100"></textarea>
                </div>
                <div class="ss-input-group">
                    <label>참여코드 (선택)</label>
                    <input type="text" id="ss-create-pw" placeholder="비워두면 공개 서버 (4~20자, 영문/숫자)" maxlength="20" />
                </div>
                <div class="ss-error" id="ss-create-error"></div>
                <div style="display:flex;gap:10px;margin-top:16px;">
                    <button class="ss-pw-cancel" style="flex:1;padding:12px;border:none;border-radius:12px;cursor:pointer;" onclick="ServerSelectModule.closeCreateModal()">취소</button>
                    <button class="ss-pw-confirm" style="flex:1;padding:12px;border:none;border-radius:12px;cursor:pointer;" onclick="ServerSelectModule.doCreate()">만들기</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        document.getElementById('ss-create-name').focus();

        // 서버를 만든 적이 없으면 항목별 가이드
        var myName = _getUserName();
        var hasOwned = _allServers.some(function(s) { return s.host_name === myName; });
        if (!hasOwned) {
            setTimeout(function() {
                if (typeof TutorialModule !== 'undefined') {
                    TutorialModule.start('createServer', CREATE_SERVER_TUTORIAL_STEPS, { force: true });
                }
            }, 300);
        }
    }

    function closeCreateModal() {
        const modal = document.getElementById('ss-create-modal');
        if (modal) modal.remove();
    }

    function doCreate() {
        const name = document.getElementById('ss-create-name').value.trim();
        const description = document.getElementById('ss-create-desc').value.trim();
        const password = document.getElementById('ss-create-pw').value.trim();
        const errEl = document.getElementById('ss-create-error');
        errEl.style.display = 'none';

        // 서버 이름 검증: 2~20자, 한글/영문/숫자/공백/-/_
        if (!name || name.length < 2 || name.length > 20) {
            errEl.textContent = '서버 이름은 2~20자로 입력하세요.';
            errEl.style.display = 'block';
            return;
        }
        if (!/^[가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9\s_-]+$/.test(name)) {
            errEl.textContent = '서버 이름에 특수문자를 사용할 수 없습니다.';
            errEl.style.display = 'block';
            return;
        }

        // 설명 검증: 0~100자
        if (description.length > 100) {
            errEl.textContent = '서버 설명은 100자 이내로 입력하세요.';
            errEl.style.display = 'block';
            return;
        }

        // 참여코드 검증: 선택사항, 입력 시 4~20자 영문/숫자만
        if (password) {
            if (password.length < 4 || password.length > 20) {
                errEl.textContent = '참여코드는 4~20자로 입력하세요.';
                errEl.style.display = 'block';
                return;
            }
            if (!/^[a-zA-Z0-9]+$/.test(password)) {
                errEl.textContent = '참여코드는 영문과 숫자만 사용할 수 있습니다.';
                errEl.style.display = 'block';
                return;
            }
        }

        const hostName = _getUserName();
        if (!hostName) {
            closeCreateModal();
            _requireNameThen((n) => {
                _socket.emit('createServer', { name, description, hostName: n, password: password || '' });
            });
            return;
        }

        _socket.emit('createServer', { name, description, hostName, password: password || '' });
    }

    // ─── 내 서버 관리 모달 ───

    function showMyServersModal() {
        const name = _requireName();
        if (!name) return;

        const modal = document.createElement('div');
        modal.className = 'ss-myserver-modal';
        modal.id = 'ss-myserver-modal';
        modal.innerHTML = `
            <div class="ss-myserver-box">
                <h3>내 서버 관리</h3>
                <div class="ss-myserver-list" id="ss-myserver-list">
                    <div class="ss-loading">불러오는 중...</div>
                </div>
                <button class="ss-myserver-close" onclick="ServerSelectModule.closeMyServersModal()">닫기</button>
            </div>
        `;
        document.body.appendChild(modal);
        _fetchMyServers();
    }

    function closeMyServersModal() {
        const modal = document.getElementById('ss-myserver-modal');
        if (modal) modal.remove();
    }

    async function _fetchMyServers() {
        const name = _getUserName();
        if (!name) return;
        try {
            const res = await fetch(`/api/my-servers?userName=${encodeURIComponent(name)}`);
            const servers = await res.json();
            _renderMyServers(servers);
        } catch (e) {}
    }

    function _renderMyServers(servers) {
        const listEl = document.getElementById('ss-myserver-list');
        if (!listEl) return;

        if (!servers || servers.length === 0) {
            listEl.innerHTML = '<div class="ss-empty">만든 서버가 없어요</div>';
            return;
        }

        listEl.innerHTML = servers.map(s => {
            const pending = parseInt(s.pending_count, 10) || 0;
            const pendingDot = pending > 0 ? `<span class="ss-pending-dot"></span>` : '';
            const pendingLabel = pending > 0 ? ` (${pending})` : '';
            return `
            <div class="ss-myserver-item" id="ss-ms-${s.id}">
                <div class="ss-myserver-item-header">
                    <span class="ss-myserver-item-name">${escapeStr(s.name)}</span>
                    <span class="ss-myserver-item-meta">${s.member_count || 0}명</span>
                </div>
                <div class="ss-myserver-item-actions">
                    <button class="ss-btn-members" onclick="ServerSelectModule.showServerMembersManage(${s.id}, '${escapeStr(s.name)}')">멤버 관리${pendingLabel}${pendingDot}</button>
                    <button class="ss-btn-delete" onclick="ServerSelectModule.deleteMyServer(${s.id}, '${escapeStr(s.name)}')">서버 삭제</button>
                </div>
            </div>`;
        }).join('');
    }

    function showServerMembersManage(serverId, serverName) {
        closeMyServersModal();
        const prevServer = _currentServer;
        const userName = _getUserName();
        _currentServer = { id: serverId, name: serverName, hostName: userName };
        showMembersModal();
        const checkClose = setInterval(() => {
            if (!document.getElementById('ss-members-modal')) {
                clearInterval(checkClose);
                _currentServer = prevServer;
                showMyServersModal();
            }
        }, 300);
    }

    async function deleteMyServer(serverId, serverName) {
        if (!confirm(`"${serverName}" 서버를 정말 삭제하시겠습니까?\n모든 멤버와 기록이 삭제됩니다.`)) return;
        const userName = _getUserName();
        try {
            const res = await fetch(`/api/my-servers/${serverId}`, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userName })
            });
            const result = await res.json();
            if (!res.ok) { _showToast(result.error || '삭제 실패'); return; }
            _showToast(`${serverName} 서버가 삭제되었습니다.`);
            const item = document.getElementById(`ss-ms-${serverId}`);
            if (item) item.remove();
            _emitGetServers();
            if (_socket) _socket.emit('getRooms');
        } catch (e) {
            _showToast('서버 삭제 실패');
        }
    }

    // ─── 멤버 관리 모달 ───

    function showMembersModal() {
        if (!_currentServer) return;
        _hideMembersDot();

        const modal = document.createElement('div');
        modal.className = 'ss-members-modal';
        modal.id = 'ss-members-modal';
        modal.innerHTML = `
            <div class="ss-members-box">
                <h3><i class="ui ui-people"></i> ${escapeStr(_currentServer.name)} 멤버</h3>
                <div class="ss-members-list" id="ss-members-list">
                    <div class="ss-loading">불러오는 중...</div>
                </div>
                <button class="ss-members-close" onclick="ServerSelectModule.closeMembersModal()">닫기</button>
            </div>
        `;
        document.body.appendChild(modal);

        _fetchMembers();
        _membersInterval = setInterval(_fetchMembers, SS_MEMBERS_REFRESH_INTERVAL);
    }

    function closeMembersModal() {
        if (_membersInterval) { clearInterval(_membersInterval); _membersInterval = null; }
        const modal = document.getElementById('ss-members-modal');
        if (modal) modal.remove();
    }

    function _fetchMembers() {
        if (!_currentServer) return;
        fetch(`/api/server/${_currentServer.id}/members`)
            .then(r => r.json())
            .then(members => _renderMembers(members))
            .catch(() => {});
    }

    function _renderMembers(members) {
        const listEl = document.getElementById('ss-members-list');
        if (!listEl) return;

        if (!members || members.length === 0) {
            listEl.innerHTML = '<div class="ss-empty">멤버가 없어요</div>';
            return;
        }

        const myName = _getUserName();
        const isHost = _currentServer && _currentServer.hostName === myName;

        listEl.innerHTML = members.map(m => {
            const dotClass = m.isOnline ? 'online' : 'offline';
            const isMe = m.user_name === myName;
            const isMemberHost = _currentServer && m.user_name === _currentServer.hostName;

            let badges = '';
            if (isMemberHost) badges += '<span class="host-badge">HOST</span>';
            if (!m.is_approved) badges += '<span class="pending-badge">대기 중</span>';

            let actions = '';
            if (isHost && !isMe) {
                if (!m.is_approved) {
                    actions = `
                        <button class="ss-btn-approve" onclick="ServerSelectModule.approveMember('${escapeStr(m.user_name)}', true)">승인</button>
                        <button class="ss-btn-reject" onclick="ServerSelectModule.approveMember('${escapeStr(m.user_name)}', false)">거절</button>
                    `;
                } else {
                    actions = `<button class="ss-btn-kick" onclick="ServerSelectModule.kickMember('${escapeStr(m.user_name)}')">강퇴</button>`;
                }
            }

            return `
                <div class="ss-member-item">
                    <div class="ss-member-dot ${dotClass}"></div>
                    <div class="ss-member-name">${escapeStr(m.user_name)}${isMe ? ' (나)' : ''} ${badges}</div>
                    <div class="ss-member-actions">${actions}</div>
                </div>
            `;
        }).join('');
    }

    function approveMember(userName, isApproved) {
        if (!_currentServer) return;
        fetch(`/api/server/${_currentServer.id}/members/${encodeURIComponent(userName)}/approve`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ isApproved, hostName: _getUserName() })
        }).then(() => _fetchMembers()).catch(() => {});
    }

    function kickMember(userName) {
        if (!_currentServer) return;
        if (!confirm(`"${userName}" 님을 강퇴하시겠습니까?`)) return;
        fetch(`/api/server/${_currentServer.id}/members/${encodeURIComponent(userName)}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hostName: _getUserName() })
        }).then(() => _fetchMembers()).catch(() => {});
    }

    // ─── 유틸 ───

    function _showMembersDot() {
        const btn = document.getElementById('serverMembersBtn');
        if (!btn) return;
        if (btn.querySelector('.ss-members-dot')) return;
        const dot = document.createElement('span');
        dot.className = 'ss-members-dot';
        dot.style.cssText = 'display:inline-block;width:8px;height:8px;background:var(--fill-danger);border-radius:50%;margin-left:5px;vertical-align:middle;animation:ssPulse 1.5s ease-in-out infinite;';
        btn.appendChild(dot);
    }

    function _hideMembersDot() {
        const dot = document.querySelector('.ss-members-dot');
        if (dot) dot.remove();
    }

    function _getUserName() {
        // 로그인 상태면 userAuth의 원래 이름 우선 (방 중복 처리로 변형된 이름 방지)
        const auth = localStorage.getItem('userAuth');
        if (auth) {
            try {
                const user = JSON.parse(auth);
                if (user && user.name) return user.name;
            } catch (e) {}
        }
        const nameInput = document.getElementById('globalUserNameInput')
            || document.getElementById('nickname-input');
        if (nameInput && nameInput.value.trim()) return nameInput.value.trim();
        const stored = localStorage.getItem('userName')
            || localStorage.getItem('diceUserName') || localStorage.getItem('diceGameUserName')
            || localStorage.getItem('horseRaceUserName')
            || localStorage.getItem('rouletteUserName');
        if (stored) return stored;
        return null;
    }

    function setCurrentServer(server) {
        _currentServer = server;
    }

    function escapeStr(str) {
        if (!str) return '';
        return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#39;').replace(/"/g, '&quot;');
    }

    function _showConfirm(msg, onConfirm) {
        const overlay = document.createElement('div');
        Object.assign(overlay.style, {
            position: 'fixed', inset: '0', background: 'rgba(var(--shadow-rgb),0.5)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: '100000'
        });
        const box = document.createElement('div');
        Object.assign(box.style, {
            background: 'var(--bg-white)', borderRadius: '14px', padding: '24px',
            maxWidth: '320px', width: '85%', textAlign: 'center',
            boxShadow: '0 8px 32px rgba(var(--shadow-rgb),0.25)'
        });
        box.innerHTML = `
            <p style="font-size:1.5em;margin:0 0 8px;"><i class="ui ui-warn"></i></p>
            <p style="font-size:0.9em;color:var(--text-primary);margin:0 0 20px;white-space:pre-line;line-height:1.5;">${msg}</p>
            <div style="display:flex;gap:10px;">
                <button id="ss-confirm-cancel" style="flex:1;padding:10px;border:1px solid var(--border-light);background:var(--bg-white);color:var(--text-primary);border-radius:8px;font-size:0.9em;cursor:pointer;">취소</button>
                <button id="ss-confirm-ok" style="flex:1;padding:10px;border:none;background:var(--brand-gradient);color:var(--text-on-accent);border-radius:8px;font-size:0.9em;cursor:pointer;font-weight:600;">가입하기</button>
            </div>
        `;
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        document.getElementById('ss-confirm-cancel').onclick = () => overlay.remove();
        document.getElementById('ss-confirm-ok').onclick = () => { overlay.remove(); onConfirm(); };
        overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    }

    function _showToast(msg) {
        const toast = document.createElement('div');
        toast.textContent = msg;
        Object.assign(toast.style, {
            position: 'fixed', top: '20px', left: '50%', transform: 'translateX(-50%)',
            background: 'rgba(var(--shadow-rgb),0.8)', color: 'var(--text-on-accent)', padding: '10px 24px',
            borderRadius: '8px', fontSize: '0.9em', zIndex: '99999',
            transition: 'opacity 0.3s'
        });
        document.body.appendChild(toast);
        setTimeout(() => { toast.style.opacity = '0'; setTimeout(() => toast.remove(), SS_TOAST_FADE_MS); }, SS_TOAST_DURATION);
    }

    function _emitGetServers() {
        if (_socket) _socket.emit('getServers', { userName: _getUserName() });
    }

    return {
        init,
        show,
        hide,
        showLoginModal,
        showRegisterModal,
        logout,
        onSearch,
        selectFree,
        selectServer,
        showCreateModal,
        closeCreateModal,
        doCreate,
        showMembersModal,
        closeMembersModal,
        approveMember,
        kickMember,
        cancelJoining,
        showMyServersModal,
        closeMyServersModal,
        showServerMembersManage,
        deleteMyServer,
        setCurrentServer,
        _startTutorial: function() {
            if (typeof TutorialModule !== 'undefined') {
                TutorialModule.start('lobby', LOBBY_TUTORIAL_STEPS, { force: true });
            }
        }
    };
})();
