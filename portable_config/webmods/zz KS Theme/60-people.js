/*
 * KS Theme: people. Data layer (KS.people), the cast panel in the player, and the
 * "Cast and crew" and "Person" screens.
 *
 * Data: cast comes from what Kai already caches (Cinemeta, no key). If the user has saved
 * their own TMDB key in Kai's settings, TMDB adds crew, guest stars and filmographies, and
 * only while the panel or one of the screens is open. No key is shipped, logged or asked for.
 *
 * Events in:  ks-cast-toggle, ks-open-cast {type, id, name}, ks-open-person {name, id?, photo?, role?}
 * Events out: ks-cast-state (boolean)
 */
(function () {
    'use strict';
    const KS = window.KS;
    if (!KS || KS.people) return;

    /* ================================================================ text helpers */

    const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

    /** Kai stores HTML-escaped strings. Decoded as plain text, in one pass, without any HTML parsing. */
    function decode(s) {
        if (typeof s !== 'string') return '';
        return s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,6}));/gi, (all, hex, dec, name) => {
            if (name) return NAMED[name.toLowerCase()] || all;
            const code = parseInt(hex || dec, hex ? 16 : 10);
            try { return String.fromCodePoint(code); } catch (e) { return all; }
        }).trim();
    }

    /** Comparison form of a name or title: no accents, case, punctuation or spaces. */
    function norm(s) {
        return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
            .replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, '');
    }

    function year4(v) {
        const m = /\d{4}/.exec(String(v || ''));
        return m ? m[0] : '';
    }

    function initials(name) {
        const w = String(name || '').split(/\s+/).map((x) => x.replace(/^[^\p{L}\p{N}]+/u, '')).filter(Boolean);
        if (!w.length) return '?';
        const first = Array.from(w[0])[0];
        return (w.length > 1 ? first + Array.from(w[w.length - 1])[0] : first).toUpperCase();
    }

    function hue(name) {
        let h = 0;
        for (const c of String(name || '')) h = (h * 31 + c.codePointAt(0)) >>> 0;
        return h % 360;
    }

    const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
    const kaiType = (t) => (t === 'series' || t === 'tv' ? 'series' : 'movie');
    const tmdbType = (t) => (kaiType(t) === 'series' ? 'tv' : 'movie');

    /* ================================================================ Kai's own database */

    function kaiStorage() {
        const m = window.metadataManager;
        const s = window.metadataStorage || (m && m.core && m.core.metadataStorage);
        return s && s.db ? s : null;
    }

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const within = (promise, ms) => Promise.race([promise, sleep(ms).then(() => null)]);

    async function waitStorage() {
        for (let i = 0; i < 25; i++) {
            const s = kaiStorage();
            if (s) return s;
            await sleep(200);
        }
        return null;
    }

    const seeded = {};      // imdb id -> time we last asked Kai to fetch it

    /** Kai's record for a title. With seed, asks Kai to fetch a title it has no cast for. */
    async function record(ref, seed) {
        const s = await waitStorage();
        if (!s || !ref || !ref.id) return null;
        const id = String(ref.id);
        if (!/^tt\d+$/.test(id)) {
            // Anime add-ons use other ids ("kitsu:123"); Kai may know the matching IMDb title.
            const m = /^([a-z]+):(\d+)/.exec(id);
            const look = window.metadataServices && window.metadataServices.idLookup;
            if (!m || !look) return null;
            try { return (await within(look.findByAnyId(m[2], m[1], { type: kaiType(ref.type) }), 4000)) || null; } catch (e) { return null; }
        }
        let rec = await s.getTitle(id);
        if (seed && !(rec && rec.stars && rec.stars.length) && Date.now() - (seeded[id] || 0) > 300000) {
            seeded[id] = Date.now();
            const name = ref.name || (rec && decode(rec.title)) || (await coreTitle()) || '';
            await within(s.processAndSaveData(
                { extractedIds: { imdb: id }, extractedTitle: name, extractedType: kaiType(ref.type) }, true), 9000);
            rec = (await s.getTitle(id)) || rec;
        }
        return rec || null;
    }

    async function coreState(model) {
        try { return await window.services.core.transport.getState(model); } catch (e) { return null; }
    }

    async function coreTitle() {
        const player = KS.route().startsWith('#/player');
        const st = await coreState(player ? 'player' : 'meta_details');
        const item = st && st.metaItem && st.metaItem.content;
        const c = item && (item.content || item);
        return (c && c.name) || '';
    }

    /**
     * Cast for a title from Kai's cache; never talks to TMDB.
     * Resolves to [{name, character, photo, order}].
     */
    async function castFor(ref) {
        const rec = await record(ref, true);
        return ((rec && rec.stars) || []).map((p, i) => ({
            id: null, name: decode(p.name), character: decode(p.character), photo: p.image || null, order: i
        })).filter((p) => p.name);
    }

    /* ================================================================ library membership */

    function libraryItems() {
        const out = {};
        ['library', 'library_recent'].forEach((key) => {
            try {
                const items = (JSON.parse(localStorage.getItem(key)) || {}).items || {};
                Object.keys(items).forEach((id) => {
                    const it = items[id];
                    if (it && !it.removed && !it.temp) out[id] = it;
                    else delete out[id];
                });
            } catch (e) { /* missing or malformed */ }
        });
        return out;
    }

    let libIndex = null;

    /** Library ids, joined with Kai's records so a TMDB id or a title plus year can be matched. */
    function libraryIndex() {
        if (libIndex && Date.now() - libIndex.at < 10000) return libIndex.ready;
        const ready = (async () => {
            const items = libraryItems();
            const idx = { ids: items, known: [], tmdb: {}, names: {} };      // known: ids whose TMDB id Kai knows
            const s = kaiStorage();
            let recs = [];
            try { if (s) recs = await s.db.titles.where('imdb').anyOf(Object.keys(items)).toArray(); } catch (e) { /* tags are optional */ }
            recs.forEach((r) => {
                const type = kaiType(items[r.imdb].type || r.type);
                if (r.tmdb) idx.known.push(r.imdb);
                if (r.tmdb) idx.tmdb[type + ':' + r.tmdb] = r.imdb;
                const y = year4(r.year);
                if (!y) return;
                [r.title, r.originalTitle, r.englishTitle, items[r.imdb].name].forEach((t) => {
                    const n = norm(decode(t));
                    if (n) idx.names[type + '|' + n + '|' + y] = { imdb: r.imdb, tmdb: r.tmdb ? String(r.tmdb) : '' };
                });
            });
            return idx;
        })();
        libIndex = { at: Date.now(), ready: ready };
        return ready;
    }

    /** IMDb id of the matching library title, or ''. A doubtful match counts as no match. */
    function libraryMatch(idx, q) {
        if (q.imdb) return idx.ids[q.imdb] ? q.imdb : '';
        const type = kaiType(q.type);
        if (q.tmdb && idx.tmdb[type + ':' + q.tmdb]) return idx.tmdb[type + ':' + q.tmdb];
        const y = year4(q.year);
        if (!y) return '';
        for (const t of [q.title, q.originalTitle]) {
            const hit = t && idx.names[type + '|' + norm(t) + '|' + y];
            // Same name and year but two different TMDB ids: two different films.
            if (hit && !(hit.tmdb && q.tmdb && hit.tmdb !== String(q.tmdb))) return hit.imdb;
        }
        return '';
    }

    /** inLibrary('tt123') or inLibrary({imdb} | {tmdb, type, title, originalTitle, year}) -> Promise<boolean> */
    async function inLibrary(q) {
        return !!libraryMatch(await libraryIndex(), typeof q === 'string' ? { imdb: q } : (q || {}));
    }

    /* ================================================================ TMDB (only with the user's key) */

    const API = 'https://api.themoviedb.org/3';
    const GAP_MS = 350;                      // under 3 requests per second
    // TMDB's 429 is a short "slow down" (its Retry-After is seconds). We wait that long and try again,
    // and no longer follow Kai's own one-hour flag, which left the cast screens empty for an hour.
    const HOUR = 3600000;
    const PAUSE_KEY = 'ks-tmdb-pause';
    const PAUSE_MAX = 60000;
    let refusedKey = null;                   // a key TMDB answered 401 to (memory only)

    const keys = () => (window.MetadataModules && window.MetadataModules.apiKeys) || null;
    const readKey = () => { try { return (keys() && keys().getKey('TMDB')) || null; } catch (e) { return null; } };

    function pausedUntil() {
        const t = parseInt(localStorage.getItem(PAUSE_KEY), 10);
        return t > Date.now() ? Math.min(t, Date.now() + PAUSE_MAX) : 0;
    }

    /** 'ok' | 'nokey' | 'badkey' | 'paused' */
    function tmdbState() {
        const key = readKey();
        if (!key) return 'nokey';
        if (key === refusedKey) return 'badkey';
        return pausedUntil() ? 'paused' : 'ok';
    }

    /** A 429: wait as long as TMDB asks (Retry-After, in seconds), 10 s if it doesn't say, at most a minute. */
    function pauseTmdb(retryAfter) {
        const ms = Math.min(Math.max((parseFloat(retryAfter) || 10) * 1000, 2000), PAUSE_MAX);
        try { localStorage.setItem(PAUSE_KEY, String(Date.now() + ms)); } catch (e) { /* private mode */ }
    }

    function fail(code) { const e = new Error('TMDB: ' + code); e.code = code; return e; }

    /* ---- answers are kept in our own small IndexedDB, trimmed, for three weeks ---- */

    const cache = (function () {
        const TTL = 21 * 24 * HOUR;
        const MAX = 400;
        const mem = new Map();
        let db = null;
        let writes = 0;

        function open() {
            if (!db) {
                db = new Promise((resolve) => {
                    try {
                        const r = indexedDB.open('KSPeople', 1);
                        r.onupgradeneeded = () => r.result.createObjectStore('answers', { keyPath: 'k' }).createIndex('t', 't');
                        r.onsuccess = () => resolve(r.result);
                        r.onerror = r.onblocked = () => resolve(null);
                    } catch (e) { resolve(null); }
                });
            }
            return db;
        }
        const wait = (req) => new Promise((resolve) => {
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(undefined);
        });
        async function trim(d) {
            const st = d.transaction('answers', 'readwrite').objectStore('answers');
            let extra = (await wait(st.count())) - MAX;
            const cur = st.index('t').openCursor();
            cur.onsuccess = () => {
                const c = cur.result;
                if (c && (extra-- > 0 || Date.now() - c.value.t > TTL)) { c.delete(); c.continue(); }
            };
        }
        return {
            get: async function (k) {
                let hit = mem.get(k);
                if (!hit) {
                    const d = await open();
                    try { hit = d && await wait(d.transaction('answers').objectStore('answers').get(k)); } catch (e) { hit = null; }
                    if (hit) mem.set(k, hit);
                }
                return hit && Date.now() - hit.t < TTL ? hit : null;
            },
            put: async function (k, v) {
                const row = { k: k, t: Date.now(), v: v };
                if (mem.size > MAX) mem.clear();
                mem.set(k, row);
                const d = await open();
                try {
                    if (!d) return;
                    d.transaction('answers', 'readwrite').objectStore('answers').put(row);
                    if (writes++ % 25 === 0) trim(d);
                } catch (e) { /* the memory copy still works */ }
            }
        };
    })();

    /* ---- one request at a time ---- */

    const queue = [];
    const pending = {};
    let working = false;
    let lastStart = 0;

    /**
     * Fetch a TMDB path, trim the answer with shape(), cache it.
     * wanted(): asked just before the request goes out; false drops it (the user has moved on).
     */
    async function tmdb(path, params, shape, wanted) {
        const cacheKey = path + (params || '');
        const hit = await cache.get(cacheKey);
        if (hit) return hit.v;
        const state = tmdbState();
        if (state !== 'ok' && state !== 'paused') throw fail(state);
        const old = pending[cacheKey];
        if (old) { old.wanted.push(wanted); return old.promise; }
        const job = { path: path, params: params, shape: shape, wanted: [wanted], key: cacheKey };
        job.promise = new Promise((resolve, reject) => { job.resolve = resolve; job.reject = reject; });
        pending[cacheKey] = job;
        queue.push(job);
        work();
        return job.promise;
    }

    async function work() {
        if (working) return;
        working = true;
        while (queue.length) {
            const gap = lastStart + GAP_MS - Date.now();
            if (gap > 0) await sleep(gap);
            const job = queue.shift();
            try {
                const wait = pausedUntil() - Date.now();
                if (wait > 0) await sleep(wait + 50);
                const state = tmdbState();
                if (state !== 'ok') throw fail(state);
                if (!job.wanted.some((w) => !w || w())) throw fail('dropped');
                lastStart = Date.now();
                const value = job.shape(await request(job));
                cache.put(job.key, value);
                job.resolve(value);
            } catch (e) {
                // One 429 is retried once, after the pause TMDB asked for.
                if (e.code === 'paused' && !job.retried) { job.retried = true; queue.unshift(job); continue; }
                job.reject(e.code ? e : fail('error'));
            }
            delete pending[job.key];
        }
        working = false;
    }

    async function request(job) {
        const key = readKey();
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 10000);
        try {
            // v3 keys go in the query string, the same way Kai sends them. Never log this URL.
            const res = await fetch(API + job.path + '?api_key=' + encodeURIComponent(key) + (job.params || ''),
                { signal: ctl.signal, credentials: 'omit' });
            if (res.status === 429) { pauseTmdb(res.headers.get('Retry-After')); throw fail('paused'); }
            if (res.status === 401) { refusedKey = key; throw fail('badkey'); }
            if (res.status === 404) throw fail('notfound');
            if (!res.ok) throw fail('error');
            return await res.json();
        } finally { clearTimeout(timer); }
    }

    function language() {
        const p = window.MetadataModules && window.MetadataModules.preferences;
        let l = 'en';
        try { l = (p && p.get('language')) || 'en'; } catch (e) { /* default */ }
        return '&language=' + encodeURIComponent(l);
    }

    /* ---- shapes ---- */

    const actor = (p) => ({
        id: p.id, name: p.name, photo: p.profile_path || null, order: p.order,
        character: p.roles ? p.roles.map((r) => r.character).filter(Boolean).slice(0, 2).join(', ') : (p.character || '')
    });

    // Jobs shown first in the Crew section, in this order; everyone else is behind "Show all".
    const JOBS = [
        ['Director', 'Director'], ['Writer', 'Writer'], ['Screenplay', 'Writer'], ['Teleplay', 'Writer'], ['Story', 'Story'], ['Novel', 'Novel'],
        ['Original Music Composer', 'Music'], ['Music', 'Music'], ['Director of Photography', 'Cinematography'], ['Editor', 'Editor'],
        ['Producer', 'Producer'], ['Executive Producer', 'Executive producer'], ['Production Design', 'Production design'],
        ['Costume Design', 'Costume design'], ['Casting', 'Casting'], ['Visual Effects Supervisor', 'Visual effects'], ['Sound Designer', 'Sound design']
    ];
    const jobRank = (j) => { const i = JOBS.findIndex((x) => x[0] === j); return i < 0 ? 99 : i; };

    function crewList(rows) {
        const by = new Map();
        (rows || []).forEach((p) => {
            let e = by.get(p.id);
            if (!e) by.set(p.id, e = { id: p.id, name: p.name, photo: p.profile_path || null, jobs: [] });
            (p.jobs ? p.jobs.map((j) => j.job) : [p.job]).forEach((j) => { if (j && e.jobs.indexOf(j) < 0) e.jobs.push(j); });
        });
        const out = Array.from(by.values());
        out.forEach((e) => {
            e.jobs.sort((a, b) => jobRank(a) - jobRank(b));
            e.rank = e.jobs.length ? jobRank(e.jobs[0]) : 99;
            const labels = [];
            e.jobs.forEach((j) => { const r = jobRank(j); const l = r < 99 ? JOBS[r][1] : j; if (labels.indexOf(l) < 0) labels.push(l); });
            e.character = labels.slice(0, 3).map((l, i) => (i ? l.charAt(0).toLowerCase() + l.slice(1) : l)).join(', ');
            delete e.jobs;
        });
        return out.sort((a, b) => a.rank - b.rank);
    }

    const shapeCredits = (d) => ({ cast: (d.cast || []).map(actor), crew: crewList(d.crew) });
    const shapeEpisode = (d) => ({ cast: (d.cast || []).map(actor), guests: (d.guest_stars || []).map(actor) });

    const TALK = [10763, 10767];            // news and talk shows: appearances, not work
    const SELF = /^\(?(self|himself|herself|themselves)\b/i;

    function shapePerson(d) {
        const c = d.combined_credits || {};
        const by = new Map();
        const add = (w, role) => {
            if (w.adult || (w.media_type !== 'movie' && w.media_type !== 'tv')) return;
            const key = w.media_type + ':' + w.id;
            const old = by.get(key);
            if (old) { if (role && old.role.indexOf(role) < 0) old.role += (old.role ? ', ' : '') + role; return; }
            by.set(key, {
                id: w.id, type: kaiType(w.media_type), title: w.title || w.name || '', original: w.original_title || w.original_name || '',
                date: w.release_date || w.first_air_date || '', poster: w.poster_path || null, role: role || '', votes: w.vote_count || 0
            });
        };
        (c.cast || []).forEach((w) => {
            if (SELF.test(w.character || '') || (w.genre_ids || []).some((g) => TALK.indexOf(g) >= 0)) return;
            add(w, w.character);
        });
        (c.crew || []).forEach((w) => { if (w.job !== 'Thanks' && w.department !== 'Thanks') add(w, w.job); });
        // Newest first; titles without a date yet go last.
        const works = Array.from(by.values()).filter((w) => w.title).sort((a, b) => (b.date || '0').localeCompare(a.date || '0'));
        return { id: d.id, name: d.name, photo: d.profile_path || null, dept: d.known_for_department || '', works: works };
    }

    /* ---- questions we ask TMDB ---- */

    /** TMDB ids for an IMDb id: {movie, tv} */
    const find = (imdb, wanted) => tmdb('/find/' + imdb, '&external_source=imdb_id', (d) => ({
        movie: d.movie_results && d.movie_results[0] ? d.movie_results[0].id : null,
        tv: d.tv_results && d.tv_results[0] ? d.tv_results[0].id : null
    }), wanted);

    async function tmdbId(ref, rec, wanted) {
        if (rec && rec.tmdb) return String(rec.tmdb);
        const imdb = (rec && rec.imdb) || ref.id;
        if (!/^tt\d+$/.test(imdb)) throw fail('notfound');
        const id = (await find(imdb, wanted))[tmdbType(ref.type)];
        if (!id) throw fail('notfound');
        return String(id);
    }

    /** Full cast and crew. */
    async function creditsFor(ref, wanted) {
        const rec = await record(ref, false);
        const id = await tmdbId(ref, rec, wanted);
        return tmdb(tmdbType(ref.type) === 'tv' ? '/tv/' + id + '/aggregate_credits' : '/movie/' + id + '/credits', '', shapeCredits, wanted);
    }

    /** Guest stars and regular cast of one episode. */
    async function episodeCredits(ref, wanted) {
        const rec = await record(ref, false);
        const id = await tmdbId(ref, rec, wanted);
        return tmdb('/tv/' + id + '/season/' + Number(ref.season) + '/episode/' + Number(ref.episode) + '/credits', '', shapeEpisode, wanted);
    }

    /** TMDB id of a person we only know by name: from the title's credits, else one exact search hit. */
    async function personId(person, ctx, wanted) {
        if (person.id) return person.id;
        const n = norm(person.name);
        if (ctx && ctx.id) {
            try {
                const c = await creditsFor(ctx, wanted);
                const hit = c.cast.concat(c.crew).find((p) => norm(p.name) === n);
                if (hit) return hit.id;
            } catch (e) { if (e.code !== 'notfound' && e.code !== 'error') throw e; }
        }
        const same = (await tmdb('/search/person', '&query=' + encodeURIComponent(person.name),
            (d) => (d.results || []).map((p) => ({ id: p.id, name: p.name })), wanted)).filter((p) => norm(p.name) === n);
        if (same.length !== 1) throw fail('notfound');      // two people with one name: do not guess
        return same[0].id;
    }

    /**
     * Kai only has records (and so TMDB ids) for titles it has met as posters. Where a library title
     * without one shares its name with a work, look up that title's id instead of guessing.
     */
    async function completeLibrary(idx, works, wanted) {
        const names = new Set();
        works.forEach((w) => [w.title, w.original].forEach((t) => names.add(w.type + '|' + norm(t))));
        const missing = Object.keys(idx.ids).filter((id) => /^tt\d+$/.test(id) && idx.known.indexOf(id) < 0
            && names.has(kaiType(idx.ids[id].type) + '|' + norm(idx.ids[id].name))).slice(0, 6);
        for (const id of missing) {
            try {
                const type = kaiType(idx.ids[id].type);
                const t = (await find(id, wanted))[tmdbType(type)];
                if (t) idx.tmdb[type + ':' + t] = id;
            } catch (e) { return; }            // no tag rather than a wrong one
        }
    }

    /** {id, name, photo, dept, works: [{id, type, title, date, poster, role, votes, lib}]} */
    async function filmography(person, ctx, wanted) {
        const id = await personId(person, ctx, wanted);
        const p = await tmdb('/person/' + id, '&append_to_response=combined_credits' + language(), shapePerson, wanted);
        const idx = await libraryIndex();
        await completeLibrary(idx, p.works, wanted);
        return Object.assign({}, p, {
            works: p.works.map((w) => Object.assign({}, w, {
                lib: libraryMatch(idx, { tmdb: w.id, type: w.type, title: w.title, originalTitle: w.original, year: w.date })
            }))
        });
    }

    /**
     * Without TMDB: what Kai's own search finds for the name (Cinemeta, no key needed). Its search
     * covers cast and crew, so this is usually the person's work, though it can include a title
     * that only shares a word with the name.
     */
    const CINEMETA = 'https://v3-cinemeta.strem.io/catalog/';
    async function kaiSearch(name) {
        const idx = await libraryIndex();
        const one = async (type) => {
            const ctl = new AbortController();
            const timer = setTimeout(() => ctl.abort(), 10000);
            try {
                const res = await fetch(CINEMETA + type + '/top/search=' + encodeURIComponent(name) + '.json', { signal: ctl.signal, credentials: 'omit' });
                if (!res.ok) return [];
                const d = await res.json();
                return (d.metas || []).filter((m) => m && /^tt\d+$/.test(m.id) && m.name).map((m) => ({
                    id: m.id, imdb: m.id, type: type, title: m.name, date: String(m.releaseInfo || ''),
                    poster: m.poster ? m.poster.replace('/poster/small/', '/poster/medium/') : null,
                    role: '', votes: 0, lib: libraryMatch(idx, { imdb: m.id })
                }));
            } catch (e) { return []; } finally { clearTimeout(timer); }
        };
        const [movies, series] = await Promise.all([one('movie'), one('series')]);
        return movies.concat(series);
    }

    /** IMDb id of a filmography title: the library, then Kai's database, then one request. */
    async function imdbFor(work) {
        if (work.imdb) return work.imdb;
        if (work.lib) return work.lib;
        const s = kaiStorage();
        if (s) {
            try {
                const rows = await s.db.titles.where('tmdb').anyOf([String(work.id), Number(work.id)]).toArray();
                const hit = rows.find((r) => r.imdb && kaiType(r.type) === work.type);
                if (hit) return hit.imdb;
            } catch (e) { /* ask TMDB */ }
        }
        return tmdb('/' + tmdbType(work.type) + '/' + work.id + '/external_ids', '', (d) => d.imdb_id || '');
    }

    /* ================================================================ small DOM pieces */

    const el = KS.el;

    function icon(d, size) {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        const attrs = { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
        Object.keys(attrs).forEach((k) => svg.setAttribute(k, attrs[k]));
        const p = document.createElementNS(ns, 'path');
        p.setAttribute('d', d);
        svg.appendChild(p);
        return svg;
    }

    /** An image that tries each address in turn and removes itself if none loads. */
    function picture(urls) {
        const list = urls.filter(Boolean);
        if (!list.length) return null;
        const img = el('img', { alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' });
        img.onload = () => img.classList.add('is-loaded');
        img.onerror = () => { list.shift(); if (list.length) img.src = list[0]; else img.remove(); };
        img.src = list[0];
        return img;
    }

    const IMG = 'https://image.tmdb.org/t/p/';

    function photoUrls(photo, size) {
        if (!photo) return [];
        if (photo.charAt(0) === '/') return [IMG + size + photo];
        const m = /^(https?:\/\/image\.tmdb\.org\/t\/p\/)[^/]+(\/[^/]+)$/.exec(photo);
        return m ? [m[1] + size + m[2], photo] : [photo];
    }

    /** Round portrait; the initials underneath show through when there is no photo. */
    function portrait(person, px) {
        const d = el('span', { class: 'ks-ppl-disc', 'aria-hidden': 'true', style: '--ks-ppl-size:' + px + 'px;--ks-ppl-hue:' + hue(person.name) },
            [initials(person.name), picture(photoUrls(person.photo, px > 125 ? 'h632' : 'w185'))]);
        return d;
    }

    function poster(work, size) {
        return el('span', { class: 'ks-ppl-poster', style: '--ks-ppl-hue:' + hue(work.title) },
            [el('span', { class: 'ks-ppl-poster-title', text: work.title }),
                picture([work.poster && (/^https?:/.test(work.poster) ? work.poster : IMG + size + work.poster)])]);
    }

    const libTag = () => el('span', { class: 'ks-ppl-lib', text: 'In library' });

    /** A button whose click is routed through our window listener (see onClick). */
    function button(cls, act, children, label) {
        const b = el('button', { type: 'button', class: cls }, children);
        if (label) b.setAttribute('aria-label', label);
        b.ksAct = act;
        return b;
    }

    function skeleton(cls, n) {
        return Array.from({ length: n }, () => el('span', { class: 'ks-ppl-skel ' + cls, 'aria-hidden': 'true' }));
    }

    function clock(ts) {
        const h24 = localStorage.getItem('stremio-player-clock-24h') !== 'false';     // Kai's own clock setting
        return new Intl.DateTimeFormat(undefined, h24 ? { hour: '2-digit', minute: '2-digit', hour12: false } : { hour: 'numeric', minute: '2-digit', hour12: true }).format(ts);
    }

    /** One plain sentence for why there is no filmography. */
    function reason(code, name) {
        switch (code) {
            case 'nokey': return 'Seeing other work by ' + name + ' needs a TMDB key, which you can add in Kai\u2019s settings under Enhanced Metadata.';
            case 'badkey': return 'TMDB did not accept the key saved in Kai\u2019s settings, so other work by ' + name + ' is not available.';
            case 'paused': {
                const t = pausedUntil();
                return 'TMDB is busy right now, so other work by ' + name + ' will be back in ' + (t ? Math.max(1, Math.ceil((t - Date.now()) / 1000)) + ' seconds' : 'a moment') + '.';
            }
            case 'notfound': return 'TMDB has no clear match for ' + name + '.';
            default: return 'Other work by ' + name + ' could not be loaded right now.';
        }
    }

    /* ================================================================ going somewhere else in Kai */

    const fromDetails = {};        // details hash we opened -> it was opened from another details page

    function go(hash) {
        const here = KS.route();
        if (/^#\/detail\//.test(hash) && /^#\/detail\//.test(here) && hash !== here) fromDetails[hash] = true;
        closeScreens(false);
        closePanel(false);
        window.location.hash = hash;
    }

    const goSearch = (text) => go('#/search?search=' + encodeURIComponent(text));

    async function goTitle(work, btn) {
        if (btn.classList.contains('is-busy')) return;
        btn.classList.add('is-busy');
        let imdb = '';
        try { imdb = await imdbFor(work); } catch (e) { /* paused, offline or unknown: search by name instead */ }
        btn.classList.remove('is-busy');
        if (!btn.isConnected || btn.closest('[hidden]')) return;             // closed while we were asking
        if (/^tt\d+$/.test(imdb)) go('#/detail/' + work.type + '/' + imdb + (work.type === 'movie' ? '/' + imdb : ''));
        else goSearch(work.title);
    }

    /* ================================================================ screens (Cast and crew, Person) */

    let root = null;
    const stack = [];              // open screens, top last: {node, focus, scroll}
    let focusBefore = null;
    let byKeyboard = false;

    const inPlayer = () => KS.route().startsWith('#/player');
    const top = () => stack[stack.length - 1] || null;

    function pushScreen(label, build) {
        if (!KS.enabled()) return;
        if (!root || !root.isConnected) {
            root = el('div', { class: 'ks-ppl-root' });
            root.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });     // the player maps the wheel to volume
            document.body.appendChild(root);
        }
        const prev = top();
        if (prev) {
            prev.focus = document.activeElement;
            prev.scroll = prev.node.scrollTop;
            prev.node.hidden = true;
        } else {
            focusBefore = document.activeElement;
            setInert(true);
        }
        root.classList.toggle('is-over-player', inPlayer());
        document.documentElement.classList.add('ks-ppl-screen-open');
        const node = el('section', { class: 'ks-ppl-screen', role: 'dialog', 'aria-modal': 'true', 'aria-label': label });
        const scr = { node: node, focus: null, scroll: 0 };
        stack.push(scr);
        root.appendChild(node);
        markInput();
        build(scr, () => stack.indexOf(scr) >= 0 && scr === top());
    }

    /** Keeps the page underneath out of reach of clicks, focus and Kai's focus moves. */
    function setInert(on) {
        const app = document.getElementById('app');
        if (app) app.toggleAttribute('inert', on);
    }

    function popScreen() {
        const scr = stack.pop();
        if (!scr) return;
        scr.node.remove();
        const prev = top();
        if (prev) {
            prev.node.hidden = false;
            prev.node.scrollTop = prev.scroll;
            if (prev.focus && prev.focus.isConnected) prev.focus.focus({ preventScroll: true });
        } else endScreens(true);
    }

    function closeScreens(restore) {
        if (!stack.length) return;
        stack.splice(0).forEach((s) => s.node.remove());
        endScreens(restore);
    }

    function endScreens(restore) {
        document.documentElement.classList.remove('ks-ppl-screen-open');
        setInert(false);
        if (restore && focusBefore && focusBefore.isConnected && focusBefore !== document.body) focusBefore.focus({ preventScroll: true });
        else if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
        focusBefore = null;
        if (panel) holdControls();
    }

    const backButton = () => button('ks-ppl-round ks-ppl-back', popScreen, [icon('M15 5l-7 7 7 7', 20)], 'Back');

    function personCard(p, ctx) {
        return button('ks-ppl-person', () => openPerson(p, ctx), [
            el('span', { class: 'ks-ppl-lift' }, [portrait(p, 120)]),
            el('span', { class: 'ks-ppl-name', text: p.name }),
            p.character ? el('span', { class: 'ks-ppl-role', text: p.character }) : null
        ]);
    }

    /** A titled grid of people, with "Show all" when there are more than the first batch. */
    function peopleSection(title, people, first, ctx) {
        const grid = el('div', { class: 'ks-ppl-people' }, people.slice(0, first).map((p) => personCard(p, ctx)));
        const sec = el('section', { class: 'ks-ppl-section' }, [el('h2', { text: title }), grid]);
        if (people.length > first) {
            const more = button('ks-ppl-chip ks-ppl-more', () => {
                const cards = people.slice(first).map((p) => personCard(p, ctx));
                cards.forEach((c) => grid.appendChild(c));
                more.remove();
                focusOn(cards[0]);
            }, ['Show all ' + people.length]);
            sec.appendChild(more);
        }
        return sec;
    }

    function openCast(ref) {
        if (!ref || !ref.id) return;
        const ctx = Object.assign({}, ref, { type: kaiType(ref.type) });
        pushScreen('Cast and crew', async (scr, isTop) => {
            const eyebrow = el('div', { class: 'ks-ppl-eyebrow', text: ctx.name || '\u00a0' });
            const back = backButton();
            const body = el('div', { class: 'ks-ppl-body', 'aria-busy': 'true' },
                [el('section', { class: 'ks-ppl-section' }, [el('h2', { text: 'Cast' }), el('div', { class: 'ks-ppl-people' }, skeleton('is-disc', 14))])]);
            scr.node.appendChild(el('header', { class: 'ks-ppl-head' }, [back, el('div', { class: 'ks-ppl-titles' }, [eyebrow, el('h1', { text: 'Cast and crew' })])]));
            scr.node.appendChild(body);
            focusOn(back);

            const alive = () => stack.indexOf(scr) >= 0;
            const basePromise = castFor(ctx).catch(() => []);
            const heading = async () => {
                const rec = await record(ctx, false).catch(() => null);
                ctx.name = ctx.name || decode(rec && rec.title) || (await coreTitle());
                eyebrow.textContent = [ctx.name, year4(rec && rec.year)].filter(Boolean).join(' \u00b7 ') || '\u00a0';
                return rec;
            };
            heading();                                  // the title shows while the cast is still loading

            let full = null;
            let episode = null;
            if (tmdbState() === 'ok') {
                await basePromise;                      // gives Kai's record (and its TMDB id) a chance to exist
                try { full = await creditsFor(ctx, alive); } catch (e) { /* the cached cast still shows */ }
                if (ctx.season && ctx.episode) { try { episode = await episodeCredits(ctx, alive); } catch (e) { /* optional */ } }
            }
            const base = await basePromise;
            const rec = await heading();
            if (!alive()) return;

            const cast = full && full.cast.length ? full.cast : base;
            const crew = full && full.crew.length ? full.crew : ((rec && rec.directors) || []).map((d) => ({
                id: null, name: decode(d.name), character: 'Director', photo: d.image || null, rank: 0
            }));
            const guests = episode ? episode.guests : [];
            const parts = [];
            if (guests.length) parts.push(peopleSection('Guest stars in this episode', guests, 60, ctx));
            if (cast.length) parts.push(peopleSection('Cast', cast, 60, ctx));
            if (crew.length) parts.push(peopleSection('Crew', crew, Math.min(24, crew.filter((c) => c.rank < 99).length) || 12, ctx));
            if (!parts.length) parts.push(el('p', { class: 'ks-ppl-note', text: 'No cast information was found for this title.' }));
            const untouched = isTop() && (!document.activeElement || document.activeElement === back || document.activeElement === document.body);
            body.removeAttribute('aria-busy');
            body.replaceChildren.apply(body, parts);
            if (untouched) focusOn(body.querySelector('button') || back);
        });
    }

    const DEPT = {
        Acting: 'Actor', Directing: 'Director', Writing: 'Writer', Production: 'Producer', Camera: 'Cinematographer', Editing: 'Editor',
        Sound: 'Music and sound', Art: 'Art department', 'Costume & Make-Up': 'Costume and make-up', 'Visual Effects': 'Visual effects', Crew: 'Crew', Creator: 'Creator'
    };

    function openPerson(person, ctx) {
        if (!person || !person.name) return;
        pushScreen(person.name, async (scr, isTop) => {
            const back = backButton();
            const face = el('div', { class: 'ks-ppl-face' }, [portrait(person, 132)]);
            const heading = el('h1', { text: person.name });
            const line = el('div', { class: 'ks-ppl-line', text: person.character && ctx && ctx.name ? person.character + ' in ' + ctx.name : (person.character || '\u00a0') });
            const chips = el('div', { class: 'ks-ppl-chips', role: 'group', 'aria-label': 'Filter' });
            const body = el('div', { class: 'ks-ppl-body' });
            scr.node.appendChild(el('header', { class: 'ks-ppl-head is-person' }, [back, face, el('div', { class: 'ks-ppl-titles' }, [heading, line]), chips]));
            scr.node.appendChild(body);
            focusOn(back);

            const open = () => stack.indexOf(scr) >= 0;
            body.appendChild(el('div', { class: 'ks-ppl-works', 'aria-busy': 'true' }, skeleton('is-poster', 12)));

            // No filmography from TMDB: show what Kai's search finds, right here.
            const without = async (code) => {
                const works = (await kaiSearch(person.name)).filter((w) => !(ctx && w.imdb === ctx.id));
                if (!open()) return;
                if (!works.length) {
                    const search = button('ks-ppl-chip is-on', () => goSearch(person.name), ['Search Kai for ' + person.name]);
                    body.replaceChildren(el('div', { class: 'ks-ppl-empty' }, [el('p', { class: 'ks-ppl-note', text: reason(code, person.name) }), search]));
                    if (isTop()) focusOn(search);
                    return;
                }
                const inLib = works.filter((w) => w.lib).length;
                line.textContent = [plural(works.length, 'title'), inLib + ' in your library'].join(' \u00b7 ');
                grid(scr, isTop, works, el('p', { class: 'ks-ppl-source', text: 'From Kai\u2019s search for ' + person.name + '.' }));
            };

            let info;
            try { info = await filmography(person, ctx, open); } catch (e) {
                if (e.code !== 'dropped' && open()) without(e.code);
                return;
            }
            if (!open()) return;

            if (info.photo) face.replaceChildren(portrait({ name: person.name, photo: info.photo }, 132));
            const inLib = info.works.filter((w) => w.lib).length;
            line.textContent = [DEPT[info.dept] || info.dept, plural(info.works.length, 'title'), inLib + ' in your library'].filter(Boolean).join(' \u00b7 ');
            grid(scr, isTop, info.works, null);
        });

        /** Filter chips and the poster grid. */
        function grid(scr, isTop, works, source) {
            const chips = scr.node.querySelector('.ks-ppl-chips');
            const body = scr.node.querySelector('.ks-ppl-body');
            const back = scr.node.querySelector('.ks-ppl-back');
            chips.replaceChildren();

            const filters = [
                ['All', () => true, 'No titles are listed for ' + person.name + '.'],
                ['Movies', (w) => w.type === 'movie', 'No movies are listed for ' + person.name + '.'],
                ['Series', (w) => w.type === 'series', 'No series are listed for ' + person.name + '.'],
                ['In library', (w) => !!w.lib, 'Nothing with ' + person.name + ' is in your library.']
            ];
            const show = (i) => {
                Array.from(chips.children).forEach((c, k) => { c.classList.toggle('is-on', k === i); c.setAttribute('aria-pressed', String(k === i)); });
                const list = works.filter(filters[i][1]);
                body.replaceChildren(source || '', list.length
                    ? el('div', { class: 'ks-ppl-works' }, list.map(workCard))
                    : el('p', { class: 'ks-ppl-note', text: filters[i][2] }));
                scr.node.scrollTop = 0;
            };
            filters.forEach((f, i) => chips.appendChild(button('ks-ppl-chip', () => show(i), [f[0]])));
            const untouched = isTop() && (document.activeElement === back || document.activeElement === document.body);
            show(0);
            if (untouched) focusOn(body.querySelector('button') || chips.firstChild);
        }
    }

    function workCard(w) {
        const y = year4(w.date);
        const b = button('ks-ppl-work', () => goTitle(w, b), [
            el('span', { class: 'ks-ppl-lift' }, [poster(w, 'w342')]),
            el('span', { class: 'ks-ppl-meta' }, [el('span', { text: y || 'No date yet' }), w.lib ? libTag() : null])
        ], [w.title, y, w.role, w.lib ? 'in library' : ''].filter(Boolean).join(', '));
        b.title = w.role ? w.title + ' (' + w.role + ')' : w.title;
        return b;
    }

    /* ================================================================ cast panel in the player */

    let panel = null;              // {node, ctx, people, sel, row, strip, note, ...} while open
    let panelClosedAt = 0;

    /** Title and episode being played, from the route #/player/{stream}/{addon}/{meta}/{type}/{id}/{videoId} */
    function playing() {
        const parts = KS.route().split('/').slice(2).map((s) => { try { return decodeURIComponent(s); } catch (e) { return s; } });
        const type = parts[3];
        const id = parts[4];
        if ((type !== 'movie' && type !== 'series') || !id) return null;
        const m = /^(tt\d+):(\d+):(\d+)/.exec(parts[5] || '');
        return { type: type, id: id, name: '', season: m ? +m[2] : 0, episode: m ? +m[3] : 0 };
    }

    const playerNode = () => KS.q(KS.cls('player-container'));
    const barNode = () => KS.q(KS.cls('player-container') + ' ' + KS.cls('control-bar-container'));

    /** Stremio hides its controls 3 s after the last mouse move; a move on the control bar holds them. */
    function holdControls() {
        const bar = barNode();
        if (bar) bar.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true }));
    }

    function placePanel() {
        const bar = barNode();
        const box = playerNode();
        if (!panel || !bar || !box) return;
        const b = bar.getBoundingClientRect();
        const p = box.getBoundingClientRect();
        // Centred and only as wide as its content (CSS); just sit it above the bar.
        const bottom = Math.max(24, Math.round(p.bottom - b.top) + 14);
        const css = 'bottom:' + bottom + 'px';
        if (panel.css !== css) { panel.css = css; panel.node.style.cssText = css; }
        const row = panel.node.querySelector('.ks-ppl-row');
        if (row) {
            const over = row.classList.contains('is-overflow');
            // measure in the centred state, so the class does not flip back and forth
            if (over) row.classList.remove('is-overflow');
            const needs = row.scrollWidth > row.clientWidth + 2;
            row.classList.toggle('is-overflow', needs);
        }
    }

    function openPanel() {
        const box = playerNode();
        const ctx = playing();
        if (panel || !box || !ctx || !KS.enabled()) return;
        const row = el('div', { class: 'ks-ppl-row', 'aria-busy': 'true' }, skeleton('is-small', 9));
        const strip = el('div', { class: 'ks-ppl-strip', 'aria-live': 'polite' });
        const note = el('span', { class: 'ks-ppl-panel-note' });
        const full = button('ks-ppl-link', () => openCast(ctx), ['Full cast and crew', icon('M9 5l7 7-7 7', 16)]);
        const node = el('section', { class: 'ks-ppl-panel', 'aria-label': 'Cast' },
            [el('header', {}, [el('h2', { text: 'Cast' }), note, full]), row, strip]);
        panel = { node: node, ctx: ctx, people: [], sel: -1, row: row, strip: strip, note: note, full: full, before: document.activeElement, dwell: 0, touched: false, css: '' };
        const mine = panel;

        // Close any Stremio menu first; it would sit in the same place.
        if (KS.q(KS.cls('menu-layer'), box)) box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        node.addEventListener('mousemove', (e) => { e.immersePrevented = true; });
        node.addEventListener('mousedown', (e) => e.stopPropagation());
        node.addEventListener('wheel', (e) => {                              // otherwise it changes the volume
            e.stopPropagation();
            if (row.contains(e.target) && !e.deltaX) row.scrollLeft += e.deltaY;
        }, { passive: true });
        row.addEventListener('mouseover', (e) => {
            const card = e.target.closest('.ks-ppl-pcard');
            clearTimeout(mine.dwell);
            if (card) mine.dwell = setTimeout(() => { mine.touched = true; select(mine, cardIndex(card)); }, 220);
        });
        row.addEventListener('mouseleave', () => clearTimeout(mine.dwell));
        row.addEventListener('focusin', (e) => {
            const card = e.target.closest('.ks-ppl-pcard');
            if (card) select(mine, cardIndex(card));
        });

        box.appendChild(node);
        document.documentElement.classList.add('ks-ppl-panel-open');
        placePanel();
        holdControls();
        markInput();
        full.focus({ preventScroll: true });
        KS.emit('ks-cast-state', true);
        loadPanel(mine);
    }

    const cardIndex = (card) => Array.prototype.indexOf.call(card.parentNode.children, card);

    async function loadPanel(mine) {
        const open = () => panel === mine;
        const base = await castFor(mine.ctx).catch(() => []);
        if (!open()) return;
        if (base.length) showPeople(mine, base);
        if (tmdbState() === 'ok') {
            try {
                let people;
                if (mine.ctx.season && mine.ctx.episode) {
                    const ep = await episodeCredits(mine.ctx, open);
                    people = ep.guests.concat(ep.cast);
                    if (open() && ep.guests.length) mine.note.textContent = 'Guest stars in this episode first';
                } else people = (await creditsFor(mine.ctx, open)).cast;
                if (open() && people.length) showPeople(mine, people.slice(0, 40));
            } catch (e) { /* the cached cast stays */ }
        }
        if (!open()) return;
        mine.row.removeAttribute('aria-busy');
        if (!mine.people.length) mine.row.replaceChildren(el('p', { class: 'ks-ppl-note', text: 'No cast information was found for this title.' }));
    }

    function showPeople(mine, people) {
        const hadFocus = mine.row.contains(document.activeElement) || document.activeElement === mine.full || document.activeElement === document.body;
        const keep = mine.touched && mine.people[mine.sel] ? norm(mine.people[mine.sel].name) : '';
        mine.people = people;
        mine.sel = -1;
        mine.row.removeAttribute('aria-busy');
        mine.row.replaceChildren.apply(mine.row, people.map((p) => button('ks-ppl-pcard', () => openPerson(p, mine.ctx), [
            portrait(p, 84),
            el('span', { class: 'ks-ppl-ptext' }, [el('span', { class: 'ks-ppl-name', text: p.name }), p.character ? el('span', { class: 'ks-ppl-role', text: p.character }) : null])
        ])));
        const at = keep ? people.findIndex((p) => norm(p.name) === keep) : 0;
        const card = mine.row.children[Math.max(0, at)];
        if (hadFocus && !stack.length) card.focus({ preventScroll: at <= 0 });       // focusin selects it
        select(mine, cardIndex(card));
    }

    function select(mine, i) {
        if (panel !== mine || i < 0 || i === mine.sel) return;
        mine.sel = i;
        Array.from(mine.row.children).forEach((c, k) => { c.classList.toggle('is-on', k === i); if (k === i) c.setAttribute('aria-current', 'true'); else c.removeAttribute('aria-current'); });
        const person = mine.people[i];
        const isCurrent = () => panel === mine && mine.people[mine.sel] === person;
        const head = (sub) => el('div', { class: 'ks-ppl-who' }, [el('span', { class: 'ks-ppl-who-name', text: person.name }), el('span', { class: 'ks-ppl-role', text: sub })]);
        const strip = (works, total) => mine.strip.replaceChildren(head(works.length ? 'Also in' : 'No other titles found'),
            ...works.map((w) => {
                const b = button('ks-ppl-mini', () => goTitle(w, b), [poster(w, 'w154'), el('span', { class: 'ks-ppl-ptext' }, [
                    el('span', { class: 'ks-ppl-name', text: w.title }),
                    el('span', { class: 'ks-ppl-meta' }, [year4(w.date) ? el('span', { text: year4(w.date) }) : null, w.lib ? libTag() : null])])]);
                return b;
            }),
            total ? button('ks-ppl-all', () => openPerson(person, mine.ctx), [total === 1 ? '1 title' : 'All ' + total + ' titles']) : '');
        // No filmography from TMDB: Kai's search for the name instead, in the same strip.
        const without = async (code) => {
            const found = await notCurrent(await kaiSearch(person.name), mine.ctx);
            if (!isCurrent()) return;
            if (found.length) return strip(found.slice().sort((a, b) => (b.lib ? 1 : 0) - (a.lib ? 1 : 0)).slice(0, 4), found.length);
            mine.strip.replaceChildren(
                el('div', { class: 'ks-ppl-who' }, [el('span', { class: 'ks-ppl-who-name', text: person.name }), el('span', { class: 'ks-ppl-role is-long', text: reason(code, person.name) })]),
                button('ks-ppl-all', () => goSearch(person.name), ['Search Kai'], 'Search Kai for ' + person.name));
        };

        mine.strip.replaceChildren(head('Also in'), ...skeleton('is-strip', 4));

        // Passing quickly over people must not ask about each of them.
        setTimeout(async () => {
            if (!isCurrent()) return;
            let info;
            try { info = await filmography(person, mine.ctx, isCurrent); } catch (e) { if (isCurrent() && e.code !== 'dropped') without(e.code); return; }
            if (!isCurrent()) return;
            const others = await notCurrent(info.works, mine.ctx);
            if (!isCurrent()) return;
            strip(others.slice().sort((a, b) => (b.lib ? 1 : 0) - (a.lib ? 1 : 0) || b.votes - a.votes).slice(0, 4), info.works.length);
        }, 260);
    }

    async function notCurrent(works, ctx) {
        const rec = await record(ctx, false).catch(() => null);
        const t = rec && norm(decode(rec.title));
        const y = rec && year4(rec.year);
        return works.filter((w) => !(w.imdb && w.imdb === ctx.id)).filter((w) => w.type !== ctx.type || !rec
            || !((rec.tmdb && String(rec.tmdb) === String(w.id)) || (norm(w.title) === t && year4(w.date) === y)));
    }

    function closePanel(restore) {
        if (!panel) return;
        const old = panel;
        const hadFocus = old.node.contains(document.activeElement);
        panel = null;
        panelClosedAt = Date.now();
        clearTimeout(old.dwell);
        old.node.remove();
        document.documentElement.classList.remove('ks-ppl-panel-open');
        if (hadFocus && restore && old.before && old.before.isConnected && old.before !== document.body) old.before.focus({ preventScroll: true });
        // An ordinary mouse move starts Stremio's own hide timer again.
        const box = playerNode();
        if (box) box.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true }));
        KS.emit('ks-cast-state', false);
    }

    /* ================================================================ input */

    function markInput() { document.documentElement.classList.toggle('ks-ppl-keys', byKeyboard); }

    function focusOn(node) {
        if (!node) return;
        node.focus({ preventScroll: true });
        node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    const focusables = (scope) => KS.qa('button', scope).filter((b) => b.offsetWidth > 0);

    /** Nearest control in a direction, by position on screen. */
    function neighbour(list, cur, key) {
        const c = cur.getBoundingClientRect();
        const cx = (c.left + c.right) / 2;
        const vertical = key === 'ArrowUp' || key === 'ArrowDown';
        const sign = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1;
        let best = null;
        let score = Infinity;
        list.forEach((n) => {
            if (n === cur) return;
            const r = n.getBoundingClientRect();
            const dx = (r.left + r.right) / 2 - cx;
            let s;
            if (vertical) {
                const gap = sign > 0 ? r.top - c.bottom : c.top - r.bottom;
                if (gap < -8) return;
                s = Math.round(Math.max(0, gap) / 24) * 10000 + Math.abs(dx);          // nearest row first, then nearest column
            } else {
                const overlap = Math.min(c.bottom, r.bottom) - Math.max(c.top, r.top);
                if (overlap < Math.min(c.height, r.height) * 0.4 || dx * sign <= 0) return;
                s = Math.abs(dx);
            }
            if (s < score) { score = s; best = n; }
        });
        return best;
    }

    function move(scope, key) {
        const list = focusables(scope);
        const cur = document.activeElement;
        if (list.indexOf(cur) < 0) { focusOn(list[0]); return; }
        let next = neighbour(list, cur, key);
        if (panel && scope === panel.node && next && next.parentNode === panel.row && cur.parentNode !== panel.row) next = panel.row.children[panel.sel] || next;
        if (next) focusOn(next);
        else if (key === 'ArrowUp' && stack.length) top().node.scrollTop = 0;
    }

    function tab(scope, back) {
        const list = focusables(scope);
        if (!list.length) return;
        const i = list.indexOf(document.activeElement);
        focusOn(list[(i + (back ? -1 : 1) + list.length) % list.length]);
    }

    const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
    const typing = (e) => { const t = e.target; return !!(t && t.tagName && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)); };

    // Capture phase on window: before Kai (document) and Stremio's player (window, bubble), which
    // would otherwise seek, leave the page, or pass the key on to mpv. Gamepad input arrives here
    // too, as key events made by Kai.
    function onKey(e) {
        if (!KS.enabled()) return;
        const screen = top();
        const plain = !e.ctrlKey && !e.altKey && !e.metaKey;
        if (!screen && !panel) {
            if (e.code === 'KeyC' && plain && !e.shiftKey && inPlayer() && !typing(e)) {
                stop(e);
                if (!e.repeat) { byKeyboard = true; openPanel(); }
            }
            return;
        }
        if (typing(e) || (!plain && e.key !== 'Tab')) return;
        const scope = screen ? screen.node : panel.node;
        if (/^(Arrow|Tab|Enter)/.test(e.key)) { byKeyboard = true; markInput(); }
        switch (e.key) {
            case 'ArrowUp': case 'ArrowDown': case 'ArrowLeft': case 'ArrowRight':
                stop(e); move(scope, e.key); return;
            case 'Tab':
                stop(e); tab(scope, e.shiftKey); return;
            case 'Enter':
                stop(e);
                if (!e.repeat && scope.contains(document.activeElement)) document.activeElement.click();
                return;
            case 'Escape': case 'Backspace':
                stop(e);
                if (!e.repeat) { if (screen) popScreen(); else closePanel(true); }
                return;
        }
        if (!screen) {
            if (e.code === 'KeyC' && !e.shiftKey) { stop(e); if (!e.repeat) closePanel(true); }
            // Space still plays and pauses; it must not also press the focused button.
            else if (e.code === 'Space') e.preventDefault();
            return;
        }
        if (e.code === 'Space') { stop(e); if (!e.repeat && scope.contains(document.activeElement)) document.activeElement.click(); return; }
        // Everything else would act on the page underneath. Function and media keys keep working.
        if (e.key.length === 1) stop(e);
    }

    // Also on window: Kai's skip-button handler (document, capture) takes every click in the
    // bottom-right of the player, which is where the panel is.
    function onClick(e) {
        const t = e.target;
        if (!t || !t.closest) return;
        if (t.closest('.ks-ppl-root, .ks-ppl-panel')) {
            const b = t.closest('button');
            e.stopImmediatePropagation();
            e.preventDefault();
            if (b && b.ksAct) b.ksAct();
            return;
        }
        if (panel && !stack.length && e.isTrusted !== false) {
            // Outside: close. A click on the picture only closes; a click on a control also does its job.
            const control = t.closest(KS.cls('control-bar-container') + ',' + KS.cls('nav-bar-container') + ',' + KS.cls('side-drawer') + ',' + KS.cls('menu-layer') + ',button,a');
            closePanel(false);
            if (!control) { e.stopImmediatePropagation(); e.preventDefault(); }
            return;
        }
        // Kai's back button jumps home when it lands on another details page. After following a
        // title from the Person screen, "back" should return to the page it was opened from.
        if (t.closest(KS.cls('back-button-container')) && fromDetails[KS.route()] && KS.enabled()) {
            delete fromDetails[KS.route()];
            stop(e);
            window.history.back();
        }
    }

    function goBackOne() { if (stack.length) popScreen(); else closePanel(true); }

    /** Kai's gamepad code calls history.back() for B. While something of ours is open, B closes that. */
    function guardGamepadBack() {
        const real = window.history.back;
        window.history.back = function () {
            if ((stack.length || panel) && KS.enabled()) {
                const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
                if (pads.some((p) => p && p.buttons[1] && p.buttons[1].pressed)) { goBackOne(); return undefined; }
            }
            return real.apply(window.history, arguments);
        };
    }

    /* ================================================================ wiring */

    KS.people = {
        castFor: castFor,                   // ({type, id, name?}) -> [{name, character, photo, order}], cache only
        creditsFor: creditsFor,             // TMDB, needs the user's key; rejects with .code otherwise
        episodeCredits: episodeCredits,
        filmography: filmography,
        inLibrary: inLibrary,
        tmdbState: tmdbState,
        portrait: portrait,                 // ({name, photo}, px) -> round portrait element
        openCast: openCast,
        openPerson: openPerson,
        isPanelOpen: () => !!panel
    };

    KS.on('ks-open-cast', openCast);
    KS.on('ks-open-person', (p) => openPerson(p, null));
    KS.on('ks-cast-toggle', () => {
        if (panel) { closePanel(true); return; }
        // The click on the button already closed the panel as an outside click: that was the toggle.
        if (Date.now() - panelClosedAt < 300) return;
        openPanel();
    });
    KS.on('ks-toggle', (on) => { if (!on) { closeScreens(true); closePanel(true); } });

    window.addEventListener('keydown', onKey, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('pointerdown', () => { byKeyboard = false; if (panel || stack.length) markInput(); }, true);
    window.addEventListener('mouseup', (e) => {                       // the mouse's back button
        if (e.button === 3 && (stack.length || panel)) { stop(e); goBackOne(); }
    }, true);
    window.addEventListener('hashchange', () => { closeScreens(false); closePanel(false); });
    window.addEventListener('resize', placePanel);

    KS.ready(() => {
        guardGamepadBack();
        KS.onDom(() => {
            if (stack.length) {
                if (!root.isConnected) document.body.appendChild(root);
                setInert(true);
            }
            if (!panel) return;
            const box = playerNode();
            if (!box) { closePanel(false); return; }
            if (!panel.node.isConnected) { box.appendChild(panel.node); panel.css = ''; }
            if (!stack.length && KS.q(KS.cls('menu-layer'), box)) { closePanel(false); return; }     // a Stremio menu opened over it
            placePanel();
        });
        // Class changes are not DOM mutations KS.onDom sees, so check for hidden controls ourselves.
        setInterval(() => {
            if (!panel || stack.length) return;
            const box = playerNode();
            if (box && /overlayHidden/.test(box.className)) holdControls();
        }, 500);
    });
})();
