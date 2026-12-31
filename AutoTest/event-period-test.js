// 이벤트 기간 계산 시험 — 서버·DB 없이 날짜만 바꿔 가며 본다(db/event.js).  사용: node AutoTest/event-period-test.js
const store = {};
const pool = { query: async (sql, p) => {
    if (/^SELECT/.test(sql)) return { rows: Object.entries(store).map(([key, value]) => ({ key, value })) };
    const [key, v, bit] = p, had = store[key];
    if (key === 'event_dates') store[key] = JSON.stringify({ ...JSON.parse(had || '{}'), ...JSON.parse(v) });
    else store[key] = String(had === undefined ? v : / \| \$3/.test(sql) ? had | bit : had & ~bit);
    return { rows: [{ value: store[key] }] };
} };
require.cache[require.resolve('../db/pool')] = { exports: { getPool: () => pool } };
const E = require('../db/event');
let fails = 0;
const check = (label, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log((ok ? 'PASS' : 'FAIL') + ': ' + label + (ok ? '' : '  받은 값 ' + JSON.stringify(got))); if (!ok) fails++; };
const real = Date.now;
const at = kst => { Date.now = () => Date.parse(kst + '+09:00'); };
const xmas = E.findEvent('1225');
const look = () => [E.isChristmas(), (E.getLobbyEvent() || {}).badge || null, (E.getEvents()[0] || {}).state || null];

(async () => {
    at('2026-12-24T12:00:00');
    check('안 켠 상태', look(), [false, null, null]);
    await E.setEvent(xmas, true);
    check('날짜 없이 켜면 바로, 계속', look(), [true, '이벤트 중', 'on']);
    await E.setEvent(xmas, true, '2026-12-25', '2026-12-28');
    check('시작 전날', look(), [false, null, 'waiting']);
    at('2026-12-24T23:59:59'); check('시작 1초 전(한국 시각)', look(), [false, null, 'waiting']);
    at('2026-12-25T00:00:00'); check('시작일 0시', look(), [true, '3일 남음', 'on']);
    at('2026-12-26T08:59:00'); check('다음 날 아침(UTC 로는 아직 전날)', look(), [true, '2일 남음', 'on']);
    at('2026-12-27T12:00:00'); check('하루 전', look(), [true, '1일 남음', 'on']);
    at('2026-12-28T23:59:59'); check('마지막 날 밤', look(), [true, '오늘까지', 'on']);
    check('기간 글자', E.getLobbyEvent().period, '12/25~12/28');
    at('2026-12-29T00:00:00'); check('끝난 다음 날 0시', look(), [false, null, 'ended']);
    await E.setEvent(xmas, true, '2026-12-28', '2027-01-02');
    check('해를 넘기는 기간', look(), [true, '4일 남음', 'on']);
    await E.loadEvent();
    check('다시 읽어도 그대로', look(), [true, '4일 남음', 'on']);
    await E.setEvent(xmas, false);
    check('끄기', look(), [false, null, null]);
    await E.setEvent(xmas, true);
    check('다시 켤 때 날짜를 비우면 옛 기간이 지워진다', look(), [true, '이벤트 중', 'on']);

    // 자정이 지나면 로비와 열린 방에 저절로 알리는지(utils/event-notify.js)
    let tick; const realInterval = global.setInterval; global.setInterval = f => { tick = f; };
    const sent = [], io = { emit: (ev, d) => sent.push([ev, d && d.badge]), to: id => ({ emit: ev => sent.push([id, ev]) }) };
    const rooms = { A: { gameType: 'balloon', gameState: { balloon: { picks: {} } } }, B: { gameType: 'derby' }, C: { gameType: 'dice' } };
    const told = () => { tick(); return sent.splice(0); }, ROOMS = [['recapEvent', false], ['A', 'balloon:stateUpdated'], ['B', 'derby:stateUpdated']];
    at('2026-12-24T23:59:50'); await E.setEvent(xmas, true, '2026-12-25', '2026-12-26');
    require('../utils/event-notify').watchEvent(io, rooms);
    global.setInterval = realInterval;
    check('자정 전에는 조용함', told(), []);
    at('2026-12-25T00:00:10'); check('시작일이 되면 알림', told(), [['lobbyEvent', '1일 남음'], ...ROOMS]);
    check('같은 날 다시 알리지 않음', told(), []);
    at('2026-12-26T00:00:10'); check('남은 날이 줄면 알림', told(), [['lobbyEvent', '오늘까지'], ...ROOMS]);
    at('2026-12-27T00:00:10'); check('끝나면 알림', told(), [['lobbyEvent', null], ...ROOMS]);
    Date.now = real;
    console.log(fails ? '실패 ' + fails + '건' : '전부 통과');
    process.exit(fails ? 1 : 0);
})();
