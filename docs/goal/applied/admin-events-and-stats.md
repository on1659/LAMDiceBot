# goal: admin-events-and-stats

## One-line Goal
Let the admin register several event strings at once (list + add + remove, stored as one bitmask int), and make `/admin` show the data the server already collects, organised in tabs like the standalone Deguri admin.

## In-scope
- `db/event.js`: a code table of events `{ no: 1..31, value, name, effect }`; the on-state is one int in `app_settings.event_bits`, checked with `bits & (1 << (no - 1))`. A string not in the table is refused with the list of usable strings.
- One-time carry-over: when `event_bits` does not exist yet, the old `event` row (`'1225'` or empty) decides the first value.
- Admin 이벤트 tab: add box, list of the events that are on (number, string, name, effect), a remove button per row.
- Admin tabs: 현황 / 통계 / 코인·스킨 / 게시판 / 서버 / 유저 / 이벤트.
- `GET /api/admin/stats?days=7|30|90` (`db/admin-stats.js`): visitors, plays per day / game / hour (KST), recent games, sign-ups, coins, popular skins, highlight votes, top menus, ad pings.
- Active rooms: correct in-progress state for deguri, balloon, derby, ladder, spin-arena; connected screens and devices now.

## Out-of-scope
- New tracking (referrers, page views, device history), player notice banner, coin coupons.
- Board moderation; the board tab is read-only.
- Automatic event start/end dates.

## Acceptance Criteria
- [x] Two or more events can be on together; removing one leaves the others (unit test with a second fake event, including no. 31).
- [x] An unknown string is refused and changes nothing.
- [x] A server restart keeps the state; an old `event = '1225'` row becomes no. 1 on.
- [x] `AutoTest/qa-christmas-event-test.js` passes.
- [x] Every `/api/admin/*` read returns 401 without a token.
- [x] The page works at 375 px and in dark mode without console errors.

## Must-Preserve
- `isChristmas()` signature (three socket handlers use it); open rooms are told on every change.
- User-provided text is escaped or set with `textContent`.
