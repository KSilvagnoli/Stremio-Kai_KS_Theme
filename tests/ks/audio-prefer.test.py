# python3 audio-prefer.test.py   (needs: pip install lupa)
# Checks which audio track portable_config/scripts/audio-prefer.lua picks.
import os, sys
from lupa import LuaRuntime
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../portable_config/scripts/audio-prefer.lua")).read()

def run(tracks, conf=None):
    lua = LuaRuntime(unpack_returned_tuples=True)
    state = {"aid": next(t["id"] for t in tracks if t.get("selected"))}
    g = lua.globals()
    def get_native(name):
        if name == "track-list":
            return lua.table_from([lua.table_from({k: v for k, v in dict(t, selected=(t["id"] == state["aid"])).items() if v is not None}) for t in tracks])
    events, observers = {}, []
    def set_num(name, v):
        state["aid"] = int(v)
        for f in observers: f(name, v)
    g.__mp = lua.table_from({"get_property_native": get_native, "set_property_number": set_num,
        "get_time": lambda: 0, "register_event": lambda n, f: events.__setitem__(n, f),
        "observe_property": lambda n, t, f: observers.append(f)})
    g.__msg = lua.table_from({"info": lambda s: None})
    def read_options(o, name):
        for k, v in (conf or {}).items(): o[k] = v
    g.__opt = lua.table_from({"read_options": read_options})
    lua.execute("package.preload['mp']=function() return __mp end; package.preload['mp.msg']=function() return __msg end; package.preload['mp.options']=function() return __opt end")
    lua.execute(src)
    events["file-loaded"]()
    return state["aid"]

def A(id, lang, ch, codec, sel=False, title=None):
    return {"type": "audio", "id": id, "lang": lang, "demux-channel-count": ch, "codec": codec, "selected": sel, "title": title}

FIVE = {"enabled": True, "channels": 6, "codecs": "eac3,dts,ac3,truehd"}
SEVEN = {"enabled": True, "channels": 8, "codecs": "truehd,dts,eac3,ac3"}
cases = [
    ("5.1: 7.1 TrueHD first, then DD 5.1 and DTS 5.1", [A(1,"eng",8,"truehd",True),A(2,"eng",6,"ac3"),A(3,"eng",6,"dts"),A(4,"spa",6,"ac3")], FIVE, 3),
    ("5.1: only 7.1 and a stereo commentary", [A(1,"eng",8,"truehd",True),A(2,"eng",2,"ac3",title="Commentary")], FIVE, 1),
    ("5.1: DD+ 5.1 wins", [A(1,"eng",8,"truehd",True),A(2,"eng",6,"eac3"),A(3,"eng",6,"dts")], FIVE, 2),
    ("5.1: Spanish selected stays Spanish", [A(1,"eng",8,"truehd"),A(2,"eng",6,"ac3"),A(3,"spa",8,"dts",True),A(4,"spa",6,"ac3")], FIVE, 4),
    ("5.1: already 5.1", [A(1,"eng",6,"eac3",True),A(2,"eng",2,"aac")], FIVE, 1),
    ("5.1: 5.1 commentary never wins", [A(1,"eng",8,"truehd",True),A(2,"eng",6,"ac3",title="Director's Commentary")], FIVE, 1),
    ("5.1: no language tags", [A(1,None,8,"truehd",True),A(2,None,6,"ac3")], FIVE, 2),
    ("7.1: keeps the 7.1 track", [A(1,"eng",8,"truehd",True),A(2,"eng",6,"ac3")], SEVEN, 1),
    ("7.1: moves from 5.1 to 7.1", [A(1,"eng",6,"ac3",True),A(2,"eng",8,"truehd")], SEVEN, 2),
    ("off: changes nothing", [A(1,"eng",8,"truehd",True),A(2,"eng",6,"ac3")], {"enabled": False}, 1),
]
failed = 0
for name, tracks, conf, want in cases:
    got = run(tracks, conf)
    ok = got == want
    failed += not ok
    print(("PASS" if ok else "FAIL"), name, "->", got)
print(f"{len(cases) - failed} / {len(cases)} passed")
sys.exit(1 if failed else 0)
