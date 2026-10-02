import * as THREE from 'three';

const noRaycast = () => {};
const defaultCallbacks = ['onBeforeRender', 'onAfterRender', 'onBeforeShadow', 'onAfterShadow'];

function visibleInScene(object, scene) {
    for (let ancestor = object; ancestor; ancestor = ancestor.parent) {
        if (!ancestor.visible || (ancestor.isGroup && ancestor.renderOrder !== 0)) return false;
        if (ancestor === scene) return true;
    }
    return false;
}

function safeInstanceTransform(matrix) {
    const e = matrix.elements;
    if (!e.every(Number.isFinite) || matrix.determinant() <= 0) return false;
    const x = new THREE.Vector3(e[0], e[1], e[2]);
    const y = new THREE.Vector3(e[4], e[5], e[6]);
    const z = new THREE.Vector3(e[8], e[9], e[10]);
    const lengths = [x.length(), y.length(), z.length()];
    if (lengths.some(length => length < 1e-8)) return false;
    // r160 supports orthogonal nonuniform scale, but not sheared per-instance
    // normal matrices. Rotated children under nonuniform parents may shear.
    const tolerance = 1e-6;
    return Math.abs(x.dot(y)) <= tolerance * lengths[0] * lengths[1] &&
        Math.abs(x.dot(z)) <= tolerance * lengths[0] * lengths[2] &&
        Math.abs(y.dot(z)) <= tolerance * lengths[1] * lengths[2];
}

function compatibleMesh(mesh, scene) {
    const geometry = mesh.geometry;
    const material = mesh.material;
    return !mesh.isSkinnedMesh && !mesh.isInstancedMesh && mesh.children.length === 0 &&
        geometry?.isBufferGeometry && geometry.attributes.position && geometry.groups.length === 0 &&
        !Object.values(geometry.morphAttributes).some(attributes => attributes.length) &&
        !mesh.morphTargetInfluences?.length && material?.isMaterial && !Array.isArray(material) &&
        material.visible && material.depthTest && material.depthWrite &&
        !material.isShaderMaterial && !material.isRawShaderMaterial &&
        material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile &&
        !mesh.castShadow && !mesh.receiveShadow && mesh.renderOrder === 0 && mesh.layers.mask === 1 &&
        !mesh.customDepthMaterial && !mesh.customDistanceMaterial &&
        defaultCallbacks.every(name => mesh[name] === THREE.Object3D.prototype[name]) &&
        visibleInScene(mesh, scene);
}

/**
 * One-time batching for caller-selected, noninteractive, permanently static
 * roots only. Do not pass destructibles, characters, pickups or moving props.
 * Transparent leaves remain in their original graph for per-object sorting.
 *
 * Original meshes stay parented (only their visibility changes), so collision
 * and raycast traversal still see precisely the original object identities.
 * Added instances are direct scene children with raycast disabled.
 * `drawCallsSaved` is potential savings when all batch members are in view,
 * not an FPS claim or a camera-specific renderer measurement.
 */
export function batchStaticProps(roots, scene, { cellSize = 32 } = {}) {
    if (!Array.isArray(roots) || !scene?.isObject3D || !Number.isFinite(cellSize) || cellSize <= 0) {
        throw new TypeError('Static batching requires roots, a scene and a positive finite cellSize');
    }
    scene.updateWorldMatrix(true, true);
    const sceneInverse = scene.matrixWorld.clone().invert();
    const groups = new Map();
    const seen = new Set();
    const stats = {
        sourceMeshes: 0, eligibleMeshes: 0, batchedMeshes: 0, batchCount: 0,
        drawCallsSaved: 0, transparentSkipped: 0, unsupportedSkipped: 0, unbatchedMeshes: 0
    };
    const batches = [];
    const originals = [];
    const position = new THREE.Vector3();

    for (const root of roots) {
        if (!root?.isObject3D) continue;
        root.updateWorldMatrix(true, true);
        root.traverse(mesh => {
            if (!mesh.isMesh || seen.has(mesh)) return;
            seen.add(mesh);
            stats.sourceMeshes++;
            if (!Array.isArray(mesh.material) && (mesh.material?.transparent || mesh.material?.transmission > 0)) {
                stats.transparentSkipped++;
                return;
            }
            const matrix = new THREE.Matrix4().multiplyMatrices(sceneInverse, mesh.matrixWorld);
            if (!compatibleMesh(mesh, scene) || mesh.matrixWorld.determinant() <= 0 || !safeInstanceTransform(matrix)) {
                stats.unsupportedSkipped++;
                return;
            }
            stats.eligibleMeshes++;
            position.setFromMatrixPosition(mesh.matrixWorld);
            const cell = `${Math.floor(position.x / cellSize)},${Math.floor(position.y / cellSize)},${Math.floor(position.z / cellSize)}`;
            let materials = groups.get(mesh.geometry);
            if (!materials) groups.set(mesh.geometry, materials = new Map());
            let cells = materials.get(mesh.material);
            if (!cells) materials.set(mesh.material, cells = new Map());
            let members = cells.get(cell);
            if (!members) cells.set(cell, members = []);
            members.push({ mesh, matrix });
        });
    }

    for (const [geometry, materials] of groups) {
        for (const [material, cells] of materials) {
            for (const members of cells.values()) {
                if (members.length < 2) continue;
                const batch = new THREE.InstancedMesh(geometry, material, members.length);
                batch.name = 'static-cell-batch';
                batch.userData.staticBatch = true;
                batch.userData.sourceMeshCount = members.length;
                batch.matrixAutoUpdate = false;
                batch.raycast = noRaycast;
                for (let i = 0; i < members.length; i++) batch.setMatrixAt(i, members[i].matrix);
                batch.instanceMatrix.needsUpdate = true;
                // r160 InstancedMesh supplies independent aggregate bounds;
                // per-cell partitioning keeps frustum culling useful.
                batch.computeBoundingBox();
                batch.computeBoundingSphere();
                batch.frustumCulled = true;
                scene.add(batch);
                batch.updateWorldMatrix(true, false);
                batches.push(batch);
                for (const { mesh } of members) {
                    originals.push({ mesh, visible: mesh.visible });
                    mesh.visible = false;
                }
                stats.batchedMeshes += members.length;
                stats.batchCount++;
                stats.drawCallsSaved += members.length - 1;
            }
        }
    }
    stats.unbatchedMeshes = stats.sourceMeshes - stats.batchedMeshes;

    let disposed = false;
    return {
        batches,
        stats,
        dispose() {
            if (disposed) return;
            disposed = true;
            for (const batch of batches) {
                batch.removeFromParent();
                // InstancedMesh.dispose releases instance attributes through
                // renderer listeners, never the shared geometry or material.
                batch.dispose();
            }
            for (const { mesh, visible } of originals) mesh.visible = visible;
        }
    };
}
