# goal: art-auction

## One-line Goal
Add a new multiplayer loser-picker game "그림 경매" (`/art-auction`, gameType `art-auction`): a painting is on show with an auctioneer's hint (cheap / expensive), each player secretly rolls once on a cheap die (1–50) or an expensive die (51–100), then the price is revealed and players' numbers flip one by one while the "current most likely loser" keeps changing; the player farthest from the price loses.

## Background / Motivation
Auction-themed loser-picker. Two earlier designs were rejected and must not come back:
- Players typing their own bid (solved by bidding 1/100; chat collusion "everyone write 50" makes every round a tiebreak).
- "Closest to the value loses" — replaced by "farthest loses".
Dice-only values remove positional strategy. A plain 1–100 die with a reroll was dropped (user 2026-12-06): "aim near 50" was an obvious solved strategy. The only decision now is "believe the auctioneer or not" — one tap on one of two buttons.

## Confirmed Rules (user decisions — do not reinterpret)
- **Round open (user 2026-12-06).** When a round opens the server picks the painting and an auctioneer hint side (`cheap`/`expensive`) and shows both right away (painting in the frame, hint as an auctioneer speech line). The price does not exist yet.
- **Roll phase.** From entering the room until the host starts, any player in the room may roll. Ready state is NOT required to roll. Two buttons: 싸게 (1–50) / 비싸게 (51–100). **One roll per round, no reroll.** Enforced by the server.
- **Persistence (user 2026-12-04).** A player's roll and chosen side survive leaving and re-entering the room (and page refresh) within the same round. Keyed by user name. Cleared when a round starts.
- **Sign goes up immediately.** As soon as a player rolls, their character raises a sign showing `?` — never the number. The chosen side is not shown to others.
- **Own number only.** The rolled number is shown in a separate UI outside the canvas, only to the roller.
- **Participants.** Ready players only (same ready rule as other games). Minimum 2 (1 on local dev server, like deguri/balloon).
- **Auto-roll.** On start, the server rolls 1–100 for every participant without a roll.
- **Price.** Drawn at start, after rolls lock: from the hinted half with probability 0.75, otherwise from the other half (hint is right 3 times out of 4).
- **Reveal (user 2026-12-07 — price first, then one by one; a people-first/price-sweep variant was tried the same day and rolled back by the user).** The auctioneer reveals the price first with a dice-game number effect (count up, or up to 100 then down — so it can come from either side and is not guessable until it stops; gavel slam) → the funny price story → "자, 가장 못 맞힌 분을 찾아보겠습니다!" → signs flip one at a time in a shuffled order (dice-game count effect) and each player walks to their number on the 1–100 line (one row; overlapping players push apart sideways, a tick marks their real number). The red glow sits on whoever is farthest from the price among the players already on the line ("현재 유력"); red only — no trembling, no text label. The server shuffles so a farthest player flips in the last two; "두 분 남았습니다…" / "마지막 한 분!" slow the last flips. → (tie roulette) → stamp → congratulation line. ~55 s for 6 players.
- **Payload.** The server builds the whole reveal script at start and sends it in one `artAuction:reveal` (same as horse/deguri). Accepted trade-off: a devtools user can see the result early but cannot change it.
- **Loser.** max |roll − value|. Exactly one loser.
- **Tiebreak.** If several tie for farthest, a roulette among only the tied players picks one; the server decides the outcome. Then the 꼴등 stamp.
- **Characters.** Deguri animals (`assets/deguri/creatures`), same as 둥둥라이더: players pick an animal; equipped deguri skins (account wallet) are shown. No shop / gacha / closet UI, no coin rewards.
- **Paintings.** 8 GPT-generated pixel-art parodies of public-domain masterpieces starring deguri animals (SpriteMake batch `art-auction-paintings-2026-12-04`, in `assets/art-auction/paintings/`).
- **Auctioneer.** A deguri penguin at a podium with a gavel; speaks short lines in a speech bubble (hint, price announcement, "두 분 남았습니다", result).
- **Value display.** Plain number (e.g. `73`), no currency.
- **Name.** 그림 경매 · `/art-auction` · gameType `art-auction` · state key `gameState.artAuction`.

## In-scope
- Server `socket/art-auction.js`: round open (painting + hint) / roll (side, once) / pick animal / start (auto-roll, lock, draw value, loser, tiebreak, reveal script) / end (history, DB) / requestState. The current draft still has the old 1–100 + reroll logic and must be updated to these rules.
- Client `art-auction-multiplayer.html`, `js/art-auction.js`, `css/art-auction.css`: two roll buttons + private "내 숫자" panel, canvas stage (painting, auctioneer + speech bubble, animals holding `?` signs, 1–100 line), reveal sequence (price count → story → one-by-one flips onto the line with the red glow on the current farthest → stamp), tie roulette, result overlay, history.
- All NEW-GAME.md registration points (see Related Files). Unreleased: gated on production via `DEV_GATED_GAMES` (open on local and test server with `DEV_GAMES=1`).
- Mobile (375px) and desktop layouts.

## Out-of-scope
- Any player-chosen number input. Daily/persistent values, real prices. Shop/gacha/closet UI, coins, betting.
- Tutorial step content (FLAG_BITS bit only). Scheduled start support. Free-link (`/free/...`) slug and `js/mobile-games.js` entry.

## Socket Contract
| Event | Dir | Payload | Notes |
|---|---|---|---|
| `artAuction:requestState` | C→S | – | reply to sender only: `artAuction:stateUpdated` + `myRoll` |
| `artAuction:pick` | C→S | `{creatureId}` | idle only |
| `artAuction:roll` | C→S | `{side: 'lo'|'hi'}` | idle only, once per round |
| `artAuction:start` | C→S | – | host only |
| `artAuction:stateUpdated` | S→room | `{phase, round, minPlayers, painting, hint:{side, line}, picks, stage:[{name, creature, skin, skinName, rolled, ready}]}` | **never** roll values or the painting value |
| `artAuction:myRoll` | S→roller socket only | `{value, side}` | `value:null` when not rolled |
| `artAuction:reveal` | S→room | `{round, painting, value, players:[{name, roll, side, auto, creature, skin}], order, events{name:{flipAt, kind, dur, walkAt, arriveAt}}, lines:[{at, text}], countKind, countAt, countDur, slamAt, lineAt, tied, loser, rouletteAt, stampAt, durationMs}` | only after lock; whole script at once |
| `artAuction:gameEnd` | S→room | `{round, loser, value, painting, history}` | |
| `artAuction:error` | S→socket | string | |

## Acceptance Criteria
- [ ] A room of the new game type can be created from the dice lobby (local/test server) and joined via direct link; production rejects room creation (DEV gate).
- [ ] Each player can roll once per round on the chosen side (1–50 or 51–100); a second roll is rejected by the server.
- [ ] The painting and hint are shown before rolling; the price is drawn only at start, from the hinted half ~75% of the time.
- [ ] Before reveal, no payload sent to player A contains B's roll or the painting value — checked on broadcast state, `roomJoined`, and `getCurrentRoom` re-entry (C-20, C-25).
- [ ] A player's own roll reaches only that player's socket and survives a page refresh and leave → re-join in the same round.
- [ ] Starting auto-rolls for every participant with no roll.
- [ ] Reveal runs price count (up, or up to 100 then down) → story → one-by-one flips onto the 1–100 line with the red glow on the current farthest (a farthest player flips in the last two) → stamp; the loser is the max-distance player from the price.
- [ ] A forced tie (unit test of the pure resolver) triggers the roulette among only the tied players and yields one loser chosen by the server.
- [ ] Leave and disconnect paths both drop the player's animal pick and rebroadcast the stage (C-19 pair); rolls are intentionally kept (persistence rule) and never leak into a round the player is not in.
- [ ] `js/art-auction.js` has no result-affecting `Math.random` (only tabId/deviceId and cosmetic jitter).
- [ ] Every `socket.on()` in the new handler calls `ctx.checkRateLimit()`.
- [ ] `node -c` passes for all touched server files; server boots; 2-tab run completes roll → reveal → result → history.
- [ ] Layout verified at 375px and desktop.

## Related Files / Modules
| File | Role |
|------|------|
| `socket/art-auction.js` (new) | handler, pure `resolveRound` |
| `art-auction-multiplayer.html`, `js/art-auction.js`, `css/art-auction.css` (new) | client (ladder page as shell base) |
| `assets/art-auction/paintings/*.webp` (new) | 8 paintings |
| `socket/index.js` | register |
| `socket/rooms.js` | allowlist, leaveRoom cleanup, `getCurrentRoom` masking |
| `socket/chat.js` | disconnect cleanup pair |
| `socket/deguri.js` | export `loadAccount`/`roomScope` so account skins load without opening wallet events |
| `utils/room-helpers.js` | `artAuction` state |
| `config/index.js` | `DEV_GATED_GAMES` |
| `routes/api.js` | route, 301, `defaultGameStats`, `SERVER_ROOM_DIRECT_PATHS`, active check |
| `dice-game-multiplayer.html` | lobby radio / colors / room card / 3 redirects |
| `css/theme.css`, `js/shared/tutorial-shared.js`, `js/shared/server-select-shared.js`, `js/shared/ranking-shared.js`, `assets/sounds/sound-config.json`, `db/stats.js` | shared registration |

## Must-Preserve
- `js/shared/*` signatures unchanged (additive entries only); cross-game check dice / roulette / horse.
- Existing gameState init untouched. FLAG_BITS: next free bit read from code (16 never reused). Tutorial VERSION not bumped.
- No dev/bot code in `server.js`, `routes/`, `socket/`. Numeric constants in a top-of-file const block.

## Fairness Constraints
- All randomness server-side via `crypto.randomInt`: rolls, painting, hint side and line, value, flip order, tiebreak.
- Rolls are server-only until reveal; the value does not exist until start. Masked in `getCurrentRoom`.
- A roll is emitted only to the roller's socket. Rolls lock at start; roll during `revealing` is rejected.
- One-roll limit and side range enforced on the server.

## Existing Integration Contract
- Standard room lifecycle: lobby → `/art-auction?createRoom=true|joinRoom=true` → `roomCreated`/`roomJoined` → Chat / Ready / Order / Ranking / Sound / Tutorial init.
- DB on end: `recordGamePlay`, `recordServerGame` (isWinner = name !== loser, rank 1/2, as ladder/balloon), `recordGameSession` (gameRules `farthest-loses`).
- Host leaving: no special handling — the reveal end timer finishes the round, the new host starts the next (balloon pattern).

## Prototype
- Playable reveal prototype (bots, client-only): artifact https://claude.ai/artifact/NrUuusnbxyKvGDotrzXexa, source `mockups/art-auction/index.html` (`buildScript()` = the server-side script builder to port; timings live there).

## Open Questions
- Duplicate numbers: recommended to allow (natural dice; ties go to roulette). Not explicitly confirmed by the user.

## Execution Notes
- Recommended model: strongest available (Fable 5.2) for socket contract / masking / reveal choreography; user approved running on Opus 5.5 (2026-12-04).
- Restart the dev server after `socket/*` changes. User-facing text in plain Korean.
- Work in worktree `/Users/radar/Work/LAMDiceBot-auction` on `feature/art-auction` (from `origin/main`).
