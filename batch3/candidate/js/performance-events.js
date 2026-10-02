const KINDS = new Set(['long-frame', 'enemy-spawn', 'weapon-build', 'math-open', 'game-over',
    'warmup', 'pickup-spawn', 'pickup-remove', 'first-shot']);
const FIELDS = ['atPlayingMs', 'durationMs', 'renderMs', 'updateMs', 'programs', 'programDelta', 'shots', 'pointLights', 'count'];

// Bounded, numeric-only event evidence. A long-frame event carries the PREVIOUS
// completed frame's measured work, not an unrelated one-second rolling maximum.
export class PerformanceEvents {
    constructor(capacity = 128) {
        if (!Number.isInteger(capacity) || capacity < 1 || capacity > 512) throw new RangeError('Invalid event capacity');
        this.capacity = capacity;
        this.entries = [];
        this.sequence = 0;
        this.dropped = 0;
    }
    record(kind, values = {}) {
        if (!KINDS.has(kind)) return false;
        const entry = { sequence: ++this.sequence, kind };
        for (const key of FIELDS) if (Number.isFinite(values[key]) && values[key] >= 0) entry[key] = values[key];
        if (this.entries.length === this.capacity) { this.entries.shift(); this.dropped++; }
        this.entries.push(entry);
        return true;
    }
    snapshot() { return { capacity: this.capacity, dropped: this.dropped, entries: this.entries.map(entry => ({ ...entry })) }; }
}
