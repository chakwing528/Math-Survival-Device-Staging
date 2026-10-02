import * as THREE from 'three';

const AXES = ['x', 'y', 'z'];

function positionBuffer(geometry) {
    const position = geometry?.attributes.position;
    return position?.isInterleavedBufferAttribute ? position.data : position;
}

function captureNode(object) {
    const position = object.position, quaternion = object.quaternion, scale = object.scale;
    const buffer = positionBuffer(object.geometry);
    return {
        object, parent: object.parent, children: [...object.children],
        auto: object.matrixAutoUpdate, matrix: object.matrix.elements.slice(),
        worldAuto: object.matrixWorldAutoUpdate, world: object.matrixWorld.elements.slice(),
        transform: [position.x, position.y, position.z, quaternion.x, quaternion.y, quaternion.z, quaternion.w, scale.x, scale.y, scale.z],
        geometry: object.geometry, positionAttribute: object.geometry?.attributes.position,
        buffer, bufferVersion: buffer?.version, bufferArray: buffer?.array,
        raycast: object.raycast, morph: object.morphTargetInfluences?.length || 0
    };
}

function matchesNode(saved) {
    const object = saved.object;
    if (object.parent !== saved.parent || object.children.length !== saved.children.length ||
        object.matrixAutoUpdate !== saved.auto || object.matrixWorldAutoUpdate !== saved.worldAuto ||
        object.geometry !== saved.geometry || object.raycast !== saved.raycast ||
        (object.morphTargetInfluences?.length || 0) !== saved.morph) return false;
    if (object.isSkinnedMesh || object.isInstancedMesh || object.isSprite || object.isLine || object.isPoints) return false;
    for (const key in object.geometry?.morphAttributes) if (object.geometry.morphAttributes[key].length) return false;
    if (!saved.worldAuto && !object.matrixWorld.elements.every((value, index) => value === saved.world[index])) return false;
    for (let i = 0; i < saved.children.length; i++) if (object.children[i] !== saved.children[i]) return false;
    const buffer = positionBuffer(object.geometry);
    if (object.geometry?.attributes.position !== saved.positionAttribute || buffer !== saved.buffer ||
        buffer?.version !== saved.bufferVersion || buffer?.array !== saved.bufferArray) return false;
    if (saved.auto) {
        const p = object.position, q = object.quaternion, s = object.scale, t = saved.transform;
        return p.x === t[0] && p.y === t[1] && p.z === t[2] && q.x === t[3] && q.y === t[4] &&
            q.z === t[5] && q.w === t[6] && s.x === t[7] && s.y === t[8] && s.z === t[9];
    }
    return object.matrix.elements.every((value, index) => value === saved.matrix[index]);
}

function canBound(object) {
    if (object.isSprite || object.isSkinnedMesh || object.isInstancedMesh || object.isLine || object.isPoints ||
        object.morphTargetInfluences?.length) return false;
    if (object.isMesh) {
        return object.raycast === THREE.Mesh.prototype.raycast && object.geometry?.isBufferGeometry &&
            object.geometry.attributes.position && !Object.values(object.geometry.morphAttributes).some(values => values.length);
    }
    return object.raycast === THREE.Object3D.prototype.raycast;
}

function validRaycaster(raycaster) {
    const ray = raycaster?.ray;
    return ray && AXES.every(axis => Number.isFinite(ray.origin[axis]) && Number.isFinite(ray.direction[axis])) &&
        Math.abs(ray.direction.lengthSq() - 1) < 1e-6 && Number.isFinite(raycaster.near) &&
        (Number.isFinite(raycaster.far) || raycaster.far === Infinity);
}

// Slab intersection includes origins inside bounds, exactly parallel axes and
// near/far limits. It never changes the actual Three.js narrow-phase raycast.
export function rayIntersectsBounds(raycaster, bounds) {
    if (!validRaycaster(raycaster)) return true;
    let enter = Math.max(0, raycaster.near);
    let exit = raycaster.far;
    if (exit < enter || bounds.isEmpty()) return false;
    const { origin, direction } = raycaster.ray;
    for (const axis of AXES) {
        const start = origin[axis], delta = direction[axis];
        if (delta === 0) {
            if (start < bounds.min[axis] || start > bounds.max[axis]) return false;
            continue;
        }
        const t1 = (bounds.min[axis] - start) / delta;
        const t2 = (bounds.max[axis] - start) / delta;
        enter = Math.max(enter, Math.min(t1, t2));
        exit = Math.min(exit, Math.max(t1, t2));
        if (exit < enter) return false;
    }
    return true;
}

/** Conservative candidate filtering for explicitly classified STATIC roots.
 * The caller still invokes raycaster.intersectObjects(filtered, true, hits).
 * Never filter enemies, sprites, skinned/morph props or custom raycast objects.
 * Unknown/new group children always pass. Original child order and invisible
 * source meshes are retained; visibility is not a Three.js raycast filter.
 */
export class StaticRaycastIndex {
    constructor(staticRoots = []) {
        this.staticRoots = new WeakSet();
        this.cache = new WeakMap();
        this.geometryVersions = new WeakMap();
        this.queries = 0;
        this.last = { inputRoots: 0, outputRoots: 0, culledRoots: 0, boundTests: 0, cacheHits: 0, rebuiltBounds: 0, bypassedRoots: 0 };
        this.addStaticRoots(staticRoots);
    }

    addStaticRoots(roots) {
        for (const root of roots) if (root?.isObject3D) this.staticRoots.add(root);
    }

    _build(root, group) {
        const record = { safe: true, nodes: [], parentMatrix: group.matrixWorld.elements.slice(), bounds: new THREE.Box3() };
        root.traverse(object => { if (!canBound(object)) record.safe = false; });
        if (!record.safe) return record;
        root.updateWorldMatrix(true, true);
        const temporary = new THREE.Box3();
        try {
            root.traverse(object => {
                record.nodes.push(captureNode(object));
                if (!object.isMesh) return;
                const geometry = object.geometry;
                const buffer = positionBuffer(geometry);
                const previous = this.geometryVersions.get(geometry);
                if (!geometry.boundingBox || !previous || previous.buffer !== buffer ||
                    previous.version !== buffer.version || previous.array !== buffer.array) {
                    geometry.computeBoundingBox();
                    this.geometryVersions.set(geometry, { buffer, version: buffer.version, array: buffer.array });
                }
                temporary.copy(geometry.boundingBox).applyMatrix4(object.matrixWorld);
                record.bounds.union(temporary);
            });
            // Tiny conservative padding prevents floating-point differences
            // in world/local-space narrow-phase transforms from missing edges.
            record.bounds.expandByScalar(1e-5);
            if (!AXES.every(axis => Number.isFinite(record.bounds.min[axis]) && Number.isFinite(record.bounds.max[axis]))) record.safe = false;
        } catch {
            record.safe = false;
        }
        return record;
    }

    filterTargets(raycaster, group, output = []) {
        output.length = 0;
        const stats = this.last;
        for (const key of Object.keys(stats)) stats[key] = 0;
        this.queries++;
        if (!group?.isObject3D) return output;
        group.updateWorldMatrix(true, false);
        const rayIsValid = validRaycaster(raycaster);
        for (const root of group.children) {
            stats.inputRoots++;
            if (!rayIsValid || !this.staticRoots.has(root)) {
                output.push(root); stats.bypassedRoots++;
                continue;
            }
            let record = this.cache.get(root);
            if (record?.safe && (!record.parentMatrix.every((value, index) => value === group.matrixWorld.elements[index]) ||
                !record.nodes.every(matchesNode))) record = null;
            if (!record) {
                record = this._build(root, group);
                this.cache.set(root, record);
                stats.rebuiltBounds++;
            } else stats.cacheHits++;
            if (!record.safe) {
                output.push(root); stats.bypassedRoots++;
                continue;
            }
            stats.boundTests++;
            if (rayIntersectsBounds(raycaster, record.bounds)) output.push(root);
            else stats.culledRoots++;
        }
        stats.outputRoots = output.length;
        return output;
    }

    getSnapshot() { return { queries: this.queries, ...this.last }; }

    dispose() {
        this.staticRoots = new WeakSet();
        this.cache = new WeakMap();
        this.geometryVersions = new WeakMap();
    }
}
