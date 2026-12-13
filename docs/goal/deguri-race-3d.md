# goal: deguri-race-3d

## One-line Goal
Add a new multiplayer game "데리스" (public path `/race`, internal gameType `derby`) where each room member's 3D deguri animal runs an oval dirt track; the server decides the whole race, clients replay it in Three.js using the committed `tools/deguri3d` models, skins, run/win motions and species boosts. Playable on the test server (lamtest), hidden on production.

## Background / Motivation
- User wants the "산삼 경주 대회" artifact feel (oval track, broadcast camera, item fights, podium) but with deguri 3D characters, character design untouched.
- Deguri 3D rigs have no reaction clips (kick, stumble, dizzy, taunt...). User decision (2026-12-14): **drop every motion the deguri rig lacks.** The only interference is a thrown object like 둥둥라이더's poke — a **water balloon (물풍선)**. If it cannot look right, no interference at all is acceptable.
- Usage guide: `tools/deguri3d/README.md` (Three.js 0.187.0, `createCharacter`, `makeMotion`, `makeBoosts`).

## Decided facts
- Name 데리스 (user decision 2026-12-14, short for 데구리 레이스), path `/race`, gameType `derby`, files `derby-multiplayer.html`, `js/derby*.js`, `css/derby.css`, `socket/derby.js`, `socket/derby-sim.js`.
- Result rule: **last place is 당첨** (fixed, like balloon `target:'last'`). No vote UI in v1.
- Runners: ready users, min 2 (1 when IS_LOCAL_DEV), **max 12**; extras excluded (same as balloon slice).
- Animal: each player picks one of the 10 `PICKABLE_CREATURES` (ids equal the 3D model ids); unpicked → `CREATURES[i % 10]` by join order. Duplicates allowed.
- Skin: v1 renders every runner with 3D skin `base`. (2D skin catalog does not map to 3D skins; mapping is out of scope.)
- Coins: add `derby` to `WALLET_GAMES` and call `deguri.awardRaceCoins` at game end like balloon (shared deguri wallet).
- Gate: `DEV_GATED_GAMES.derby`; lobby entries only appear when a dev flag says so.
- Screen text: **no captions / commentary / stamp words** on the game canvas (project rule 2026-11-24). Allowed: name tags/number plates, progress bar, rank chips, 3·2·1 digits, result list after the race.

## In-scope
1. **Server sim `socket/derby-sim.js`** (pure, deterministic from a server seed): port the 산삼 race model (speed/stamina/phases/spurt/lane-change/blocking, per-race random stats per runner — no visible stats) to N≤12 runners on an oval (`path(u,lane)` two straights + two semicircles). Course length so a race lasts ~25–35 s. Events:
   - `boost` {t,i,dur}: species boost; speed multiplier for `dur` (≈1.5–2 s); 1–3 per runner per race at sim-chosen moments (trailing runners slightly more likely).
   - `throw` {t,i,j,fly} / `splash` {t,j,dur} / `dodge` {t,j}: water balloon from a runner to someone 1.5–8 m ahead in a nearby lane; on hit the target slows (≈0.55× for ≈1.2 s), no fall; dodge = small hop (whole-body, uses jump height in frames).
   - `finish` {t,i,place}.
   Output: `{durationMs, sampleMs (100), frames:[[d,lane,y]...per runner] per sample, events, finishOrder, laneCount}`. Finish detection and late-runner fill like 산삼 `endWait`.
2. **Server socket `socket/derby.js`** copying balloon's lifecycle and contract with prefix `derby:` — `derby:pick`, `derby:start` (host), `derby:reset` (host), `derby:requestState`; emits `derby:stateUpdated`, `derby:error`, `derby:gameAborted`, `derby:reveal`, `derby:gameEnd`, `derby:roundReset`. Every `socket.on` calls `ctx.checkRateLimit()` first. Seed/timeline/result server-only until reveal; reveal payload = sim output + `players[{id,owner,creature,colorIdx}]` + `result:{selected,rankings}`. End timer = COUNTDOWN_MS + durationMs + hold. DB record like balloon (`recordGamePlay`, `recordServerGame`, `recordGameSession` gameRules `'last-derby'`).
3. **Registration** (follow balloon one by one): socket/index.js, rooms.js allowlist + getCurrentRoom masking + leaveRoom cleanup, chat.js disconnect cleanup, shared.js leaver cleanup, utils/room-helpers.js `gameState.derby`, config DEV_GATED_GAMES, routes/api.js (`/race` route, SERVER_ROOM_DIRECT_PATHS, FREE_GAME_SLUGS `race`, active-room check, default stats), db/stats.js DEFAULT_GAME_STATS, og-meta label, free.js maps, free-invite maps, ranking-shared label, tutorial FLAG_BITS next free bit (2048), server-select-shared name key, mobile-games.js entry + mobile-game.js ROOM_KEYS, dice lobby radio/icon/redirect keys, theme.css tokens (light+dark), devFlags `derbyEnabled` so lobby entries appear only on test server/local. Icon: reuse an existing ui icon (no new sprite).
4. **Client page `derby-multiplayer.html` + `js/derby.js` + `css/derby.css`**: copy balloon page shell (chat, ready, users list, host start/reset, animal pick row, result panel, mobile layout) and replace the stage with a Three.js canvas.
5. **3D renderer `js/derby-3d.js` (ES module)**: importmap to three@0.187.0 (jsdelivr) + `three/addons/`; imports `/tools/deguri3d/crew/viewer/character.js`, `/tools/deguri3d/race/motion.js`, `/tools/deguri3d/race/boosts.js`. Loads only species present. Oval dirt track, rails, start gate, finish line, simple stands, ranch tone (Race.html look). Broadcast camera (start sweep → side follow of pack → final straight → finish slow cut) and podium: top 3 on podium with `pose('win')`, everyone else `pose('rest')`. Runners: `pose('ready')` before start, `pose('run', t, d*STRIDE, intensity, load)` while racing, idle after. Number plate sprite above each, my runner marked. Water balloon: a small blue translucent sphere mesh arcing from thrower's hand height to target; splash = droplet particles + brief body squash/tilt on the parent group (no bone clip). Boost: species effect from boosts.js triggered at event times (see 6).
6. **`tools/deguri3d/race/boosts.js` change (minimal)**: add an exported trigger API so effects play at given times: e.g. `makeBoostsAt(scene)` returning `(actors, now, reduced)` where each actor carries `boosts:[{t,dur}]`, cache keyed per runner (not per species). Existing `makeBoosts` behaviour and the per-species effect drawing stay unchanged.
7. **Tests**: `AutoTest/derby-determinism-test.js` (same seed ⇒ identical output for N=1,2,6,12), `AutoTest/qa-derby-flow-test.js` (Playwright + bot: create room, start, both tabs get same reveal, masking check, finish → gameEnd, next round), gate test variant (prod mode rejects `derby`).

## Out-of-scope
- Betting, odds, tactics, training, tournaments, commentary text, skill cut-ins (산삼 single-player systems).
- Kicks, trips, stumbles, dizzy, taunts, rocks — any reaction needing a missing rig clip.
- 2D skin → 3D skin mapping, shop changes, Jev highlight/GIF, sounds beyond none/basic, production release.
- Editing existing deguri/balloon/horse game behaviour.

## Acceptance Criteria
- [ ] `node -c` passes for all new/changed server files; server boots locally.
- [ ] Determinism test passes; race duration 25–35 s across 30 seeds for N=2..12; last place always unique.
- [ ] On local/lamtest: create 데구리 레이스 room from the lobby, second player joins, both pick animals, host starts, both clients show the same race and the same 당첨 (last place).
- [ ] Characters keep original proportions, outlines and base skin; run uses species run motion; top 3 do species win pose on podium.
- [ ] At least one water balloon throw with visible splash and slowdown appears in a typical 6-runner race; species boost effects show at boost events.
- [ ] No caption/commentary words on the canvas.
- [ ] Phone 375×812 and PC layouts usable; 12 runners keep ≥ 30 fps on a desktop browser.
- [ ] With `DEV_GAMES` unset (prod mode) creating a `derby` room is rejected and lobby shows no entry.
- [ ] Existing games unaffected (balloon/deguri/horse flow tests still pass or fail only as before).

## Related Files / Modules
| File | Role |
|------|------|
| socket/balloon.js, socket/balloon-sim.js | lifecycle/contract template |
| balloon-multiplayer.html, js/balloon.js, css/balloon.css | page shell template |
| socket/deguri.js | PICKABLE_CREATURES, WALLET_GAMES, awardRaceCoins |
| tools/deguri3d/** | 3D models, skins, motion, boosts (README) |
| docs/GameGuide/NEW-GAME.md, lessons/_common.md (C-19,C-20,C-24,C-25,C-38,C-44) | registration & pitfalls |
| AutoTest/qa-balloon-flow-test.js, balloon-determinism-test.js, qa-balloon-gate-test.js | test templates |

## Must-Preserve
- Existing socket contracts of all games; shared modules behave the same for other games.
- `tools/deguri3d` character design: proportions, `_ink` outline meshes, bone names, skins; motion.js untouched.
- FLAG_BITS values already assigned never change.

## Execution Notes
- Recommended model: Claude Opus 5.5 for sim + socket + 3D renderer (determinism, server contract, visual judgment). Sonnet acceptable for mechanical registration edits.
- This document cannot enforce the model — the executing session's `/model` setting decides. If the session model is below the recommendation, surface it to the user and confirm before proceeding.

## Fairness Constraints
- Seed from server RNG only; result decided before reveal; seed never sent to clients.
- Client uses no Math.random for anything result-related (visual-only particles may use it).
- Skins/animal choice never influence the sim result (species has no stat effect).

## Existing Integration Contract
- ReadyModule auto-ready, host-only start/reset, scheduled-start not supported in v1 (do not add to SUPPORTED_GAME_TYPES).
- getCurrentRoom must mask `timeline`, `seed`, `result` of `gameState.derby` (C-20/C-25).
- leaveRoom and disconnect cleanup paired (C-19).
