// Node 22+ · npm install --prefix AutoTest --no-save --package-lock=false three@0.187.0
// 서버·브라우저·외부 파일 없이 실제 Three.js로 조립, 회전축, 크기 및 소품 간 독립성을 확인한다.
import assert from 'node:assert/strict';
import * as T from 'three';
import { KINDS } from '../socket/derby-events.js';

const PACKS = {
    ducks:'mama baby sign', seesaw:'base beam die', shot:'gun ball pop', meteor:'rock tail crater',
    cart:'cart wheel flame', ufo:'ship beam alien', magnet:'magnet bolt sparks', banana:'peel bunch cone',
    fake:'arch ribbon cup', giant:'mushroom crown shock', portal:'entry exit shards',
    reflect:'gun ball pop mirror glint', drone:'drone remote parcel', skate:'board ramp helmet'
};
const DUCK = 'head footL footR wingL wingR';
const JOINTS = {
    mama:DUCK, baby:DUCK, gun:'barrel', rock:'coreSpin', wheel:'hub', cart:'wheel0 wheel1 wheel2 looseWheel',
    drone:'rotor0 rotor1 rotor2 rotor3', board:'frontAxle rearAxle'
};
const FLOOR = { 'cart.flame':-.18, 'ufo.beam':-2, 'seesaw.beam':-.09 };
const FLOOR_TOLERANCE = .02;
const models = [], resources = new Set();
let count = 0, meshes = 0;
assert.deepEqual(Object.keys(PACKS).sort(), [...KINDS].sort());
for (const kind of KINDS) {
    const {build} = await import('../js/derby-props/' + kind + '.js');
    const pack = build(T);
    assert.deepEqual(Object.keys(pack).sort(), PACKS[kind].split(' ').sort(), kind);
    for (const [key, obj] of Object.entries(pack)) {
        const id = kind + '.' + key;
        assert(obj.isGroup && !obj.parent, id);
        assert.deepEqual(obj.position.toArray(), [0,0,0], id);
        assert.deepEqual(obj.scale.toArray(), [1,1,1], id);
        for (const name of JOINTS[key]?.split(' ') || []) {
            assert(obj.getObjectByName(name)?.isGroup, id + ' ' + name);
        }
        const bounds = new T.Box3().setFromObject(obj, true);
        assert(!bounds.isEmpty() && Math.abs(bounds.min.y - (FLOOR[id] ?? 0)) < FLOOR_TOLERANCE,
            id + ' min.y = ' + bounds.min.y);
        const bytes = [];
        obj.traverse(m => {
            if (!m.isMesh) return;
            ++meshes;
            const {geometry:g, material:mat} = m;
            assert(!resources.has(g) && !resources.has(mat), id + ' shares resources');
            resources.add(g);
            resources.add(mat);
            assert(mat.vertexColors && !mat.map, id);
            const n = g.attributes.position.count;
            assert(g.index.count % 3 === 0 && g.index.array.every(i => i < n), id);
            assert.equal(m.parent.children.filter(c => c.isMesh).length, 1, id + ' unbatched');
            for (const attr of ['position','normal','color']) {
                const a = g.attributes[attr];
                assert.equal(a.count, n, id);
                assert(a.array.every(Number.isFinite), id);
                bytes.push(Buffer.from(a.array.buffer));
            }
            bytes.push(Buffer.from(g.index.array.buffer));
        });
        const data = Buffer.concat(bytes);
        if (!models.some(model => model.equals(data))) models.push(data);
        count++;
    }
}
for (const resource of resources) resource.dispose();
assert(models.length > 40);
console.log('derby props OK', { packs:KINDS.length, props:count, distinct:models.length, meshes });
