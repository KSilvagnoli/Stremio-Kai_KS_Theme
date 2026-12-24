/* KS Theme: keyboard shortcuts
 *
 *   Ctrl -   audio earlier by 100 ms        (in the player)
 *   Ctrl +   audio later by 100 ms          (Ctrl = on the number row, or numpad +)
 *   Ctrl 0   audio offset back to zero      (in the player; elsewhere it still resets the page zoom)
 *   Ctrl [   zoom the interface out
 *   Ctrl ]   zoom the interface in
 *   Ctrl \   zoom back to 100%
 *
 * Ctrl - and Ctrl + no longer zoom the page anywhere, so a stray press can't shrink Kai.
 */
(function () {
    'use strict';
    if (!window.KS) return;

    var STEP = 0.1;
    var ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
    var ZOOM_KEY = 'ks-ui-zoom';

    function inPlayer() { return !!KS.q(KS.cls('player-container')); }

    /* ---- audio offset ---- */

    var delay = 0;
    var observing = false;
    function watch() {
        if (observing) return;
        observing = true;
        KS.shell.observe('audio-delay', function (v) {
            if (typeof v === 'number' && isFinite(v)) delay = v;
            if (KS.playerInfo) KS.playerInfo.render();
        });
    }

    function label(v) {
        var ms = Math.round(v * 1000);
        if (!ms) return 'Audio offset 0 ms';
        return 'Audio ' + (ms > 0 ? '+' : '\u2212') + Math.abs(ms) + ' ms ' + (ms > 0 ? '(later)' : '(earlier)');
    }

    function setDelay(v) {
        v = Math.round(v * 10) / 10;
        if (Math.abs(v) < 1e-9) v = 0;
        delay = v;
        KS.shell.send('mpv-command', ['set', 'audio-delay', String(v)]);
        KS.shell.send('mpv-command', ['show-text', label(v), '1500']);
        if (KS.playerInfo) KS.playerInfo.render();
    }

    /* ---- interface zoom (CSS zoom on the page, saved between starts) ---- */

    function zoomNow() {
        var z; try { z = parseFloat(localStorage.getItem(ZOOM_KEY)); } catch (e) {}
        return z > 0 ? z : 1;
    }
    function applyZoom(z) {
        var root = document.documentElement;
        if (!root) return;
        root.style.zoom = z === 1 ? '' : String(z);
    }
    function setZoom(z) {
        try { localStorage.setItem(ZOOM_KEY, String(z)); } catch (e) {}
        applyZoom(z);
        window.dispatchEvent(new Event('resize'));
    }
    function stepZoom(dir) {
        var z = zoomNow(), i;
        if (dir > 0) { for (i = 0; i < ZOOMS.length && ZOOMS[i] <= z + 0.001; i++); setZoom(ZOOMS[Math.min(i, ZOOMS.length - 1)]); }
        else { for (i = ZOOMS.length - 1; i >= 0 && ZOOMS[i] >= z - 0.001; i--); setZoom(ZOOMS[Math.max(i, 0)]); }
    }

    /* ---- keys ---- */

    function onKey(e) {
        if (!e.ctrlKey || e.altKey || e.metaKey) return;
        var c = e.code, act = null;
        if (c === 'Minus' || c === 'NumpadSubtract') act = 'earlier';
        else if (c === 'Equal' || c === 'NumpadAdd') act = 'later';
        else if (c === 'Digit0' || c === 'Numpad0') act = inPlayer() ? 'reset' : null; // elsewhere: Kai's own zoom reset
        else if (c === 'BracketLeft') act = 'zoom-out';
        else if (c === 'BracketRight') act = 'zoom-in';
        else if (c === 'Backslash') act = 'zoom-reset';
        if (!act) return;

        e.preventDefault();
        e.stopImmediatePropagation();
        if (act === 'zoom-out') return stepZoom(-1);
        if (act === 'zoom-in') return stepZoom(1);
        if (act === 'zoom-reset') return setZoom(1);
        if (!inPlayer() || !KS.enabled()) return;
        watch();
        if (act === 'earlier') setDelay(delay - STEP);
        else if (act === 'later') setDelay(delay + STEP);
        else setDelay(0);
    }

    window.addEventListener('keydown', onKey, true);
    KS.ready(function () { applyZoom(zoomNow()); });
    applyZoom(zoomNow());

    KS.keys = { delay: function () { return delay; }, label: label, watch: watch };
})();
