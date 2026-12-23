-- Audio Track Info for Stremio Kai (mpv)
-- Shows the format and channels of audio tracks on screen:
--   * when you switch audio track: "Audio 2/4: English - Dolby TrueHD Atmos 7.1"
--   * Alt+F11: the full list of audio tracks, the current one marked
-- Works no matter what the track titles say: it reads the codec and channel count from the file.

local mp = require "mp"

local function channels_label(t)
    local layout = t["demux-channels"] or ""
    local n = tonumber(t["demux-channel-count"] or t["audio-channels"] or 0) or 0
    local a, b = layout:match("^(%d)%.(%d)")
    if a then return a .. "." .. b end
    if n == 1 then return "1.0" end
    if n == 2 then return "2.0" end
    if n == 3 then return "2.1" end
    if n == 6 then return "5.1" end
    if n == 7 then return "6.1" end
    if n == 8 then return "7.1" end
    if n > 0 then return n .. "ch" end
    return "?"
end

local function format_label(t)
    local codec = (t.codec or ""):lower()
    local hint = ((t["codec-profile"] or "") .. " " .. (t["codec-desc"] or "") .. " " .. (t.title or "")):lower()
    local atmos = hint:find("atmos", 1, true) or hint:find("joc", 1, true)
    if codec == "truehd" then return atmos and "Dolby TrueHD Atmos" or "Dolby TrueHD", "dolby" end
    if codec == "eac3" then return atmos and "Dolby Digital Plus Atmos" or "Dolby Digital Plus", "dolby" end
    if codec == "ac3" then return "Dolby Digital", "dolby" end
    if codec == "dts" then
        if hint:find("dts:x", 1, true) or hint:find("dts-x", 1, true) or hint:find("dtsx", 1, true) then return "DTS:X", "dts" end
        if hint:find("ma", 1, true) and (hint:find("dts-hd ma", 1, true) or hint:find("master", 1, true) or hint:find("hd ma", 1, true)) then return "DTS-HD MA", "dts" end
        if hint:find("hra", 1, true) or hint:find("high resolution", 1, true) then return "DTS-HD HRA", "dts" end
        if hint:find("dts-es", 1, true) or hint:find("dts es", 1, true) then return "DTS-ES", "dts" end
        if (tonumber(t["demux-channel-count"] or 0) or 0) >= 8 then return "DTS-HD", "dts" end -- plain DTS has no 7.1
        return "DTS", "dts"
    end
    if codec == "aac" then return "AAC", "other" end
    if codec == "flac" then return "FLAC", "other" end
    if codec == "opus" then return "Opus", "other" end
    if codec == "mp3" then return "MP3", "other" end
    if codec == "vorbis" then return "Vorbis", "other" end
    if codec:find("^pcm") then return "PCM", "other" end
    return (codec ~= "" and codec:upper() or "Audio"), "other"
end

local function describe(t)
    local fmt = format_label(t)
    local lang = t.lang and t.lang:upper() or nil
    local parts = {}
    if lang then parts[#parts + 1] = lang end
    parts[#parts + 1] = channels_label(t) .. " " .. fmt
    if t.title and t.title ~= "" then parts[#parts + 1] = "(" .. t.title .. ")" end
    return table.concat(parts, " - ")
end

local function audio_tracks()
    local list = {}
    for _, t in ipairs(mp.get_property_native("track-list") or {}) do
        if t.type == "audio" then list[#list + 1] = t end
    end
    return list
end

local function show_current()
    local tracks = audio_tracks()
    for i, t in ipairs(tracks) do
        if t.selected then
            mp.osd_message(string.format("Audio %d/%d: %s", i, #tracks, describe(t)), 4)
            return
        end
    end
end

local function show_list()
    local tracks = audio_tracks()
    if #tracks == 0 then mp.osd_message("No audio tracks", 3) return end
    local lines = { "Audio tracks:" }
    for i, t in ipairs(tracks) do
        lines[#lines + 1] = string.format("%s %d. %s", t.selected and ">" or "  ", i, describe(t))
    end
    mp.osd_message(table.concat(lines, "\n"), 8)
end

local loaded = false
mp.register_event("file-loaded", function() loaded = false; mp.add_timeout(1, function() loaded = true end) end)
mp.observe_property("aid", "native", function()
    if loaded then show_current() end   -- skip the automatic pick at load, show only real switches
end)
mp.add_key_binding(nil, "list", show_list)

-- for tests outside mpv
return { format_label = format_label, channels_label = channels_label, describe = describe }
