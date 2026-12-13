# goal: deguri-race-3d

## One-line Goal
Multiplayer game "데리스" (public path `/race`, internal gameType `derby`): the SAME race as the reference artifact "산삼 경주 대회" (race length, pacing, tension, camera work, intro, 실황 captions, cut-ins, stamps, item focus-stops, slow-mo, photo finish, podium + LED board), with only the character models swapped to the committed `tools/deguri3d` animals. The server decides the whole race; clients replay it. Playable on the test server (lamtest), hidden on production.

## History
- v1 (commit e42bcf80) copied the presentation of `tools/deguri3d/race` (model test race): 130 m, 25–35 s, water balloon only, no captions.
- v2 (2026-12-14, this document): user said v1 "feels like the test app race — run time and 쫄깃한 맛 are wrong. It should be the 산삼 game with only the models replaced. Betting differs by rule, but running direction, start camera work and captions must all be the same." → full port of 산삼's simulation and broadcast presentation.

## Decided facts
- Name 데리스, path `/race`, gameType `derby`, files `derby-multiplayer.html`, `js/derby.js`, `js/derby-3d.js`, `js/derby-3d-world.js`, `js/derby-course.js`, `js/derby-timing.js`, `css/derby.css`, `socket/derby.js`, `socket/derby-sim.js`.
- Result rule: **last place is 당첨** (fixed). Board and podium mark the last place (red row "꼴찌 · 당첨", red ring on the podium area, "당첨 {name}" plate).
- Runners: ready users, min 2 (1 when IS_LOCAL_DEV), **max 12**. Lane count = `max(6, runners)`; track width = `1.15 × lanes + 2.4` m (산삼 TW).
- Animal: each player picks one of the 10 `PICKABLE_CREATURES`; skin `base` in 3D.
- Coins: shared deguri wallet (`WALLET_GAMES`), `deguri.awardRaceCoins` at game end.
- Gate: `DEV_GATED_GAMES.derby`.
- **Caption exception (user 2026-12-14):** the project normally forbids caption text on game screens (2026-11-24 rule). 데리스 is an explicit exception: 산삼's 실황 captions (with player names), stamp words, skill cut-in names, intro card and LED board are kept.

## Simulation (`socket/derby-sim.js`, server only)
Port of 산삼 `makeRace`/`stepRace` with the same TUNE numbers: pace 2, base speed `v0 + speed×vk`, accel/decel, HP = `hp0 + stamina×hpk`, drain `∝ (v/base)³`, tired multiplier with guts, 4 styles (도주/선행/선입/추입) × 3 phases, spurt (last 22%), duel bonus, wobble, condition, late start, lane change with blocking, skills (`lead/late/mid/duel/whim/root`, wit-based activation), items per runner (솔방울 throw → tumble or dodge/miss, 밤송이 trap → limp or hop, 고추 boost, 훌쩍 leap when blocked), cocky taunt, chaos events (trip/stumble/dizzy/boulder with jump-over or knock), `endWait` 5 s fill-in for late runners.
- Track: 산삼 shape `S = 48·pace`, `RA = 11·pace`, finish at `S × .72` (`js/derby-course.js`, shared UMD).
- Course: one of 산삼's 3 courses per race from the seed (솔바람 240 m / 푸른 능선 340 m / 노을 숲 290 m with mud).
- Per-runner hidden profile per race from the seed: one of 산삼's six RIVALS/ME stat+style+skill sets, stats jittered ±5. No learned skills. Species/owner name never read.
- Changes from 산삼: flying kick removed from chaos kinds (no rig motion); finished runners don't block racers; the post-finish runout (산삼 did it client-side) is simulated so all viewers see the same stops; end = `min(all stopped + 2.2 s, all finished + 16 s)`.
- Fixed step 1/60 s, sample every 100 ms.

## Timeline contract (`derby:reveal`)
Server sends the precomputed timeline, never the seed:
`{countdownMs, durationMs, introMs, raceMs, podiumMs, v:2, course, L, laneCount, simMs, sampleMs:100, hpMs:500, frames, states, hp, events, finishOrder, finT, firstT, allFinT, endT, photo, players, result}`
- `frames[k]` = flat int array, per runner `[d×100, lane×100, jumpY×100]`.
- `states[i]` = `[[ms, code], …]` state changes; codes = `js/derby-timing.js ST` (`gate run trip stumble dizzy taunt knock tumble limp jump leap out stop`).
- `hp[i]` = HP % every 500 ms (chip bars).
- `events` = `{t(ms), k, i, j?, …}`: `lead late tired skill{id,name,big,dur} item{kind,j} throw{j} hitItem{j} dodge{j} miss{j} trapSet{id,d,lane} hop{id} trapHit{id,j} boost leap trip stumble dizzy taunt boulder{d,y,vy} jump knock finish{place,photo?,late?}`.
- Size: ~16 KB (2 runners) … ~100 KB (12 runners).

## Timing contract (`js/derby-timing.js`, shared UMD)
`plan(timeline)` walks the timeline with a fixed 1/60 s display step and reproduces 산삼's client time control: item focus-stops (queued, per kind .25–.75 s), skill cut-in slow (.12× for 1.45 s), item reach slow (.35×), hit-stop on 솔방울 hit (.12 s) and first finish (.45 s), final-zone slow (.65×, last 24 m) and photo slow (.28×). Only `+ − × ÷` and comparisons → identical in Node and browsers.
- Output: display→race time table, per-event display time, focus intervals, cut-in intervals, `introS` (10.65 s: card 2.6 + sweep 3.6 + rise 1.6 + hold .3 + 3·2·1), `raceS`, dip .6 s, `podiumS` (board at 6.4 s + rows + 확정 + 당첨 plate + hold), `totalMs`.
- Server: `durationMs = plan.totalMs`; end timer = `countdownMs (1000) + durationMs + 500`.
- Client: plays by wall clock from `reveal receipt + countdownMs`; a late tab or slow device jumps to the current display time (events older than 1.5 s apply state only — no stamps/flash).
- Measured (30 seeds): first finish 34–57 s race time; whole playback 70–96 s (2 runners), 79–106 s (6), 93–119 s (12).

## Presentation (`js/derby-3d.js`, `js/derby-3d-world.js`, `css/derby.css`)
Ported from 산삼 to three 0.187 (importmap, `three/addons/…`, `colorSpace`, EffectComposer + AfterimagePass + OutputPass for the side-shot blur):
- Stadium: dirt ribbon, rails, distance poles, finish gate, two roofed stands with 오방색 banners, crowd billboards baked from the race's deguri species in `win` pose (two frames, hop with excitement), inner flags, bushes, flower bed + "데리스" board, pond, pavilion, curve forests, tents, far trees/mountains, start gate sized to lane count, podium.
- Lineup before the gate (idle room): names + number plates above heads, my animal has a gold ring/arrow (no betting UI).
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

## Tests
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
- Playback is 1.5–2 minutes with 12 runners because item stops scale with runner count (same per-runner density as 산삼).
