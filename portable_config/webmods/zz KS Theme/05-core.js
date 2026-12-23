/*
 * KS Theme core. Loads before every other KS script (files run in path order).
 *
 * IMPORTANT for every KS script: Kai runs web mods at document creation, when
 * document.documentElement and document.body may not exist yet. Never touch the
 * DOM at top level. Put DOM work inside KS.ready(fn).
 */
(function () {
    'use strict';
    if (window.KS) return;

    var STORE_KEY = 'ks-theme';
    var readyFns = [];
    var isReady = false;
    var routeFns = [];
    var domFns = [];
    var domTimer = null;
    var shellListeners = {};
    var propListeners = {};
    var propValues = {};

    function safe(fn, label) {
        try { return fn(); } catch (e) { console.error('[KS] ' + (label || 'error'), e); }
    }

    var store = {
        get: function (key, fallback) {
            try {
                var v = localStorage.getItem(key);
                return v === null ? fallback : JSON.parse(v);
            } catch (e) { return fallback; }
        },
        set: function (key, value) {
            try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage can be unavailable */ }
        }
    };

    function enabled() { return store.get(STORE_KEY, 'on') !== 'off'; }

    function applyEnabled() {
        var root = document.documentElement;
        if (!root) return;
        root.classList.toggle('ks', enabled());
    }

    function setEnabled(on) {
        store.set(STORE_KEY, on ? 'on' : 'off');
        applyEnabled();
        KS.emit('ks-toggle', on);
    }

    function fireReady() {
        if (isReady) return;
        if (!document.documentElement || !document.body) return;
        isReady = true;
        applyEnabled();
        readyFns.splice(0).forEach(function (fn) { safe(fn, 'ready'); });
        startObservers();
    }

    function waitReady() {
        fireReady();
        if (isReady) return;
        document.addEventListener('DOMContentLoaded', fireReady);
        var t = setInterval(function () {
            fireReady();
            if (isReady) clearInterval(t);
        }, 25);
    }

    function route() { return location.hash || '#/'; }

    function fireRoute() {
        var r = route();
        routeFns.forEach(function (fn) { safe(function () { fn(r); }, 'route'); });
    }

    function fireDom() {
        domTimer = null;
        if (!enabled()) return;
        domFns.forEach(function (fn) { safe(fn, 'dom'); });
    }

    function scheduleDom() {
        if (domTimer === null) domTimer = setTimeout(fireDom, 40);
    }

    function startObservers() {
        new MutationObserver(scheduleDom).observe(document.documentElement, { childList: true, subtree: true });
        window.addEventListener('hashchange', function () { fireRoute(); scheduleDom(); });
        // Backups: the page can change without a mutation we see in time.
        document.addEventListener('click', scheduleDom, true);
        document.addEventListener('keyup', scheduleDom, true);
        setInterval(scheduleDom, 1000);
        fireRoute();
        scheduleDom();
    }

    /* ---- shell bridge (WebView2 host <-> page) ---- */

    function webview() { return window.chrome && window.chrome.webview; }

    function send(event, args) {
        var wv = webview();
        if (!wv) return false;
        safe(function () {
            wv.postMessage(JSON.stringify({ type: 6, object: 'transport', method: 'handleInboundJSON', args: [event, args] }));
        }, 'shell send');
        return true;
    }

    function onShellMessage(ev) {
        var msg = ev && ev.data;
        if (typeof msg === 'string') {
            try { msg = JSON.parse(msg); } catch (e) { return; }
        }
        if (!msg || !Array.isArray(msg.args)) return;
        var name = msg.args[0];
        var payload = msg.args[1];
        (shellListeners[name] || []).forEach(function (fn) { safe(function () { fn(payload); }, 'shell listener'); });
        if (name === 'mpv-prop-change' && payload && payload.name) {
            propValues[payload.name] = payload.data;
            (propListeners[payload.name] || []).forEach(function (fn) { safe(function () { fn(payload.data); }, 'prop listener'); });
        }
    }

    // Properties Stremio's own player already observes: their changes reach us without asking.
    var STREMIO_OBSERVED = { 'time-pos': 1, 'duration': 1, 'pause': 1, 'speed': 1, 'video-params': 1, 'track-list': 1 };
    var requested = {};

    function requestProp(prop) {
        if (requested[prop]) return;
        requested[prop] = true;
        if (!STREMIO_OBSERVED[prop]) { send('mpv-observe-prop', prop); return; }
        // Give Stremio's own stream a moment; ask once only if no value has shown up.
        setTimeout(function () { if (!(prop in propValues)) send('mpv-observe-prop', prop); }, 1500);
    }

    function hookShell() {
        var wv = webview();
        if (!wv || wv.__ksHooked) return !!wv;
        wv.__ksHooked = true;
        wv.addEventListener('message', onShellMessage);
        return true;
    }

    var bus = {};

    var KS = {
        version: '0.1.0',
        store: store,
        enabled: enabled,
        setEnabled: setEnabled,
        /** Run fn once the document has a root element and a body. */
        ready: function (fn) { if (isReady) safe(fn, 'ready'); else readyFns.push(fn); },
        /** fn(hash) now (after ready) and on every route change. */
        onRoute: function (fn) { routeFns.push(fn); if (isReady) safe(function () { fn(route()); }, 'route'); },
        /** fn() after DOM changes, throttled (about 25 per second at most). Must be idempotent. */
        onDom: function (fn) { domFns.push(fn); if (isReady) scheduleDom(); },
        route: route,
        /** Selector for one of Stremio's hashed class names: KS.cls('meta-item-container') */
        cls: function (name) { return '[class*="' + name + '-"]'; },
        q: function (sel, root) { return (root || document).querySelector(sel); },
        qa: function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); },
        /** Create an element: KS.el('div', {class: 'ks-chip', text: '4K'}, [children]) */
        el: function (tag, attrs, children) {
            var node = document.createElement(tag);
            Object.keys(attrs || {}).forEach(function (k) {
                if (k === 'text') node.textContent = attrs[k];
                else if (k === 'class') node.className = attrs[k];
                else node.setAttribute(k, attrs[k]);
            });
            (children || []).forEach(function (c) { if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
            return node;
        },
        on: function (name, fn) { (bus[name] = bus[name] || []).push(fn); },
        emit: function (name, data) { (bus[name] || []).forEach(function (fn) { safe(function () { fn(data); }, 'bus'); }); },
        shell: {
            available: function () { return !!webview(); },
            send: send,
            on: function (name, fn) { hookShell(); (shellListeners[name] = shellListeners[name] || []).push(fn); },
            /**
             * Watch an mpv property. fn(value) on every change, and at once if a value is already known.
             * The shell never removes or de-duplicates observers, so a property is requested at most
             * once per page load, and not at all when Stremio already observes it and a value arrives.
             */
            observe: function (prop, fn) {
                hookShell();
                (propListeners[prop] = propListeners[prop] || []).push(fn);
                if (prop in propValues) safe(function () { fn(propValues[prop]); }, 'prop listener');
                requestProp(prop);
            },
            value: function (prop) { return propValues[prop]; }
        }
    };

    window.KS = KS;

    // Ctrl+Alt+K switches the whole theme off and on without restarting Kai.
    window.addEventListener('keydown', function (e) {
        if (e.ctrlKey && e.altKey && (e.key === 'k' || e.key === 'K')) {
            e.preventDefault();
            setEnabled(!enabled());
        }
    }, true);

    var hookTimer = setInterval(function () { if (hookShell()) clearInterval(hookTimer); }, 250);
    waitReady();
})();
