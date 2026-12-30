import { kit, paint as p } from './kit.js';
import { toys } from './shot.js';

export function build(T) {
    const k = kit(T);
    const { part, egg, box, ring, cyl, finish } = k;
    const mirror = part('mirror'), glint = part('glint',null,0,0,0,true);
    cyl(mirror,p.gold,0,.7,0,.656,.656,.137,28).rotation.x = Math.PI/2;
    ring(mirror,p.violet,0,.70,0,.621,.079);
    for (const s of [-1,1]) {
        cyl(mirror,p.sky,0,.7,.076*s,.539,.539,.036,28).rotation.x = Math.PI/2;
        ring(mirror,p.ivory,0,.7,.095*s,.528,.031);
        for (const j of [-1,1]) {
            box(mirror,0xe9ffff,.103*j,.7,s*.104,j>0 ? .073 : .145,.84,.017).rotation.z = -.53;
        }
    }
    for (let i=0;i<8;i++) {
        const a = i*Math.PI/4;
        egg(mirror,p.gold,.626*Math.sin(a),.7+.626*Math.cos(a),.073,.061,.061,.044);
    }
    ring(glint,p.sky,0,.48,0,.255,.035);
    for (let j=0;j<4;j++) {
        const ray = egg(glint,p.ivory,0,.48,0,.041,j%2 ? .314 : .48,.047);
        ray.rotation.z = j*Math.PI/4;
    }
    return finish({...toys(k),mirror,glint});
}
