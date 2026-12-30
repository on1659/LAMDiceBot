// Node 22+ · npm install --prefix AutoTest --no-save --package-lock=false three@0.187.0
import assert from 'node:assert/strict';
import * as T from 'three';
import course from '../js/derby-course.js';
import { makeFinishFX } from '../js/derby-finish-fx.js';

const DIRT = .06, FRAME = 1/60;
for (const lanes of [6, 12]) {
    const scene = new T.Scene(), tw = course.trackW(lanes), lane = tw/2-1.2;
    const fx = makeFinishFX(T, scene, course, lanes, DIRT, {at:6, lane});
    const root = scene.getObjectByName('derby-finish-fx');
    const paper = root.getObjectByName('finish-streamers');
    const resources = new Map();
    root.traverse(m => {
        if (!m.isMesh) return;
        for (const resource of [m.geometry,m.material]) {
            if (resources.has(resource)) continue;
            resources.set(resource,0);
            resource.addEventListener('dispose',()=>resources.set(resource, resources.get(resource)+1));
        }
    });
    assert.equal(resources.size,4);
    const samples = () => {
        const g = paper.geometry, n = g.drawRange.count;
        return ['position','color'].map(k=>g.attributes[k].array.slice(0,n*3));
    };
    const draws = () => { let n=0; root.traverseVisible(m=>{if (m.isMesh) n++;}); return n; };
    for (const podium of [false,true]) {
        fx.tick(-FRAME,false,podium);
        assert.equal(draws(),0);
        fx.tick(.65,false,podium);
        assert.equal(draws(),3);
        const first = samples();
        assert(first[0].length > 0);
        const finish = course.path(course.FIN,tw);
        const stage = course.path(course.FIN+6,lane);
        const v = new T.Vector3(), g = paper.geometry;
        for(let t=0;t<=2.2;t+=FRAME) {
            fx.tick(t,false,podium);
            if(!root.visible) continue;
            root.updateMatrixWorld(true);
            const n=g.drawRange.count;
            assert(n%3===0 && n<=g.attributes.position.count);
            for (let i=0;i<n;i++) {
                v.fromBufferAttribute(g.attributes.position,i).applyMatrix4(paper.matrixWorld);
                assert(Number.isFinite(v.x+v.y+v.z) && v.y>=DIRT);
                if (podium) assert(v.x < stage.x-2.5);
                else assert(v.z > finish.z+.1);
            }
        }
        assert.equal(draws(),0);
        fx.tick(.65,false,podium);
        assert.deepEqual(samples(),first);
        fx.tick(.3,true,podium);
        const calm = samples();
        assert.equal(draws(),1);
        fx.tick(.95,true,podium);
        assert.deepEqual(samples(),calm);
        assert(calm[0].length < first[0].length);
        fx.tick(1.3,true,podium);
        assert.equal(draws(),0);
    }
    fx.dispose();
    fx.dispose();
    fx.tick(.6);
    assert.equal(scene.children.length,0);
    assert([...resources.values()].every(n=>n===1));
}
console.log('derby finish FX OK — outer rail, podium, seek, reduced motion, disposal');
