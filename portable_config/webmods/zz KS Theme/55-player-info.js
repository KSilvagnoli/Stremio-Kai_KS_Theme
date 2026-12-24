/*
 * KS Theme: player information.
 * Top centre: the current time. Top right: chips for audio, picture, frame rate and end time.
 * A chip is left out when its value is not known.
 *
 * Data: everything comes from mpv properties Stremio already observes, plus one extra: `vf`
 * (the filter list, which changes only when a filter is added, removed or toggled).
 * The frame rate is worked out, not measured: mpv's `estimated-vf-fps` changes many times a
 * second and an observer can never be removed. Kevin's and Kai's SVP scripts have fixed rules
 * for their output rate, and shownFps() below repeats them.
 */
(function () {
    'use strict';
    if (!window.KS || window.KS.playerInfo) return;
    var KS = window.KS;

    var KEY_24H = 'stremio-player-clock-24h';
    var KEY_ENABLED = 'stremio-player-clock-enabled';
    // Kai switches SVP off for 1 s on every seek; wait longer than that before believing it.
    var SVP_OFF_DELAY = 2500;
    // Dropped in this order when the window is too narrow.
    var DROP_ORDER = ['fps', 'picture', 'ends', 'offset', 'audio'];
    var CHIP_ORDER = ['audio', 'offset', 'picture', 'fps', 'ends'];

    function num(v) {
        if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
        v = Number(v);
        return isFinite(v) ? v : null;
    }

    function inPlayer() { return KS.route().indexOf('#/player') === 0; }

    /* ---------- tracks ---------- */

    function tracks() {
        var list = KS.shell.value('track-list');
        return Array.isArray(list) ? list.filter(Boolean) : [];
    }

    function videoTrack() {
        var v = tracks().filter(function (t) { return t.type === 'video' && !t.image && !t.albumart; });
        return v.filter(function (t) { return t.selected; })[0] || (v.length === 1 ? v[0] : null);
    }

    function audioTrack() {
        var a = tracks().filter(function (t) { return t.type === 'audio'; });
        var aid = KS.shell.value('aid'); // Stremio observes it; a number, or false when audio is off
        if (aid === false || aid === 'no') return null;
        var byId = num(aid) === null ? null : a.filter(function (t) { return Number(t.id) === Number(aid); })[0];
        return byId || a.filter(function (t) { return t.selected; })[0] || null;
    }

    /* ---------- picture ---------- */

    function resolutionLabel(w, h) {
        if (!w || !h) return '';
        // The longer side is the width, so portrait clips are classed sensibly too. Either side is
        // enough: scope films lose height (3840x1600), 4:3 films lose width (1440x1080).
        var a = Math.max(w, h), b = Math.min(w, h);
        if (a >= 7000 || b >= 4000) return '8K';
        if (a >= 3700 || b >= 2000) return '4K';
        if (a >= 2500 || b >= 1400) return '1440p';
        if (a >= 1880 || b >= 1000) return '1080p';
        if (a >= 1240 || b >= 690) return '720p';
        if (b >= 570) return '576p';
        if (a >= 700 || b >= 470) return '480p';
        return b + 'p';
    }

    // HDR10+ per-scene data can be missing on single frames, so remember it for the file.
    var hdr10PlusSeen = false;
    var hdr10PlusPath = null;

    function rangeLabel(params, track) {
        var gamma = String(params.gamma || '').toLowerCase();
        var hasDvProfile = track && num(track['dolby-vision-profile']) !== null;
        if (params.colormatrix === 'dolbyvision' || hasDvProfile) return 'Dolby Vision';
        if (gamma === 'pq') {
            if (num(params['scene-max-r']) > 0) hdr10PlusSeen = true;
            return hdr10PlusSeen ? 'HDR10+' : 'HDR10';
        }
        if (gamma === 'hlg') return 'HLG';
        return gamma && gamma !== 'auto' ? 'SDR' : '';
    }

    function pictureLabel() {
        var p = KS.shell.value('video-params');
        var path = KS.shell.value('path');
        if (!p || typeof p !== 'object' || path !== hdr10PlusPath) hdr10PlusSeen = false;
        hdr10PlusPath = path;
        if (!p || typeof p !== 'object') return '';
        var res = resolutionLabel(num(p.w), num(p.h));
        var range = rangeLabel(p, videoTrack());
        return [res, range].filter(Boolean).join(' ');
    }

    /* ---------- audio: same rules as UI/audio-track-info.js, shorter names ---------- */

    function channelsLabel(t) {
        var m = String(t['demux-channels'] || '').match(/^(\d)\.(\d)/);
        if (m) return m[1] + '.' + m[2];
        var n = num(t['demux-channel-count']) || num(t['audio-channels']) || 0;
        return { 1: '1.0', 2: '2.0', 3: '2.1', 6: '5.1', 7: '6.1', 8: '7.1' }[n] || (n > 0 ? n + 'ch' : '');
    }

    function formatLabel(t) {
        var codec = String(t.codec || '').toLowerCase();
        var hint = [t['codec-profile'], t['codec-desc'], t.title].filter(Boolean).join(' ').toLowerCase();
        var atmos = hint.indexOf('atmos') >= 0 || hint.indexOf('joc') >= 0;
        if (codec === 'truehd') return [atmos ? 'Dolby Atmos' : 'Dolby TrueHD', 'dolby'];
        if (codec === 'eac3') return [atmos ? 'Dolby Atmos' : 'Dolby Digital+', 'dolby'];
        if (codec === 'ac3') return ['Dolby Digital', 'dolby'];
        if (codec === 'dts') {
            if (/dts[:\-]?x/.test(hint)) return ['DTS:X', 'dts'];
            if (/dts-hd ma|hd ma|master/.test(hint)) return ['DTS-HD MA', 'dts'];
            if (/hra|high resolution/.test(hint)) return ['DTS-HD HRA', 'dts'];
            if (/dts[- ]es/.test(hint)) return ['DTS-ES', 'dts'];
            if (num(t['demux-channel-count']) >= 8) return ['DTS-HD', 'dts']; // plain DTS has no 7.1
            return ['DTS', 'dts'];
        }
        var other = { aac: 'AAC', flac: 'FLAC', opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis' }[codec];
        if (other) return [other, ''];
        if (codec.indexOf('pcm') === 0) return ['PCM', ''];
        return [codec.toUpperCase(), ''];
    }

    /* ---------- frame rate ---------- */

    function findSvp(vf) {
        return (Array.isArray(vf) ? vf : []).filter(function (f) {
            return f && (f.label === 'SVP' || f.name === 'vapoursynth');
        })[0] || null;
    }

    var svpShown = null; // the SVP filter taken to be running, or null
    var svpOffTimer = null;

    function onVf(vf) {
        var svp = findSvp(vf);
        var running = !!svp && svp.enabled !== false;
        if (svpOffTimer) { clearTimeout(svpOffTimer); svpOffTimer = null; }
        if (svp && !running && svpShown) {
            // Still in the list but switched off: most likely a seek. Removal is believed at once.
            svpOffTimer = setTimeout(function () { svpOffTimer = null; svpShown = null; schedule(); }, SVP_OFF_DELAY);
            return;
        }
        svpShown = running ? svp : null;
        schedule();
    }

    /** Other filters that change the rate: 2 for a field-doubling deinterlacer, null for unknown. */
    function otherFilterFactor(vf) {
        var factor = 1;
        (Array.isArray(vf) ? vf : []).forEach(function (f) {
            if (!f || f.enabled === false || f.label === 'SVP' || f.name === 'vapoursynth') return;
            var text = f.name + ' ' + JSON.stringify(f.params || {});
            if (/\b(bwdif|yadif)=(mode=)?(1|3|send_field)\b/.test(text)) factor = factor && factor * 2;
            else if (/\b(minterpolate|framerate|fps)\b/.test(text)) factor = null;
        });
        return factor;
    }

    /**
     * What the known SVP scripts put out for a source rate.
     *  svp_movie48: always 2x. svp_movie120: 5x for 24p, else 120. svp_movie60: 60.
     *  svp_cinema / svp_anime (Kai): 24 > 48, 25 > 50, 30 > 60, else the lower of display rate and 60.
     *  All leave the video alone above 12 megapixels or when it is already near the target.
     */
    function svpFps(file, src, pixels) {
        if (pixels > 12e6) return src;
        var target = null;
        var m = /svp_movie(\d+)\.vpy/i.exec(file);
        if (m) {
            target = Number(m[1]);
            if (target === 48) target = src * 2;
            else if (target === 120 && src >= 23.5 && src <= 24.5) target = src * 5;
        } else if (/svp_(cinema|anime)\.vpy/i.test(file)) {
            if (src >= 23.5 && src <= 24.5) target = 48;
            else if (src >= 24.9 && src <= 25.1) target = 50;
            else if (src >= 29.5 && src <= 30.5) target = 60;
            else if (src >= 54) return src;
        }
        if (!target) return null; // a script we do not know: say nothing
        return src >= target * 0.9 ? src : target;
    }

    function shownFps() {
        var track = videoTrack();
        var src = track && num(track['demux-fps']);
        if (!src || src < 1 || src > 1000) return null;
        if (svpShown) {
            var p = KS.shell.value('video-params') || {};
            // vapoursynth's options: file, buffered-frames, concurrent-frames
            return svpFps(JSON.stringify(svpShown.params || {}), src, (num(p.w) || 0) * (num(p.h) || 0));
        }
        var factor = otherFilterFactor(KS.shell.value('vf'));
        return factor ? src * factor : null;
    }

    /* ---------- time ---------- */

    function setting(key) {
        try { return localStorage.getItem(key); } catch (e) { return null; }
    }

    // Kai's setting when the user has touched it; 12-hour until then.
    function timeLabel(ms) {
        var d = new Date(ms), h = d.getHours(), m = d.getMinutes();
        var mm = (m < 10 ? '0' : '') + m;
        if (setting(KEY_24H) === 'true') return (h < 10 ? '0' : '') + h + ':' + mm;
        return (h % 12 || 12) + ':' + mm + ' ' + (h < 12 ? 'AM' : 'PM');
    }

    var heldEnd = 0;

    function endLabel(now) {
        var pos = num(KS.shell.value('time-pos'));
        var dur = num(KS.shell.value('duration'));
        var speed = num(KS.shell.value('speed'));
        if (speed === null) speed = 1; // mpv's default, until it reports one
        if (pos === null || !dur || dur <= 0 || speed <= 0) return '';
        var end = now + Math.max(0, dur - pos) / speed * 1000;
        // Ignore small wobble, so the minute does not flip back and forth.
        if (Math.abs(end - heldEnd) > 2000) heldEnd = end;
        return 'Ends ' + timeLabel(heldEnd);
    }

    /* ---------- drawing ---------- */

    function visibleRect(node) {
        var r = node && node.getBoundingClientRect();
        return r && r.width > 0 && r.height > 0 ? r : null;
    }

    /** Our nodes, put back when Stremio has rebuilt the bar. */
    function ensure(nav) {
        var clock = KS.q('.ks-player-clock', nav);
        if (!clock) {
            clock = KS.el('div', { 'class': 'ks-player-clock' });
            nav.appendChild(clock);
        }
        var box = KS.q('.ks-player-chips', nav);
        if (!box) {
            box = KS.el('div', { 'class': 'ks-player-chips', role: 'group', 'aria-label': 'Playback information' },
                CHIP_ORDER.map(function (name) {
                    var chip = KS.el('span', { 'class': 'ks-chip ks-glass', 'data-info': name }, [KS.el('b'), KS.el('span')]);
                    chip.hidden = true;
                    return chip;
                }));
            nav.appendChild(box);
        }
        // An empty item in the bar's flex row, from left of the clock to the right-hand buttons:
        // the title gives way to it, so a long title ends in "..." before it reaches the clock.
        var space = KS.q('.ks-player-space', nav);
        if (!space) space = KS.el('div', { 'class': 'ks-player-space', 'aria-hidden': 'true' });
        var buttons = Array.prototype.filter.call(nav.children, function (c) { return c.matches(KS.cls('buttons-container')); })[0] || null;
        if (space.parentNode !== nav || (buttons && space.nextElementSibling !== buttons)) nav.insertBefore(space, buttons);
        return { clock: clock, box: box, space: space, buttons: buttons };
    }

    function setText(node, text) {
        if (node.textContent !== text) node.textContent = text;
        if (node.hidden !== !text) node.hidden = !text;
    }

    function setVar(node, name, value) {
        if (node.style.getPropertyValue(name) !== value) node.style.setProperty(name, value);
    }

    function layout(nav, ui, has) {
        var clock = ui.clock, box = ui.box;
        var n = visibleRect(nav);
        if (!n) return;
        var back = visibleRect(KS.q(KS.cls('back-button-container'), nav));
        var y = back ? Math.round(back.top + back.height / 2 - n.top) + 'px' : '50%';
        setVar(clock, '--ks-info-y', y);
        setVar(box, '--ks-info-y', y);

        // Stay left of whatever button is still shown at the right end of the bar.
        var right = 40;
        KS.qa(KS.cls('buttons-container') + ' ' + KS.cls('button-container'), nav).forEach(function (b) {
            var r = visibleRect(b);
            if (r && r.left > n.left + n.width / 2 && getComputedStyle(b).visibility !== 'hidden') right = Math.max(right, n.right - r.left + 16);
        });
        setVar(box, '--ks-info-right', Math.round(right) + 'px');

        // Drop chips until the row clears the clock (or the centre line when the clock is off).
        var c = visibleRect(clock);
        var b = visibleRect(ui.buttons);
        var from = c ? c.left : n.left + n.width / 2;
        setVar(ui.space, '--ks-info-space', Math.max(0, Math.round((b ? b.left : n.right) - from + 20)) + 'px');
        var room = n.right - right - (c ? c.right : n.left + n.width / 2) - 24;
        var shown = CHIP_ORDER.filter(function (name) { return has[name]; });
        var chips = {};
        shown.forEach(function (name) {
            chips[name] = KS.q('[data-info="' + name + '"]', box);
            chips[name].hidden = false;
        });
        var widths = {};
        shown.forEach(function (name) { widths[name] = chips[name].getBoundingClientRect().width; });
        function total() {
            return shown.reduce(function (sum, name) { return sum + widths[name] + 8; }, -8);
        }
        DROP_ORDER.forEach(function (name) {
            if (shown.indexOf(name) < 0 || total() <= room) return;
            chips[name].hidden = true;
            shown.splice(shown.indexOf(name), 1);
        });
    }

    /** The audio offset set with Ctrl -/+ (56-keys.js), shown only while it isn't zero. */
    function offsetLabel() {
        var v = KS.shell.value('audio-delay');
        if (typeof v !== 'number' && KS.keys) v = KS.keys.delay();
        var ms = Math.round((v || 0) * 1000);
        return ms ? 'Audio ' + (ms > 0 ? '+' : '\u2212') + Math.abs(ms) + ' ms' : '';
    }

    function render() {
        if (!KS.enabled() || !inPlayer()) return;
        var nav = KS.q(KS.cls('player-container') + ' nav' + KS.cls('horizontal-nav-bar-container'));
        if (!nav) return;
        startObserving();

        var now = Date.now();
        var clockOn = setting(KEY_ENABLED) !== 'false'; // Kai's "Show Playback Clock & ETA"
        var audio = audioTrack();
        var fmt = audio ? formatLabel(audio) : ['', ''];
        var fps = shownFps();
        var values = {
            picture: ['', pictureLabel(), ''],
            audio: [audio ? channelsLabel(audio) : '', fmt[0], fmt[1]],
            offset: ['', offsetLabel(), ''],
            fps: ['', fps ? Math.round(fps) + ' fps' : '', ''],
            ends: ['', clockOn ? endLabel(now) : '', '']
        };

        var ui = ensure(nav);
        setText(ui.clock, clockOn ? timeLabel(now) : '');
        var has = {};
        CHIP_ORDER.forEach(function (name) {
            var chip = KS.q('[data-info="' + name + '"]', ui.box);
            var v = values[name];
            var cls = v[2] ? 'ks-' + v[2] : '';
            setText(chip.children[0], v[0]);
            setText(chip.children[1], v[1]);
            if (chip.children[1].className !== cls) chip.children[1].className = cls;
            has[name] = !!(v[0] || v[1]);
            if (!has[name] && !chip.hidden) chip.hidden = true;
        });
        layout(nav, ui, has);
    }

    var timer = null;
    function schedule() {
        if (timer === null) timer = setTimeout(function () { timer = null; render(); }, 60);
    }

    /* ---------- wiring ---------- */

    // Called once the player's bar exists: Stremio's own observers are up by then, so KS.shell
    // does not have to add second ones (they could never be removed).
    var observing = false;
    function startObserving() {
        if (observing) return;
        observing = true;
        ['video-params', 'track-list', 'duration', 'speed', 'time-pos'].forEach(function (prop) {
            // time-pos arrives every frame: only its latest value is read, once a second
            KS.shell.observe(prop, prop === 'time-pos' ? function () {} : schedule);
        });
        KS.shell.observe('vf', onVf);
    }

    KS.shell.on('mpv-prop-change', function (p) { if (p && p.name === 'aid') schedule(); });
    KS.on('ks-toggle', schedule);
    window.addEventListener('resize', schedule);
    KS.onDom(render); // also runs once a second, which drives the clock

    KS.playerInfo = { render: render };
})();
