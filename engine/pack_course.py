"""Build compact packs from the supplied native track and the verified shared STK assets."""
import argparse
from compression import zstd
import hashlib
import io
import json
import os
from pathlib import Path
import re
import tempfile
from xml.etree import ElementTree
import zipfile

from compact_codecs import encode_course

SHARED = {
    "base-000": "e72e3e7c0411b5e94cec97e21cc0b7057aa4ee163bd3b0c46e6c18e18c76e760",
    "base-001": "0bff9a9217ffdfb349f8f03a2c959b603836ede76c15d36a337a61011c8569be",
    "music-000": "1637c659573e3fb1fbec92ad972ae8159f12cbcf1e3ae89502c62e79b64f0686",
}
LIMIT = 24 * 1024**2
TRACK = "gwanak-loop"


def write_pack(folder, prefix, blob):
    digest=hashlib.sha256(blob).hexdigest()
    name=f"{prefix}-{digest[:16]}.zst"
    (folder/name).write_bytes(blob)
    return {"file":name,"sha256":digest,"bytes":len(blob)}


def shared_assets(source, staging):
    manifests=[source/"manifest-v3.json",source/"manifest-v2.json"]
    manifest=json.loads(next(p for p in manifests if p.is_file()).read_bytes())
    groups,seen,paths,licenses,virtual={},set(),set(),[],0
    for row in [*manifest["packs"],*manifest["deferredPacks"]]:
        if row["file"].startswith("campus-"):continue
        name=row["file"]
        if not re.fullmatch(r"(?:base|music)-\d{3}-[a-f0-9]+\.(?:zip|zst)",name):
            raise ValueError(f"Unexpected shared pack name: {name}")
        prefix=name.rsplit("-",1)[0]
        blob=(source/name).read_bytes()
        digest=hashlib.sha256(blob).hexdigest()
        if prefix in seen or digest!=SHARED.get(prefix) or digest!=row["sha256"]:
            raise ValueError(f"Shared pack does not match the verified audio/font/asset release: {name}")
        seen.add(prefix)
        with zipfile.ZipFile(io.BytesIO(zstd.decompress(blob))) as z:
            for entry in z.infolist():
                p=entry.filename
                if p.startswith("tracks/") or p in paths:
                    raise ValueError(f"Duplicate or track-specific shared entry: {p}")
                paths.add(p)
                virtual+=entry.file_size
                base=Path(p).name.lower()
                if base=="credits" or "license" in base or "copying" in base:
                    licenses.append(p+"\n\n"+z.read(entry).decode("utf-8-sig",errors="replace").strip())
        groups[prefix]=write_pack(staging,prefix,blob)
    if seen!=set(SHARED):
        raise ValueError("Missing shared packs")
    music=sorted(n for n in paths if n.startswith("music/") and n.endswith(".ogg") and n!="music/garden.ogg")
    return groups,paths,virtual,licenses,music


def course_packs(track, staging, asset_encoder=None):
    packs,virtual=[],0
    files=sorted(f for f in track.rglob("*") if f.is_file())
    road_tiles=set(re.findall(rb'gwanak-road-[a-z0-9-]+\.png(?=\0)',(track/"campus.b3d").read_bytes()))
    buf=io.BytesIO()
    archive=zipfile.ZipFile(buf,"w")
    def flush():
        archive.close()
        raw=buf.getvalue()
        packed=zstd.compress(raw,level=19)
        packs.append(write_pack(staging,f"campus-{len(packs):03d}",packed))
        print(packs[-1]["file"],len(packed),flush=True)
    try:
        for f in files:
            if f.name.startswith("gwanak-road-") and f.suffix==".png" and f.name.encode("ascii") not in road_tiles:
                continue
            path=f"tracks/{TRACK}/"+f.relative_to(track).as_posix()
            data=f.read_bytes()
            if asset_encoder is None:
                virtual+=len(data)
                wire,data=encode_course(path,data)
            else:
                wire,data,native_bytes=asset_encoder(path,data)
                virtual+=native_bytes
            if buf.tell() and buf.tell()+len(data)>LIMIT:
                flush()
                buf=io.BytesIO()
                archive=zipfile.ZipFile(buf,"w")
            info=zipfile.ZipInfo(wire,(2020,1,1,0,0,0))
            archive.writestr(info,data)
        if buf.tell():flush()
    finally:
        archive.close()
    return packs,virtual


def build(track, source, output, asset_encoder=None, mesh_note="Road textures and scenery meshes use lossless transfer."):
    for file in ("track.xml","scene.xml","campus.b3d","quads.xml","graph.xml","materials.xml","CREDITS.md"):
        if not (track/file).is_file():
            raise FileNotFoundError(track/file)
    output.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output,prefix=".compact-") as scratch:
        stage=Path(scratch)
        shared,paths,size,licenses,music=shared_assets(source,stage)
        for item in ElementTree.parse(track/"scene.xml").iter():
            model=item.get("model")
            if model and not (track/model).is_file() and "models/"+model not in paths:
                raise ValueError(f"Missing model referenced by scene.xml: {model}")
        course,track_size=course_packs(track,stage,asset_encoder)
        manifest={"version":3,"track":TRACK,"kart":"konqi","vfsBytes":size+track_size,
                  "packs":[shared["base-000"],shared["base-001"],*course],
                  "deferredPacks":[shared["music-000"]],"deferredMusic":music}
        credits=[(track/"CREDITS.md").read_text(encoding="utf8").strip(),
                 "SuperTuxKart 1.5: https://github.com/supertuxkart/stk-code/tree/1.5\n"
                 "WebAssembly port: https://github.com/wasmga-me/stk-code-wasm\n"
                 "Shared font and audio files are tailored to this web release. Terrain uses full-resolution WebP Q85. "
                 +mesh_note+" Zstandard decoding uses fzstd (MIT), see ../fzstd-LICENSE.txt.",
                 *sorted(licenses)]
        (stage/"CREDITS.txt").write_text("\n\n".join(credits)+"\n",encoding="utf8")
        for row in manifest["packs"]+manifest["deferredPacks"]:
            name=row["file"]
            dest=output/name
            if dest.is_file() and hashlib.sha256(dest.read_bytes()).hexdigest()==row["sha256"]:continue
            os.replace(stage/name,dest)
        os.replace(stage/"CREDITS.txt",output/"CREDITS.txt")
        (stage/"manifest-v3.json").write_text(json.dumps(manifest,indent=2)+"\n",encoding="utf8")
        os.replace(stage/"manifest-v3.json",output/"manifest-v3.json")
        print(f"{len(course)} campus packs; {sum(p['bytes'] for p in manifest['packs']):,} startup bytes",flush=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--track",type=Path,required=True)
    parser.add_argument("--shared-packs",type=Path,required=True,help="Verified compact release packs (v3 or the measured candidate)")
    parser.add_argument("--output",type=Path,required=True,help="Destination packs folder; old manifests and packs are retained")
    args=parser.parse_args()
    build(args.track,args.shared_packs,args.output)
