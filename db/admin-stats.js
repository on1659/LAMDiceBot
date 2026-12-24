// 관리자 '현황·통계·코인·스킨' 탭 숫자 — 이미 쌓이고 있는 표를 읽기만 한다
const { getPool } = require('./pool');

const RECENT_GAMES = 20;
const TOP_ROWS = 10;
const MAU_DAYS = 30;
const TEST_COIN_REASONS = ['local-host-infinite', 'dev-topup'];   // 로컬 시험 충전은 코인 집계에서 뺀다

const SKIN_NAMES = new Map();
for (const file of ['deguri', 'horse', 'ladder', 'spin-arena']) {
    for (const items of Object.values(require('../config/' + file + '/cosmetics.json'))) {
        if (Array.isArray(items)) items.forEach(i => SKIN_NAMES.set(i.id, i.displayName || i.name));
    }
}

// 시각 칸이 시간대 없는 TIMESTAMP 라 DB 시간대로 읽은 뒤 한국 시각으로 바꾼다
const kst = col => `(${col} AT TIME ZONE current_setting('TimeZone') AT TIME ZONE 'Asia/Seoul')`;
const since = col => `${kst(col)}::date > (NOW() AT TIME ZONE 'Asia/Seoul')::date - $1::int`;
// visitor_today 는 세계 표준시 날짜로 쌓인다(db/stats.js) — 한국 시각 오전 9시에 날짜가 바뀐다
const UTC_TODAY = `(NOW() AT TIME ZONE 'UTC')::date`;

async function getAdminStats(days) {
    const all = async (sql, params) => (await getPool().query(sql, params)).rows;
    const [visitDays, visitSum, plays, playTotals, hours, recent, signups, coins, skins, votes, menus, ads] = await Promise.all([
        all(`SELECT event_date::text AS day, COUNT(*)::int AS n FROM visitor_today WHERE event_date > ${UTC_TODAY} - $1::int GROUP BY 1 ORDER BY 1`, [days]),
        all(`SELECT COUNT(*) FILTER (WHERE last = ${UTC_TODAY})::int AS dau,
                    COUNT(*) FILTER (WHERE last > ${UTC_TODAY} - 7)::int AS wau,
                    COUNT(*) FILTER (WHERE last > ${UTC_TODAY} - ${MAU_DAYS})::int AS mau,
                    COUNT(*) FILTER (WHERE first = ${UTC_TODAY})::int AS fresh
             FROM (SELECT ip, MIN(event_date) AS first, MAX(event_date) AS last FROM visitor_today GROUP BY ip) v`),
        all(`SELECT ${kst('played_at')}::date::text AS day, game_type AS game, COUNT(*)::int AS n, SUM(participant_count)::int AS people,
                    COUNT(server_id)::int AS in_server
             FROM game_records WHERE ${since('played_at')} GROUP BY 1, 2 ORDER BY 1`, [days]),
        all(`SELECT game_type AS game, COUNT(*)::int AS n FROM game_records GROUP BY 1`),
        all(`SELECT EXTRACT(HOUR FROM ${kst('played_at')})::int AS hour, COUNT(*)::int AS n FROM game_records WHERE ${since('played_at')} GROUP BY 1`, [days]),
        all(`SELECT g.game_type AS game, g.participant_count AS people, s.name AS server, g.played_at AT TIME ZONE current_setting('TimeZone') AS at
             FROM game_records g LEFT JOIN servers s ON s.id = g.server_id ORDER BY g.played_at DESC NULLS LAST LIMIT ${RECENT_GAMES}`),
        all(`SELECT COUNT(*)::int AS n FROM users WHERE ${since('created_at')}`, [days]),
        all(`SELECT COALESCE(SUM(delta) FILTER (WHERE delta > 0), 0)::int AS earned, COALESCE(-SUM(delta) FILTER (WHERE delta < 0), 0)::int AS spent,
                    COUNT(*) FILTER (WHERE reason IN ('gacha', 'gacha-dup'))::int AS pulls, COUNT(*) FILTER (WHERE reason = 'gacha-dup')::int AS dups,
                    COUNT(*) FILTER (WHERE reason LIKE 'buy:%')::int AS buys, COUNT(DISTINCT user_id)::int AS people
             FROM coin_ledger WHERE ${since('created_at')} AND reason <> ALL($2)`, [days, TEST_COIN_REASONS]),
        all(`SELECT cosmetic_id AS id, COUNT(DISTINCT user_id)::int AS n FROM user_cosmetics GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ${TOP_ROWS}`),
        all(['deguri', 'balloon'].map(g => `SELECT '${g}' AS game, COUNT(*) FILTER (WHERE vote = 1)::int AS up, COUNT(*) FILTER (WHERE vote = -1)::int AS down,
                    COUNT(*) FILTER (WHERE saved)::int AS saved FROM ${g}_highlight_feedback WHERE ${since('created_at')}`).join(' UNION ALL '), [days]),
        all(`SELECT menu_text AS menu, SUM(order_count)::int AS n FROM order_stats GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ${TOP_ROWS}`),
        all(`SELECT COALESCE(page, '-') AS page, COUNT(*)::int AS n FROM ad_impression WHERE ${since('created_at')} GROUP BY 1 ORDER BY 2 DESC LIMIT ${TOP_ROWS}`, [days])
    ]);
    return {
        days, visitors: { daily: visitDays, ...visitSum[0] }, plays, playTotals, hours, recent, signups: signups[0].n,
        coins: coins[0], skins: skins.map(s => ({ name: SKIN_NAMES.get(s.id) || s.id, n: s.n })), votes, menus, ads
    };
}

module.exports = { getAdminStats };
