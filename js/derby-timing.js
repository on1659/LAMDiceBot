// 데리스 재생 시계 — 서버(socket/derby.js 종료 타이머)와 화면(js/derby-3d.js)이 같이 쓰는 UMD 모듈.
// 산삼 경주 대회는 화면 쪽에서 재생을 멈추고(아이템 멈춤·도착 멈춤) 느리게(컷인·꺼내기·결승 앞·사진 판정) 돌린다.
// 여기서는 그 규칙을 타임라인(사건·프레임)만 보고 정해진 잔걸음(1/60초)으로 한 번 훑어 '보이는 시간 → 경주 시간' 표를 만든다.
// 더하기·곱하기·나누기·비교만 써서 Node 와 브라우저가 같은 표를 얻는다. 서버는 전체 길이로 종료 타이머를 맞추고,
// 화면은 reveal 받은 순간부터 벽시계로 이 표를 읽는다(늦은 탭·느린 기기는 건너뛰고 따라붙는다).
(function (root) {
    const SAMPLE_MS = 100;
    // 상태 번호(서버 states[i] = [[ms, 번호]…])
    const ST = ['gate', 'run', 'trip', 'stumble', 'dizzy', 'taunt', 'knock', 'tumble', 'limp', 'jump', 'leap', 'out', 'stop'];
    const H = 1 / 60;   // 훑는 잔걸음(산삼 화면 한 장)

    // 산삼 TUNE 의 화면 시간 값 그대로
    const T = {
        intro: { card: 2.6, sweep: 3.6, rise: 1.6, hold: 0.3, count: 0.85, topHold: 1.2 },
        focus: { boost: 0.75, throw: 0.5, trap: 0.3, leap: 0.35, dodge: 0.7, hop: 0.25 },
        focusOut: 0.45,
        cutin: 1.45, cutSlow: 0.12,
        slow: 0.35, reachSlow: { throw: 0.9, other: 0.5 },
        hitItemStop: 0.12, hitItemSlow: 0.6,
        hitStop: 0.45,
        finZone: 12, finSlow: 0.65, photoGap: 0.9, photoSlow: 0.28,
        pace: 2,
        podium: { dip: 0.6, board: 6.4, judge: 1.8, pre: 0.25, row: 0.42, kak: 0.2, pay: 1.1, hold: 1.4 },
        // 단거리(tl.mode === 'short'): 카드·출발문 훑기 없이 바로 3·2·1, 멈춤·느린 화면·컷인 없음, 단상 없이 전광판만 짧게
        short: {
            intro: { card: 0, sweep: 0, rise: 0, hold: 0.3, count: 0.85, topHold: 1.2 },
            podium: { dip: 0.3, board: 0.5, judge: 0, pre: 0.2, row: 0.3, kak: 0.2, pay: 1.0, hold: 2.2 }
        }
    };
    // 아이템 사건 → 멈춤 종류(산삼 react 의 focusOn)
    const FOCUS_OF = { boost: 'boost', throw: 'throw', trapSet: 'trap', leap: 'leap', dodge: 'dodge', hop: 'hop' };
    const introS = I => I.card + I.sweep + I.rise + I.hold + I.count * 3;
    const INTRO_S = introS(T.intro);
    const isShort = tl => tl.mode === 'short';
    const introOf = tl => (isShort(tl) ? T.short.intro : T.intro);
    const podiumOf = tl => (isShort(tl) ? T.short.podium : T.podium);

    // 프레임 보간: i 번 주자의 경주 시각 tS 자리 → out.d, out.lane, out.y (m)
    function posAt(tl, i, tS, out) {
        const F = tl.frames, n = F.length - 1;
        let x = tS * 1000 / tl.sampleMs;
        if (x < 0) x = 0; if (x > n) x = n;
        const k = Math.floor(x), u = x - k, a = F[k], b = F[k < n ? k + 1 : n], o = i * 3;
        out = out || {};
        out.d = (a[o] + (b[o] - a[o]) * u) / 100;
        out.lane = (a[o + 1] + (b[o + 1] - a[o + 1]) * u) / 100;
        out.y = (a[o + 2] + (b[o + 2] - a[o + 2]) * u) / 100;
        return out;
    }
    // 앞 두 주자의 거리(결승 전)
    function topTwo(tl, tS, buf) {
        const N = tl.frames[0].length / 3;
        let a = -1e9, b = -1e9;
        for (let i = 0; i < N; i++) { const d = posAt(tl, i, tS, buf).d; if (d > a) { b = a; a = d; } else if (d > b) b = d; }
        return [a, b];
    }

    function podiumS(n, photo, P) {
        P = P || T.podium;
        return P.board + (photo ? P.judge : 0) + P.pre + n * P.row + P.kak + P.pay + P.hold;
    }

    // 한 판 재생 계획. race[k] = 보이는 시간 k×H 초의 경주 시각(초). 사건마다 보이는 시각, 아이템 멈춤·컷인 구간도 같이 낸다
    function plan(tl) {
        const ev = tl.events, L = tl.L, N = tl.frames[0].length / 3, end = tl.endT / 1000, short = isShort(tl);
        const firstT = tl.firstT / 1000;
        const race = [0], evDisp = new Array(ev.length), focus = [], cuts = [], buf = {};
        let disp = 0, rt = 0, stop = 0, slowT = 0, cutT = 0, fin = 0, k = 0, cur = null;
        const queue = [];
        const startFocus = (f) => { cur = { i: f.i, k: f.k, t: 0, dur: T.focus[f.k] }; if (cur.dur > stop) stop = cur.dur; focus.push({ i: f.i, k: f.k, at: disp, dur: cur.dur }); };
        const apply = (e) => {
            const fk = FOCUS_OF[e.k];
            if (fk) { const f = { i: e.i, k: fk }; if (cur && cur.t < cur.dur) queue.push(f); else startFocus(f); }
            if (e.k === 'skill' && e.big) { cutT = T.cutin; cuts.push({ i: e.i, at: disp, name: e.name }); }
            else if (e.k === 'item') slowT = e.kind === 'throw' ? T.reachSlow.throw : T.reachSlow.other;
            else if (e.k === 'hitItem') { stop = T.hitItemStop; slowT = T.hitItemSlow; }
            else if (e.k === 'finish' && e.place === 1) { fin = 2; stop = T.hitStop; }
        };
        let guard = 0;
        while (rt < end && guard++ < 200000) {
            let scale = 1;
            if (cutT > 0) { cutT -= H; scale = T.cutSlow; }
            if (stop > 0) { stop -= H; scale = 0; }
            else if (slowT > 0) { slowT -= H; if (T.slow < scale) scale = T.slow; }
            if (cur) {
                cur.t += H;
                if (cur.t >= cur.dur && queue.length) startFocus(queue.shift());
                else if (cur.t >= cur.dur + T.focusOut) cur = null;
            }
            if (!short && fin === 0 && rt < firstT) {
                const [a] = topTwo(tl, rt, buf);
                if (a > L - T.finZone * T.pace) fin = 1;
            }
            if (fin === 1) {
                const [a, b] = topTwo(tl, rt, buf);
                const photo = a > L - 3 * T.pace && a - b < T.photoGap * T.pace;
                const s = photo ? T.photoSlow : T.finSlow;
                if (s < scale) scale = s;
            }
            disp += H;
            let to = rt + H * scale;
            if (to > end) to = end;
            // 잔걸음 안의 사건을 차례로 — 멈춤이 걸리면 그 사건 시각에서 끊는다(산삼 raceTick 과 같이)
            while (k < ev.length && ev[k].t / 1000 <= to) {
                const et = ev[k].t / 1000;
                if (et > rt) rt = et;
                evDisp[k] = disp;
                if (!short) apply(ev[k]);   // 단거리: 멈춤·느린 화면·컷인 없이 그대로 달린다
                k++;
                if (stop > 0) { to = rt; break; }
            }
            rt = to;
            race.push(rt);
        }
        while (k < ev.length) evDisp[k++] = disp;   // 끝 뒤 사건(없어야 정상)
        const raceS = disp;
        const I = introOf(tl), P = podiumOf(tl), inS = introS(I);
        const pod = podiumS(N, !!tl.photo, P);
        const totalS = inS + raceS + P.dip + pod;
        return { H, short, intro: I, pod: P, race, evDisp, focus, cuts, introS: inS, raceS, dipS: P.dip, podiumS: pod, totalS, totalMs: Math.round(totalS * 1000) };
    }
    // 보이는 경주 시각(초, 0 = 출발) → 경주 시각
    function raceAt(pl, s) {
        if (s <= 0) return 0;
        const x = s / pl.H, n = pl.race.length - 1;
        if (x >= n) return pl.race[n];
        const k = Math.floor(x), u = x - k;
        return pl.race[k] + (pl.race[k + 1] - pl.race[k]) * u;
    }

    const api = { SAMPLE_MS, ST, T, INTRO_S, FOCUS_OF, posAt, plan, raceAt, podiumS };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.DerbyTiming = api;
})(typeof window !== 'undefined' ? window : globalThis);
