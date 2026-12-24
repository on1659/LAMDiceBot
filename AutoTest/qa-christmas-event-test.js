// 크리스마스 이벤트 테스트 — 관리자 이벤트 문자열 1225 를 켜고 끄며 둥둥라이더·데리스·데구리 방이 바뀌는지(docs/goal/christmas-event.md)
//   둥둥라이더: 열린 방이 바로 바뀜 · 모두 xmas 스킨 · 스킨 장착 거절 · 야식은 됨 · 한 판 reveal 도 xmas · 끄면 원래 스킨
//   데리스: 네 마리 고정(펭귄·돼지·판다·햄스터) · 다음 판도 고정 · 끄면 다시 무작위.  데구리: 이벤트 중에도 스킨 장착 됨
//   새 방: 이벤트 중에는 데리스·둥둥라이더만 만들어지고 다른 게임은 안내와 함께 거절, 끄면 다시 됨. 로비 화면은 켜고 끌 때 바로 lobbyEvent 를 받음
//   사용: DB 를 붙인 로컬 서버를 띄우고 → node AutoTest/qa-christmas-event-test.js [port]   (.env 의 ADMIN_ID·ADMIN_PASSWORD 로 로그인. 끝나면 이벤트를 원래 값으로 되돌린다)
require('dotenv').config();
const io = require('socket.io-client');
const deguriHandler = require('../socket/deguri');
const derby = require('../socket/derby');
const catalog = require('../config/deguri/cosmetics.json');
const URL = 'http://localhost:' + (parseInt(process.argv[2], 10) || 5174);
const LINEUP = ['hamster', 'panda', 'penguin', 'ribbonpig'];
const RACE_MS = 240000;
const uniq = Date.now().toString(36).slice(-4);
const wait = ms => new Promise(r => setTimeout(r, ms));
const ack = (s, ev, d) => new Promise(r => s.emit(ev, d, r));
const once = (s, ev, to, pred) => new Promise((res, rej) => {
    const t = setTimeout(() => { s.off(ev, h); rej(new Error('timeout ' + ev)); }, to || 8000);
    const h = d => { if (pred && !pred(d)) return; clearTimeout(t); s.off(ev, h); res(d); };
    s.on(ev, h);
});
let fails = 0;
const check = (c, label, extra) => { console.log((c ? 'PASS' : 'FAIL') + ': ' + label + (extra !== undefined ? '  [' + extra + ']' : '')); if (!c) fails++; };
const sorted = l => l.slice().sort().join(',');

let token = '';
async function event(on) {   // 크리스마스가 켜져 있는지 돌려준다. on 을 주면 먼저 켜거나 끈다
    const r = await fetch(URL + '/api/admin/event', { method: on === undefined ? 'GET' : 'POST', headers: { 'x-admin-token': token, 'Content-Type': 'application/json' }, body: on === undefined ? undefined : JSON.stringify({ value: '1225', on }) });
    if (r.status !== 200) throw new Error('이벤트 API ' + r.status);
    return (await r.json()).data.some(e => e.value === '1225');
}
async function room(gameType, tag, n) {
    const bots = []; let roomId = null;
    for (let i = 0; i < n; i++) {
        const name = tag + i + uniq, s = io(URL, { transports: ['websocket'] }), ids = { deviceId: 'qa-' + name, tabId: 'qa-t' + name };
        await once(s, 'connect');
        s.qa = name;
        s.on(gameType + ':stateUpdated', d => {   // 화면처럼: 알맹이 없는 알림을 받으면 상태를 다시 달라고 한다
            if (d.preview) s.st = d; else if (s.st && s.st.phase !== 'playing') s.emit(gameType + ':requestState');
        });
        if (!roomId) { s.emit('createRoom', { userName: name, roomName: '방' + name, isPrivate: false, gameType, expiryHours: 1, ...ids }); roomId = (await once(s, 'roomCreated')).roomId; }
        else { s.emit('joinRoom', { roomId, userName: name, isHost: false, password: '', ...ids }); await once(s, 'roomJoined'); }
        bots.push(s);
    }
    bots.forEach(s => s.emit(gameType + ':requestState'));
    for (let k = 0; k < 100 && !bots.every(s => s.st); k++) await wait(50);
    return bots;
}
// 새 방 만들기 — 되면 'ok', 거절되면 안내 문구
async function tryCreate(gameType) {
    const s = io(URL, { transports: ['websocket'] }), name = '새' + gameType.slice(0, 3) + uniq;
    await once(s, 'connect');
    const r = await new Promise(res => { s.on('roomCreated', () => res('ok')); s.on('roomError', res); s.emit('createRoom', { userName: name, roomName: name, isPrivate: false, gameType, expiryHours: 1, deviceId: 'qa-' + name + uniq, tabId: 'qa-t' + name }); });
    s.close();
    return r;
}
const OPEN_GAMES = ['derby', 'balloon'], CLOSED_GAMES = ['dice', 'roulette', 'horse-race', 'deguri', 'ladder'];
async function until(label, pred) { for (let k = 0; k < 80; k++) { if (pred()) return check(true, label); await wait(50); } check(false, label); }

(async () => {
    const v = await fetch(URL + '/api/admin/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: process.env.ADMIN_ID, password: process.env.ADMIN_PASSWORD }) });
    token = (await v.json()).token;
    const before = await event();
    let bots = [];
    try {
        await event(false);
        const [bal, der, der2, deg] = await Promise.all([room('balloon', '둥', 2), room('derby', '데', 2), room('derby', '끔', 2), room('deguri', '구', 1)]);
        bots = [...bal, ...der, ...der2, ...deg];
        const skins = catalog.deguri_skin.filter(i => i.creature && i.skin && !['armadillo', 'pillbug'].includes(i.creature) && !deguriHandler.TICKET_COST[i.rarity]).sort((a, b) => a.price - b.price), s = skins[0];
        const snack = catalog.deguri_balloon.filter(i => i.sprite).sort((a, b) => a.price - b.price)[0];
        const mine = b => b.st.preview.players.find(p => p.owner === b.qa);

        // 켜기 전: 내 스킨을 입고 있다
        for (const b of [bal[0], deg[0]]) await ack(b, 'deguri:shop:buy', { cosmeticId: s.id });
        await ack(bal[0], 'deguri:shop:buy', { cosmeticId: snack.id });
        await ack(bal[0], 'deguri:equip', { slot: 'deguri_skin', cosmeticId: s.id });
        bal[0].emit('balloon:pick', { creatureId: s.creature });
        await until('켜기 전 둥둥라이더: 산 스킨 ' + s.skin, () => mine(bal[0]) && mine(bal[0]).skin === s.skin && !bal[0].st.christmas);
        const n0 = der[0].st.lineup.length;
        check(n0 >= derby.RUNNER_MIN && n0 <= derby.RUNNER_MAX && !der[0].st.christmas, '켜기 전 데리스 출전 4~6마리', der[0].st.lineup.join(','));

        const lobby = io(URL, { transports: ['websocket'] }); bots.push(lobby);
        let seen; lobby.on('lobbyEvent', d => { seen = d; });
        lobby.emit('getLobbyEvent');
        await until('켜기 전 로비: 이벤트 없음', () => seen === null);
        await event(true);
        await until('켜자마자 로비가 앎', () => seen && sorted(seen.games) === sorted(OPEN_GAMES) && seen.badge === '이벤트 중');
        for (const g of OPEN_GAMES) check(await tryCreate(g) === 'ok', '이벤트 중 새 방: ' + g + ' 됨');
        for (const g of CLOSED_GAMES) { const m = await tryCreate(g); check(/크리스마스 이벤트 중/.test(m), '이벤트 중 새 방: ' + g + ' 거절', m); }
        await until('켜자마자 열린 둥둥라이더 방 두 사람 화면 모두 xmas', () => bal.every(b => b.st.christmas && b.st.preview.players.length === 2 && b.st.preview.players.every(p => p.skin === 'xmas' && !p.skinName)));
        await until('켜자마자 열린 데리스 방이 네 마리로', () => der.every(b => b.st.christmas && sorted(b.st.lineup) === LINEUP.join(',')));
        for (const id of [s.id, null]) { const r = await ack(bal[0], 'deguri:equip', { slot: 'deguri_skin', cosmeticId: id }); check(r.ok === false && r.reason === 'event', '둥둥라이더 스킨 ' + (id ? '장착' : '벗기') + ' 거절', r.reason); }
        const sn = await ack(bal[0], 'deguri:equip', { slot: 'deguri_balloon', cosmeticId: snack.id });
        check(sn.ok, '야식은 장착됨');
        const dg = await ack(deg[0], 'deguri:equip', { slot: 'deguri_skin', cosmeticId: s.id });
        check(dg.ok, '데구리 방은 이벤트 중에도 스킨 장착됨');

        // 한 판씩
        for (const d of [der, der2]) {
            d[0].emit('derby:setMode', { mode: 'short' }); await once(d[0], 'derby:stateUpdated', 4000, x => x.mode === 'short');
            d[0].emit('derby:pick', { creatureId: 'penguin' }); d[1].emit('derby:pick', { creatureId: 'hamster' });
        }
        await wait(300);
        const race = async (b, g, during) => { const rv = once(b[0], g + ':reveal', 30000), end = once(b[0], g + ':gameEnd', RACE_MS); b[0].emit(g + ':start', { force: true }); const p = await rv; if (during) await during(p); await end; await wait(500); return p; };
        const balRace = race(bal, 'balloon'), dr = await race(der, 'derby');
        check(sorted(dr.players.concat(dr.bench).map(p => p.creature)) === LINEUP.join(','), '데리스 한 판: 네 마리');
        check(sorted(der[0].st.lineup) === LINEUP.join(','), '데리스 다음 판도 네 마리', der[0].st.lineup.join(','));

        // 경주 중에 끄면 그 판은 그대로, 다음 판부터 평소대로
        const mid = await race(der2, 'derby', async () => { await event(false); der2[0].emit('derby:requestState'); const st = await once(der2[0], 'derby:stateUpdated', 4000, d => d.phase === 'playing'); check(sorted(st.lineup) === LINEUP.join(','), '경주 중에 꺼도 그 판 출전 동물은 그대로'); });
        check(mid.result.rankings.length > 0 && !der2[0].st.christmas, '끈 뒤 데리스 평소대로', der2[0].st.lineup.join(','));
        const br = await balRace;
        check(br.players.length === 2 && br.players.every(p => p.skin === 'xmas') && br.players.find(p => p.owner === bal[0].qa).balloon === snack.sprite, '둥둥라이더 한 판: 모두 xmas, 야식 그대로');
        await until('끄면 둥둥라이더 원래 스킨으로', () => { const p = mine(bal[0]); return p && !bal[0].st.christmas && (p.skin === s.skin || p.creature !== s.creature); });
        check(mine(bal[0]).creature === s.creature && mine(bal[0]).skin === s.skin, '원래 스킨 ' + s.skin, JSON.stringify(mine(bal[0])));
        const re = await ack(bal[0], 'deguri:equip', { slot: 'deguri_skin', cosmeticId: null, creature: s.creature });
        check(re.ok, '끄면 스킨 다시 고를 수 있음');
        await until('끄면 로비도 앎', () => seen === null);
        for (const g of CLOSED_GAMES) check(await tryCreate(g) === 'ok', '끈 뒤 새 방: ' + g + ' 됨');
    } catch (e) { check(false, '예외 ' + e.message); }
    finally { await event(before); bots.forEach(b => b.close()); }
    console.log(fails ? '\n실패 ' + fails + '건' : '\n전부 통과');
    process.exit(fails ? 1 : 0);
})();
