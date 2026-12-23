/*
 * deguri-shop.js — 데구리 동물 스킨 상점 어댑터 (ShopModule 위 얇은 게임 어댑터)
 *
 * 전역 `DeguriShop`. 공통 셸(인증/지갑/모달/구매/장착/잔고연출)은 js/shared/shop-shared.js
 * (window.ShopModule)이 담당. 이 어댑터는 데구리 고유부만 보유:
 *   - 상점(구매)·옷장(장착) 분리: config.closet — 버튼 2개(openShop/openCloset), 공유 셸의 _view 가 카드 모양을 바꾼다
 *   - 슬롯 둘: deguri_skin(동물 시트 교체) / deguri_balloon(머리 위에 줄로 매단 스프라이트 — 동물 무관).
 *     UI 표기는 '야식'(사용자 2026-09-23). 내부 이름(deguri_balloon·balloon-*)은 매다는 방식을 가리키므로 그대로 둔다
 *   - 상점 하위 탭 [전체 | 테마 | 야식](config.shopTabs, 사용자 2026-10-15): 전체 = 스킨 전부 + 야식(동물 칩으로 거른다),
 *     테마 = 테마 있는 스킨만 테마별 묶음(5090·수영복…), 야식 = 야식만. 옷장은 늘 동물 칩
 *   - 미리보기(buildPreview hook) — 스킨은 시트(creatures/{creature}-{skin}.webp) idle 첫 칸, 야식은 accessories/{sprite}.webp
 *   - 소유/구매 상태(itemState hook — tier/requires 없음)
 *   - 지갑·구매·장착은 데구리 전용 이벤트(roomWallet: deguri:shop:get / deguri:shop:buy / deguri:equip)로만 — 계정이냐 방이냐는 서버가 고른다.
 *     로그인 계정(소켓 인증됨)은 코인·소유·장착이 계정에 남고 매일 코인 +60, 머문 시간 보상은 하루 +60 까지(2026-10-09).
 *     보상으로 쌓이는 잔고는 300 까지 — 넘는 만큼은 안 들어온다(2026-10-14, 손님·계정 공통, socket/deguri.js WALLET_MAX).
 *     손님은 방에 들어오면 200코인, 한 판 +10, 머문 5분마다 +10, 산 스킨·장착은 그 방에서만 유효하고 나가면 전부 사라진다(사용자 2026-09-22: 1회용).
 *   - 장착 스킨 조회(getEquippedSkinFor) — 동물마다 따로 장착된다. js/deguri.js 가 선택 버튼 아이콘·배지에 쓴다
 *
 * 공정성: 스킨·풍선 모두 순수 외형. 서버(socket/deguri.js)가 소유를 확인해 공에 얹고(시뮬 뒤), 클라는 id 만 보낸다.
 *   Math.random() 미사용. 명세: docs/goal/deguri-skins-all-creatures.md, docs/goal/deguri-balloon-accessory.md
 *
 * CSS: 상점 모달(.hshop-*)은 horse-shop.css 공통 — deguri.css 가 --horse-* 변수를 deguri 색으로 alias.
 */
(function () {
    'use strict';

    var CATALOG_URL = '/config/deguri/cosmetics.json';
    var SKIN_SLOT = 'deguri_skin';
    var BALLOON_SLOT = 'deguri_balloon';
    var ICON_PX = 56;
    var RARITY_RANK = { legend: 0, epic: 1, rare: 2, common: 3 };   // 목록 순서 — 높은 등급 먼저
    var _socket = null;
    var _roomEquip = {};   // { slot: id } — 이 방에서 서버가 확인해 준 장착값. 페이지 수명 = 방 수명(나가면 /game 으로 이동)

    // 크리스마스 이벤트(관리자 이벤트 1225) 동안 둥둥라이더는 모두 이 스킨이라 고를 수 없다 — 상점·옷장·뽑기에서 스킨 장착을 뺀다. 값은 js/balloon.js 가 서버에서 받는다(데구리 방에는 없다)
    function eventSkin() { return window.deguriState && deguriState.christmas ? 'xmas' : null; }

    // 동물 없는 스킨 카드(기본 모습)에 그릴 동물: 동물 칩 → 그 동물, 전체 → 내가 고른 동물. 없으면 null(이모지)
    function baseCreatureForPreview(item) {
        if (item.id !== 'deguri_skin_none') return null;
        var g = typeof ShopModule.getGroupFilter === 'function' ? ShopModule.getGroupFilter() : 'all';
        if (g && g !== 'all') return g;
        var picks = (window.deguriState && deguriState.picks) || {};
        return picks[window.currentUser] || null;
    }

    // 테마 목록 = 카탈로그 스킨의 theme 글자를 모은 것. 새 스킨에 "theme": "이름" 만 적으면 테마 탭에 묶음이 생긴다(따로 등록할 곳 없음).
    // 순서는 최근에 추가된 테마 먼저(카탈로그는 새 스킨을 뒤에 붙인다)
    function themeList() {
        var skins = (ShopModule.getCatalog() || {})[SKIN_SLOT] || [], seen = {}, out = [];
        skins.forEach(function (it) {
            if (!it.theme || !it.creature || seen[it.theme]) return;
            seen[it.theme] = true; out.unshift(it.theme);
        });
        return out;
    }

    // ── 미리보기 빌더 (스킨 = 시트 idle 첫 칸 / 풍선 = 스프라이트 한 장) ──
    function buildItemPreview(slot, item) {
        var box = document.createElement('div');
        box.className = 'mshop-preview';
        box.setAttribute('aria-hidden', 'true');
        var R = window.deguriRendererForShop;   // js/deguri.js 가 렌더러 생성 후 노출
        var cv = null;
        var baseCreature = item.creature ? null : baseCreatureForPreview(item);
        if (baseCreature && R && typeof R.drawCreatureIcon === 'function') {
            // '전부 기본 모습' — 동물 탭이면 그 동물, 전체 탭이면 내가 고른 동물의 기본 모습(스킨 없음)
            cv = document.createElement('canvas');
            cv.width = ICON_PX; cv.height = ICON_PX; cv.className = 'mshop-icon';
            R.drawCreatureIcon(cv, baseCreature, 0, null);
        } else if (item.creature && R && typeof R.drawCreatureIcon === 'function') {
            cv = document.createElement('canvas');
            cv.width = ICON_PX; cv.height = ICON_PX; cv.className = 'mshop-icon';
            R.drawCreatureIcon(cv, item.creature, 0, item.skin);   // 시트 미로드면 기본 시트/원 폴백(렌더러가 처리)
        } else if (item.sprite && R && typeof R.drawBalloonIcon === 'function') {
            cv = document.createElement('canvas');
            cv.width = ICON_PX; cv.height = ICON_PX; cv.className = 'mshop-icon';
            R.drawBalloonIcon(cv, item.sprite);   // 미로드면 로드 뒤 렌더러가 다시 그린다
        }
        if (cv) { box.appendChild(cv); return box; }
        var glyph = document.createElement('span');
        glyph.className = 'mshop-glyph';
        glyph.textContent = item.emoji || '🐾';
        box.appendChild(glyph);
        return box;
    }

    // 소유/구매 상태: defaultOwned 또는 소유면 owned. 에픽·전설 스킨은 코인이 아니라 자유이용권(ticketCost 장)으로 받는다 — 서버 socket/deguri.js TICKET_COST 와 같은 값
    var TICKET_COST = { epic: 3, legend: 5 };
    function itemState(item) {
        var wallet = ShopModule.getWallet();
        var owned = !!item.defaultOwned || wallet.owned.indexOf(item.id) !== -1;
        if (owned) return { owned: true, buyable: true };
        return { owned: false, buyable: true, ticketCost: item.creature ? (TICKET_COST[item.rarity] || 0) : 0 };
    }

    // 지갑(deguri:shop:get) 조회 — 서버가 준 equipped 가 장착값의 권위. 로그인 불필요(손님은 방 지갑)
    function walletRequest(done) {
        if (!_socket) return done(null);
        _socket.emit('deguri:shop:get', {}, function (res) { done(res); });
    }
    // 구매(deguri:shop:buy) — 계정 또는 방 지갑에서 차감. 응답 { ok, balance, owned } 은 shop:buy 와 같은 형식
    function buyRequest(id, done) {
        if (!_socket) return done(null);
        _socket.emit('deguri:shop:buy', { cosmeticId: id }, function (res) { done(res); });
    }
    // 자유이용권으로 받기(deguri:ticket:redeem) — 응답 { ok, gauge, tickets, owned }
    function redeemRequest(id, done) {
        if (!_socket) return done(null);
        _socket.emit('deguri:ticket:redeem', { cosmeticId: id }, function (res) { done(res); });
    }
    // 지갑을 받을 때마다 방 장착값을 서버 값으로 맞춘다(getEquippedSkinFor·선택 버튼 배지 기준)
    function applyRoomEquip(wallet) {
        _roomEquip = Object.assign({}, (wallet || ShopModule.getWallet()).equipped || {});
    }
    // [장착]/[해제] 클릭 → 서버에 저장(로그인 계정은 계정에, 손님은 방에만). done(equippedMap) 성공 / done(null) 실패
    // item 은 클릭한 카드. 동물 스킨은 동물마다 칸이 따로라, 해제할 때 어느 칸을 비울지 creature 로 알려 준다.
    function equipRequest(slot, id, done, item) {
        if (!_socket) return done(null, 'room');
        var msg = { slot: slot, cosmeticId: id };
        if (slot === SKIN_SLOT && !id && item && item.creature) msg.creature = item.creature;
        _socket.emit('deguri:equip', msg, function (res) {
            if (!res || !res.ok) return done(null, res && res.reason);
            _roomEquip = Object.assign({}, res.equipped || {});   // 서버가 돌려준 슬롯 전체가 권위
            done(Object.assign({}, _roomEquip));
        });
    }
    // 장착이 서버(방)에 반영된 뒤 — 선택 버튼 배지·아이콘 갱신(출발대는 서버가 stateUpdated 로 뿌린다)
    function onEquipApplied() {
        if (typeof window.onDeguriSkinChanged === 'function') window.onDeguriSkinChanged();
    }

    // 상점 하위 탭(슬롯 탭바 대신): 전체 = 두 슬롯 다(동물 칩) · 테마 = 스킨을 테마별 묶음 · 야식 = 야식 슬롯만
    var SHOP_TABS = [
        { key: 'all', label: '전체', slots: [SKIN_SLOT, BALLOON_SLOT], chips: 'creature' },
        { key: 'theme', label: '테마', slots: [SKIN_SLOT], sections: 'theme' },
        { key: 'snack', label: '야식', slots: [BALLOON_SLOT] }
    ];

    // ── ShopModule 설정 등록 ───────────────────────────────
    ShopModule.init({
        mountId: 'deguriShopMount',
        catalogUrl: CATALOG_URL,
        title: '꾸미기 상점',
        subtitle: '데구리 · 동물 스킨 · 야식',
        autoEquipOnBuy: true,         // 사면 바로 장착(사용자 2026-09-23) — 옷장에 다시 들어가 장착할 필요 없음
        closet: true,                 // 상점(구매)·옷장(장착) 분리 — 데구리만(사용자 2026-09-22). 상점 카드에는 장착 버튼이 없고, 옷장은 소유 스킨만
        roomWallet: true,             // 지갑을 데구리 이벤트로 받는다(wallet:get 대신) — 로그인 계정이면 서버가 계정 지갑을, 손님이면 방 1회용 지갑(입장 200코인·나가면 소멸)을 준다
        closetTitle: '옷장',
        closetSubtitle: '데구리 · 내 꾸미기 장착',
        slots: [{ key: SKIN_SLOT, label: '동물 스킨' }, { key: BALLOON_SLOT, label: '🍔 야식' }],
        get shopTabs() { return eventSkin() ? SHOP_TABS.slice(2) : SHOP_TABS; },   // 이벤트 동안은 야식만
        tickets: true,                // 상점 위에 자유이용권 상태 줄 + 에픽·전설은 이용권으로 받기(docs/goal/deguri-free-pass-tickets.md)
        coinShopOpen: true,   // 공통 COIN_SHOP_COMING_SOON 게이트를 데구리만 연다(사용자 2026-09-22) — 다른 게임 코인샵은 그대로 준비 중
        hooks: {
            noticeText: function () { return ''; },   // 안내 상자 없음(사용자 2026-09-22: 설명 문구 제거) — 공유 셸이 '' 면 상자를 안 그린다
            // 그룹 기준 둘 — 'creature'(전체 탭·옷장의 칩: 고슴도치/돼지/…) · 'theme'(테마 탭의 묶음: 5090/수영복/…)
            // 동물: 순서는 선택 버튼 순서(DEGURI_CREATURES), 이름은 렌더러 CREATURE_NAMES(돼지 등). 테마: themeList()
            groups: function (mode) {
                if (mode === 'theme') return themeList().map(function (name) { return { key: name, label: name }; });
                var names = (window.DeguriRender && DeguriRender.CREATURE_NAMES) || {};
                var order = (typeof window.DEGURI_CREATURES !== 'undefined' && window.DEGURI_CREATURES) || Object.keys(names);
                return order.map(function (c) { return { key: c, label: names[c] || c }; });
            },
            // 테마 기준: 테마 없는 스킨은 ''(어느 묶음에도 안 걸려 테마 탭에 안 보인다). 동물 없는 항목(기본 카드·야식)은 null = 어느 동물 칩에서도 보인다
            itemGroup: function (item, mode) {
                if (mode === 'theme') return item.creature ? (item.theme || '') : null;
                return item.creature || null;
            },
            // 칩 아이콘 — 동물 칩만(테마는 묶음 제목이라 칩이 없다): 그 동물 기본 시트의 서 있는 얼굴(선택 버튼과 같은 그림)
            groupIcon: function (key) {
                var R = window.deguriRendererForShop;
                if (!R || typeof R.drawCreatureIcon !== 'function') return null;
                var cv = document.createElement('canvas'); cv.width = 40; cv.height = 40; cv.className = 'mshop-chip-icon';
                R.drawCreatureIcon(cv, key, 0, null);
                // 동물 칩은 그림만(css/deguri.css .mshop-chip-icon--creature) — 이름은 마우스를 올리면
                cv.classList.add('mshop-chip-icon--creature');
                cv.title = (DeguriRender.CREATURE_NAMES && DeguriRender.CREATURE_NAMES[key]) || key;
                return cv;
            },
            // 스킨 목록 순서(docs/goal/deguri-shop-declutter-common-tier.md): 지금 고른 동물 먼저 → 선택 버튼 순서(DEGURI_CREATURES) → 동물 안에서는 전설→일반.
            // 상점 뷰에서는 기본 제공 카드('기본'·야식 '없음')를 뺀다(살 게 아니다) — 옷장에서는 "벗기"라 맨 앞에 남긴다. 공유 셸(shop-shared.js)에는 이 정렬 훅만 있다
            sortItems: function (items, ctx) {
                if (ctx.view === 'shop') items = items.filter(function (it) { return !it.defaultOwned; });
                if (ctx.slot !== SKIN_SLOT) return items;
                var picks = (window.deguriState && deguriState.picks) || {}, mine = picks[window.currentUser];
                var order = (typeof window.DEGURI_CREATURES !== 'undefined' && window.DEGURI_CREATURES) || [];
                if (order.length) items = items.filter(function (it) { return !it.creature || order.indexOf(it.creature) >= 0; });   // 숨긴 동물(아르마딜로·공벌레)의 스킨은 상점·옷장 어느 탭에도 안 보인다
                function rank(it) { var i = order.indexOf(it.creature); return (it.creature === mine ? -1 : (i < 0 ? order.length : i)) * 10 + RARITY_RANK[it.rarity]; }
                var base = items.filter(function (it) { return !it.creature; });
                var skins = items.filter(function (it) { return it.creature; }).map(function (it, i) { return { it: it, i: i, r: rank(it) }; });
                skins.sort(function (a, b) { return a.r - b.r || a.i - b.i; });   // 같은 순위는 카탈로그 순서
                return base.concat(skins.map(function (s) { return s.it; }));
            },
            buildPreview: buildItemPreview,
            // 옷장 탭 본문 = 단독판 옷장 이식(무대·보유/미보유, js/deguri-closet.js). 파일이 없으면 셸 기본 본문
            buildClosetBody: function (api) { return window.DeguriCloset ? DeguriCloset.build(api) : null; },
            itemState: itemState,
            walletRequest: walletRequest,
            buyRequest: buyRequest,
            redeemRequest: redeemRequest,
            equipRequest: equipRequest,
            onEquipApplied: onEquipApplied,
            onWalletRefreshed: applyRoomEquip   // 상점/옷장을 열 때마다 서버 방 장착값으로 동기화
        }
    });

    // ── 공개 API ──────────────────────────────────────────
    window.DeguriShop = {
        connect: function (socket) { _socket = socket; ShopModule.connect(socket); },
        authenticate: function (token, done) { ShopModule.authenticate(token, done); },
        loadCatalog: function () { return ShopModule.loadCatalog(); },
        openShop: function () { if (window.DeguriCloset) DeguriCloset.reset(); ShopModule.openShop(); },
        openCloset: function () { if (window.DeguriCloset) DeguriCloset.reset(); ShopModule.openCloset(); },
        closeShop: function () { ShopModule.closeShop(); },
        isAuthed: function () { return ShopModule.isAuthed(); },
        // 서버가 requestState 응답에 실어 준 내 방 장착값 { slot: id }(새로고침 재입장 동기화). undefined 면 무시
        syncRoomEquip: function (map) {
            if (map === undefined) return;
            _roomEquip = Object.assign({}, map || {});
            if (typeof window.onDeguriSkinChanged === 'function') window.onDeguriSkinChanged();
        },
        // 그 동물에 장착된 스킨 접미사 | null. 스킨은 동물마다 따로 장착되므로(사용자 2026-09-23) 동물을 받아서 찾는다.
        // 선택 버튼 아이콘/배지용 — 서버 판정과 무관한 미리보기.
        eventSkin: eventSkin,
        getEquippedSkinFor: function (creature) {
            if (eventSkin()) return eventSkin();
            var ids = _roomEquip[SKIN_SLOT];
            if (!ids) return null;
            if (!Array.isArray(ids)) ids = [ids];
            for (var i = 0; i < ids.length; i++) {
                var item = ShopModule.getCatalogItem(ids[i]);
                if (item && item.creature === creature && item.skin) return item.skin;
            }
            return null;
        }
    };
})();
