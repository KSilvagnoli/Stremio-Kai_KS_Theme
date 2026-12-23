/*
 * KS Theme: player. Adds the Cast button to the control bar and mirrors the cast
 * panel's state on it. The panel itself listens for 'ks-cast-toggle' and reports
 * back with 'ks-cast-state' (true = open).
 *
 * The button carries Stremio's button-container class on purpose: Kai's arrow and
 * gamepad navigation selects by it, and Kai's skip-button click zone leaves it alone.
 */
(function () {
    'use strict';
    if (!window.KS || window.KsPlayerBar) return;
    window.KsPlayerBar = true;

    var KS = window.KS;
    var MENU = '.control-bar-container-xsWA7 [class*="control-bar-buttons-menu-container-"]';
    var AUDIO_ICON = 'path[d^="M57.48 223.57"]';
    var ICON = '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"></circle><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"></path><circle cx="17" cy="9" r="2.4"></circle><path d="M16.5 13.6c2.6.2 4.5 2 4.5 4.6"></path></svg>';

    var button = null;
    var open = false;

    function reflect() {
        if (button && button.getAttribute('aria-pressed') !== String(open)) {
            button.setAttribute('aria-pressed', String(open));
        }
    }

    function build() {
        var b = KS.el('button', {
            type: 'button',
            id: 'ks-cast-button',
            'class': 'control-bar-button-FQUsj button-container-zVLH6',
            'aria-label': 'Cast',
            'aria-pressed': 'false',
            title: 'Cast and crew',
            // -1 like its neighbours: with 0, ArrowUp/Down (volume) would pull focus here
            tabindex: '-1'
        });
        b.innerHTML = ICON;
        // like Stremio's own buttons: a mouse click must not leave focus here,
        // or the next Space press (play/pause) would also toggle the panel
        b.addEventListener('mousedown', function (e) { e.preventDefault(); });
        b.addEventListener('click', function () { KS.emit('ks-cast-toggle'); });
        // Enter/Space on the focused button must not also reach the player or mpv
        b.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat) b.click();
        });
        return b;
    }

    function findAudioButton(menu) {
        var node = menu.querySelector(AUDIO_ICON);
        while (node && node.parentNode !== menu) node = node.parentNode;
        return node;
    }

    function place() {
        var menu = KS.q(MENU);
        if (!menu) return;
        if (!button) button = build();
        var audio = findAudioButton(menu);
        if (audio) {
            if (button.parentNode !== menu || button.nextSibling !== audio) menu.insertBefore(button, audio);
        } else if (button.parentNode !== menu) {
            menu.insertBefore(button, menu.lastElementChild);
        }
        reflect();
    }

    /* ---- bar width: drag either side edge, it grows and shrinks around its centre ---- */

    var BAR = '.control-bar-container-xsWA7';
    var WIDTH_KEY = 'ks-player-bar-width';      // share of the window width; 0 means the default
    var grips = null;
    var drag = null;

    function applyWidth(share) {
        var root = document.documentElement;
        if (!root) return;
        if (share) root.style.setProperty('--ks-bar-w-user', (share * 100).toFixed(2) + 'vw');
        else root.style.removeProperty('--ks-bar-w-user');
    }

    function shareFor(px) {
        var vw = window.innerWidth || 1;
        var max = Math.max(200, vw - 80);
        var min = Math.min(520, max);
        return Math.max(min, Math.min(max, px)) / vw;
    }

    function buildGrip(side) {
        var g = KS.el('div', {
            'class': 'ks-bar-grip is-' + side,
            'aria-hidden': 'true',
            title: 'Drag to resize. Double-click to reset.'
        });
        g.addEventListener('pointerdown', function (e) {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            drag = { id: e.pointerId, share: 0 };
            try { g.setPointerCapture(e.pointerId); } catch (err) { /* capture is a nicety */ }
            g.classList.add('is-dragging');
        });
        g.addEventListener('pointermove', function (e) {
            if (!drag || e.pointerId !== drag.id) return;
            var bar = g.parentNode;
            var r = bar && bar.getBoundingClientRect();
            var centre = r ? r.left + r.width / 2 : window.innerWidth / 2;
            drag.share = shareFor(Math.abs(e.clientX - centre) * 2);
            applyWidth(drag.share);
        });
        function end(e) {
            if (!drag) return;
            if (drag.share) KS.store.set(WIDTH_KEY, drag.share);
            drag = null;
            g.classList.remove('is-dragging');
            try { g.releasePointerCapture(e.pointerId); } catch (err) { /* already released */ }
        }
        g.addEventListener('pointerup', end);
        g.addEventListener('pointercancel', end);
        g.addEventListener('dblclick', function (e) {
            e.preventDefault();
            e.stopPropagation();
            KS.store.set(WIDTH_KEY, 0);
            applyWidth(0);
        });
        // the grip must not act as a click on the player (play/pause) or reach Kai's click zones
        ['click', 'mousedown', 'mouseup'].forEach(function (type) {
            g.addEventListener(type, function (e) { e.stopPropagation(); });
        });
        return g;
    }

    function placeGrips() {
        var bar = KS.q(BAR);
        if (!bar) return;
        if (!grips) grips = [buildGrip('left'), buildGrip('right')];
        grips.forEach(function (g) { if (g.parentNode !== bar) bar.appendChild(g); });
    }

    KS.ready(function () { applyWidth(KS.store.get(WIDTH_KEY, 0)); });
    KS.onDom(placeGrips);

    KS.on('ks-cast-state', function (state) {
        open = !!state;
        reflect();
    });

    KS.onRoute(function (hash) {
        if (hash.indexOf('#/player') !== 0) {
            open = false;
            reflect();
        }
    });

    KS.onDom(place);
})();
