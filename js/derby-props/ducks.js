import { kit, paint as p } from './kit.js';

export function build(T) {
    const { part, egg, box, ring, cyl, finish } = kit(T);
    function bird(big) {
        const model = part(big ? 'mama' : 'baby');
        const root = big ? part('body',model) : model;
        const down = big ? 0xfff9ec : p.gold, feather = big ? 0xffffff : p.yellow;
        if (big) root.scale.setScalar(1.54);
        egg(root, down, 0,.242,-.06, .196,.182,.252);
        egg(root, feather, 0,.307,-.283, .072,.055,.092).rotation.x = .57;
        const head = part('head', root, 0,big ? .464 : .438,.088);
        egg(head, down, 0,0,0, .214,.203,.208);
        egg(head, feather, 0,.199,-.049, .038,.031,.074).rotation.x = .56;
        egg(head, feather, .01,.193,.013, .033,.028,.049).rotation.x = .9;
        egg(head, p.orange, 0,-.061,.224, .092,.032,.084);
        egg(head, 0x8e351f, 0,-.049,.23, .099,.021,.082);
        egg(head, 0xff9220, 0,-.032,.228, .106,.031,.092);
        for (const s of [-1,1]) {
            const side = s < 0 ? 'L' : 'R';
            egg(head, p.ink, .143*s,.018,.149, .033,.054,.033);
            egg(head, 0xffffff, .154*s,.039,.171, .014,.014,.011);
            egg(head, 0xff8b79, .175*s,-.051,.099, .015,.023,.042).rotation.y = -.48*s;
            egg(head, 0xb7491a, .037*s,-.004,.245, .006,.004,.01);
            const wing = part('wing' + side, root, s*.149,.294,-.031);
            egg(wing, feather, .041*s,-.038,-.067, .046,.085,.148).rotation.x = .22;
            egg(wing, feather, .038*s,-.064,-.148, .031,.037,.076);
            const foot = part('foot' + side, root, .084*s,.153,-.022);
            cyl(foot, p.orange, 0,-.075,0, .025,.02,.119,10);
            egg(foot, p.orange, 0,-.127,.038, .061,.026,.081);
            for (const j of [-1,1]) egg(foot,p.orange,.042*j,-.127,.057,.025,.022,.053).rotation.y = j*.33;
        }
        if (big) {
            ring(root, p.red, 0,.333,.043,.169,.036).rotation.x = Math.PI/2;
            egg(root, p.red, -.151,.347,-.082, .047,.044,.053);
            for (const a of [.56,.09]) {
                box(root, p.red, -.162,.35+.11*Math.sin(a),-.19,.04,.057,.218,.016).rotation.x = a;
                box(root, p.yellow, -.162,.35+.18*Math.sin(a),-.19-.07*Math.cos(a),.042,.059,.027).rotation.x = a;
            }
        }
        return model;
    }
    const sign = part('sign');
    cyl(sign,p.ink,0,.035,0,.18,.22,.07);
    cyl(sign,p.ivory,0,.41,0,.041,.041,.76);
    box(sign,p.ink,0,.93,0,.57,.57,.083,.05).rotation.z = Math.PI/4;
    box(sign,p.yellow,0,.93,0,.49,.49,.093,.036).rotation.z = Math.PI/4;
    for (const s of [-1,1]) {
        egg(sign,p.ink,0,.89,s*.048,.155,.075,.02);
        egg(sign,p.ink,.079,.993,s*.048,.071,.071,.02);
        egg(sign,p.orange,.156,.983,s*.048,.052,.023,.015);
    }
    return finish({mama: bird(true), baby: bird(false), sign});
}
