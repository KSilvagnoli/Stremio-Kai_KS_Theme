# What this fork adds

This fork of [Stremio Kai](https://github.com/allecsc/Stremio-Kai) by allecsc adds a minimalist
interface layer and two audio helpers. Everything else is Kai as it is upstream. All additions
are separate files, so they can be removed without touching Kai's own.

## KS Theme

`portable_config/webmods/zz KS Theme/`

A layer of web mods that loads after Kai's own theme and restyles it: black background,
Inter type, glass panels, no glow, white accent. It also adds a few features.

- **Keys (`56-keys.js`):** `Ctrl -` and `Ctrl +` move the audio 100 ms earlier or later in the player and `Ctrl 0` resets it, with an "Audio +200 ms" chip while the offset isn't zero. They no longer zoom the page. Zoom moves to `Ctrl [`, `Ctrl ]` and `Ctrl \` (100%), and is kept between starts.
- **People without TMDB:** when TMDB can't be used (no key, or it is busy), a person's screen and the player's cast panel show what Kai's own search finds for their name, right in the overlay, instead of a "Search Kai" button. A TMDB "slow down" (429) now waits only as long as TMDB asks, then retries; the theme no longer follows Kai's one-hour TMDB pause.
- **Wheel (`57-wheel.js`):** over the player's timeline the wheel skips ahead (up) or back (down), the same as the arrow keys and with Stremio's skip length; Shift uses the short skip. Everywhere else it is Stremio's volume, as before.
- **Startup icon (`tools/set-startup-icon.py`):** puts the KS Theme icon into `stremio.exe` as the startup image and the window icon. Only those images change; the original is kept as `stremio original.exe`.
- **Logo:** the KS Theme icon (a spotlight with a play symbol as its shadow) replaces Kai's mark in the top-left corner, embedded in `20-nav.css`. Every size, the SVG masters and a `.ico` are in `images/icon/`.
- **Navigation:** a floating pill at the top centre (Home, Discover, Library, Calendar,
  Add-ons, search, settings). Kai's side bar and top buttons are restyled into it rather
  than replaced, so keyboard and gamepad navigation keep working.
- **Home, Library, Discover, Search:** a cleaner hero, shelves and poster cards that lift on
  hover and focus, and filter pills.
- **Details page:**
  - a monochrome IMDb rating
  - a stream picker that reads each add-on's text into rows showing quality, source,
    HDR type, audio (Dolby in blue, DTS in orange), size and bitrate
  - an All / 4K / 1080p filter, with the best match on top
  - a "Cast and crew" button
- **Player:**
  - a compact control bar centred at the bottom. Drag either side edge to resize it
    around its centre; double-click an edge to reset.
  - restyled menus
  - the clock at the top centre
  - chips at the top right for audio, picture, frame rate (SVP aware) and end time,
    which fade with the controls
- **Cast:**
  - a cast button in the control bar, or the `C` key, opens a cast panel over the film.
    Playback continues, and the panel never opens on pause.
  - from the panel or the details page you can open a Cast and crew screen, and from
    there a Person screen with their other work and "In library" tags.

`Ctrl+Alt+K` switches the whole theme off and on without restarting. Delete the folder to
remove it.

**TMDB key.** Cast with photos comes from what Kai already caches. A person's other work,
the full crew and per-episode guest stars need your own TMDB key, saved in Kai's settings
under Enhanced Metadata. Without one, the Person screen offers a Kai search instead. Requests
are queued, cached for weeks and only made when you open a panel or a person.

**Limits.** The page cannot blur the mpv video, so panels over the film use a dark
translucent fill instead of frosted glass. The stream picker parses free-form add-on text:
when a row's text gives no resolution, it shows the add-on's own text.

## Audio track info

`portable_config/webmods/UI/audio-track-info.*` and `portable_config/scripts/audio-track-info.lua`

- The player's audio menu shows each track on two lines: the language, then channels and
  format (for example "7.1 Dolby TrueHD Atmos" or "5.1 DTS-HD MA").
- English tracks are listed first, then Spanish, then the rest.
- The menu can be resized from its left edge.
- `Alt+F11` lists every audio track on screen, and switching tracks shows the new one.

## Audio prefer

`portable_config/scripts/audio-prefer.lua` and `portable_config/script-opts/audio-prefer.conf`

When a video starts, this keeps the chosen language and switches to the track that suits your
speakers, such as 5.1 for a soundbar or 7.1 for headphones. It skips commentary and leaves
tracks picked by hand alone. It is off by default; the config file has two ready-made setups.

## Tests

- `node tests/ks/details-parser.test.js` checks the stream text parser against 36 add-on
  stream texts.
- `python3 tests/ks/audio-prefer.test.py` checks the track choices (needs `pip install lupa`).

## Install over an existing Kai

Close Kai, copy `portable_config` from this repo into your Kai folder
(`%LOCALAPPDATA%\Programs\Stremio Kai`) and let it merge. Web mods load when Kai starts.

## Licence

GPL-3.0, the same as Stremio Kai. See `LICENSE.md`.
