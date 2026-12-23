// node details-parser.test.js : checks the stream text parser in 40-details.js
const P = require('../../portable_config/webmods/zz KS Theme/40-details.js');
// [name, description, expected { q, src, hdr, au, ch, gb, seed, cached, codec, lang, mbps, enough }, extra input]
const T = [
  ['Torrentio\n4k DV | HDR10+', 'Dune.2021.2160p.BluRay.REMUX.HEVC.DV.HDR10+.TrueHD.7.1.Atmos-GRP\n👤 87 💾 78.4 GB ⚙️ TorrentGalaxy', { q: '4K', src: 'Remux', hdr: 'HDR10+ · Dolby Vision', au: 'Dolby TrueHD Atmos', ch: '7.1', gb: 78.4, seed: 87, codec: 'HEVC' }],
  ['[RD+] Torrentio\n1080p', 'Heat.1995.1080p.BluRay.x264.DTS-HD.MA.5.1-FGT\n👤 12 💾 14.1 GB ⚙️ 1337x\n🇬🇧 / 🇪🇸', { q: '1080p', src: 'Blu-ray', hdr: 'SDR', au: 'DTS-HD MA', ch: '5.1', gb: 14.1, cached: true, lang: 'EN ES', codec: 'H.264' }],
  ['[RD download] Torrentio\n4k', 'Movie.Name.2023.2160p.WEB-DL.DDP5.1.Atmos.DV.H.265-FLUX\n👤 301 💾 24.6 GB', { q: '4K', src: 'Web', hdr: 'Dolby Vision', au: 'Dolby Digital+ Atmos', ch: '5.1', cached: false }],
  ['Torrentio\n720p', 'Show S01E05 720p HDTV x264-KILLERS\n👤 44 💾 312.5 MB ⚙️ EZTV', { q: '720p', src: 'HDTV', hdr: 'SDR', au: null, gb: 0.305, codec: 'H.264' }],
  ['Torrentio\nCAM', 'Big.New.Movie.2025.HDCAM.x264-NoGRP\n👤 900 💾 1.9 GB', { q: 'SD', src: 'Cam' }],
  ['Torrentio\n1080p', 'New Movie (2025) 1080p TS x264 AAC\n👤 5 💾 2 GB', { q: '1080p', src: 'Telesync', au: 'AAC' }],
  ['Comet', '[RD⚡] Comet 2160p\n📄 The.Film.2022.2160p.UHD.BluRay.x265.10bit.HDR.DTS-X.7.1-SWTYBLZ\n📹 hevc • HDR 🔊 DTS:X • 7.1\n💾 38.2 GB 🔎 Bitmagnet', { q: '4K', src: 'Blu-ray', hdr: 'HDR', au: 'DTS:X', ch: '7.1', gb: 38.2, cached: true }],
  ['[RD⬇️] Comet 1080p', 'The.Film.2022.1080p.WEBRip.x265-RARBG\n💾 1.8 GB', { q: '1080p', src: 'WebRip', cached: false, codec: 'HEVC' }],
  ['MediaFusion | ElfHosted RD 🧲 #1080p⚡', '📂 Series.S02E03.1080p.AMZN.WEB-DL.DDP5.1.H.264-NTb.mkv\n💾 3.2 GB / 💾 28 GB 👤 18\n🌐 English + Spanish', { q: '1080p', src: 'Web', au: 'Dolby Digital+', ch: '5.1', gb: 3.2, seed: 18, lang: 'EN ES' }],
  ['AIOStreams\n𝟰𝗞', '🎥 BluRay REMUX 🎞️ HEVC\n📺 HDR10 | DV 🎧 Atmos | TrueHD 🔊 7.1\n📦 71.2 GB 📊 62 Mbps\n🌎 🇺🇸', { q: '4K', src: 'Remux', hdr: 'HDR10 · Dolby Vision', au: 'Dolby TrueHD Atmos', ch: '7.1', gb: 71.2, mbps: 62, lang: 'EN' }],
  ['AIOStreams', 'ᴅᴠ ʜᴅʀ 2160p ᴡᴇʙ-ᴅʟ ᴅᴅ+ 5.1', { q: '4K', src: 'Web', hdr: 'HDR · Dolby Vision', au: 'Dolby Digital+', ch: '5.1' }],
  ['Jackettio', "Charlotte's Web (2006) 1080p BRRip x264 AC3 5.1\nSeeds: 33 Size: 2.7GB", { q: '1080p', src: 'Blu-ray', au: 'Dolby Digital', ch: '5.1', gb: 2.7, seed: 33 }],
  ['Usenet', 'Blade.Runner.2049.2017.1080p.UHD.BluRay.DDP7.1.HDR10.x265-NCmt', { q: '1080p', src: 'Blu-ray', hdr: 'HDR10', au: 'Dolby Digital+', ch: '7.1' }],
  ['Easynews+', '🕛 2:35:01 📦 7.1 GB\nMovie 2020 1080p', { q: '1080p', ch: null, gb: 7.1, au: null }],
  ['TPB+', 'Mr.Hollands.Opus.1995.720p.BluRay.DD5.1.x264', { q: '720p', au: 'Dolby Digital', ch: '5.1' }],
  ['Orion', 'Movie 2019 2160p | HEVC | DTS-HD MA 7.1 | HDR10Plus | 55,3 GB', { q: '4K', hdr: 'HDR10+', au: 'DTS-HD MA', ch: '7.1', gb: 55.3 }],
  ['Peer', 'Movie.2018.1080p.BluRay.DTS.x264-HDMaNiAcS', { q: '1080p', au: 'DTS', src: 'Blu-ray' }],
  ['Peer', 'Movie_2018_480p_DVDRip_XviD_MP3\n1,234 MB', { q: '480p', src: 'DVD', au: 'MP3', gb: 1.205, codec: 'XviD' }],
  ['Knaben', 'Movie 2016 1080p BluRay DDP5 1 x265-GRP', { q: '1080p', au: 'Dolby Digital+', ch: '5.1' }],
  ['Knaben', '[SubsPlease] Anime Show - 07 (1080p) [ABCD1234].mkv', { q: '1080p', src: null, au: null }],
  ['Nyaa', '[Group] Anime (BD 1920x1080 x265 10bit FLAC 2.0) [Dual Audio]', { q: '1080p', src: 'Blu-ray', au: 'FLAC', ch: '2.0', lang: 'Dual audio' }],
  ['Zilean', 'Film.2024.MULTi.VFF.2160p.WEB.EAC3.5.1.HDR10P.H265-GRP\n12,5 Go', { q: '4K', src: 'Web', hdr: 'HDR10+', au: 'Dolby Digital+', ch: '5.1', gb: 12.5, lang: 'FR Multi' }],
  ['DMM', 'Pelicula.2022.1080p.WEB-DL.Castellano.AC3.5.1.Eng.Subs.mkv', { q: '1080p', lang: 'ES', au: 'Dolby Digital' }],
  ['Local', 'Concert.2015.1080i.HDTV.MPEG2.DD2.0.ts', { q: '1080i', src: 'HDTV', au: 'Dolby Digital', ch: '2.0', codec: 'MPEG-2' }],
  ['Peer', 'Old.Film.1972.4K.Restored.1080p.BluRay.FLAC.1.0.x264', { q: '1080p', au: 'FLAC', ch: '1.0' }],
  ['Peer', 'Movie.2009.AI.Upscaled.2160p.x265.AAC', { q: '4K', src: 'Upscale', hdr: 'HDR not listed' }],
  ['Demo', 'Nature.8K.HLG.AV1.Opus.Stereo.webm', { q: '8K', hdr: 'HLG', au: 'Opus', ch: '2.0', codec: 'AV1' }],
  ['Peer', 'Movie.2021.IMAX.2160p.DSNP.WEB-DL.DDPA5.1.DV.HDR10.H.265-FLUX', { q: '4K', hdr: 'HDR10 · Dolby Vision', au: 'Dolby Digital+ Atmos', ch: '5.1' }],
  ['Peer', 'Movie 2010 2160p TrueHD 7.1.4 Atmos + AC3 5.1 ⭐ 6.1', { au: 'Dolby TrueHD Atmos', ch: '7.1.4' }],
  ['Hint', 'Play now', { q: '4K', src: 'Remux', au: 'DTS-HD MA', ch: '5.1', gb: 40, enough: true }, { filename: 'M.2020.2160p.REMUX.DTS-HD.MA.5.1.mkv', videoSize: 40 * 1024 ** 3 }],
  ['Netflix', 'Watch on Netflix', { q: null, enough: false, gb: null, au: null }],
  ['Radio 5', 'Configure your add-on\nTap here', { q: null, enough: false }],
  ['WatchHub', '', { q: null, enough: false }],
  ['Speedy', 'Movie.2020.1080p.WEB.h264 speed 5.1 MB/s 💾 4 GB', { ch: null, gb: 4, q: '1080p' }],
  ['Peer', 'Movie.2017.1080p.BluRay.DTS-ES.6.1.x264-GRP 👥 9', { au: 'DTS', ch: '6.1', seed: 9 }],
  ['Peer', 'Movie.2017.PROPER.v2.0.720p.HDRip.6CH.x264', { src: 'HDRip', ch: '5.1', q: '720p' }],
];
let ok = 0;
T.forEach(([name, description, e, extra], i) => {
  const p = P.parse({ name, description, ...extra });
  const got = { q: p.quality, src: p.source, hdr: P.hdrText(p), au: p.audio && p.audio.name, ch: p.channels, gb: p.size && p.size / 1024 ** 3, seed: p.seeders, cached: p.cached, codec: p.codec, lang: p.languages.join(' '), mbps: p.mbps, enough: p.enough };
  const bad = Object.keys(e).filter((k) => typeof e[k] === 'number' && typeof got[k] === 'number' ? Math.abs(e[k] - got[k]) > 0.01 : e[k] !== got[k]);
  if (bad.length) console.log(`FAIL ${i + 1} ${description.slice(0, 60)}`, bad.map((k) => `${k}: want ${e[k]} got ${got[k]}`)); else ok++;
});
// ranking and wording
const p = (d) => P.parse({ name: '', description: d });
const order = (list) => list.map(p).map((x, i) => [x, i]).sort((a, b) => P.compare(a[0], b[0])).map((x) => x[1]).join();
const R = [
  [order(['2024 1080p REMUX TrueHD 30 GB', '2024 2160p WEB-DL AAC 9 GB']), '1,0'],
  [order(['2024 2160p BluRay DTS-HD MA 50 GB', '2024 2160p REMUX DD5.1 40 GB']), '1,0'],
  [order(['2024 2160p REMUX AC3 70 GB', '2024 2160p REMUX TrueHD Atmos 60 GB']), '1,0'],
  [order(['2024 1080p HDCAM 90 GB', '2024 720p WEB-DL 1 GB']), '1,0'],
  [order(['[RD download] 2160p REMUX 80 GB', '[RD+] 1080p WEB-DL 5 GB']), '1,0'],
  [P.minutesFrom('148 min'), 148], [P.minutesFrom('2h 35m'), 155], [P.minutesFrom('1 h'), 60],
  [P.bitrateText(P.bitrate(p('78.4 GB'), 155)), '72 Mbps'], [P.sizeText(p('702 MB').size), '702 MB'],
];
R.forEach(([g, w], i) => { if (g === w) ok++; else console.log('FAIL rank/word', i + 1, g, w); });
console.log(`${ok} / ${T.length + R.length} passed (${T.length} stream texts)`);
process.exit(ok === T.length + R.length ? 0 : 1);
