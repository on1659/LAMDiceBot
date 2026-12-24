// 관리자 화면(admin.html)의 통계·코인·스킨·게시판 탭 — /api/admin/stats, /api/admin/board 를 읽어 그린다. 숫자는 db/admin-stats.js
const ADMIN_GAME_NAMES = {
    'dice': '주사위', 'roulette': '룰렛', 'horse-race': '경마', 'ladder': '사다리', 'deguri': '데구리',
    'balloon': '둥둥라이더', 'derby': '데리스', 'spin-arena': '회전칼날'
};
const adminGameName = type => ADMIN_GAME_NAMES[type] || '기타 게임';

const AdminStats = (function () {
    const $ = id => document.getElementById(id);
    const num = n => Number(n || 0).toLocaleString('ko');
    const percent = (n, total) => total ? Math.round(n / total * 100) + '%' : '-';
    const DAY_MS = 86400000, KST_MS = 9 * 3600000;

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    // rows = 칸 값(글자 또는 요소)의 배열
    function table(id, heads, rows, empty) {
        const box = $(id);
        box.replaceChildren();
        if (!rows.length) return box.append(el('div', 'empty-state', empty));
        const t = el('table'), head = el('tr'), body = el('tbody');
        heads.forEach(h => head.append(el('th', '', h)));
        rows.forEach(cells => {
            const tr = el('tr');
            cells.forEach(c => { const td = el('td'); td.append(c); tr.append(td); });
            body.append(tr);
        });
        t.append(el('thead'), body);
        t.tHead.append(head);
        box.append(t);
    }

    function cards(id, list) {
        $(id).replaceChildren(...list.map(([label, value]) => {
            const box = el('div', 'stat-box');
            box.append(el('div', 'num', value), el('div', 'label', label));
            return box;
        }));
    }

    // 세로 막대 그래프 — rows: [{ label, value }]. 막대 하나하나가 손가락·키보드로도 짚인다
    function bars(id, rows, unit, tickEvery) {
        const box = $(id), max = Math.max(1, ...rows.map(r => r.value));
        const tip = el('div', 'chart-tip'), plot = el('div', 'chart-plot'), axis = el('div', 'chart-axis');
        tip.hidden = true;
        const show = (col, r) => {
            tip.textContent = `${r.label} · ${num(r.value)}${unit}`;
            tip.hidden = false;
            const left = col.offsetLeft + col.offsetWidth / 2 - tip.offsetWidth / 2;
            tip.style.left = Math.max(0, Math.min(left, box.clientWidth - tip.offsetWidth)) + 'px';
        };
        rows.forEach((r, i) => {
            const col = el('div', 'chart-col'), bar = el('div', 'chart-bar');
            col.tabIndex = 0;
            col.setAttribute('role', 'img');
            col.setAttribute('aria-label', `${r.label} ${num(r.value)}${unit}`);
            bar.style.height = r.value / max * 100 + '%';
            col.append(bar);
            col.addEventListener('pointerenter', () => show(col, r));
            col.addEventListener('focus', () => show(col, r));
            col.addEventListener('blur', () => { tip.hidden = true; });
            plot.append(col);
            axis.append(el('span', '', (rows.length - 1 - i) % tickEvery === 0 ? r.label : ''));
        });
        plot.addEventListener('pointerleave', () => { tip.hidden = true; });
        box.replaceChildren(el('div', 'chart-max', `최고 ${num(Math.max(0, ...rows.map(r => r.value)))}${unit}`), plot, axis, tip);
    }

    function ratio(value, total) {
        const wrap = el('div', 'ratio'), track = el('div', 'ratio-track'), fill = el('div', 'ratio-fill');
        fill.style.width = (total ? value / total * 100 : 0) + '%';
        track.append(fill);
        wrap.append(track, el('span', '', percent(value, total)));
        return wrap;
    }

    const stamp = at => at ? new Date(at).toLocaleString('ko', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';

    function render(d) {
        // ─── 통계 탭 ───
        const today = Date.now() + KST_MS;
        const dates = Array.from({ length: d.days }, (_, i) => new Date(today - (d.days - 1 - i) * DAY_MS).toISOString().slice(0, 10));
        const short = date => Number(date.slice(5, 7)) + '/' + Number(date.slice(8));
        const visits = Object.fromEntries(d.visitors.daily.map(r => [r.day, r.n]));
        const daily = {}, games = {};
        let played = 0, people = 0, inServer = 0;
        d.plays.forEach(p => {
            const day = daily[p.day] || (daily[p.day] = { n: 0, people: 0 }), game = games[p.game] || (games[p.game] = { n: 0, people: 0 });
            [day, game].forEach(o => { o.n += p.n; o.people += p.people; });
            played += p.n; people += p.people; inServer += p.in_server;
        });
        const tick = Math.ceil(d.days / 7);

        cards('visitCards', [['오늘 온 사람', num(d.visitors.dau)], ['최근 7일', num(d.visitors.wau)], ['최근 30일', num(d.visitors.mau)], ['오늘 처음 온 사람', num(d.visitors.fresh)]]);
        bars('visitChart', dates.map(x => ({ label: short(x), value: visits[x] || 0 })), '명', tick);

        cards('playCards', [['게임 판 수', num(played)], ['한 판 평균 인원', played ? (people / played).toFixed(1) + '명' : '-'], ['서버 방 비율', percent(inServer, played)], ['새로 가입', num(d.signups)]]);
        bars('playChart', dates.map(x => ({ label: short(x), value: (daily[x] || { n: 0 }).n })), '판', tick);
        const byHour = Object.fromEntries(d.hours.map(h => [h.hour, h.n]));
        bars('hourChart', Array.from({ length: 24 }, (_, h) => ({ label: h + '시', value: byHour[h] || 0 })), '판', 6);

        table('dailyTable', ['날짜', '온 사람', '판 수', '참가자'],
            dates.slice().reverse().map(x => [x, num(visits[x]), num((daily[x] || {}).n), num((daily[x] || {}).people)]), '');
        table('gameTable', ['게임', '판 수', '비중', '평균 인원', '전체 기간'],
            d.playTotals.slice().sort((a, b) => ((games[b.game] || {}).n || 0) - ((games[a.game] || {}).n || 0) || b.n - a.n).map(t => {
                const g = games[t.game] || { n: 0, people: 0 };
                return [adminGameName(t.game), num(g.n), ratio(g.n, played), g.n ? (g.people / g.n).toFixed(1) + '명' : '-', num(t.n) + '판'];
            }), '아직 끝난 게임이 없어요');
        table('menuTable', ['메뉴', '주문'], d.menus.map(m => [m.menu, num(m.n)]), '아직 주문이 없어요');
        table('adTable', ['화면', '횟수'], d.ads.map(a => [a.page, num(a.n)]), '기록이 없어요');

        // ─── 현황 탭 ───
        table('recentGames', ['시각', '게임', '인원', '서버'], d.recent.map(r => [stamp(r.at), adminGameName(r.game), num(r.people) + '명', r.server || '자유 방']), '아직 끝난 게임이 없어요');

        // ─── 코인·스킨 탭 ───
        const c = d.coins;
        cards('coinCards', [['코인 기록이 있는 계정', num(c.people)], ['받은 코인', num(c.earned)], ['쓴 코인', num(c.spent)], ['뽑기', num(c.pulls) + '번'], ['뽑기 중복', percent(c.dups, c.pulls)], ['바로 산 것', num(c.buys) + '개']]);
        table('skinTable', ['스킨·꾸미기', '가진 사람'], d.skins.map(s => [s.name, num(s.n) + '명']), '아직 가진 사람이 없어요');
        table('voteTable', ['게임', '좋아요', '별로예요', '저장'], d.votes.map(v => [adminGameName(v.game), num(v.up), num(v.down), num(v.saved)]), '');

        document.querySelectorAll('.days-btn').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.days) === d.days));
    }

    let request = 0;
    async function load(days) {
        const mine = ++request, error = $('statsError');
        try {
            const res = await fetch('/api/admin/stats?days=' + days, { headers: { 'x-admin-token': adminToken } });
            const body = await res.json();
            if (mine !== request) return;   // 기간을 연달아 누르면 마지막 것만 그린다
            error.textContent = res.ok ? '' : (body.error || '통계를 불러오지 못했어요');
            if (res.ok) render(body.data);
        } catch (e) { if (mine === request) error.textContent = '통계를 불러오지 못했어요'; }
    }

    async function loadBoard() {
        try {
            const res = await fetch('/api/admin/board', { headers: { 'x-admin-token': adminToken } });
            if (!res.ok) return;
            const posts = (await res.json()).data;
            $('boardList').replaceChildren(...posts.map(p => {
                const item = el('details', 'board-post'), head = el('summary');
                head.append(el('b', '', p.title), el('span', 'board-meta', `${p.userName} · ${p.date} ${p.time}`));
                item.append(head, el('p', '', p.content));
                return item;
            }));
            if (!posts.length) $('boardList').append(el('div', 'empty-state', '글이 없어요'));
        } catch (e) {}
    }

    return { load, loadBoard };
})();
