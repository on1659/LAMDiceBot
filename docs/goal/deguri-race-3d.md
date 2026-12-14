# goal: deguri-race-3d

## One-line Goal
Multiplayer game "데리스" (public path `/race`, internal gameType `derby`): the SAME race as the reference artifact "산삼 경주 대회" (race length, pacing, tension, camera work, intro, 실황 captions, cut-ins, stamps, item focus-stops, slow-mo, photo finish, podium + LED board), with only the character models swapped to the committed `tools/deguri3d` animals. The server decides the whole race; clients replay it. Playable on the test server (lamtest), hidden on production.

## History
- v1 (commit e42bcf80) copied the presentation of `tools/deguri3d/race` (model test race): 130 m, 25–35 s, water balloon only, no captions.
- v2 (2026-12-14, this document): user said v1 "feels like the test app race — run time and 쫄깃한 맛 are wrong. It should be the 산삼 game with only the models replaced. Betting differs by rule, but running direction, start camera work and captions must all be the same." → full port of 산삼's simulation and broadcast presentation.

- v3 (2026-12-14, this revision): rules changed from "one person = one runner, last place wins" to 경마-style betting (see "Rules (v3)"), two race modes 장거리/단거리, guaranteed readable finish gaps, finish camera + place pops.

## Rules (v3, user-approved 2026-12-14)
- **Runners are animals, not people.** Each round the server draws N = 4..6 (`RUNNER_MIN/MAX`, same as 경마 HORSE_COUNT_MIN/MAX) distinct species from the 10 `PICKABLE_CREATURES` (`mb.lineup`, numbered 1..N = lanes). A new lineup is drawn after every race.
- **Pick (secret):** each *ready* player picks one animal of the lineup (`derby:pick {creatureId}`; same animal again = cancel; several people may pick the same animal). Picks are secret until the race starts (mirrors 경마 `selectHorse`): `derby:stateUpdated` is sent per user with `picks` = only that user's own pick and `pickedUsers` = names of who has picked (never which animal). `getCurrentRoom` masking only returns the caller's own pick. Leave/disconnect cleanup emits `{refresh:true}` (no picks). Picks are revealed in `derby:reveal` (`players[i].pickers`, `result.picks`).
- **Rank vote (public):** `derby:vote {rank}` (1..N, same again = cancel, ready players only). At start the server mirrors 경마 `startHorse`: a vote is invalid if rank > number of distinct picked animals; target rank = weighted random over valid votes; no votes / all invalid → **last place among picked animals**. A Korean reason is sent (`result.reason`, room notice, status line).
- **Only picked animals race** (mirrors 경마 `unbetted_stop`, socket/horse.js ~933): animals nobody picked sit at their gate for the whole race (`reveal.bench`, `rest` pose, plate only) and are not ranked. The sim, items, blocking, finish-gap guarantee, timing plan, chips, progress bar, captions, podium and LED board all use the picked animals only (`players[i] = {idx (sim index), gate (lineup slot = start lane), …}`); picked animals start in their own gate lanes, empty lanes stay empty. The result card adds one plain line "안 고른 동물은 안 달렸어요: …".
- **Winners** (mirrors 경마 `getWinnersByRule`): everyone who picked the animal finishing at the target rank. Because ranks are among picked animals and the valid vote range is 1..distinct picked, the target always lands on a picked animal (`outcome` single|tie; `none` is kept only as a guard).
  - `single` → that person is 당첨 (DB record, auto-order trigger).
  - `tie` (2+) → the winners are auto-readied and a **rematch auto-starts after `REMATCH_AUTO_START_MS` (= config `HORSE_REMATCH_AUTO_START_MS`, 30 s)** through `socket/scheduled-start.js` (`scheduledStartAt` + `scheduledStartUpdated` + room notice). The rematch is **always 단거리**. Unpicked players get a random animal at fire time (server RNG) with a notice.
- **All same pick** (2+ players, all the same animal, after auto-assign): start is not blocked and nothing is shown before start. At start the server redistributes: every player gets a uniformly random animal among all of this round's lineup, redrawn until ≥2 different animals; room notice "모두 같은 동물을 골라서 무작위로 다시 나눴어요", status line + banner on the race view; reveal shows the final animals; winners/DB use the final picks. Then a normal race.
- **Modes:** host-only `derby:setMode {mode:'long'|'short'}` (default long, like 경마 setTrackLength). Rematches ignore it (always short).
- Host start: unpicked ready players → confirm + `force` (auto-assign, unchanged). Min players 2 (1 when IS_LOCAL_DEV). Room max 12, DEV gate, `/race`, replay button unchanged.
- **Coins/DB:** `deguri.awardRaceCoins` for every race (participants = ready people). Server records only for `single` (당첨 = isWinner false, rank = the person's animal rank); `gameRules = rank-{N}-voted | rank-{N}-last-picked`.

## Decided facts
- Name 데리스, path `/race`, gameType `derby`, files `derby-multiplayer.html`, `js/derby.js`, `js/derby-3d.js`, `js/derby-3d-world.js`, `js/derby-course.js`, `js/derby-timing.js`, `css/derby.css`, `socket/derby.js`, `socket/derby-sim.js`.
- Result rule: see "Rules (v3)" (v2 was "last place is 당첨"). Board and podium mark the **target rank** (red row "당첨", red ring), the plate shows "당첨 {name}" / "동점 … · 재경기" / "N등은 고른 사람이 없어요".
- Runners: 4..6 animals → lane count 6; track width = `1.15 × lanes + 2.4` m (산삼 TW). Name plates = animal name (+ pickers after reveal); skin `base` in 3D.
- Coins: shared deguri wallet (`WALLET_GAMES`), `deguri.awardRaceCoins` at game end.
- Gate: `DEV_GATED_GAMES.derby`.
- **Caption exception (user 2026-12-14):** the project normally forbids caption text on game screens (2026-11-24 rule). 데리스 is an explicit exception: 산삼's 실황 captions (with player names), stamp words, skill cut-in names, intro card and LED board are kept.

## Simulation (`socket/derby-sim.js`, server only)
Port of 산삼 `makeRace`/`stepRace` with the same TUNE numbers: pace 2, base speed `v0 + speed×vk`, accel/decel, HP = `hp0 + stamina×hpk`, drain `∝ (v/base)³`, tired multiplier with guts, 4 styles (도주/선행/선입/추입) × 3 phases, spurt (last 22%), duel bonus, wobble, condition, late start, lane change with blocking, skills (`lead/late/mid/duel/whim/root`, wit-based activation), items per runner (솔방울 throw → tumble or dodge/miss, 밤송이 trap → limp or hop, 고추 boost, 훌쩍 leap when blocked), cocky taunt, chaos events (trip/stumble/dizzy/boulder with jump-over or knock), `endWait` 5 s fill-in for late runners.
- Track: 산삼 shape `S = 48·pace`, `RA = 11·pace`, finish at `S × .72` (`js/derby-course.js`, shared UMD).
- Course: 장거리 = one of 산삼's 3 courses per race from the seed (솔바람 240 m / 푸른 능선 340 m / 노을 숲 290 m with mud); 단거리 = the same scenery at 120 / 132 / 116 m (`js/derby-course.js` COURSES 3..5, `COURSE_SETS`).
- 단거리 is "just run": no items, no chaos events, no skills, no taunt (speed/stamina/style/late start only). The RNG draws are still made so the rest of the stream is unchanged.
- New item use and chaos events only start before 95 % of the course (`ITEM_STOP`, `CHAOS_END`, same end as 경마 gimmick progressTriggerRange 0.95).
- **Readable finish (both modes):** every adjacent pair of finishers crosses ≥ `FINISH_GAP_MIN` = 0.35 s apart. `simulate()` = run → find gaps → correct → re-run (max 12 iterations, deterministic): keep the current order, push each too-early finisher's target time to (previous + 0.41 s), shift all targets back by half the mean push, and reach it with a final-zone speed multiplier (last 15 % long / 30 % short, bounds 0.82–1.10). If a runner would need < 0.82, it or the runner just ahead (seed-chosen) trips 7 m before the line (`trip` event with `end:1`). `timeline.fix = {speed, trip, iter, gap}`.
- 산삼's `endWait` late fill-in was removed: places are exactly the visible crossing order.
- Runner count = distinct picked animals (2..6; 1 only in local single-player). Measured 100 seeds × N=2..6 both modes: all adjacent gaps ≥ 0.35 s; N=2/3 need little correction (장거리 speed 6/34, 단거리 speed 49/89, no trips).
- Measured correction use (100 seeds each): 장거리 N=4/5/6 → no correction 52/32/18, speed only 48/68/82, trip 0/0/0; 단거리 N=4/5/6 → speed only 100/97/70, trip 0/3/30 (단거리 has no items, so the pack arrives bunched and always needs the speed spread). Min adjacent gap observed = 0.350 s (ms-rounded finT).
- Per-runner hidden profile per race from the seed: one of 산삼's six RIVALS/ME stat+style+skill sets, stats jittered ±5. No learned skills. Species/owner name never read.
- Changes from 산삼: flying kick removed from chaos kinds (no rig motion); finished runners don't block racers; the post-finish runout (산삼 did it client-side) is simulated so all viewers see the same stops; end = `min(all stopped + 2.2 s, all finished + 16 s)` (단거리 1.2 s / 5 s).
- Fixed step 1/60 s, sample every 100 ms.

## Timeline contract (`derby:reveal`)
Server sends the precomputed timeline, never the seed:
`{countdownMs, durationMs, introMs, raceMs, podiumMs, v:2, mode, course, L, laneCount, simMs, sampleMs:100, hpMs:500, frames, states, hp, events, finishOrder, finT, firstT, allFinT, endT, photo, fix, players, result}`
- `players[i] = {idx, id: creature, owner: animal name, creature, colorIdx: i, pickers: [names]}`.
- `bench[k] = {gate, id, owner, creature, colorIdx}` — animals nobody picked (not simulated).
- `result = {targetRank, voted, reason, roulette: [{rank,count}]|null, winners, outcome: single|tie(|none guard), autoReady, rankings: [{idx, gate, creature, name, rank, pickers}], picks, rematch, redistributed, autoPicked}`.
- User-facing places use "N등" (head pop "1등", target "3등 ★당첨", board "1등…꼴찌", result card "1등…꼴찌").
- `frames[k]` = flat int array, per runner `[d×100, lane×100, jumpY×100]`.
- `states[i]` = `[[ms, code], …]` state changes; codes = `js/derby-timing.js ST` (`gate run trip stumble dizzy taunt knock tumble limp jump leap out stop`).
- `hp[i]` = HP % every 500 ms (chip bars).
- `events` = `{t(ms), k, i, j?, …}`: `lead late tired skill{id,name,big,dur} item{kind,j} throw{j} hitItem{j} dodge{j} miss{j} trapSet{id,d,lane} hop{id} trapHit{id,j} boost leap trip stumble dizzy taunt boulder{d,y,vy} jump knock finish{place,photo?,late?}`.
- Size: ~16 KB (2 runners) … ~100 KB (12 runners).

## Timing contract (`js/derby-timing.js`, shared UMD)
`plan(timeline)` walks the timeline with a fixed 1/60 s display step and reproduces 산삼's client time control: item focus-stops (queued, per kind .25–.75 s), skill cut-in slow (.12× for 1.45 s), item reach slow (.35×), hit-stop on 솔방울 hit (.12 s) and first finish (.45 s), final-zone slow (.65×, last 24 m) and photo slow (.28×). Only `+ − × ÷` and comparisons → identical in Node and browsers.
- `tl.mode === 'short'`: no focus-stops, no slow, no cut-ins (display time = race time); intro = hold .3 + 3·2·1 (2.85 s, no card/sweep); result = dip .3 + LED board at .5 s with fast rows (no podium zoom).
- Output: display→race time table, per-event display time, focus intervals, cut-in intervals, `introS` (10.65 s: card 2.6 + sweep 3.6 + rise 1.6 + hold .3 + 3·2·1), `raceS`, dip .6 s, `podiumS` (board at 6.4 s + rows + 확정 + 당첨 plate + hold), `totalMs`.
- Server: `durationMs = plan.totalMs`; end timer = `countdownMs (1000) + durationMs + 500`.
- Client: plays by wall clock from `reveal receipt + countdownMs`; a late tab or slow device jumps to the current display time (events older than 1.5 s apply state only — no stamps/flash).
- Measured (100 seeds × N=4/5/6, v3): 장거리 first finish 34.5–54.9 s, race playback 50–85 s, whole playback 72–108 s; 단거리 first finish 17.9–20.5 s, race playback 24.2–30.2 s, whole playback 32.7–39.3 s.

## Presentation (`js/derby-3d.js`, `js/derby-3d-world.js`, `css/derby.css`)
Ported from 산삼 to three 0.187 (importmap, `three/addons/…`, `colorSpace`, EffectComposer + AfterimagePass + OutputPass for the side-shot blur):
- Stadium: dirt ribbon, rails, distance poles, finish gate, two roofed stands with 오방색 banners, crowd billboards baked from the race's deguri species in `win` pose (two frames, hop with excitement), inner flags, bushes, flower bed + "데리스" board, pond, pavilion, curve forests, tents, far trees/mountains, start gate sized to lane count, podium.
- Lineup before the gate (idle room): the round's animals with number plates + animal names; my picked animal (known only to me) has a gold ring/arrow. 2D room UI: lineup buttons (plate, icon, name, mine highlighted), "몇 등이 당첨?" vote row with counts, 고른 사람 / 안 고른 사람 name lists, host 장거리/단거리 toggle + mode chip, rematch countdown in the status line, "무작위로 다시 나눴어요" banner.
- While a rematch countdown runs, the "경주 뒤" row (replay/next round) is hidden so the phone layout (`js/mobile-game.js` treats it as the result phase) shows the pick buttons.
- Finish readability: the `finish` shot is an elevated side view from the infield over the finish line (`V.finCam`; the outside is under the grandstand roof; 단거리 switches to it when the leader is 30 m out, both modes hold it 1.6 s after the last crossing) so gaps read like the old 2D top view; each animal gets a "N등" pop above its head ("N등 ★당첨" for the target) the moment it crosses (target rank in red); rank chips follow crossing order. 장거리 keeps final slow-mo/photo finish.
- Intro: card → gate sweep with name plates → rise to top view → 3·2·1 → doors open, confetti, "출발!".
- Race: camera director (side/front/side/high/side/back cycle, reach/attack/follow cuts on events, front for the last stretch, finish-line shot, follow winner, stop-wide), 실황 captions, stamps, rank chips with face/HP/plate, progress bar with phase marks, skill band / big-skill cut-in (deguri face portrait + skill name), item focus (dark + rainbow aura + push-in, boost = black with speed lines + in-place run), fire jets + flames + red ghosts on boost, wind lines in spurt/skill, dust, hit/dust fx, pinecone arc / dodge side-step, chestnut traps, rolling boulder, letterbox + rush lines + slow-mo near the finish, photo-finish stamp.
- Podium: top 3 `win` on steps, others behind, last place `rest` with a red ring; confetti; LED board rows (time, last row "꼴찌 · 당첨"), 확정 stamp, "당첨 {name}".
- Motion mapping (deguri rig has no clips): run/out → `run`; trip/knock/tumble → procedural pivot fall/roll + `rest`; stumble → procedural stagger on `run`; dizzy → `rest` + stars; taunt → turn back + `win`; gate → `ready`; lineup → `idle`/`ready`.
- fx.gltf meshes replaced by simple three geometry (star shape, ring, polyhedra).

## Dropped from 산삼 (and why)
- Betting/odds/coins on 출주표, 작전 selection, training, 3-race cup: the room picks one person; no per-player economy in the race.
- Rhythm mini-game and ×2 speed button: player input during the race and speed changes would break the shared playback clock.
- Flying kicks (드롭킥/날아 무릎/돌려차기): no matching rig motion.
- Item bag reach/throw arm clips: the held item floats in front of the head instead.

## Tests (v3)
- `AutoTest/derby-determinism-test.js`: determinism (N=4,5,6 × both modes, species-independent), 100 seeds × N=4,5,6 × both modes: unique places, **all adjacent finish gaps ≥ 0.35 s**, 단거리 has zero item/chaos events except end trips and 20–32 s race playback, 장거리 item/chaos starts ≤ 95 %; prints durations and correction stats; rule unit tests (vote roulette, judge single/tie/none, all-same redistribution).
- `AutoTest/qa-derby-flow-test.js` (server running, default port 5193): lineup, host-only mode switch, ready-gated pick/cancel/vote/cancel/invalid, **secrecy** (no socket ever receives another user's pick before reveal; getCurrentRoom masked), long race (reveal identical, no seed, plan = durationMs, winners match, gaps, masking, gameEnd), all-same → redistributed + notice + short race, tie → auto-ready + 30 s scheduled rematch forced short + auto-assign notice, browser tab on `/race` without page errors.

## Tests (v2, superseded)
- `AutoTest/derby-determinism-test.js`: same seed ⇒ identical timeline and plan (N=1,2,6,12), species doesn't change results; 30 seeds × N=2/6/12: all finish, unique places, last place = 당첨, lanes in range, first finish 30–65 s, items used, no kick events; prints durations.
- `AutoTest/qa-derby-flow-test.js`: room/pick/start/reveal identical for bots and a browser tab, no seed, `plan(reveal).totalMs === durationMs`, masking, gameEnd after the full playback, reset/next round.
- `AutoTest/qa-derby-gate-test.js`: production mode rejects `derby`.
- `AutoTest/derby-3d-shots.js` + `AutoTest/derby-3d-preview.html`: scene captures (PC 1280×720, phone 390×844) and fps with 12 runners.

## Must-Preserve
- Socket event names and room integration of `socket/derby.js`; other games untouched.
- `tools/deguri3d` character design and files (no edits).
- Fairness: seed and results server-only until reveal; client visuals use seeded hashes, no `Math.random`.

## Open / not verified
- fps measured only on this Mac with GPU (Metal ANGLE): ~60 fps, ~1000 draw calls, ~2 M triangles with 12 runners. No real phone measured.
- (v2) Playback was 1.5–2 minutes with 12 runners; v3 runs at most 6 animals (72–108 s 장거리, 33–39 s 단거리).
- v3: speed corrections in the final stretch are visible as one animal fading/pulling ahead; not reviewed by the user yet. The finish camera framing was checked only in headless screenshots (PC 1280×720, phone 390×844).
