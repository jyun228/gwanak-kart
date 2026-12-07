"""Repack a verified compact campus. Each delayed decoration has an initial silhouette."""
import argparse
from compression import zstd
from io import BytesIO
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile
import xml.etree.ElementTree as ET
from zipfile import ZipFile, ZipInfo

import numpy as np
from compact_codecs import b3d_arrays
from transfer_codecs import sector_blocks, encode_sector
from pack_course import write_pack

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools-win"))
from campus_spm import write_spm


def vertices(path):
    data = path.read_bytes()
    if path.suffix == ".spm":
        regions = list(sector_blocks(data))[::2]
    else:
        regions = [r for r in b3d_arrays(data, 0, len(data)) if data[r[0]-20:r[0]-16] == b"VRTS"]
    return np.concatenate([np.ndarray((n,3), dtype="<f4", buffer=data, offset=o,
                                     strides=(s,4)) for o,n,s,_ in regions])


def silhouette(folder, name, points):
    # Capture the actual elevations of separate wings. The original trees
    # and their transparent textures cost less than substitute canopy meshes.
    step = 14
    cells,ids = np.unique(np.floor(points[:,[0,2]]/step).astype(int), axis=0, return_inverse=True)
    lo = np.full((len(cells),3), np.inf)
    hi = -lo.copy()
    np.minimum.at(lo,ids,points)
    np.maximum.at(hi,ids,points)
    center = (lo+hi)/2
    half = np.maximum((hi-lo)/2, .6)
    shape = np.array([[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1],
                      [-1,1,-1],[1,1,-1],[1,1,1],[-1,1,1]])
    front = [[4,6,5],[4,7,6],[0,5,1],[0,4,5],[1,6,2],[1,5,6],
             [2,7,3],[2,6,7],[3,4,0],[3,7,4]]
    shades = [(134,135,130)]*2+[(145,149,142)]*2+[(130,138,136)]*2+[(143,148,143)]*2+[(138,144,143)]*2
    faces = np.array(front)
    xyz = np.rint((center[:,None,:]+half[:,None,:]*shape)[:,faces]).astype("f4").reshape(-1,3)
    colors = np.tile(np.repeat(np.array(shades,dtype="u1"),3,axis=0),(len(cells),1))
    filename = write_spm(folder, "preview-"+Path(name).stem, xyz, colors, two_sided=True)
    return filename, encode_sector((folder/filename).read_bytes())


def zip_bytes(entries):
    out = BytesIO()
    with ZipFile(out, "w") as z:
        for key, value in entries:
            z.writestr(ZipInfo(key),value)
    return zstd.compress(out.getvalue(),level=19)


def build(site, track, output):
    output.mkdir(parents=True,exist_ok=True)
    manifest = json.loads((site/"manifest-v3.json").read_bytes())
    folder = "tracks/gwanak-loop/"
    scene = ET.parse(track/"scene.xml")
    quads = ET.parse(track/"quads.xml")
    route = np.array([(np.fromstring(q.get("p0"),sep=" ")+np.fromstring(q.get("p1"),sep=" "))/2
                      for q in quads.iter("quad")])[:,[0,2]]
    arc = np.r_[0,np.linalg.norm(np.diff(route,axis=0),axis=1).cumsum()]
    specs = {}
    previews = []
    with tempfile.TemporaryDirectory(dir=output.parent) as work:
        for obj in scene.getroot().findall("object"):
            name = obj.get("model","")
            if not name.startswith(("campus-sector-","outer-campus-")): continue
            if not (obj.get("id")==name and obj.get("interaction")=="ghost" and obj.get("type")=="animation"
                    and set(obj.attrib)=={"type","id","model","interaction","xyz"} and len(obj)==0): continue
            points = vertices(track/name)
            off = np.fromstring(obj.get("xyz"),sep=" ")[[0,2]]
            lo = points[:,[0,2]].min(axis=0)+off
            hi = points[:,[0,2]].max(axis=0)+off
            distances = np.linalg.norm(np.maximum(np.maximum(lo-route,route-hi),0),axis=1)
            if distances[arc<=420].min() <= 470: continue
            close = np.flatnonzero(distances<530)
            deadline = round(float(arc[close[0]])) if len(close) else 10000+round(float(distances.min()))
            preview, data = silhouette(Path(work),name,points)
            previews.append((folder+preview+".lanes",data))
            obj.set("web-preview",preview)
            specs[name] = dict(name=name,bounds=[round(float(v),1) for v in (*lo,*hi)],priority=deadline)
    early, late = [], {}
    for row in manifest["packs"]:
        source = (site/row["file"]).read_bytes()
        if hashlib.sha256(source).hexdigest()!=row["sha256"]: raise ValueError(row["file"])
        if not row["file"].startswith("campus-"):
            shutil.copy2(site/row["file"],output/row["file"])
            early.append(row)
            continue
        keep = []
        with ZipFile(BytesIO(zstd.decompress(source))) as archive:
            for path in archive.namelist():
                name = Path(path).name.removesuffix(".fields").removesuffix(".lanes")
                data = archive.read(path)
                if name in specs:
                    if name in late: raise ValueError(name)
                    late[name] = (path,data)
                else:
                    if path==folder+"scene.xml":
                        data=ET.tostring(scene.getroot(),encoding="utf-8",xml_declaration=True)
                    keep.append((path,data))
        if keep: early.append(write_pack(output,f"campus-{len(early)-2:03d}",zip_bytes(keep)))
    assert set(late)==set(specs)
    early.append(write_pack(output,f"campus-{len(early)-2:03d}",zip_bytes(previews)))
    deferred=[]
    group=[]
    size=0
    def emit():
        pack=write_pack(output,f"scenery-{len(deferred):03d}",zip_bytes([late[n] for n in group]))
        pack["models"]=[specs[n] for n in group]
        deferred.append(pack)
    for name in sorted(specs,key=lambda n:(specs[n]["priority"],n)):
        item_size=len(late[name][1])
        if group and size+item_size>8_000_000:
            emit()
            group=[]; size=0
        group.append(name);size+=item_size
    if group: emit()
    for p in manifest["deferredPacks"]: shutil.copy2(site/p["file"],output/p["file"])
    shutil.copy2(site/"CREDITS.txt",output/"CREDITS.txt")
    manifest.update(version=4,packs=early,sceneryPacks=deferred)
    (output/"manifest-v4.json").write_text(json.dumps(manifest,separators=(",",":")),encoding="utf8")
    print("startup",sum(p["bytes"] for p in early),"scenery",sum(p["bytes"] for p in deferred),
          "models",len(late),"packs",len(deferred),"silhouettes",early[-1]["bytes"],flush=True)

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    for arg in ("site","track","output"): parser.add_argument(arg,type=Path)
    args=parser.parse_args()
    build(args.site,args.track,args.output)
