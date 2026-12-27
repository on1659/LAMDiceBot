# goal: art-auction

## One-line Goal
Add a new multiplayer game ("그림 경매", working title) where each player blindly rolls a 1–100 die, then a painting and its value are revealed, and the player whose roll is farthest from the value loses.

## Background / Motivation
The user wanted an auction-themed loser-picker. Two earlier designs were discussed and **rejected — do not revive them**:
- Players typing their own bid number: solved by bidding 1 or 100, and chat collusion ("everyone write 50") turns every round into a pure tiebreak.
- "Closest to the value loses": replaced by "farthest loses".

Dice-only values remove the positional strategy problem; the only player decision left is "keep my roll or reroll once".

## Confirmed Rules (decided by the user — do not reinterpret)
1. **Roll phase.** Each player rolls a 1–100 die. The painting's value is unknown to everyone during this phase.
2. **One reroll.** A player may roll a second time. The second value **replaces** the first (no pick-the-better, no sum). At most two rolls per player per round.
3. **Sign goes up immediately.** As soon as a player rolls, their character on the game canvas raises a sign. The sign on the canvas shows `?` — never the number.
4. **Own number only.** The rolled number is shown in a separate UI outside the game canvas, and **only to the player who rolled it**. Other players' numbers stay hidden until the reveal.
5. **Auto-roll.** When the game starts, the server rolls for every participant who has not rolled. The game proceeds as if everyone had rolled.
6. **Reveal.** On game start the painting and its value (1–100) are revealed, then the signs flip to show every player's number.
7. **Painting and value are per round.** Both are newly drawn by the server every round (not daily, not fixed).
8. **Loser.** The player whose number is farthest from the value (max `|roll - value|`) loses. Exactly one loser per round.
9. **Tiebreak.** If several players tie for farthest, a cute roulette among only the tied players picks the final one. The roulette outcome is decided by the server.
10. **Presentation should feel exciting**: auction atmosphere, gavel, sign reveal. Details below are suggestions, not decisions.

## In-scope
- New game type end to end, following `docs/GameGuide/NEW-GAME.md` (horse-race copy base, all 16 registration points, Phase D stats/ranking/sound placeholders).
- Server: roll / reroll / auto-roll, per-round value and painting draw, loser computation, tiebreak draw, history + DB record.
- Client: roll button and private "my number" UI, canvas with characters holding `?` signs, reveal sequence, tiebreak roulette animation, result overlay.
- Mobile and PC layouts from the start.

## Out-of-scope
- Any player-chosen number input.
- Daily / persistent painting values, real-world art prices.
- Cosmetic shop integration, tutorial steps content (register the FLAG_BITS bit only).
- Betting or currency.

## Acceptance Criteria
- [ ] A room of the new game type can be created from the dice lobby and joined via direct link.
- [ ] Each player can roll once and reroll once; a third roll attempt is rejected by the server.
- [ ] After a reroll the server keeps only the second value.
- [ ] Before reveal, no socket payload sent to player A contains player B's roll or the painting value (verify by inspecting payloads, including `getCurrentRoom` re-entry — lesson C-20).
- [ ] A player's own roll reaches only that player's socket and survives a page refresh during the roll phase.
- [ ] Starting the game auto-rolls for every participant with no roll.
- [ ] Reveal shows painting, value, then all numbers; the loser is the max-distance player.
- [ ] A forced tie (test hook or seeded values) triggers the roulette among only the tied players and yields one loser chosen by the server.
- [ ] Leaving / disconnecting during the roll phase cleans up that player's roll on both the `leaveRoom` path and the disconnect path (lesson C-19).
- [ ] `grep -c "Math.random" js/art-auction.js` shows no result-affecting usage.
- [ ] Every `socket.on()` in the new handler calls `ctx.checkRateLimit()` (security-guard hook blocks otherwise).
- [ ] `node -c` passes for all touched server files; 2-tab manual run completes roll → reveal → result → history.
- [ ] Layout verified at mobile (375px) and desktop widths.

## Related Files / Modules
| File | Role |
|------|------|
| `docs/GameGuide/NEW-GAME.md` | Mandatory checklist: 16 registration points, HTML/CSS/JS skeleton, pitfalls |
| `docs/GameGuide/lessons/_common.md` | Cross-game pitfalls (C-1…C-20); read before coding |
| `horse-race-multiplayer.html`, `js/horse-race.js` | Copy base for the new page |
| `socket/ladder.js` | Most recent game handler; reference for start flow, tie → rematch, history |
| `socket/dice.js`, `utils/crypto.js` (`seededRandom`) | Existing dice roll pattern |
| `socket/index.js`, `socket/rooms.js`, `socket/chat.js` | Register, gameType allowlist, leave/disconnect cleanup, re-entry masking |
| `utils/room-helpers.js` | `createRoomGameState()` — add this game's state |
| `routes/api.js` | Route, 301 redirect, `defaultGameStats`, `FREE_GAME_SLUGS`, `SERVER_ROOM_DIRECT_PATHS` |
| `dice-game-multiplayer.html` | Lobby entry (radio, colors, room card, 3 redirects) |
| `css/theme.css`, `js/shared/tutorial-shared.js`, `js/shared/server-select-shared.js`, `assets/sounds/sound-config.json` | Shared-system registration |
| `db/stats.js`, `db/ranking.js` | Phase D stats / `getFullRanking` |

New files: `socket/art-auction.js`, `art-auction-multiplayer.html`, `js/art-auction.js`, `css/art-auction.css`.

## Must-Preserve
- All shared modules (`js/shared/*`) keep their current signatures; cross-game check dice / roulette / horse after any shared change.
- `utils/room-helpers.js` gameState init for existing games is untouched.
- `FLAG_BITS`: take the next free bit by reading the code (NEW-GAME.md says 512 is next; **16 must never be reused**).
- Tutorial `VERSION` is shared by all games — do not bump it for this game alone.
- No dev-tool or bot code inside `server.js`, `routes/`, `socket/`.
- Numeric constants (die range, max rolls, timings) go in `config/` or a top-of-file `const` block.

## Fairness Constraints
- All randomness is server-side: every roll, the painting choice, the value, and the tiebreak winner. The client only visualizes.
- Rolls and the painting value are server-only fields until reveal: never broadcast, masked in `getCurrentRoom` re-entry.
- A roll is sent only to the socket of the player who rolled it.
- The value must be drawn so that no client can learn it before reveal. Draw it at game start, after rolls are locked.
- Rolls are locked at game start; no roll or reroll is accepted afterwards.
- The reroll limit is enforced on the server, not the client.

## Existing Integration Contract
- Standard room lifecycle: lobby → `/art-auction?createRoom=true|joinRoom=true` → `roomCreated` / `roomJoined` → module init (Chat / Ready / Order / Ranking / Sound / Tutorial).
- Required element IDs and script order per NEW-GAME.md §3.
- Game-end DB recording via `recordGamePlay`, `recordServerGame`, `recordGameSession` per NEW-GAME.md §6. Decide `isWinner` semantics by reading how `socket/ladder.js` records the "caught" player, and match it.
- Host disconnect grace handling per NEW-GAME.md §6.

## Presentation Suggestions (not decisions)
- Roll: die tumble, character pops a `?` sign overhead.
- Reveal: curtain drop on the painting, value counts up, gavel slam with screen shake.
- Signs flip one by one; the farthest sign gets a stamp.
- Tie: small roulette wheel with only the tied players.
- Sounds: gavel, crowd murmur (add keys as placeholders in `sound-config.json`).

## Execution Notes
- Recommended model: Claude Fable 5.2 for the socket contract, server-only masking, phase/state design, and reveal choreography — these are judgment-heavy and sit in the project's caution paths (`socket/*`, `utils/room-helpers.js`, `js/shared/*`). Sonnet acceptable for the mechanical registration points (routes, theme variables, lobby hunks, stats defaults).
- This document cannot enforce the model — the executing session's `/model` setting decides. If the session model is below the recommendation, surface it to the user and confirm before proceeding.
- `main` is production. Work on a feature branch.
- Restart the dev server after any `socket/*` change (no auto-reload).
- User-facing text must be plain Korean; use "에셋", not "자산".

## Open Questions (ask the user — do not guess)
- **"데구리 캐릭터"**: the user said each player's "데구리 캐릭터" raises the sign. No such name exists in the repository (grep for 데구리/데굴/대굴/deguri found nothing). Which character/asset is meant, and does it already exist?
- **Painting assets**: where do the paintings come from (new sprites, emoji/CSS placeholders, an existing asset set), and how many?
- **Game display name and slug**: "그림 경매" / `art-auction` are working titles.
- **When rolling is allowed and who starts**: assumed pre-start in the room with a host start, like other games, but not confirmed. Also unconfirmed: whether Ready state is required to roll.
- **Value display**: plain 1–100 number, or dressed up as a price (e.g. "73억")?
- **Minimum players**: not discussed.
