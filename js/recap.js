// 서버별 2026 결산 (recap.html) — 명세 docs/goal/server-year-recap.md
// /api/recap/{serverId} 를 한 번 불러 처음 · 스토리 · 서버 전체 세 화면을 그린다.
(function () {
    'use strict';

    const SLIDE_MS = 7000;          // 스토리 한 장이 머무는 시간
    const COPIED_MS = 1600;         // '복사했어요'가 보이는 시간
    const COUNT_MS = 900;           // 큰 숫자가 올라가는 시간
    const MIN_RATE_GAMES = 10;      // 당첨률로 별명·상을 주는 최소 판 수
    const MIN_ATTEND_DAYS = 5;      // 개근왕 별명 최소 논 날
    const MIN_OWL_GAMES = 5;        // 올빼미 최소 새벽 판 수
    const OWL_SHARE = 0.25;         // 올빼미 별명: 새벽 판 비율
    const OWL_END_HOUR = 6;         // 새벽 = 0시~5시대
    const MASTER_SHARE = 0.6;       // '{게임} 장인': 한 게임 비율
    const MIN_FAVORITE_GAMES = 3;   // 슬라이드별 최소 데이터
    const MIN_PICKED_GAMES = 5;
    const MIN_STREAK = 2;
    const MIN_HABIT_GAMES = 5;
    const MIN_BUSY_DAY = 2;
    const MIN_BUDDY = 2;
    const MAX_GAME_ROWS = 6;
    const TABLE_ROWS = 10;          // 비교 표에 먼저 보이는 사람 수
    const TOP_N = 5;
    const ACCENTS = 8;              // recap.css --who-0..7
    const PET_SPEED = 34;           // 동물 걸음 px/초
    const PET_SPACE = 90;           // 바닥에서 한 마리가 차지하는 폭

    const GAMES = {
        dice: '주사위', horse: '경마', roulette: '룰렛', ladder: '사다리타기',
        deguri: '데구리', balloon: '둥둥라이더', derby: '데리스', 'spin-arena': '회전 칼날', etc: '기타 게임'
    };
    const VEHICLES = {
        car: '자동차', rocket: '로켓', bird: '새', boat: '보트', bicycle: '자전거',
        rabbit: '토끼', turtle: '거북이', eagle: '독수리', scooter: '킥보드', helicopter: '헬리콥터', horse: '말',
        knight: '기사', dinosaur: '공룡', ninja: '닌자', crab: '게'
    };
    const PETS = ['hamster', 'hedgehog', 'panda', 'penguin', 'rabbit', 'raccoon', 'ribbonpig', 'turtle', 'cat', 'pufferfish'];
    const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

    const $ = id => document.getElementById(id);
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const serverId = location.pathname.split('/')[2];
    let data = null;
    let serverDrawn = false;

    // ---------- 작은 도구 ----------
    // 글자는 append 로만 들어간다 — 서버에서 온 이름·메뉴가 HTML 로 해석되지 않는다
    function el(tag, cls, ...kids) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        node.append(...kids);
        return node;
    }
    function button(cls, label, onClick) {
        const b = el('button', cls, label);
        b.type = 'button';
        b.addEventListener('click', onClick);
        return b;
    }
    const sum = list => list.reduce((a, b) => a + b, 0);
    const num = n => n.toLocaleString('ko-KR');
    const percent = (picked, games) => Math.round(picked / games * 100);
    const peak = list => list.indexOf(Math.max(...list));
    const owlGames = p => sum(p.byHour.slice(0, OWL_END_HOUR));
    // 날짜는 이미 한국 시각 문자열 — 잘라서만 쓴다
    const day = s => `${+s.slice(5, 7)}월 ${+s.slice(8, 10)}일`;
    const weekdayOf = s => WEEKDAYS[new Date(Date.UTC(+s.slice(0, 4), s.slice(5, 7) - 1, +s.slice(8, 10))).getUTCDay()];
    function hash(name) {
        let h = 7;
        for (const ch of name) h = (h * 31 + ch.codePointAt(0)) >>> 0;
        return h;
    }
    const accent = name => `var(--who-${hash(name) % ACCENTS})`;
    const petOf = name => PETS[(hash(name) >>> 4) % PETS.length];

    // [{game, n}] — 모르는 게임은 '기타 게임' 하나로 합쳐 많은 순
    function mergeGames(pairs) {
        const merged = {};
        for (const [game, n] of pairs) {
            const key = Object.hasOwn(GAMES, game) ? game : 'etc';
            merged[key] = (merged[key] || 0) + n;
        }
        return Object.entries(merged).map(([game, n]) => ({ game, n })).filter(g => g.n > 0).sort((a, b) => b.n - a.n);
    }
    const gamesOf = p => mergeGames(Object.entries(p.byGame).map(([game, v]) => [game, v.games]));

    function gameRows(list) {
        return list.map(g => barRow(GAMES[g.game], g.n / list[0].n, num(g.n), `var(--game-${g.game})`));
    }
    function barRow(label, ratio, value, color) {
        const fill = el('i');
        fill.style.setProperty('--w', `${ratio * 100}%`);
        if (color) fill.style.setProperty('--c', color);
        return el('div', 'row', el('span', '', label), el('div', 'track', fill), el('span', 'num', value));
    }
    function countUp(node, value) {
        if (calm) { node.textContent = num(value); return; }
        const start = performance.now();
        (function tick(now) {
            const t = Math.min(1, Math.max(0, (now - start) / COUNT_MS));
            node.textContent = num(Math.round(value * (1 - Math.pow(1 - t, 3))));
            if (t < 1) requestAnimationFrame(tick);
        })(start);
    }

    // ---------- 동물 ----------
    function pet(kind, state) {
        const node = el('i', `pet ${state}`);
        node.setAttribute('aria-hidden', 'true');
        node.style.backgroundImage = `url(/assets/deguri/creatures/${kind}${state === 'walk' ? '-walk' : ''}.webp)`;
        return node;
    }
    function ring(name) {
        const node = el('span', 'ring', pet(petOf(name), ''));
        node.style.setProperty('--pc', accent(name));
        return node;
    }
    let petTimers = [];
    function stopPets() {
        petTimers.forEach(clearTimeout);
        petTimers = [];
    }
    // 바닥을 걷다 서다 한다. 걸음은 순번·걸음 수로 정해진다(무작위 아님)
    function roam(field, kinds) {
        const count = Math.min(kinds.length, Math.max(1, Math.floor(field.clientWidth / PET_SPACE)));
        const vary = (i, step) => { const v = Math.sin(i * 12.99 + step * 78.23) * 43758.5; return v - Math.floor(v); };
        field.replaceChildren();
        for (let i = 0; i < count; i++) {
            const body = pet(kinds[i], 'idle');
            const mover = el('div', 'mover', body);
            field.append(mover);
            const room = () => field.clientWidth - mover.offsetWidth;
            let x = room() * (i + .5) / count;
            let step = 0;
            mover.style.transform = `translateX(${x}px)`;
            if (calm) continue;
            const later = (fn, ms) => petTimers.push(setTimeout(fn, ms));
            const rest = () => {
                const flipped = body.classList.contains('flip');
                body.className = `pet idle${flipped ? ' flip' : ''}`;
                body.style.backgroundImage = `url(/assets/deguri/creatures/${kinds[i]}.webp)`;
                later(walk, 900 + vary(i, ++step) * 2600);
            };
            const walk = () => {
                const to = room() * vary(i, ++step);
                const time = Math.abs(to - x) / PET_SPEED;
                body.className = `pet walk${to < x ? ' flip' : ''}`;
                body.style.backgroundImage = `url(/assets/deguri/creatures/${kinds[i]}-walk.webp)`;
                mover.style.transition = `transform ${time}s linear`;
                mover.style.transform = `translateX(${to}px)`;
                x = to;
                later(rest, time * 1000);
            };
            later(walk, 300 + vary(i, 0) * 1800);
        }
    }
    const petsFrom = name => PETS.map((_, i) => PETS[(PETS.indexOf(petOf(name)) + i) % PETS.length]);

    // ---------- 화면 전환 ----------
    function show(view) {
        stopPets();
        ['message', 'home', 'story', 'server'].forEach(id => { $(id).hidden = id !== view; });
        scrollTo(0, 0);
    }
    function back() {
        if (document.referrer && new URL(document.referrer).origin === location.origin) history.back();
        else location.href = '/';
    }
    function message(text, canRetry) {
        $('messageText').textContent = text;
        $('retry').hidden = !canRetry;
        show('message');
    }

    async function load() {
        message('결산을 불러오는 중이에요', false);
        try {
            const res = await fetch(`/api/recap/${serverId}`);
            if (!res.ok) throw new Error(`recap ${res.status}`);
            data = await res.json();
        } catch (e) {
            message('결산을 불러오지 못했어요', true);
            return;
        }
        if (data.totals.sessions === 0) message('아직 2026년 기록이 없어요', false);
        else drawHome();
    }

    // ---------- 처음 ----------
    function viewerName() {
        try { return JSON.parse(localStorage.getItem('userAuth')).name; } catch (e) { return null; }
    }
    function drawHome() {
        const mine = data.players.find(p => p.name === viewerName());
        const others = data.players.filter(p => p !== mine);
        $('homeEyebrow').textContent = `${data.serverName} · ${data.year}`;
        $('openMine').hidden = !mine;
        $('openMine').onclick = () => openStory(mine);
        $('pickBox').hidden = !others.length;
        $('pickTitle').textContent = mine ? '다른 사람 결산' : '누구 결산을 볼까요?';
        $('pickList').replaceChildren(...others.map(p => {
            const b = button('', '', () => openStory(p));
            b.style.setProperty('--pc', accent(p.name));
            b.append(ring(p.name), el('span', 'nm', p.name), el('span', 'n', `${num(p.games)}판`));
            return b;
        }));
        show('home');
        roam($('homeField'), PETS);
    }

    // ---------- 스토리 ----------
    function nickname(p) {
        const all = data.players;
        const rated = all.filter(x => x.games >= MIN_RATE_GAMES);
        const rate = x => x.picked / x.games;
        const average = serverRate();
        const most = all.reduce((a, b) => b.activeDays > a.activeDays ? b : a);
        if (p === most && p.activeDays >= MIN_ATTEND_DAYS) return '개근왕';
        if (rated.includes(p)) {
            if (rate(p) > average && rate(p) === Math.max(...rated.map(rate))) return '당첨 단골';
            if (rate(p) < average && rate(p) === Math.min(...rated.map(rate))) return '생존 전문가';
        }
        if (owlGames(p) >= MIN_OWL_GAMES && owlGames(p) / p.games >= OWL_SHARE) return '올빼미';
        const top = gamesOf(p)[0];
        if (p.games >= MIN_RATE_GAMES && top.game !== 'etc' && top.n / p.games >= MASTER_SHARE) return `${GAMES[top.game]} 장인`;
        return '꾸준한 참가자';
    }
    const serverRate = () => sum(data.players.map(p => p.picked)) / sum(data.players.map(p => p.games));

    function huge(value, unit) {
        const n = el('span');
        countUp(n, value);
        return el('div', 'huge', n, el('small', '', unit));
    }

    // 데이터가 모자란 장은 만들지 않는다. 각 장은 보일 때 build() 로 그린다
    function buildSlides(p) {
        const slides = [];
        const add = (build, opts) => slides.push(Object.assign({ build }, opts));
        const games = gamesOf(p);

        add(() => [
            el('p', '', data.serverName),
            el('div', 'halo', pet(petOf(p.name), 'idle')),
            el('h2', 'huge word', p.name),
            el('p', '', `${data.year}년 결산`)
        ], { center: true });

        add(() => {
            const rank = 1 + data.players.filter(x => x.games > p.games).length;
            const lines = [el('h2', '', '올해 함께한 판'), huge(p.games, '판')];
            if (data.players.length > 1) lines.push(el('h2', '', `${num(data.players.length)}명 중 `, el('em', '', `${rank}위`)));
            lines.push(el('p', '', `첫 판은 ${day(p.firstAt)}`));
            return lines;
        });

        if (p.games >= MIN_FAVORITE_GAMES) add(() => {
            const name = el('div', 'huge word', GAMES[games[0].game]);
            name.style.color = `var(--game-${games[0].game})`;
            return [el('h2', '', '제일 많이 한 게임'), name, el('div', 'rows', ...gameRows(games.slice(0, MAX_GAME_ROWS)))];
        });

        if (p.games >= MIN_PICKED_GAMES) add(() => {
            const average = Math.round(serverRate() * 100);
            if (!p.picked) return [el('h2', '', `${num(p.games)}판 동안`), el('div', 'huge word', '한 번도 안 뽑힘'), el('p', '', `서버 평균은 ${average}%`)];
            const mine = percent(p.picked, p.games);
            const top = Math.max(mine, average, 1);
            return [
                el('h2', '', '당첨된 횟수'), huge(p.picked, '번'),
                el('div', 'rows', barRow('내 당첨률', mine / top, `${mine}%`), barRow('서버 평균', average / top, `${average}%`, 'var(--muted)'))
            ];
        });

        const streaks = [[p.pickedStreak, '연속 당첨'], [p.safeStreak, '연속 생존']].filter(s => s[0] >= MIN_STREAK);
        if (streaks.length) add(() => [
            el('h2', '', '제일 길었던 연속 기록'),
            el('div', 'two', ...streaks.map(([n, label]) => el('div', '', el('b', 'num', num(n), el('small', '', '판')), el('span', '', label))))
        ]);

        if (p.games >= MIN_HABIT_GAMES && p.busiest.n >= MIN_BUSY_DAY) add(() => {
            const w = peak(p.byWeekday);
            const h = peak(p.byHour);
            const week = el('div', 'week', ...p.byWeekday.map((n, i) => {
                const bar = el('i');
                bar.style.setProperty('--h', `${n / p.byWeekday[w] * 100}%`);
                return el('div', i === w ? 'top' : '', bar, el('span', '', WEEKDAYS[i]));
            }));
            const clock = el('div', 'clock', ...p.byHour.map((n, i) => {
                const bar = el('i', i === h ? 'top' : '');
                bar.style.setProperty('--h', `${n / p.byHour[h] * 100}%`);
                return bar;
            }));
            return [
                el('h2', '', `${day(p.busiest.date)} ${weekdayOf(p.busiest.date)}요일, 하루에`), huge(p.busiest.n, '판'),
                el('p', '', `주로 ${WEEKDAYS[w]}요일 · ${h}시`), week, clock,
                el('div', 'axis', ...['0시', '6시', '12시', '18시'].map(t => el('span', '', t)))
            ];
        });

        const buddies = p.buddies.filter(b => b.n >= MIN_BUDDY);
        if (buddies.length) add(() => [
            el('h2', '', '제일 자주 만난 사람'),
            el('div', 'huge word', buddies[0].name),
            ...buddies.map(b => {
                const row = el('div', 'buddy', ring(b.name), el('b', '', b.name), el('span', 'num', `${num(b.n)}판`));
                row.style.setProperty('--pc', accent(b.name));
                return row;
            })
        ], { pets: buddies.map(b => petOf(b.name)) });

        const vehicle = p.vehicle && Object.hasOwn(VEHICLES, p.vehicle.id) ? p.vehicle : null;
        if (vehicle || p.menu) add(() => {
            const items = [el('h2', '', '올해의 취향')];
            if (vehicle) {
                const img = el('img');
                img.src = `/assets/horse-race/vehicles/${vehicle.id}/base-run-1.webp`;
                img.alt = '';
                items.push(el('div', 'taste', img, el('div', '', el('small', '', `경마에서 ${num(vehicle.n)}번 고름`), el('b', '', VEHICLES[vehicle.id]))));
            }
            if (p.menu) items.push(el('div', 'taste', el('div', '', el('small', '', `${num(p.menu.n)}번 주문`), el('b', '', p.menu.text))));
            return items;
        });

        add(() => [
            titleCard(p),
            el('div', 'endbtns',
                button('btn primary', '서버 결산 보기', openServer),
                button('btn', '다시 보기', () => go(0)),
                button('btn', '다른 사람 보기', drawHome))
        ], { noField: true });
        return slides;
    }

    function titleCard(p) {
        const games = gamesOf(p);
        const buddy = p.buddies.find(b => b.n >= MIN_BUDDY);
        const facts = [['판 수', `${num(p.games)}판`], ['논 날', `${num(p.activeDays)}일`], ['당첨', `${num(p.picked)}번`], ['당첨률', `${percent(p.picked, p.games)}%`], ['많이 한 게임', GAMES[games[0].game]]];
        if (buddy) facts.push(['짝꿍', buddy.name]);
        return el('div', 'title-card',
            el('div', 'halo small', pet(petOf(p.name), 'idle')),
            el('div', 'nick', nickname(p)),
            el('div', 'nm', p.name),
            el('div', 'facts', ...facts.map(([k, v]) => el('div', '', el('small', '', k), el('b', '', v)))));
    }

    // 서버 이야기 → 상 → 참여한 사람 한 명씩
    function buildServerSlides() {
        const t = data.totals;
        const slides = [];
        const add = (build, opts) => slides.push(Object.assign({ build }, opts));
        const games = mergeGames(data.byGame.map(g => [g.game, g.sessions]));

        add(() => [
            el('p', '', `${day(t.firstAt)} ~ ${day(t.lastAt)}`),
            el('div', 'halo', pet(petOf(data.serverName), 'idle')),
            el('h2', 'huge word', data.serverName),
            el('p', '', `${data.year}년 서버 결산`)
        ], { center: true });

        add(() => [el('h2', '', '올해 우리가 한 게임'), huge(t.sessions, '판'), el('p', '', `${num(t.players)}명이 ${num(t.activeDays)}일 동안 놀았어요`)]);

        add(() => {
            const name = el('div', 'huge word', GAMES[games[0].game]);
            name.style.color = `var(--game-${games[0].game})`;
            return [el('h2', '', '제일 많이 한 게임'), name, el('div', 'rows', ...gameRows(games.slice(0, MAX_GAME_ROWS)))];
        });

        add(() => [el('h2', '', '제일 바빴던 달'), huge(peak(data.byMonth) + 1, '월'), el('div', 'months', ...monthColumns())]);

        if (data.biggest) add(() => [el('h2', '', '제일 많이 모인 판'), huge(data.biggest.participants, '명'), el('p', '', day(data.biggest.at))]);

        if (data.topMenus.length) add(() => [
            el('h2', '', '제일 많이 주문한 메뉴'),
            el('div', 'huge word', data.topMenus[0].menu),
            el('p', '', `${num(data.topMenus[0].n)}번 주문`)
        ]);

        for (const a of awardList()) {
            const first = a.list[0];
            add(() => [
                el('h2', '', a.title),
                el('div', 'halo', pet(petOf(first.face), 'idle')),
                el('div', 'huge word', first.name),
                el('p', '', first.text)
            ], { center: true, who: first.face });
        }

        for (const p of data.players) {
            add(() => [titleCard(p)], { who: p.name, pets: [petOf(p.name)] });
        }

        add(() => [
            el('h2', '', `${data.year}년, 함께 놀아서 즐거웠어요`),
            el('div', 'endbtns',
                button('btn primary', '표로 자세히 보기', openLedger),
                button('btn', '다시 보기', () => go(0)),
                button('btn', '처음으로', drawHome))
        ], { center: true });
        return slides;
    }

    let slides = [];
    let at = 0;
    let owner = null;

    function openStory(p) {
        play(p.name, buildSlides(p));
    }
    function openServer() {
        play(data.serverName, buildServerSlides());
    }
    function play(name, list) {
        owner = name;
        slides = list;
        $('storyName').textContent = name;
        $('stage').style.setProperty('--slide-time', `${SLIDE_MS}ms`);
        setPaused(false);
        show('story');
        go(0);
    }
    function go(i) {
        if (i < 0 || i >= slides.length) return;
        at = i;
        const last = i === slides.length - 1;
        const s = slides[i];
        stopPets();
        $('stage').style.setProperty('--pc', accent(s.who || owner));
        $('bars').replaceChildren(...slides.map((_, k) => {
            const fill = el('b');
            // 마지막 장은 넘어갈 곳이 없으니 채운 채로 둔다
            const bar = el('i', k < i || (last && k === i) ? 'on' : k === i ? 'now' : '', fill);
            if (k === i) fill.addEventListener('animationend', () => go(at + 1));
            return bar;
        }));
        const kids = s.build();
        kids.forEach((kid, k) => kid.style.setProperty('--i', k));
        $('slide').className = `slide${s.center ? ' center' : ''}`;
        $('slide').replaceChildren(...kids);
        $('slide').scrollTop = 0;
        $('card').dataset.v = i % 4;
        $('cardField').hidden = !!s.noField;
        if (!s.noField) roam($('cardField'), s.pets || petsFrom(owner).slice(0, 1 + i % 3));
        $('page').textContent = `${i + 1} / ${slides.length}`;
        $('prev').disabled = i === 0;
        $('next').disabled = last;
        $('pause').hidden = last;
    }
    function setPaused(on) {
        $('stage').classList.toggle('paused', on);
        $('pause').textContent = on ? '이어보기' : '일시정지';
    }
    const togglePause = () => setPaused(!$('stage').classList.contains('paused'));

    // ---------- 서버 전체 표 ----------
    function openLedger() {
        show('server');
        if (!serverDrawn) drawServer();
        serverDrawn = true;
        roam($('heroField'), PETS);
    }
    function drawServer() {
        const t = data.totals;
        $('heroSpan').textContent = `${day(t.firstAt)} ~ ${day(t.lastAt)}`;
        $('heroTitle').append(`${data.serverName}, `, el('em', '', `${num(t.activeDays)}일`), ' 동안 이만큼 놀았다');

        const cells = [[`${num(t.sessions)}판`, '올해 한 게임'], [`${num(t.players)}명`, '함께한 사람'], [`${num(t.entries)}번`, '모두의 참여'], [`${num(t.activeDays)}일`, '논 날']];
        if (data.biggest) cells.push([`${num(data.biggest.participants)}명`, `가장 큰 판 · ${day(data.biggest.at)}`]);
        if (data.topMenus.length) cells.push([data.topMenus[0].menu, `최다 주문 · ${num(data.topMenus[0].n)}번`, 'text']);
        $('totals').append(...cells.map(([v, k, cls]) => el('div', '', el('b', cls, v), el('small', '', k))));

        $('gameRows').append(...gameRows(mergeGames(data.byGame.map(g => [g.game, g.sessions]))));

        $('monthBars').append(...monthColumns());

        drawCalendar();
        drawTable(TABLE_ROWS);
        $('tableMore').hidden = data.players.length <= TABLE_ROWS;
        $('tableMore').onclick = () => { drawTable(data.players.length); $('tableMore').hidden = true; };
        drawAwards();
    }
    function monthColumns() {
        const m = peak(data.byMonth);
        return data.byMonth.map((n, i) => {
            const bar = el('i');
            bar.style.setProperty('--h', n / data.byMonth[m]);
            return el('div', i === m ? 'top' : '', el('div', 'bar', el('span', 'num', n ? num(n) : ''), bar), el('span', '', i + 1));
        });
    }
    function drawCalendar() {
        const max = Math.max(...Object.values(data.days));
        const cells = [el('span')];
        for (let d = 1; d <= 31; d++) cells.push(el('span', '', d % 5 === 0 || d === 1 ? d : ''));
        for (let m = 1; m <= 12; m++) {
            const length = new Date(Date.UTC(data.year, m, 0)).getUTCDate();
            cells.push(el('span', 'm', `${m}월`));
            for (let d = 1; d <= 31; d++) {
                const cell = el('i', d > length ? 'off' : '');
                const n = data.days[`${data.year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`];
                if (n) {
                    cell.style.setProperty('--k', `${20 + 80 * Math.sqrt(n / max)}%`);
                    cell.title = `${m}월 ${d}일 ${n}판`;
                }
                cells.push(cell);
            }
        }
        $('calendar').append(...cells);
    }
    function drawTable(limit) {
        const best = key => Math.max(...data.players.map(p => p[key]));
        const top = { games: best('games'), picked: best('picked') || NaN, activeDays: best('activeDays') };
        $('tableBody').replaceChildren(...data.players.slice(0, limit).map(p => el('tr', '',
            el('td', '', p.name),
            el('td', p.games === top.games ? 'num top' : 'num', num(p.games)),
            el('td', p.picked === top.picked ? 'num top' : 'num', num(p.picked)),
            el('td', 'num', `${percent(p.picked, p.games)}%`),
            el('td', p.activeDays === top.activeDays ? 'num top' : 'num', num(p.activeDays)))));
    }
    // 짝마다 한 번씩만. 상위 5쌍은 반드시 둘 중 한 사람의 짝꿍 3명 안에 들어 있다
    function topPairs() {
        const pairs = new Map();
        for (const p of data.players) {
            for (const b of p.buddies) {
                const names = [p.name, b.name].sort();
                pairs.set(JSON.stringify(names), { names, n: b.n });
            }
        }
        return [...pairs.values()].filter(x => x.n >= MIN_BUDDY).sort((a, b) => b.n - a.n);
    }
    function awardList() {
        const rated = data.players.filter(p => p.games >= MIN_RATE_GAMES);
        const rate = p => p.picked / p.games;
        const board = (title, list, score, text) => ({
            title, list: list.slice().sort((a, b) => score(b) - score(a)).slice(0, TOP_N).map(p => ({ name: p.name, face: p.name, text: text(p) }))
        });
        return [
            board('최다 참여', data.players, p => p.games, p => `${num(p.games)}판`),
            board('최다 당첨', data.players.filter(p => p.picked), p => p.picked, p => `${num(p.picked)}번`),
            board('당첨률 최고', rated.length > 1 ? rated : [], rate, p => `${percent(p.picked, p.games)}%`),
            board('당첨률 최저', rated.length > 1 ? rated : [], p => -rate(p), p => `${percent(p.picked, p.games)}%`),
            board('개근왕', data.players, p => p.activeDays, p => `${num(p.activeDays)}일`),
            board('올빼미', data.players.filter(p => owlGames(p) >= MIN_OWL_GAMES), owlGames, p => `새벽 ${num(owlGames(p))}판`),
            board('최장 연속 당첨', data.players.filter(p => p.pickedStreak >= MIN_STREAK), p => p.pickedStreak, p => `${num(p.pickedStreak)}판 연속`),
            { title: '단짝', list: topPairs().slice(0, TOP_N).map(x => ({ name: x.names.join(' · '), face: x.names[0], text: `${num(x.n)}판 함께` })) }
        ].filter(a => a.list.length);
    }
    function drawAwards() {
        const awards = awardList();
        $('awards').append(...awards.map(a => {
            const first = a.list[0];
            const b = button('aw', '', () => openTop5(a));
            b.style.setProperty('--pc', accent(first.face));
            b.append(ring(first.face), el('span', 't', a.title), el('span', 'who', first.name), el('span', 'v', first.text));
            return b;
        }));
    }
    function openTop5(award) {
        $('top5Title').textContent = award.title;
        $('top5List').replaceChildren(...award.list.map((x, i) =>
            el('li', '', el('span', 'num', i + 1), el('b', '', x.name), el('span', 'num', x.text))));
        $('top5').showModal();
    }

    // ---------- 조작 ----------
    document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', back));
    $('retry').addEventListener('click', load);
    $('openServer').addEventListener('click', openServer);
    $('copyLink').addEventListener('click', async () => {
        await navigator.clipboard.writeText(`${location.origin}/recap/${serverId}`);
        $('copyLink').textContent = '복사했어요';
        setTimeout(() => { $('copyLink').textContent = '링크 복사'; }, COPIED_MS);
    });
    $('storyHome').addEventListener('click', drawHome);
    $('serverHome').addEventListener('click', drawHome);
    $('pause').addEventListener('click', togglePause);
    $('prev').addEventListener('click', () => go(at - 1));
    $('next').addEventListener('click', () => go(at + 1));
    $('card').addEventListener('click', e => {
        if (e.target.closest('button')) return;
        const box = $('card').getBoundingClientRect();
        go(e.clientX - box.left < box.width / 3 ? at - 1 : at + 1);
    });
    document.addEventListener('keydown', e => {
        if ($('story').hidden) return;
        if (e.key === 'ArrowLeft') go(at - 1);
        else if (e.key === 'ArrowRight') go(at + 1);
        else if (e.key === ' ' && !e.target.closest('button')) { e.preventDefault(); togglePause(); }
    });
    $('top5Close').addEventListener('click', () => $('top5').close());
    $('top5').addEventListener('click', e => { if (e.target === $('top5')) $('top5').close(); });

    load();
})();
