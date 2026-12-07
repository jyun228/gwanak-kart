"""Archive the source used by the Gwanak WebAssembly build."""
import argparse
from pathlib import Path
import zipfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("source", type=Path, help="Patched checkout used to build the game")
parser.add_argument("output", type=Path)
args = parser.parse_args()

inputs = ["src", "lib", "cmake", "tools", "wasmgame", "CMakeLists.txt", "sources.cmake",
          "COPYING", "INSTALL.md", "data/gui/screens/tracks_and_gp.stkgui"]
if not (args.source / "src/karts/classic_handling.hpp").is_file():
    parser.error("The selected checkout lacks the Gwanak handling patch")
with zipfile.ZipFile(args.output, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
    for name in inputs:
        item = args.source / name
        for file in (sorted(item.rglob("*")) if item.is_dir() else [item]):
            if file.is_file():
                archive.write(file, file.relative_to(args.source).as_posix())
print(f"{args.output}: {args.output.stat().st_size:,} bytes")
