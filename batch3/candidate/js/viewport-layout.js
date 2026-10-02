// DOM overlays follow the visible page, not the canvas' rendering resolution.
// Browser bars, rotation and the software keyboard can change this rectangle
// without changing the layout viewport. No per-frame polling is necessary.
const installations = new WeakMap();

const positive = (value, fallback) => Number.isFinite(value) && value > 0 ? value : fallback;
const offset = value => Number.isFinite(value) ? Math.max(0, value) : 0;

export function readViewportBounds(view) {
    const viewport = view.visualViewport;
    const width = positive(view.innerWidth, positive(view.document?.documentElement?.clientWidth, 1));
    const height = positive(view.innerHeight, positive(view.document?.documentElement?.clientHeight, 1));
    return {
        width: positive(viewport?.width, width),
        height: positive(viewport?.height, height),
        left: offset(viewport?.offsetLeft),
        top: offset(viewport?.offsetTop),
    };
}

export function installViewportLayout(view = globalThis.window) {
    if (!view?.document?.documentElement) return () => {};
    if (installations.has(view)) return installations.get(view);
    const style = view.document.documentElement.style;
    const viewport = view.visualViewport;
    const previous = new Map();
    let pending = null;
    let disposed = false;
    const update = () => {
        pending = null;
        if (disposed) return;
        for (const [key, value] of Object.entries(readViewportBounds(view))) {
            const pixels = `${Math.round(value * 100) / 100}px`;
            if (previous.get(key) === pixels) continue;
            previous.set(key, pixels);
            style.setProperty(`--ui-viewport-${key}`, pixels);
        }
    };
    const schedule = () => {
        if (disposed || pending !== null) return;
        pending = view.requestAnimationFrame(update);
    };
    const events = [[view, 'resize'], [view, 'orientationchange'], [view, 'pageshow'],
        [viewport, 'resize'], [viewport, 'scroll']];
    for (const [target, event] of events) target?.addEventListener(event, schedule, { passive: true });
    const dispose = () => {
        if (disposed) return;
        disposed = true;
        if (pending !== null) view.cancelAnimationFrame(pending);
        for (const [target, event] of events) target?.removeEventListener(event, schedule);
        installations.delete(view);
    };
    installations.set(view, dispose);
    update();
    return dispose;
}

if (typeof window !== 'undefined') installViewportLayout(window);
