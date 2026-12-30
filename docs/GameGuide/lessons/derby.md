# Derby (데리스) — Lessons Learned

데리스(3D 동물 경주, `derby`) 작업 중 발견한 함정 / 실수 / 복구 케이스 누적.

> 공통 함정은 [`_common.md`](_common.md) 참조.

---

## 2026-12-28 — 3D HUD 오버레이 자식 동적 `z-index` 부여 시 부모 스태킹 컨텍스트 누출

**상황:** `js/derby-3d.js` `placeTags()`에서 결승선 등수 팝업(`.drs-places .pl`)과 머리 위 상태·순위변동 배지(`.drs-heads .hb`)의 화면 겹침을 피하기 위해 우선순위별 인라인 `z-index` (`20..1`)를 부여하는 작업 (`docs/goal/derby-viewer-feedback-polish.md`).
**함정/실수:** `css/derby.css`에서 `.drs` 내 오버레이 레이어들은 `position: absolute; inset: 0`을 공유하지만 `z-index`가 지정되지 않은 컨테이너(`.drs-heads`, `.drs-places`)는 독립 스태킹 컨텍스트를 만들지 않는다. 그 결과 자식 배지에 부여한 양수 `z-index`가 루트 `.drs` 스태킹 컨텍스트로 새어 나와, DOM 순서만으로 위를 덮고 있던 전체화면 연출 레이어(`.drs-cut` 대형 스킬 컷인, `.drs-dip` 장면 전환 암전) 위로 배지가 뚫고 올라온다.
**증상:** `AutoTest/derby-3d-shots.js --only=11e` 대형 스킬 컷인 캡처(`long-pc-11e-cutin-1.png`)에서 판다 원형 초상화 이마 위에 트랙 뒤쪽 주자의 순위 변동 배지(`▲`/`▼`)가 그대로 찍혀 노출됨.
**해결/예방:** 자식 요소에 동적 `z-index`를 쓰는 모든 HUD 오버레이 컨테이너(`.drs-bar, .drs-chips, .drs-heads, .drs-places`)에 `z-index: 0`을 명시해 스태킹 컨텍스트를 컨테이너 내부로 가둔다. 검증은 `node AutoTest/derby-3d-shots.js <port> <outDir> --only=11e` 캡처에서 `.drs-cut` 원형 초상화·배너 영역 안에 트랙 배지(`.hb`, `.pl`, `.nt`)가 비치지 않는지 확인하거나, 브라우저 콘솔에서 `getComputedStyle(document.querySelector('.drs-heads')).zIndex === '0'`을 단언한다.
**관련 파일:** `css/derby.css` (`.drs-heads, .drs-places { z-index: 0; }`), `js/derby-3d.js` (`placeTags`).
