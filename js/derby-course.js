// 데리스 주로 모양 — 서버 계산(socket/derby-sim.js)·재생 시계(js/derby-timing.js)·3D 화면(js/derby-3d.js)이 같이 쓴다.
// 산삼 경주 대회(아티팩트)의 주로를 그대로: 세상 빠르기 pace 2, 직선 S 두 개와 반지름 RA 반원 두 개, 결승선은 앞 직선 72% 지점.
// u: 한 바퀴 안 거리(m), lane: 안쪽 난간에서 바깥으로 m. 경주 거리 d(0=출발, L=결승)는 u = startOf(course) + d.
(function (root) {
    const PACE = 2;                    // 산삼 TUNE.pace — 속도·주로 크기·주로 위 거리를 함께 곱한다
    const S = 48 * PACE;               // 직선 길이 m
    const RA = 11 * PACE;              // 굽이 반지름 m (안쪽 난간 기준)
    const P = 2 * S + 2 * Math.PI * RA;   // 한 바퀴 m
    const FIN = S * 0.72;              // 결승선: 앞 직선(관중석 쪽) 72% 지점
    const LANE_W = 1.15;               // 산삼 TUNE.laneW
    const MIN_LANES = 6;               // 산삼은 여섯 줄 — 사람이 더 많으면 줄을 늘린다
    const MAX_PLAYERS = 12;

    // 산삼 COURSES 그대로(이름·길이·하늘·진흙·체력 소모 배율·속도 배율·하늘색 두 칸)
    // chaos = 돌발 사건 기본 수(산삼 TUNE.chaos[코스]). 0~2 = 장거리(산삼 그대로), 3~5 = 단거리(같은 풍경, 짧은 거리·사건 적게)
    const COURSES = [
        { name: '솔바람 주로', len: 120, sky: '맑음', mud: 0, drain: 1, v: 1, chaos: 1, tint: [0x9fd0f0, 0xfff0d0] },
        { name: '푸른 능선 주로', len: 170, sky: '흐림', mud: 0, drain: 1.08, v: 1, chaos: 2, tint: [0xb8c6cc, 0xe6e2d6] },
        { name: '노을 숲 주로', len: 145, sky: '노을 · 진흙', mud: 1, drain: 1.12, v: 0.955, chaos: 3, tint: [0xf0a070, 0x5a4a7a] },
        { name: '솔바람 단거리', len: 102, sky: '맑음', mud: 0, drain: 1, v: 1, chaos: 0, short: 1, tint: [0x9fd0f0, 0xfff0d0] },
        { name: '푸른 능선 단거리', len: 112, sky: '흐림', mud: 0, drain: 1.08, v: 1, chaos: 1, short: 1, tint: [0xb8c6cc, 0xe6e2d6] },
        { name: '노을 숲 단거리', len: 99, sky: '노을 · 진흙', mud: 1, drain: 1.12, v: 0.955, chaos: 1, short: 1, tint: [0xf0a070, 0x5a4a7a] }
    ];
    const COURSE_SETS = { long: [0, 1, 2], short: [3, 4, 5] };   // 경주 방식별 코스 번호

    // 레인 수 = max(6, 인원). 흙 주로 폭 = 레인 × 폭 + 2.4 (산삼 TW)
    function laneCount(n) { return Math.max(MIN_LANES, Math.min(MAX_PLAYERS, n | 0)); }
    function trackW(nl) { return LANE_W * nl + 2.4; }
    function raceLen(course) { return course.len * PACE; }
    function startOf(course) { return FIN - raceLen(course); }

    function path(u, lane, out) {
        u = ((u % P) + P) % P;
        const r = RA + 0.8 + lane;
        let x, z, tx, tz, c = 0;
        if (u < S) { x = -S / 2 + u; z = r; tx = 1; tz = 0; }
        else if (u < S + Math.PI * RA) { const a = Math.PI / 2 - (u - S) / RA; x = S / 2 + r * Math.cos(a); z = r * Math.sin(a); tx = Math.sin(a); tz = -Math.cos(a); c = 1; }
        else if (u < 2 * S + Math.PI * RA) { const k = u - S - Math.PI * RA; x = S / 2 - k; z = -r; tx = -1; tz = 0; }
        else { const a = -Math.PI / 2 - (u - 2 * S - Math.PI * RA) / RA; x = -S / 2 + r * Math.cos(a); z = r * Math.sin(a); tx = Math.sin(a); tz = -Math.cos(a); c = 1; }
        out = out || {};
        out.x = x; out.z = z; out.tx = tx; out.tz = tz; out.curve = c;
        return out;
    }
    // 굽이인지만(계산 쪽 '모퉁이 달인'·마지막 직선 판단) — 삼각함수를 안 쓴다
    function isCurve(u) {
        u = ((u % P) + P) % P;
        return (u >= S && u < S + Math.PI * RA) || u >= 2 * S + Math.PI * RA;
    }

    const api = { PACE, S, RA, P, FIN, LANE_W, MIN_LANES, MAX_PLAYERS, COURSES, COURSE_SETS, laneCount, trackW, raceLen, startOf, path, isCurve };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.DerbyCourse = api;
})(typeof window !== 'undefined' ? window : globalThis);
