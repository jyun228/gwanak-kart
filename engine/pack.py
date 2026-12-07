"""Pack STK 1.5 game data and the original Gwanak track for the Emscripten VFS."""

import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from xml.etree import ElementTree
import zipfile

from PIL import Image
from transfer_codecs import encode_asset


TRACK = "gwanak-loop"
KART = "konqi"
CHUNK_SIZE = 19 * 1024 * 1024
SHARED_TEXTURE_LIMIT = 512
KARTS = {KART, "tux"}  # The engine uses Tux until the race arguments are parsed.
RACE_MUSIC = "music/garden.ogg"
MUSIC = {
    "garden.music", "garden.ogg", "main_theme.music", "menutheme.ogg",
    "race_summary.music", "race_summary.ogg", "race_win_theme.music", "race_win_theme.ogg",
    "lose_theme.music", "lose_theme.ogg", "win_theme.music", "win_theme.ogg",
    "kart_grand_prix.music", "kart_grand_prix.ogg", "licenses.txt",
}
SOURCE_DIRS = {"gfx", "gui", "po", "shaders", "skins", "ttf"}
EMPTY_DIRS = {"challenges", "grandprix", "library", "replay"}


def base_files(installed, port_data, local_data):
    files = {}
    for source in sorted(installed.rglob("*")):
        if not source.is_file():
            continue
        name = source.relative_to(installed)
        top = name.parts[0]
        if len(name.parts) == 1:
            include = source.suffix.lower() in {".txt", ".xml", ".pem", ".tsv"} or top in {
                "CREDITS", "supertuxkart.1.5", "supertuxkart_128.png", "supertuxkart_256.png",
                "supertuxkart_64.png", "supertuxkart_256.jpg",
            }
        elif top == "po":
            include = source.name in {"ko.po", "en.po"} or source.suffix.lower() != ".po"
        elif top == "karts":
            include = name.parts[1] in KARTS or len(name.parts) == 2
        elif top == "music":
            include = source.name in MUSIC
        elif top == "ttf":
            include = source.name != "NotoColorEmoji.ttf"
        else:
            include = top in SOURCE_DIRS | {"textures", "models", "sfx"}
        if include:
            candidate = port_data / name
            files[name.as_posix()] = candidate if candidate.is_file() else source
    # The Windows mod changes the course selector independently of the port's GUI changes.
    selector = "gui/screens/tracks_and_gp.stkgui"
    files[selector] = local_data / selector
    # FileManager requires these to exist, even when only the single time trial is distributed.
    for directory in EMPTY_DIRS:
        files[f"{directory}/.keep"] = None
    return files


def shared_textures_in_use(base, course, source_root):
    # The stock material library describes hundreds of textures that only belong to other tracks.
    # Keep referenced shared materials and their secondary maps sharp. Keep a thumbnail for every
    # other stock image so that dynamically constructed texture names still resolve at runtime.
    names = {Path(name).name.lower().encode(): name for name in base if name.startswith("textures/")
             and Path(name).suffix.lower() in {".png", ".jpg", ".jpeg"}}
    lengths = sorted({len(name) for name in names})
    suffix = re.compile(rb"\.(?:png|jpe?g)", re.IGNORECASE)
    used = set()

    def mark(data):
        data = data.lower()
        for match in suffix.finditer(data):
            end = match.end()
            for length in lengths:
                if length > end:
                    break
                candidate = names.get(data[end - length:end])
                if candidate:
                    used.add(candidate)

    for name, source in {**base, **course}.items():
        if source and not name.startswith("textures/") and source.suffix.lower() in {
            ".xml", ".stkgui", ".spm", ".b3d", ".material", ".json", ".cfg", ".sfx", ".vert", ".frag",
        }:
            mark(source.read_bytes())
    for source in source_root.rglob("*"):
        if source.suffix in {".cpp", ".hpp", ".h"}:
            mark(source.read_bytes())
    materials = ElementTree.parse(base["textures/materials.xml"]).getroot()
    while True:
        previous = len(used)
        for material in materials:
            material_name = material.get("name", "").lower().encode()
            if names.get(material_name) in used:
                mark(ElementTree.tostring(material))
        if len(used) == previous:
            break
    return used


def file_bytes(name, source, full_textures=frozenset()):
    if source is None:
        return b""
    if name == "stk_config.xml":
        data = source.read_bytes()
        emoji = b'color-emoji-ttf="NotoColorEmoji.ttf"'
        if emoji not in data:
            raise ValueError("Unexpected emoji font setting in stk_config.xml")
        return data.replace(emoji, b'color-emoji-ttf=""')
    if name in {"sfx/car_revup.ogg", "sfx/WilhelmScream.ogg"}:
        # Web OpenAL requires a single channel for positional effects.
        return subprocess.check_output([
            "ffmpeg", "-nostdin", "-loglevel", "error", "-i", str(source), "-map_metadata", "-1",
            "-ac", "1", "-c:a", "libvorbis", "-q:a", "5", "-fflags", "+bitexact", "-f", "ogg", "pipe:1",
        ])
    if name.startswith("textures/") and source.suffix.lower() in {".png", ".jpg", ".jpeg"}:
        # Campus textures, models, kart data, physics, animations and collisions remain full resolution.
        limit = SHARED_TEXTURE_LIMIT if name in full_textures or name.startswith("textures/skybox/") else 64
        with Image.open(source) as original:
            if max(original.size) > limit:
                image = original.convert("RGBA" if original.has_transparency_data else "RGB")
                image.thumbnail((limit, limit), Image.Resampling.LANCZOS)
                result = io.BytesIO()
                if source.suffix.lower() == ".png":
                    image.save(result, "PNG", compress_level=6)
                else:
                    image.convert("RGB").save(result, "JPEG", quality=85)
                return result.getvalue()
    return source.read_bytes()


def write_group(out, group, files, full_textures):
    packs = []
    path = out / f"{group}.pending"
    vfs_bytes = 0
    archive = None

    def finish(z):
        z.close()
        checksum = hashlib.sha256(path.read_bytes()).hexdigest()
        name = f"{group}-{len(packs):03d}-{checksum[:12]}.zip"
        size = path.stat().st_size
        if size >= 25 * 1024 * 1024:
            raise ValueError(f"Pack too large for release: {name}")
        os.replace(path, out / name)
        packs.append({"file": name, "bytes": size, "sha256": checksum})

    try:
        for name, source in sorted(files.items()):
            data = file_bytes(name, source, full_textures)
            vfs_bytes += len(data)
            name, data = encode_asset(name, data)
            # Estimate incompressibly. A single source bigger than the soft limit still has its own ZIP.
            if archive and archive.fp.tell() + len(data) > CHUNK_SIZE:
                finish(archive)
                archive = None
            if archive is None:
                archive = zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6)
            info = zipfile.ZipInfo(name, date_time=(2020, 1, 1, 0, 0, 0))
            archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
        if archive:
            finish(archive)
            archive = None
    finally:
        if archive:
            archive.close()
    return packs, vfs_bytes


def write_public_credits(path, base, course):
    track_credits = f"tracks/{TRACK}/CREDITS.md"
    sections = [
        "서울대학교 관악 순환도로\n게임 모드 제작 권정윤",
        file_bytes(track_credits, course[track_credits]).decode("utf-8").strip(),
        "SuperTuxKart 1.5: https://github.com/supertuxkart/stk-code/tree/1.5\n"
        "Asset licenses: https://supertuxkart.net/Licensing\n"
        "WebAssembly port: https://github.com/wasmga-me/stk-code-wasm\n"
        "Shared stock textures were resized for the browser. Stock materials referenced only by omitted tracks use thumbnails.\n"
        "Two positional sounds (car_revup.ogg and WilhelmScream.ogg) were downmixed to mono for Web Audio.\n"
        "Campus scenery sectors use reversible byte-plane encoding for transfer. Terrain tiles use lossless WebP for transfer.\n"
        "The browser restores the original model bytes and terrain pixels before the engine loads the course.",
    ]
    for name, source in sorted(base.items()):
        filename = Path(name).name.lower()
        if source is not None and (filename == "credits" or "license" in filename or "copying" in filename):
            sections.append(f"{name}\n\n{source.read_text(encoding='utf-8-sig', errors='replace').strip()}")
    path.write_text("\n\n".join(sections) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--installed-data", required=True, type=Path, help="Complete SuperTuxKart 1.5 data directory")
    parser.add_argument("--port-data", required=True, type=Path, help="Web port checkout data directory")
    parser.add_argument("--mod", required=True, type=Path, help="Original PC-drift mod checkout")
    parser.add_argument("--output", required=True, type=Path, help="Published packs directory")
    args = parser.parse_args()
    track = args.mod / "mod-tracks" / TRACK
    for file in (args.installed_data / "supertuxkart.1.5", args.port_data / "gui/screens/options/options_display.stkgui",
                 args.mod / "data/gui/screens/tracks_and_gp.stkgui", track / "scene.xml", track / "campus.b3d"):
        if not file.is_file():
            parser.error(f"Required input does not exist: {file}")
    base = base_files(args.installed_data, args.port_data, args.mod / "data")
    later_music = {name: base.pop(name) for name in sorted(base)
                   if name.startswith("music/") and name.endswith(".ogg") and name != RACE_MUSIC}
    course = {f"tracks/{TRACK}/{p.relative_to(track).as_posix()}": p for p in track.rglob("*") if p.is_file()}
    # Catch missing traffic and scenery instead of shipping a valid ZIP with a broken course.
    for element in ElementTree.parse(track / "scene.xml").iter():
        model = element.get("model")
        if model and not (track / model).is_file() and f"models/{model}" not in base:
            raise ValueError(f"Missing referenced mesh: {model}")
    full_textures = shared_textures_in_use(base, course, args.mod / "src")
    print(len(full_textures), "referenced shared textures", flush=True)
    args.output.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(prefix=".pack-", dir=args.output) as temporary:
        staging = Path(temporary)
        all_packs = []
        total_size = 0
        for group, files in [("base", base), ("campus", course)]:
            packs, size = write_group(staging, group, files, full_textures)
            total_size += size
            all_packs.extend(packs)
            print(group, len(files), "files,", len(packs), "packs,", sum(p["bytes"] for p in packs), "download bytes", flush=True)
        deferred_packs, music_size = write_group(staging, "music", later_music, full_textures)
        print("deferred music", len(later_music), "files,", sum(p["bytes"] for p in deferred_packs), "download bytes", flush=True)
        manifest = {"version": 2, "track": TRACK, "kart": KART, "vfsBytes": total_size + music_size,
                    "packs": all_packs, "deferredPacks": deferred_packs, "deferredMusic": sorted(later_music)}
        for pack in all_packs + deferred_packs:
            name = pack["file"]
            destination = args.output / name
            # Rebuilding while a browser reads the previous release can leave ZIPs open on Windows.
            # Their URLs are immutable and content-addressed, so already-valid packs should stay put.
            if not destination.is_file() or hashlib.sha256(destination.read_bytes()).hexdigest() != pack["sha256"]:
                os.replace(staging / name, destination)
        write_public_credits(staging / "CREDITS.txt", base, course)
        os.replace(staging / "CREDITS.txt", args.output / "CREDITS.txt")
        (staging / "manifest-v2.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        os.replace(staging / "manifest-v2.json", args.output / "manifest-v2.json")


if __name__ == "__main__":
    main()
