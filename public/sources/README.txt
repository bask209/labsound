LabSound — corresponding source for the LGPL-licensed MP3 encoder it distributes
===============================================================================

LabSound's Audio Lab ("Make versions of your file") loads two WebAssembly modules,
unmodified, from the npm package wasm-media-encoders 0.7.0 (MIT wrapper):

  mp3.wasm  LAME 3.100 (GNU Library General Public License v2)
            sha256 85e81719250b9a667b1258143f689dda70e3e57a7e7c29ab0b4cef65c8f6eb9a
            served as /_assets/mp3-<hash>.wasm (byte-identical to the npm file)
  ogg.wasm  libvorbis + libogg (BSD-3-Clause)
            sha256 cd1f50349e58e650e33e3f0b850a785ed612c4abaa4756e520e50b2583cf07ed

Source archives in this directory
---------------------------------
lame-3.100-wme-98db548.tar.gz
    sha256 ed3a6fa3ff2a9780552fa14c1228d3cd006f2e396128a62212617e387e2af996
    LAME source exactly as pinned by wasm-media-encoders v0.7.0
    (git submodule src/wasm/lame/lame-src = github.com/arseneyr/lame @ 98db548e8e851defbba3184125ce10725355c332:
     the upstream "3.100 release" tag plus one commit, "disabling printf").
    The bundled test files are part of upstream LAME under its licence. LabSound's
    CC0 dedication applies to the original sample audio at /audio/.

wasm-media-encoders-0.7.0-src.tar.gz
    sha256 983f3f4452cceae06c17c09a5e75479043a6225f29c32e6804cb01c7942e7183
    The wrapper at tag v0.7.0 (github.com/arseneyr/wasm-media-encoders): Makefile, C glue
    (src/wasm), common parameters, JS interface, package.json and yarn.lock. Omitted to stay
    under the hosting file-size limit: .yarn/cache (third-party npm packages pinned by yarn.lock)
    and .devcontainer/corepack.tgz (the Yarn binary). The wrapper test WAV and
    compressed audio snapshots were removed from this archive.
    Submodules not included: libogg @ bada45718453ac27b56773ae663f7e65112f6a6e and
    libvorbis @ 0657aee69dec8508a0011f47f3b69d7538e9d262 (github.com/xiph, BSD-licensed).

Rebuilding and substituting
---------------------------
1. Unpack the wrapper; unpack the LAME archive into src/wasm/lame/lame-src; check out the
   xiph submodules at the commits above into src/wasm/vorbis/{ogg-src,vorbis-src}.
2. Install Emscripten SDK 2.0.8 and Node 20 (see the wrapper's README), then run `make`.
   The modules appear in wasm/mp3.wasm and wasm/ogg.wasm.
3. LabSound is Apache-2.0 open source (see LICENSE in its repository). To use a modified
   mp3.wasm, replace node_modules/wasm-media-encoders/wasm/mp3.wasm and run `npm run build`;
   the encoder worker loads whatever module the build emits.

Status: LabSound has not yet rebuilt mp3.wasm from these sources and compared the result
byte for byte; the archives are the sources the upstream package declares for this release.
