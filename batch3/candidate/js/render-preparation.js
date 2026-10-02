import * as THREE from 'three';

const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

// A RAF callback alone resolves before paint. Yield a subsequent task, with a
// bounded fallback for background tabs where RAF may not arrive at all.
function yieldForPaint() {
    return new Promise(resolve => {
        let frame, task, finished = false;
        const finish = () => {
            if (finished) return;
            finished = true;
            clearTimeout(fallback);
            clearTimeout(task);
            if (frame !== undefined) globalThis.cancelAnimationFrame?.(frame);
            resolve();
        };
        const fallback = setTimeout(finish, 32);
        if (typeof globalThis.requestAnimationFrame === 'function') {
            frame = globalThis.requestAnimationFrame(() => { task = setTimeout(finish, 0); });
        } else task = setTimeout(finish, 0);
    });
}

function captureRenderer(renderer) {
    return {
        target: renderer.getRenderTarget(), face: renderer.getActiveCubeFace(), mip: renderer.getActiveMipmapLevel(),
        viewport: renderer.getViewport(new THREE.Vector4()), scissor: renderer.getScissor(new THREE.Vector4()),
        scissorTest: renderer.getScissorTest(), clearColor: renderer.getClearColor(new THREE.Color()),
        clearAlpha: renderer.getClearAlpha(), autoClear: renderer.autoClear, xrEnabled: renderer.xr.enabled
    };
}

function restoreRenderer(renderer, saved) {
    // Restore logical canvas state first; setRenderTarget then reapplies a
    // saved target's physical viewport/scissor without multiplying its DPR.
    renderer.setViewport(saved.viewport);
    renderer.setScissor(saved.scissor);
    renderer.setScissorTest(saved.scissorTest);
    renderer.setClearColor(saved.clearColor, saved.clearAlpha);
    renderer.autoClear = saved.autoClear;
    renderer.xr.enabled = saved.xrEnabled;
    renderer.setRenderTarget(saved.target, saved.face, saved.mip);
}

function prepareTextures(renderer, scene, seen, check) {
    if (typeof renderer.initTexture !== 'function') return;
    const upload = texture => {
        if (!texture?.isTexture || texture.isRenderTargetTexture || seen.has(texture)) return;
        check(); seen.add(texture); renderer.initTexture(texture);
    };
    upload(scene.background); upload(scene.environment);
    scene.traverse(object => {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) if (material) {
            for (const value of Object.values(material)) upload(value);
            for (const uniform of Object.values(material.uniforms || {})) {
                if (Array.isArray(uniform?.value)) uniform.value.forEach(upload);
                else upload(uniform?.value);
            }
        }
    });
}

function addLightCopies(scene, fixtures, camera, owned) {
    scene.traverseVisible(light => {
        if (!light.isLight || !light.layers.test(camera.layers)) return;
        light.updateWorldMatrix(true, false);
        const copy = light.clone(false);
        copy.matrixAutoUpdate = false;
        copy.matrix.copy(light.matrixWorld);
        fixtures.add(copy); owned.push(copy);
        if (light.target && copy.target) {
            light.target.updateWorldMatrix(true, false);
            copy.target.matrixAutoUpdate = false;
            copy.target.matrix.copy(light.target.matrixWorld);
            fixtures.add(copy.target); owned.push(copy.target);
        }
    });
}

/** Prepare pinned Three r160 programs/uploads before entering PLAYING.
 * Fixtures must be a detached, light-free Scene with visible representative
 * meshes. Caller retains their materials until Game disposal, otherwise Three
 * may release the programs immediately after preparation. We never dispose a
 * source/fixture material or change gameplay state, source lights or camera.
 * timeoutMs bounds polling/yielding; synchronous WebGL calls cannot be preempted.
 */
export async function prepareRenderer(renderer, scene, camera, {
    fixtures = null, isCancelled = () => false, onProgress = () => {}, timeoutMs = 15000
} = {}) {
    const started = performance.now();
    const count = () => renderer?.info?.programs?.length || 0;
    const result = { status: 'failed', durationMs: 0, programsBefore: count(), programsAfter: count() };
    let saved, fixtureState;
    const ownedLights = [];
    const stop = reason => { const error = new Error(reason); error.preparationReason = reason; throw error; };
    const check = () => {
        if (isCancelled()) stop('cancelled');
        if (renderer.getContext().isContextLost()) stop('context-lost');
        if (performance.now() - started >= timeoutMs) stop('timeout');
    };
    const progress = (phase, fraction) => {
        const messages = { 'compile-scene': '準備遊戲畫面…', 'compile-fixtures': '準備武器及特效…',
            'wait-programs': '準備繪圖程式…', 'upload-textures': '準備模型材質…',
            'render-fixtures': '預熱武器及特效…', 'render-scene': '準備戰場…', ready: '準備完成' };
        check(); onProgress(messages[phase], { phase, progress: fraction }); check();
    };
    const ready = async () => {
        while (true) {
            check();
            const programs = renderer.info.programs || [];
            if (programs.some(program => program.diagnostics?.runnable === false)) stop('shader-error');
            if (programs.every(program => typeof program.isReady !== 'function' || program.isReady())) { check(); return; }
            await delay(Math.max(1, Math.min(10, timeoutMs - (performance.now() - started))));
        }
    };
    try {
        if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || !scene?.isScene || !camera?.isCamera ||
            (fixtures && (!fixtures.isScene || fixtures === scene || fixtures.parent))) stop('invalid-input');
        if (fixtures) fixtures.traverse(object => { if (object.isLight) stop('fixture-lights-not-allowed'); });
        check();
        await yieldForPaint();
        check();
        saved = captureRenderer(renderer);
        // Canvas output variants must match gameplay; warming a render target
        // can compile different outputColorSpace/tone-mapping shader variants.
        renderer.xr.enabled = false;
        renderer.autoClear = true;
        renderer.setRenderTarget(null);
        const size = renderer.getSize(new THREE.Vector2());
        renderer.setViewport(0, 0, size.x, size.y);
        renderer.setScissorTest(false);
        if (fixtures) {
            fixtureState = { background: fixtures.background, fog: fixtures.fog, environment: fixtures.environment,
                backgroundBlurriness: fixtures.backgroundBlurriness, backgroundIntensity: fixtures.backgroundIntensity,
                overrideMaterial: fixtures.overrideMaterial };
            fixtures.background = scene.background;
            fixtures.fog = scene.fog;
            fixtures.environment = scene.environment;
            fixtures.backgroundBlurriness = scene.backgroundBlurriness;
            fixtures.backgroundIntensity = scene.backgroundIntensity;
            fixtures.overrideMaterial = scene.overrideMaterial;
        }
        progress('compile-scene', 0.1);
        renderer.compile(scene, camera);
        if (fixtures) {
            progress('compile-fixtures', 0.3);
            // Do not add cloned lights yet: compile(targetScene) combines the
            // fixture and target light lists, so early clones double the count.
            renderer.compile(fixtures, camera, scene);
        }
        progress('wait-programs', 0.5);
        await ready();
        await yieldForPaint();
        progress('upload-textures', 0.65);
        const textures = new Set();
        prepareTextures(renderer, scene, textures, check);
        if (fixtures) prepareTextures(renderer, fixtures, textures, check);
        if (fixtures) {
            progress('render-fixtures', 0.8);
            addLightCopies(scene, fixtures, camera, ownedLights);
            check(); renderer.render(fixtures, camera); check();
        }
        progress('render-scene', 0.9);
        renderer.render(scene, camera);
        await ready();
        progress('ready', 1);
        result.status = 'complete';
    } catch (error) {
        result.reason = error?.preparationReason || 'preparation-error';
    } finally {
        for (const object of ownedLights) {
            try {
                object.removeFromParent();
                // Shadow targets belong to clones, not original scene lights.
                object.dispose?.();
            } catch { result.status = 'failed'; result.reason ||= 'cleanup-error'; }
        }
        if (fixtureState) Object.assign(fixtures, fixtureState);
        if (saved) {
            try { restoreRenderer(renderer, saved); }
            catch { result.status = 'failed'; result.reason ||= 'restore-error'; }
        }
        result.durationMs = performance.now() - started;
        result.programsAfter = count();
    }
    return result;
}
