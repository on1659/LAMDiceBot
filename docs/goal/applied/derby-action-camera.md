# goal: derby-action-camera

## One-line Goal
Bring moving broadcast views back to Derby and show how each prop reaches the runners.

## Background
A single angle and the widest framing for the entire event hide the approach and make the action feel static.

## In-scope
- Direct the opening, pack, event, recovery and finish approach on the shared display clock.
- Frame the incoming prop and both participants before contact. Track the ride or reaction up close afterwards.
- Cover desktop, portrait, highlights, late joins and reduced motion.

## Out-of-scope
Changes to simulation, results, room loading and the podium.

## Acceptance Criteria
- [x] Normal replays have distinct front, side and pursuit views, smooth changes within shots and no roll or head bob.
- [x] The camera sees approaching props, contact and the full ride. Project the action through the usable viewport and check both subjects on phone and desktop.
- [x] Reduced motion keeps a steady direction and distance. Scrubbing returns the same frame and the race clock stays unchanged.

## Related Files / Modules
| File | Role |
|------|------|
| js/derby-camera.js | Plan and sample broadcast views |
| js/derby-3d.js | Apply the shot and frame metadata |
| AutoTest/derby-camera-test.js | Check composition, motion and playback |

## Must-Preserve
Keep the race direction consistent, reserve space for overlays and retain the finish transition.

## Execution Notes
Use the strongest current Codex model for camera composition. A smaller model can handle mechanical version changes.
This document cannot select a model. The executing session controls it and should confirm with the user if below the recommendation.

## Fairness Constraints
Only read the server timeline. All outcomes and random choices stay on the server.

## Existing Integration Contract
Use the same display clock and camera sampling functions for live playback and highlights.
