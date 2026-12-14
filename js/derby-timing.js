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

    // 산삼 TUNE 의 화면 시간 값(경주 안 멈춤·느린 화면은 그대로). 인트로·단상은 데리스 연출(2026-12-14 사용자 승인)
    const T = {
        // 장거리 인트로: 출발문 정면 넓게 + 제목 카드 → 칸마다 고른 사람 이름 → 뒤에서 엉덩이·꼬리 → 정면 + 하늘에 3·2·1 → 잠깐 멈춤 → 출발(문·막 터짐)
        intro: { card: 1.2, names: 1.3, rear: 1.0, hold: 0.35, count: 0.85, pause: 0.3, nameGap: 0.15 },
        focus: { boost: 0.75, throw: 0.5, leap: 0.35, dodge: 0.7 },
        focusOut: 0.45,
        cutin: 1.45, cutSlow: 0.12,
        slow: 0.35, reachSlow: { throw: 0.9, other: 0.5 },
        hitItemStop: 0.12, hitItemSlow: 0.6,
        hitStop: 0.45,
        // 결승 앞 느린 화면은 '당첨 등수 자리'를 기준으로: 그 자리 동물이 결승 finZone×pace 앞에 오면 .65배, 당첨 등수가 들어오는 순간 멈춤.
        // 사진 판정 = 당첨 등수와 이웃 등수가 photoClose 초 안에 들어올 때(결승 3×pace 앞부터 .28배)
        finZone: 12, finSlow: 0.65, photoClose: 0.4, photoSlow: 0.28,
        pace: 2,
        // 단상: 들어와서 넓게 → 전광판(단상과 다른 자리)에 줄이 차례로 → 확정 도장 → 당첨 동물 조명(hero) → 잠깐
        podium: { dip: 0.6, board: 3.0, judge: 1.8, pre: 0.2, row: 0.25, kak: 0.35, hero: 2.4, hold: 1.2 },
        // 단거리(tl.mode === 'short'): 카드·뒷모습 없이 정면 + 이름 + 3·2·1, 멈춤·느린 화면·컷인 없음, 전광판·조명 짧게
        short: {
            intro: { card: 0, names: 0.8, rear: 0, hold: 0.1, count: 0.85, pause: 0.25, nameGap: 0.15 },
            podium: { dip: 0.3, board: 0.6, judge: 0, pre: 0.15, row: 0.2, kak: 0.3, hero: 1.8, hold: 1.0 }
        }
    };
    // 아이템 사건 → 멈춤 종류(산삼 react 의 focusOn)
    const FOCUS_OF = { boost: 'boost', throw: 'throw', leap: 'leap', dodge: 'dodge' };   // 밤송이(trapSet·hop)는 2026-12-14 뺐다
    const introS = I => I.card + I.names + I.rear + I.hold + I.count * 3 + I.pause;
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
    // 당첨 등수 자리(K = 0부터) 동물의 거리: 들어온 동물은 들어온 순서대로 앞, 나머지는 거리 순(화면 순위 칩과 같은 순서)
    function slotD(tl, tS, K, place, buf) {
        const N = tl.frames[0].length / 3, ms = tS * 1000, key = buf.key || (buf.key = []), dd = buf.dd || (buf.dd = []);
        for (let i = 0; i < N; i++) { const d = posAt(tl, i, tS, buf).d; dd[i] = d; key[i] = tl.finT[i] <= ms ? 1e6 - place[i] : d; }
        // K 번째로 큰 key 의 주자(N ≤ 12 라 단순 선택)
        let best = -1;
        for (let r = 0; r <= K; r++) {
            best = -1;
            for (let i = 0; i < N; i++) if (key[i] > -1e9 && (best < 0 || key[i] > key[best])) best = i;
            if (r < K) key[best] = -2e9;
        }
        return dd[best];
    }
    // 당첨 등수: 서버가 판정해 result 에 넣는다(재생 계획도 서버와 같은 값으로). 없으면(개발 미리보기) 꼴찌
    function targetOf(tl) {
        const N = tl.frames[0].length / 3, r = tl.result && tl.result.targetRank;
        return r >= 1 && r <= N ? r : N;
    }

    function podiumS(n, photo, P) {
        P = P || T.podium;
        return P.board + (photo ? P.judge : 0) + P.pre + n * P.row + P.kak + P.hero + P.hold;
    }

    // 한 판 재생 계획. race[k] = 보이는 시간 k×H 초의 경주 시각(초). 사건마다 보이는 시각, 아이템 멈춤·컷인 구간도 같이 낸다
    function plan(tl) {
        const ev = tl.events, L = tl.L, N = tl.frames[0].length / 3, end = tl.endT / 1000, short = isShort(tl);
        const target = targetOf(tl), K = target - 1, fo = tl.finishOrder, place = [];
        fo.forEach((idx, k) => { place[idx] = k + 1; });
        const tgtT = tl.finT[fo[K]] / 1000;
        // 사진 판정: 당첨 등수와 앞뒤 등수의 결승 간격(서버가 0.35초 이상을 보장한다)
        let gap = Infinity;
        if (K > 0) gap = Math.min(gap, (tl.finT[fo[K]] - tl.finT[fo[K - 1]]) / 1000);
        if (K < N - 1) gap = Math.min(gap, (tl.finT[fo[K + 1]] - tl.finT[fo[K]]) / 1000);
        const photo = !short && N > 1 && gap < T.photoClose;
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
            else if (e.k === 'finish' && e.place === target) { fin = 2; stop = T.hitStop; }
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
            if (!short && fin === 0 && rt < tgtT && slotD(tl, rt, K, place, buf) > L - T.finZone * T.pace) fin = 1;
            if (fin === 1) {
                const s = photo && slotD(tl, rt, K, place, buf) > L - 3 * T.pace ? T.photoSlow : T.finSlow;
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
        const pod = podiumS(N, photo, P);
        const totalS = inS + raceS + P.dip + pod;
        return { H, short, intro: I, pod: P, target, photo, tgtT, race, evDisp, focus, cuts, introS: inS, raceS, dipS: P.dip, podiumS: pod, totalS, totalMs: Math.round(totalS * 1000) };
    }
    // 보이는 경주 시각(초, 0 = 출발) → 경주 시각
    function raceAt(pl, s) {
        if (s <= 0) return 0;
        const x = s / pl.H, n = pl.race.length - 1;
        if (x >= n) return pl.race[n];
        const k = Math.floor(x), u = x - k;
        return pl.race[k] + (pl.race[k + 1] - pl.race[k]) * u;
    }

    const api = { SAMPLE_MS, ST, T, INTRO_S, FOCUS_OF, posAt, plan, raceAt, podiumS, targetOf };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.DerbyTiming = api;
})(typeof window !== 'undefined' ? window : globalThis);
