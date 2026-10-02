import * as THREE from 'three';

const TREE_KEYS = new Set(['pine1', 'pine2', 'twisted1', 'twisted2']);
const QUARTER_TURN = Math.PI / 2;
const VIEW_HYSTERESIS = Math.PI / 36;
const noRaycast = () => {};

export function selectSceneryView(angle, previous = null) {
    if (!Number.isFinite(angle)) return previous ?? 0;
    const normalized = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    if (Number.isInteger(previous) && previous >= 0 && previous < 4) {
        const delta = Math.atan2(Math.sin(normalized - previous * QUARTER_TURN), Math.cos(normalized - previous * QUARTER_TURN));
        if (Math.abs(delta) <= Math.PI / 4 + VIEW_HYSTERESIS) return previous;
    }
    return Math.round(normalized / QUARTER_TURN) % 4;
}

export function shouldUseSceneryProxy(distance, wasFar, farDistance = 58, nearDistance = 50) {
    if (!Number.isFinite(distance) || distance < 0) return wasFar;
    return wasFar ? distance > nearDistance : distance >= farDistance;
}

function isVisibleInScene(root, scene) {
    for (let object = root; object; object = object.parent) {
        if (!object.visible) return false;
        if (object === scene) return true;
    }
    return false;
}

function inspectRoot(root, scene) {
    if (!root?.isObject3D || !isVisibleInScene(root, scene)) return null;
    root.updateWorldMatrix(true, true);
    const scale = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const position = new THREE.Vector3();
    root.matrixWorld.decompose(position, quaternion, scale);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quaternion);
    if (root.matrixWorld.determinant() <= 0 || !Number.isFinite(scale.x) || scale.x <= 0 ||
        Math.abs(scale.x - scale.y) > scale.x * 1e-5 || Math.abs(scale.x - scale.z) > scale.x * 1e-5 ||
        up.distanceToSquared(new THREE.Vector3(0, 1, 0)) > 1e-8) return null;
    let valid = true;
    let meshCount = 0;
    let triangles = 0;
    root.traverse(object => {
        if (object.userData.destructible || object.userData.enemy || object.isSkinnedMesh || object.isInstancedMesh) valid = false;
        if (!object.isMesh) return;
        meshCount++;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        if (!object.visible || !object.geometry?.attributes.position || object.morphTargetInfluences?.length ||
            materials.some(material => !material?.visible || material.isShaderMaterial || material.transmission > 0)) valid = false;
        triangles += (object.geometry?.index?.count || object.geometry?.attributes.position?.count || 0) / 3;
    });
    if (!valid || !meshCount) return null;
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(quaternion);
    return { scale: scale.x, yaw: Math.atan2(forward.x, forward.z), triangles };
}

function rendererState(renderer) {
    return {
        target: renderer.getRenderTarget(), face: renderer.getActiveCubeFace(), mip: renderer.getActiveMipmapLevel(),
        viewport: renderer.getViewport(new THREE.Vector4()), scissor: renderer.getScissor(new THREE.Vector4()),
        scissorTest: renderer.getScissorTest(), clearColor: renderer.getClearColor(new THREE.Color()),
        clearAlpha: renderer.getClearAlpha(), autoClear: renderer.autoClear,
        xrEnabled: renderer.xr.enabled, shadowsEnabled: renderer.shadowMap.enabled
    };
}

function restoreRenderer(renderer, saved) {
    renderer.setRenderTarget(saved.target, saved.face, saved.mip);
    // Baking only changes the owned target's viewport/scissor, never the
    // renderer's logical viewport/scissor. Rebinding restores the previous
    // target's physical coordinates (or the canvas viewport with its DPR).
    renderer.setClearColor(saved.clearColor, saved.clearAlpha);
    renderer.autoClear = saved.autoClear;
    renderer.xr.enabled = saved.xrEnabled;
    renderer.shadowMap.enabled = saved.shadowsEnabled;
}

function bakeAtlas(renderer, source, scene, tileSize) {
    // Clone only the graph. Its materials/textures/geometries remain shared and
    // must never be mutated or disposed by this session-owned impostor cache.
    const model = source.clone(true);
    model.position.set(0, 0, 0);
    model.quaternion.identity();
    model.scale.setScalar(1);
    model.updateMatrix();
    const bakeScene = new THREE.Scene();
    bakeScene.add(model);
    for (const light of scene.children) {
        if (!light.isHemisphereLight && !light.isDirectionalLight) continue;
        const clone = light.clone();
        light.updateWorldMatrix(true, false);
        light.matrixWorld.decompose(clone.position, clone.quaternion, clone.scale);
        clone.castShadow = false;
        if (light.isDirectionalLight) {
            light.target.getWorldPosition(clone.target.position);
            bakeScene.add(clone.target);
        }
        bakeScene.add(clone);
    }
    bakeScene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const width = Math.max(size.x, size.z) * 1.12;
    const height = size.y * 1.12;
    if (!Number.isFinite(width + height) || width <= 0 || height <= 0) throw new Error('Invalid tree bounds');
    const distance = Math.max(width, height) * 2;
    const camera = new THREE.OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 0.01, distance * 4);
    const target = new THREE.WebGLRenderTarget(tileSize * 2, tileSize * 2, {
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
        depthBuffer: true, stencilBuffer: false, format: THREE.RGBAFormat, type: THREE.UnsignedByteType
    });
    target.texture.name = 'scenery-impostor-linear-premultiplied';
    // r160 renders normal render targets in linear space. Decode neither sRGB
    // nor tone mapping twice: MeshBasic applies the final main-render pipeline.
    target.texture.colorSpace = THREE.LinearSRGBColorSpace;
    const saved = rendererState(renderer);
    try {
        renderer.xr.enabled = false;
        renderer.shadowMap.enabled = false;
        renderer.autoClear = false;
        renderer.setRenderTarget(target);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, true, true);
        for (let view = 0; view < 4; view++) {
            const x = (view % 2) * tileSize;
            const y = Math.floor(view / 2) * tileSize;
            // r160 renderer.setViewport()/setScissor() multiply by canvas DPR
            // even during render-to-texture. Target coordinates are physical
            // texels; binding this owned target avoids cropped atlas tiles.
            target.viewport.set(x, y, tileSize, tileSize);
            target.scissor.set(x, y, tileSize, tileSize);
            target.scissorTest = true;
            renderer.setRenderTarget(target);
            const angle = view * QUARTER_TURN;
            camera.position.set(center.x + Math.sin(angle) * distance, center.y, center.z + Math.cos(angle) * distance);
            camera.lookAt(center);
            camera.updateMatrixWorld(true);
            renderer.render(bakeScene, camera);
        }
        return { target, center, width, height };
    } catch (error) {
        target.dispose();
        throw error;
    } finally {
        restoreRenderer(renderer, saved);
    }
}

function proxyMaterial(texture) {
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, fog: true });
    // Standard source-over blending into a transparent render target stores
    // premultiplied RGB. Undo that *before* final map shading/fog/output, so the
    // normal final blend applies alpha exactly once and leaf edges stay soft.
    material.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
            #ifdef USE_MAP
                vec4 sampledDiffuseColor = texture2D(map, vMapUv);
                sampledDiffuseColor.rgb = sampledDiffuseColor.a > 0.00001
                    ? sampledDiffuseColor.rgb / sampledDiffuseColor.a : vec3(0.0);
                diffuseColor *= sampledDiffuseColor;
            #endif
        `);
    };
    material.customProgramCacheKey = () => 'scenery-lod-unpremultiply-v1';
    return material;
}

function setView(record, view, tileSize) {
    const uv = record.proxy.geometry.attributes.uv;
    const full = tileSize * 2;
    const left = ((view % 2) * tileSize + 0.5) / full;
    const bottom = (Math.floor(view / 2) * tileSize + 0.5) / full;
    const right = left + (tileSize - 1) / full;
    const top = bottom + (tileSize - 1) / full;
    uv.setXY(0, left, top); uv.setXY(1, right, top);
    uv.setXY(2, left, bottom); uv.setXY(3, right, bottom);
    uv.needsUpdate = true;
    record.view = view;
}

/** Experimental, opt-in far LOD for permanently static OUTER trees only.
 * Exclude `roots` from static-batches and call update with the render camera.
 * Four canonical views approximate distant appearance; they are not exact
 * near geometry or dynamic lighting. Always preserve the original collision
 * graph and keep this opt-in until physical-device visual acceptance.
 */
export class SceneryLod {
    constructor({ renderer, scene, entries = [], enabled = false, farDistance = 58, nearDistance = 50, tileSize = 256 } = {}) {
        if (!(Number.isFinite(nearDistance) && nearDistance >= 0 && Number.isFinite(farDistance) && farDistance > nearDistance) ||
            !Number.isInteger(tileSize) || tileSize < 32 || tileSize > 256 || !Array.isArray(entries)) {
            throw new RangeError('Invalid scenery LOD configuration');
        }
        this.scene = scene;
        this.enabled = Boolean(enabled);
        this.farDistance = farDistance;
        this.nearDistance = nearDistance;
        this.tileSize = tileSize;
        this.records = [];
        this.atlases = new Map();
        this.transitions = 0;
        this.disposed = false;
        this.status = this.enabled ? 'ready' : 'disabled';
        this._cameraPosition = new THREE.Vector3();
        this._scale = new THREE.Vector3();
        this._rotation = new THREE.Quaternion();
        this._world = new THREE.Matrix4();
        this._sceneInverse = new THREE.Matrix4();
        this._up = new THREE.Vector3(0, 1, 0);
        if (!this.enabled) return;
        if (!renderer || !scene?.isScene) throw new TypeError('Enabled scenery LOD requires a renderer and scene');
        const seen = new Set();
        try {
            scene.updateWorldMatrix(true, true);
            for (const { root, key } of entries) {
                if (!TREE_KEYS.has(key) || seen.has(root)) continue;
                seen.add(root);
                const info = inspectRoot(root, scene);
                if (!info) continue;
                let atlas = this.atlases.get(key);
                if (!atlas) {
                    atlas = bakeAtlas(renderer, root, scene, tileSize);
                    this.atlases.set(key, atlas);
                }
                const proxy = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), proxyMaterial(atlas.target.texture));
                proxy.name = `scenery-lod-${key}`;
                proxy.userData.sceneryLod = true;
                proxy.raycast = noRaycast;
                proxy.visible = false;
                proxy.matrixAutoUpdate = false;
                scene.add(proxy);
                const record = {
                    root, key, proxy, atlas, ...info, far: false, view: null, originalVisible: root.visible,
                    center: atlas.center.clone().applyMatrix4(root.matrixWorld)
                };
                this.records.push(record);
                setView(record, 0, tileSize);
            }
        } catch {
            // Experimental appearance must not prevent gameplay if target
            // allocation, shader compilation or baking fails on a device.
            this._release();
            this.enabled = false;
            this.status = 'bake-fallback';
        }
    }

    get roots() { return this.records.map(record => record.root); }
    get proxies() { return this.records.map(record => record.proxy); }

    update(camera) {
        if (!this.enabled || this.disposed || !camera?.isCamera) return;
        camera.getWorldPosition(this._cameraPosition);
        this.scene.updateWorldMatrix(true, false);
        this._sceneInverse.copy(this.scene.matrixWorld).invert();
        for (const record of this.records) {
            const dx = this._cameraPosition.x - record.center.x;
            const dz = this._cameraPosition.z - record.center.z;
            const distance = Math.hypot(dx, dz);
            const far = shouldUseSceneryProxy(distance, record.far, this.farDistance, this.nearDistance);
            if (far !== record.far) this.transitions++;
            record.far = far;
            record.root.visible = far ? false : record.originalVisible;
            record.proxy.visible = far && isVisibleInScene(record.root.parent, this.scene);
            if (!far) continue;
            const yaw = Math.atan2(dx, dz);
            const view = selectSceneryView(yaw - record.yaw, record.view);
            if (view !== record.view) setView(record, view, this.tileSize);
            this._rotation.setFromAxisAngle(this._up, yaw);
            this._scale.set(record.atlas.width * record.scale, record.atlas.height * record.scale, 1);
            this._world.compose(record.center, this._rotation, this._scale);
            record.proxy.matrix.multiplyMatrices(this._sceneInverse, this._world);
            record.proxy.matrixWorldNeedsUpdate = true;
        }
    }

    getSnapshot() {
        const far = this.records.filter(record => record.far);
        return {
            enabled: this.enabled, status: this.status, sourceRoots: this.records.length,
            nearRoots: this.records.length - far.length, farRoots: far.length,
            atlasCount: this.atlases.size, bakedViews: this.atlases.size * 4, tileSize: this.tileSize,
            // RGBA8 color only; excludes depth storage and driver overhead.
            atlasColorBytes: this.atlases.size * this.tileSize * this.tileSize * 4 * 4,
            originalFarTriangles: far.reduce((sum, record) => sum + record.triangles, 0),
            proxyTriangles: far.length * 2, transitions: this.transitions,
            views: this.records.map(record => ({ key: record.key, far: record.far, view: record.view }))
        };
    }

    _release() {
        for (const record of this.records) {
            record.root.visible = record.originalVisible;
            record.proxy.removeFromParent();
            record.proxy.geometry.dispose();
            record.proxy.material.dispose();
        }
        this.records.length = 0;
        for (const atlas of this.atlases.values()) atlas.target.dispose();
        this.atlases.clear();
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this._release();
        this.enabled = false;
        this.status = 'disposed';
    }
}
