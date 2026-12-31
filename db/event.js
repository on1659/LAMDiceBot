// 이벤트 — 관리자가 /admin '이벤트' 탭에서 문자열로 켜고 끈다. 여러 개를 함께 켤 수 있다.
// 켜진 상태는 정수 하나(app_settings.event_bits)에 번호마다 1비트로 담는다. 게임은 메모리에 든 값을 읽는다
// 기간은 app_settings.event_dates 에 {"번호": {start, end}} 로 담는다 — 한국 날짜 'YYYY-MM-DD', 양 끝 날 포함, 비우면 제한 없음
const { getPool } = require('./pool');

const BITS_KEY = 'event_bits';
const DATES_KEY = 'event_dates';
const OLD_KEY = 'event';   // 2026-12-24 하루 쓰던 저장 방식(문자열 하나)
const DAY_MS = 24 * 60 * 60 * 1000;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

// 새 이벤트는 여기 한 줄 더한다. no = 1~31(32부터는 정수 하나에 안 들어간다), 이미 쓴 번호는 다시 쓰지 않는다
// rooms(선택) = 하는 동안 새 방을 만들 수 있는 게임(gameType)과, 다른 게임을 골랐을 때 안내 문구. 로비 버튼에 남은 날도 뜬다
const CHRISTMAS = 1;
const RECAP = 2;
const EVENTS = [
    {
        no: CHRISTMAS, value: '1225', name: '크리스마스', effect: '둥둥라이더·데리스 동물이 산타·루돌프로, 배경이 크리스마스로 바뀌고, 새 방은 이 두 게임만 만들 수 있음',
        rooms: { games: ['derby', 'balloon'], message: '지금은 크리스마스 이벤트 중이라 데리스와 둥둥라이더만 가능합니다.' }
    },
    { no: RECAP, value: '2026', name: '2026 결산', effect: '서버 로비에 2026 결산 버튼이 보임' }
];

let bits = 0;
let dates = {};

const bitOf = no => 1 << (no - 1);
const isOn = no => (bits & bitOf(no)) !== 0;
const today = () => new Date(Date.now() + KST_OFFSET_MS).toISOString().slice(0, 10);

// 'off' 꺼짐 · 'waiting' 시작 전 · 'on' 하는 중 · 'ended' 끝남
function stateOf(no) {
    if (!isOn(no)) return 'off';
    const { start, end } = dates[no] || {}, now = today();
    if (start && now < start) return 'waiting';
    return end && now > end ? 'ended' : 'on';
}

async function loadEvent() {
    const { rows } = await getPool().query('SELECT key, value FROM app_settings WHERE key IN ($1, $2, $3)', [BITS_KEY, DATES_KEY, OLD_KEY]);
    const saved = Object.fromEntries(rows.map(r => [r.key, r.value]));
    if (saved[DATES_KEY] !== undefined) dates = JSON.parse(saved[DATES_KEY]);
    if (saved[BITS_KEY] !== undefined) { bits = Number(saved[BITS_KEY]); return; }
    const old = EVENTS.find(e => e.value === saved[OLD_KEY]);
    if (old) await setEvent(old, true);
}

// 저장된 값에 그 이벤트 것만 더하거나 뺀다 — 두 사람이 동시에 눌러도 서로의 변경을 지우지 않는다
async function setEvent(event, on, start = null, end = null) {
    if (on) {
        const saved = await getPool().query(
            `INSERT INTO app_settings (key, value) VALUES ($1, $2)
             ON CONFLICT (key) DO UPDATE SET value = (app_settings.value::jsonb || EXCLUDED.value::jsonb)::text, updated_at = NOW()
             RETURNING value`,
            [DATES_KEY, JSON.stringify({ [event.no]: { start, end } })]
        );
        dates = JSON.parse(saved.rows[0].value);
    }
    const bit = bitOf(event.no);
    const { rows } = await getPool().query(
        `INSERT INTO app_settings (key, value) VALUES ($1, $2::int::text)
         ON CONFLICT (key) DO UPDATE SET value = (${on ? 'app_settings.value::int | $3::int' : 'app_settings.value::int & ~$3::int'})::text, updated_at = NOW()
         RETURNING value`,
        [BITS_KEY, on ? bit : 0, bit]
    );
    bits = Number(rows[0].value);
}

const daysLeft = end => Math.round((Date.parse(end) - Date.parse(today())) / DAY_MS);
const monthDay = d => Number(d.slice(5, 7)) + '/' + Number(d.slice(8));
function periodText(start, end) {
    if (start && end) return monthDay(start) + '~' + monthDay(end);
    return start ? monthDay(start) + '부터' : end ? monthDay(end) + '까지' : '';
}

const findEvent = value => EVENTS.find(e => e.value === value);
const getEvents = () => EVENTS.filter(e => isOn(e.no)).map(e => ({ ...e, period: periodText((dates[e.no] || {}).start, (dates[e.no] || {}).end), state: stateOf(e.no) }));
const isChristmas = () => stateOf(CHRISTMAS) === 'on';
const isRecap = () => stateOf(RECAP) === 'on';

// 로비에 보여 줄 이벤트 — 새 방을 만들 수 있는 게임, 막힌 게임 안내, 기간, 버튼 띠 글자. 없으면 null
function getLobbyEvent() {
    const e = EVENTS.find(x => x.rooms && stateOf(x.no) === 'on');
    if (!e) return null;
    const { start, end } = dates[e.no] || {}, left = end && daysLeft(end);
    return { ...e.rooms, period: periodText(start, end), badge: !end ? '이벤트 중' : left === 0 ? '오늘까지' : left + '일 남음' };
}

module.exports = { EVENTS, today, loadEvent, setEvent, findEvent, getEvents, isChristmas, isRecap, getLobbyEvent };
