"""
Put the KS Theme icon into Stremio Kai's stremio.exe: the image shown while Kai starts,
and the window and taskbar icon. The theme can't change these, because they are built into the program.

    python tools/set-startup-icon.py "C:\\Users\\<you>\\AppData\\Local\\Programs\\Stremio Kai\\stremio.exe"

Close Kai first. It needs the "lief" package (pip install lief).
The original is kept next to it as "stremio original.exe"; to undo, delete stremio.exe and rename that back.
A Kai update replaces stremio.exe, so run this again after updating.
"""
import os
import shutil
import struct
import sys

import lief

HERE = os.path.dirname(os.path.abspath(__file__))
ICONS = os.path.join(HERE, '..', 'images', 'icon')
SPLASH = 10          # RT_RCDATA: the startup image
ICON, GROUP = 3, 14  # RT_ICON images and the RT_GROUP_ICON list that names them


def png(px):
    with open(os.path.join(ICONS, 'exe-%d.png' % px), 'rb') as f:
        return f.read()


def main(exe):
    if not os.path.isfile(exe):
        sys.exit('No such file: ' + exe)
    backup = os.path.join(os.path.dirname(exe), 'stremio original.exe')
    if not os.path.exists(backup):
        shutil.copy2(exe, backup)
    b = lief.PE.parse(backup)
    res = {t.id: t for t in b.resources.childs}
    if SPLASH not in res or ICON not in res or GROUP not in res:
        sys.exit('This stremio.exe does not have the expected images; nothing was changed.')

    # The icon list says each image's size; give every slot our picture at that size.
    leaf = res[GROUP].childs[0].childs[0]
    g = bytearray(bytes(leaf.content))
    count = struct.unpack_from('<H', g, 4)[0]
    data = {}
    for i in range(count):
        off = 6 + i * 14
        w, h, _, _, _, _, _, nid = struct.unpack_from('<BBBBHHIH', g, off)
        px = w or 256
        data[nid] = png(min([16, 24, 32, 48, 64, 96, 128, 256], key=lambda s: abs(s - px)))
        struct.pack_into('<BBBBHHIH', g, off, w, h, 0, 0, 1, 32, len(data[nid]), nid)
    leaf.content = bytes(g)
    for node in res[ICON].childs:
        if node.id in data:
            node.childs[0].content = data[node.id]
    res[SPLASH].childs[0].childs[0].content = png(256)

    cfg = lief.PE.Builder.config_t()
    cfg.resources = True
    tmp = exe + '.new'
    b.write(tmp, cfg)
    os.replace(tmp, exe)
    print('Done. The original is saved as', backup)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
