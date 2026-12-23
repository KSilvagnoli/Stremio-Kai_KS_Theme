/**
 * @name Audio Track Info
 * @description Player audio menu: every track shows its language on the first line and
 *              channels + format on the second ("7.1 Dolby TrueHD Atmos", "5.1 DTS"), read from the
 *              file itself. English tracks come first, then Spanish, then the rest.
 *              The menu is wider and can be resized by dragging its left edge.
 * @version 2.1.1
 * @author Kevin (KS)
 */
(function () {
  "use strict";
  // The app runs this file when the page is created, before the page has any elements, and runs it
  // again if anything here throws. So: nothing below may throw, and a second run must do nothing.
  if (window.KsAudioTrackInfo) return;
  window.KsAudioTrackInfo = { version: "2.1.1" };

  let audioTracks = []; // audio entries of mpv's track-list, in file order (last list that had any)
  let stale = false;    // true while mpv reports no tracks (between two files)

  // ---------- formatting (same rules as scripts/audio-track-info.lua) ----------
  function channelsLabel(t) {
    const layout = String(t["demux-channels"] || "");
    const m = layout.match(/^(\d)\.(\d)/);
    if (m) return `${m[1]}.${m[2]}`;
    const n = Number(t["demux-channel-count"] || t["audio-channels"] || 0);
    return { 1: "1.0", 2: "2.0", 3: "2.1", 6: "5.1", 7: "6.1", 8: "7.1" }[n] || (n > 0 ? `${n}ch` : "");
  }

  function formatLabel(t) {
    const codec = String(t.codec || "").toLowerCase();
    const hint = `${t["codec-profile"] || ""} ${t["codec-desc"] || ""} ${t.title || ""}`.toLowerCase();
    const atmos = hint.includes("atmos") || hint.includes("joc");
    if (codec === "truehd") return [atmos ? "Dolby TrueHD Atmos" : "Dolby TrueHD", "dolby"];
    if (codec === "eac3") return [atmos ? "Dolby Digital Plus Atmos" : "Dolby Digital Plus", "dolby"];
    if (codec === "ac3") return ["Dolby Digital", "dolby"];
    if (codec === "dts") {
      if (/dts[:\-]?x/.test(hint)) return ["DTS:X", "dts"];
      if (/dts-hd ma|hd ma|master/.test(hint)) return ["DTS-HD MA", "dts"];
      if (/hra|high resolution/.test(hint)) return ["DTS-HD HRA", "dts"];
      if (/dts[- ]es/.test(hint)) return ["DTS-ES", "dts"];
      if (Number(t["demux-channel-count"] || 0) >= 8) return ["DTS-HD", "dts"]; // plain DTS has no 7.1
      return ["DTS", "dts"];
    }
    const other = { aac: "AAC", flac: "FLAC", opus: "Opus", mp3: "MP3", vorbis: "Vorbis" }[codec];
    if (other) return [other, "other"];
    if (codec.startsWith("pcm")) return ["PCM", "other"];
    return [codec ? codec.toUpperCase() : "", "other"];
  }

  // English first, then Spanish, then everything else (file order kept inside each group)
  function languageRank(track, shownLanguage) {
    const code = String(track.lang || "").toLowerCase();
    const shown = String(shownLanguage || "").toLowerCase();
    if (/^(en|eng)([-_]|$)/.test(code) || (!code && shown.startsWith("english"))) return 0;
    if (/^(es|spa)([-_]|$)/.test(code) || (!code && /^(spanish|espa)/.test(shown))) return 1;
    return 2;
  }

  // ---------- getting mpv's track-list from the messages the player already receives ----------
  function findTrackList(obj, depth = 0) {
    if (!obj || depth > 6) return null;
    if (Array.isArray(obj)) {
      if (obj.length && obj.every((x) => x && typeof x === "object" && "type" in x && "id" in x)) return obj;
      for (const x of obj) {
        const r = findTrackList(x, depth + 1);
        if (r) return r;
      }
      return null;
    }
    if (typeof obj === "object") {
      if (obj.name === "track-list" && Array.isArray(obj.data)) return obj.data;
      for (const k of Object.keys(obj)) {
        const r = findTrackList(obj[k], depth + 1);
        if (r) return r;
      }
    }
    return null;
  }

  function onMessage(e) {
    let data = e && e.data;
    if (typeof data === "string") {
      if (!data.includes("track-list")) return;
      try { data = JSON.parse(data); } catch { return; }
    } else if (!data || !JSON.stringify(data).includes("track-list")) {
      return;
    }
    const list = findTrackList(data);
    if (!list) return;
    const audio = list.filter((t) => t && t.type === "audio");
    // an empty list is what mpv sends between two files: keep the last good one, decorate() checks
    // it against the menu anyway and asks for a fresh one when it doesn't fit
    if (audio.length) {
      audioTracks = audio;
      stale = false;
      requestRetries = 0;
    } else {
      stale = true;
    }
    burst();
  }

  function safeOnMessage(e) {
    try { onMessage(e); } catch (err) { console.warn("[Audio Track Info]", err); }
  }
  try { window.chrome?.webview?.addEventListener("message", safeOnMessage); } catch { /* not in the app shell */ }
  window.addEventListener("message", safeOnMessage);

  // The list mpv sends when a movie starts doesn't always reach this mod (it used to show up only
  // after switching tracks). So when the menu is open and we have no matching list, ask mpv for it:
  // observing a property makes mpv send its current value right away.
  // Every ask leaves one more listener inside mpv for the rest of the session, so asks are spaced out
  // and capped; the count starts over when a list arrives or another menu opens.
  const MAX_REQUESTS = 5;
  let lastRequest = 0;
  let requestRetries = 0;
  let retryTimer = 0;
  const seenMenus = new WeakSet();
  function requestTracks(menu) {
    if (!seenMenus.has(menu)) {
      seenMenus.add(menu);
      requestRetries = 0;
    }
    const now = Date.now();
    const wait = 1500 * 2 ** Math.min(requestRetries, 2); // 1.5 s, 3 s, then 6 s apart
    if (requestRetries < MAX_REQUESTS && now - lastRequest >= wait) {
      lastRequest = now;
      requestRetries += 1;
      try {
        window.chrome?.webview?.postMessage(
          JSON.stringify({ type: 6, object: "transport", method: "handleInboundJSON", args: ["mpv-observe-prop", "track-list"] }),
        );
      } catch { /* not in the app shell */ }
    }
    // look again later, whether or not this call was allowed to ask: never wait on a page change
    if (!retryTimer) {
      retryTimer = setTimeout(() => {
        retryTimer = 0;
        scheduleDecorate();
      }, Math.max(300, lastRequest + wait - now + 100));
    }
  }

  // ---------- the audio menu ----------
  // Stremio's markup:  .audio-menu > .container > .list > .option[data-id] > .info > (.lang, .label)
  function findAudioMenu() {
    for (const menu of document.querySelectorAll('[class*="audio-menu"]')) {
      const options = [...menu.querySelectorAll('[class*="option"]')].filter(
        (o) => !o.querySelector('[class*="option"]'), // innermost only
      );
      if (options.length) return { menu, options };
    }
    return { menu: null, options: [] };
  }

  // wider menu, resizable by dragging its left edge; the width is remembered
  const WIDTH_KEY = "ks-audio-menu-width-v2";
  const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const defaultWidth = () => Math.round(24 * rem());

  function savedWidth() {
    try { return parseInt(localStorage.getItem(WIDTH_KEY) || "", 10); } catch { return NaN; }
  }

  function setupMenu(menu, options) {
    // Stremio rewrites the menu's class attribute while it fades in and out, so a class of ours can
    // vanish at any time: go by what is really there (the width, the handle) on every pass.
    if (!menu.classList.contains("ks-audio-menu")) menu.classList.add("ks-audio-menu");
    if (!menu.style.width) {
      if (getComputedStyle(menu).position === "static") menu.style.position = "relative";
      const saved = savedWidth();
      menu.style.width = `${saved > 200 ? saved : defaultWidth()}px`;
      menu.style.maxWidth = "90vw";
    }
    if (![...menu.children].some((c) => c.classList.contains("ks-audio-resize"))) {
      const handle = document.createElement("div");
      handle.className = "ks-audio-resize";
      handle.title = "Drag to resize, double-click to reset";
      menu.appendChild(handle);

      handle.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        handle.setPointerCapture(e.pointerId);
        const startX = e.clientX;
        const startW = menu.getBoundingClientRect().width;
        const move = (ev) => {
          const w = Math.max(14 * rem(), Math.min(window.innerWidth * 0.9, startW + (startX - ev.clientX)));
          menu.style.width = `${Math.round(w)}px`;
        };
        const up = () => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", up);
          try { localStorage.setItem(WIDTH_KEY, String(Math.round(menu.getBoundingClientRect().width))); } catch { /* ignore */ }
        };
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", up);
      });
      handle.addEventListener("click", (e) => e.stopPropagation());
      handle.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        menu.style.width = `${defaultWidth()}px`;
        try { localStorage.removeItem(WIDTH_KEY); } catch { /* ignore */ }
      });
    }
    // the list inside has its own fixed width: make it fill the menu
    for (let el = options[0].parentElement; el && el !== menu; el = el.parentElement) {
      if (!el.classList.contains("ks-audio-wide")) el.classList.add("ks-audio-wide");
    }
  }

  // Stremio's data-id is "EMBEDDED_<mpv track id>"
  function trackById(opt) {
    const m = /(\d+)$/.exec(opt.getAttribute("data-id") || "");
    return m ? audioTracks.find((t) => String(t.id) === m[1]) : undefined;
  }

  // one track per row, or null when our list is not the one this menu shows
  function matchTracks(options) {
    if (!audioTracks.length || options.length !== audioTracks.length) return null;
    const byId = options.map(trackById);
    if (byId.every(Boolean) && new Set(byId).size === options.length) return byId;
    return audioTracks.slice(); // ids unusable: same order as the file
  }

  function setText(el, text) {
    if (el.textContent !== text) el.textContent = text;
  }

  // Runs often and must be safe to repeat: every pass checks what each row really has and puts back
  // whatever is missing (Stremio re-creates the rows each time the menu opens).
  function decorate() {
    const { menu, options } = findAudioMenu();
    if (!menu) return;
    setupMenu(menu, options);
    const tracks = matchTracks(options);
    if (!tracks) {
      requestTracks(menu); // no list yet, or one from another file: get the current one
      return;
    }
    if (stale) requestTracks(menu); // the list fits but may be the last file's: check, decorate meanwhile

    options.forEach((opt, i) => {
      const t = tracks[i];

      // the text lines Stremio made: the first is the language, the rest is the track's title
      const texts = [...opt.querySelectorAll("*")].filter(
        (el) =>
          !el.closest(".ks-audio-line") &&
          [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()),
      );
      const langEl = texts[0];
      if (!langEl) return;
      const titleEls = texts.slice(1);
      titleEls.forEach((el) => { if (!el.classList.contains("ks-audio-hidden")) el.classList.add("ks-audio-hidden"); });
      const info = langEl.parentElement;
      if (!info.classList.contains("ks-audio-info")) info.classList.add("ks-audio-info");

      let line = [...opt.querySelectorAll(".ks-audio-line")].find((l) => l.children.length === 3);
      opt.querySelectorAll(".ks-audio-line").forEach((l) => { if (l !== line) l.remove(); });
      if (!line) {
        line = document.createElement("div");
        line.className = "ks-audio-line";
        line.innerHTML = '<span class="ks-audio-ch"></span><span class="ks-audio-fmt"></span><span class="ks-audio-title"></span>';
      }
      if (line.previousElementSibling !== langEl) langEl.after(line);

      const [fmt, family] = formatLabel(t);
      const ch = channelsLabel(t);
      const title = titleEls.map((el) => el.textContent.trim()).filter(Boolean).join(" \u00b7 ");
      setText(line.children[0], ch);
      setText(line.children[1], fmt);
      setText(line.children[2], title);
      if (line.children[1].dataset.family !== family) line.children[1].dataset.family = family;

      // English first, then Spanish, then the rest (visual order only, the list itself is untouched)
      const order = String(languageRank(t, langEl.textContent));
      if (opt.style.order !== order) opt.style.order = order;
    });
  }

  // ---------- when to look ----------
  const onPlayer = () => String(location.hash).startsWith("#/player");

  let scheduled = false;
  function scheduleDecorate() {
    if (scheduled || !onPlayer()) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      try { decorate(); } catch (e) { console.warn("[Audio Track Info]", e); }
    }, 30);
  }
  function later(ms) {
    setTimeout(scheduleDecorate, ms);
  }
  // a few passes in a row: covers the menu's fade-in and Stremio redrawing the rows
  function burst() {
    scheduleDecorate();
    [120, 300, 700].forEach(later);
  }

  // 1. page changes. The page has no root element yet when the app first runs this file, and
  //    observing nothing throws, which is what left 2.1.0 without this watcher: wait for the root.
  let observing = false;
  let observerFailures = 0;
  function startObserver() {
    if (observing) return;
    const root = document.documentElement;
    if (!root) {
      setTimeout(startObserver, 50);
      return;
    }
    try {
      new MutationObserver(scheduleDecorate).observe(root, { childList: true, subtree: true });
      observing = true;
      scheduleDecorate();
    } catch (e) {
      observerFailures += 1;
      if (observerFailures === 1) console.warn("[Audio Track Info]", e);
      if (observerFailures < 10) setTimeout(startObserver, 500); // 2. and 3. below still cover it
    }
  }
  startObserver();
  document.addEventListener("DOMContentLoaded", startObserver);

  // 2. anything the person does: opening the menu is a click or a key
  ["click", "pointerup", "keyup"].forEach((type) => {
    window.addEventListener(type, () => { if (onPlayer()) burst(); }, true);
  });
  window.addEventListener("hashchange", burst);

  // 3. a slow look-around while the player is open, in case 1 and 2 both miss
  setInterval(() => { if (onPlayer() && !document.hidden) scheduleDecorate(); }, 700);
})();
