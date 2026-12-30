# Changelog

All notable changes to the Hilody skins (`skins/` in `hilody-plugins`, formerly the `hilody-skins` repository) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- The skins moved to `skins/` in `hilody-plugins`. Catalog: `https://raw.githubusercontent.com/hilody/hilody-plugins/main/skins/skins.json`.
- All skins are now MIT licensed (were `CC0-1.0`); every skin goes up one version.
- `cat`, `rocket` and `garden` no longer flash their resting picture while music plays: new thumb key `loop`. Older app versions ignore it and play as before.
- `garden` tilts the can and waters the flowers during playback. The can stands upright when paused.
- `fish`, `rocket`, `ghost` and `sakura-strands`: the thumb bobs (`ghost` also sways).
- `nebula-strands` pulses, `cassette` and `car` bounce, and `flame`, `heartbeat`, `notes` and `starfall` spawn particles with the music.
- `sakura`, `sakura-strands`, `autumn`, `matrix` and `bubble` particles now cross the whole bar; new petal, maple leaf and character rain pictures, and `matrix` / `bubble` follow the music.

### Added
- `bouncing-ball` (Bóng nảy) lyrics skin: a ball bounces on each word as it is sung. `tools/check.py` checks `"reveal": "bounce"` and the `ball` key.
- Game dialogue lyrics skins: `pixel`, `anime`, `scroll` and `puppet`, with `tools/export_dialog.py` to export their pictures. `tools/check.py` checks `kind: "dialog"` (with `corners`) and knows the faces `alegreya` and `itim`; `letter` is set in Alegreya.
- Code-editor lyrics skins: `code`, `neon-night`, `terminal`, `ruled-paper`, `web-page` and `bakery`. `tools/check.py` checks `kind: "list"` (keys and what they need, the scene, templates, images, contrast, the word being sung), knows the app's lyrics faces and refuses font files; `board` is set in VT323.
- Lyrics skins: `letter` (two-sided chat) and `board` (rail line). The tools check, build and list the `lyrics` part.
- `emitter.area: "bar"`: particles born along the whole seek bar. `tools/check.py` accepts it, warns when a particle that does not fade can vanish inside the band, and both skin-making guides describe it.
- Falling snow on `snowball` (in place of the crumbs behind the ball and the still dots) and falling petals on `lotus`.
- A scene seek bar skin, `brushstroke`: a brush paints over a mountain sketch.
- Two snow scene seek bar skins: `snowplow` and `snowball`.
- `tools/check.py` accepts `thumb.grow`, the thumb size at the start and end of the song, and both skin-making guides describe it.
- Five scene seek bar skins: `lantern`, `garden`, `lotus`, `hanoi` and `glass`, with `tools/export_scenes.py` to export their pictures from the mockup drawings.
- `tools/check.py` accepts `track.kind: "scene"` and the motion keys `thumb.bob` / `sway` / `bounce` / `pulse` and `emitter.follow`, and warns when a tile is stretched too far or a thumb can leave the band.
- "Scenes" and "Motion" sections in both skin-making guides.
- Imported all 28 seek bar skins from `hilody-plugins` into `src/seekbar/<id>/` using the `skin.json` schema v1 format (preserving plugin version numbers for migration order).
- Added light and dark 800 × 320 WebP interim previews for all 28 seek bar skins (24 copied from mockups, 4 `*-strands` skins captured from the mockup renderer).
- Added validation, build, import, and self-test tooling (`tools/check.py`, `tools/lottie_rules.py`, `tools/build.py`, `tools/import_from_plugins.py`, `tools/test_tools.py`).
- Generated deterministic `dist/<id>/skin.zip` packages, extracted previews, and the root `skins.json` catalog.
- Added English (`README.md`) and Vietnamese (`README.vi.md`) documentation covering the skin format, every `seekbar` key, preview rules, and build commands.
- Added standalone skin-authoring guides in English (`docs/creating-skins.md`) and Vietnamese (`docs/creating-skins.vi.md`) with a table of contents, local `.zip` testing steps, and PR submission instructions.
- Added `tools/render_previews.py` to render canonical `800 × 320` seek bar previews via the Hilody app renderer, convert WebP with quality fallback (`90 → 80 → 70`) under 100 KiB, and rebuild the catalog, along with unit tests and preview-generation documentation.

### Changed
- Rewrote `README.md` and `README.vi.md` into concise user-facing READMEs featuring a full light/dark preview gallery, install instructions, and links to the skin-making guides.
- Updated `tools/build.py` to regenerate the gallery tables between `<!-- skins-gallery:start -->` and `<!-- skins-gallery:end -->` in both READMEs on every build, and added gallery sync and image-existence checks to `tools/test_tools.py`.
