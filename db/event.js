// 이벤트 — 관리자가 /admin '이벤트' 탭에서 문자열로 켜고 끈다. 여러 개를 함께 켤 수 있다.
// 켜진 상태는 정수 하나(app_settings.event_bits)에 번호마다 1비트로 담는다. 게임은 메모리에 든 값을 읽는다
const { getPool } = require('./pool');

const BITS_KEY = 'event_bits';
const OLD_KEY = 'event';   // 2026-12-24 하루 쓰던 저장 방식(문자열 하나)

// 새 이벤트는 여기 한 줄 더한다. no = 1~31(32부터는 정수 하나에 안 들어간다), 이미 쓴 번호는 다시 쓰지 않는다
const CHRISTMAS = 1;
const EVENTS = [
    { no: CHRISTMAS, value: '1225', name: '크리스마스', effect: '둥둥라이더·데리스 동물이 산타·루돌프로, 배경이 크리스마스로 바뀜' }
];

let bits = 0;

const bitOf = no => 1 << (no - 1);
const isOn = no => (bits & bitOf(no)) !== 0;

async function loadEvent() {
    const { rows } = await getPool().query('SELECT key, value FROM app_settings WHERE key IN ($1, $2)', [BITS_KEY, OLD_KEY]);
    const saved = Object.fromEntries(rows.map(r => [r.key, r.value]));
    if (saved[BITS_KEY] !== undefined) { bits = Number(saved[BITS_KEY]); return; }
    const old = EVENTS.find(e => e.value === saved[OLD_KEY]);
    if (old) await setEvent(old, true);
}

// 저장된 값에 그 비트만 더하거나 뺀다 — 두 사람이 동시에 눌러도 서로의 변경을 지우지 않는다
async function setEvent(event, on) {
    const bit = bitOf(event.no);
    const { rows } = await getPool().query(
        `INSERT INTO app_settings (key, value) VALUES ($1, $2::int::text)
         ON CONFLICT (key) DO UPDATE SET value = (${on ? 'app_settings.value::int | $3::int' : 'app_settings.value::int & ~$3::int'})::text, updated_at = NOW()
         RETURNING value`,
        [BITS_KEY, on ? bit : 0, bit]
    );
    bits = Number(rows[0].value);
}

const findEvent = value => EVENTS.find(e => e.value === value);
const getEvents = () => EVENTS.filter(e => isOn(e.no));
const isChristmas = () => isOn(CHRISTMAS);

module.exports = { EVENTS, loadEvent, setEvent, findEvent, getEvents, isChristmas };
