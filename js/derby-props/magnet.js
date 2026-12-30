import { kit, paint as p } from './kit.js';

export function build(T) {
    const { part, shape, box, ring, finish } = kit(T);
    const magnet = part('magnet'), bolt = part('bolt'), sparks = part('sparks',null,0,0,0,true);
    const u = new T.TorusGeometry(.326,.154,8,20,Math.PI);
    shape(magnet,p.red,u,0,.16,-.152).rotation.x = -Math.PI/2;
    for (const s of [-1,1]) {
        box(magnet,p.red,.326*s,.16,.031,.31,.32,.386,.059);
        box(magnet,p.gold,.326*s,.16,.214,.324,.319,.078,.032);
        box(magnet,s<0?p.sky:p.ivory,.326*s,.16,.367,.309,.306,.246,.044);
        box(magnet,p.ink,.326*s,.316,.369,.159,.012,.039);
        if (s>0) box(magnet,p.ink,.326*s,.316,.369,.039,.012,.159);
    }
    // 너트의 구멍과 양쪽 육각 모서리
    ring(bolt,p.navy,0,.218,0,.174,.078,6);
    for (const s of [-1,1]) ring(bolt,0xb5dcef,0,.218,.047*s,.175,.059,6);
    for (const s of [-1,1]) {
        for (const [i,[x,y,a]] of [[.075,.458,.58],[.11,.274,-.89],[.162,.116,.49]].entries()) {
            box(sparks,i===1?p.ivory:p.yellow,s*(.16+x),y,0,.105,.227,.092,.025).rotation.z = -s*a;
        }
    }
    return finish({magnet,bolt,sparks});
}
