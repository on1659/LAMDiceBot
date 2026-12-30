# goal: derby-viewer-feedback-polish

## One-line Goal
Polish 데리스 (`derby`) across four high-impact viewer-feedback areas: result overlay readability/duration/auto-scroll & compact waiting layout, overhead badge de-overlapping & finish micro-slow & sharper cut-in portraits & clean podium staging, mobile rank-list picker labels & floating sound-enable prompt, and 3D deguri skin integration & short-race light gimmicks.

## Background / Motivation
A 100-viewer screening feedback report on 데리스 (`/deris`) surfaced four recurring usability and presentation friction points:
1. On dark themes, the result overlay hero (`당첨: ○○○`, reason) renders light theme-flipped text (`--text-primary` / `--text-muted`) over the bright pastel sky-to-grass hero banner (`--deguri-result-head-bg`), causing severe contrast failure; the 3-second auto-highlight timer closes the result card too fast; 6-character nickname truncation clips names unnecessarily; single-winner auto-order expansion pushes `#derbyView` off-screen during auto-highlight; and the waiting picker panel takes excessive vertical space while lacking a concise "당첨 = 벌칙" cue.
2. Close finishes (`FINISH_GAP_MIN = 0.12s`) cause overhead `N등` / `N등 ★당첨` popups and racing head badges to overlap; constant 1.5× speed across the finish line leaves too little time to enjoy the `사진 판정!` / `N등 ★당첨` crossing; 256×256 non-antialiased portrait baking looks jagged in large skill cut-ins; and 4th+ animals behind the podium are half-occluded by the 1st–3rd step boxes.
3. On mobile (`<= 760px`), `.drs-chips .tx` is completely hidden so viewers cannot tell who picked which animal on the live rank list; and because site sound defaults to OFF, players miss audio cues unless prompted gently inside the 3D viewport.
4. Players' equipped deguri skins are not reflected on 3D derby runners, and short races (including tie rematches) have zero gimmicks, making them feel flat.

## In-scope
- **Item 1 — Result Overlay, Auto-Highlight Scroll & Waiting Layout (`derby-multiplayer.html`, `css/derby.css`, `js/derby.js`)**
  - Override result overlay hero text colors under `body[data-game="derby"]` in `css/derby.css` (without modifying `css/deguri.css`) using existing `css/theme.css` tokens (`var(--text-on-light)` / `var(--deguri-result-head-sub)` on PC pastel hero; `var(--mobile-ink)` / `var(--mobile-muted)` on `body.mobile-ui` soft card) for >= 4.5:1 contrast in both light and dark themes.
  - Increase `HIGHLIGHT_AUTO_MS` from `3000` to `6500` ms while preserving immediate manual `[확인]` close.
  - Increase `RESULT_NAME_MAX` from `6` to `12` and widen `body[data-game="derby"] .result-card.deguri-result-card` on desktop (`min(92vw, 380px)`).
  - When auto-highlight starts (`playHighlight(false)`), smoothly scroll `#derbyView` into view (`scrollIntoView({ behavior: 'smooth', block: 'center' })`) unless the user is typing in an `INPUT`/`TEXTAREA`/contentEditable element or viewing in Document PiP.
  - Compact vertical spacing/padding of `body[data-game="derby"] #deguriPickSection` (preserving >= 44px touch targets on mobile) so more of the 3D starting gate is visible on first paint, and update the short vote hint to `안 고르면 꼴등 · 당첨이 쏘기!`.
- **Item 2 — Badge Stacking, Target-Finish Micro-Slow, High-Res Cut-in Portrait & Podium Back Row (`js/derby-3d.js`, `js/derby-timing.js`, `AutoTest/derby-director-test.js`)**
  - Add screen-space rectangle collision avoidance in `placeTags()` (`js/derby-3d.js`) with priority order `target finish badge (★당첨) -> my animal -> higher finish rank -> head badges`, shifting lower-priority overlapping badges upward (`y` offset) and keeping `★당첨` on top.
  - Add a deterministic finish micro-slow window in `js/derby-timing.js` `plan()` for long races with `N > 1` (`T.finSlow = { pre: 0.30, post: 0.08, scale: 0.48 }`), adding ~0.54s display time right across the target runner's finish crossing while using pure arithmetic (`+ - * /`, comparisons) shared identically by server and clients. Update `AutoTest/derby-director-test.js` speed assertions to verify this exact window.
  - Upgrade portrait baking (`portrait()` in `js/derby-3d.js`) to 1024×1024 render target supersampled smoothly down to 512×512 PNG (one-time bake per runner; zero per-frame race overhead).
  - Reposition 4th+ non-target animals on the podium (`V.podium.rest` in `js/derby-3d.js`) to flank outside the 1st–3rd step boxes (avoiding the target spotlight slot when `target > 3`) so their bodies and faces are unclipped.
- **Item 3 — Mobile Rank-List Picker Labels & Floating Sound Prompt (`derby-multiplayer.html`, `css/derby.css`, `js/derby.js`, `js/derby-3d.js`)**
  - On mobile (`@media (max-width: 760px)`), show concise picker labels (`나` for my animal, representative picker nickname up to 4 chars with ellipsis for others) inside `.drs-chips` at `23cqw` width with `max(12px, 3.1cqw)` font size, and sync `V.ev.clear.tall` in `js/derby-3d.js` to `[0.24, 0.1]` so 3D framing clears the rank list.
  - Add a floating `#derbySoundBtn` pill inside `#derbyView` (top-right below `.drs-bar`, clear of `.drs-bar`, `.drs-my`, `.drs-chips`, and `#deguriReplayBadge`) showing `🔇 소리 켜기` when sound is OFF (preserving default OFF policy) and switching to a compact `🔊` toggle when ON; clicking enables sound with bidirectional `ControlBar` sync, resumes active race loops on user gesture, and continues working inside Document PiP.
- **Item 4 — Deguri Skin 3D Integration & Short-Race Light Gimmicks (`socket/deguri.js`, `socket/derby.js`, `socket/derby-sim.js`, `js/derby-3d.js`, `js/derby-3d-crowd.js`, `AutoTest/derby-determinism-test.js`, `AutoTest/qa-derby-flow-test.js`)**
  - Load logged-in accounts' deguri cosmetics safely (no-op fallback when DB is unavailable or guest) on `derby:requestState`, resolve any equipped deguri skin for a racing animal to a supported 3D skin (`spec.skin`, `gentleman`, `bloom`, `sprout`, `royal`, or `'base'`), and attach `players[i].skin` ONLY inside `startDerby()` after `sim.simulate()` finishes (deterministic seed selection if multiple pickers on the same animal have skins).
  - Apply `actor.setSkin(skin)` in `js/derby-3d.js` before `portrait(R)` baking, and preserve `R.skin || 'base'` when `js/derby-3d-crowd.js` restores runner skins after crowd atlas baking.
  - Allow light arcade gimmicks in short races (`mode === 'short'`) in `socket/derby-sim.js`: light body bumps (`bump`, `p = 1`, cap 2), 1–2 chili pepper boosts (`item{kind:'boost'}` / `boost`), and 1 light pebble stumble (`stumble`), while strictly keeping heavy gimmicks (`throw`, `hitItem`, `dodge`, `miss`, `leap`, `boulder`, `knock`, `jump`, `dizzy`, `taunt`, `skill`, non-end `trip`) at 0 and keeping cut-ins at 0, finish gaps >= `FINISH_GAP_MIN`, and short-race playback in 21–29s. Update `AutoTest/derby-determinism-test.js` and `AutoTest/qa-derby-flow-test.js` accordingly.

## Out-of-scope
- Modifying `css/deguri.css`, `js/deguri.js`, `js/balloon.js`, or any other game's UI/gameplay.
- Adding a skin shop/gacha modal inside 데리스 (only reading already-equipped deguri skins).
- Changing site-wide default sound OFF policy or modifying `js/shared/control-bar-shared.js`.
- Modifying `tools/deguri3d/` or adding new 3D GLB assets.
- Changing short-race cut-in policy (short races remain zero cut-in, zero micro-slow).

## Acceptance Criteria
- [ ] `node -c` passes on every modified JS file.
- [ ] `node AutoTest/check-hardcoded-colors.js` reports 0 new hardcoded colors.
- [ ] Grep for dangerous `document.*` patterns and new client `Math.random()` returns 0 hits.
- [ ] `node AutoTest/derby-determinism-test.js` passes ALL checks (determinism, species-independence, finish gaps >= `FINISH_GAP_MIN`, short-race light gimmicks present & heavy gimmicks = 0, short raceS 21–29s).
- [ ] `node AutoTest/derby-director-test.js` passes ALL checks including long-race finish micro-slow verification and short-race constant pace.
- [ ] `node AutoTest/derby-highlight-test.js` passes ALL checks across 100 seeds × N=2..6 × both modes.
- [ ] Live server tests (`qa-derby-flow-test.js`, `qa-derby-edge-test.js`, `qa-derby-gate-test.js`) pass ALL checks including secret-pick non-leakage and PiP `cssText` style serialization check.
- [ ] `node AutoTest/derby-3d-shots.js <port> <outDir> --only=05,06,08,09,11e` renders with 0 page errors on PC and phone.

## Related Files / Modules
| File | Role |
|------|------|
| `derby-multiplayer.html` | Beginner vote hint copy, `#derbySoundBtn` inside `#derbyView`, `?v=` cache-busting |
| `css/derby.css` | Derby-scoped result contrast, compact waiting layout, mobile rank list with picker names, `#derbySoundBtn` styling |
| `js/derby.js` | `HIGHLIGHT_AUTO_MS = 6500`, `RESULT_NAME_MAX = 12`, auto-highlight scroll guard, floating sound button & `ControlBar` sync |
| `js/derby-timing.js` | Deterministic target-rank finish micro-slow (`T.finSlow`) for long races |
| `js/derby-3d.js` | Overhead badge stacking (`placeTags`), 1024->512 supersampled portraits, podium flanking positions, `V.ev.clear.tall` sync, runner `setSkin` |
| `js/derby-3d-crowd.js` | Restore `R.skin || 'base'` after baking crowd atlas |
| `socket/deguri.js` | Export safe `loadUserAccount` and `equippedSkin` helpers for derby |
| `socket/derby.js` | Load logged-in account cosmetics on `derby:requestState`, resolve & attach `players[i].skin` only at `derby:reveal` post-sim |
| `socket/derby-sim.js` | Light gimmicks (`bump`, `boost`, `stumble`) for `mode === 'short'` while preserving determinism & finish gaps |
| `AutoTest/derby-determinism-test.js` | Update short-race assertions to new light-gimmick contract |
| `AutoTest/derby-director-test.js` | Update long-race pace check for finish micro-slow window |
| `AutoTest/qa-derby-flow-test.js` | Update short-race event assertion to light-gimmick contract |

## Must-Preserve
- Secret pick contract: never expose any other player's pick or skin before `derby:reveal` (`derby:stateUpdated`, `preview`, `getCurrentRoom`).
- Server-only race outcome and shared deterministic timing (`TM.plan(reveal).totalMs === reveal.durationMs`).
- Zero side effects on `deguri`, `balloon`, `horse-race`, `dice`, `roulette`, `ladder`.
- PiP `cssText` compatibility (no `var()` shorthand + longhand conflicts in `css/derby.css`).
- AdSense blocks and FOUC prevention script order in `derby-multiplayer.html`.

## Execution Notes
- Recommended model: Strongest current model (Opus-class) for timing/simulation invariants, 3D projection stacking, and skin security boundary — mistakes affect cross-client sync or fairness. Standard model acceptable for CSS layout/contrast polish and cache-busting.
- This document cannot enforce the model — the executing session's `/model` setting decides. If the session model is below the recommendation, surface it to the user and confirm before proceeding.

## Fairness Constraints
- `socket/derby-sim.js` must remain 100% deterministic from `seed` and species/owner/skin-independent (`p.skin` is attached strictly after `sim.simulate()`).
- `js/derby-timing.js` must use only `+ - * /` and comparisons (no `Math.random`, no `Date`, no trig) so server and browser produce identical `totalMs`.
- Client JS must not add any `Math.random()` calls.
- Short-race light gimmicks must draw strictly from the seeded PRNGs and preserve `FINISH_GAP_MIN` (`0.12s`) and `crossOrder === finishOrder`.

## Existing Integration Contract
- Socket events (`derby:pick`, `derby:vote`, `derby:setMode`, `derby:start`, `derby:reset`, `derby:requestState`, `derby:stateUpdated`, `derby:reveal`, `derby:gameEnd`, `derby:roundReset`, `derby:gameAborted`) keep their exact names and required payload fields.
- `Derby3D` public API (`init`, `rehost`, `showLineup`, `playReveal`, `playHighlight`, `stopHighlight`, `stop`, `setMe`, `setMyPick`, `isRacing`, `onFinish`, `onFinale`, `onEvent`, `onStart`, `probe`, `debug`) remains backward-compatible.
- `ControlBar` (`js/shared/control-bar-shared.js`) and `SoundManager` (`assets/sounds/sound-manager.js`) contracts remain unchanged.
