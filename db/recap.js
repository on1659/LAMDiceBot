// 서버별 연말 결산 — 이미 쌓인 기록을 읽기만 한다 (명세: docs/goal/server-year-recap.md)
const { getPool } = require('./pool');
const { RECAP_YEAR } = require('../config');

const CACHE_TTL_MS = 10 * 60 * 1000;
const TOP_BUDDIES = 3;
const TOP_MENUS = 5;

// is_winner 의 뜻이 게임마다 반대다(socket/*.js 의 recordServerGame 호출부). 결산의 "당첨(picked)"은 뽑힌 사람으로 통일한다.
// 여기 없는 게임은 판 수에만 들어가고 당첨은 세지 않는다.
const PICKED_WHEN = {
    'dice': true, 'roulette': true, 'horse': true,
    'ladder': false, 'spin-arena': false, 'deguri': false, 'balloon': false, 'derby': false
};

// 시각 칸이 시간대 없는 TIMESTAMP 라 DB 시간대로 읽은 뒤 한국 시각으로 바꾼다 (db/admin-stats.js 와 같은 식)
const kst = col => `(${col} AT TIME ZONE current_setting('TimeZone') AT TIME ZONE 'Asia/Seoul')`;
const inYear = col => `EXTRACT(YEAR FROM ${kst(col)}) = $2::int`;

// 시즌을 새로 시작하면 기록이 season_archives 로 옮겨 간다 — 둘을 합쳐야 한 해가 된다.
// 두 표의 id 는 서로 겹칠 수 있어 세션 없는 기록의 대체 키 접두어를 다르게 둔다.
const ROWS_SQL = `
    SELECT user_name, game_type, is_winner, session_key, to_char(at, 'YYYY-MM-DD"T"HH24:MI') AS at
    FROM (
        SELECT user_name, game_type, is_winner, COALESCE(game_session_id, 'row:' || id) AS session_key, ${kst('created_at')} AS at
        FROM server_game_records WHERE server_id = $1 AND ${inYear('created_at')}
        UNION ALL
        SELECT user_name, game_type, is_winner, COALESCE(game_session_id, 'archive-row:' || id) AS session_key, ${kst('created_at')} AS at
        FROM season_archives WHERE server_id = $1 AND ${inYear('created_at')}
    ) r
    ORDER BY r.at, session_key, user_name`;

const VEHICLES_SQL = `
    SELECT user_name, vehicle_id AS id, COUNT(*)::int AS n
    FROM vehicle_picks WHERE server_id = $1 AND ${inYear('picked_at')}
    GROUP BY 1, 2 ORDER BY n DESC, id`;

const MENUS_SQL = `
    SELECT user_name, menu_text AS menu, COUNT(*)::int AS n
    FROM order_history WHERE server_id = $1 AND ${inYear('ordered_at')}
    GROUP BY 1, 2 ORDER BY n DESC, menu`;

const zeros = n => new Array(n).fill(0);
const byCountDesc = (a, b) => b.n - a.n || (a.name < b.name ? -1 : 1);

// rows: 시각 순. at 은 한국 시각 'YYYY-MM-DDTHH:mm'
// extras: { vehicles: [{ user_name, id, n }], menus: [{ user_name, menu, n }] } — 둘 다 n 내림차순
function buildRecap(rows, extras) {
    const sessions = new Map();
    const players = new Map();

    for (const r of rows) {
        if (!r.at.startsWith(`${RECAP_YEAR}-`)) continue;
        const day = r.at.slice(0, 10);
        const month = Number(r.at.slice(5, 7)) - 1;
        const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
        const hour = Number(r.at.slice(11, 13));
        const picked = PICKED_WHEN[r.game_type] === r.is_winner;

        if (!sessions.has(r.session_key)) sessions.set(r.session_key, { at: r.at, day, month, weekday, hour, game: r.game_type, names: [] });
        sessions.get(r.session_key).names.push(r.user_name);

        if (!players.has(r.user_name)) {
            players.set(r.user_name, {
                name: r.user_name, games: 0, picked: 0, firstAt: r.at, lastAt: r.at,
                byGame: {}, byMonth: zeros(12), byWeekday: zeros(7), byHour: zeros(24),
                pickedStreak: 0, safeStreak: 0, days: new Map(), run: 0, runPicked: null, mates: new Map()
            });
        }
        const p = players.get(r.user_name);
        p.games++;
        p.lastAt = r.at;
        p.byMonth[month]++;
        p.byWeekday[weekday]++;
        p.byHour[hour]++;
        p.days.set(day, (p.days.get(day) || 0) + 1);
        const g = p.byGame[r.game_type] || (p.byGame[r.game_type] = { games: 0, picked: 0 });
        g.games++;
        if (picked) { p.picked++; g.picked++; }
        p.run = p.runPicked === picked ? p.run + 1 : 1;
        p.runPicked = picked;
        if (picked) p.pickedStreak = Math.max(p.pickedStreak, p.run);
        else p.safeStreak = Math.max(p.safeStreak, p.run);
    }

    const games = new Map();
    const days = {};
    const byMonth = zeros(12), byWeekday = zeros(7), byHour = zeros(24);
    let biggest = null, entries = 0, firstAt = null, lastAt = null;
    for (const s of sessions.values()) {
        firstAt = firstAt || s.at;
        lastAt = s.at;
        entries += s.names.length;
        games.set(s.game, (games.get(s.game) || 0) + 1);
        days[s.day] = (days[s.day] || 0) + 1;
        byMonth[s.month]++;
        byWeekday[s.weekday]++;
        byHour[s.hour]++;
        if (!biggest || s.names.length > biggest.participants) biggest = { at: s.at, game: s.game, participants: s.names.length };
        for (const a of s.names) {
            const mates = players.get(a).mates;
            for (const b of s.names) if (a !== b) mates.set(b, (mates.get(b) || 0) + 1);
        }
    }

    const vehicles = new Map(), menus = new Map(), menuTotals = new Map();
    for (const v of extras.vehicles) if (!vehicles.has(v.user_name)) vehicles.set(v.user_name, { id: v.id, n: v.n });
    for (const m of extras.menus) {
        if (!menus.has(m.user_name)) menus.set(m.user_name, { text: m.menu, n: m.n });
        menuTotals.set(m.menu, (menuTotals.get(m.menu) || 0) + m.n);
    }

    let topPair = null;
    const playerList = [...players.values()].map(({ days: playedDays, run, runPicked, mates, ...p }) => {
        const buddies = [...mates].map(([name, n]) => ({ name, n })).sort(byCountDesc);
        if (buddies.length && (!topPair || buddies[0].n > topPair.n)) topPair = { a: p.name, b: buddies[0].name, n: buddies[0].n };
        const [date, n] = [...playedDays].reduce((best, d) => d[1] > best[1] ? d : best);
        return {
            ...p, activeDays: playedDays.size, busiest: { date, n }, buddies: buddies.slice(0, TOP_BUDDIES),
            vehicle: vehicles.get(p.name) || null, menu: menus.get(p.name) || null
        };
    }).sort((a, b) => b.games - a.games || (a.name < b.name ? -1 : 1));

    return {
        year: RECAP_YEAR,
        totals: { sessions: sessions.size, entries, players: players.size, activeDays: Object.keys(days).length, firstAt, lastAt },
        byGame: [...games].map(([game, n]) => ({ game, sessions: n })).sort((a, b) => b.sessions - a.sessions),
        byMonth, byWeekday, byHour, days, biggest, topPair,
        topMenus: [...menuTotals].map(([menu, n]) => ({ menu, n })).sort((a, b) => b.n - a.n).slice(0, TOP_MENUS),
        players: playerList
    };
}

const cache = new Map();   // serverId → { at, recap }

async function getRecap(serverId) {
    const pool = getPool();
    if (!pool) return buildRecap([], { vehicles: [], menus: [] });

    const hit = cache.get(serverId);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.recap;

    const params = [serverId, RECAP_YEAR];
    const [rows, vehicles, menus] = await Promise.all([ROWS_SQL, VEHICLES_SQL, MENUS_SQL].map(sql => pool.query(sql, params)));
    const recap = buildRecap(rows.rows, { vehicles: vehicles.rows, menus: menus.rows });
    cache.set(serverId, { at: Date.now(), recap });
    return recap;
}

module.exports = { getRecap, buildRecap };
