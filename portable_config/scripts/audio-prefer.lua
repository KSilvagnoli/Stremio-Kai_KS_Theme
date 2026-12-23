-- audio-prefer.lua
-- Picks the audio track that suits this machine's speakers when a video starts.
-- Stremio selects the first track in your language, which on most remuxes is the 7.1 one.
-- This script keeps the language Stremio (or mpv) chose and switches to the best match
-- for the layout and formats set in script-opts/audio-prefer.conf.
-- It only acts in the first few seconds after a file loads, so a track you pick by hand stays.

local mp = require 'mp'
local msg = require 'mp.msg'
local options = require 'mp.options'

local opts = {
    enabled = true,
    -- preferred number of channels: 6 = 5.1, 8 = 7.1, 2 = stereo
    channels = 6,
    -- formats in order of preference (mpv codec names), best first
    codecs = "eac3,dts,ac3,truehd",
    -- seconds after load during which a change of track is treated as an automatic one
    window = 4,
}
options.read_options(opts, "audio-prefer")

local codec_rank = {}
do
    local n = 0
    for name in string.gmatch(opts.codecs, "[^,%s]+") do
        n = n + 1
        codec_rank[string.lower(name)] = n
    end
end

local function channel_score(count)
    count = tonumber(count) or 0
    if count == opts.channels then return 3 end
    if count > opts.channels then return 2 end      -- more channels than wanted: can be mixed down
    if count > 2 then return 1 end
    return 0
end

local function codec_score(codec)
    local rank = codec_rank[string.lower(codec or "")]
    if not rank then return 0 end
    return 100 - rank
end

local function is_commentary(track)
    local title = string.lower(track.title or "")
    return title:find("comment", 1, true) ~= nil or title:find("descripti", 1, true) ~= nil
end

local function score(track)
    local s = channel_score(track["demux-channel-count"]) * 1000 + codec_score(track.codec)
    if is_commentary(track) then s = s - 100000 end
    return s
end

local deadline = nil

local function pick()
    if not opts.enabled then return end
    local tracks = mp.get_property_native("track-list") or {}
    local current = nil
    for _, t in ipairs(tracks) do
        if t.type == "audio" and t.selected then current = t end
    end
    if not current then return end

    local best, best_score = nil, nil
    for _, t in ipairs(tracks) do
        if t.type == "audio" and t.lang == current.lang then
            local s = score(t)
            if best == nil or s > best_score or (s == best_score and t.id < best.id) then
                best, best_score = t, s
            end
        end
    end

    if best and best.id ~= current.id and best_score > score(current) then
        msg.info(string.format("switching audio track %d -> %d (%s, %s ch, %s)",
            current.id, best.id, tostring(best.lang), tostring(best["demux-channel-count"]), tostring(best.codec)))
        mp.set_property_number("aid", best.id)
    end
end

mp.register_event("file-loaded", function()
    deadline = mp.get_time() + opts.window
    pick()
end)

mp.observe_property("aid", "native", function()
    if deadline and mp.get_time() < deadline then pick() end
end)

mp.register_event("end-file", function() deadline = nil end)
