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
        // 장거리 인트로: 출발문 정면 넓게 + 제목 카드(동물은 문 앞에 서 있다) → 몸 풀기(한 마리씩 앞으로 나와 몸을 풀고 제 칸으로, warm)
        // → 칸마다 고른 사람 이름 → 뒤에서 엉덩이·꼬리 → 정면 + 하늘에 3·2·1(칸 안에서 몸을 낮춘다) → 잠깐 멈춤 → 출발(문·막 터짐)
        // v7(사용자 2026-12-14 "시작 전에 준비 모션"): warm 4.0초를 넣고 names 를 1.3 → 0.5(이름은 몸 풀 때 이미 나온다) — 인트로 6.7 → 9.9초
        intro: { card: 1.2, warm: 4.0, names: 0.5, rear: 1.0, hold: 0.35, count: 0.85, pause: 0.3, nameGap: 0.15 },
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
            intro: { card: 0, warm: 0, names: 0.8, rear: 0, hold: 0.1, count: 0.85, pause: 0.25, nameGap: 0.15 },
            podium: { dip: 0.3, board: 0.6, judge: 0, pre: 0.15, row: 0.2, kak: 0.3, hero: 1.8, hold: 1.0 }
        }
    };
    // 아이템 사건 → 멈춤 종류(산삼 react 의 focusOn)
    const FOCUS_OF = { boost: 'boost', throw: 'throw', leap: 'leap', dodge: 'dodge' };   // 밤송이(trapSet·hop)는 2026-12-14 뺐다
    // 사건 연출(사용자 2026-12-14 "넘어졌다고 말만 하고 다른 장면으로 갔다 — 사건 하나하나 볼 시간이 있어야"):
    // 자막이 붙는 사건마다 카메라가 lead 초 먼저 가 있고 hold 초 머문다(보이는 시간). 한 화면에 같이 못 담는 사건이 그보다 가까우면
    // 그 사이를 느리게 돌려 차례로 보여 준다(건너뛰지 않는다). 언제·얼마나 느린지는 타임라인만 보고 정해 모든 사람이 같다.
    // 어떤 동물을 담는지는 화면이 shots[].who 로 맞춘다. hold = 사건 종류별(큰 기술은 컷인 + .8초)
    const DIR = {
        lead: 0.9, hold: 1.2,
        holdOf: { trip: 1.6, knock: 1.6, hitItem: 1.6, stumble: 1.3, dizzy: 1.6, taunt: 1.8, boost: 1.3, jump: 1.3 },
        slowMin: 0.1,        // 이보다 느리게는 안 돌린다 — 그래도 모자라면 두 사건을 한 화면(넓게)에 묶는다
        startCover: 4.2,     // 경주 초 — 출발 화면(문 열림 1.8 + 위에서 무리 2.4)이 전부 보여 준다
        span: 9,             // m — 이 안에 든 동물들(·바위)은 한 화면에 같이 담는다
        maxWho: 4,
        joinGap: 1.0,        // 같이 담을 수 있어도 사이가 lead + hold + 이만큼(경주 초)보다 길면 따로 보여 준다
        passFrom: 0.5,       // 선두가 경주 거리 이 비율을 넘은 뒤의 순위 바뀜(선두·당첨 자리)은 꼭 보여 준다
        passSettle: 1.0,     // 바뀐 순서가 이만큼(경주 초) 그대로여야 '제쳤다'(엎치락뒤치락은 한 번으로)
        finLead: 0.6,        // 결승 앞 느린 화면(당첨 다툼 화면) 전에 앞 사건이 끝나 있어야 하는 여유
        shortFin: 30         // m — 단거리는 당첨 자리 동물이 결승 이만큼 앞이면 결승 화면(js/derby-3d.js V.finCam.shortM 와 같다)
    };
    // 빨리 감기(v7, 사용자 2026-12-14 "중간에 노는 구간이 좀 있다" → 조용한 구간은 빨리): 장거리만. 사건 화면·출발 화면·결승 다툼 화면이 아니고
    // 다음 사건 화면까지 넉넉히 남은 동안 보이는 1초에 경주 max 초까지 올린다. rate = 보이는 1초에 배율이 바뀌는 양(고르게 올리고 내린다)
    // 다음 사건 화면 첫 사건까지 남은 경주 시간이 '지금 배율에서 1배로 내리는 동안 가는 거리 + lead + pad' 보다 적으면 내린다 — 사건 화면 lead 동안은 늘 1배.
    // 1배에서 올리기 시작하는 건 그보다 minRun 초 더 남았을 때만. settle = 앞 사건 화면 hold 끝에서 이만큼(보이는 초) 지나야 올린다.
    // cue = 이 배율을 넘는 동안 화면에 '빨리 감기' 표시(plan.ffs — cueMin 초보다 짧은 구간은 표시하지 않는다)
    const FF = { max: 1.8, rate: 0.9, lead: 0.9, pad: 0.2, minRun: 1.2, settle: 0.5, cue: 1.2, cueMin: 0.8 };
    const ffKeep = f => (f + 1) / 2 * (f - 1) / FF.rate + FF.lead + FF.pad;   // 배율 f 에서 1배까지 내리는 동안 가는 경주 초 + lead + 여유
    // 자막 사건 → 한 화면 묶음 정보. hard = 꼭 보여 준다(모자라면 느리게), soft = 남는 틈에만(안 되면 자막을 안 낸다)
    function anchorsOf(tl, half) {
        const ev = tl.events, out = [], chain = {};
        let rock = null;
        for (let q = 0; q < ev.length; q++) {
            const e = ev[q], t = e.t / 1000;
            let a = null;
            if (e.k === 'item') {
                const c = 'c' + q;
                if (e.kind === 'throw') chain[e.i + '>' + e.j] = c; else chain['b' + e.i] = c;
                a = { who: e.kind === 'throw' ? [e.i, e.j] : [e.i], chain: c, hard: 1 };
            } else if (e.k === 'throw' || e.k === 'hitItem' || e.k === 'miss') a = { who: [e.i, e.j], chain: chain[e.i + '>' + e.j], hard: 1 };
            else if (e.k === 'dodge') a = { who: [e.j, e.i], chain: chain[e.j + '>' + e.i], hard: 1 };
            else if (e.k === 'boost') a = { who: [e.i], chain: chain['b' + e.i], hard: 1 };
            else if (e.k === 'boulder') { rock = { c: 'r' + q, until: t + 6, d: e.d }; a = { who: [], rock: e.d, chain: rock.c, hard: 1 }; }
            else if ((e.k === 'knock' || e.k === 'jump') && rock && t <= rock.until) a = { who: [e.i], rock: rock.d, chain: rock.c, hard: 1 };
            else if (e.k === 'knock' || e.k === 'jump' || e.k === 'leap' || e.k === 'trip' || e.k === 'stumble' || e.k === 'dizzy' || e.k === 'taunt') a = { who: [e.i], hard: 1 };
            else if (e.k === 'skill') a = { who: [e.i], hard: e.big ? 1 : 0, big: e.big ? 1 : 0 };
            else if (e.k === 'tired') a = { who: [e.i], hard: 0 };
            else if (e.k === 'lead') a = { who: [e.i], hard: half(t) ? 1 : 0 };   // 앞선 선두는 director 가 순서로 채운다
            if (!a) continue;
            a.t = t; a.q = q; a.k = e.k;
            a.hold = e.k === 'skill' && e.big ? T.cutin + 0.8 : DIR.holdOf[e.k] || DIR.hold;
            out.push(a);
        }
        return out;
    }
    const introS = I => I.card + I.warm + I.names + I.rear + I.hold + I.count * 3 + I.pause;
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
    // 그 순간 순서(들어온 동물은 들어온 순서대로 앞, 나머지는 거리 순 — 화면 순위 칩과 같다). buf 재사용
    function orderAt(tl, tS, place, buf) {
        const N = tl.frames[0].length / 3, ms = tS * 1000, key = buf.ok || (buf.ok = []), o = buf.oo || (buf.oo = []);
        o.length = N;
        for (let i = 0; i < N; i++) { key[i] = tl.finT[i] <= ms ? 1e6 - place[i] : posAt(tl, i, tS, buf).d; o[i] = i; }
        o.sort((a, b) => key[b] - key[a] || a - b);
        return o;
    }
    // 사건 연출 계획(경주 시각): 자막 사건을 '화면'(한 번에 같이 담는 사건 묶음)으로 나눈다. plan 이 걸으며 화면 사이를 느리게 벌린다.
    // 반환: { shots: [{anchors, who, rock, tA, tB}], passes(당첨 자리 바뀜), mute(자막 안 낼 사건 번호), tFin(결승 다툼 화면 시작) }
    function director(tl, L, N, K, place, short, tgtT) {
        const buf = {}, H2 = H;
        // 결승 다툼 화면 시작: 장거리 = 느린 화면 시작(당첨 자리 동물이 finZone×pace 앞), 단거리 = 결승 화면(30 m 앞)
        const finM = short ? DIR.shortFin : T.finZone * T.pace;
        let tFin = tgtT;
        for (let rt = 0; rt < tgtT; rt += H2) if (slotD(tl, rt, K, place, buf) > L - finM) { tFin = rt; break; }
        const leadD = t => { let m = 0; for (let i = 0; i < N; i++) { const d = posAt(tl, i, t, buf).d; if (d > m) m = d; } return m; };
        const half = t => leadD(t) >= L * DIR.passFrom;
        const A = anchorsOf(tl, half);
        for (const a of A) if (a.k === 'lead') { const p = orderAt(tl, Math.max(0, a.t - 0.2), place, buf)[0]; if (p !== a.who[0]) a.who.push(p); }
        // 당첨 자리(K) 주인이 바뀜 — 경주 후반·결승 다툼 화면 전, 바뀐 순서가 passSettle 초 그대로일 때만(1등 당첨은 선두 사건이 맡는다)
        const passes = [];
        if (N > 1 && K > 0) {
            const sm = tl.sampleMs, n = tl.frames.length - 1, st = Math.round(DIR.passSettle * 1000 / sm), occ = [];
            for (let k = 0; k <= n; k++) occ.push(orderAt(tl, k * sm / 1000, place, buf)[K]);
            let held = occ[0];
            for (let k = 1; k + st <= n; k++) {
                const t = k * sm / 1000;
                if (t >= tFin) break;
                if (occ[k] === held) continue;
                let ok = true;
                for (let m = 1; m <= st && ok; m++) ok = occ[k + m] === occ[k];
                if (!ok) continue;
                const nu = occ[k], old = held; held = nu;
                if (!half(t) || tl.finT[nu] <= t * 1000 || tl.finT[old] <= t * 1000) continue;
                const dn = posAt(tl, nu, t, buf).d, dold = posAt(tl, old, t, buf).d, up = dn > dold ? nu : old, down = up === nu ? old : nu;
                passes.push({ t, k: 'pass', q: -1, who: [up, down], hard: 1, hold: DIR.hold, up, down, slot: nu, rank: K + 1 });
            }
        }
        const all = A.concat(passes).sort((x, y) => x.t - y.t || x.q - y.q);
        const hard = [], soft = [];
        for (const a of all) {
            if (a.t < DIR.startCover) { a.cover = 'start'; continue; }
            // 결승 다툼 화면(모두 같은 카메라 — 당첨 다툼 무리·결승선): 화면이 그 동물(바위)이 화면 안일 때만 자막을 낸다(js/derby-3d.js onScreen)
            if (a.t >= tFin) { a.cover = 'final'; continue; }
            (a.hard && !short ? hard : soft).push(a);
        }
        // 한 화면에 같이 담을 수 있나: 동물(·바위)이 span m 안, maxWho 마리 이하
        const fits = (S, a) => {
            const who = S.who.slice(); for (const i of a.who) if (who.indexOf(i) < 0) who.push(i);
            if (who.length > DIR.maxWho) return false;
            let lo = Infinity, hi = -Infinity;
            for (const i of who) { const d = posAt(tl, i, a.t, buf).d; if (d < lo) lo = d; if (d > hi) hi = d; }
            const rk = a.rock != null ? a.rock : S.rock;
            if (rk != null) { if (rk < lo) lo = rk; if (rk > hi) hi = rk; }
            return hi - lo <= DIR.span;
        };
        const endHold = S => { let e = -Infinity; for (const x of S.anchors) if (x.t + x.hold > e) e = x.t + x.hold; return e - S.tB; };
        const join = (S, a) => {
            S.anchors.push(a); for (const i of a.who) if (S.who.indexOf(i) < 0) S.who.push(i);
            if (a.rock != null) S.rock = a.rock; if (a.chain && S.chains.indexOf(a.chain) < 0) S.chains.push(a.chain);
            if (a.t < S.tA) S.tA = a.t; if (a.t > S.tB) S.tB = a.t;
            S.anchors.sort((x, y) => x.t - y.t || x.q - y.q);
        };
        const make = a => { const S = { anchors: [], who: [], rock: null, chains: [], tA: a.t, tB: a.t }; join(S, a); return S; };
        const shots = [];
        for (const a of hard) {
            const S = shots[shots.length - 1];
            if (S && ((a.chain && S.chains.indexOf(a.chain) >= 0) || (a.t - S.tB <= DIR.lead + endHold(S) + DIR.joinGap && fits(S, a)))) join(S, a);
            else shots.push(make(a));
        }
        // 너무 붙어서 slowMin 으로도 차례로 못 보이면 한 화면(넓게)으로 묶는다
        for (let s = 1; s < shots.length;) {
            const P = shots[s - 1], S = shots[s];
            // + .1초: 걸음 단위 끊김 여유
            if (S.tA - P.tB < (DIR.lead + endHold(P) + 0.1) * DIR.slowMin) { for (const x of S.anchors) join(P, x); shots.splice(s, 1); s = Math.max(1, s - 1); } else s++;
        }
        // 남는 틈(경주 시간으로도 lead + hold 가 되는 곳)에만 넣는 사건: 작은 기술·지침·전반 선두 바뀜·단거리 전부
        for (const a of soft) {
            const host = shots.find(S => a.t >= S.tA && a.t <= S.tB);
            if (host) { if (fits(host, a)) join(host, a); else a.cover = 'mute'; continue; }
            let pi = -1; for (let s = 0; s < shots.length; s++) if (shots[s].tB < a.t) pi = s;
            const P = shots[pi], Nx = shots[pi + 1];
            const okP = !P || a.t - P.tB >= DIR.lead + endHold(P), okN = !Nx || Nx.tA - a.t >= DIR.lead + a.hold;
            if (okP && okN) shots.splice(pi + 1, 0, make(a));
            else if (!okP && okN && fits(P, a)) join(P, a);
            else if (okP && !okN && Nx.tA - a.t <= DIR.lead + a.hold + DIR.joinGap && fits(Nx, a) && (!P || a.t - P.tB >= DIR.lead + endHold(P))) join(Nx, a);
            else a.cover = 'mute';
        }
        const mute = all.filter(a => a.cover === 'mute' && a.q >= 0).map(a => a.q);
        return { shots, passes: passes.filter(p => p.cover !== 'mute' && p.cover !== 'start'), mute, tFin, all };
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
        // 사건 연출: 화면(G) 사이를 느리게 벌린다. 앞 화면의 마지막 사건이 지나면, 다음 화면 첫 사건이 '앞 화면 hold 끝 + lead' 보다
        // 먼저 보이지 않게 그때까지 고르게 느리게(slowMin 아래로는 안 간다). 장거리는 결승 다툼 화면(tFin)도 한 화면처럼 앞을 비운다
        const dr = director(tl, L, N, K, place, short, tgtT);
        const G = dr.shots.slice(), byQ = {}, PA = dr.passes.slice().sort((x, y) => x.t - y.t);
        for (const S of G) for (const x of S.anchors) { x.D = null; if (x.q >= 0) byQ[x.q] = x; }
        for (const x of PA) x.D = null;
        if (!short) G.push({ fin: 1, anchors: [], tA: dr.tFin, tB: dr.tFin });
        const endD = S => { let e = -Infinity; for (const x of S.anchors) if (x.D + x.hold > e) e = x.D + x.hold; return e; };
        let si = 0, pi = 0;
        let guard = 0;
        // 빨리 감기: ff = 지금 배율(1 ~ FF.max), ffs = 표시 구간(보이는 경주 초 [a, b])
        let ff = 1, ffA = -1;
        const ffs = [];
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
            while (si < G.length && rt >= G[si].tA) si++;
            if (!short && si > 0 && si < G.length && rt >= G[si - 1].tB && G[si - 1].anchors.every(x => x.D != null)) {
                const S = G[si], gate = endD(G[si - 1]) + (S.fin ? DIR.finLead : DIR.lead) + H;   // + 한 걸음(걸음 단위로 끊겨 모자라지 않게)
                if (disp < gate) { const m = Math.max(DIR.slowMin, (S.tA - rt) / (gate - disp)); if (m < scale) scale = m; }
            }
            if (!short) {
                let want = 1;
                if (scale === 1 && !cur && fin === 0 && rt >= DIR.startCover) {
                    const P = si > 0 ? G[si - 1] : null, Nx = si < G.length ? G[si] : null;
                    const done = !P || (rt >= P.tB && P.anchors.every(x => x.D != null) && disp >= endD(P) + FF.settle);
                    const left = (Nx ? Nx.tA : end) - rt;
                    if (done && left > ffKeep(ff) + (ff > 1 ? 0 : FF.minRun)) want = FF.max;
                }
                const st = FF.rate * H;
                ff = want > ff ? Math.min(want, ff + st) : Math.max(want, ff - st);
                if (ff > 1 && scale === 1) scale = ff;
                if (ff > FF.cue && ffA < 0) ffA = disp;
                else if (ff <= FF.cue && ffA >= 0) { if (disp - ffA >= FF.cueMin) ffs.push([ffA, disp]); ffA = -1; }
            }
            disp += H;
            let to = rt + H * scale;
            if (to > end) to = end;
            // 잔걸음 안의 사건을 차례로 — 멈춤이 걸리면 그 사건 시각에서 끊는다(산삼 raceTick 과 같이)
            while (k < ev.length && ev[k].t / 1000 <= to) {
                const et = ev[k].t / 1000;
                if (et > rt) rt = et;
                evDisp[k] = disp;
                if (byQ[k]) byQ[k].D = disp;
                if (!short) apply(ev[k]);   // 단거리: 멈춤·느린 화면·컷인 없이 그대로 달린다
                k++;
                if (stop > 0) { to = rt; break; }
            }
            rt = to;
            race.push(rt);
            while (pi < PA.length && PA[pi].t <= rt) PA[pi++].D = disp;
        }
        while (k < ev.length) { if (byQ[k]) byQ[k].D = disp; evDisp[k++] = disp; }   // 끝 뒤 사건(없어야 정상)
        while (pi < PA.length) PA[pi++].D = disp;
        if (ffA >= 0 && disp - ffA >= FF.cueMin) ffs.push([ffA, disp]);
        const raceS = disp;
        const r3 = x => Math.round(x * 1000) / 1000;
        // 화면: a = 첫 사건 lead 초 전, b = 사건마다 hold 가 끝나는 가장 늦은 때(보이는 경주 초). who = 담을 동물, rock = 바위 거리(m)
        const shots = dr.shots.map(S => ({
            a: r3(S.anchors[0].D - DIR.lead), b: r3(endD(S)), who: S.who.slice(), rock: S.rock,
            kind: S.anchors[0].k, ev: S.anchors.filter(x => x.q >= 0).map(x => x.q), pass: S.anchors.filter(x => x.q < 0).map(x => PA.indexOf(x)),
            seq: S.anchors.map(x => ({ D: r3(x.D), h: x.hold, who: x.who.slice(), r: x.rock != null ? 1 : 0 }))   // 사건마다(보이는 시각·머무는 초·담을 동물) — 화면이 지금 담을 동물을 고른다
        }));
        const passes = PA.map(x => ({ D: r3(x.D), t: x.t, up: x.up, down: x.down, slot: x.slot, rank: x.rank }));
        const evMute = {}; for (const q of dr.mute) evMute[q] = 1;
        const I = introOf(tl), P = podiumOf(tl), inS = introS(I);
        const pod = podiumS(N, photo, P);
        const totalS = inS + raceS + P.dip + pod;
        return { H, short, intro: I, pod: P, target, photo, tgtT, race, evDisp, focus, cuts, shots, passes, evMute, tFin: dr.tFin, ffs: ffs.map(x => [r3(x[0]), r3(x[1])]), introS: inS, raceS, dipS: P.dip, podiumS: pod, totalS, totalMs: Math.round(totalS * 1000) };
    }
    // 보이는 경주 시각(초, 0 = 출발) → 경주 시각
    function raceAt(pl, s) {
        if (s <= 0) return 0;
        const x = s / pl.H, n = pl.race.length - 1;
        if (x >= n) return pl.race[n];
        const k = Math.floor(x), u = x - k;
        return pl.race[k] + (pl.race[k + 1] - pl.race[k]) * u;
    }

    const api = { SAMPLE_MS, ST, T, DIR, FF, INTRO_S, FOCUS_OF, posAt, plan, raceAt, podiumS, targetOf, orderAt, director };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.DerbyTiming = api;
})(typeof window !== 'undefined' ? window : globalThis);
