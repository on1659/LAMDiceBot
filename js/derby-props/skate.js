import { kit, paint as p } from './kit.js';

export function build(T) {
    const { part, shape, box, egg, cyl, ring, finish } = kit(T);
    const board = part('board'), ramp = part('ramp'), helmet = part('helmet');
    box(board,p.red,0,.184,0,.682,.094,1.524,.045);
    box(board,p.navy,0,.231,0,.641,.038,1.488,.018);
    for (const s of [-1,1]) {
        const z = .502*s;
        box(board,p.gold,0,.231,.807*s,.672,.081,.298,.037).rotation.x = -.296*s;
        box(board,p.mint,0,.252,z,.601,.01,.094).rotation.y = .251;
        cyl(board,p.ink,0,.104,z,.041,.041,.774,10).rotation.z = Math.PI/2;
        const axle=part(s<0?'rearAxle':'frontAxle',board,0,.104,z);
        for (const x of [-1,1]) {
            cyl(axle,p.yellow,.366*x,0,0,.104,.104,.105).rotation.z = Math.PI/2;
            cyl(axle,p.pink,.418*x,0,0,.063,.063,.028).rotation.z = Math.PI/2;
            egg(axle,p.ivory,.433*x,.031,0,.016,.016,.016);
        }
    }
    const a = Math.atan2(.469,1.8);
    box(ramp,p.teal,0,.225,.823,1.267,.45,.125,.029);
    box(ramp,p.blue,0,.261,0,1.306,.048,1.861,.02).rotation.x = -a;
    for (const s of [-1,1]) {
        box(ramp,p.gold,.606*s,.274,0,.092,.066,1.86,.023).rotation.x = -a;
        for (const z of [-.516,-.066,.384]) {
            box(ramp,p.ivory,.179*s,.296+z*.261,z,.485,.014,.139).rotation.set(-a,.58*s,0);
        }
    }
    const shell = new T.SphereGeometry(1,20,8,0,Math.PI*2,0,Math.PI/2);
    shape(helmet,p.blue,shell,0,.047,0,.376,.356,.387);
    ring(helmet,p.ink,0,.036,0,.353,.036).rotation.x = Math.PI/2;
    egg(helmet,p.yellow,0,.093,.281,.354,.062,.244);
    shape(helmet,p.yellow,shell,0,.047,0,.087,.371,.396);
    for (const s of [-1,1]) ring(helmet,p.ivory,.346*s,.146,0,.094,.022,16).rotation.y = Math.PI/2;
    return finish({board,ramp,helmet});
}
