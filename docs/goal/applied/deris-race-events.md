# Deris race events

## Goal
Make each multiplayer race tell a different story with visible reversals, a calm camera and a small room-specific asset budget.

## Scope
- Select a seeded subset of duck crossing, seesaw, toy shot, meteor, rocket cart, UFO, magnet, banana chain, fake finish, giant, portal, reflected shot, drone and skateboard. Resolve every participant and movement in the server simulation. Keep runner identity, species, bets, picks and camera independent of outcomes. A panda can ride a drone like any other runner.
- Use several coordinated toy props per event. Load only the packs named by the current race timeline. Clean them up on replay, room changes and cancellation. A slow or missing asset must not stall the clock.
- Play readable approach, contact and recovery from the shared clock. Keep the horizon steady, preserve the finish and avoid fast cuts, camera shake and vertical pursuit on PC and mobile.
- Preserve existing game entry, timing, replay, spectator, highlight and result contracts. No production deployment, shared UI changes, database changes or extra inputs.

## Checks
- Determinism, real race effects, coverage, finish order and gaps, race duration, timing planner and multiplayer payload.
- Prop counts, isolated loading, failure, disposal, seeking and compatibility with old timelines.
- Camera movement and framing on wide and tall screens. Check reduced motion. Report browser constraints separately.

## Implementation and verification
- The server adds 2–3 events on short tracks and 5–7 on long tracks without replacement. Two-runner actions require a nearby rival. A shortage of opponents can replace a planned pair with a solo action. Shots have a wind-up stop, impact time and optional miss or interception. Reflections have a separate sequence.
- Only the server produces the timeline. The room sends its existing reveal, including events named `festival`. All offsets are simulation milliseconds measured from `t`. The client renders `i`, optional `j` and the recorded outcome. An event never changes the target rank vote. Portal setbacks slow a runner, while UFO captures cost time in the air. Detached wheels have no place in the results.
- The 14 ES modules build 44 props (41 distinct) from the same palette. The gun, ball and impact marker are shared by two packs. The browser imports only scheduled packs still in the viewer's playback interval. No game request downloads the offline GLB archive.
- Regression commands include `node AutoTest/derby-events-test.js`, `node AutoTest/derby-camera-test.js --full`, `node AutoTest/derby-festival-test.mjs` and `node AutoTest/derby-props-test.mjs`. The Three.js tests use Node 22+ and `npm install --prefix AutoTest --no-save --package-lock=false three@0.187.0`. The original determinism, director and highlight suites must still pass.
- Browser checks still require a host that allows Chromium and sockets. Check the same race in two tabs, change a phone-sized viewport during a ride and switch between replay, highlight and the next lineup. Confirm no prior props remain. Check a delayed model import and a failed request without altering the results.
