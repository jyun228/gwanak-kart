"""Upgrade the streamed campus without re-encoding its existing scenery."""
import argparse
from compression import zstd
import hashlib
from io import BytesIO
import json
from pathlib import Path
import shutil
import struct
import xml.etree.ElementTree as ET
from zipfile import ZipFile

from compact_codecs import BLOCK, encode_b3d, encode_fields
from pack_course import write_pack
from stream_course import zip_bytes


def build(previous, track, output):
    output.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((previous/"manifest-v4.json").read_bytes())
    source = ET.parse(track/"scene.xml")
    parked = {o.get("id"): o for o in source.findall("object")
              if o.get("id","").startswith(("curb-","library-parking-"))}
    if not parked or not all((o.get("interaction"),o.get("shape"))==("static","box") for o in parked.values()):
        raise ValueError("The course must contain static parked-vehicle collision shapes")
    prefix = "tracks/gwanak-loop/"
    changed = set()
    def process(name, old):
        if name == prefix+"campus.b3d.lanes":
            raw = (track/"campus.b3d").read_bytes()
            _, blocks = struct.unpack_from("<4sI",old)
            old_size = len(old)-8-blocks*BLOCK.size
            manifest["vfsBytes"] += len(raw)-old_size
            data = encode_b3d(raw)
        elif name == prefix+"quads.xml":
            data = (track/"quads.xml").read_bytes()
            manifest["vfsBytes"] += len(data)-len(old)
        elif name == prefix+"scene.xml":
            scene=ET.fromstring(old)
            seen=set()
            for item in scene.findall("object"):
                ident = item.get("id")
                if ident in parked:
                    item.attrib.update(parked[ident].attrib)
                    seen.add(ident)
            if seen != parked.keys(): raise ValueError("Parked vehicles differ between builds")
            data=ET.tostring(scene,encoding="utf-8",xml_declaration=True)
            manifest["vfsBytes"] += len(data)-len(old)
        else: return [(name,old)]
        changed.add(name)
        files=[(name,data)]
        if name == prefix+"scene.xml":
            for filename in ("gwanak-boost-hud.png","gwanak-boost-trails.png"):
                b=(track/filename).read_bytes()
                files.append((prefix+filename,b))
                manifest["vfsBytes"] += len(b)
        return files

    packs=[]
    for p in manifest["packs"]+manifest["deferredPacks"]+manifest["sceneryPacks"]:
        src=previous/p["file"]
        blob=src.read_bytes()
        if hashlib.sha256(blob).hexdigest()!=p["sha256"]: raise ValueError(src)
        row=p
        if src.name.startswith("campus-"):
            with ZipFile(BytesIO(zstd.decompress(blob))) as archive:
                names=archive.namelist()
                if any(n in names for n in (prefix+"scene.xml",prefix+"quads.xml",prefix+"campus.b3d.lanes")):
                    entries=[e for n in names for e in process(n,archive.read(n))]
                    row=write_pack(output,src.stem.rsplit("-",1)[0],zip_bytes(entries))
        if row is p and src.resolve() != (output/src.name).resolve():
            shutil.copy2(src,output/src.name)
        if p in manifest["packs"]: packs.append(row)
    assert changed=={prefix+n for n in ("campus.b3d.lanes","scene.xml","quads.xml")}
    shutil.copy2(previous/"CREDITS.txt",output/"CREDITS.txt")
    manifest.update(version=5,packs=packs)
    (output/"manifest-v5.json").write_text(json.dumps(manifest,separators=(",",":")),encoding="utf8")
    print("parked vehicles",len(parked),"start bytes",sum(p["bytes"] for p in packs))


def add_speedometer(previous, track, output):
    manifest = json.loads((previous / "manifest-v5.json").read_bytes())
    output.mkdir(parents=True, exist_ok=True)
    if previous.resolve() != output.resolve():
        for p in manifest["packs"] + manifest["deferredPacks"] + manifest["sceneryPacks"]:
            shutil.copy2(previous / p["file"], output / p["file"])
        shutil.copy2(previous / "CREDITS.txt", output)
    sprite = (track / "gwanak-speedometer.png").read_bytes()
    # Ship only the new instrument to returning players with cached campus packs.
    name = "tracks/gwanak-loop/gwanak-speedometer.png"
    manifest["packs"].append(write_pack(output, "campus-008", zip_bytes([(name, sprite)])))
    manifest["vfsBytes"] += len(sprite)
    manifest["version"] = 6
    (output / "manifest-v6.json").write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf8")


def add_history(previous, track, output):
    manifest = json.loads((previous / "manifest-v6.json").read_bytes())
    output.mkdir(parents=True, exist_ok=True)
    if previous.resolve() != output.resolve():
        for row in manifest["packs"] + manifest["deferredPacks"] + manifest["sceneryPacks"]:
            shutil.copy2(previous / row["file"], output / row["file"])
    scene = track / "campus-1978.xml"
    models = {item.get("model") for item in ET.parse(scene).findall("object")}
    files = [scene] + [track / name for name in sorted(models)] + sorted(f for f in track.glob("era78-*.png") if f.name != "era78-impact.png")
    entries = [("tracks/gwanak-loop/" + file.name, file.read_bytes()) for file in files]
    manifest["packs"].append(write_pack(output, "campus-009", zip_bytes(entries)))
    manifest["vfsBytes"] += sum(len(data) for _, data in entries)
    manifest["version"] = 7
    shutil.copy2(track / "CREDITS.md", output / "CREDITS.txt")
    (output / "manifest-v7.json").write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf8")
    print("Historical scenery pack:", manifest["packs"][-1]["bytes"], "bytes")


def add_strike(previous, track, output):
    manifest = json.loads((previous / "manifest-v7.json").read_bytes())
    output.mkdir(parents=True, exist_ok=True)
    if previous.resolve() != output.resolve():
        for row in manifest["packs"] + manifest["deferredPacks"] + manifest["sceneryPacks"]:
            shutil.copy2(previous / row["file"], output / row["file"])
        shutil.copy2(previous / "CREDITS.txt", output / "CREDITS.txt")
    impact = (track / "era78-impact.png").read_bytes()
    entry = ("tracks/gwanak-loop/era78-impact.png", impact)
    manifest["packs"].append(write_pack(output, "campus-010", zip_bytes([entry])))
    manifest["version"] = 8
    manifest["vfsBytes"] += len(impact)
    (output / "manifest-v8.json").write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf8")


def add_faculty(previous, track, output):
    manifest = json.loads((previous/"manifest-v8.json").read_bytes())
    output.mkdir(parents=True, exist_ok=True)
    prefix = "tracks/gwanak-loop/"
    found = False
    for row in manifest["packs"] + manifest["deferredPacks"] + manifest["sceneryPacks"]:
        src = previous/row["file"]
        if src.name.startswith("campus-"):
            with ZipFile(BytesIO(zstd.decompress(src.read_bytes()))) as archive:
                key = prefix + "campus.b3d.lanes"
                if key in archive.namelist():
                    entries = [(n,archive.read(n)) for n in archive.namelist()]
                    raw = (track/"campus.b3d").read_bytes()
                    old = dict(entries)[key]
                    _, blocks = struct.unpack_from("<4sI",old)
                    manifest["vfsBytes"] += len(raw)-(len(old)-8-blocks*BLOCK.size)
                    entries = [(n, encode_b3d(raw) if n == key else data) for n,data in entries]
                    for filename in ("faculty-branch.xml","faculty-warning.png"):
                        payload = (track/filename).read_bytes()
                        entries.append((prefix+filename,payload))
                        manifest["vfsBytes"] += len(payload)
                    row.update(write_pack(output,src.stem.rsplit("-",1)[0],zip_bytes(entries)))
                    found = True
                    continue
        if previous.resolve() != output.resolve():
            shutil.copy2(src,output/src.name)
    if not found:
        raise ValueError("The campus collision mesh is missing")
    if previous.resolve() != output.resolve():
        shutil.copy2(previous/"CREDITS.txt",output/"CREDITS.txt")
    manifest["version"] = 9
    (output/"manifest-v9.json").write_text(json.dumps(manifest,separators=(",",":")),encoding="utf8")


def detail_campus(previous, track, output):
    """Replace only changed v9 packs; returning players retain their other cached assets."""
    manifest = json.loads((previous / "manifest-v9.json").read_bytes())
    output.mkdir(parents=True, exist_ok=True)
    prefix = "tracks/gwanak-loop/"
    faculty = [obj for obj in ET.parse(track / "scene.xml").findall("object")
               if obj.get("id","").startswith("faculty-")]
    if not faculty:
        raise ValueError("Missing faculty driveway scenery")
    history = track / "campus-1978.xml"
    models = sorted({obj.attrib["model"] for obj in ET.parse(history).findall("object")})
    historical_files = [history, *(track / model for model in models)]
    historical_files.extend(sorted(p for p in track.glob("era78-*.png") if p.name != "era78-impact.png"))
    modern_files = [*sorted(track.glob("faculty-drive*.png")), track / "faculty-driveway.spm"]
    def mesh_size(packed):
        _, count = struct.unpack_from("<4sI", packed)
        return len(packed)-8-count*BLOCK.size

    def update_scene(raw):
        scene = ET.fromstring(raw)
        for node in scene.findall("object"):
            if node.get("id","").startswith("faculty-"):
                scene.remove(node)
        scene.extend(faculty)
        return ET.tostring(scene, encoding="utf-8", xml_declaration=True)

    changed = set()
    for row in manifest["packs"] + manifest["deferredPacks"] + manifest["sceneryPacks"]:
        src = previous / row["file"]
        series = src.stem.rsplit("-",1)[0]
        if series not in ("campus-003","campus-005","campus-006","campus-009"):
            if previous.resolve() != output.resolve(): shutil.copy2(src, output / src.name)
            continue
        entries = []
        difference = 0
        with ZipFile(BytesIO(zstd.decompress(src.read_bytes()))) as archive:
            if series == "campus-009":
                for file in historical_files:
                    raw = file.read_bytes()
                    name = prefix + file.name
                    difference += len(raw)
                    if file.suffix == ".spm":
                        name += ".fields"
                        raw = encode_fields(raw)
                    entries.append((name,raw))
                difference -= sum(item.file_size for item in archive.infolist())
            else:
                for name in archive.namelist():
                    old = archive.read(name)
                    raw = old
                    filename = name.removeprefix(prefix)
                    if filename in ("campus.b3d.lanes","roadside-avenue-1--4.b3d.lanes"):
                        mesh = (track / filename.removesuffix(".lanes")).read_bytes()
                        difference += len(mesh)-mesh_size(old)
                        raw = encode_b3d(mesh)
                        changed.add(filename)
                    elif filename in ("scene.xml","materials.xml","faculty-branch.xml","faculty-warning.png"):
                        raw = update_scene(old) if filename == "scene.xml" else (track / filename).read_bytes()
                        difference += len(raw)-len(old)
                        changed.add(filename)
                    entries.append((name,raw))
                if series == "campus-003":
                    for file in modern_files:
                        raw = file.read_bytes()
                        difference += len(raw)
                        entries.append((prefix+file.name,raw))
        row.update(write_pack(output,series,zip_bytes(entries)))
        manifest["vfsBytes"] += difference
    if changed != {"campus.b3d.lanes","roadside-avenue-1--4.b3d.lanes","scene.xml","materials.xml",
                   "faculty-branch.xml","faculty-warning.png"}:
        raise ValueError(f"Incomplete v9 campus layout: {changed}")
    manifest["version"] = 10
    (output/"manifest-v10.json").write_text(json.dumps(manifest,separators=(",",":")),encoding="utf8")
    shutil.copy2(track/"CREDITS.md",output/"CREDITS.txt")




def refresh_historical_scenery(previous, track, output):
    """Upgrade a v10 release, keeping the contemporary circuit and its cache keys."""
    manifest = json.loads((previous / "manifest-v10.json").read_bytes())
    output.mkdir(parents=True, exist_ok=True)
    prefix = "tracks/gwanak-loop/"
    scene = track / "campus-1978.xml"
    models = sorted({"era78-road.spm"} | {obj.attrib["model"] for obj in ET.parse(scene).findall("object")})
    history = [(prefix + scene.name, scene.read_bytes())]
    for name in ("era78-quads.xml", "era78-graph.xml", "era78-checks.xml", "era78-start.xml"):
        history.append((prefix + name, (track / name).read_bytes()))
    textures = {"era78-display.png"}
    raw_size = sum(len(data) for _, data in history)
    for name in models:
        raw = (track / name).read_bytes()
        raw_size += len(raw)
        if raw[:4] != b"SP\x0a\x03":
            raise ValueError(f"Expected static campus model: {name}")
        offset = 30
        for _ in range(struct.unpack_from("<H",raw,28)[0] * 2):
            size = raw[offset]
            texture = raw[offset+1:offset+1+size].decode("utf8")
            if texture.startswith("era78-"):
                textures.add(texture)
            offset += 1+size
        history.append((prefix + name + ".fields", encode_fields(raw)))
    for name in sorted(textures):
        raw = (track / name).read_bytes()
        history.append((prefix + name,raw))
        raw_size += len(raw)
    updated = set()
    for row in manifest["packs"] + manifest["deferredPacks"] + manifest["sceneryPacks"]:
        source = previous / row["file"]
        series = source.stem.rsplit("-",1)[0]
        if series not in ("campus-009","campus-005"):
            if previous.resolve() != output.resolve():
                shutil.copy2(source,output/source.name)
            continue
        with ZipFile(BytesIO(zstd.decompress(source.read_bytes()))) as archive:
            if series == "campus-009":
                previous_size = sum(struct.unpack_from("<I",archive.read(entry)[:8],4)[0]
                                    if entry.filename.endswith(".fields") else entry.file_size
                                    for entry in archive.infolist())
                manifest["vfsBytes"] += raw_size - previous_size
                entries = history
            else:
                entries = [(k,archive.read(k)) for k in archive.namelist()]
                key = prefix+"materials.xml"
                previous_materials = dict(entries)[key]
                current_materials = (track/"materials.xml").read_bytes()
                entries = [(k,current_materials if k==key else v) for k,v in entries]
                manifest["vfsBytes"] += len(current_materials)-len(previous_materials)
        row.update(write_pack(output,series,zip_bytes(entries)))
        updated.add(series)
    if updated != {"campus-005","campus-009"}:
        raise ValueError("Missing an historical scenery or campus material pack")
    manifest["version"] = 11
    (output/"manifest-v11.json").write_text(json.dumps(manifest,separators=(",",":")),encoding="utf8")
    shutil.copy2(track/"CREDITS.md",output/"CREDITS.txt")


def add_historical_fence(previous, track, output):
    manifest = json.loads((previous / "manifest-v12.json").read_bytes())
    output.mkdir(parents=True, exist_ok=True)
    prefix = "tracks/gwanak-loop/"
    mesh = (track / "era78-road.spm").read_bytes()
    panel = (track / "era78-road-fence.png").read_bytes()
    key = prefix + "era78-road.spm.fields"
    found = False
    for row in manifest["packs"] + manifest["deferredPacks"] + manifest["sceneryPacks"]:
        src = previous / row["file"]
        if src.name.startswith("campus-009-"):
            with ZipFile(BytesIO(zstd.decompress(src.read_bytes()))) as archive:
                old_size = struct.unpack_from("<I", archive.read(key), 4)[0]
                entries = [(n, encode_fields(mesh) if n == key else archive.read(n))
                           for n in archive.namelist()]
            entries.append((prefix + "era78-road-fence.png", panel))
            manifest["vfsBytes"] += len(mesh) - old_size + len(panel)
            row.update(write_pack(output, "campus-009", zip_bytes(entries)))
            found = True
        elif previous.resolve() != output.resolve():
            shutil.copy2(src, output / src.name)
    if not found:
        raise ValueError("Missing historical road pack")
    manifest["version"] = 13
    (output/"manifest-v13.json").write_text(json.dumps(manifest,separators=(",",":")),encoding="utf8")
    if previous.resolve() != output.resolve():
        shutil.copy2(previous/"CREDITS.txt",output/"CREDITS.txt")


def add_start_divider(previous, track, output):
    """The web scene omits streamed objects. Preserve it and add only the divider."""
    manifest=json.loads((previous/"manifest-v13.json").read_bytes())
    output.mkdir(parents=True,exist_ok=True)
    prefix="tracks/gwanak-loop/"
    key=prefix+"scene.xml"
    obj=ET.parse(track/"scene.xml").find("object[@id='gate-lane-divider']")
    if obj is None or obj.get("shape")!="exact":
        raise ValueError("Missing gate lane divider collision")
    model=obj.attrib["model"]
    mesh=(track/model).read_bytes()
    updated=False
    for row in manifest["packs"]+manifest["deferredPacks"]+manifest["sceneryPacks"]:
        src=previous/row["file"]
        if src.name.startswith("campus-006-"):
            with ZipFile(BytesIO(zstd.decompress(src.read_bytes()))) as z:
                old=z.read(key)
                scene=ET.fromstring(old)
                scene.append(obj)
                raw=ET.tostring(scene,encoding="utf-8",xml_declaration=True)
                entries=[(n,raw if n==key else z.read(n)) for n in z.namelist()]
            entries.append((prefix+model,mesh))
            manifest["vfsBytes"]+=len(raw)-len(old)+len(mesh)
            row.update(write_pack(output,"campus-006",zip_bytes(entries)))
            updated=True
        elif previous.resolve()!=output.resolve():
            shutil.copy2(src,output/src.name)
    if not updated:
        raise ValueError("Missing modern scene pack")
    manifest["version"]=14
    (output/"manifest-v14.json").write_text(json.dumps(manifest,separators=(",",":")),encoding="utf8")
    if previous.resolve()!=output.resolve():
        shutil.copy2(previous/"CREDITS.txt",output/"CREDITS.txt")


def replace_course_asset(previous, track, output, *, version, series, asset):
    manifest = json.loads((previous / f"manifest-v{version - 1}.json").read_bytes())
    output.mkdir(parents=True, exist_ok=True)
    entry = "tracks/gwanak-loop/" + asset
    replacement = (track / asset).read_bytes()
    updated = False
    for row in manifest["packs"] + manifest["sceneryPacks"] + manifest["deferredPacks"]:
        src = previous / row["file"]
        if not src.name.startswith(series + "-"):
            if previous.resolve() != output.resolve():
                shutil.copy2(src, output / src.name)
            continue
        with ZipFile(BytesIO(zstd.decompress(src.read_bytes()))) as archive:
            manifest["vfsBytes"] += len(replacement) - archive.getinfo(entry).file_size
            entries = [(k, replacement if k == entry else archive.read(k)) for k in archive.namelist()]
        row.update(write_pack(output, series, zip_bytes(entries)))
        updated = True
    if not updated:
        raise ValueError(f"Missing pack for {asset}")
    manifest["version"] = version
    (output / f"manifest-v{version}.json").write_text(json.dumps(manifest,separators=(",",":")),encoding="utf8")
    if previous.resolve() != output.resolve():
        shutil.copy2(previous / "CREDITS.txt", output / "CREDITS.txt")


def align_campus_sky(previous, track, output):
    replace_course_asset(previous, track, output, version=12, series="campus-004", asset="gwanak-sky-top.jpg")


def trim_gate_verge(previous, track, output):
    replace_course_asset(previous, track, output, version=15, series="campus-003", asset="course-verge-12.spm")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    for key in ("previous","track","output"): parser.add_argument(key,type=Path)
    parser.add_argument("--speedometer", action="store_true", help="Add the digital instrument to a v5 site")
    parser.add_argument("--history", action="store_true", help="Add the 1978 campus to a v6 site")
    parser.add_argument("--strike", action="store_true", help="Add the lightning impact atlas to a v7 site")
    parser.add_argument("--faculty", action="store_true", help="Open the faculty driveway on a v8 site")
    parser.add_argument("--detail-campus", action="store_true", help="Update the faculty driveway and the historical campus on a v9 site")
    parser.add_argument("--historical-scenery", action="store_true", help="Update the 1978 reconstruction on a v10 site")
    parser.add_argument("--align-sky", action="store_true", help="Align the panorama above the 1978 connector on a v11 site")
    parser.add_argument("--historical-fence", action="store_true", help="Fence the historical driving surface on a v12 site")
    parser.add_argument("--start-divider", action="store_true", help="Separate the gate lanes on a v13 site")
    parser.add_argument("--gate-verge", action="store_true", help="Trim the verge at the gate fork on a v14 site")
    args=parser.parse_args()
    (trim_gate_verge if args.gate_verge else add_start_divider if args.start_divider else add_historical_fence if args.historical_fence else align_campus_sky if args.align_sky else refresh_historical_scenery if args.historical_scenery else detail_campus if args.detail_campus else add_faculty if args.faculty else add_strike if args.strike else add_history if args.history else add_speedometer if args.speedometer else build)(args.previous,args.track,args.output)
