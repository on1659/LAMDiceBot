import { kit, paint as p } from './kit.js';

export function build(T) {
    const { part, cyl, ring, egg, box, finish } = kit(T);
    const mushroom = part('mushroom'), crown = part('crown'), shock = part('shock',null,0,0,0,true);
    // 보석버섯. 들뜬 주름과 모자 위의 새싹으로 키가 커질 것을 예고한다.
    cyl(mushroom,p.ivory,0,.206,0,.13,.209,.412,14);
    egg(mushroom,p.gold,0,.389,0,.417,.107,.417);
    egg(mushroom,p.violet,0,.469,0,.442,.247,.442);
    for (let i=0;i<8;i++) {
        const a = i*Math.PI/4;
        egg(mushroom,p.pink,.344*Math.sin(a),.572,.344*Math.cos(a),.066,.091,.059).rotation.y = a;
    }
    for (const s of [-1,1]) {
        egg(mushroom,p.mint,.092*s,.746,0,.129,.063,.059).rotation.z = .45*s;
        egg(mushroom,p.ink,.069*s,.196,.151,.023,.044,.02);
    }
    cyl(crown,p.gold,0,.087,0,.391,.341,.174,24);
    ring(crown,p.orange,0,.045,0,.347,.043).rotation.x = Math.PI/2;
    for (let i=0;i<8;i++) {
        const a = i*Math.PI/4, x=Math.sin(a), z=Math.cos(a), h=i%2 ? .16 : .25;
        cyl(crown,p.gold,.348*x,.158+h*.5,.348*z,.024,.139,h,4).rotation.y = a;
        egg(crown,i%2?p.mint:p.red,.349*x,.162+h,.349*z,.052,.052,.052);
        egg(crown,p.ivory,.374*x,.118,.374*z,.036,.036,.036);
    }
    ring(shock,p.yellow,0,.036,0,.78,.034,32).rotation.x = Math.PI/2;
    for (let i=0;i<12;i++) {
        const a=i*Math.PI/6;
        box(shock,i%2?p.orange:p.ivory,.927*Math.sin(a),.026,.927*Math.cos(a),.067,.052,.21,.022).rotation.y = a;
    }
    return finish({mushroom,crown,shock});
}
