// 데리스 재생 시계 — 서버(socket/derby.js 종료 타이머)와 화면(js/derby-3d.js)이 같이 쓰는 UMD 모듈.
// 경주는 늘 같은 빠르기(DIR.pace 배)로 흐르고, 느린 화면은 큰 기술 컷인 하나뿐이다(사용자 2026-12-21 "느린 화면 좀 줄여, 스킬 말곤 필요 없음 — 렉 걸린 것 같다" —
// 산삼의 아이템 멈춤·꺼내기·맞음·결승 앞·사진 판정 느린 화면·도착 멈춤과 사건 사이를 벌리는 느린 화면은 뺐다).
// 여기서는 타임라인(사건·프레임)만 보고 정해진 잔걸음(1/60초)으로 한 번 훑어 '보이는 시간 → 경주 시간' 표를 만든다.
// 더하기·곱하기·나누기·비교만 써서 Node 와 브라우저가 같은 표를 얻는다. 서버는 전체 길이로 종료 타이머를 맞추고,
// 화면은 reveal 받은 순간부터 벽시계로 이 표를 읽는다(늦은 탭·느린 기기는 건너뛰고 따라붙는다).
(function (root) {
    const SAMPLE_MS = 100;
    // 상태 번호(서버 states[i] = [[ms, 번호]…])
    const ST = ['gate', 'run', 'trip', 'stumble', 'dizzy', 'taunt', 'knock', 'tumble', 'limp', 'jump', 'leap', 'out', 'stop'];
    const H = 1 / 60;   // 훑는 잔걸음(산삼 화면 한 장)

    // 산삼 TUNE 의 화면 시간 값(경주 안 느린 화면은 큰 기술 컷인만). 인트로·단상은 데리스 연출(2026-12-14 사용자 승인)
    const T = {
        // 장거리 인트로: 출발문 정면 넓게 + 제목 카드(동물은 문 앞에 서 있다) → 몸 풀기(한 마리씩 앞으로 나와 몸을 풀고 제 칸으로, warm)
        // → 칸마다 고른 사람 이름 → 뒤에서 엉덩이·꼬리 → 정면 + 하늘에 3·2·1(칸 안에서 몸을 낮춘다) → 잠깐 멈춤 → 출발(문·막 터짐)
        // warm 은 이 방 게임에만 있다(사용자 2026-12-14 "시작 전에 준비 모션") — 단독판 시간표를 다시 가져올 때 남긴다. names 가 짧은 건 이름이 몸 풀 때 이미 나와서다
        intro: { card: 1.2, warm: 4.0, names: 0.5, rear: 1.0, hold: 0.35, count: 0.85, pause: 0.3, nameGap: 0.15 },
        cutin: 1.45, cutSlow: 0.12,
        // 결승 다툼 화면(레터박스·다툼 자막·이름표 빨강)은 '당첨 등수 자리' 동물이 결승 finZone×pace 앞에 오면.
        // 장거리 당첨 등수 결승선 통과 직전 짧은 마이크로 슬로우(finSlow): 전체 +0.54초 안쪽으로 '사진 판정!'·'N등 ★당첨' 순간을 또렷이 보여 준다.
        // 사진 판정 = 당첨 등수와 이웃 등수가 photoClose 초 안에 들어올 때(단상 판정 도장)
        finZone: 12, photoClose: 0.4,
        finSlow: { pre: 0.30, post: 0.08, scale: 0.48 },
        pace: 2,
        // 단상: 들어와서 넓게 → 전광판(단상과 다른 자리)에 줄이 차례로 → 확정 도장 → 당첨 동물 조명(hero) → 잠깐
        podium: { dip: 0.6, board: 3.0, judge: 1.8, pre: 0.2, row: 0.25, kak: 0.35, hero: 2.4, hold: 1.2 },
        // 단거리(tl.mode === 'short'): 뒷모습 없이 정면 + '단거리 경주' 카드(사용자 2026-12-23 "단거리라고 안 알려준다") + 이름 + 3·2·1, 컷인 없음, 전광판·조명 짧게
        short: {
            intro: { card: 1.2, warm: 0, names: 0.8, rear: 0, hold: 0.1, count: 0.85, pause: 0.25, nameGap: 0.15 },
            podium: { dip: 0.3, board: 0.6, judge: 0, pre: 0.15, row: 0.2, kak: 0.3, hero: 1.8, hold: 1.0 }
        }
    };
    // 사건 연출(사용자 2026-12-14 "넘어졌다고 말만 하고 다른 장면으로 갔다 — 사건 하나하나 볼 시간이 있어야"):
    // 자막이 붙는 사건마다 카메라가 lead 초 먼저 가 있고 hold 초 머문다. 한 화면에 같이 못 담는 사건이 그보다 가까우면
    // 덜 중요한 쪽은 머리 위 배지만 낸다(경주를 느리게 돌려 벌리지 않는다 — 사용자 2026-12-21). 타임라인만 보고 정해 모든 사람이 같다.
    // 어떤 동물을 담는지는 화면이 shots[].who 로 맞춘다. hold = 사건 종류별(큰 기술은 컷인 + .8초)
    const DIR = {
        pace: 1.5,           // 경주 재생 배율(사용자 2026-12-21 "달리는 맛이 느려 보인다" → "1.5배 어때") — 경주 계산은 그대로 두고 빨리 튼다. 큰 기술 컷인(T.cutSlow)은 이 배율과 상관없이 그대로. 아래 '초'는 따로 적지 않으면 보이는 초
        lead: 0.9, hold: 1.2,
        holdOf: { trip: 1.6, knock: 1.6, hitItem: 1.6, stumble: 1.3, dizzy: 1.6, taunt: 1.8, boost: 1.3, jump: 1.3 },
        startCover: 4.2,     // 보이는 초 — 출발 화면(문 열림 1.8 + 위에서 무리 2.4)이 전부 보여 준다
        span: 9,             // m — 이 안에 든 동물들(·바위)은 한 화면에 같이 담는다
        maxWho: 4,
        joinGap: 1.0,        // 같이 담을 수 있어도 사이가 lead + hold + 이만큼보다 길면 따로 보여 준다
        passFrom: 0.5,       // 선두가 경주 거리 이 비율을 넘은 뒤의 순위 바뀜(선두·당첨 자리)은 꼭 보여 준다
        passSettle: 1.0,     // 바뀐 순서가 이만큼(경주 초) 그대로여야 '제쳤다'(엎치락뒤치락은 한 번으로)
        finLead: 0.6,        // 결승 다툼 화면 전에 앞 사건이 끝나 있어야 하는 여유
        // 연출 리듬(사용자 2026-12-14 "맞고 반응하는 것까진 좋은데 '아 봤다' 할 틈 없이 바로 다음 동물 연출이 들어온다"):
        // 화면을 빼앗는 사건(컷인·사건 카메라)은 결과에 영향이 큰 것만 드물게, 끝나면 여운 + 숨 고르기 뒤에 다음 것. 나머지는 머리 위 배지만
        after: 0.5,          // 여운: 사건 결과(맞음·피함·넘어짐·기술 효과)가 hold 만큼 나온 뒤에도 카메라가 그 자리에 더 머무는 초
        breath: 1.0,         // 숨 고르기: 사건 화면이 끝나고(여운 뒤) 다음 사건 화면·결승 다툼 화면이 다가오기 전까지 평범한 중계 화면 최소 초
        rankWin: 2.0,        // 경주 초 — 맞음·넘어짐·가속 뒤 이만큼 지나 그 동물 순위가 바뀌어 있으면 '결과에 영향 큰' 사건
        // 여운·숨 고르기를 못 지킬 만큼 붙은 사건 화면은 덜 중요한 쪽을 머리 위 배지만으로(사용자 2026-12-21 — 느리게 벌리지 않는다)
        shortFin: 30         // m — 단거리는 당첨 자리 동물이 결승 이만큼 앞이면 결승 화면(js/derby-3d.js V.finCam.shortM 와 같다)
    };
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
            if (e.k === 'boost' && e.dur) a.hold = e.dur / DIR.pace;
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
    // 사건 연출 계획(경주 시각): 자막 사건을 '화면'(한 번에 같이 담는 사건 묶음)으로 나눈다. 화면 사이가 모자라면 덜 중요한 화면을 뺀다.
    // 반환: { shots: [{anchors, who, rock, tA, tB}], passes(당첨 자리 바뀜), mute(자막 안 낼 사건 번호), tFin(결승 다툼 화면 시작) }
    function director(tl, L, N, K, place, short, tgtT) {
        const buf = {}, H2 = H;
        // 결승 다툼 화면 시작: 장거리 = 당첨 자리 동물이 finZone×pace 앞, 단거리 = 결승 화면(30 m 앞)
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
        // 화면을 빼앗을 사건 고르기(장거리, 점수 0 = 머리 위 배지만): 당첨 경계 동물(그때 당첨 칸과 그 이웃)의 사건 +2,
        // rankWin 초 뒤 순위가 바뀐 맞음·넘어짐(맞은·넘어진 동물)·가속(쓴 동물) +1, 큰 기술·바위 +1, 당첨 자리 바뀜 +2. 아이템 사슬(꺼냄→던짐→맞음·피함)은 사슬 안 가장 높은 점수
        const rankOf = (i, t) => orderAt(tl, Math.max(0, t), place, buf).indexOf(i);
        const SUBJ = { hitItem: 'j', knock: 'i', trip: 'i', stumble: 'i', dizzy: 'i', boost: 'i', leap: 'i', jump: 'i' }, top = {};
        for (const a of all) {
            const e = a.q >= 0 ? tl.events[a.q] : null, o = orderAt(tl, a.t, place, buf), edge = [o[K - 1], o[K], o[K + 1]];
            a.imp = (a.k === 'pass' ? 2 : 0) + (a.who.some(i => edge.indexOf(i) >= 0) ? 2 : 0) + (a.big || a.k === 'boulder' ? 1 : 0);
            if (e && SUBJ[e.k]) { const s = e[SUBJ[e.k]]; if (rankOf(s, a.t - 0.1) !== rankOf(s, a.t + DIR.rankWin)) a.imp += 1; }
            if (a.chain) top[a.chain] = Math.max(top[a.chain] || 0, a.imp);
        }
        // 장난감은 미리 보이는 예고부터 착지까지 한 화면이다. 기술 컷인이나 추월 중계로 가리지 않는다.
        const festival = tl.events.filter(e => e.k === 'festival');
        const hard = [], soft = [];
        for (const a of all) {
            if (a.chain) a.imp = top[a.chain];
            const pre = a.big ? T.cutin * T.cutSlow + H * DIR.pace : 0;
            if (festival.some(e => (a.t + pre) * 1000 >= e.t && a.t * 1000 <= e.t + e.dur)) {
                a.cover = 'mute';
                continue;
            }
            if (a.t < DIR.startCover * DIR.pace) { a.cover = 'start'; continue; }
            // 결승 다툼 화면(모두 같은 카메라 — 당첨 다툼 무리·결승선): 화면이 그 동물(바위)이 화면 안일 때만 자막을 낸다(js/derby-3d.js onScreen)
            if (a.t >= tFin) { a.cover = 'final'; continue; }
            if (short) soft.push(a); else if (a.hard && a.imp) hard.push(a); else a.cover = 'mute';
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
        // 사건이 놓인 시각은 경주 초라, 보이는 초(lead·hold·여운·숨 고르기)는 그동안 흐르는 경주 초로 바꿔 견준다. 큰 기술 hold 는 컷인 동안 경주가 거의 안 간다
        const PC = DIR.pace, holdR = x => (x.big && !short ? (x.hold - T.cutin) * PC + T.cutin * T.cutSlow : x.hold * PC), leadR = DIR.lead * PC;
        const endHold = S => { let e = -Infinity; for (const x of S.anchors) e = Math.max(e, x.t + holdR(x)); return e - S.tB; };
        const join = (S, a) => {
            S.anchors.push(a); for (const i of a.who) if (S.who.indexOf(i) < 0) S.who.push(i);
            if (a.rock != null) S.rock = a.rock; if (a.chain && S.chains.indexOf(a.chain) < 0) S.chains.push(a.chain);
            if (a.t < S.tA) S.tA = a.t; if (a.t > S.tB) S.tB = a.t;
            S.anchors.sort((x, y) => x.t - y.t || x.q - y.q);
        };
        const make = a => { const S = { anchors: [], who: [], rock: null, chains: [], tA: a.t, tB: a.t }; join(S, a); return S; };
        let shots = [];
        // 한 화면 = 한 이야기: 사슬은 통째로(꺼냄~맞음이 다른 사슬과 엇갈려도), 그다음 가까운 때 같은 동물이 또 나오면(맞은 동물이 곧 기술 등) 이어서 담는다
        const units = [];
        for (const a of hard) { const U = a.chain && units.find(u => u[0].chain === a.chain); if (U) U.push(a); else units.push([a]); }
        for (const U of units) {
            const S = shots[shots.length - 1];
            if (S && U[0].t - S.tB <= leadR + endHold(S) + DIR.joinGap * PC && U.some(a => a.who.some(i => S.who.indexOf(i) >= 0)) && U.every(a => fits(S, a))) for (const a of U) join(S, a);
            else { const N2 = make(U[0]); for (const a of U.slice(1)) join(N2, a); shots.push(N2); }
        }
        // 앞 화면 hold + 여운 + 숨 고르기 + 다음 lead 를 못 띄우면 아래 순서로 남기고 나머지는 배지만
        const need = (P, S) => endHold(P) + (DIR.after + DIR.breath + (S.fin ? DIR.finLead : DIR.lead)) * PC;
        const keep = short ? shots : [{ fin: 1, tA: tFin, tB: tFin, anchors: [] }];
        if (!short) {
            // 큰 기술 화면(컷인 — 경주 안 유일한 느린 화면, 사용자 2026-12-21 "스킬 말곤 필요 없음")을 먼저 남기고, 그다음 점수 높은 화면(같으면 먼저)
            for (const S of shots) { S.imp = Math.max(...S.anchors.map(x => x.imp)); S.big = S.anchors.some(x => x.big) ? 1 : 0; }
            for (const S of shots.slice().sort((x, y) => y.big - x.big || y.imp - x.imp || x.tA - y.tA)) {
                if (keep.every(P => (P.tB < S.tA && S.tA - P.tB >= need(P, S)) || (S.tB < P.tA && P.tA - S.tB >= need(S, P)))) keep.push(S);
                else for (const x of S.anchors) x.cover = 'mute';
            }
            shots = keep.filter(S => !S.fin).sort((x, y) => x.tA - y.tA);
        }
        // 단거리만: 남는 틈(경주 시간으로도 lead + hold 가 되는 곳)에 넣는 사건 — 단거리 전부
        for (const a of soft) {
            const host = shots.find(S => a.t >= S.tA && a.t <= S.tB);
            if (host) { if (fits(host, a)) join(host, a); else a.cover = 'mute'; continue; }
            let pi = -1; for (let s = 0; s < shots.length; s++) if (shots[s].tB < a.t) pi = s;
            const P = shots[pi], Nx = shots[pi + 1];
            const okP = !P || a.t - P.tB >= leadR + endHold(P), okN = !Nx || Nx.tA - a.t >= leadR + holdR(a);
            if (okP && okN) shots.splice(pi + 1, 0, make(a));
            else if (!okP && okN && fits(P, a)) join(P, a);
            else if (okP && !okN && Nx.tA - a.t <= leadR + holdR(a) + DIR.joinGap * PC && fits(Nx, a) && (!P || a.t - P.tB >= leadR + endHold(P))) join(Nx, a);
            else a.cover = 'mute';
        }
        const mute = all.filter(a => a.cover === 'mute' && a.q >= 0).map(a => a.q);
        return { shots, passes: passes.filter(p => p.cover !== 'mute' && p.cover !== 'start'), mute, tFin, all };
    }

    function podiumS(n, photo, P) {
        P = P || T.podium;
        return P.board + (photo ? P.judge : 0) + P.pre + n * P.row + P.kak + P.hero + P.hold;
    }

    // 한 판 재생 계획. race[k] = 보이는 시간 k×H 초의 경주 시각(초). 사건마다 보이는 시각, 컷인 구간도 같이 낸다
    function plan(tl) {
        const ev = tl.events, L = tl.L, N = tl.frames[0].length / 3, end = tl.endT / 1000, short = isShort(tl);
        const target = targetOf(tl), K = target - 1, fo = tl.finishOrder, place = [];
        fo.forEach((idx, k) => { place[idx] = k + 1; });
        const tgtT = tl.finT[fo[K]] / 1000;
        // 사진 판정: 당첨 등수와 앞뒤 등수의 결승 간격(서버가 FINISH_GAP_MIN 이상을 보장한다)
        let gap = Infinity;
        if (K > 0) gap = Math.min(gap, (tl.finT[fo[K]] - tl.finT[fo[K - 1]]) / 1000);
        if (K < N - 1) gap = Math.min(gap, (tl.finT[fo[K + 1]] - tl.finT[fo[K]]) / 1000);
        const photo = !short && N > 1 && gap < T.photoClose;
        const race = [0], evDisp = new Array(ev.length), cuts = [];
        let disp = 0, rt = 0, cutT = 0, k = 0;
        const dr = director(tl, L, N, K, place, short, tgtT);
        const byQ = {}, PA = dr.passes.slice().sort((x, y) => x.t - y.t);
        for (const S of dr.shots) for (const x of S.anchors) { x.D = null; if (x.q >= 0) byQ[x.q] = x; }
        for (const x of PA) x.D = null;
        const endD = S => { let e = -Infinity; for (const x of S.anchors) if (x.D + x.hold > e) e = x.D + x.hold; return e; };
        let pi = 0;
        let guard = 0;
        while (rt < end && guard++ < 200000) {
            let scale = DIR.pace;
            if (cutT > 0) { cutT -= H; scale = T.cutSlow; }
            else if (!short && N > 1 && rt >= tgtT - T.finSlow.pre && rt < tgtT + T.finSlow.post) scale = T.finSlow.scale;
            disp += H;
            let to = rt + H * scale;
            if (to > end) to = end;
            while (k < ev.length && ev[k].t / 1000 <= to) {
                evDisp[k] = disp;
                if (byQ[k]) byQ[k].D = disp;
                // 큰 기술 컷인(장거리, 사건 화면에 담긴 것만 — 나머지는 머리 위 배지만)이 경주 안 유일한 느린 화면
                if (!short && byQ[k] && ev[k].k === 'skill' && ev[k].big) { cutT = T.cutin; cuts.push({ i: ev[k].i, at: disp, name: ev[k].name, q: k }); }
                k++;
            }
            rt = to;
            race.push(rt);
            while (pi < PA.length && PA[pi].t <= rt) PA[pi++].D = disp;
        }
        const raceS = disp;
        const r3 = x => Math.round(x * 1000) / 1000;
        // 화면: a = 첫 사건 lead 초 전, b = 사건마다 hold 가 끝나는 가장 늦은 때(보이는 경주 초). who = 담을 동물, rock = 바위 거리(m)
        const shots = dr.shots.map(S => ({
            a: r3(S.anchors[0].D - DIR.lead), b: r3(endD(S) + (short ? 0 : DIR.after)), who: S.who.slice(), rock: S.rock,
            kind: S.anchors[0].k, ev: S.anchors.filter(x => x.q >= 0).map(x => x.q), pass: S.anchors.filter(x => x.q < 0).map(x => PA.indexOf(x)),
            seq: S.anchors.map(x => ({ D: r3(x.D), h: x.hold, who: x.who.slice(), r: x.rock != null ? 1 : 0 }))   // 사건마다(보이는 시각·머무는 초·담을 동물) — 화면이 지금 담을 동물을 고른다
        }));
        const passes = PA.map(x => ({ D: r3(x.D), t: x.t, up: x.up, down: x.down, slot: x.slot, rank: x.rank }));
        const evMute = {}; for (const q of dr.mute) evMute[q] = 1;
        const I = introOf(tl), P = podiumOf(tl), inS = introS(I);
        const pod = podiumS(N, photo, P);
        const totalS = inS + raceS + P.dip + pod;
        return { H, short, intro: I, pod: P, target, photo, tgtT, race, evDisp, cuts, shots, passes, evMute, tFin: dr.tFin, introS: inS, raceS, dipS: P.dip, podiumS: pod, totalS, totalMs: Math.round(totalS * 1000) };
    }
    // 보이는 경주 시각(초, 0 = 출발) → 경주 시각
    function raceAt(pl, s) {
        if (s <= 0) return 0;
        const x = s / pl.H, n = pl.race.length - 1;
        if (x >= n) return pl.race[n];
        const k = Math.floor(x), u = x - k;
        return pl.race[k] + (pl.race[k + 1] - pl.race[k]) * u;
    }

    const api = { SAMPLE_MS, ST, T, DIR, INTRO_S, posAt, plan, raceAt, podiumS, targetOf, orderAt, director };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.DerbyTiming = api;
})(typeof window !== 'undefined' ? window : globalThis);
