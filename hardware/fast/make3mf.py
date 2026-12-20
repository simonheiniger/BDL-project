#!/usr/bin/env python3
"""Schnelldruck-Variante: baut aus den 3 Farbslot-STLs (out/<name>_c1..c3.stl) EINE 3MF mit 3 Teilen (Extruder 1..3).
Bambu-Format (Komponenten + Metadata/model_settings.config): Bambu Studio / OrcaSlicer zeigen 4 Teile, Teil -> Filament 1..3.
Metadata/project_settings.config kommt aus bambu_p2s_project_settings.config (echtes Bambu-Studio-Projekt, P2S, 4x PLA Basic);
ohne sie laedt Bambu Studio nur die Geometrie. Die Filamentfarben werden aus COLORS gesetzt.
Aufruf: make3mf.py <name> [bett_x bett_y]   (Default Bett 256x256 = Bambu Lab P2S / A1)"""
import json, sys, zipfile
from pathlib import Path

NAMES = ["Stein-Sockel", "Waende", "Dach"]
COLORS = ["#8C9097", "#EADFC4", "#A5432F"]   # wie PALETTE in lib.scad
N = len(NAMES)

def read_stl(path):
    tris = []
    v = []
    for line in Path(path).read_text().splitlines():
        if "vertex" in line:
            v.append(tuple(float(x) for x in line.split()[1:4]))
            if len(v) == 3:
                tris.append(tuple(v)); v = []
    return tris

def main():
    name = sys.argv[1]
    bx, by = (float(sys.argv[2]), float(sys.argv[3])) if len(sys.argv) > 3 else (256.0, 256.0)
    parts = [read_stl(f"out/{name}_c{i}.stl") for i in range(1, N + 1)]
    pts = [p for part in parts for t in part for p in t]
    mn = [min(p[i] for p in pts) for i in range(3)]
    mx = [max(p[i] for p in pts) for i in range(3)]
    off = ((bx - (mx[0] - mn[0])) / 2 - mn[0], (by - (mx[1] - mn[1])) / 2 - mn[1], -mn[2])  # mittig aufs Bett, z=0

    # Bambu-Format: N Mesh-Objekte (ids 1..N, je ein Farbslot) + Assembly-Objekt N+1 aus N Komponenten.
    # model_settings.config ordnet jedem Teil einen Extruder (= AMS-Slot) zu.
    objs, ntri = [], 0
    for pi, part in enumerate(parts):
        idx, verts, tris = {}, [], []
        for t in part:
            ids = []
            for p in t:
                k = tuple(round(c + o, 4) for c, o in zip(p, off))
                if k not in idx:
                    idx[k] = len(verts); verts.append(k)
                ids.append(idx[k])
            if len(set(ids)) == 3:
                tris.append(f'<triangle v1="{ids[0]}" v2="{ids[1]}" v3="{ids[2]}"/>')
        ntri += len(tris)
        objs.append(
            f'<object id="{pi + 1}" type="model"><mesh><vertices>'
            + "".join(f'<vertex x="{x}" y="{y}" z="{z}"/>' for x, y, z in verts)
            + "</vertices><triangles>" + "".join(tris) + "</triangles></mesh></object>")
    comps = "".join(f'<component objectid="{i}"/>' for i in range(1, N + 1))
    model = ('<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" '
             'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n'
             '<metadata name="Application">BambuStudio-02.08.02.61</metadata>\n<metadata name="BambuStudio:3mfVersion">1</metadata>\n'
             '<resources>\n' + "\n".join(objs)
             + f'\n<object id="{N + 1}" type="model"><components>{comps}</components></object></resources>\n'
             f'<build><item objectid="{N + 1}" printable="1"/></build></model>')
    ident = "1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"
    partcfg = "".join(
        f'<part id="{i + 1}" subtype="normal_part"><metadata key="name" value="{NAMES[i]}"/>'
        f'<metadata key="matrix" value="{ident}"/><metadata key="extruder" value="{i + 1}"/></part>'
        for i in range(N))
    cfg = ('<?xml version="1.0" encoding="UTF-8"?>\n<config>\n'
           f'<object id="{N + 1}"><metadata key="name" value="{name}"/><metadata key="extruder" value="1"/>{partcfg}</object>\n'
           '<plate><metadata key="plater_id" value="1"/><metadata key="plater_name" value=""/><metadata key="locked" value="false"/>'
           f'<model_instance><metadata key="object_id" value="{N + 1}"/><metadata key="instance_id" value="0"/></model_instance></plate>\n</config>')
    ct = ('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
          '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>'
          '<Default Extension="config" ContentType="text/xml"/></Types>')
    rels = ('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>')
    settings = json.loads(Path(__file__).with_name("bambu_p2s_project_settings.config").read_text())
    # Projekt hat 4 Filamente (AMS-Slots); Slot 4 bleibt unbenutzt, Arrays muessen aber 4 lang bleiben
    cols = COLORS + settings["filament_colour"][N:]
    settings["filament_colour"] = cols
    settings["filament_multi_colour"] = cols
    out = f"out/{name}.3mf"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", ct)
        z.writestr("_rels/.rels", rels)
        z.writestr("3D/3dmodel.model", model)
        z.writestr("Metadata/model_settings.config", cfg)
        z.writestr("Metadata/project_settings.config", json.dumps(settings, indent=4))
    print(f"{out}: {ntri} Dreiecke, Groesse {mx[0]-mn[0]:.0f}x{mx[1]-mn[1]:.0f}x{mx[2]-mn[2]:.0f} mm")

main()
