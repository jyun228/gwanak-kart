#!/usr/bin/env bash
# Build the native Gwanak mod with SuperTuxKart's WebGL 2/WASM port.
# Linux: source emsdk_env.sh for emsdk 4.0.7, then run bash engine/build.sh.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mkdir -p "${1:-/tmp/gwanak-web-build}" && cd "${1:-/tmp/gwanak-web-build}" && pwd)"
revision=c034a852383ef1973c994dfb4842c47f2cf4335d
engine="$work/port"
if ! emcc --version | head -1 | grep -q '4\.0\.7'; then
    echo 'Activate emsdk 4.0.7 before building.' >&2
    exit 1
fi
if [[ ! -d "$engine/.git" ]]; then
    git init -q "$engine"
    git -C "$engine" remote add origin https://github.com/wasmga-me/stk-code-wasm.git
fi
if ! git -C "$engine" cat-file -e "$revision^{commit}" 2>/dev/null; then
    git -C "$engine" fetch -q --depth 1 origin "$revision"
fi
git -C "$engine" checkout -q --detach "$revision"
if ! git -C "$engine" apply --reverse --check "$here/gwanak-drift.patch" 2>/dev/null; then
    git -C "$engine" apply --check "$here/gwanak-drift.patch"
    git -C "$engine" apply "$here/gwanak-drift.patch"
fi

# Reuse the dependency recipes of this exact port revision. The rest of
# upstream build.sh would check out stock STK and package every original map.
python3 - "$engine/wasmgame/build.sh" "$work/dependencies.sh" <<'PY'
import pathlib
import sys

source = pathlib.Path(sys.argv[1]).read_text()
start = source.index("# Emscripten fetches SDL")
end = source.index("# The game.", start)
pathlib.Path(sys.argv[2]).write_text(source[start:end])
PY
export JOBS="${JOBS:-$(nproc)}"
(
    here="$engine/wasmgame"
    source "$work/dependencies.sh"
)
export CFLAGS='-O2 -fwasm-exceptions -sSUPPORT_LONGJMP=wasm'
export CXXFLAGS="$CFLAGS"
export LDFLAGS='-fwasm-exceptions -sSUPPORT_LONGJMP=wasm'
export PKG_CONFIG_PATH="$work/deps/lib/pkgconfig"
emcmake cmake -S "$engine" -B "$work/build" -G Ninja \
    -DCMAKE_BUILD_TYPE=Release -DSTK_WASM_PREFIX="$work/deps" \
    -DNO_SHADERC=ON -DCHECK_ASSETS=OFF
cmake --build "$work/build" --target supertuxkart --parallel "$JOBS"
out="${2:-$here}"
mkdir -p "$out"
install -m 644 "$work/build/bin/supertuxkart.js" "$work/build/bin/supertuxkart.wasm" "$out/"
