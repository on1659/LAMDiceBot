import { kit, paint as p } from './kit.js';

export function build(T) {
    const { part, egg, cyl, box, shape, finish } = kit(T);
    const peel = part('peel'), bunch = part('bunch'), cone = part('cone'), cocoa = 0x642e29;
    for (let i=0;i<4;i++) {
        const a = i*Math.PI/2+.24, x = Math.sin(a), z = Math.cos(a);
        egg(peel,p.gold,.255*x,.06,.255*z,.1,.06,.269).rotation.y = a;
        egg(peel,p.ivory,.272*x,.101,.272*z,.069,.022,.216).rotation.y = a;
        egg(peel,cocoa,.499*x,.07,.499*z,.031,.027,.042).rotation.y = a;
    }
    cyl(peel,p.yellow,0,.182,0,.067,.159,.299,8).rotation.z = -.24;
    cyl(peel,cocoa,.046,.338,0,.066,.071,.071,8).rotation.z = -.24;
    // 송이는 휘어진 노란 과육 세 개와 초록 꼭지를 공유한다.
    for (const j of [-1,0,1]) {
        const x=j*.129, y=.364+Math.abs(j)*.033;
        const arc = new T.TorusGeometry(.279,.085,8,14,Math.PI*.95);
        shape(bunch,j?p.gold:p.yellow,arc,x,y,0).rotation.set(0,Math.PI/2,Math.PI*1.025);
        egg(bunch,cocoa,x,y-.022,.279,.048,.056,.039);
    }
    cyl(bunch,0x559447,0,.436,-.252,.073,.143,.225,8).rotation.x = -.26;
    box(cone,p.ink,0,.048,0,.604,.096,.604,.037);
    cyl(cone,p.orange,0,.359,0,.069,.251,.604,16);
    cyl(cone,p.ivory,0,.389,0,.143,.171,.094,16);
    cyl(cone,p.ivory,0,.548,0,.102,.119,.058,16);
    cyl(cone,cocoa,0,.661,0,.043,.043,.006,12);
    return finish({peel,bunch,cone});
}
