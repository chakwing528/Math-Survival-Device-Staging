// Independent experiments remain explicitly opt-in; ordinary gameplay retains
// baseline assets/lighting/scene. Values are labels, never model paths or URLs.
export const PILOT_ASSET_FILES = Object.freeze({
    soldier: 'soldier-pilot.glb', pine1: 'pine1-pilot.glb', twisted1: 'twisted1-pilot.glb',
    zombie_b: 'zombie_b-pilot.glb', zombie_a: 'zombie_a-pilot.glb',
    zombie_c: 'zombie_c-pilot.glb', zombie_anim: 'zombie_anim-pilot.glb'
});

function selectProfile(params, key, fallback = 'baseline') {
    const values = params.getAll(key);
    if (values.length === 0) return fallback;
    // An explicit baseline or malformed/ambiguous value overrides the alias.
    // Do not let `graphics=pilot&assets=anything` silently enable new assets.
    return values.length === 1 && values[0] === 'pilot' ? 'pilot' : 'baseline';
}

// Compatibility for older callers: this reports only the original combined
// alias. New integrations must read the separate profiles, particularly when
// an explicit assets/lighting switch overrides one half of graphics=pilot.
export function getGraphicsProfile(search = globalThis.location?.search || '') {
    return selectProfile(new URLSearchParams(search), 'graphics');
}

export function getAssetProfile(search = globalThis.location?.search || '') {
    const params = new URLSearchParams(search);
    return selectProfile(params, 'assets', selectProfile(params, 'graphics'));
}

export function getLightingProfile(search = globalThis.location?.search || '') {
    const params = new URLSearchParams(search);
    return selectProfile(params, 'lighting', selectProfile(params, 'graphics'));
}

// New scene/LOD behavior must not change the meaning of existing pilot links.
export function getSceneProfile(search = globalThis.location?.search || '') {
    return selectProfile(new URLSearchParams(search), 'scene');
}

export function getModelFilename(key, original, profile = getAssetProfile()) {
    return profile === 'pilot' && Object.hasOwn(PILOT_ASSET_FILES, key) ? PILOT_ASSET_FILES[key] : original;
}

export const GRAPHICS_LIGHTING = Object.freeze({
    baseline: Object.freeze({ background: 0x8ec9ed, fog: 0xa8d5ec, sky: 0xffffff, ground: 0x8d7b5c, ambient: 1.1, sun: 0xfff2cc, sunlight: 1.4 }),
    pilot: Object.freeze({ background: 0xb6d5e5, fog: 0xb6d5e5, sky: 0xcfe8ff, ground: 0x79704e, ambient: 1.45, sun: 0xffe2b3, sunlight: 1.65 })
});
