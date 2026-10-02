// Injected ONLY into the public device-test artifact, never the normal game.
// Use the existing validators/renderers, but replace every exported transport.
(function () {
    'use strict';
    const cloud = globalThis.MathSurvivalCloud;
    if (!cloud) throw new Error('Staging safety adapter must load after cloud-core');
    const denied = async () => { throw new Error('Device staging: cloud submission is disabled'); };
    const requestAction = async action => {
        if (action === 'getGameData') return cloud.normalizeGameData({});
        if (action === 'getLeaderboard') return [];
        return denied();
    };
    globalThis.MathSurvivalCloud = Object.freeze({ ...cloud, PROVIDER: 'device-staging', GAS_URL: '',
        SUPABASE_URL: '', requestAction, requestGasAction: requestAction,
        requestSupabaseAction: denied, fetchJson: denied, buildActionUrl: () => { throw new Error('Cloud disabled'); } });
    globalThis.MathSurvivalDeviceStaging = true;
    const install = () => {
        const fillTestIdentity = () => {
            for (const [id, value] of [['login-class', 'TEST'], ['login-sid', '00']]) {
                const input = document.getElementById(id);
                if (input) { input.value = value; input.readOnly = true; }
            }
        };
        fillTestIdentity();
        // The classic client intentionally clears its login form on return.
        // Its staging-only readonly synthetic identity must then be restored.
        if (typeof globalThis.returnToMenu === 'function') {
            const returnToMenu = globalThis.returnToMenu;
            globalThis.returnToMenu = function (...args) {
                try { return returnToMenu.apply(this, args); }
                finally { fillTestIdentity(); }
            };
            const form = document.getElementById('submit-form');
            if (form) {
                const back = document.createElement('button');
                back.type = 'button'; back.id = 'device-staging-return';
                back.textContent = '測試完成，返回主選單';
                back.style.cssText = 'min-height:44px;padding:12px;font-size:18px';
                back.addEventListener('click', () => globalThis.returnToMenu());
                form.append(back);
            }
        }
        const style = document.createElement('style');
        style.textContent = '#btn-submit-score,button[onclick*="submitScore"]{display:none!important}';
        document.head.append(style);
        const note = document.createElement('p');
        note.id = 'device-staging-notice';
        note.textContent = '獨立效能測試版 · TEST/00 · 雲端排行榜及上傳已停用';
        note.style.cssText = 'box-sizing:border-box;position:fixed;top:var(--ui-viewport-top,0px);left:var(--ui-viewport-left,0px);width:var(--ui-viewport-width,100%);z-index:9999;margin:0;padding:calc(3px + env(safe-area-inset-top)) max(6px,env(safe-area-inset-right)) 3px max(6px,env(safe-area-inset-left));background:#173347;color:#d4f5ff;font:11px/1.35 system-ui;text-align:center;pointer-events:none';
        document.body.append(note);
        // Keep the safety warning, but reserve its actual wrapped/safe-area height
        // in the game's overlays. This is layout-only; cloud denial stays above.
        let bannerHeight = -1;
        const measureNotice = () => {
            const height = Math.ceil(note.getBoundingClientRect?.().height || 0);
            if (height === bannerHeight) return;
            bannerHeight = height;
            document.documentElement?.style?.setProperty('--staging-banner-height', `${height}px`);
        };
        if (typeof ResizeObserver !== 'undefined') new ResizeObserver(measureNotice).observe(note);
        globalThis.addEventListener?.('resize', measureNotice, { passive: true });
        globalThis.addEventListener?.('pageshow', measureNotice, { passive: true });
        globalThis.visualViewport?.addEventListener('resize', measureNotice, { passive: true });
        measureNotice();
        document.addEventListener('click', event => {
            if (event.target.closest?.('#btn-submit-score,button[onclick*="submitScore"]')) {
                event.preventDefault(); event.stopImmediatePropagation();
            }
        }, true);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once: true });
    else install();
})();
