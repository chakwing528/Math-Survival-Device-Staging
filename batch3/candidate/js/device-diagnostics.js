// Opt-in, memory-only evidence. Never serialize a Game, full UA, URL or identity.
const number = value => Number.isFinite(value) && value >= 0 ? value : null;
const finite = value => Number.isFinite(value) ? value : null;
const profile = value => value === 'pilot' ? 'pilot' : 'baseline';
const states = new Set(['PLAYING', 'MATH', 'PAUSED', 'RESUME_WAIT', 'OVER']);
const stateName = value => states.has(value) ? value : 'MENU';
const warmupStates = new Set(['not-started', 'running', 'complete', 'failed', 'unsupported']);
const eventKinds = new Set(['long-frame', 'enemy-spawn', 'weapon-build', 'math-open', 'game-over', 'warmup', 'pickup-spawn', 'pickup-remove', 'first-shot']);
const browserFamilies = new Set(['Safari', 'Chrome', 'Firefox', 'Edge', 'Opera', 'WebKit', 'Other']);
const osFamilies = new Set(['iOS', 'Android', 'Windows', 'macOS', 'Linux', 'Unknown']);
const cleanVersion = value => String(value ?? '').match(/\bV?(\d{1,3}(?:\.\d{1,3}){1,3})\b/i)?.[1] || 'unknown';
const osVersion = value => typeof value === 'string' && /^\d{1,3}(?:[._]\d{1,3}){0,3}$/.test(value) ? value.replaceAll('_', '.') : null;

export function userAgentEnvironment(userAgent = '') {
    // User-agent strings can be reduced/spoofed. This is NOT the actual OS.
    const ua = typeof userAgent === 'string' ? userAgent.slice(0, 1024) : '';
    let family = 'Unknown', version = null;
    for (const [name, expression] of [['iOS', /(?:CPU (?:iPhone )?OS|iPhone OS) ([\d_]+)/], ['Android', /Android ([\d.]+)/],
        ['Windows', /Windows NT ([\d.]+)/], ['macOS', /Mac OS X ([\d_\.]+)/]]) {
        const match = ua.match(expression);
        if (match) { family = name; version = osVersion(match[1]); break; }
    }
    if (family === 'Unknown' && /Linux/.test(ua)) family = 'Linux';
    const browser = /(?:Edg|EdgiOS|EdgA)\//.test(ua) ? 'Edge' : /(?:OPR|OPiOS)\//.test(ua) ? 'Opera'
        : /(?:Firefox|FxiOS)\//.test(ua) ? 'Firefox' : /(?:Chrome|CriOS|Chromium)\//.test(ua) ? 'Chrome'
            : /Version\/[\d.]+.*Safari\//.test(ua) ? 'Safari' : /AppleWebKit\//.test(ua) ? 'WebKit' : 'Other';
    return { userAgentReportedOS: { family, version, source: 'user-agent', authoritative: false }, browserFamily: browser };
}

export function deviceReportFilename(version) {
    return 'math-survival-v' + cleanVersion(version) + '-device-performance.json';
}

export function safeViewport(viewport = {}) {
    if (!viewport || typeof viewport !== 'object') viewport = {};
    const inner = viewport.inner || {}, visual = viewport.visual, canvas = viewport.canvas;
    return { inner: { width: number(inner.width), height: number(inner.height) }, devicePixelRatio: number(viewport.devicePixelRatio),
        visual: visual ? { width: number(visual.width), height: number(visual.height), scale: number(visual.scale),
            offsetLeft: finite(visual.offsetLeft), offsetTop: finite(visual.offsetTop) } : null,
        canvas: canvas ? { backingWidth: number(canvas.backingWidth), backingHeight: number(canvas.backingHeight),
            cssWidth: number(canvas.cssWidth), cssHeight: number(canvas.cssHeight) } : null };
}

function safeEvents(source) {
    if (!Array.isArray(source?.entries)) return [];
    return source.entries.slice(-128).filter(event => eventKinds.has(event?.kind) && Number.isSafeInteger(event.sequence) && event.sequence >= 0)
        .map(event => ({ sequence: event.sequence, kind: event.kind, atPlayingMs: number(event.atPlayingMs), durationMs: number(event.durationMs),
            count: number(event.count), renderMs: number(event.renderMs), updateMs: number(event.updateMs), programs: number(event.programs),
            programDelta: finite(event.programDelta), shots: number(event.shots), pointLights: number(event.pointLights) }));
}

export function safePerformanceSample(snapshot = {}, state = '', elapsedMs = 0, gameNumber = 0, context = {}) {
    if (!snapshot || typeof snapshot !== 'object') snapshot = {};
    const timing = snapshot.timing || {}, session = timing.session || {}, cpu = {}, availability = {};
    const read = (key, value) => { const result = number(value); availability[key] = result !== null; return result; };
    const normalizedState = stateName(state);
    for (const scope of ['update', 'render', 'effects', 'hud', 'animation', 'shot', 'raycast']) {
        const sample = timing.cpu?.[scope];
        const values = { samples: read('cpu.' + scope + '.samples', sample?.sampleCount),
            p95Ms: read('cpu.' + scope + '.p95Ms', sample?.p95Ms), maxMs: read('cpu.' + scope + '.maxMs', sample?.maxMs) };
        if (sample) cpu[scope] = values;
    }
    const warmup = snapshot.warmup;
    const result = {
        elapsedMs: number(elapsedMs), gameNumber: Number.isSafeInteger(gameNumber) && gameNumber >= 0 ? gameNumber : 0,
        state: normalizedState, measurementStatus: normalizedState === 'PLAYING' ? 'active' : 'inactive',
        assets: profile(snapshot.assetProfile ?? snapshot.graphicsProfile), lighting: profile(snapshot.lightingProfile ?? snapshot.graphicsProfile),
        scene: profile(snapshot.sceneProfile), quality: ['low', 'medium', 'high'].includes(snapshot.quality) ? snapshot.quality : 'unknown',
        fps: read('fps', snapshot.fps), p95Ms: read('p95Ms', timing.p95Ms), p99Ms: read('p99Ms', timing.p99Ms),
        // Cumulative game render-interval counter, NOT wall time or an exact lifecycle clock.
        playingMs: read('playingMs', session.durationMs), frameCount: read('frameCount', session.sampleCount),
        long100: read('long100', session.long100), long250: read('long250', session.long250), maxMs: read('maxMs', session.maxMs),
        dpr: read('dpr', snapshot.pixelRatio), stage: read('stage', snapshot.visualStage),
        calls: read('calls', snapshot.drawCalls), triangles: read('triangles', snapshot.triangles),
        geometries: read('geometries', snapshot.memory?.geometries), textures: read('textures', snapshot.memory?.textures),
        programs: read('programs', snapshot.programs), enemies: read('enemies', snapshot.activeEnemies), enemyLimit: read('enemyLimit', snapshot.activeEnemyLimit),
        pickupLightCapacity: read('pickupLightCapacity', snapshot.pickupLights?.capacity), pickupLightActive: read('pickupLightActive', snapshot.pickupLights?.active),
        shots: read('shots', snapshot.combat?.shots), pellets: read('pellets', snapshot.combat?.pellets),
        combatMetricsAvailable: number(snapshot.combat?.shots) !== null && number(snapshot.combat?.pellets) !== null,
        farTrees: read('farTrees', snapshot.sceneryLod?.farRoots), cpu, viewport: safeViewport(context.viewport), samplingError: context.samplingError === true,
        warmup: { status: warmupStates.has(warmup?.status) ? warmup.status : 'unknown', durationMs: read('warmup.durationMs', warmup?.durationMs),
            programsBefore: read('warmup.programsBefore', warmup?.programsBefore), programsAfter: read('warmup.programsAfter', warmup?.programsAfter) },
        events: safeEvents(snapshot.performanceEvents), eventSourceDropped: read('eventSourceDropped', snapshot.performanceEvents?.dropped), availability
    };
    availability.warmup = warmupStates.has(warmup?.status);
    availability.events = Array.isArray(snapshot.performanceEvents?.entries);
    availability.visualViewport = result.viewport.visual !== null;
    availability.canvas = result.viewport.canvas !== null;
    for (const [scope, values] of Object.entries(result.viewport)) {
        if (values && typeof values === 'object') for (const [key, value] of Object.entries(values)) availability['viewport.' + scope + '.' + key] = value !== null;
    }
    availability['viewport.devicePixelRatio'] = result.viewport.devicePixelRatio !== null;
    if (normalizedState !== 'PLAYING') {
        // Frozen last-game FPS during a 30-minute pause is not current performance.
        for (const key of ['fps', 'p95Ms', 'p99Ms']) { result[key] = null; availability[key] = false; }
    } else if (result.fps === null) result.measurementStatus = 'unavailable';
    return result;
}

function freezeTree(value) {
    if (value && typeof value === 'object') { Object.values(value).forEach(freezeTree); Object.freeze(value); }
    return value;
}

export class DeviceRunRecorder {
    constructor({ capacity = 1800, eventCapacity = 512 } = {}) {
        if (!Number.isInteger(capacity) || capacity < 1 || capacity > 3600 || !Number.isInteger(eventCapacity) || eventCapacity < 1 || eventCapacity > 1024) throw new RangeError('Invalid evidence capacity');
        this.capacity = capacity; this.eventCapacity = eventCapacity;
        this.samples = []; this.games = new Map(); this.active = false; this.dropped = 0; this.eventCount = 0; this.eventDropped = 0;
        this.started = 0; this.observedAt = 0; this.previousObservation = null;
    }
    start(now) {
        this.samples = []; this.games.clear(); this.dropped = 0; this.eventCount = 0; this.eventDropped = 0;
        this.started = number(now) ?? 0; this.observedAt = this.started; this.previousObservation = null; this.active = true;
    }
    observe(now, state, gameNumber) {
        if (!this.active || number(now) === null || now < this.observedAt) return;
        const previous = this.previousObservation;
        if (previous && this.games.has(previous.gameNumber)) {
            const game = this.games.get(previous.gameNumber), delta = now - this.observedAt;
            game.observedWallMs += delta; game.observedStateMs[previous.state] += delta;
            game.lastElapsedMs = now - this.started;
        }
        this.observedAt = now;
        this.previousObservation = { state: stateName(state), gameNumber };
    }
    stop(now = this.observedAt) {
        if (this.previousObservation) this.observe(now, this.previousObservation.state, this.previousObservation.gameNumber);
        this.active = false;
    }
    record(now, snapshot, state, gameNumber, context = {}) {
        if (!this.active || number(now) === null || now < this.observedAt) return false;
        this.observe(now, state, gameNumber);
        if (this.samples.length >= this.capacity) { this.dropped++; this.stop(); return false; }
        const sample = safePerformanceSample(snapshot, state, now - this.started, gameNumber, context);
        let game = this.games.get(sample.gameNumber);
        if (!game && sample.gameNumber > 0) {
            game = { gameNumber: sample.gameNumber, firstElapsedMs: sample.elapsedMs, lastElapsedMs: sample.elapsedMs,
                observedWallMs: 0, observedStateMs: { PLAYING: 0, PAUSED: 0, MATH: 0, RESUME_WAIT: 0, OVER: 0, MENU: 0 },
                firstGamePlayingMs: sample.playingMs, lastGamePlayingMs: sample.playingMs, lastFrameCount: null, lastEventSequence: -1,
                sampleCount: 0, programsFirst: sample.programs, programsLast: sample.programs, eventSourceDropped: sample.eventSourceDropped };
            this.games.set(sample.gameNumber, game);
        }
        if (game) {
            const newEvents = sample.events.filter(event => event.sequence > game.lastEventSequence);
            for (const event of sample.events) game.lastEventSequence = Math.max(game.lastEventSequence, event.sequence);
            sample.events = newEvents.slice(0, this.eventCapacity - this.eventCount);
            this.eventCount += sample.events.length; this.eventDropped += newEvents.length - sample.events.length;
            if (sample.state === 'PLAYING' && sample.frameCount !== null && sample.frameCount === game.lastFrameCount) {
                sample.measurementStatus = 'unchanged';
                for (const key of ['fps', 'p95Ms', 'p99Ms']) { sample[key] = null; sample.availability[key] = false; }
            }
            game.lastFrameCount = sample.frameCount;
            if (sample.playingMs !== null) {
                if (game.firstGamePlayingMs === null) game.firstGamePlayingMs = sample.playingMs;
                game.lastGamePlayingMs = sample.playingMs;
            }
            game.programsLast = sample.programs; game.eventSourceDropped = sample.eventSourceDropped;
        } else sample.events = [];
        const previous = this.samples.at(-1);
        // One transition marker, not thousands of duplicated paused FPS rows.
        if (sample.state !== 'PLAYING' && previous?.state === sample.state && previous.gameNumber === sample.gameNumber && !sample.events.length
            && previous.programs === sample.programs && previous.playingMs === sample.playingMs
            && JSON.stringify(previous.viewport) === JSON.stringify(sample.viewport) && JSON.stringify(previous.warmup) === JSON.stringify(sample.warmup)) return false;
        this.samples.push(freezeTree(sample));
        if (game) game.sampleCount++;
        return true;
    }
    report(metadata = {}) {
        const raw = metadata.environment || {}, os = raw.userAgentReportedOS || {};
        const games = [...this.games.values()].map(game => ({ gameNumber: game.gameNumber, firstElapsedMs: game.firstElapsedMs,
            lastElapsedMs: game.lastElapsedMs, observedWallMs: game.observedWallMs, observedStateMs: { ...game.observedStateMs }, sampleCount: game.sampleCount,
            activeTime: { source: 'rendered-PLAYING-interval-counter', available: game.firstGamePlayingMs !== null && game.lastGamePlayingMs !== null,
                firstGameMs: game.firstGamePlayingMs, lastGameMs: game.lastGamePlayingMs,
                recordedDeltaMs: game.firstGamePlayingMs !== null && game.lastGamePlayingMs !== null ? Math.max(0, game.lastGamePlayingMs - game.firstGamePlayingMs) : null },
            programsFirst: game.programsFirst, programsLast: game.programsLast, eventSourceDropped: game.eventSourceDropped }));
        return { schema: 2, kind: 'device-performance-only', version: cleanVersion(metadata.version),
            environment: { userAgentReportedOS: { family: osFamilies.has(os.family) ? os.family : 'Unknown', version: osVersion(os.version), source: 'user-agent', authoritative: false },
                browserFamily: browserFamilies.has(raw.browserFamily) ? raw.browserFamily : 'Other' },
            viewport: safeViewport(metadata.viewport), samplingIntervalMs: 1000, wallElapsedMs: Math.max(0, this.observedAt - this.started), games,
            samples: this.samples.map(sample => structuredClone(sample)), capacity: this.capacity, stoppedAtCapacity: this.dropped > 0,
            eventCapacity: this.eventCapacity, eventCount: this.eventCount, eventDropped: this.eventDropped,
            limitations: 'OS/browser labels are untrusted user-agent reports, not actual OS verification. Active time is rendered PLAYING intervals; recordedDeltaMs covers the first to last observed counter in each game, not pre-record play. State durations are approximate 1Hz observations. Paused/unchanged FPS is null. Rolling p95 covers the latest 600 rendered intervals, not GPU time. Events indicate correlation, not cause. No identity, scores, answers, URL, full UA, storage or automatic upload.' };
    }
}

function captureViewport(game) {
    const visual = window.visualViewport, canvas = game?.renderer?.domElement;
    return safeViewport({ inner: { width: window.innerWidth, height: window.innerHeight }, devicePixelRatio: window.devicePixelRatio,
        visual: visual ? { width: visual.width, height: visual.height, scale: visual.scale, offsetLeft: visual.offsetLeft, offsetTop: visual.offsetTop } : null,
        canvas: canvas ? { backingWidth: canvas.width, backingHeight: canvas.height, cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight } : null });
}

export function installDeviceDiagnostics() {
    if (new URLSearchParams(location.search).get('debug') !== 'perf' || document.getElementById('device-evidence')) return;
    const recorder = new DeviceRunRecorder(), panel = document.createElement('details');
    panel.id = 'device-evidence';
    const commonStyle = 'box-sizing:border-box;z-index:9999;overflow:auto;padding:8px;background:#101c2fee;color:#eaf6ff;border:1px solid #66cce5;border-radius:8px;font:14px system-ui;';
    const summary = document.createElement('summary'); summary.textContent = '效能記錄'; panel.append(summary);
    const status = document.createElement('p'); status.setAttribute('role', 'status');
    const help = document.createElement('p');
    help.textContent = '只記效能，不記身份／成績。每秒最多一次，最多 1,800 樣本；暫停不重複記 FPS。OS 只係瀏覽器自報，下載後自行分享。';
    panel.append(status, help);
    const controls = document.createElement('div'); controls.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap'; panel.append(controls);
    const button = (label, action) => {
        const element = document.createElement('button'); element.type = 'button'; element.textContent = label;
        element.style.cssText = 'min-height:44px;padding:8px;color:white;background:#24557e;border:1px solid #83c7ec;border-radius:6px;';
        element.addEventListener('click', action); controls.append(element);
    };
    const gameIds = new WeakMap(); let nextGameNumber = 0, lastSnapshotAt = -Infinity, pending = null;
    let lastGame = null, lastState = '', lastViewport = '', autoPending = new URLSearchParams(location.search).get('record') === '1';
    const inspect = () => {
        const current = globalThis.__game, game = current && !current.disposed ? current : null;
        if (game && !gameIds.has(game)) gameIds.set(game, ++nextGameNumber);
        const state = game ? stateName(game.state) : 'MENU', gameNumber = game ? gameIds.get(game) : 0;
        const now = performance.now(), viewport = captureViewport(game);
        recorder.observe(now, state, gameNumber);
        const dock = state === 'OVER' ? document.getElementById('gameover-scroll') : null;
        const parent = dock || document.body;
        if (panel.parentElement !== parent) parent.append(panel);
        panel.style.cssText = commonStyle + (dock ? 'position:static;width:100%;max-width:100%;max-height:none;flex-shrink:0;'
            : 'position:fixed;left:calc(var(--ui-viewport-left,0px) + 8px);bottom:max(8px,env(safe-area-inset-bottom));max-width:min(420px,calc(var(--ui-viewport-width,100vw) - 16px));max-height:60dvh;');
        panel.style.display = ['PLAYING', 'MATH', 'RESUME_WAIT'].includes(state) ? 'none' : 'block';
        const latest = recorder.samples.at(-1);
        status.textContent = (recorder.active ? '記錄中' : '已停止') + ' · ' + recorder.samples.length + ' 個樣本 · 全程 ' + Math.round((recorder.observedAt - recorder.started) / 1000) + ' 秒'
            + (latest?.playingMs !== null && latest?.playingMs !== undefined ? ' · 本局有效繪圖 ' + Math.round(latest.playingMs / 1000) + ' 秒' : '');
        return { now, game, gameNumber, state, viewport };
    };
    const queueSample = () => {
        const info = inspect();
        if (!recorder.active || pending !== null || info.now - lastSnapshotAt < 1000) return;
        const viewportKey = JSON.stringify(info.viewport);
        if (info.state !== 'PLAYING' && lastGame === info.game && lastState === info.state && lastViewport === viewportKey) return;
        const capture = () => {
            pending = null;
            const current = inspect();
            if (!recorder.active || current.now - lastSnapshotAt < 1000) return;
            lastSnapshotAt = current.now;
            // Sort percentiles at most 1Hz, outside RAF, preferably idle. Never
            // do this expensive work synchronously in download/button handlers.
            let snapshot = {}, samplingError = false;
            try { snapshot = current.game?.getPerformanceSnapshot?.() || {}; }
            catch { samplingError = true; } // Evidence must never interrupt gameplay; no error text/PII is retained.
            recorder.record(current.now, snapshot, current.state, current.gameNumber, { viewport: current.viewport, samplingError });
            lastGame = current.game; lastState = current.state; lastViewport = JSON.stringify(current.viewport);
            inspect();
        };
        pending = typeof window.requestIdleCallback === 'function'
            ? { kind: 'idle', id: window.requestIdleCallback(capture, { timeout: 1000 }) }
            : { kind: 'timeout', id: window.setTimeout(capture, 0) };
    };
    button('開始新記錄', () => { autoPending = false; recorder.start(performance.now()); lastState = ''; queueSample(); });
    button('停止記錄', () => { const info = inspect(); recorder.stop(info.now); inspect(); });
    button('下載 JSON', () => {
        const info = inspect(), version = document.getElementById('version-tag')?.textContent;
        const report = recorder.report({ version, environment: userAgentEnvironment(navigator.userAgent), viewport: info.viewport });
        const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
        const link = document.createElement('a'); link.href = url; link.download = deviceReportFilename(version);
        link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    document.body.append(panel);
    const tick = () => {
        if (autoPending && globalThis.__game?.state === 'PLAYING') { autoPending = false; recorder.start(performance.now()); }
        queueSample();
    };
    let timer = setInterval(tick, 1000);
    window.addEventListener('pagehide', () => {
        inspect(); recorder.stop(performance.now()); clearInterval(timer); timer = null;
        if (pending?.kind === 'idle') window.cancelIdleCallback(pending.id);
        else if (pending) window.clearTimeout(pending.id);
        pending = null;
    });
    window.addEventListener('pageshow', () => { if (timer === null) timer = setInterval(tick, 1000); inspect(); });
    // Reparent before result controls become visible, not one timer tick later.
    const overlay = document.getElementById('gameover-overlay');
    if (overlay && typeof MutationObserver !== 'undefined') new MutationObserver(inspect).observe(overlay, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    inspect();
}

if (typeof document !== 'undefined') installDeviceDiagnostics();
