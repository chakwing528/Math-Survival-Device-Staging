// First graphics pilot is explicitly opt-in; normal gameplay retains its baseline.
export const PILOT_ASSET_FILES = Object.freeze({
    soldier: 'soldier-pilot.glb', pine1: 'pine1-pilot.glb', twisted1: 'twisted1-pilot.glb'
});

export function getGraphicsProfile(search = globalThis.location?.search || '') {
    return new URLSearchParams(search).get('graphics') === 'pilot' ? 'pilot' : 'baseline';
}

export function getModelFilename(key, original, profile = getGraphicsProfile()) {
    return profile === 'pilot' && Object.hasOwn(PILOT_ASSET_FILES, key) ? PILOT_ASSET_FILES[key] : original;
}

export const GRAPHICS_LIGHTING = Object.freeze({
    baseline: Object.freeze({ background: 0x8ec9ed, fog: 0xa8d5ec, sky: 0xffffff, ground: 0x8d7b5c, ambient: 1.1, sun: 0xfff2cc, sunlight: 1.4 }),
    pilot: Object.freeze({ background: 0xb6d5e5, fog: 0xb6d5e5, sky: 0xcfe8ff, ground: 0x79704e, ambient: 1.45, sun: 0xffe2b3, sunlight: 1.65 })
});
