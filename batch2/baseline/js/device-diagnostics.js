// Opt-in, memory-only device evidence. Never read identity, scores or questions.
const finite = value => Number.isFinite(value) ? value : 0;
const profile = value => value === 'pilot' ? 'pilot' : 'baseline';

export function safePerformanceSample(snapshot = {}, state = '', elapsedMs = 0, gameNumber = 0) {
    const timing = snapshot.timing || {};
    const cpu = {};
    for (const scope of ['update', 'render', 'effects', 'hud', 'shot', 'raycast']) {
        const sample = timing.cpu?.[scope];
        if (sample) cpu[scope] = { samples: finite(sample.sampleCount), p95Ms: finite(sample.p95Ms), maxMs: finite(sample.maxMs) };
    }
    return {
        elapsedMs: finite(elapsedMs), gameNumber: finite(gameNumber),
        state: ['PLAYING', 'MATH', 'PAUSED', 'RESUME_WAIT', 'OVER'].includes(state) ? state : 'MENU',
        assets: profile(snapshot.assetProfile ?? snapshot.graphicsProfile),
        lighting: profile(snapshot.lightingProfile ?? snapshot.graphicsProfile), scene: profile(snapshot.sceneProfile),
        quality: ['low', 'medium', 'high'].includes(snapshot.quality) ? snapshot.quality : 'unknown',
        fps: finite(snapshot.fps), p95Ms: finite(timing.p95Ms), p99Ms: finite(timing.p99Ms),
        playingMs: finite(timing.session?.durationMs), long100: finite(timing.session?.long100),
        long250: finite(timing.session?.long250), maxMs: finite(timing.session?.maxMs),
        dpr: finite(snapshot.pixelRatio), stage: finite(snapshot.visualStage),
        calls: finite(snapshot.drawCalls), triangles: finite(snapshot.triangles),
        geometries: finite(snapshot.memory?.geometries), textures: finite(snapshot.memory?.textures),
        enemies: finite(snapshot.activeEnemies), enemyLimit: finite(snapshot.activeEnemyLimit),
        shots: finite(snapshot.combat?.shots), pellets: finite(snapshot.combat?.pellets),
        combatMetricsAvailable: Boolean(snapshot.combat),
        farTrees: finite(snapshot.sceneryLod?.farRoots), cpu
    };
}

export class DeviceRunRecorder {
    constructor({ capacity = 1800 } = {}) {
        if (!Number.isInteger(capacity) || capacity < 1 || capacity > 3600) throw new RangeError('Invalid sample capacity');
        this.capacity = capacity;
        this.samples = [];
        this.active = false;
        this.dropped = 0;
    }
    start(now) { this.samples = []; this.dropped = 0; this.started = now; this.active = true; }
    stop() { this.active = false; }
    record(now, snapshot, state, gameNumber) {
        if (!this.active) return;
        if (this.samples.length >= this.capacity) { this.active = false; this.dropped++; return; }
        this.samples.push(safePerformanceSample(snapshot, state, now - this.started, gameNumber));
    }
    report(metadata = {}) {
        // Deliberate allowlist: callers cannot accidentally serialize a Game.
        return { schema: 1, kind: 'device-performance-only',
            version: String(metadata.version || '').slice(0, 60),
            ios: String(metadata.ios || 'unknown').replace(/[^0-9._a-z-]/gi, '').slice(0, 30),
            viewport: { width: finite(metadata.width), height: finite(metadata.height), dpr: finite(metadata.dpr) },
            samples: this.samples.map(sample => structuredClone(sample)),
            capacity: this.capacity, stoppedAtCapacity: this.dropped > 0,
            limitations: 'Rolling p95 over the latest 600 rendered intervals; not GPU time. Pauses excluded from playingMs. No identity, scores, answers or automatic upload.' };
    }
}

export function installDeviceDiagnostics() {
    if (new URLSearchParams(location.search).get('debug') !== 'perf' || document.getElementById('device-evidence')) return;
    const recorder = new DeviceRunRecorder();
    const panel = document.createElement('details');
    panel.id = 'device-evidence';
    panel.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9999;max-width:min(420px,94vw);max-height:70dvh;overflow:auto;padding:8px;background:#101c2fee;color:#eaf6ff;border:1px solid #66cce5;border-radius:8px;font:14px system-ui;';
    const summary = document.createElement('summary');
    summary.textContent = '效能記錄';
    panel.append(summary);
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    const help = document.createElement('p');
    help.textContent = '只記效能、不記班別或成績；下載後自行分享。每秒取樣，最多 30 分鐘。';
    panel.append(status, help);
    const controls = document.createElement('div');
    controls.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
    panel.append(controls);
    const button = (label, action) => {
        const el = document.createElement('button');
        el.type = 'button'; el.textContent = label;
        el.style.cssText = 'min-height:44px;padding:8px;color:white;background:#24557e;border:1px solid #83c7ec;border-radius:6px;';
        el.addEventListener('click', action); controls.append(el); return el;
    };
    let previousGame = null, gameNumber = 0;
    const sample = () => {
        const game = globalThis.__game;
        if (game && game !== previousGame) { previousGame = game; gameNumber++; }
        if (game && !game.disposed) recorder.record(performance.now(), game.getPerformanceSnapshot(), game.state, gameNumber);
        const latest = recorder.samples.at(-1);
        status.textContent = `${recorder.active ? '記錄中' : '已停止'} · ${recorder.samples.length} 個樣本${latest ? ` · ${Math.round(latest.elapsedMs / 1000)} 秒 · ${latest.assets}/${latest.scene}` : ''}`;
        // Do not overlap touch controls while playing. Available on pause/menu/results.
        panel.style.display = game && !game.disposed && ['PLAYING', 'MATH', 'RESUME_WAIT'].includes(game.state) ? 'none' : 'block';
    };
    button('開始新記錄', () => { recorder.start(performance.now()); sample(); });
    button('停止記錄', () => { sample(); recorder.stop(); sample(); });
    button('下載 JSON', () => {
        sample();
        const ios = navigator.userAgent.match(/(?:CPU (?:iPhone )?OS|iPhone OS) ([\d_]+)/)?.[1] || 'unknown';
        const report = recorder.report({ version: document.getElementById('version-tag')?.textContent,
            ios, width: innerWidth, height: innerHeight, dpr: devicePixelRatio });
        const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
        const link = document.createElement('a'); link.href = url; link.download = 'math-survival-device-performance.json';
        link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    document.body.append(panel);
    let autoPending = new URLSearchParams(location.search).get('record') === '1';
    const tick = () => {
        if (autoPending && globalThis.__game?.state === 'PLAYING') { autoPending = false; recorder.start(performance.now()); }
        sample();
    };
    let timer = setInterval(tick, 1000);
    window.addEventListener('pagehide', () => { clearInterval(timer); timer = null; recorder.stop(); });
    window.addEventListener('pageshow', () => {
        if (timer === null) timer = setInterval(tick, 1000);
        sample(); // BFCache restores paused recording; user can explicitly start a new one.
    });
    sample();
}

if (typeof document !== 'undefined') installDeviceDiagnostics();
