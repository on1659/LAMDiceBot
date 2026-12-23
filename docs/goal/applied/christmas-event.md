# goal: christmas-event

## One-line Goal
When the admin sets the event string to `1225`, 둥둥라이더 (balloon) and 데리스 (derby) switch to a Christmas look: every animal wears a Santa or Rudolph costume nobody can change, and both race scenes are dressed for Christmas (trees, snow, lights).

## In-scope
- `/admin` "이벤트" tab: one string, stored in the DB (`app_settings`), survives restarts.
- Balloon: every player's animal uses the `xmas` skin sheets while the event is on. All 10 selectable animals are covered (5 Santa, 5 Rudolph). Animals can still be picked; skins cannot.
- Derby: while the event is on the line-up is always the same 4 animals: penguin and pig as Santa, panda and hamster as Rudolph, with 3D head gear built in code.
- Derby: 3D trees, snow and red trim in the stadium while the event is on. Balloon: trees, light strings, snow ground and falling snow behind the obstacles.
- Rooms that are already open pick up a change as soon as the admin saves it, except during a race.

## Out-of-scope
- Other games. 데구리 keeps its normal skins.
- Granting the costume to anyone's inventory. Clearing the string returns everyone to their own skin.

## Acceptance Criteria
- [x] Saving, reloading, restarting and clearing the string all behave; unauthenticated calls get 401.
- [x] Balloon waiting state and reveal both carry `skin: 'xmas'` for every player, with and without an equipped skin.
- [x] `deguri:equip` for a skin is refused in a balloon room during the event; snacks still equip; both work again once it is cleared.
- [x] The balloon closet and shop offer no skins during the event.
- [x] A new derby round during the event has exactly the 4 fixed animals, all in costume; a normal round has 4 to 6 random ones, none in costume.
- [x] With the event off, both games look and behave as before.

## Related Files / Modules
| File | Role |
|------|------|
| `db/event.js`, `db/init.js`, `routes/server.js`, `admin.html` | Event string storage, API, admin tab |
| `socket/balloon.js`, `socket/deguri.js` | Forced skin, equip refusal |
| `js/balloon.js`, `js/deguri-shop.js`, `js/deguri-closet.js`, `js/deguri-gacha.js` | Icons, hidden skins |
| `socket/derby.js`, `js/derby.js`, `js/derby-3d.js`, `js/derby-character.js`, `js/derby-headwear.js` | Fixed line-up, 3D costumes |
| `js/derby-3d-xmas.js`, `js/derby-3d-world.js`, `js/balloon-render.js` | Christmas scenery |
| `assets/deguri/creatures/*-xmas.webp`, `assets/balloon/creatures/*-xmas-*.webp` | Costume sheets |

## Must-Preserve
- `/api` stays rate limited; admin login attempts still count.
- 데구리, horse race, ladder and spin arena share the shop shell: no change for them.
- Skins, wallets and equipped items in the DB are never rewritten by the event.

## Fairness Constraints
- Costumes and trees never enter a simulation, a seed or a ranking.
- The derby line-up is chosen by the server only. Four animals is already a legal line-up size.

## Existing Integration Contract
- Skin sheets are found by file name: `{animal}-{skin}.webp` and `{animal}-{skin}-{hang|blow|fall|poke}.webp`.
- Derby picks stay secret until the start.

## Execution Notes
- Recommended model: the strongest current Claude model for the line-up change and visual judgement; a cheaper model is acceptable for mechanical edits.
- This document cannot enforce the model — the executing session's `/model` setting decides. If the session model is below the recommendation, surface it to the user and confirm before proceeding.
