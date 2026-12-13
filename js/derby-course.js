// 데구리 레이스 주로 모양 — 서버 계산(socket/derby-sim.js)과 3D 화면(js/derby-3d.js)이 같이 쓴다.
// 직선 S 두 개와 반지름 RA 반원 두 개. u: 한 바퀴 안 거리(m), lane: 안쪽 난간에서 바깥으로 m.
(function (root) {
    const S = 44;              // 직선 길이 m
    const RA = 16;             // 굽이 반지름 m (안쪽 난간 기준)
    const LANE_W = 1.25;       // 레인 간격 m
    const MAX_LANES = 12;
    const TRACK_W = LANE_W * MAX_LANES + 1.5;   // 흙 주로 폭
    const P = 2 * S + 2 * Math.PI * RA;          // 한 바퀴 m
    const FIN = S * 0.72;                        // 결승선: 앞 직선 72% 지점
    const LENGTH = 130;                          // 경주 거리 m (결승선에서 거꾸로 잰 출발점)
    const START = FIN - LENGTH;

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

    // 경주 거리 d(0=출발, LENGTH=결승) → 주로 위 자리
    function at(d, lane, out) { return path(START + d, lane, out); }

    const api = { S, RA, LANE_W, MAX_LANES, TRACK_W, P, FIN, LENGTH, START, path, at };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.DerbyCourse = api;
})(typeof window !== 'undefined' ? window : globalThis);
