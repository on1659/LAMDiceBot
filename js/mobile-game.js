/* Mobile presentation only. Native controls, socket contracts and renderers own gameplay. */
(function () {
    'use strict';
    const MOBILE_WIDTH = 760;
    const SYNC_MS = 120;
    const HORSE_PREVIEW_WIDTH = 700;
    const HORSE_VIEW_ACTION_HEIGHT = 44;
    const HORSE_SELECTION_SPRITE_WIDTH = 68;
    const PENDING_KEYS = ['pendingHorseRaceRoom', 'pendingHorseRaceJoin', 'pendingRouletteRoom', 'pendingRouletteJoin', 'pendingDeguriRoom', 'pendingDeguriJoin', 'pendingBalloonRoom', 'pendingBalloonJoin', 'pendingJammingRoom', 'pendingJammingJoin'];
    const ROOM_KEYS = ['diceActiveRoom', 'horseRaceActiveRoom', 'rouletteActiveRoom', 'deguriActiveRoom', 'balloonActiveRoom', 'jammingActiveRoom'];
    const media = matchMedia('(max-width: ' + MOBILE_WIDTH + 'px)');
    const landscapeMedia = matchMedia('(orientation: landscape) and (max-height: ' + MOBILE_WIDTH + 'px) and (pointer: coarse)');
    const byId = id => document.getElementById(id);
    const moved = [];
    const layoutMoved = [];
    const panels = new Map();
    let enabled = false, timer = null, currentAction = null;
    let sheet, sheetBody, footer, header, lobbyLink, currentPanel = '', currentTab = 'game';
    let detailOrigin = null;
    let gameAttributes = null, diceAttributes = null, selectionToggle = null, workspace = null, adsGroup = null, lastSelection = null;
    const TAB_KEYS = ['game', 'orders', 'chat', 'more'];
    const PANEL_LABELS = {
        game: '게임', orders: '주문', chat: '채팅', more: '메뉴', people: '참여자',
        history: '게임 기록', settings: '화면·소리', host: '방장 설정', rules: '게임 규칙'
    };
    const isDice = !!byId('diceIdleEmoji');
    const isHorse = !!byId('raceTrack');
    let horseCountdown = false, horseChoiceFocused = false;
    let horsePreview = null, horsePreviewRoot = null, horseViewButton = null, horseAutoFsOwned = false, horseViewAttempted = false;
    let horseOrdersSummary = null, horseOrderInput = null, horseMenuInput = null, horseOrderSort = 'asc', horseOrdersSignature = '';
    const horseOrderSortListeners = [];
    const mobileMatches = () => media.matches || landscapeMedia.matches;
    const title = document.body.dataset.game === 'balloon' ? '둥둥라이더' : document.body.dataset.game === 'jamming' ? '재밍라이더' : byId('deguriCanvas') ? '데구리' : byId('raceTrack') ? '경마' : byId('rouletteWheel') ? '룰렛' : '주사위';
    const node = (tag, text, attrs) => {
        const result = document.createElement(tag);
        if (text) result.textContent = text;
        Object.entries(attrs || {}).forEach(([key, value]) => result.setAttribute(key, value));
        return result;
    };
    function button(text, action, attrs) {
        const result = node('button', text, { type: 'button', ...attrs });
        result.addEventListener('click', action);
        return result;
    }
    function pendingEntry() {
        const query = new URLSearchParams(location.search);
        if (['createRoom', 'joinRoom', 'room', 'roomId', 'code', 'invite'].some(key => query.has(key))) return true;
        try {
            return ROOM_KEYS.some(key => sessionStorage.getItem(key)) ||
                PENDING_KEYS.some(key => localStorage.getItem(key) || sessionStorage.getItem(key));
        } catch (_) { return true; }
    }
    function active() { return !!byId('gameSection')?.classList.contains('active'); }
    // Ignore the adapter's closed sheet, but honor every native visibility/permission gate.
    function nativeVisible(element) {
        if (!element) return false;
        for (let parent = element; parent && parent !== sheetBody; parent = parent.parentElement) {
            if (parent.classList.contains('mobile-native-panel')) continue;
            if (parent.hidden || getComputedStyle(parent).display === 'none' || getComputedStyle(parent).visibility === 'hidden') return false;
        }
        return true;
    }
    function move(key, target) {
        if (!target || moved.some(entry => entry.target === target)) return;
        const marker = document.createComment('mobile-game: original position');
        target.before(marker);
        const wrapper = panels.get(key) || node('div', '', { class: 'mobile-native-panel', 'data-mobile-native': key });
        if (!panels.has(key)) { wrapper.hidden = true; sheetBody.append(wrapper); }
        wrapper.append(target);
        moved.push({ target, marker, wrapper });
        panels.set(key, wrapper);
    }
    function restore() {
        horseOrdersSummary?.remove(); horseOrdersSummary = null;
        horseOrderInput?.classList.remove('mobile-horse-order-input'); horseOrderInput = null;
        if (horseMenuInput) { horseMenuInput.id = 'newMenuInput'; horseMenuInput = null; }
        horseOrderSortListeners.splice(0).forEach(({ target, handler }) => target.removeEventListener('click', handler));
        horseOrdersSignature = ''; horseOrderSort = 'asc';
        if (horseAutoFsOwned && typeof raceFsExit === 'function') raceFsExit();
        horseAutoFsOwned = false;
        horseViewButton?.remove(); horseViewButton = null;
        if (horsePreviewRoot?.parentNode) {
            while (horsePreviewRoot.firstChild) horsePreview.before(horsePreviewRoot.firstChild);
            horsePreview.remove();
        }
        horsePreview = horsePreviewRoot = null;
        layoutMoved.splice(0).reverse().forEach(({ target, marker }) => {
            if (target.id === 'canvasResultCenter' && (target.ownerDocument !== document || target.closest('#raceFsStage'))) {
                marker.remove(); return;
            }
            if (marker.parentNode) marker.replaceWith(nativeAnchor(target));
        });
        // Horse presentation can create this native sibling after our workspace was built.
        // Keep it with the renderer; its own fade callback still owns its contents/cleanup.
        const center = workspace?.querySelector(':scope > #canvasResultCenter');
        const stage = byId('raceTrackWrapper');
        if (center && stage) nativeAnchor(stage).before(center);
        workspace?.remove(); workspace = null; adsGroup?.remove(); adsGroup = null;
        moved.splice(0).reverse().forEach(({ target, marker, wrapper }) => {
            if (marker.parentNode) marker.replaceWith(target);
            wrapper.remove();
        });
        panels.clear();
    }
    function nativeAnchor(target) {
        if (target._canvasPlaceholder?.parentNode) return target._canvasPlaceholder;
        if (target.id === 'raceTrackWrapper' && typeof _racePipPlaceholder !== 'undefined' && _racePipPlaceholder?.parentNode) return _racePipPlaceholder;
        if (target.id === 'raceTrackWrapper' && target.closest('#raceFsStage')) return target.closest('#raceFsStage');
        return target;
    }
    function relocate(target, destination) {
        if (!target) return;
        const anchor = nativeAnchor(target);
        const marker = document.createComment('mobile-app: original position');
        anchor.before(marker); destination.append(anchor);
        layoutMoved.push({ target, marker });
    }
    function diceKeypress(event) {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault(); event.currentTarget.click();
    }
    function buildWorkspace() {
        const game = byId('gameSection');
        workspace = node('div', '', { id: 'mobileGameWorkspace' });
        const heading = node('div', '', { id: 'mobileGamePhaseHeading' });
        heading.append(node('small', title), node('h1', '', { id: 'mobileGamePhaseTitle' }));
        workspace.append(heading);
        game.prepend(workspace);
        // Move the actual renderer, never recreate it or override its native display gate.
        const stage = byId('raceTrackWrapper') || byId('deguriStage') || byId('rouletteContainer') || document.querySelector('.chat-history-wrapper');
        const center = byId('canvasResultCenter');
        if (center && !center.closest('#raceFsStage')) relocate(center, workspace);
        relocate(stage, workspace);
        if (isHorse) buildHorsePreview();
        if (isDice) {
            const dieStage = node('section', '', { id: 'mobileDiceStage', 'aria-label': '주사위 게임' });
            workspace.append(node('section', '', { id: 'mobileDiceResult', hidden: '', 'aria-live': 'polite' }));
            workspace.append(dieStage);
            const die = byId('diceIdleEmoji');
            diceAttributes = new Map(['role', 'tabindex', 'aria-label'].map(name => [name, die.getAttribute(name)]));
            die.setAttribute('role', 'button'); die.setAttribute('tabindex', '0'); die.setAttribute('aria-label', '주사위 굴리기');
            die.addEventListener('keydown', diceKeypress);
            relocate(die, dieStage);
            relocate(byId('gameRulesSection'), workspace);
            relocate(byId('mobileDiceSettings'), workspace);
            if (stage) workspace.append(stage);
        }
        ['targetRankBanner', 'targetRankReason', 'gameStatus'].forEach(id => relocate(byId(id), workspace));
        workspace.append(node('div', '', { id: 'mobileGameReadySummary', role: 'status' }));
        relocate(byId('horseSelectionSection') || byId('deguriPickSection'), workspace);
        if (isHorse) byId('mobileGamePhaseHeading').after(byId('horseSelectionSection'));
        // Voting stays directly available even when the art tray is folded.
        relocate(byId('rankVoteSection'), workspace);
        if (isHorse && byId('rankVoteSection')) byId('horseSelectionSection').after(byId('rankVoteSection'));
        if (byId('deguriPickSection')) {
            byId('mobileGamePhaseHeading').after(byId('deguriPickSection'));
            if (byId('rankVoteSection')) byId('deguriPickSection').after(byId('rankVoteSection'));
        }
        ['progressSection', 'notRolledSection', 'replaySection', 'turboSettingSection'].forEach(id => relocate(byId(id), workspace));
        // Reuse the footer's existing horizontal slot without changing a requested ad's format or dimensions.
        const preparationAd = isHorse ? Array.from(document.querySelectorAll('body > .ad-container')).find(ad => !ad.classList.contains('ad-sticky') && ad.querySelector('ins[data-ad-format="horizontal"]')) : null;
        adsGroup = node('div', '', { id: 'mobileGameAds' });
        game.append(adsGroup);
        game.querySelectorAll('.ad-container').forEach(ad => relocate(ad, adsGroup));
        document.querySelectorAll('body > .ad-container').forEach(ad => { if (ad !== preparationAd) relocate(ad, adsGroup); });
        if (preparationAd) {
            const placement = node('aside', '', { id: 'mobileHorsePreparationAd', 'aria-label': '광고' });
            workspace.prepend(placement);
            relocate(preparationAd, placement);
        }
    }
    function buildHorsePreview() {
        const track = byId('raceTrackWrapper');
        if (horsePreview || !track || track.parentNode !== workspace) return;
        horsePreview = node('div', '', { id: 'mobileHorsePreview' });
        horsePreviewRoot = node('div', '', { id: 'mobileHorsePreviewRoot' });
        horsePreviewRoot.style.width = HORSE_PREVIEW_WIDTH + 'px';
        track.before(horsePreview); horsePreview.append(horsePreviewRoot); horsePreviewRoot.append(track);
        horseViewButton = button('크게 보기', () => {
            clearHorsePreviewFit();
            if (typeof _raceFsActive !== 'undefined' && _raceFsActive) raceFsExit();
            else if (typeof raceFsEnter === 'function') raceFsEnter();
            sync();
        }, { id: 'mobileHorseViewButton', class: 'mobile-game-chrome' });
        horsePreview.append(horseViewButton);
    }
    function clearHorsePreviewFit() {
        if (!horsePreviewRoot) return;
        horsePreviewRoot.style.removeProperty('transform');
        horsePreview.style.removeProperty('height');
    }
    function syncHorseView(running) {
        const nativeFullscreen = typeof _raceFsActive !== 'undefined' && _raceFsActive;
        const replay = typeof isReplayActive !== 'undefined' && isReplayActive;
        const pip = typeof racePipAttached === 'function' && racePipAttached();
        if (horseAutoFsOwned && !nativeFullscreen) horseAutoFsOwned = false;
        if (!running) {
            horseViewAttempted = false;
            if (horseAutoFsOwned && typeof raceFsExit === 'function') raceFsExit();
            horseAutoFsOwned = false;
        } else if (!replay && !horseViewAttempted && sheet.hidden) {
            horseViewAttempted = true;
            if (!nativeFullscreen && !pip && typeof raceFsEnter === 'function') {
                clearHorsePreviewFit();
                raceFsEnter();
                horseAutoFsOwned = !!_raceFsActive;
            }
        }
        if ((typeof _raceFsActive !== 'undefined' && _raceFsActive) || pip) {
            clearHorsePreviewFit();
            const stage = byId('raceFsStage');
            if (stage && horseViewButton) {
                if (horseViewButton.parentNode !== stage) stage.append(horseViewButton);
                if (horseViewButton.textContent !== '나가기') horseViewButton.textContent = '나가기';
            }
            return;
        }
        buildHorsePreview();
        if (!horsePreviewRoot || !horsePreviewRoot.offsetHeight) return;
        if (horseViewButton?.parentNode !== horsePreview) horsePreview.append(horseViewButton);
        if (horseViewButton.textContent !== '크게 보기') horseViewButton.textContent = '크게 보기';
        // Scale the complete native stage; renderer layout measurements remain untouched.
        const scale = Math.min(1, horsePreview.clientWidth / HORSE_PREVIEW_WIDTH);
        const transform = 'scale(' + scale + ')';
        const height = Math.ceil(horsePreviewRoot.offsetHeight * scale + HORSE_VIEW_ACTION_HEIGHT) + 'px';
        if (horsePreviewRoot.style.transform !== transform) horsePreviewRoot.style.transform = transform;
        if (horsePreview.style.height !== height) horsePreview.style.height = height;
    }
    function buildHorseOrders() {
        // Match the existing shared command's input ID only while the mobile adapter owns this form.
        horseMenuInput = byId('newMenuInput');
        if (horseMenuInput) horseMenuInput.id = 'menuInput';
        const input = byId('myOrderInput');
        horseOrderInput = input?.closest('.order-input-group')?.parentElement;
        if (horseOrderInput) {
            move('orders', horseOrderInput);
            horseOrderInput.classList.add('mobile-horse-order-input');
        }
        horseOrdersSummary = node('section', '', { id: 'mobileHorseOrdersSummary', 'aria-labelledby': 'mobileHorseOrdersHeading' });
        const heading = node('div', '', { class: 'mobile-order-summary-heading' });
        heading.append(node('h3', '정리표', { id: 'mobileHorseOrdersHeading' }), node('span', '', { id: 'mobileHorseOrdersTotals', 'aria-live': 'polite' }));
        const sorts = byId('sortOrderAscBtn')?.parentElement || byId('showOrderListButton')?.parentElement;
        if (sorts) {
            move('orders', sorts); heading.append(sorts);
            sorts.querySelectorAll('.sort-btn, .sort-button').forEach((target, index) => {
                const handler = () => { horseOrderSort = target.id === 'sortOrderDescBtn' ? 'desc' : target.id === 'sortOrderCountBtn' || index > 0 && !target.id ? 'count' : 'asc'; schedule(); };
                target.addEventListener('click', handler);
                horseOrderSortListeners.push({ target, handler });
            });
        }
        horseOrdersSummary.append(heading, node('div', '', { id: 'mobileHorseOrderTables' }));
        panels.get('orders')?.append(horseOrdersSummary);
        move('orders', byId('notOrderedSection'));
    }
    function syncHorseOrders() {
        const activeOrder = typeof isOrderActive !== 'undefined' && isOrderActive;
        const action = byId('mobileHorseOrderAction');
        const source = byId(activeOrder ? 'endOrderButton' : 'startOrderButton');
        action.hidden = currentPanel !== 'orders' || !nativeVisible(source);
        const actionText = activeOrder ? '마감' : '주문 받기';
        if (action.textContent !== actionText) action.textContent = actionText;
        action.disabled = !!source?.disabled;
        if (!horseOrdersSummary) return;
        const data = typeof ordersData !== 'undefined' && ordersData ? ordersData : {};
        const players = typeof everPlayedUsers !== 'undefined' && Array.isArray(everPlayedUsers) ? everPlayedUsers : [];
        const signature = JSON.stringify([data, players, horseOrderSort]);
        if (signature === horseOrdersSignature) return;
        horseOrdersSignature = signature;
        const groups = [new Map(), new Map()], menus = new Set();
        let quantity = 0;
        Object.entries(data).forEach(([name, value]) => {
            if (typeof value !== 'string' || !value.trim()) return;
            const menu = value.trim(), key = menu.toLowerCase();
            const group = groups[players.includes(name) ? 0 : 1];
            if (!group.has(key)) group.set(key, { menu, users: [] });
            group.get(key).users.push(name); menus.add(key); quantity++;
        });
        byId('mobileHorseOrdersTotals').textContent = menus.size + '개 메뉴 · ' + quantity + '명';
        const content = byId('mobileHorseOrderTables');
        content.replaceChildren();
        groups.forEach((group, index) => {
            if (!group.size) return;
            const table = node('table', '', { class: 'mobile-order-table', 'data-order-group': index === 0 ? 'players' : 'spectators' });
            table.append(node('caption', index === 0 ? '참여자' : '관전자'));
            const head = node('thead'), headerRow = node('tr');
            ['메뉴', '수량', '주문자'].forEach(label => headerRow.append(node('th', label, { scope: 'col' })));
            head.append(headerRow); table.append(head);
            const body = node('tbody');
            const ordered = [...group.values()].sort((a, b) => horseOrderSort === 'count' ? b.users.length - a.users.length : (horseOrderSort === 'desc' ? -1 : 1) * a.menu.localeCompare(b.menu, 'ko'));
            ordered.forEach(item => {
                const row = node('tr');
                row.append(node('td', item.menu, { 'data-order-menu': '' }), node('td', String(item.users.length), { 'data-order-count': '' }), node('td', item.users.join(', '), { 'data-order-users': '' }));
                body.append(row);
            });
            table.append(body); content.append(table);
        });
        if (!quantity) content.append(node('p', '주문 없음', { class: 'mobile-orders-empty' }));
    }
    function closeSheet() {
        if (!enabled || !sheet) return;
        const origin = detailOrigin;
        const tab = origin?.tab || 'game';
        showPanel(tab);
        (origin?.trigger || byId('mobileGameTab-' + tab))?.focus({ preventScroll: true });
    }
    function scrollTo(target) {
        showPanel('game');
        target?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
    }
    function showPanel(key, trigger) {
        if (key === 'ranking') {
            if (isHorse) closeSheet();
            if (typeof RankingModule !== 'undefined') RankingModule.show();
            return;
        }
        const detail = !TAB_KEYS.includes(key);
        if (!detail) detailOrigin = null;
        else if (TAB_KEYS.includes(currentPanel)) detailOrigin = { tab: currentTab, trigger };
        currentPanel = key;
        currentTab = TAB_KEYS.includes(key) ? key : 'more';
        const game = byId('gameSection');
        const mainVisible = currentTab === 'game' || (isDice && currentTab === 'chat');
        game.classList.toggle('mobile-tab-away', !mainVisible);
        game.classList.toggle('mobile-dice-chat-only', isDice && currentTab === 'chat');
        game.setAttribute('aria-hidden', String(!mainVisible));
        game.inert = !mainVisible;
        header.inert = footer.inert = false;
        document.body.classList.toggle('mobile-orders-page', key === 'orders');
        document.body.classList.toggle('mobile-room-page', !mainVisible);
        const back = byId('mobileGameSheetClose');
        back.hidden = !detail;
        if (detail) back.textContent = '‹ ' + PANEL_LABELS[detailOrigin?.tab || 'more'];
        game.setAttribute('aria-labelledby', 'mobileGameTab-' + (isDice && currentTab === 'chat' ? 'chat' : 'game'));
        byId('mobileGameDock').querySelectorAll('[role=tab]').forEach(tab => {
            const selected = tab.dataset.mobilePanel === currentTab;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
        });
        byId('mobileGameSheetTitle').textContent = PANEL_LABELS[key] || '게임';
        sheetBody.querySelectorAll('.mobile-native-panel').forEach(panel => { panel.hidden = true; });
        byId('mobileGameMore').hidden = key !== 'more';
        if (panels.has(key)) panels.get(key).hidden = false;
        sheet.hidden = mainVisible;
        sheet.setAttribute('aria-labelledby', 'mobileGameTab-' + currentTab);
        sync();
        // Keep the actual canvas mounted and measurable; notify its native resize handler on return.
        if (mainVisible) requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
        document.querySelector('body > .container')?.scrollTo({ top: 0, behavior: 'instant' });
        window.scrollTo({ top: 0, behavior: 'instant' });
        if (detail && trigger) back.focus({ preventScroll: true });
    }
    function addMore(label, action, attrs) { byId('mobileGameMore').append(button(label, action, attrs)); }
    function build() {
        header = node('div', '', { id: 'mobileGameHeader', class: 'mobile-game-chrome' });
        const identity = node('div', '', { class: 'mobile-game-identity' });
        identity.append(node('small', title), node('strong', '', { id: 'mobileGameTitle' }));
        const back = button('‹ 로비', () => {
            if (!active()) { location.assign('/mobile'); return; }
            byId('leaveBtn')?.click();
        }, { id: 'mobileGameBack' });
        const people = button('', event => showPanel('people', event.currentTarget), { id: 'mobileGamePeople', 'aria-label': '참여자 보기' });
        people.append(node('i', '', { class: 'ui ui-people', 'aria-hidden': 'true' }), node('span', '', { id: 'mobileGamePeopleCount' }));
        header.append(back, identity, people);
        document.body.prepend(header);
        footer = node('div', '', { id: 'mobileGameFooter', class: 'mobile-game-chrome' });
        const action = button('', () => {
            if (!currentAction || currentAction.disabled) return;
            currentAction.click();
            schedule();
        }, { id: 'mobileGameAction' });
        footer.append(action);
        const dock = node('nav', '', { id: 'mobileGameDock', role: 'tablist', 'aria-label': '방 탭' });
        const icons = { game: 'play', orders: 'burger', chat: 'chat', more: 'list' };
        TAB_KEYS.forEach(key => {
            const attrs = { role: 'tab', 'aria-selected': String(key === 'game'), tabindex: key === 'game' ? '0' : '-1' };
            const tool = button('', () => showPanel(key), { 'data-mobile-panel': key, id: 'mobileGameTab-' + key, 'aria-controls': key === 'game' || (isDice && key === 'chat') ? 'gameSection' : 'mobileGameSheet', ...attrs });
            tool.append(node('i', '', { class: 'ui ui-' + icons[key], 'aria-hidden': 'true' }), node('span', PANEL_LABELS[key]));
            dock.append(tool);
        });
        dock.addEventListener('keydown', event => {
            if (event.key === 'Tab' && !event.shiftKey) {
                event.preventDefault();
                const selected = dock.querySelector('[aria-selected=true]');
                byId(selected.getAttribute('aria-controls'))?.focus({ preventScroll: true });
                return;
            }
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const keys = TAB_KEYS;
            const index = keys.indexOf(currentTab);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? keys.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + keys.length) % keys.length;
            showPanel(keys[next]); byId('mobileGameTab-' + keys[next]).focus();
        });
        footer.append(dock); document.body.append(footer);
        sheet = node('section', '', { id: 'mobileGameSheet', class: 'mobile-game-chrome', role: 'tabpanel', tabindex: '0', 'aria-labelledby': 'mobileGameTab-more', hidden: '' });
        const sheetHead = node('div', '', { class: 'mobile-sheet-heading' });
        sheetHead.append(node('h2', '', { id: 'mobileGameSheetTitle' }), button('게임으로', closeSheet, { id: 'mobileGameSheetClose' }));
        sheetHead.append(button('주문 받기', () => {
            const source = byId(typeof isOrderActive !== 'undefined' && isOrderActive ? 'endOrderButton' : 'startOrderButton');
            if (nativeVisible(source)) source.click();
        }, { id: 'mobileHorseOrderAction', hidden: '' }));
        sheetBody = node('div', '', { id: 'mobileGameSheetBody' });
        sheetBody.append(node('div', '', { id: 'mobileGameMore' }));
        const themeRow = node('div', '', { id: 'mobileGameThemeRow' });
        themeRow.append(node('strong', '화면 테마'));
        const themeControl = node('div');
        if (window.ThemeModule) window.ThemeModule.mount(themeControl);
        themeRow.append(themeControl);
        sheetBody.querySelector('#mobileGameMore').append(themeRow);
        sheet.append(sheetHead, sheetBody); byId('gameSection').after(sheet);
        addMore('참여자', event => showPanel('people', event.currentTarget));
        addMore('랭킹', () => showPanel('ranking'));
        addMore('화면·소리', event => showPanel('settings', event.currentTarget));
        addMore('게임 기록', event => showPanel('history', event.currentTarget));
        addMore('게임 규칙', event => {
            if (panels.has('rules')) showPanel('rules', event.currentTarget);
            else if (isDice) scrollTo(byId('gameRulesSection'));
            else if (nativeVisible(byId('rankVoteSection'))) scrollTo(byId('rankVoteSection'));
            else window.open(title === '데구리' ? '/pages/game-guides.html' : '/pages/' + (title === '경마' ? 'horse-race' : 'roulette') + '-guide.html', '_blank', 'noopener');
        });
        addMore('방장 설정·예약', event => showPanel('host', event.currentTarget), { id: 'mobileGameHostMenu' });
        addMore('꾸미기', () => {
            closeSheet();
            if (window.DeguriShop) window.DeguriShop.openShop();
            else if (window.HorseShop?.openShop) window.HorseShop.openShop();
            else scrollTo(byId('horseSelectionSection') || byId('deguriPickSection'));
        }, { id: 'mobileGameShopMenu' });
        addMore('친구 초대', () => { closeSheet(); const invite = byId('freeInviteFab') || byId('freeInviteBar'); if (invite) invite.click(); });
        lobbyLink = node('a', '‹ 모바일 로비', { href: '/mobile', id: 'mobileGameLobbyLink', class: 'mobile-game-chrome' });
        document.body.prepend(lobbyLink);
        document.addEventListener('keydown', event => {
            if (!enabled || event.key !== 'Escape' || currentTab === 'game' || event.defaultPrevented) return;
            if (event.target.closest('dialog, [role=dialog], [role=menu], [aria-haspopup][aria-expanded=true]')) return;
            if (sheet.contains(event.target) || footer.contains(event.target) || header.contains(event.target) ||
                (isDice && currentTab === 'chat' && byId('gameSection').contains(event.target))) closeSheet();
        });
    }
    function enable() {
        if (enabled) return;
        enabled = true;
        if (!header) build();
        document.body.classList.add('mobile-ui');
        document.body.classList.toggle('mobile-dice-app', isDice);
        document.body.classList.toggle('mobile-horse-focus', isHorse);
        document.body.classList.toggle('mobile-debug', new URLSearchParams(location.search).has('debug'));
        // Dice renders authoritative rolls inside chat; keep its chat stage in the main flow.
        if (!isDice) move('chat', byId('chatMessages')?.closest('.chat-section'));
        move('people', byId('usersList')?.closest('.users-section'));
        move('people', byId('readySection'));
        move('people', byId('roomExpirySection'));
        if (isHorse) move('people', byId('notSelectedVehicleSection'));
        move('orders', byId('ordersSection'));
        buildHorseOrders();
        move('history', byId('historySection') || byId('historyList')?.closest('.history-section'));
        move('host', byId('hostControls'));
        move('host', byId('endGameSection'));
        move('host', byId('scheduleOpenButton'));
        if (!isDice) move('rules', byId('gameRulesSection'));
        move('settings', document.querySelector('.control-bar-meta'));
        move('settings', document.querySelector('.horse-selection-header-right'));
        const game = byId('gameSection');
        gameAttributes = new Map(['role', 'tabindex', 'aria-labelledby', 'aria-hidden', 'inert'].map(name => [name, game.getAttribute(name)]));
        game.setAttribute('role', 'tabpanel'); game.setAttribute('tabindex', '0');
        if (isHorse) game.setAttribute('aria-labelledby', 'mobileGameTab-game');
        buildWorkspace();
        const selection = byId('horseSelectionSection') || byId('deguriPickSection');
        if (selection) {
            selectionToggle = button('선택', () => {
                if (isHorse && lastSelection === null) return;
                const collapsed = selection.classList.toggle('mobile-selection-collapsed');
                selectionToggle.setAttribute('aria-expanded', String(!collapsed));
                if (isHorse && !collapsed) selection.querySelector('.horse-selection-button.selected, .horse-selection-button')?.focus({ preventScroll: true });
            }, { id: 'mobileSelectionToggle', class: 'mobile-game-chrome', 'aria-expanded': 'true', 'aria-controls': isDice ? '' : byId('raceTrack') ? 'horseSelectionGrid horseSelectionInfo' : 'deguriPicker deguriPickStatus' });
            selection.querySelector('.horse-selection-header, .deguri-pick-head')?.append(selectionToggle);
            if (isHorse) {
                const own = node('div', '', { id: 'mobileHorseOwnSelection', role: 'status' });
                own.append(node('span', '', { id: 'mobileHorseOwnIcon', 'aria-hidden': 'true' }), node('strong', '', { id: 'mobileHorseOwnLabel' }));
                selection.querySelector('.horse-selection-header')?.prepend(own);
                selection.addEventListener('click', rememberHorseChoiceFocus);
            }
        }
        showPanel('game');
    }
    function rememberHorseChoiceFocus(event) {
        if (event.target.closest('#horseSelectionGrid button')) horseChoiceFocused = byId('horseSelectionGrid').contains(document.activeElement);
    }
    function disable() {
        if (!enabled) return;
        restore(); enabled = false; currentAction = null;
        sheet.hidden = true; currentPanel = ''; currentTab = 'game'; detailOrigin = null;
        header.inert = footer.inert = false;
        const game = byId('gameSection');
        game.classList.remove('mobile-tab-away', 'mobile-dice-chat-only');
        gameAttributes?.forEach((value, key) => { if (value === null) game.removeAttribute(key); else game.setAttribute(key, value); });
        (byId('horseSelectionSection') || byId('deguriPickSection'))?.classList.remove('mobile-selection-collapsed');
        selectionToggle?.remove(); selectionToggle = null;
        byId('mobileHorseOwnSelection')?.remove();
        byId('horseSelectionSection')?.removeEventListener('click', rememberHorseChoiceFocus);
        horseChoiceFocused = false;
        if (isDice) {
            const die = byId('diceIdleEmoji');
            die.removeEventListener('keydown', diceKeypress);
            diceAttributes?.forEach((value, key) => { if (value === null) die.removeAttribute(key); else die.setAttribute(key, value); });
        }
        lastSelection = null;
        document.body.classList.remove('mobile-ui', 'mobile-game-active', 'mobile-debug', 'mobile-app-running', 'mobile-app-fullscreen', 'mobile-stage-map-visible', 'mobile-dice-app', 'mobile-horse-focus', 'mobile-orders-page', 'mobile-room-page');
        document.body.removeAttribute('data-mobile-phase');
        document.documentElement.style.removeProperty('--mobile-game-bottom');
        document.documentElement.style.removeProperty('--mobile-keyboard-inset');
    }
    function chooseAction() {
        const visible = ids => ids.map(byId).find(element => nativeVisible(element));
        const reset = visible(['deguriResetButton']);
        if (reset) return reset;
        const end = byId('endGameSection')?.querySelector('button');
        if (nativeVisible(end)) return end;
        // Native dice /주사위 handles readiness and one-roll-per-round itself.
        if (isDice && typeof isGameActive !== 'undefined' && isGameActive) return byId('diceIdleEmoji');
        const ready = visible(['readyButton']);
        if (ready && !ready.disabled && ready.textContent.trim() === '준비') return ready;
        const start = visible(['startHorseRaceButton', 'startRouletteButton', 'startDeguriButton', 'startButton']);
        if (start) return start;
        return visible(['readyButton']);
    }
    function syncWorkspace() {
        // The native renderer creates this control lazily and later updates it by ID.
        if (isHorse) move('rules', byId('trackLengthSelector'));
        const count = (byId('usersCount') || byId('userCount'))?.textContent.trim() || '0';
        const people = byId('mobileGamePeople');
        const peopleLabel = count + '명';
        const peopleCount = byId('mobileGamePeopleCount');
        if (peopleCount.textContent !== peopleLabel) peopleCount.textContent = peopleLabel;
        people.setAttribute('aria-label', '참여자 ' + peopleLabel + ' 보기');
        const summary = byId('mobileGameReadySummary');
        const readyText = '준비 ' + (byId('readyCount')?.textContent.trim() || '0') + '/' + count;
        if (summary.textContent !== readyText) summary.textContent = readyText;
        const running = title === '경마' ? horseCountdown || (typeof isRaceActive !== 'undefined' && isRaceActive) : title === '데구리' ? typeof isDeguriActive !== 'undefined' && isDeguriActive : title === '둥둥라이더' ? typeof isBalloonActive !== 'undefined' && isBalloonActive : title === '재밍라이더' ? typeof isJammingActive !== 'undefined' && isJammingActive : title === '룰렛' ? typeof isSpinning !== 'undefined' && isSpinning : isDice && typeof isGameActive !== 'undefined' && isGameActive;
        if (document.body.classList.contains('mobile-app-running') !== running) document.body.classList.toggle('mobile-app-running', running);
        const mapVisible = nativeVisible(byId('raceMinimap'));
        if (document.body.classList.contains('mobile-stage-map-visible') !== mapVisible) document.body.classList.toggle('mobile-stage-map-visible', mapVisible);
        const selection = byId('horseSelectionSection') || byId('deguriPickSection');
        const selected = selection?.querySelector('.horse-selection-button.selected, .deguri-creature-btn.selected');
        // The native map is filled by the server's private confirmation, including index 0.
        const ownIndex = isHorse && typeof userHorseBets !== 'undefined' && typeof currentUser !== 'undefined' ? userHorseBets[currentUser] : undefined;
        const diceHistory = isDice && Array.isArray(window.currentGameHistoryFromServer) ? window.currentGameHistoryFromServer : [];
        const result = !running && (byId('resultOverlay')?.classList.contains('visible') || nativeVisible(byId('endGameSection')) || nativeVisible(byId('deguriAfterRace')) || diceHistory.length > 0);
        if (isDice) {
            const card = byId('mobileDiceResult');
            card.hidden = !result;
            const winners = Array.isArray(window.gameWinners) ? window.gameWinners : [];
            const signature = JSON.stringify([diceHistory, winners]);
            if (card.dataset.signature !== signature) {
                card.dataset.signature = signature;
                card.replaceChildren(node('small', winners.length ? '당첨' : '이번 판 결과'), node('h2', winners.length ? winners.join(', ') : '모두 굴렸어요'));
                const list = node('div', '', { class: 'mobile-dice-scores' });
                diceHistory.forEach(record => {
                    const row = node('div');
                    row.append(node('span', record.user), node('strong', String(record.result)));
                    if (winners.includes(record.user)) row.className = 'is-winner';
                    list.append(row);
                });
                card.append(list);
            }
        }
        const waitingSelection = isHorse && !running && !result && !(typeof isReplayActive !== 'undefined' && isReplayActive);
        // The private index can remain in a cancellation response; the server's selected-user list owns waiting membership.
        const ownConfirmed = !waitingSelection || (typeof selectedUsersFromServer !== 'undefined' && typeof currentUser !== 'undefined' && selectedUsersFromServer.includes(currentUser));
        const ownSelection = isHorse ? (ownConfirmed ? (typeof mySelectedHorse !== 'undefined' && mySelectedHorse === -999 ? '-999' : ownIndex !== undefined ? String(ownIndex) : null) : null) : selected?.getAttribute('data-creature') || null;
        if (ownSelection !== lastSelection) {
            lastSelection = ownSelection;
            const collapsed = isHorse && !!ownSelection;
            const focusInChoices = isHorse && (byId('horseSelectionGrid')?.contains(document.activeElement) || (horseChoiceFocused && document.activeElement === document.body));
            selection?.classList.toggle('mobile-selection-collapsed', collapsed);
            selectionToggle?.setAttribute('aria-expanded', String(!collapsed));
            if (collapsed && focusInChoices && selectionToggle) { selectionToggle.hidden = false; selectionToggle.focus({ preventScroll: true }); }
            horseChoiceFocused = false;
        }
        if (selectionToggle) {
            const selectionLabel = ownSelection ? '변경' : '선택';
            if (selectionToggle.textContent !== selectionLabel) selectionToggle.textContent = selectionLabel;
            selectionToggle.hidden = !isHorse || ownSelection === null;
        }
        syncHorseOrders();
        const phaseTitle = running ? title + (isDice ? ' 굴리는 중' : ' 진행 중') : result ? '결과를 확인하세요' : isHorse || title === '데구리' ? '함께 달릴 준비' : '한 판 시작해 볼까요?';
        if (byId('mobileGamePhaseTitle').textContent !== phaseTitle) byId('mobileGamePhaseTitle').textContent = phaseTitle;
        const phase = running ? 'running' : result ? 'result' : ownSelection !== null ? 'selected' : 'selecting';
        if (document.body.dataset.mobilePhase !== phase) document.body.dataset.mobilePhase = phase;
        if (isHorse) {
            const chosen = ownSelection !== null;
            const own = byId('mobileHorseOwnSelection');
            if (own.hidden === chosen) own.hidden = !chosen;
            const vehicleId = ownIndex !== undefined && typeof selectedVehicleTypes !== 'undefined' ? selectedVehicleTypes?.[ownIndex] : null;
            const vehicles = typeof ALL_VEHICLES !== 'undefined' ? ALL_VEHICLES : [];
            const vehicle = vehicles.find(item => item.id === vehicleId) || (ownIndex !== undefined ? vehicles[ownIndex % vehicles.length] : null);
            const name = ownSelection === '-999' ? '랜덤 선택됨' : (vehicle?.name || '탈것') + ' 선택됨';
            if (byId('mobileHorseOwnLabel').textContent !== name) byId('mobileHorseOwnLabel').textContent = name;
            const icon = byId('mobileHorseOwnIcon');
            const spriteId = ownSelection === '-999' ? 'random' : vehicle?.id || 'unknown';
            const spriteMode = typeof isVehicleLegacyMode === 'function' && isVehicleLegacyMode() ? 'legacy' : 'raster';
            const spriteKey = spriteId + ':' + spriteMode;
            if (icon.dataset.spriteKey !== spriteKey) {
                const thumb = spriteId !== 'random' && vehicle?.id && typeof vehicleThumbEl === 'function' ? vehicleThumbEl(vehicle.id, HORSE_SELECTION_SPRITE_WIDTH) : null;
                icon.replaceChildren(thumb || document.createTextNode(spriteId === 'random' ? '🎲' : '✓'));
                icon.dataset.spriteKey = spriteKey;
                icon.dataset.vehicleId = spriteId;
            }
            syncHorseView(running);
        }
    }
    function sync() {
        timer = null;
        if (!enabled) return;
        const inRoom = active();
        if (document.body.classList.contains('mobile-game-active') !== inRoom) document.body.classList.toggle('mobile-game-active', inRoom);
        header.hidden = footer.hidden = !inRoom;
        lobbyLink.hidden = inRoom;
        if (!inRoom) { sheet.hidden = true; if (isHorse) syncHorseView(false); return; }
        const text = (byId('roomNameText') || byId('roomNameDisplay'))?.textContent.trim() || title;
        if (byId('mobileGameTitle').textContent !== text) byId('mobileGameTitle').textContent = text;
        syncWorkspace();
        byId('mobileGameHostMenu').hidden = !nativeVisible(byId('hostControls'));
        byId('mobileGameShopMenu').hidden = !window.DeguriShop && !window.HorseShop;
        currentAction = chooseAction();
        const action = byId('mobileGameAction');
        const label = currentAction?.id === 'diceIdleEmoji' ? '주사위 굴리기' : currentAction?.closest('#endGameSection') ? '다음 판 준비' : currentAction?.textContent.trim() || '진행을 기다리는 중';
        if (action.textContent !== label) action.textContent = label;
        action.hidden = currentTab !== 'game' || (!isDice && document.body.classList.contains('mobile-app-running')) || !currentAction;
        action.disabled = !currentAction || !!currentAction.disabled;
        const fullscreen = !!document.fullscreenElement || !!document.querySelector('.race-fs-css, .is-pseudo-fs');
        if (document.body.classList.contains('mobile-app-fullscreen') !== fullscreen) document.body.classList.toggle('mobile-app-fullscreen', fullscreen);
        header.hidden = fullscreen;
        footer.hidden = fullscreen;
        document.documentElement.style.setProperty('--mobile-game-bottom', fullscreen ? '0px' : Math.ceil(footer.getBoundingClientRect().height) + 'px');
    }
    function schedule() { if (enabled && timer === null) timer = setTimeout(sync, SYNC_MS); }
    // Some mobile browsers resize only the visual viewport when an editor opens.
    function fitKeyboard() {
        if (!enabled) return;
        const viewport = window.visualViewport;
        const editing = document.activeElement?.matches('textarea, input:not([type=button]):not([type=checkbox]):not([type=radio]):not([type=range]), [contenteditable=true]');
        const inset = editing && viewport?.scale === 1 ? Math.max(0, Math.round(innerHeight - viewport.height - viewport.offsetTop)) : 0;
        document.documentElement.style.setProperty('--mobile-keyboard-inset', inset + 'px');
    }
    function boot() {
        if (mobileMatches() && isDice && ['/', '/game', '/dice-game-multiplayer.html'].includes(location.pathname) && !active() && !pendingEntry()) { location.replace('/mobile'); return; }
        // Native handlers clean up the confirmed room. Browser Back can also request this exit.
        const gameSocket = typeof socket !== 'undefined' ? socket : window.socket;
        if (gameSocket?.on) {
            ['roomLeft', 'leftRoom'].forEach(event => gameSocket.on(event, () => { if (enabled) location.replace('/mobile'); }));
            if (isHorse) {
                gameSocket.on('horseRaceCountdown', () => { horseCountdown = true; schedule(); });
                ['horseRaceStarted', 'horseRaceGameReset', 'horseRaceDataCleared'].forEach(event => gameSocket.on(event, () => { horseCountdown = false; schedule(); }));
                gameSocket.on('horseSelectionReady', () => { if (typeof isRaceActive === 'undefined' || !isRaceActive) horseCountdown = false; schedule(); });
            }
        }
        const observer = new MutationObserver(records => {
            if (records.some(record => record.target.closest?.('.mobile-native-panel') || !record.target.closest?.('.mobile-game-chrome'))) schedule();
        });
        observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true, attributeFilter: ['class', 'style', 'disabled', 'hidden'] });
        const updateLayout = () => { if (mobileMatches()) enable(); else disable(); schedule(); };
        media.addEventListener('change', updateLayout);
        landscapeMedia.addEventListener('change', updateLayout);
        window.visualViewport?.addEventListener('resize', fitKeyboard);
        window.visualViewport?.addEventListener('scroll', fitKeyboard);
        document.addEventListener('focusin', fitKeyboard);
        document.addEventListener('focusout', () => requestAnimationFrame(fitKeyboard));
        window.addEventListener('resize', schedule);
        document.addEventListener('fullscreenchange', schedule);
        if (mobileMatches()) enable();
        window.MobileGameUI = { showPanel, refresh: schedule };
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true }); else boot();
})();
