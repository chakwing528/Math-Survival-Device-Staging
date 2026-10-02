// Cached GLB resources outlive a Game. Object3D/SkeletonUtils clones share their
// geometry and texture objects; releasing an instance must not invalidate them.
const cachedResources = new WeakSet();
const disposedResources = new WeakSet();

function collectTextures(value, textures, visited = new WeakSet()) {
    if (!value || typeof value !== 'object') return;
    if (value.isTexture) {
        textures.add(value);
        return;
    }
    if (visited.has(value)) return;
    visited.add(value);
    if (Array.isArray(value)) {
        value.forEach(item => collectTextures(item, textures, visited));
    } else if (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null) {
        Object.values(value).forEach(item => collectTextures(item, textures, visited));
    }
}

function collectObjectResources(root) {
    const resources = {
        geometries: new Set(), materials: new Set(), textures: new Set(), skeletons: new Set(), instances: new Set()
    };
    if (!root?.traverse) return resources;
    root.traverse(object => {
        // Three.js Sprite.geometry is a global singleton, not instance-owned.
        if (object.geometry && !object.isSprite) resources.geometries.add(object.geometry);
        if (object.isInstancedMesh) resources.instances.add(object);
        if (object.skeleton) resources.skeletons.add(object.skeleton);
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.filter(Boolean).forEach(material => resources.materials.add(material));
        if (object.background?.isTexture) resources.textures.add(object.background);
        if (object.environment?.isTexture) resources.textures.add(object.environment);
    });
    resources.materials.forEach(material => {
        // Includes map/normalMap/roughnessMap/etc., texture arrays, and nested
        // ShaderMaterial uniforms, without walking arbitrary Three.js objects.
        Object.entries(material).forEach(([key, value]) => {
            if (key !== 'userData') collectTextures(value, resources.textures);
        });
    });
    resources.skeletons.forEach(skeleton => {
        if (skeleton.boneTexture) resources.textures.add(skeleton.boneTexture);
    });
    return resources;
}

/** Protect a fully loaded cached GLB before exposing any of its clones. */
export function registerCachedAsset(root) {
    const resources = collectObjectResources(root);
    Object.values(resources).forEach(items => items.forEach(item => cachedResources.add(item)));
    return root;
}

function disposeResource(resource) {
    if (!resource || cachedResources.has(resource) || disposedResources.has(resource)) return;
    // Mark first: dispose event listeners may recursively release another root.
    disposedResources.add(resource);
    resource.dispose?.();
}

/**
 * Release resources owned by a removed object/scene, not resources in ASSETS.
 * Safe for shared references and repeated calls. Does not detach the object,
 * clear its children, stop animation mixers, or dispose the WebGL renderer.
 */
export function disposeObjectResources(root) {
    const resources = collectObjectResources(root);
    resources.skeletons.forEach(skeleton => {
        // Discover lazily allocated cached textures before releasing any owned
        // skeleton, regardless of traversal order or duplicate references.
        if (cachedResources.has(skeleton) && skeleton.boneTexture) {
            cachedResources.add(skeleton.boneTexture);
        }
    });
    resources.skeletons.forEach(skeleton => {
        if (cachedResources.has(skeleton)) return;
        if (disposedResources.has(skeleton)) return;
        disposedResources.add(skeleton);
        const texture = skeleton.boneTexture;
        if (texture && (cachedResources.has(texture) || disposedResources.has(texture))) {
            // Skeleton.dispose() otherwise unconditionally disposes its texture.
            skeleton.boneTexture = null;
        } else if (texture) {
            disposedResources.add(texture);
        }
        skeleton.dispose?.();
    });
    resources.textures.forEach(disposeResource);
    resources.materials.forEach(disposeResource);
    resources.geometries.forEach(disposeResource);
    // InstancedMesh.dispose releases its instanceMatrix/instanceColor buffers;
    // disposing only the shared BufferGeometry does not release those buffers.
    resources.instances.forEach(disposeResource);
}
