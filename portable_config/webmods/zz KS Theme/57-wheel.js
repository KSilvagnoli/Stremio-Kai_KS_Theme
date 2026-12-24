/* KS Theme: mouse wheel in the player
 *
 *   over the timeline:  wheel up = Right arrow (skip ahead), wheel down = Left arrow (skip back),
 *                       with Stremio's own skip length (Shift + wheel uses the short one, like Shift + arrow)
 *   anywhere else:      Stremio's volume, unchanged (5 per step)
 */
(function () {
    'use strict';
    if (!window.KS) return;

    const NOTCH = 50;          // a mouse notch is ~100; a touchpad sends many small ones
    const MIN_GAP = 90;        // ms between skips, so a fast spin doesn't stack up dozens
    let sum = 0, last = 0;

    const inPlayer = () => KS.route().startsWith('#/player');
    const overTimeline = (t) => t && t.closest && t.closest('[class*="seek-bar-container-"]');

    function press(code, shift) {
        const opts = { key: code, code: code, keyCode: code === 'ArrowRight' ? 39 : 37, shiftKey: !!shift, bubbles: true, cancelable: true };
        window.dispatchEvent(new KeyboardEvent('keydown', opts));
        window.dispatchEvent(new KeyboardEvent('keyup', opts));
    }

    function onWheel(e) {
        if (!KS.enabled() || !inPlayer() || e.ctrlKey || !overTimeline(e.target)) return;
        // Ours alone: Stremio's window listener would change the volume as well.
        e.preventDefault();
        e.stopImmediatePropagation();
        const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;   // lines -> pixels
        if (Math.sign(dy) !== Math.sign(sum)) sum = 0;
        sum += dy;
        if (Math.abs(sum) < NOTCH) return;
        const now = Date.now();
        const up = sum < 0;
        sum = 0;
        if (now - last < MIN_GAP) return;
        last = now;
        press(up ? 'ArrowRight' : 'ArrowLeft', e.shiftKey);
    }

    window.addEventListener('wheel', onWheel, { capture: true, passive: false });
})();
