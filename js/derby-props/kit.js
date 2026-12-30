// 주로의 작은 장난감들. +Z 전진, +Y 위, 단위 m. 한 관절의 모든 장식을 정점색 메시 하나로 굽는다.
// 모듈을 가져오는 것만으로는 지오메트리나 재질을 만들지 않는다. 캐시도 한 번의 build 안에서만 쓴다.
export const paint = {
    ink: 0x30233d, ivory: 0xfff5cf, red: 0xf13a27, orange: 0xff7517, gold: 0xffc524,
    yellow: 0xffe64d, teal: 0x008a82, mint: 0x52e1c3, blue: 0x167cee, sky: 0x72dcff,
    navy: 0x193980, violet: 0x843ddb, pink: 0xff498e, wood: 0xc86a35
};
const SIDES = 16, RING_SIDES = 24, ROUND = 3;

export function kit(T) {
    const batches = new Map(), cache = new Map();
    function part(name, parent, x = 0, y = 0, z = 0, unlit = false, opacity = 1) {
        const g = new T.Group();
        g.name = name;
        g.position.set(x, y, z);
        if (parent) parent.add(g);
        batches.set(g, { unlit, opacity, pieces: [] });
        return g;
    }
    function shape(g, color, geometry, x, y, z, w = 1, h = 1, d = 1) {
        const pose = new T.Object3D();
        pose.position.set(x, y, z);
        pose.scale.set(w, h, d);
        batches.get(g).pieces.push({ color, geometry, pose });
        return pose;
    }
    function reuse(key, create) {
        if (!cache.has(key)) cache.set(key, create());
        return cache.get(key);
    }
    function egg(g, c, x, y, z, w, h, d) {
        const geo = reuse('egg', () => new T.SphereGeometry(1, 12, 8));
        return shape(g, c, geo, x, y, z, w, h, d);
    }
    function cyl(g, c, x, y, z, top, bottom, h, n = SIDES) {
        const geo = reuse('c' + [top,bottom,n], () => new T.CylinderGeometry(top, bottom, 1, n));
        return shape(g, c, geo, x, y, z, 1, h, 1);
    }
    function ring(g, c, x, y, z, r, tube, n = RING_SIDES) {
        const geo = reuse('r' + [r,tube,n], () => new T.TorusGeometry(r, tube, 6, n));
        return shape(g, c, geo, x, y, z);
    }
    function box(g, c, x, y, z, w, h, d, bevel = 0) {
        if (!bevel) return shape(g, c, reuse('box', () => new T.BoxGeometry()), x, y, z, w, h, d);
        // 면 한 줄만 깎아 작은 화면에서도 모서리가 빛을 받는다.
        const geo = reuse('b' + [w,h,d,bevel], () => {
            const geom = new T.BoxGeometry(1,1,1,ROUND,ROUND,ROUND);
            const { position, normal } = geom.attributes;
            const v = new T.Vector3(), n = new T.Vector3(), size = new T.Vector3(w,h,d);
            const radius = Math.min(bevel, w*.49, h*.49, d*.49);
            for (let i = 0; i < position.count; ++i) {
                v.fromBufferAttribute(position, i);
                for (const axis of ['x','y','z']) {
                    n[axis] = Math.abs(v[axis]) > .4 ? Math.sign(v[axis]) : 0;
                    v[axis] = Math.sign(v[axis]) * (size[axis]*.5 - radius);
                }
                n.normalize();
                v.addScaledVector(n, radius);
                position.setXYZ(i, v.x, v.y, v.z);
                normal.setXYZ(i, n.x, n.y, n.z);
            }
            return geom;
        });
        return shape(g, c, geo, x, y, z);
    }
    function faces(g, c, xyz) {
        const geom = new T.BufferGeometry();
        geom.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
        geom.computeVertexNormals();
        return shape(g, c, geom, 0,0,0);
    }
    // 색·법선을 유지하고 인덱스를 이어 붙인다. 각 부품을 별도로 숨기거나 투명하게 해도 다른 부품에 영향이 없다.
    function finish(pack) {
        const v = new T.Vector3(), nm = new T.Matrix3(), rgb = new T.Color();
        for (const [pivot, { unlit, opacity, pieces }] of batches) {
            if (!pieces.length) continue;
            const pos = [], normals = [], colors = [], indices = [];
            for (const { color, geometry, pose } of pieces) {
                pose.updateMatrix();
                nm.getNormalMatrix(pose.matrix);
                rgb.setHex(color);
                const { position, normal } = geometry.attributes;
                const base = pos.length / 3;
                for (let i = 0; i < position.count; ++i) {
                    v.fromBufferAttribute(position, i).applyMatrix4(pose.matrix);
                    pos.push(v.x, v.y, v.z);
                    v.fromBufferAttribute(normal, i).applyNormalMatrix(nm);
                    normals.push(v.x, v.y, v.z);
                    colors.push(rgb.r, rgb.g, rgb.b);
                }
                if (geometry.index) for (const i of geometry.index.array) indices.push(base + i);
                else for (let i = 0; i < position.count; ++i) indices.push(base + i);
            }
            const geo = new T.BufferGeometry();
            geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
            geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
            geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
            geo.setIndex(indices);
            const Material = unlit ? T.MeshBasicMaterial : T.MeshLambertMaterial;
            const mesh = new T.Mesh(geo, new Material({ vertexColors: true, transparent: opacity < 1, opacity, depthWrite: opacity === 1 }));
            mesh.name = pivot.name + '-paint';
            mesh.castShadow = !unlit;
            pivot.add(mesh);
        }
        return pack;
    }
    return { part, shape, egg, cyl, box, ring, faces, finish };
}
