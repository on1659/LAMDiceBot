// 서버별 결산 집계 시험 — DB 없이 buildRecap 만 본다(db/recap.js).  사용: node AutoTest/recap-build-test.js
const assert = require('assert');
const { buildRecap } = require('../db/recap');

const NONE = { vehicles: [], menus: [] };
const row = (at, session_key, game_type, user_name, is_winner) => ({ at, session_key, game_type, user_name, is_winner });
const player = (recap, name) => recap.players.find(p => p.name === name);

let passed = 0, failed = 0;
function test(label, fn) {
    try { fn(); passed++; console.log('PASS: ' + label); }
    catch (e) { failed++; console.log('FAIL: ' + label + '\n' + e.message); }
}

test('빈 기록', () => {
    const r = buildRecap([], NONE);
    assert.deepStrictEqual(r.totals, { sessions: 0, entries: 0, players: 0, activeDays: 0, firstAt: null, lastAt: null });
    assert.deepStrictEqual([r.year, r.byGame, r.days, r.biggest, r.topPair, r.topMenus, r.players], [2026, [], {}, null, null, [], []]);
    assert.deepStrictEqual([r.byMonth.length, r.byWeekday.length, r.byHour.length], [12, 7, 24]);
});

test('같은 세션은 한 판, 세션 없는 기록은 각각 한 판', () => {
    const r = buildRecap([
        row('2026-03-02T12:00', 'dice_1', 'dice', '가', true),
        row('2026-03-02T12:00', 'dice_1', 'dice', '나', false),
        row('2026-03-02T12:05', 'row:7', 'horse', '가', false),
        row('2026-03-03T12:05', 'archive-row:7', 'horse', '가', false)
    ], NONE);
    assert.deepStrictEqual(r.totals, { sessions: 3, entries: 4, players: 2, activeDays: 2, firstAt: '2026-03-02T12:00', lastAt: '2026-03-03T12:05' });
    assert.deepStrictEqual(r.byGame, [{ game: 'horse', sessions: 2 }, { game: 'dice', sessions: 1 }]);
    assert.deepStrictEqual(r.biggest, { at: '2026-03-02T12:00', game: 'dice', participants: 2 });
    assert.deepStrictEqual(r.players.map(p => [p.name, p.games]), [['가', 3], ['나', 1]]);
});

test('당첨 뜻이 게임마다 뒤집힌다', () => {
    const want = { 'dice': true, 'roulette': true, 'horse': true, 'ladder': false, 'spin-arena': false, 'deguri': false, 'balloon': false, 'derby': false };
    for (const [game, pickedWhen] of Object.entries(want)) {
        const r = buildRecap([
            row('2026-05-01T10:00', 's', game, '당첨', pickedWhen),
            row('2026-05-01T10:00', 's', game, '무사', !pickedWhen)
        ], NONE);
        assert.deepStrictEqual([player(r, '당첨').picked, player(r, '무사').picked], [1, 0], game);
        assert.deepStrictEqual(player(r, '당첨').byGame, { [game]: { games: 1, picked: 1 } }, game);
    }
});

test('모르는 게임은 판 수에만 들어간다', () => {
    const r = buildRecap([row('2026-05-01T10:00', 'a', 'old-game', '가', true), row('2026-05-01T10:01', 'b', 'old-game', '가', false)], NONE);
    assert.deepStrictEqual([r.totals.sessions, player(r, '가').games, player(r, '가').picked], [2, 2, 0]);
});

test('연속 기록 — 게임이 섞여도 시각 순으로 잇는다', () => {
    // 당첨 여부: O O O X X O X X X X
    const seq = [['dice', true], ['deguri', false], ['horse', true], ['dice', false], ['derby', true], ['ladder', false], ['roulette', false], ['balloon', true], ['dice', false], ['horse', false]];
    const r = buildRecap(seq.map(([game, w], i) => row(`2026-06-01T10:0${i}`, 's' + i, game, '가', w)), NONE);
    const p = player(r, '가');
    assert.deepStrictEqual([p.picked, p.pickedStreak, p.safeStreak], [4, 3, 4]);
});

test('단짝 — 함께한 판이 많은 순 셋, 서버 단짝 한 쌍', () => {
    const together = [['가', '나', '다'], ['가', '나'], ['가', '나', '라'], ['가', '다', '마'], ['가', '라'], ['가', '라']];
    const r = buildRecap(together.flatMap((names, i) => names.map(n => row(`2026-07-01T10:0${i}`, 's' + i, 'dice', n, false))), NONE);
    assert.deepStrictEqual(player(r, '가').buddies, [{ name: '나', n: 3 }, { name: '라', n: 3 }, { name: '다', n: 2 }]);
    assert.deepStrictEqual(r.topPair, { a: '가', b: '나', n: 3 });
});

test('자정 앞뒤는 다른 날·요일·시간', () => {
    const r = buildRecap([row('2026-01-31T23:59', 'a', 'dice', '가', false), row('2026-02-01T00:01', 'b', 'dice', '가', false), row('2026-02-01T00:30', 'c', 'dice', '가', false)], NONE);
    assert.deepStrictEqual(r.days, { '2026-01-31': 1, '2026-02-01': 2 });
    assert.deepStrictEqual(r.byWeekday, [2, 0, 0, 0, 0, 0, 1]);   // 2026-02-01 은 일요일
    assert.deepStrictEqual([r.byHour[23], r.byHour[0], r.byMonth[0], r.byMonth[1]], [1, 2, 1, 2]);
    const p = player(r, '가');
    assert.deepStrictEqual([p.busiest, p.activeDays, p.byWeekday, p.byHour[0]], [{ date: '2026-02-01', n: 2 }, 2, [2, 0, 0, 0, 0, 0, 1], 2]);
});

test('해 경계 — 2025년 마지막 밤은 빼고 2026년 첫 새벽은 넣는다', () => {
    const r = buildRecap([row('2025-12-31T23:30', 'a', 'dice', '가', true), row('2026-01-01T00:10', 'b', 'dice', '가', false), row('2027-01-01T00:00', 'c', 'dice', '가', true)], NONE);
    assert.deepStrictEqual([r.totals.sessions, r.totals.firstAt, r.totals.lastAt, player(r, '가').picked], [1, '2026-01-01T00:10', '2026-01-01T00:10', 0]);
});

test('탈것·메뉴 취향', () => {
    const r = buildRecap([row('2026-04-01T12:00', 'a', 'horse', '가', false), row('2026-04-01T12:00', 'a', 'horse', '나', true)], {
        vehicles: [{ user_name: '가', id: 'car', n: 5 }, { user_name: '가', id: 'boat', n: 2 }],
        menus: [{ user_name: '나', menu: '라떼', n: 3 }, { user_name: '나', menu: '녹차', n: 2 }, { user_name: '기록 없는 사람', menu: '녹차', n: 2 }]
    });
    assert.deepStrictEqual([player(r, '가').vehicle, player(r, '가').menu], [{ id: 'car', n: 5 }, null]);
    assert.deepStrictEqual([player(r, '나').vehicle, player(r, '나').menu], [null, { text: '라떼', n: 3 }]);
    assert.deepStrictEqual(r.topMenus, [{ menu: '녹차', n: 4 }, { menu: '라떼', n: 3 }]);
});

console.log(`\n${failed ? 'FAIL' : 'PASS'} — 통과 ${passed}, 실패 ${failed}`);
process.exit(failed ? 1 : 0);
