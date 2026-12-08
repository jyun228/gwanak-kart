# Web engine source

This distribution builds SuperTuxKart 1.5 (`1fb491f507216c5d181ccd85f29ff08eca003827`) and the WebGL 2 port by wasmga.me, based on ading2210's work. The pinned port source includes the upstream source and license files. The patch contains the local kart handling, boost controls, camera fix, race interface and automatic rescue. The 1978 campus transition switches the collision surface, drive graph, checkpoints and minimap together.

- [Pinned WebAssembly port and build inputs](https://github.com/wasmga-me/stk-code-wasm/tree/c034a852383ef1973c994dfb4842c47f2cf4335d)
- [SuperTuxKart 1.5](https://github.com/supertuxkart/stk-code/tree/1.5)
- [SuperTuxKart licensing and third-party notices](https://github.com/supertuxkart/stk-code/blob/1.5/COPYING)
- [Local source changes, including progressive campus scenery](gwanak-drift.patch)

Use Linux with Emscripten 4.0.7, Git, Make, CMake, Ninja, Python 3, autotools, libtool, gettext/autopoint, pkg-config, a native C/C++ compiler and Perl. Install Emscripten with `emsdk install 4.0.7` and `emsdk activate 4.0.7`. From a shell with `emsdk_env.sh` sourced, run:

```sh
bash engine/build.sh /tmp/gwanak-build
```

This writes `engine/supertuxkart.js` and `engine/supertuxkart.wasm`. Set `JOBS` to choose the number of parallel compiler processes. The web assembly script distributes the engine under versioned JavaScript and WebAssembly filenames so older open tabs can still finish their races. The scenery worker restores the original vertex data and splits large meshes at triangle boundaries. The engine prepares the pieces over successive frames and reveals each complete building together.
