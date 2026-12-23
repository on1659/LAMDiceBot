// 이벤트 문자열 — 관리자가 /admin '이벤트' 탭에서 넣는다. DB(app_settings)에 저장해 서버가 다시 켜져도 남고, 게임은 메모리에 든 값을 읽는다
const { getPool } = require('./pool');

const EVENT_KEY = 'event';
const EVENT_MAX_LENGTH = 40;
const CHRISTMAS = '1225';

let current = '';

async function loadEvent() {
    const { rows } = await getPool().query('SELECT value FROM app_settings WHERE key = $1', [EVENT_KEY]);
    current = rows.length ? rows[0].value : '';
}

async function saveEvent(value) {
    await getPool().query(
        `INSERT INTO app_settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [EVENT_KEY, value]
    );
    current = value;
}

const isChristmas = () => current === CHRISTMAS;
// name 이 비면 게임이 모르는 문자열이라 아무 변화가 없다
const getEvent = () => ({ value: current, name: isChristmas() ? '크리스마스' : '' });

module.exports = { EVENT_MAX_LENGTH, loadEvent, saveEvent, getEvent, isChristmas };
