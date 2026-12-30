import { kit, paint as p } from './kit.js';

export function build(T) {
    const { part, box, cyl, faces, finish } = kit(T);
    const base = part('base'), beam = part('beam'), die = part('die');
    box(base, p.teal, 0,.065,0,1.66,.13,1.02,.062);
    cyl(base, p.gold, 0,.53,0,.081,.081,1.5).rotation.z = Math.PI/2;
    for (const s of [-1,1]) {
        const leg = cyl(base,p.red,.665*s,.32,0,.24,.52,.44,4);
        leg.scale.x = .27;
        cyl(base,p.gold,.755*s,.53,0,.195,.195,.12,20).rotation.z = Math.PI/2;
        cyl(base,p.navy,.82*s,.53,0,.139,.139,.017,20).rotation.z = Math.PI/2;
        box(base,p.ivory,.834*s,.53,0,.02,.158,.043).rotation.x = .67;
        box(beam,s<0?p.red:p.teal,0,0,1.24*s,1.116,.176,1.32,.056);
        box(beam,p.gold,0,0,.61*s,1.12,.18,.1,.024);
    }
    box(beam,p.wood,0,0,0,1.10,.17,3.8,.052);
    for (const [i,r] of [.46,.39,.30,.18].entries()) {
        cyl(beam,[p.gold,p.red,p.ivory,p.red][i],0,.091+.004*i,-1.24,r,r,.005,24);
    }
    for (const z of [.86,1.18,1.5]) for (const s of [-1,1]) {
        box(beam,z>1.4?p.ivory:p.gold,s*.164,.093,z,.464,.014,.147).rotation.y = s*.48;
    }
    box(die,p.ivory,0,.666,0,1.32,1.32,1.32,.16);
    // 마주 보는 면의 합은 7. 각 면의 안쪽 테두리가 돌 때도 눈을 도드라지게 한다.
    const planes = [
        (x,y,r) => [x,y,r], (x,y,r) => [x,-r,y], (x,y,r) => [r,y,-x],
        (x,y,r) => [-r,y,x], (x,y,r) => [x,r,-y], (x,y,r) => [-x,y,-r]
    ];
    planes.forEach((plane,i) => {
        const dot = (x,y) => {
            for (const rim of [true,false]) {
                const r = (i ? .112 : .243) + (rim ? .016 : 0), d = rim ? .662 : .666;
                const coords = [], at = k => plane(x+r*Math.cos(k*Math.PI/8),y+r*Math.sin(k*Math.PI/8),d);
                for (let k=0;k<16;k++) coords.push(...plane(x,y,d),...at(k),...at(k+1));
                faces(die, rim?0xcb9864:(i?p.ink:p.red), coords).position.y = .666;
            }
        };
        if (!(i%2)) dot(0,0);
        if (i>=1) { dot(-.32,-.32); dot(.32,.32); }
        if (i>=3) { dot(-.32,.32); dot(.32,-.32); }
        if (i===5) { dot(-.32,0); dot(.32,0); }
    });
    return finish({base,beam,die});
}
