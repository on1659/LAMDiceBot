// 중계 카메라. 서버가 보낸 경주를 표시 시간 순서로 한 번만 훑는다.
// 시점은 주로 안쪽 높은 사선 하나. 실제 주자·소품은 이 경로를 절대 읽지 않는다.
const K = {
    min: 1.9, every: 5, see: 0.8, shortM: 17, nearLead: 0.65,
    step: 0.1, leadMs: 1050, holdMs: 720, pack: 7, mine: 15, rockLead: 1.2,
    aim: 1.65, top: 2.05, propTop: 4.2, margin: 0.3, space: 0.93,
    angle: 49, tall: 23, pitch: 26, fov: 39, tallFov: 64, near: 9, far: 11.5, split: 34,
    phone: 390/700, desktop: 16/9, compact: 1.5, minX: 0.26, maxFov: 80,
    approach: 900, release: 150, front: 0.65, tallFront: 0.56, pan: 4.5,
    radius: 6, calmRadius: 9, speed: 13, lateral: 3.2, zoom: 2.1, hold: 0.7
};
const deg = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(x, b));

// 접촉 전부터 탑승·반응이 끝날 때까지 매 표본을 담는다. 시점이 앞뒤 사건을 모두
// 따라갈 수 있는 범위를 양방향으로 구해, 멀리 떨어진 다음 주자 때문에 미리 멀어지지 않게 한다.
function followAction(samples, key, minSpeed, maxSpeed, bias) {
    const low = minSpeed*K.step, high = maxSpeed*K.step;
    const lo = [], hi = [];
    let min = -Infinity, max = Infinity;
    for (const p of samples) {
        min = Math.max(min+low, p.active ? p[key] : -Infinity);
        max = Math.min(max+high, p.active ? p[key] : Infinity);
        lo.push(min); hi.push(max);
    }
    min = -Infinity; max = Infinity;
    for (let i=samples.length-1; i>=0; --i) {
        const p = samples[i];
        min = Math.max(min-high,lo[i]); max = Math.min(max-low,hi[i]);
        // 속도 제한 때문에 두 구간을 모두 정중앙에 둘 수 없으면 카메라에 더 가까운 앞 주자 쪽을 조금 더 남긴다.
        p[key] = min<=max ? clamp(p[key],min,max) : min*bias+max*(1-bias);
    }
}

// 미래·과거를 대칭으로 섞어 지연 없이 흔들림만 줄인다. 뒤로 급히 꺾지 않도록 속도도 제한한다.
function smooth(samples, key, radius, lo, hi) {
    const v = samples.map(p => p[key]), last = v.length - 1;
    for (let i = last - 1; i >= 0; --i) v[i] = clamp(v[i], v[i+1] - hi*K.step, v[i+1] - lo*K.step);
    for (let i = 0; i <= last; ++i) {
        let sum = 0;
        for (let j = -radius; j <= radius; ++j) sum += v[clamp(i+j, 0, last)] * (radius + 1 - Math.abs(j));
        samples[i][key] = sum / ((radius+1) ** 2);
    }
}

// 주행, 사건, 당첨 다툼을 공유 시계에 맞춰 구분한다. 카메라 방향은 이 구간이 바뀌어도 같다.
export function planSubjects(TM, sh) {
    const pl = sh.pl, tl = sh.tl, N = sh.N, fz = TM.T.finZone * TM.T.pace, P = [], buf = {}, segs = [];
    const pos = rd => { const t = TM.raceAt(pl, rd); for (let i = 0; i < N; i++) P[i] = TM.posAt(tl, i, t, P[i]); return t; };
    const slot = [Math.max(0, Math.min(sh.target - 2, N - 2)), Math.min(N, sh.target + 1)];   // 당첨 다툼 무리 등수(tgtGroup 과 같다)
    // 그 무리가 결승 m 앞에 오는 때
    const when = m => {
        for (let rd = 0; rd < pl.raceS; rd += 0.05) { const t = pos(rd), o = TM.orderAt(tl, t, sh.place, buf).slice(slot[0], slot[1]).filter(i => tl.finT[i] > t * 1000); if (!o.length || Math.max(...o.map(i => P[i].d)) > sh.L - m) return rd; }
        return pl.raceS;
    };
    const T0 = TM.DIR.startCover, end = when(pl.short ? K.shortM : fz * 0.55), str = when(fz * 2.2);
    // 사건 사이가 한 컷보다 짧으면 앞 컷을 늘리고, 길면 every 초쯤으로 고르게 나눈다
    const fill = (a, b) => {
        const g = segs[segs.length - 1];
        if (b - a < K.min) { if (!g || g.S && g.b < g.S.b) return a; g.b = b; return b; }   // 일찍 끊은 사건 화면은 다시 늘리지 않고 다음 컷을 당긴다
        for (let n = Math.max(1, Math.round((b - a) / K.every)), k = 0; k < n; k++) segs.push({ a: a + (b - a) * k / n, b: a + (b - a) * (k + 1) / n, S: null });
        return b;
    };
    // 사건 화면이 끝나는 때: 볼 것을 보여 준 뒤(see 초) 담는 동물이 무리에서 떨어지면 거기서 끊는다 — 넘어진 동물에 남아 빈 주로만 비추지 않게(사용자 2026-12-22 '카메라가 불필요한 것을 본다'). 큰 기술 컷인은 그대로
    const left = (S, a) => {
        if (S.ev.some(q => sh.cutQ.has(q))) return S.b;
        for (let rd = a + K.min; rd < S.b; rd += 0.1) {
            const past = S.seq.filter(x => x.D <= rd), x = past[past.length - 1]; if (!x || rd < x.D + K.see) continue;
            pos(rd); const lone = i => P.filter(p => p.d > P[i].d + K.pack).length > N / 2;
            // 남은 사건도 처진 동물끼리의 일이면 기다리지 않는다
            if ((x.who.length ? x.who : S.who).some(lone) && S.seq.every(y => y.D <= rd || y.who.length && y.who.every(lone))) return rd;
        }
        return S.b;
    };
    let c = 0;
    for (const S of pl.shots) { if (S.a >= end) break; c = segs.length || S.a > T0 ? fill(Math.max(c, T0), S.a) : S.a; segs.push({ a: c, b: c = left(S, c), S }); }
    fill(Math.max(c, T0), end);
    // 같은 쪽의 높은 시점을 유지한다. 주행 중에는 가장 많은 동물이 한꺼번에 들어오는 무리를 잡는다.
    pl.finishAt = end;   // 하이라이트·다시 보기에서 구간과 함께 캐시한다.
    for (const g of segs) {
        g.ang = 'slant';
        if (g.S) continue;
        g.tgt = (g.a + g.b) / 2 >= str;
        const o = TM.orderAt(tl, pos(g.a), sh.place, buf);
        g.set = o.map(k => o.filter(i => P[i].d <= P[k].d && P[i].d > P[k].d - K.pack))
            .reduce((best, pack) => pack.length > best.length ? pack : best);
    }
    return segs;
}
// 이 사건 화면에서 지금까지 솔방울에 맞은 일(마지막 것, 없으면 undefined) — 맞은 뒤로는 던진 쪽을 놓아 주고 맞은 동물만 담는다(던진 쪽이 달려가 버려 맞은 동물이 멀어진다)
function hitOf(S, rd, sh) { const q = S.ev.filter(q => sh.tl.events[q].k === 'hitItem' && sh.pl.evDisp[q] <= rd).pop(); return sh.tl.events[q]; }
// 사건 화면 안에서 지금 담을 동물: 가장 최근 사건(지난 지 hold 초 안)과 lead 초 안에 올 사건들의 동물 — 더 앞선 사건은 놓아 준다(틈이면 다음 사건)
function shotWho(S, rd, SH, TM) {
    const hit = hitOf(S, rd, SH), w = [], add = x => { for (const i of x.who) if (w.indexOf(i) < 0 && !(hit && x.D <= rd && i === hit.i && x.who.includes(hit.j))) w.push(i); if (x.r) w.rock = true; };
    let cur = null;
    for (const x of S.seq) if (x.D <= rd && rd <= x.D + x.h) cur = x;
    if (cur) add(cur);
    // 바위에 누가 맞은 뒤로는 이 화면이 끝날 때까지 틀에서 바위를 빼고 맞은 동물 쪽으로 다가간다(다음 동물도 바위 곁에서 맞으니 바위는 어차피 보인다)
    const near = S.ev.some(q => SH.tl.events[q].k === 'knock' && SH.pl.evDisp[q] <= rd);
    for (const x of S.seq) if (x.D > rd && x.D - (near ? K.nearLead : TM.DIR.lead) <= rd) add(x);
    if (!w.length) add(S.seq.find(x => x.D > rd) || S.seq[S.seq.length - 1]);
    if (!w.length) w.push(...S.who);   // 바위만 있는 사건: 아직 멀거나 나오기 전이라 맞을 동물도 같이 담는다
    if (near) w.rock = false;
    return w;
}

function subjects(sh, seg, t, rd, event, order, pos, mine, timing) {
    if (event) return event.j != null && event.j !== event.i ? [event.i, event.j] : [event.i];
    const watch = seg && (seg.S || seg.tgt);
    let who;
    if (seg && seg.S) who = shotWho(seg.S, rd, sh, timing);
    else if (seg && seg.tgt) {
        const slot = sh.target - 1;
        who = order.slice(Math.max(0, slot-1), slot+2).filter(i => sh.tl.finT[i] > t*1000);
        if (!who.length) who = [order[slot]];
    } else {
        const pack = seg ? seg.set : order;
        const ds = pack.map(i => pos[i].d).sort((a,b) => a-b);
        who = pack.filter(i => pos[i].d > ds[ds.length >> 1] - K.pack);
    }
    // 아무도 맞지 않는 바위는 사건에 주자 번호가 없다. 결승 순위 다툼 그룹을 계속 담는다.
    if (!who.length) who.push(order[sh.target-1]);
    if (mine >= 0 && !who.includes(mine) && sh.tl.finT[mine] > t*1000) {
        if (who.some(i => Math.abs(pos[i].d - pos[mine].d) < K.mine)) who.push(mine);
        else if (!watch) who = order.filter(i => Math.abs(pos[i].d - pos[mine].d) < K.pack);
    }
    return who;
}

// cam.lookAt 에서 roll=0일 때의 화면 가로축·세로축으로 투영한다.
// 모든 점의 가로·세로 투영이 순위표·자막을 제외한 영역에 들어가는 최소 거리.
function fit(p, course, rail, points) {
    const {tx,tz,x,z} = course.path(rail.start+p.d, p.lane);
    const fx = tx*rail.c + tz*rail.s, fz = tz*rail.c - tx*rail.s;
    let dist = K.near;
    for (const pt of points) {
        const dx=pt.x-x, dz=pt.z-z, u=dx*fx+dz*fz;
        for (const h of [0, pt.h]) {
            const y = h-K.aim, depth = u*rail.cp+y*rail.sp;
            dist = Math.max(dist, depth + Math.max(
                (Math.abs(dx*fz-dz*fx)+K.margin)/rail.halfX,
                (Math.abs(y*rail.cp-u*rail.sp)+K.margin)/rail.halfY
            ));
        }
    }
    return Math.min(p.active ? K.split : K.far,dist);
}

// 세로 화면은 두 주자 사이의 실제 거리보다 화면 양끝의 여백을 맞춘다.
// 같은 방향을 보며 시선 중심을 레인 방향으로만 옮긴다. 가까운 쪽이 더 크게 보이는 원근도 반영한다.
function centerAcross(p, course, rail, points) {
    const {tx,tz,x,z} = course.path(rail.start+p.d,p.lane);
    const fx = tx*rail.c+tz*rail.s, fz = tz*rail.c-tx*rail.s;
    let lo = Infinity, hi = -Infinity;
    for (const pt of points) {
        const dx=pt.x-x, dz=pt.z-z, side=dx*fz-dz*fx;
        const depth=(dx*fx+dz*fz)*rail.cp*rail.halfX;
        lo = Math.min(lo,side-depth); hi = Math.max(hi,side+depth);
    }
    p.lane -= clamp((lo+hi)/(2*rail.c),-K.pan,K.pan);
}

export function makeRaceRail(course, timing, sh, aspect, clear, mine, calm) {
    const {tl,pl} = sh, events = tl.events.filter(e => e.k === 'festival');
    // 정사각형 창도 좌우 공간을 확보한다. 창 크기가 일정하면 경주 내내 화각을 고정한다.
    const wide = clamp((aspect-K.phone)/(K.desktop-K.phone),0,1);
    const tall = aspect<K.compact, angle = (K.tall + (K.angle-K.tall)*wide)*deg;
    const minTan = K.minX/(aspect*(1-clear[0]));
    const baseFov = K.tallFov + (K.fov-K.tallFov)*wide;
    const fov = clamp(2*Math.atan(minTan)/deg,baseFov,K.maxFov), tan = Math.tan(fov*deg/2);
    const samples = [], points = [], widths = new Map(), buf = {}, pos = [];
    const rail = {samples, start:sh.start, fov, s:Math.sin(angle), c:Math.cos(angle),
        cp:Math.cos(K.pitch*deg),sp:Math.sin(K.pitch*deg),
        halfX:tan*aspect*(1-clear[0])*K.space, halfY:tan*(1-clear[1])*K.space};
    let seg, next=0;
    for (let k=0; k<=Math.ceil(pl.raceS/K.step); ++k) {
        const rd = k*K.step, t = timing.raceAt(pl, rd), ms = t*1000;
        while (next < pl.segs.length && pl.segs[next].a <= rd) seg = pl.segs[next++];
        for (let i=0; i<sh.N; ++i) pos[i] = timing.posAt(tl,i,t,pos[i]);
        const order = timing.orderAt(tl,t,sh.place,buf);
        const event = events.find(e => ms>=e.t-K.leadMs && ms<=e.t+e.dur+K.holdMs);
        const active = event && ms>=event.t+event.hit-K.approach && ms<=event.t+event.hit+event.span+K.release;
        const who = subjects(sh,seg,t,rd,event,order,pos,mine,timing);
        const pts = [], ds = [], lanes = [];
        const include = (d,lane,h) => {
            ds.push(d); lanes.push(lane);
            const p = course.path(sh.start+d,lane);
            pts.push({x:p.x,z:p.z,h});
        };
        for (const i of who) {
            const r = pos[i];
            include(r.d,r.lane,event ? K.propTop : Math.max(K.top,r.y+K.top));
        }
        if (!event && who.rock) {
            const b = sh.rocks.find(b => b.d === seg.S.rock);
            if (b && t >= b.t0-K.rockLead) {
                const lane=b.y+b.vy*Math.max(0,t-b.t0);
                if (lane >= -1 && lane <= course.trackW(sh.NL)) include(b.d,lane,2*b.r);
            }
        }
        // 도약·낙하를 쫓아 위아래로 움직이지 않는다. 사건은 머리 위 자리를 처음부터 남긴다.
        samples.push({d:(Math.min(...ds)+Math.max(...ds))/2,lane:(Math.min(...lanes)+Math.max(...lanes))/2,
            active,who,event,shot:event || seg && seg.S ? 'ev' : seg ? 'run' : 'high'});
        points.push(pts);
    }
    const radius = calm ? K.calmRadius : K.radius;
    followAction(samples,'d',0,K.speed,tall ? K.tallFront : K.front);
    smooth(samples,'d',radius,0,K.speed);
    if (tall) for (let i=0; i<samples.length; ++i) {
        if (samples[i].event) centerAcross(samples[i],course,rail,points[i]);
    }
    followAction(samples,'lane',-K.lateral,K.lateral,0.5);
    smooth(samples,'lane',radius,-K.lateral,K.lateral);
    for (let i=0; i<samples.length; ++i) {
        const p=samples[i];
        p.dist=fit(p,course,rail,points[i]);
        if (p.event) widths.set(p.event,Math.max(widths.get(p.event)||0,p.dist));
    }
    // 사건 동안은 제일 넓은 틀 한 번만. 미리 천천히 빠지고, 여운이 지난 뒤에만 좁힌다.
    let widest=0;
    const step=K.step*K.zoom;
    for (let i=0; i<samples.length; ++i) {
        const p=samples[i];
        p.dist=Math.max(widths.get(p.event)||p.dist, i ? samples[i-1].dist-step : 0);
        widest=Math.max(widest,p.dist);
    }
    for (let i=samples.length-2; i>=0; --i) samples[i].dist=Math.max(samples[i].dist,samples[i+1].dist-step);
    if (calm) for (const p of samples) p.dist=widest;
    else smooth(samples,'dist',Math.round(K.hold/K.step),-K.zoom,K.zoom);
    return rail;
}

export function railAt(course, rail, rd) {
    const s=rail.samples, x=clamp(rd/K.step,0,s.length-1), k=Math.floor(x), a=s[k], b=s[k+1]||a;
    const mix = key => a[key]+(b[key]-a[key])*(x-k);
    const d=mix('d'), lane=mix('lane'), dist=mix('dist'), target=course.path(rail.start+d,lane);
    const fx=target.tx*rail.c+target.tz*rail.s, fz=target.tz*rail.c-target.tx*rail.s;
    return {d,lane,dist,x:target.x,z:target.z,y:K.aim,dx:fx*dist*rail.cp,dy:dist*rail.sp,dz:fz*dist*rail.cp,
        shot:a.shot,who:a.who,event:a.event,fov:rail.fov};
}
