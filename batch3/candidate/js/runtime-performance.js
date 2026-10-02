// Bounded, browser-independent timing helpers. Times are milliseconds. Frame
// intervals are presentation cadence, not GPU execution time; CPU scopes below
// likewise measure synchronous JS/driver submission time, never GPU time.

const CPU_SCOPES = new Set(['update', 'render', 'hud', 'effects', 'animation', 'shot', 'raycast']);

function validDuration(value) {
    return Number.isFinite(value) && value >= 0;
}

class RollingSamples {
    constructor(capacity) {
        this.values = new Float64Array(capacity);
        this.clear();
    }

    clear() {
        this.count = 0;
        this.cursor = 0;
        this.sum = 0;
    }

    push(value) {
        if (this.count === this.values.length) this.sum -= this.values[this.cursor];
        else this.count++;
        this.values[this.cursor] = value;
        this.sum += value;
        this.cursor = (this.cursor + 1) % this.values.length;
    }

    snapshot() {
        const sorted = Array.from(this.values.subarray(0, this.count)).sort((a, b) => a - b);
        const percentile = p => sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] || 0;
        const meanMs = this.count ? this.sum / this.count : 0;
        return {
            sampleCount: this.count,
            capacity: this.values.length,
            durationMs: this.sum,
            meanMs,
            fps: meanMs > 0 ? 1000 / meanMs : 0,
            p50Ms: percentile(0.5),
            p95Ms: percentile(0.95),
            p99Ms: percentile(0.99),
            maxMs: sorted[sorted.length - 1] || 0,
            long50: sorted.filter(value => value > 50).length,
            long100: sorted.filter(value => value > 100).length,
            long250: sorted.filter(value => value > 250).length
        };
    }
}

export class FrameMetrics {
    constructor({ capacity = 600 } = {}) {
        if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10000) {
            throw new RangeError('FrameMetrics capacity must be an integer between 1 and 10000');
        }
        this.frames = new RollingSamples(capacity);
        this.cpu = new Map();
        this.reset();
    }

    // Call only for actual PLAYING renders, after frame-cap skips. No clamping
    // or removal of stalls: a 900 ms rendered interval is still a 900 ms sample.
    recordFrame(timestampMs) {
        if (!validDuration(timestampMs)) return null;
        const previous = this.lastFrameAt;
        this.lastFrameAt = timestampMs;
        if (previous === null || timestampMs <= previous) return null;
        const intervalMs = timestampMs - previous;
        this.frames.push(intervalMs);
        this.session.sampleCount++;
        this.session.durationMs += intervalMs;
        this.session.maxMs = Math.max(this.session.maxMs, intervalMs);
        if (intervalMs > 50) this.session.long50++;
        if (intervalMs > 100) this.session.long100++;
        if (intervalMs > 250) this.session.long250++;
        return intervalMs;
    }

    // Reset on BOTH leaving PLAYING and resuming. Retain accumulated evidence,
    // but do not count a paused/hidden/tab-answer interval as game frame time.
    resetTiming() {
        this.lastFrameAt = null;
    }

    reset() {
        this.resetTiming();
        this.frames.clear();
        this.cpu.clear();
        this.session = { sampleCount: 0, durationMs: 0, maxMs: 0, long50: 0, long100: 0, long250: 0 };
    }

    recordCpu(scope, durationMs) {
        if (!CPU_SCOPES.has(scope) || !validDuration(durationMs)) return false;
        let samples = this.cpu.get(scope);
        if (!samples) {
            samples = new RollingSamples(this.frames.values.length);
            this.cpu.set(scope, samples);
        }
        samples.push(durationMs);
        return true;
    }

    snapshot() {
        const cpu = {};
        for (const [scope, samples] of this.cpu) {
            // A scoped CPU duration is not a complete frame; omit its derived
            // fps to prevent consumers presenting it as measured frame rate.
            const { fps, ...stats } = samples.snapshot();
            cpu[scope] = stats;
        }
        return {
            ...this.frames.snapshot(),
            session: { ...this.session },
            cpu,
            cpuMeasurement: 'synchronous-wall-time-not-gpu'
        };
    }
}

export class FramePacer {
    constructor(fps = 0) {
        this.fps = -1;
        this.setFps(fps);
    }

    setFps(fps) {
        const next = Number.isFinite(fps) && fps > 0 ? fps : 0;
        if (next === this.fps) return;
        this.fps = next;
        this.intervalMs = next ? 1000 / next : 0;
        this.reset();
    }

    reset() {
        this.nextFrameAt = null;
        this.lastTimestamp = null;
    }

    shouldRender(timestampMs) {
        if (!validDuration(timestampMs)) return false;
        // A reset/restarted RAF time origin must never leave the pacer stalled.
        if (this.lastTimestamp !== null && timestampMs < this.lastTimestamp) this.reset();
        this.lastTimestamp = timestampMs;
        if (!this.intervalMs) return true;
        if (this.nextFrameAt === null) {
            this.nextFrameAt = timestampMs + this.intervalMs;
            return true;
        }
        // Permit tiny RAF floating-point/timer noise, not a whole early frame.
        if (timestampMs + 0.5 < this.nextFrameAt) return false;
        if (timestampMs - this.nextFrameAt >= this.intervalMs) {
            // Do not issue catch-up frames following a CPU/GPU/browser stall.
            this.nextFrameAt = timestampMs + this.intervalMs;
        } else {
            this.nextFrameAt += this.intervalMs;
        }
        return true;
    }
}

const VISUAL_BUDGETS = Object.freeze([
    Object.freeze({ stage: 0, particleScale: 1, cloudsVisible: true, animationHz: 0, dprScale: 1 }),
    Object.freeze({ stage: 1, particleScale: 0.65, cloudsVisible: true, animationHz: 24, dprScale: 1 }),
    Object.freeze({ stage: 2, particleScale: 0.4, cloudsVisible: false, animationHz: 15, dprScale: 1 }),
    Object.freeze({ stage: 3, particleScale: 0.3, cloudsVisible: false, animationHz: 12, dprScale: 0.85 })
]);

export class AdaptiveVisualPolicy {
    constructor({ targetFps = 60, windowMs = 5000, cooldownMs = 10000 } = {}) {
        if (!Number.isFinite(windowMs) || windowMs < 1000 || !validDuration(cooldownMs)) {
            throw new RangeError('Adaptive windows must be at least 1000 ms, with a nonnegative cooldown');
        }
        this.windowMs = windowMs;
        this.cooldownMs = cooldownMs;
        this.targetFps = Number.isFinite(targetFps) && targetFps > 0 ? targetFps : 60;
        this.window = new RollingSamples(1024);
        this.reset();
    }

    get budget() { return VISUAL_BUDGETS[this.stage]; }

    setTargetFps(fps) {
        const next = Number.isFinite(fps) && fps > 0 ? fps : 60;
        if (next === this.targetFps) return;
        this.targetFps = next;
        this.resetTiming();
    }

    resetTiming() {
        this.window.clear();
        this.windowDurationMs = 0;
        this.windowSampleCount = 0;
        this.badWindows = 0;
        this.goodWindows = 0;
        this.lastObservedAt = null;
    }

    reset() {
        this.stage = 0;
        this.lastChangeAt = -Infinity;
        this.resetTiming();
    }

    // Feed the *unclamped rendered interval* returned by FrameMetrics, never
    // simulation dt. The bounded ring does not throw away long-frame evidence.
    recordFrame(intervalMs, nowMs) {
        if (!validDuration(intervalMs) || intervalMs === 0 || !validDuration(nowMs)) return false;
        this.window.push(intervalMs);
        this.windowDurationMs += intervalMs;
        this.windowSampleCount++;
        // Keep sparse windows until there is enough actual-frame evidence.
        // Clearing every 5 seconds would otherwise ignore severe 1–4 FPS runs
        // forever. A single large interval alone must not trigger adaptation.
        if (this.windowDurationMs < this.windowMs || this.windowSampleCount < 10) return false;
        const sample = this.window.snapshot();
        sample.durationMs = this.windowDurationMs;
        sample.sampleCount = this.windowSampleCount;
        const changed = this.observe(sample, nowMs);
        this.window.clear();
        this.windowDurationMs = 0;
        this.windowSampleCount = 0;
        return changed;
    }

    // Public for deterministic tests/explicit non-overlapping window callers.
    // Hysteresis: 2 bad windows down, 6 clearly-good windows up, <= 1 stage per
    // cooldown. This policy never reads DPR or changes enemy counts/game rules.
    observe({ durationMs, sampleCount, p95Ms }, nowMs) {
        if (!validDuration(nowMs) || !Number.isFinite(durationMs) || durationMs < this.windowMs ||
            !Number.isFinite(sampleCount) || sampleCount < 10 || !validDuration(p95Ms)) return false;
        if (this.lastObservedAt !== null && nowMs - this.lastObservedAt + 0.5 < this.windowMs) return false;
        this.lastObservedAt = nowMs;
        const fps = sampleCount * 1000 / durationMs;
        const intervalMs = 1000 / this.targetFps;
        const bad = fps < this.targetFps * 0.8 || p95Ms > intervalMs * 1.8;
        const good = fps >= this.targetFps * 0.94 && p95Ms <= intervalMs * 1.25;
        this.badWindows = bad ? this.badWindows + 1 : 0;
        this.goodWindows = good ? this.goodWindows + 1 : 0;
        if (nowMs - this.lastChangeAt < this.cooldownMs) return false;
        let nextStage = this.stage;
        if (this.badWindows >= 2) nextStage = Math.min(VISUAL_BUDGETS.length - 1, this.stage + 1);
        else if (this.goodWindows >= 6) nextStage = Math.max(0, this.stage - 1);
        if (nextStage === this.stage) return false;
        this.stage = nextStage;
        this.lastChangeAt = nowMs;
        this.badWindows = 0;
        this.goodWindows = 0;
        return true;
    }
}
