# Deris course length, item duration and finish presentation

## Goal
Give spectators time to watch a full ride or reversal in the actual replay, then make the finish order and selected position clear.

## Scope
- Extend the physical courses, retain a faster short mode and keep the race clock synchronized. Budget longer holds and visible actions using wall-clock playback durations. Keep server authority and existing vote and replay contracts.
- Keep the camera steady and the course clear of misleading finish cues on earlier laps. Avoid large gaps caused by longer bonuses. Recheck legacy and new event behavior.
- Replace the small finish badge and noisy confetti treatment with a legible, restrained celebration. Preserve runner visibility, tall and wide layouts, reduced motion and accurate order. No new user steps.
- Refresh the reviewable sample and integration patch for the existing feature checkout.

## Verification
Measure track distance, visible item time and gate-to-finish time. Test simulation, replay, highlights, projection, arrival order, effect lifecycle and both viewport shapes. Report host limitations.

## Applied settings
- The 538.19 m oval contains all six distances. Long courses are 420, 510 and 460 m. Short courses are 280, 310 and 290 m. Replay uses the recorded distance to position the gate.
- Normal playback remains 1.5×. The approach lasts 1.3 s. Drone, board and cart rides last 3.7 s, with 0.7 s to dismount. Giant, magnet and chili last 3 s. The other event sequences have a 1.7 s reaction window. Stagger and stun effects can end earlier. The display uses the duration in each server event.
- A finish badge stays for 2.1 s, or 3.2 s at the selected rank, then fades for 0.28 s. The crossing cue uses the display timestamp for the selected rank. The pair of cannons fires behind the outer rail and reappears behind the podium. Reduced motion uses still stars.
- Old four-runner sample, seed 13, first finish in 31.27 s on 290 m. Same seed with these settings, 50.82 s on 460 m. The review clip uses seed 66 on 460 m, first finish in 51.6 s, selected rank 4 in 53.42 s.

## Checks performed
- Passed the simulation, events, director, highlights, prop, festival and finish FX tests. The full camera test passed 8,960 plans across four viewport shapes, including reduced motion. Render logic was also exercised with a substitute DOM and renderer, including seeking and finish targets 1 through 4. The movie uses the server timeline and software-rendered character poses, with simplified scenery and HUD.
- The host blocked browser startup and socket binding. Live browser timing, device GPU performance, and a networked room remain unverified. The color checker reports the same pre-existing 198 entries as the working copy before changes.
