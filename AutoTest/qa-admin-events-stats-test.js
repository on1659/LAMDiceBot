// 관리자 이벤트 목록·통계 테스트 (docs/goal/admin-events-and-stats.md)
//   1) db/event.js 를 직접: 여러 이벤트 함께 켜기(31번 포함) · 하나만 끄기 · 다시 읽기 · 옛 저장값('1225') 이어받기
//   2) 서버 API: 토큰 없으면 401 · 없는 문자열 거절 · 통계 숫자가 DB 와 맞는지
//   사용: DB 를 붙인 로컬 서버를 띄우고 → node AutoTest/qa-admin-events-stats-test.js [port]   (끝나면 app_settings 를 원래대로 되돌린다)
require('dotenv').config();
if (!/@?(localhost|127\.0\.0\.1)/.test(process.env.DATABASE_URL || '')) { console.error('로컬 DB 에서만 돌린다'); process.exit(1); }
const { initPool, getPool } = require('../db/pool');
const event = require('../db/event');
const URL = 'http://localhost:' + (parseInt(process.argv[2], 10) || 5174);
let fails = 0;
const check = (c, label, extra) => { console.log((c ? 'PASS' : 'FAIL') + ': ' + label + (extra !== undefined ? '  [' + extra + ']' : '')); if (!c) fails++; };
const on = () => event.getEvents().map(e => e.no).join(',');

(async () => {
    await initPool();
    const q = async (sql, p) => (await getPool().query(sql, p)).rows;
    const keep = await q('SELECT key, value FROM app_settings');
    const reset = async rows => { await q('DELETE FROM app_settings'); for (const r of rows) await q('INSERT INTO app_settings (key, value) VALUES ($1, $2)', [r.key, r.value]); };
    const xmas = event.findEvent('1225'), two = { no: 2, value: 'qa-2' }, last = { no: 31, value: 'qa-31' };
    event.EVENTS.push(two, last);
    try {
        await reset([]); await event.loadEvent();
        check(on() === '' && !event.isChristmas(), '저장된 값이 없으면 모두 꺼짐');
        await Promise.all([event.setEvent(xmas, true), event.setEvent(two, true), event.setEvent(last, true)]);
        await event.loadEvent();
        check(on() === '1,2,31', '동시에 켠 셋이 모두 켜짐', on());
        const [{ value }] = await q("SELECT value FROM app_settings WHERE key = 'event_bits'");
        check(value === String(1 + 2 + 2 ** 30), '정수 하나에 저장', value);
        await event.setEvent(xmas, true);
        check(on() === '1,2,31', '이미 켜진 것을 또 켜도 그대로', on());
        await event.setEvent(two, false);
        check(on() === '1,31' && event.isChristmas(), '하나만 끄면 나머지는 그대로', on());
        await event.setEvent(xmas, false); await event.loadEvent();
        check(on() === '31' && !event.isChristmas(), '다시 읽어도 유지', on());
        await reset([{ key: 'event', value: '1225' }]); await event.loadEvent();
        check(on() === '1', "옛 저장값 '1225' → 크리스마스 켜짐", on());
        await event.setEvent(xmas, false); await event.loadEvent();
        check(on() === '', '이어받은 뒤 끄면 옛 값이 되살리지 않음', on());
        await reset([{ key: 'event', value: '' }]); await event.loadEvent();
        check(on() === '', '옛 저장값이 비어 있으면 꺼짐', on());

        for (const path of ['event', 'stats', 'board', 'rooms', 'servers', 'users']) check((await fetch(URL + '/api/admin/' + path)).status === 401, '토큰 없이 ' + path + ' → 401');
        const v = await fetch(URL + '/api/admin/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: process.env.ADMIN_ID, password: process.env.ADMIN_PASSWORD }) });
        const headers = { 'x-admin-token': (await v.json()).token, 'Content-Type': 'application/json' };
        const post = body => fetch(URL + '/api/admin/event', { method: 'POST', headers, body: JSON.stringify(body) });
        const get = async path => (await fetch(URL + '/api/admin/' + path, { headers })).json();
        const was = JSON.stringify((await get('event')).data);
        for (const body of [{ value: 'abcd', on: true }, { value: '', on: true }, { value: 1225, on: true }, { value: '1225' }, {}]) check((await post(body)).status === 400, '거절 ' + JSON.stringify(body));
        check(JSON.stringify((await get('event')).data) === was, '거절된 뒤 켜진 목록 그대로');

        const s = (await get('stats?days=90')).data;
        const [{ n }] = await q('SELECT COUNT(*)::int AS n FROM game_records'), [{ m }] = await q('SELECT COUNT(DISTINCT ip)::int AS m FROM visitor_today WHERE event_date > CURRENT_DATE - 25');
        check(s.playTotals.reduce((a, r) => a + r.n, 0) === n, '전체 판 수 = DB', n);
        check(s.plays.reduce((a, r) => a + r.n, 0) === s.hours.reduce((a, r) => a + r.n, 0), '날짜별 합 = 시간대별 합');
        check(s.visitors.mau >= m, '최근 30일 사람 수', s.visitors.mau);
        check((await get('stats?days=abc')).data.days === 30, '이상한 기간 → 30일');
        const rooms = await get('rooms');
        check(rooms.screens.total === rooms.screens.ios + rooms.screens.android + rooms.screens.pc, '접속 화면 수 = 기기별 합', rooms.screens.total);
        for (let i = 0; i < 110; i++) await get('event');
        check((await post({ value: 'abcd', on: true })).status === 400, '조회를 110번 해도 저장이 막히지 않음');
    } catch (e) { check(false, '예외 ' + e.message); }
    finally { await reset(keep); await getPool().end(); }
    console.log(fails ? '\n실패 ' + fails + '건' : '\n전부 통과');
    process.exit(fails ? 1 : 0);
})();
