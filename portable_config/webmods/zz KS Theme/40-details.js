/*
 * KS Theme: details page (movies, series, episodes) and the stream picker.
 *
 *  - one metadata line (genres, year, runtime, IMDb, quality badges)
 *  - "Cast and crew" pill, emits KS event 'ks-open-cast' { type, id, name, people }
 *  - primary action pill (plays the best match, or opens the next episode)
 *  - stream rows: parses the add-on's free-form text into quality / HDR / audio / size
 *
 * React owns every row and button. We only add our own nodes beside its nodes
 * (class ks-d-*) and data-ks-* attributes; 40-details.css hides the originals.
 *
 * The parser part has no DOM use and can be loaded in node: require('./40-details.js').
 */
(function () {
    'use strict';

    /* =====================================================================
     * 1. Stream text parser
     * ===================================================================== */

    var SMALL_CAPS = {
        'ᴀ': 'A', 'ʙ': 'B', 'ᴄ': 'C', 'ᴅ': 'D', 'ᴇ': 'E', 'ꜰ': 'F', 'ɢ': 'G', 'ʜ': 'H', 'ɪ': 'I', 'ᴊ': 'J', 'ᴋ': 'K',
        'ʟ': 'L', 'ᴍ': 'M', 'ɴ': 'N', 'ᴏ': 'O', 'ᴘ': 'P', 'ʀ': 'R', 'ꜱ': 'S', 'ᴛ': 'T', 'ᴜ': 'U', 'ᴠ': 'V', 'ᴡ': 'W',
        'ʏ': 'Y', 'ᴢ': 'Z'
    };
    var FLAG_LANG = {
        GB: 'EN', US: 'EN', AU: 'EN', CA: 'EN', ES: 'ES', MX: 'ES', AR: 'ES', IT: 'IT', FR: 'FR', DE: 'DE', PT: 'PT', BR: 'PT',
        RU: 'RU', UA: 'UK', JP: 'JA', KR: 'KO', IN: 'HI', CN: 'ZH', TW: 'ZH', HK: 'ZH', PL: 'PL', NL: 'NL', SE: 'SV', NO: 'NO',
        DK: 'DA', FI: 'FI', TR: 'TR', GR: 'EL', CZ: 'CS', HU: 'HU', RO: 'RO', SA: 'AR', IL: 'HE', TH: 'TH', VN: 'VI'
    };
    var WORD_LANG = [
        ['EN', /\b(?:eng|english)\b/i], ['ES', /\b(?:spanish|latino|castellano|español|esp)\b/i],
        ['IT', /\b(?:ita|italian)\b/i], ['FR', /\b(?:french|truefrench|vff|vfq|vf2)\b/i], ['DE', /\b(?:german|deutsch)\b/i],
        ['PT', /\b(?:portuguese|dublado)\b/i], ['HI', /\bhindi\b/i], ['JA', /\bjapanese\b/i], ['KO', /\bkorean\b/i],
        ['RU', /\b(?:russian|rus)\b/i]
    ];

    var SIZE_RE = /(\d+(?:[.,]\d+)*)\s*(t|g|m)(?:i?b|o)\b(?!\s*(?:\/\s*s|ps))/i;
    var RATE_RE = /(\d+(?:[.,]\d+)?)\s*(m|k)(?:bps|bit\/s|b\/s|bits?\/s)\b/i;
    var TECH_RE = /\d{3,4}[pi]\b|\b(?:4k|uhd|remux|blu-?ray|b[dr]rip|web-?(?:dl|rip)|hdtv|hdr|x26[45]|h\.?26[45]|hevc)\b|[|•]/i;

    function clean(s) {
        s = String(s || '');
        if (s.normalize) s = s.normalize('NFKC');
        return s.replace(/[ᴀ-ᴢʀʏʙɢʜɪɴʟꜰꜱ]/g, function (c) { return SMALL_CAPS[c] || c; }).replace(/\u200b|\ufe0f/g, '');
    }

    /** In "Charlottes.Web.2006.1080p..." the title part can look like a tag. Drop it. */
    function dropTitle(line) {
        var m = /(?:^|[^\d])((?:19|20)\d\d(?!\d|p|i\b| ?x ?\d)|S\d{1,2}[ ._-]?E\d{1,3}\b|S\d{1,2}\b)/i.exec(line);
        if (!m || m.index < 1) return line;
        return TECH_RE.test(line.slice(0, m.index)) ? line : line.slice(m.index);
    }

    function toNumber(s) {
        if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) return parseFloat(s.replace(/,/g, ''));
        return parseFloat(s.replace(',', '.'));
    }

    function findSize(text) {
        // a size marked as the file's own wins over the first number (some add-ons list the pack first)
        var marked = /(?:💾|file ?size:?|\bsize:?)\s*([^\n]{0,24})/i.exec(text);
        var m = (marked && SIZE_RE.exec(marked[1])) || SIZE_RE.exec(text);
        if (!m) return null;
        var unit = m[2].toLowerCase();
        var bytes = toNumber(m[1]) * Math.pow(1024, unit === 't' ? 4 : unit === 'g' ? 3 : 2);
        return bytes > 0 ? bytes : null;
    }

    function findResolution(t) {
        var m = /(?:^|[^\d])(4320|2160|1440|1080|720|576|540|480|360|240)[ ]?([pi])(?![a-z0-9])/i.exec(t);
        var n = m ? parseInt(m[1], 10) : 0;
        var label = m ? m[1] + m[2].toLowerCase() : null;
        if (!n) {
            if (/\b8k\b/i.test(t)) n = 4320;
            else if (/\b(?:4k|uhd|2160)\b|3840\s*x\s*\d{4}/i.test(t)) n = 2160;
            else if (/\b(?:2k|qhd)\b|2560\s*x\s*1440/i.test(t)) { n = 1440; label = '1440p'; }
            else if (/\b(?:fhd|full[ .-]?hd)\b|1920\s*x\s*\d{3,4}/i.test(t)) { n = 1080; label = '1080p'; }
            else if (/1280\s*x\s*\d{3}/i.test(t)) { n = 720; label = '720p'; }
        }
        if (n === 4320) label = '8K';
        if (n === 2160) label = '4K';
        return n ? { height: n, label: label } : null;
    }

    function findSource(t) {
        if (/\b(?:hd|hq|clean)?-?cam(?:rip)?\b/i.test(t)) return 'Cam';
        if (/\b(?:hd-?ts|telesync|ts-?rip|pdvd|predvd(?:rip)?)\b/i.test(t) || /[ ._[(-]TS[ ._\])-]/.test(t)) return 'Telesync';
        if (/\b(?:hd-?tc|telecine)\b/i.test(t)) return 'Telecine';
        if (/\b(?:dvd|bd|web)?-?(?:scr|screener)\b/i.test(t)) return 'Screener';
        if (/\b(?:bd-?)?remux\b/i.test(t)) return 'Remux';
        if (/\bblu[ .-]?ray\b|\b(?:uhd)?b[dr]-?(?:rip|mv)\b|\bbd(?:25|50|66|100)?\b/i.test(t)) return 'Blu-ray';
        if (/\bweb[ .-]?dl\b/i.test(t)) return 'Web';
        if (/\bweb[ .-]?rip\b/i.test(t)) return 'WebRip';
        if (/\bweb\b/i.test(t)) return 'Web';
        if (/\b(?:hdtv|pdtv|uhdtv|dsr|satrip|tv-?rip|dvb)\b/i.test(t)) return 'HDTV';
        if (/\bhd-?rip\b/i.test(t)) return 'HDRip';
        if (/\bdvd(?:[ .-]?(?:rip|r|5|9))?\b/i.test(t)) return 'DVD';
        return null;
    }

    function findHdr(t) {
        var out = [];
        if (/hdr[ .-]?10[ ]?(?:\+|plus\b|p\b)/i.test(t)) out.push('HDR10+');
        else if (/hdr[ .-]?10(?!\d)/i.test(t)) out.push('HDR10');
        else if (/\b(?:dv)?hdr\b/i.test(t)) out.push('HDR');
        else if (/\bhlg\b/i.test(t)) out.push('HLG');
        if (/dolby[ .-]?vision|\bdovi\b|\bdv(?:hdr\w*)?\b|\bdv[ .-]?p\d\b/i.test(t)) out.push('Dolby Vision');
        if (!out.length && /\bsdr\b/i.test(t)) out.push('SDR');
        return out;
    }

    function findChannels(t) {
        var best = 0, label = null, m;
        function take(main, sub, top) {
            var v = main * 10 + sub + (top || 0) / 10;
            if (v > best) { best = v; label = main + '.' + sub + (top ? '.' + top : ''); }
        }
        var anywhere = /(?:^|[^\d.v])(7\.1|6\.1|5\.1|2\.1|2\.0)(?:\.([246]))?(?!\d|\.\d)/gi;
        while ((m = anywhere.exec(t))) take(+m[1][0], +m[1][2], +m[2] || 0);
        // "TrueHD.7.1", "DDP5 1", "AAC 1.0": these need the codec right in front
        var after = /(?:ddp?a?|dd\+|e?-?ac-?3|aac|truehd|atmos|dts(?:-?(?:hd|x|es))?|\bma|\bhra|flac|l?pcm|opus|mp3)[ ._-]{0,2}([1-7])[ .]([01])(?!\d|\.\d)/gi;
        while ((m = after.exec(t))) take(+m[1], +m[2]);
        if (!label && (m = /\b([268])[ ]?ch\b/i.exec(t))) label = { 2: '2.0', 6: '5.1', 8: '7.1' }[m[1]];
        if (!label && /\bstereo\b/i.test(t)) label = '2.0';
        if (!label && /\bmono\b/i.test(t)) label = '1.0';
        return label;
    }

    /** rank: 3 lossless with height, 2 lossless, 1 Atmos over lossy, 0 the rest */
    function findAudio(t) {
        function has(re) { return new RegExp('(?:^|[^a-z])(?:' + re + ')(?![a-z])', 'i').test(t); }
        var atmos = has('atmos|ddpa|dd\\+a');
        var ddp = has('ddpa?|e-?ac-?3|dolby digital plus') || /(?:^|[^a-z])(?:dd|dolby digital)\+/i.test(t);
        if (has('true[ .-]?hd')) return audio('Dolby TrueHD' + (atmos ? ' Atmos' : ''), 'dolby', atmos ? 3 : 2);
        if (/dts[ .:-]{0,2}x(?![a-z0-9])/i.test(t)) return audio('DTS:X', 'dts', 3);
        if (/dts[ .-]?(?:hd)?[ .-]{0,3}(?:ma(?![a-z])|master)/i.test(t)) return audio('DTS-HD MA', 'dts', 2);
        if (atmos) return audio(ddp ? 'Dolby Digital+ Atmos' : 'Dolby Atmos', 'dolby', 1);
        if (has('flac')) return audio('FLAC', 'other', 2);
        if (has('l?pcm')) return audio('PCM', 'other', 2);
        if (/dts[ .-]?(?:hd|hra?(?![a-z]))/i.test(t)) return audio('DTS-HD', 'dts', 0);
        if (has('dts(?:-es)?')) return audio('DTS', 'dts', 0);
        if (ddp) return audio('Dolby Digital+', 'dolby', 0);
        if (has('ac-?3|dd|dolby digital')) return audio('Dolby Digital', 'dolby', 0);
        if (has('(?:he-?)?aac')) return audio('AAC', 'other', 0);
        if (has('opus')) return audio('Opus', 'other', 0);
        if (has('mp3')) return audio('MP3', 'other', 0);
        return null;
    }
    function audio(name, family, rankValue) { return { name: name, family: family, rank: rankValue }; }

    function findCodec(t) {
        if (/\bav1\b/i.test(t)) return 'AV1';
        if (/\bhevc|\b[xh][ .]?265/i.test(t)) return 'HEVC';
        if (/\bavc\b|\b[xh][ .]?264/i.test(t)) return 'H.264';
        if (/\bvc-?1\b/i.test(t)) return 'VC-1';
        if (/\b(?:xvid|divx)\b/i.test(t)) return 'XviD';
        if (/\bmpeg-?2\b/i.test(t)) return 'MPEG-2';
        return null;
    }

    function findLanguages(raw, t) {
        var out = [];
        function add(l) { if (l && out.indexOf(l) < 0) out.push(l); }
        var audioLines = raw.split('\n').filter(function (l) { return !/^\s*(?:📝|🔤|💬|subs?\b|subtitles?\b)/iu.test(l); }).join('\n');
        (audioLines.match(/[\u{1F1E6}-\u{1F1FF}]{2}/gu) || []).forEach(function (f) {
            var cc = Array.from(f).map(function (c) { return String.fromCharCode(c.codePointAt(0) - 0x1F1E6 + 65); }).join('');
            add(FLAG_LANG[cc] || cc);
        });
        if (!out.length) {
            var noSubs = t.replace(/\b[a-z]+[ ._-]*(?:e?subs?|subbed|subtitles?)\b|\bsubs?(?:titles?)?[ ._:-]+[a-z]+\b/gi, ' ');
            WORD_LANG.forEach(function (w) { if (w[1].test(noSubs)) add(w[0]); });
        }
        if (out.length < 2 && /\bmulti\b/i.test(t)) add('Multi');
        else if (out.length < 2 && /\bdual(?:[ ._-]?audio)?\b/i.test(t)) add('Dual audio');
        return out;
    }

    /**
     * parse({ name, description, filename, videoSize }) -> plain facts, null / [] where the text does not say.
     * `enough` is false when the text gives too little for a structured row.
     */
    function parse(input) {
        var raw = clean([input.name, input.description, input.filename].filter(Boolean).join('\n'));
        var size = findSize(raw);
        var rate = RATE_RE.exec(raw);
        var t = raw.split('\n').map(dropTitle).join('\n')
            .replace(/_/g, ' ')
            .replace(new RegExp(RATE_RE.source, 'gi'), ' ')
            .replace(new RegExp(SIZE_RE.source, 'gi'), ' ')
            .replace(/(?:imdb|tmdb|rating|⭐|★)\s*:?\s*\d+(?:\.\d+)?/giu, ' ')
            .replace(/\.(?:mkv|mp4|avi|m2ts|ts|m4v|mov|wmv|iso)(?![a-z0-9])/gi, ' ');
        var res = findResolution(t);
        var source = findSource(t);
        var upscaled = /\b(?:ai[ ._-]?)?upscaled?\b/i.test(t);
        var seed = /(?:👤|👥|🌱|\bseed(?:er)?s?\b\s*:?)\s*(\d[\d,]*)/iu.exec(raw) || /\b(\d[\d,]*)\s*seed(?:er)?s?\b/i.exec(raw);
        var cached = null;
        if (/\buncached\b|\bnot cached\b|⏳|⬇|\[[A-Z]{2,3} download\]/i.test(raw)) cached = false;
        else if (/\bcached\b|⚡|\[[A-Z]{2,3}\+\]/i.test(raw)) cached = true;
        if (!res && /^(?:DVD|Cam|Telesync|Telecine|Screener)$/.test(source || '')) res = { height: 480, label: 'SD' };
        return {
            height: res ? res.height : 0,
            quality: res ? res.label : null,
            source: upscaled ? 'Upscale' : source,
            upscaled: upscaled,
            hdr: findHdr(t),
            audio: findAudio(t),
            channels: findChannels(t),
            codec: findCodec(t),
            size: size || (input.videoSize > 0 ? input.videoSize : null),
            mbps: rate ? toNumber(rate[1]) / (rate[2].toLowerCase() === 'k' ? 1000 : 1) : null,
            seeders: seed ? parseInt(seed[1].replace(/,/g, ''), 10) : null,
            cached: cached,
            languages: findLanguages(raw, t),
            enough: !!res
        };
    }

    /* ---- wording ---- */

    function hdrText(p) {
        if (p.hdr.length) return p.hdr.join(' · ');
        // Release names mention range only when it is not SDR. Safe up to 1080p, a guess at 4K, so say so there.
        return p.height > 1080 ? 'HDR not listed' : 'SDR';
    }
    function audioText(p) {
        if (!p.audio && !p.channels) return null;
        return [p.channels, p.audio && p.audio.name].filter(Boolean).join(' ');
    }
    function sizeText(bytes) {
        if (!bytes) return '';
        var gb = bytes / 1073741824;
        if (gb >= 1) return (gb >= 100 ? Math.round(gb) : gb.toFixed(1)) + ' GB';
        return Math.round(bytes / 1048576) + ' MB';
    }
    function bitrate(p, minutes) {
        if (p.mbps) return p.mbps;
        return p.size && minutes ? p.size * 8 / (minutes * 60) / 1e6 : null;
    }
    function bitrateText(mbps) {
        if (!mbps) return '';
        return (mbps >= 10 ? Math.round(mbps) : Math.round(mbps * 10) / 10) + ' Mbps';
    }
    function minutesFrom(text) {
        text = String(text || '');
        var h = /(\d+)\s*h/i.exec(text), m = /(\d+)\s*m/i.exec(text);
        if (h || m) return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0);
        return /^\s*\d+\s*$/.test(text) ? +text : 0;
    }

    /**
     * Best match, compared top to bottom: a proper source that can play now (not a cinema recording,
     * not marked uncached), then resolution, then Remux over encode, then lossless / Atmos audio, then size.
     */
    function rank(p) {
        if (!p.enough) return null;
        var poor = /^(?:Cam|Telesync|Telecine|Screener)$/.test(p.source || '');
        return [
            (poor ? 0 : 2) + (p.cached === false ? 0 : 1),
            Math.min(p.height, p.upscaled ? 1080 : 2160),
            p.source === 'Remux' ? 1 : 0,
            p.audio ? p.audio.rank : 0,
            p.size || 0
        ];
    }
    function compare(a, b) { // best first
        var x = rank(a), y = rank(b);
        if (!x || !y) return x ? -1 : y ? 1 : 0;
        for (var i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
        return 0;
    }

    var parser = {
        parse: parse, rank: rank, compare: compare, hdrText: hdrText, audioText: audioText,
        sizeText: sizeText, bitrate: bitrate, bitrateText: bitrateText, minutesFrom: minutesFrom
    };
    if (typeof module !== 'undefined' && module.exports) { module.exports = parser; return; }
    if (!window.KS || window.KS.streamParser) return;
    var KS = window.KS;
    KS.streamParser = parser;

    /* =====================================================================
     * 2. Small DOM helpers
     * ===================================================================== */

    var PAGE = '[class*="metadetails-container-"]';
    var ROW = '[class*="stream-container-"]';
    var ROWS = '[class*="streams-container-"]';
    var LIST = '[class*="streams-list-container-"]';
    var EPISODE = '[class*="video-container-"]';

    var ICON = {
        play: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5l13 7.5-13 7.5z"/></svg>',
        next: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>'
    };
    function icon(name) { var s = KS.el('span', { class: 'ks-d-icon' }); s.innerHTML = ICON[name]; return s; }
    function div(cls, children) { return KS.el('div', { class: cls }, children); }
    function span(cls, text) { return KS.el('span', { class: cls, text: text }); }
    function txt(node) { return node ? node.textContent.trim() : ''; }
    /** Kai stores names HTML-escaped (O&#x27;Brien). A textarea never runs markup. */
    function decode(s) { var ta = document.createElement('textarea'); ta.innerHTML = s || ''; return ta.value; }
    function setAttr(node, name, value) {
        if (value === null) { if (node.hasAttribute(name)) node.removeAttribute(name); }
        else if (node.getAttribute(name) !== value) node.setAttribute(name, value);
    }

    /** Keep one of our nodes in `parent`; rebuild it only when `sig` changes. sig null removes it. */
    function keep(parent, cls, sig, build, before) {
        var node = null;
        for (var c = parent.firstElementChild; c; c = c.nextElementSibling) if (c.classList.contains(cls)) { node = c; break; }
        if (sig === null) { if (node) node.remove(); return null; }
        if (node && node.__ksSig === sig) return node;
        var hadFocus = node && node.contains(document.activeElement);
        var fresh = build();
        fresh.__ksSig = sig;
        if (node) node.replaceWith(fresh);
        else parent.insertBefore(fresh, before || null);
        if (hadFocus) {
            var f = fresh.matches('button,a') ? fresh : fresh.querySelector('button,a');
            if (f) f.focus();
        }
        return fresh;
    }

    var queued = false;
    /** Run a pass soon, for changes that are not DOM mutations. */
    function soon() {
        if (queued) return;
        queued = true;
        setTimeout(function () { queued = false; if (KS.enabled()) pass(); }, 0);
    }

    /* =====================================================================
     * 3. Streams
     * ===================================================================== */

    var rowCache = new WeakMap(); // row element -> { key, p, hint, ... }
    var hints = {};               // row href -> { filename, videoSize } from Stremio's own state
    var hintsFor = '';
    var filter = 'all';
    var filterRoute = '';
    var best = null;              // { row, p, resume, top } of the page on screen
    var FILTERS = [['all', 'All'], ['4k', '4K'], ['1080', '1080p']];

    function matches(p, f) {
        if (f === '4k') return p.height >= 2160;
        if (f === '1080') return p.height === 1080;
        return true;
    }

    /** Add-ons can send a file name and exact size that never reach the row's text. Ask the core once per list. */
    function loadHints(rows) {
        var key = [rows.length, rows[0].getAttribute('href'), rows[rows.length - 1].getAttribute('href')].join('|');
        if (key === hintsFor) return;
        hintsFor = key;
        var core = window.services && window.services.core;
        if (!core || !core.transport || !core.transport.getState) return;
        Promise.resolve().then(function () { return core.transport.getState('meta_details'); }).then(function (md) {
            var found = {};
            ((md && md.streams) || []).forEach(function (group) {
                var c = group.content;
                if (!c || c.type !== 'Ready' || !Array.isArray(c.content)) return;
                c.content.forEach(function (s) {
                    var h = s.behaviorHints || {}, d = s.deepLinks || {}, x = d.externalPlayer || {};
                    if (!h.filename && !h.videoSize) return;
                    var hint = { filename: h.filename, videoSize: h.videoSize };
                    [d.player, x.web, x.playlist].concat(x.openPlayer ? Object.keys(x.openPlayer).map(function (k) { return x.openPlayer[k]; }) : [])
                        .forEach(function (link) { if (typeof link === 'string') found[link] = hint; });
                });
            });
            hints = found;
            soon();
        }).catch(function (e) { console.warn('[KS] stream details not available', e); });
    }

    function readRow(row) {
        var nameEl = KS.q('[class*="addon-name-"]:not([class*="addon-name-container"])', row);
        var thumb = nameEl ? null : KS.q('[class*="info-container-"] > [title]', row);
        var descEl = KS.q(':scope > [class*="description-container-"]', row);
        var href = row.getAttribute('href') || '';
        var addon = row.getAttribute('title') || '';
        var name = nameEl ? nameEl.textContent : thumb ? thumb.getAttribute('title') || '' : '';
        var desc = descEl ? descEl.getAttribute('title') || descEl.textContent : '';
        var hint = hints[href] || null;
        var key = [addon, name, desc, href].join('\u0001') + (hint ? '+' : '');
        var entry = rowCache.get(row);
        if (!entry || entry.key !== key) {
            entry = {
                key: key, addon: addon, name: name, desc: desc,
                p: parse({ name: name, description: desc, filename: hint && hint.filename, videoSize: hint && hint.videoSize })
            };
            rowCache.set(row, entry);
        }
        return entry;
    }

    function buildRow(entry, isBest, minutes) {
        var p = entry.p;
        var full = [entry.name, entry.desc].filter(Boolean).join('\n');
        var rate = bitrate(p, minutes);
        var right = div('ks-d-right', [
            p.size ? span('ks-d-size', sizeText(p.size)) : null,
            rate ? span('ks-d-rate', bitrateText(rate)) : null
        ]);
        var lead, main;
        if (p.enough) {
            var quiet = [entry.addon];
            if (p.cached !== null) quiet.push(p.cached ? 'Cached' : 'Not cached');
            if (p.seeders !== null) quiet.push(p.seeders + (p.seeders === 1 ? ' seeder' : ' seeders'));
            if (p.languages.length) quiet.push(p.languages.slice(0, 4).join(' ') + (p.languages.length > 4 ? ' +' + (p.languages.length - 4) : ''));
            if (p.codec) quiet.push(p.codec);
            lead = div('ks-d-lead', [span('ks-d-q', p.quality), p.source ? span('ks-d-src', p.source) : null]);
            main = div('ks-d-main', [
                div('ks-d-line1', [span('ks-d-hdr', hdrText(p)), isBest ? span('ks-d-best', 'Best match') : null]),
                div('ks-d-line2', [
                    span('ks-d-audio ks-d-fam-' + (p.audio ? p.audio.family : 'other'), audioText(p) || 'Audio not listed'),
                    span('ks-d-quiet', quiet.filter(Boolean).join(' · '))
                ])
            ]);
        } else {
            var lines = full.split('\n').map(function (l) { return l.trim(); }).filter(function (l) { return l && l !== entry.addon; });
            lead = div('ks-d-lead ks-d-lead-plain', [icon('play')]);
            main = div('ks-d-main', [
                div('ks-d-line1', [span('ks-d-plain', lines[0] || entry.addon || 'Stream')]),
                lines.length > 1 ? div('ks-d-plain2', [lines.slice(1).join(' · ')]) : null,
                div('ks-d-line2', [span('ks-d-quiet', entry.addon)])
            ]);
        }
        var node = div('ks-d-row', [lead, main, right]);
        node.title = full;
        return node;
    }

    function setFilter(f) { filter = f; soon(); }

    /** Returns true while a stream list is on the page (even if it is still loading). */
    function streams(page, minutes) {
        var list = KS.q(LIST, page);
        best = null;
        if (!list) return false;
        var box = KS.q(':scope > ' + ROWS, list);
        var rows = box ? KS.qa(ROW, box) : [];
        if (!rows.length) {
            keep(list, 'ks-d-head', null);
            keep(list, 'ks-d-foot', null);
            return !!box; // placeholders
        }
        loadHints(rows);
        var entries = rows.map(function (row, i) { return { row: row, e: readRow(row), i: i }; });
        var sorted = entries.slice().sort(function (a, b) { return compare(a.e.p, b.e.p) || a.i - b.i; });
        var top = sorted[0].e.p.enough ? sorted[0] : null;
        var shown = 0;
        entries.forEach(function (it) {
            var visible = matches(it.e.p, filter);
            if (visible) shown++;
            var isBest = it === top && rows.length > 1;
            keep(it.row, 'ks-d-row', [it.e.key, isBest, minutes].join('\u0001'), function () { return buildRow(it.e, isBest, minutes); });
            setAttr(it.row, 'data-ks-hide', visible ? null : '');
            setAttr(it.row, 'data-ks-best', isBest ? '' : null);
            // "All" keeps the add-ons' own order and only lifts the best match; a filter sorts by quality.
            var order = String(filter === 'all' ? (isBest ? 0 : it.i + 1) : sorted.indexOf(it));
            if (it.row.style.getPropertyValue('--ks-order') !== order) it.row.style.setProperty('--ks-order', order);
        });
        if (top) best = { row: top.row, p: top.e.p, top: top.e.p };
        var resumeRow = rows.filter(function (r) { return KS.q('[class*="progress-bar-container-"]', r); })[0];
        if (resumeRow) best = { row: resumeRow, p: rowCache.get(resumeRow).p, resume: true, top: top && top.e.p };

        keep(list, 'ks-d-head', 'v1', function () {
            var seg = KS.el('div', { class: 'ks-d-seg', role: 'group', 'aria-label': 'Filter streams by quality' }, FILTERS.map(function (f) {
                var b = KS.el('button', { type: 'button', text: f[1], 'data-f': f[0] });
                b.addEventListener('click', function () { setFilter(f[0]); });
                return b;
            }));
            return div('ks-d-head', [KS.el('h2', { text: 'Streams' }), seg]);
        }, list.firstChild);
        var inList = list.contains(document.activeElement);
        KS.qa('.ks-d-seg button', list).forEach(function (b) {
            var f = b.getAttribute('data-f');
            var n = entries.filter(function (it) { return matches(it.e.p, f); }).length;
            setAttr(b, 'aria-pressed', String(f === filter));
            setAttr(b, 'title', n + (n === 1 ? ' stream' : ' streams'));
            // Kai's arrow keys walk [tabindex="0"] in DOM order and land on the first one. Offer the
            // filter to them only once focus is in the list, so that landing still goes to a stream.
            setAttr(b, 'tabindex', inList ? '0' : null);
        });
        var label = filter === 'all'
            ? rows.length + (rows.length === 1 ? ' stream' : ' streams') + (top && rows.length > 1 ? ' · best match first, then add-on order' : '')
            : shown ? 'Showing ' + shown + ' of ' + rows.length + ' · best quality first'
                : 'No ' + (filter === '4k' ? '4K' : '1080p') + ' streams here';
        keep(list, 'ks-d-foot', label, function () {
            var all = null;
            if (filter !== 'all') {
                all = KS.el('button', { type: 'button', class: 'ks-d-showall', tabindex: '0', text: 'Show all' });
                all.addEventListener('click', function () { setFilter('all'); });
            }
            return div('ks-d-foot', [span('', label), all]);
        });
        return true;
    }

    /* Up / Down follow what is on screen (the best match is lifted, filters re-sort). Kai's own handler uses DOM order. */
    function onKey(ev) {
        if (!KS.enabled() || (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') || ev.ctrlKey || ev.altKey || ev.metaKey) return;
        var row = document.activeElement;
        if (!row || !row.matches || !row.matches(PAGE + ' ' + ROWS + ' ' + ROW) || KS.q('[class*="menu-container-"]', row)) return;
        var rows = KS.qa(ROW, row.closest(ROWS)).filter(function (r) { return !r.hasAttribute('data-ks-hide'); });
        rows.sort(function (a, b) { return a.style.getPropertyValue('--ks-order') - b.style.getPropertyValue('--ks-order'); });
        var next = rows[rows.indexOf(row) + (ev.key === 'ArrowDown' ? 1 : -1)];
        if (!next && ev.key === 'ArrowUp') next = KS.q('.ks-d-seg button[aria-pressed="true"]', row.closest(LIST));
        ev.preventDefault();
        ev.stopImmediatePropagation();
        if (next) next.focus();
    }

    /* =====================================================================
     * 4. Title block: metadata line, cast pill, primary action
     * ===================================================================== */

    var records = {}; // imdb id -> Kai's cached record (null: asked, not there)

    function kaiRecord(id) {
        if (!id) return null;
        if (records[id] !== undefined) return records[id];
        var s = window.metadataStorage || (window.metadataManager && window.metadataManager.core && window.metadataManager.core.metadataStorage);
        if (!s || !s.db || !s.getTitle) return null; // Kai creates it late; the next pass asks again
        records[id] = null;
        Promise.resolve().then(function () { return s.getTitle(id); }).then(function (rec) {
            if (rec) { records[id] = rec; soon(); }
        }).catch(function () { delete records[id]; });
        return null;
    }

    function routeInfo() {
        var m = /^#\/detail\/([^/?]+)\/([^/?]+)(?:\/([^/?]+))?/.exec(KS.route());
        return m ? { type: decodeURIComponent(m[1]), id: decodeURIComponent(m[2]), video: m[3] ? decodeURIComponent(m[3]) : '' } : null;
    }

    function person(name, role, photo) { return { name: name, role: role || '', photo: photo || null }; }

    function readMeta(info, route) {
        var out = { genres: [], people: [] };
        var cast = [], crew = [];
        KS.qa('[class*="meta-links-container-"]', info).forEach(function (sec) {
            var label = txt(KS.q('[class*="label-container-"]', sec));
            var links = KS.qa('[class*="link-container-"]', sec);
            if (!links.length) return;
            if (/^#\/discover\//.test(links[0].getAttribute('href') || '')) {
                links.forEach(function (a) { out.genres.push({ name: txt(a), href: a.getAttribute('href') }); });
            } else if (/direct/i.test(label) || (cast.length && !/cast/i.test(label))) {
                links.forEach(function (a) { crew.push(person(txt(a), 'Director')); });
            } else {
                links.forEach(function (a) { cast.push(person(txt(a))); });
            }
        });
        var imdb = KS.q('[class*="imdb-button-container-"]', info);
        out.imdbHref = imdb ? imdb.getAttribute('href') : null;
        var tt = /^tt\d+/.exec(route.id) || /tt\d{6,}/.exec(out.imdbHref || '');
        out.id = tt ? tt[0] : null;

        var rec = kaiRecord(out.id);
        if (rec) {
            var stars = (rec.stars || []).filter(function (s) { return s && s.name; });
            if (stars.length) cast = stars.map(function (s) { return person(decode(s.name), decode(s.character), s.image); });
            var dirs = (rec.directors || []).filter(function (s) { return s && s.name; });
            if (dirs.length) crew = dirs.map(function (s) { return person(decode(s.name), 'Director', s.image); });
        }
        out.people = cast.concat(crew.filter(function (c) { return !cast.some(function (p) { return p.name === c.name; }); }));

        var logo = KS.q('img[class*="logo-"]', info);
        out.title = (logo && logo.getAttribute('title')) || txt(KS.q('[class*="logo-placeholder-"]', info));
        out.year = txt(KS.q('[class*="release-info-label-"]', info)) || txt(KS.q('.show-page-meta-year', info)).replace(/-?Ongoing$/, '-');
        out.year = out.year.replace(/\s*[-–]\s*/, '–');
        out.minutes = minutesFrom(txt(KS.q('[class*="runtime-label-"]', info)) || txt(KS.q('.show-page-meta-runtime', info)));
        out.cert = txt(KS.q('.show-page-certification', info));
        out.network = txt(KS.q('.show-page-network', info));
        out.score = (imdb && imdb.getAttribute('title')) || txt(KS.q('.metadata-popup-rating-imdb', info));
        try { // Kai's settings can switch the IMDb rating off
            if (window.MetadataModules.preferences.get('ratings').imdb === false) out.score = '';
        } catch (e) { /* no preferences yet */ }
        out.moreTags = KS.qa('.show-page-section-genres .metadata-popup-genre-badge', info).filter(function (b) {
            return !out.genres.some(function (g) { return g.name.toLowerCase() === txt(b).toLowerCase(); });
        }).length;
        return out;
    }

    function runtimeText(min) {
        if (!min) return '';
        return min < 60 ? min + 'm' : Math.floor(min / 60) + 'h' + (min % 60 ? ' ' + (min % 60) + 'm' : '');
    }

    /** Badges come from the best stream only; without streams there are none. */
    function qualityBadges() {
        var p = best && best.top;
        if (!p) return [];
        var out = [];
        if (p.height >= 1080) out.push(p.quality);
        if (p.hdr.some(function (h) { return /^(HDR|HLG)/.test(h); })) out.push('HDR');
        if (p.hdr.indexOf('Dolby Vision') >= 0) out.push('DOLBY VISION');
        if (p.audio && /Atmos/.test(p.audio.name)) out.push('ATMOS');
        return out;
    }

    function metaLine(info, m) {
        var badges = qualityBadges();
        var sig = JSON.stringify([m.genres, m.year, m.minutes, m.cert, m.network, m.score, m.imdbHref, m.id, badges, m.moreTags]);
        var line = keep(info, 'ks-d-meta', sig, function () {
            var node = div('ks-d-meta');
            function sep() { if (node.lastChild) node.appendChild(KS.el('span', { class: 'ks-d-dot', 'aria-hidden': 'true', text: '·' })); }
            var names = div('ks-d-genres', m.genres.map(function (g) { return KS.el('a', { href: g.href, text: g.name }); }));
            if (m.moreTags) {
                var more = KS.el('button', { type: 'button', class: 'ks-d-more', 'aria-label': 'More tags', text: '+' + m.moreTags });
                more.addEventListener('click', function () { setAttr(info, 'data-ks-tags', info.hasAttribute('data-ks-tags') ? null : ''); soon(); });
                names.appendChild(more);
            }
            if (names.firstChild) node.appendChild(names);
            [m.year, runtimeText(m.minutes), m.network].forEach(function (s) { if (s) { sep(); node.appendChild(span('', s)); } });
            var tags = div('ks-d-tags');
            if (m.score) {
                var href = m.imdbHref || (m.id ? 'https://www.stremio.com/warning#' + encodeURIComponent('https://imdb.com/title/' + m.id) : null);
                tags.appendChild(KS.el(href ? 'a' : 'span', href ? { class: 'ks-d-imdb', href: href, target: '_blank', 'aria-label': 'IMDb rating ' + m.score } : { class: 'ks-d-imdb' },
                    [span('ks-badge-solid', 'IMDb'), span('ks-d-score', m.score)]));
            }
            badges.forEach(function (b) { tags.appendChild(span('ks-badge', b)); });
            if (m.cert) tags.appendChild(span('ks-badge ks-d-cert', m.cert));
            if (tags.firstChild) node.appendChild(tags);
            return node;
        });
        var btn = KS.q('.ks-d-more', line);
        if (btn) setAttr(btn, 'aria-expanded', String(info.hasAttribute('data-ks-tags')));
    }

    function initials(name) {
        var w = name.split(/\s+/).filter(Boolean);
        return ((w[0] || '').charAt(0) + (w.length > 1 ? w[w.length - 1].charAt(0) : '')).toUpperCase();
    }
    function hue(name) { var h = 0; for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360; return h; }

    function portrait(p) {
        var disc = KS.el('span', { class: 'ks-d-face', 'aria-hidden': 'true', text: initials(p.name) });
        disc.style.setProperty('--ks-hue', hue(p.name));
        if (p.photo) {
            var img = KS.el('img', { src: p.photo, alt: '' });
            img.addEventListener('error', function () { img.remove(); });
            disc.appendChild(img);
        }
        return disc;
    }

    function castPill(actions, m, route) {
        var people = m.people;
        var sig = people.length || m.id ? JSON.stringify([people, route.type, m.id, m.title]) : null;
        // It sits in the action container (its own full-width line) because Kai's arrow keys and gamepad only reach that.
        keep(actions, 'ks-d-cast', sig, function () {
            var names = people.slice(0, 2).map(function (p) { return p.name; }).join(', ');
            if (people.length > 2) names += ' and ' + (people.length - 2) + ' more';
            var b = KS.el('button', { type: 'button', tabindex: '0', class: 'ks-d-cast ks-glass' + (people.length ? '' : ' ks-d-cast-bare') }, [
                people.length ? KS.el('span', { class: 'ks-d-faces' }, people.slice(0, 4).map(portrait)) : null,
                KS.el('span', { class: 'ks-d-casttext' }, [span('ks-d-casttitle', 'Cast and crew'), names ? span('ks-d-castnames', names) : null]),
                icon('next')
            ]);
            b.addEventListener('click', function () { KS.emit('ks-open-cast', { type: route.type, id: m.id, name: m.title, people: people }); });
            return b;
        }, actions.firstChild);
    }

    function watched(ep) { return !!KS.q('[class*="watched-container-"]:not([class*="upcoming-watched-"])', ep); }

    /** Series page: the episode to go to next. */
    function nextEpisode(page) {
        var eps = KS.qa(EPISODE, page).filter(function (e) { return !KS.q('[class*="upcoming-container-"]', e); });
        if (!eps.length) return null;
        var started = eps.filter(function (e) { return KS.q('[class*="progress-bar-container-"]', e) && !watched(e); })[0];
        if (started) return { node: started, verb: 'Continue' };
        var last = -1;
        eps.forEach(function (e, i) { if (watched(e)) last = i; });
        return { node: eps[last + 1] || eps[0], verb: 'Watch' };
    }

    function primary(actions, page, loading) {
        var label = null, target = null;
        if (best) { target = best.row; label = best.resume ? 'Resume' : 'Play'; }
        else if (loading) label = 'Finding streams';
        else {
            var ep = nextEpisode(page);
            if (ep) {
                target = ep.node;
                var num = /^\s*(\d+)/.exec(txt(KS.q('[class*="title-container-"]', target)));
                var season = /(\d+)/.exec(txt(KS.q('[class*="seasons-popup-label-container-"] [class*="multiselect-button-"]', page)));
                label = ep.verb + (num ? (season ? ' S' + season[1] : '') + ' E' + num[1] : '');
            }
        }
        var node = keep(actions, 'ks-d-primary', label, function () {
            var b = KS.el('button', { type: 'button', class: 'ks-d-primary ks-pill ks-pill-primary' }, [target ? icon('play') : null, label]);
            if (target) b.setAttribute('tabindex', '0'); else b.disabled = true;
            b.addEventListener('click', function () { if (b.__ksTarget && b.__ksTarget.isConnected) b.__ksTarget.click(); });
            return b;
        }, (KS.q(':scope > .ks-d-cast', actions) || {}).nextSibling || null);
        if (node) {
            node.__ksTarget = target;
            var p = best && best.p;
            setAttr(node, 'title', p && p.enough ? [p.quality, p.source, hdrText(p), audioText(p), sizeText(p.size)].filter(Boolean).join(', ') : null);
        }
    }

    /* =====================================================================
     * 5. One pass
     * ===================================================================== */

    function pass() {
        var r = routeInfo();
        if (!r) { best = null; return; }
        var routeKey = [r.type, r.id, r.video].join('/');
        if (routeKey !== filterRoute) { filterRoute = routeKey; filter = 'all'; }
        KS.qa(PAGE).forEach(function (page) {
            if (!page.getClientRects().length) return; // Stremio can keep an older route mounted but hidden
            var preview = KS.q('[class*="meta-preview-container-"]', page);
            var info = preview && KS.q(':scope > [class*="meta-info-container-"]', preview);
            var m = info ? readMeta(info, r) : null;
            var listed = streams(page, m ? m.minutes : 0);
            if (!m) return;
            metaLine(info, m);
            var actions = KS.q(':scope > [class*="action-buttons-container-"]', preview);
            if (!actions) return;
            castPill(actions, m, r);
            primary(actions, page, listed && !KS.q(ROW, page));
        });
    }

    KS.ready(function () {
        KS.onDom(pass);
        window.addEventListener('keydown', onKey, true);
        window.addEventListener('metadata-updated', function (e) {
            var d = (e && e.detail) || {};
            [d.imdb, d.id].forEach(function (id) { delete records[id]; });
            soon();
        });
        ['focusin', 'focusout'].forEach(function (type) {
            document.addEventListener(type, function (e) { if (e.target.closest && e.target.closest(LIST)) soon(); });
        });
    });
})();
