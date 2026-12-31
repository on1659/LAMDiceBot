# goal: server-year-recap

## One-line Goal
Each server gets one "2026 결산" button that opens a year-end recap page: a personal story (cards that advance one at a time) plus a server-wide ledger, in a dedicated night-sky look.

## Background / Motivation
User request (2026-12-31): "우리 각 서버별로 버튼 하나 만들면 올해 결산 볼 수 있게 — 저런 느낌으로", pointing at their own "팰월드 결산" artifact (home → per-person story slides → scrolling server ledger, dark night-sky palette, big gold numbers, sprites walking along the bottom).

Decided with the user:
- Scope = **personal recap + server-wide ledger** (both).
- Look = **dedicated night-sky screen**, independent of the site skin (approved deviation from DESIGN.md colour/typography; DESIGN.md "UX 원칙" — read little, no extra steps — still applies).

## In-scope

### 1. Data — `db/recap.js` (new)
- `getRecap(serverId)` → recap object for `RECAP_YEAR` (constant `2026`, defined in `config/index.js`).
- Source rows `R` = `server_game_records` UNION ALL `season_archives` (season reset moves rows to the archive — both are needed), filtered by `server_id` and KST year. Session key = `COALESCE(game_session_id, 'row:' || id)` (same as `db/ranking.js` calendar).
- Timestamps are TZ-less `TIMESTAMP`; convert with the `kst()` expression used in `db/admin-stats.js` (`col AT TIME ZONE current_setting('TimeZone') AT TIME ZONE 'Asia/Seoul'`). Year/month/day/weekday/hour are all KST.
- One query fetches the year's rows (user_name, game_type, is_winner, session key, KST timestamp); aggregation happens in a **pure function** `buildRecap(rows, extras)` (exported, no DB access) so it is testable without Postgres.
- **"당첨" (picked) is unified** — the stored `is_winner` means opposite things per game (verified in `socket/*.js`):
  - picked = `is_winner === true` for `dice`, `roulette`, `horse`
  - picked = `is_winner === false` for `ladder`, `spin-arena`, `deguri`, `balloon`, `derby`
  - any other game_type: counted in totals, picked = `false` (unknown).
- Extras (same server, KST 2026): `vehicle_picks` (favourite vehicle per user: vehicle_id, count) and `order_history` (favourite menu per user: menu_text, count; server top menus). Both are optional decorations — empty arrays when there is no data.
- In-memory cache per serverId, TTL constant (10 min) at the top of the file.
- No pool (file-stat mode) → return an empty recap (`totals.sessions = 0`), same convention as `db/ranking.js`.

Recap shape (names may be adjusted, content may not shrink):
```
{ year, serverName,
  totals: { sessions, entries, players, activeDays, firstAt, lastAt },
  byGame: [{ game, sessions }],            // desc
  byMonth: [12 numbers], byWeekday: [7], byHour: [24],
  days: { 'YYYY-MM-DD': sessions },         // for the year heat-calendar
  biggest: { at, game, participants },      // largest single game
  topMenus: [{ menu, n }],                  // up to 5
  players: [{ name, games, picked, activeDays, firstAt, lastAt,
              byGame: { [game]: { games, picked } },
              byMonth[12], byWeekday[7], byHour[24],
              busiest: { date, n },
              pickedStreak, safeStreak,     // longest consecutive picked / not-picked, by time order
              buddies: [{ name, n }],       // top 3 co-players by shared sessions
              vehicle: { id, n } | null, menu: { text, n } | null }] }
```

### 2. API — `routes/server.js`
- `GET /api/recap/:serverId(\\d+)` → `getRecap`. 404 when the server does not exist. Same access model as `GET /api/ranking/:serverId` (no extra auth — ranking/calendar are already readable by server id). Follows the existing handler style (try/catch, `{ error }`).

### 3. Page — `recap.html` (new, repo root) + `css/recap.css` + `js/recap.js`
- Route `GET /recap/:serverId(\\d+)` in `routes/api.js` (no-cache headers + `sendFile`, same pattern as `/deguri`).
- Viewer name = `userAuth.name` from localStorage (server identity; see `js/mobile-home.js` header comment). No name / no rows for that name → home shows the member pick list only.
- Three views in one page (reference structure):
  1. **Home** — eyebrow `{serverName} · 2026`, title, primary button "내 결산 보기" (when the viewer has rows), "서버 전체 기록 보기", and a pick list of other players (sorted by games desc). Deguri animals walk along the bottom.
  2. **Story** — one card at a time, story-style progress bars on top, auto-advance with pause, tap / ‹ › / keyboard arrows to move, "← 처음으로". Each slide = one big number or one fact + one short line. A slide whose data is missing or too thin is **skipped**, never shown empty. Slides, in order:
     - intro (name, server, year)
     - total games + rank among players + first game date
     - favourite game (bars per game)
     - picked count + picked rate vs server average
     - streaks (longest picked streak / longest safe streak)
     - hottest day + weekday bars + 24-hour bars
     - buddies (top 3 co-players)
     - taste (favourite vehicle and/or menu) — only when data exists
     - title card: one nickname chosen from the player's stats (see below) + 2×N summary grid + buttons (다시 보기 / 서버 전체 기록 / 다른 사람 보기)
  3. **Server ledger** — scrolling page: hero ("{serverName}, {activeDays}일 동안 이만큼 놀았다"), totals grid, games bars, 12-month bars, year heat-calendar (months × days), comparison table (player: 판 수 / 당첨 / 당첨률 / 논 날), awards grid (tap a card → top-5 popover).
- **Nickname (title card)** — deterministic, first match wins, thresholds as constants at the top of `js/recap.js`: 개근왕 (most active days) → 당첨 단골 (highest picked rate, min games) → 생존 전문가 (lowest picked rate, min games) → 올빼미 (share of games 00–05h) → `{game} 장인` (one game dominates) → fallback 꾸준한 참가자.
- **Awards** — 최다 참여, 최다 당첨, 당첨률 최고 / 최저 (min games constant), 개근왕, 올빼미, 최장 연속 당첨, 단짝 (pair with most shared sessions). An award with no eligible player is omitted.
- Game labels follow `GAME_META` in `js/shared/ranking-shared.js` (dice 주사위, horse 경마, roulette 룰렛, ladder 사다리타기, deguri 데구리, balloon 둥둥라이더, derby 데리스, spin-arena 회전 칼날; anything else "기타 게임"). Copy the labels into `js/recap.js` — do not modify the shared module.
- Deguri animals: base sheets `assets/deguri/creatures/{creature}.webp` (4 cols × 5 rows, row 0 = idle 4 frames) and walk sheets `{creature}-walk.webp` (4×1, cell 160, facing right). Use the non-hidden base animals only (hamster, hedgehog, panda, penguin, rabbit, raccoon, ribbonpig, turtle, cat, pufferfish). Decorative only (`aria-hidden`), stopped under `prefers-reduced-motion`.
- Look: night-sky palette modelled on the reference (`--night #111a2e`, panels `#1a2541/#212e50`, line `#2e3c66`, fg `#f3f5fb`, muted `#b9c3de`, gold `#f2c14e`), all colours declared once as CSS variables at the top of `css/recap.css`; fonts Jua (display) + Fredoka (numbers) + Pretendard (body, already used by the site). Per-player accent colour derived from the name (stable hash → fixed palette).
- Mobile-first (375×812 story card fills the screen, safe-area insets) and PC (story card max-width ~460px centred; ledger max-width ~1080px). No horizontal page scroll; wide tables scroll inside their own container.
- Empty state: a server with zero 2026 rows shows one line ("아직 2026년 기록이 없어요") and a back button.
- Back: "← 돌아가기" → `history.back()` when the referrer is same-origin, else `/`.
- No sound. No AdSense on this page (full-screen cards leave no ad slot; auto ads would overlap the story).
- User-facing copy: plain Korean, short. No "fallback/default/legacy" wording.

### 4. Entry buttons (one per server, both lobbies)
- **Mobile lobby** (`mobile.html` + `js/mobile-home.js`): a full-width row button using the existing `.news` style, placed right above `.quick-actions`, label "2026 결산", `hidden` unless a server is selected (toggle in `syncTop`). Click → `/recap/{serverId}`.
- **PC lobby** (`dice-game-multiplayer.html`): a button in `#serverInfoBar` next to `#serverMembersBtn`, same visual style (share the existing CSS rule), shown only when `currentServerId` is set (follow the members-button show/hide code). Click → `/recap/{currentServerId}`.
- Both buttons show only while the admin event `2026` ("2026 결산") is on; its state reaches the lobbies through the `recapEvent` socket event (boolean).
- The recap home view has a copy-link button ("링크 복사") that copies `{origin}/recap/{serverId}`.

### 5. Test — `AutoTest/recap-build-test.js` (new, plain node, no DB)
Feeds synthetic rows to `buildRecap` and asserts: session counting (shared session id vs `row:` keys), picked inversion per game type, streaks, buddies, KST day/hour bucketing across midnight, year boundary (2025-12-31 23:30 KST excluded, 2026-01-01 00:10 KST included), empty input.

## Out-of-scope
- Member-only access control (ranking APIs are already open by server id; not changed here).
- Free-play (no server) recap.
- Coins / skins / gacha numbers (ledger has no reliable per-server, per-year data).
- Fixing how the existing ranking popup counts `is_winner` for ladder/deguri/balloon/derby — report only.
- Share-image export, sound, year selector, admin toggles.
- Unused games (bridge-cross, pirate): no code touched; any old rows fall under "기타 게임".

## Acceptance Criteria
- [ ] `node AutoTest/recap-build-test.js` passes.
- [ ] `node -c` passes for every new/changed server-side file; server boots.
- [ ] `GET /api/recap/{id}` returns the shape above for a seeded local server; 404 for a missing server; rows outside KST 2026 are excluded; archived-season rows are included.
- [ ] `/recap/{id}` on 375×812: home → "내 결산 보기" (1 tap) → every slide readable without scrolling the page, auto-advance + tap + pause work, last slide buttons work; server ledger renders totals, bars, heat-calendar, table, awards.
- [ ] Same page on a 1440-wide PC viewport: no overflow, story card centred.
- [ ] A player with very few games sees no empty/NaN slide; a server with zero rows sees the empty state.
- [ ] Mobile lobby shows the "2026 결산" row only when a server is selected; PC lobby shows the button only in server mode; both open the right server's recap.
- [ ] No console errors on the page.

## Related Files / Modules
| File | Role |
|------|------|
| `db/recap.js` (new) | year rows query + pure `buildRecap` + cache |
| `config/index.js` | `RECAP_YEAR` |
| `routes/server.js` | `GET /api/recap/:serverId` |
| `routes/api.js` | `GET /recap/:serverId` page route |
| `recap.html`, `css/recap.css`, `js/recap.js` (new) | the page |
| `mobile.html`, `js/mobile-home.js` | mobile entry button |
| `dice-game-multiplayer.html` | PC entry button |
| `AutoTest/recap-build-test.js` (new) | pure-function test |
| `db/ranking.js`, `db/admin-stats.js` | patterns to follow (session key, `kst()`), read-only reference |
| `js/shared/ranking-shared.js` | `GAME_META` labels, read-only reference |
| `update-log.md` | one user-facing line |

## Must-Preserve
- No change to `socket/*`, `js/shared/*`, `css/theme.css`, `utils/room-helpers.js`, existing DB schema, or any existing API response.
- Queries are read-only and parameterized; no user input interpolated into SQL.
- Existing lobby behaviour: mobile first-screen counts (DESIGN.md UX 원칙) must not get worse — the new row sits below the room list, outside the first screen, and is hidden in free mode.
- CRLF files (`routes/*`, `db/*`, some html) keep their line endings — edit surgically, never rewrite whole files.
- Game results stay server-decided; the recap is read-only presentation.

## Execution Notes
- Recommended model: strongest current Claude model for `buildRecap` semantics (picked inversion, KST bucketing, streak/buddy logic) and for the page's visual craft. A cheaper model is acceptable for the route wiring and the two entry buttons.
- This document cannot enforce the model — the executing session's `/model` setting decides. If the session model is below the recommendation, surface it to the user and confirm before proceeding.

## Fairness Constraints
- None changed: no RNG, no game outcome logic. Client code must not use `Math.random()` for anything that looks like a result; decorative sprite wandering may use a seeded/time-based variation instead (avoids the fairness-guard warning).

## Existing Integration Contract
- Server identity on the client = `localStorage.userAuth.name`; current server on mobile = `server.serverId` in `js/mobile-home.js`, on PC = `currentServerId` in `dice-game-multiplayer.html`.
- `/api` router rate limit (100 / 15 min per client) applies to the new endpoint; the page makes exactly one API call per load.
