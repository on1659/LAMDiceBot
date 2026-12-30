// 데리스 하이라이트 — 받은 타임라인(derby:reveal)에서 짧은 장면 몇 개를 고른다. docs/goal/deguri-race-3d.md "Highlight"
// 화면(js/derby-3d.js playHighlight)은 고른 구간만 평소 연출 그대로 틀고, 장면 사이를 어둡게 잇고, 마지막에 당첨 동물 조명을 잠깐 보여 준다.
// 같은 타임라인 + 당첨 등수 → 같은 장면(난수·시계·보는 사람 없이, 더하기·곱하기·비교만) — 모든 사람이 같은 하이라이트를 본다.
// 시각은 모두 '보이는 경주 시각'(초, 출발 = 0) = js/derby-timing.js plan 의 evDisp 와 같은 눈금. Node 테스트: AutoTest/derby-highlight-test.js
(function (root) {
    const TM = typeof module !== 'undefined' && module.exports ? require('./derby-timing') : root.DerbyTiming;

    // 장면 수·길이(초). budget = 경주 장면 길이 합 상한, minSum = 모자라면 장면을 늘려 채우는 하한, spot = 끝 당첨 조명 장면
    // fin = 당첨 등수가 들어오는 장면: 결승 다툼 화면이 시작되기 pre 초 전부터(lead 범위 안), 들어온 뒤 tail 초(당첨 동물이 결승 화면 밖으로 나가기 전에 끝난다)
    const CFG = {
        long: { scenes: [3, 4], budget: 17.0, minSum: 12.2, len: [2.8, 4.8], spot: 3.0, fin: { pre: 1.4, lead: [4.1, 6.6], tail: 1.1 } },
        short: { scenes: [2, 3], budget: 9.4, minSum: 7.6, len: [2.4, 4.0], spot: 2.6, fin: { pre: 0, lead: [4.3, 4.3], tail: 1.1 } },
        gap: 0.6,          // 장면 사이 최소 간격(같은 순간을 두 번 보이지 않게)
        itemPad: .38,     // 접촉·하차 동작 전후에 남길 여유(초)
        hitMax: 5.6,       // 솔방울 던지기 묶음(꺼내기 → 던지기 → 맞음)은 이만큼까지 길어도 된다
        spotLead: 0.35,    // 조명 장면은 당첨 동물이 들어 올려지기 이 초 전부터
        dip: 0.3,          // 장면 끝·처음의 어둡게(화면 쪽에서 쓴다 — 장면 길이 안에 들어 있다)
        tgtBonus: 0.75,    // 당첨 동물이 나오는 장면에 더하는 점수(동점 깨기)
        spreadK: 0.45      // 이미 고른 장면과 가까우면 점수를 최대 이만큼 깎는다(경주 전체에 고르게)
    };
    // 사건 점수(장면 후보). a/b = 앵커 앞뒤 초
    const SC = {
        festival: 8, hit: 9, dodge: 7, miss: 4, boost: 5, leap: 3.5, trip: 4.5, tripEnd: 4, stumble: 2, dizzy: 3, taunt: 4,
        rock: 5, knock: 2.5, jump: 1, rockMax: 11, bigSkill: 6, skill: 1.5, lead: 2, leadLate: 3, late: 1, start: 1.6, pack: 0.3
    };
    const r3 = x => Math.round(x * 1000) / 1000;

    function pick(tl, plan) {
        const pl = plan || TM.plan(tl), short = !!pl.short, cf = short ? CFG.short : CFG.long;
        const ev = tl.events, D = pl.evDisp, N = tl.frames[0].length / 3, L = tl.L, H = pl.H;
        const target = pl.target, fo = tl.finishOrder, tIdx = fo[target - 1];
        // ── 당첨 등수가 들어오는 장면(반드시) ──
        let kT = -1;
        for (let k = 0; k < ev.length; k++) if (ev[k].k === 'finish' && ev[k].place === target) { kT = k; break; }
        const tgtD = kT >= 0 ? D[kT] : pl.raceS;
        // 결승 다툼 화면(pl.tFin, 경주 시각)이 시작된 보이는 시각부터 당첨 순간까지
        let k = Math.min(pl.race.length - 1, Math.round(tgtD / H));
        while (k > 0 && pl.race[k] > pl.tFin) k--;
        const zone = tgtD - k * H;
        const lead = Math.min(cf.fin.lead[1], Math.max(cf.fin.lead[0], zone + cf.fin.pre));
        const finWho = [tIdx];
        if (target > 1) finWho.push(fo[target - 2]);
        if (target < N) finWho.push(fo[target]);
        const fin = { kind: 'finish', a: Math.max(0, tgtD - lead), b: Math.min(pl.raceS, tgtD + cf.fin.tail), score: 100, who: finWho };

        // ── 후보 ──
        const cands = [];
        const add = (kind, a, b, score, who, max) => {
            a = Math.max(0, a);
            const mx = max || cf.len[1];
            if (b - a > mx) a = b - mx;   // 너무 길면 앞을 자른다(끝 = 결과가 보이는 쪽을 남긴다)
            if (b - a < cf.len[0]) { const p = (cf.len[0] - (b - a)) / 2; a = Math.max(0, a - p); b = a + cf.len[0]; }
            cands.push({ kind, a, b, score, who, max: mx });
        };
        const find = (from, pred, untilT) => { for (let q = from; q < ev.length && ev[q].t <= untilT; q++) if (pred(ev[q])) return q; return -1; };
        const usedLate = [];
        for (let q = 0; q < ev.length; q++) {
            const e = ev[q], d = D[q];
            if (e.k === 'festival') {
                const who = e.j == null ? [e.i] : [e.i, e.j];
                // 긴 탈것은 보너스가 끝나기 전에 잘리지 않게 접근·하차부터 줄인다.
                const scale = 1000 * TM.DIR.pace, max = short ? cf.len[1] : CFG.hitMax;
                const hit = d + e.hit / scale, end = hit + e.span / scale;
                const pad = Math.min(CFG.itemPad, Math.max(0, (max - (end - hit)) / 2));
                add('festival', d - pad, end + pad, SC.festival, who, max);
            } else if (e.k === 'item' && e.kind === 'throw') {   // 꺼내기 → 던지기 → 맞음/피함/빗나감
                const o = find(q + 1, x => (x.k === 'hitItem' && x.i === e.i && x.j === e.j) || (x.k === 'dodge' && x.i === e.j && x.j === e.i) || (x.k === 'miss' && x.i === e.i && x.j === e.j), e.t + 4000);
                const res = o >= 0 ? ev[o].k : 'miss', end = o >= 0 ? D[o] : d + 2;
                const s = res === 'hitItem' ? SC.hit : res === 'dodge' ? SC.dodge : SC.miss;
                add('throw', d - 0.9, end + (res === 'hitItem' ? 2.0 : res === 'dodge' ? 1.6 : 1.2), s, [e.i, e.j], CFG.hitMax);
            } else if (e.k === 'item' && e.kind === 'boost') {
                const o = find(q + 1, x => x.k === 'boost' && x.i === e.i, e.t + 3000);
                const length = o >= 0 && ev[o].dur ? ev[o].dur / TM.DIR.pace + CFG.itemPad : 2.2;
                add('boost', d - 0.8, (o >= 0 ? D[o] : d + 1) + length, SC.boost, [e.i]);
            } else if (e.k === 'leap') add('leap', d - 1.2, d + 1.6, SC.leap, [e.i]);
            else if (e.k === 'boulder') {   // 바위 + 그 뒤 5초(경주 시각) 안의 넘어짐·뛰어넘기
                let last = d + 3.5, s = SC.rock;
                const who = [];
                for (let q2 = q + 1; q2 < ev.length && ev[q2].t <= e.t + 5000; q2++) {
                    const x = ev[q2];
                    if (x.k === 'knock' || x.k === 'jump') { s += x.k === 'knock' ? SC.knock : SC.jump; who.push(x.i); if (D[q2] + 1.6 > last) last = D[q2] + 1.6; }
                }
                add('rock', d - 0.5, last, Math.min(SC.rockMax, s), who);
            } else if (e.k === 'trip') add('trip', d - 1.0, d + 2.2, e.end ? SC.tripEnd : SC.trip, [e.i]);
            else if (e.k === 'stumble' || e.k === 'dizzy') add(e.k, d - 1.0, d + 2.2, SC[e.k], [e.i]);
            else if (e.k === 'taunt') add('taunt', d - 1.0, d + 2.6, SC.taunt, [e.i]);
            else if (e.k === 'skill') add('skill', d - (e.big ? 0.6 : 0.8), d + (e.big ? 3.25 : 2.0), e.big ? SC.bigSkill : SC.skill, [e.i]);
            else if (e.k === 'lead') {   // 선두 바뀜: 뒤쪽일수록 높게(반 넘어서부터)
                const p = TM.posAt(tl, e.i, e.t / 1000).d / L;
                add('lead', d - 1.8, d + 1.4, p >= 0.5 ? SC.lead + SC.leadLate * (p - 0.5) * 2 : SC.lead * 0.4, [e.i]);
            } else if (e.k === 'late') usedLate.push(e.i);
        }
        // 출발(문 열림·막 터짐) — 늦은 출발이 있으면 조금 더
        add('start', 0, 3.4, SC.start + (usedLate.length ? SC.late : 0), usedLate);
        // 채움용: 무리 달리기(점수 거의 없음 — 장면이 모자랄 때만)
        for (const f of [0.3, 0.5, 0.7]) { const c = fin.a * f; add('pack', c - 1.75, c + 1.75, SC.pack, []); }
        for (const c of cands) if (c.who.indexOf(tIdx) >= 0) c.score += CFG.tgtBonus;

        // ── 고르기: 당첨 장면 먼저, 그다음 점수(가까우면 깎음) 높은 순. 겹치면 묶을 수 있을 때만 묶는다 ──
        const chosen = [fin];
        const sum = () => chosen.reduce((s, c) => s + (c.b - c.a), 0);
        const span = Math.max(1, fin.a) * 0.3;
        const adj = c => {
            let dist = Infinity;
            const m = (c.a + c.b) / 2;
            for (const x of chosen) { const dd = Math.abs(m - (x.a + x.b) / 2); if (dd < dist) dist = dd; }
            return c.score * (1 - CFG.spreadK + CFG.spreadK * Math.min(1, dist / span));
        };
        let pool = cands.filter(c => c.b <= fin.a - CFG.gap);
        while (pool.length && chosen.length < cf.scenes[1]) {
            let bi = 0, bs = -1;
            for (let q = 0; q < pool.length; q++) {
                const s = adj(pool[q]), c = pool[q], B = pool[bi];
                if (s > bs || (s === bs && (c.a < B.a || (c.a === B.a && c.kind < B.kind)))) { bs = s; bi = q; }
            }
            const c = pool.splice(bi, 1)[0];
            if (c.kind === 'pack' && chosen.length >= cf.scenes[0]) continue;   // 채움용은 장면이 모자랄 때만
            const hit = chosen.filter(x => c.a < x.b + CFG.gap && c.b > x.a - CFG.gap);
            if (hit.length > 1 || (hit.length === 1 && hit[0] === fin)) continue;
            if (hit.length === 1) {   // 겹친다: 합쳐서 길이 안이면 한 장면으로(같은 순간의 사건 둘)
                const x = hit[0], a = Math.min(x.a, c.a), b = Math.max(x.b, c.b);
                const free = chosen.every(y => y === x || !(a < y.b + CFG.gap && b > y.a - CFG.gap));
                if (free && b - a <= Math.max(x.max, c.max) && sum() - (x.b - x.a) + (b - a) <= cf.budget) {
                    x.a = a; x.b = b; x.max = Math.max(x.max, c.max); x.score += c.score * 0.5;
                    for (const w of c.who) if (x.who.indexOf(w) < 0) x.who.push(w);
                    if (c.score > x.top) { x.top = c.score; x.kind = c.kind; }
                }
                continue;
            }
            const room = cf.budget - sum();
            if (room < cf.len[0]) continue;
            if (c.kind === 'festival' && c.b - c.a > room + 1e-6) continue;
            if (c.b - c.a > room) c.a = c.b - room;   // 예산이 모자라면 앞을 잘라 넣는다
            chosen.push({ kind: c.kind, a: c.a, b: c.b, score: c.score, top: c.score, who: c.who.slice(), max: c.max });
        }
        chosen.sort((x, y) => x.a - y.a);
        // 모자라면 늘린다: 점수 높은 장면부터 앞으로(그다음 뒤로) 이웃과 간격을 지키며 최대 길이까지. 당첨 장면은 앞으로만(lead 상한까지)
        let need = cf.minSum - sum();
        const order = chosen.slice().sort((x, y) => y.score - x.score || x.a - y.a);
        for (let pass = 0; pass < 2 && need > 1e-9; pass++) {
            for (const x of order) {
                if (need <= 1e-9) break;
                const j = chosen.indexOf(x), prev = chosen[j - 1], next = chosen[j + 1];   // 당첨 장면은 늘 마지막
                const maxLen = x === fin ? cf.fin.lead[1] + 1.5 + (x.b - tgtD) : x.max;
                const lo = prev ? prev.b + CFG.gap : 0;
                if (pass === 0) { const g = Math.min(need, x.a - lo, maxLen - (x.b - x.a)); if (g > 0) { x.a -= g; need -= g; } }
                else if (x !== fin) { const g = Math.min(need, next.a - CFG.gap - x.b, maxLen - (x.b - x.a)); if (g > 0) { x.b += g; need -= g; } }
            }
        }
        const scenes = chosen.map(x => ({ kind: x.kind, a: r3(x.a), b: r3(x.b), len: r3(x.b - x.a), score: r3(x.score), who: x.who.slice() }));
        const spot = N > 1 ? { kind: 'spot', len: cf.spot, lead: CFG.spotLead } : null;
        const totalS = r3(scenes.reduce((s, x) => s + x.len, 0) + (spot ? spot.len : 0));
        return { v: 1, mode: short ? 'short' : 'long', target, targetIdx: tIdx, tgtD: r3(tgtD), scenes, spot, dip: CFG.dip, totalS, totalMs: Math.round(totalS * 1000) };
    }

    const api = { CFG, SC, pick };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.DerbyHighlight = api;
})(typeof window !== 'undefined' ? window : globalThis);
