<p align="right">
  <a href="../README.md">← Back to README</a> · <strong>English</strong> · <a href="creating-skins.vi.md">Tiếng Việt</a>
</p>

# Creating Hilody Skins

This guide covers the `skin.json` format, asset and package limits, preview rules, local validation/build tooling, testing a `.zip` skin in Hilody, and submitting a skin to the `skins/` folder of `hilody-plugins`. Paths and commands below are relative to `skins/`.

## Contents

- [What is a Skin?](#what-is-a-skin)
- [Folder Layout](#folder-layout)
- [`skin.json` Format](#skinjson-format)
  - [Top-Level Keys](#top-level-keys)
  - [`seekbar` Block Schema](#seekbar-block-schema)
  - [Scenes](#scenes)
  - [Motion](#motion)
  - [Size along the song](#size-along-the-song)
  - [`lyrics` Block Schema](#lyrics-block-schema)
- [Package & Asset Limits](#package--asset-limits)
- [Preview Rules](#preview-rules)
  - [Preview Images](#preview-images)
- [Check, Build & Test](#check-build--test)
- [Testing Locally in Hilody](#testing-locally-in-hilody)
- [Submitting a Skin (PR)](#submitting-a-skin-pr)
- [Known Gaps](#known-gaps)

## What is a Skin?

A Hilody skin is a **data-only** visual package (`skin.json` + static images and/or Lottie JSON). Skins carry **no executable code**, make **no network requests**, and require **no permission prompts**.

A skin has one or two parts: `seekbar` and `lyrics`; cover and full-app skins will be added in future schema updates.

## Folder Layout

Each skin source lives under `src/<part>/<id>/` and builds into `dist/<id>/` plus the root [`skins.json`](../skins.json) catalog:

```text
src/seekbar/<id>/
├── skin.json                    # manifest (required, ≤ 256 KiB / 262,144 bytes)
├── preview/
│   ├── seekbar-light.webp       # 800 × 320 px, ≤ 100 KiB / 102,400 bytes
│   └── seekbar-dark.webp        # (or a single preview image shared by both themes)
└── assets/                      # optional: PNG/WebP sprites or Lottie JSON

dist/<id>/
├── skin.zip                     # deterministic zip containing skin.json, preview/, assets/
├── seekbar-light.webp           # extracted for store listing without downloading the zip
└── seekbar-dark.webp            # (single-preview skins extract one seekbar.<ext> file)
```

## `skin.json` Format

Example (`src/seekbar/neon/skin.json`):

```json
{
  "schema": 1,
  "id": "neon",
  "version": 2,
  "name": "Neon",
  "author": "hilody",
  "license": "MIT",
  "description": "Thick glowing bars transitioning from pink to blue.",
  "preview": {
    "seekbar": {
      "light": "preview/seekbar-light.webp",
      "dark": "preview/seekbar-dark.webp"
    }
  },
  "seekbar": {
    "track": { "kind": "bars", "density": "loose", "color": "grad", "rest": "outline" },
    "colors": { "primary": "#ff4fd8", "secondary": "#4fd8ff" },
    "glow": 8
  }
}
```

### Top-Level Keys

| Key | Required | Rules |
| :--- | :---: | :--- |
| `schema` | Yes | Must be `1`. |
| `id` | Yes | `^[a-z0-9][a-z0-9_-]{0,63}$`, must match folder name and be unique across the repo. |
| `version` | Yes | Integer `1..1,000,000` (monotonically incremented on updates; the Hilody app accepts up to `2,147,483,647`). |
| `name` | Yes | Single-paragraph text, `1..40` Unicode code points (no line breaks, control chars, leading/trailing spaces, or repeated spaces). |
| `author` | Yes* | Single-paragraph text, `1..40` Unicode code points (*required by `tools/check.py` in this repository; optional in the Hilody app). |
| `license` | Yes | Single-paragraph text, `1..64` Unicode code points (e.g. `MIT`). You choose the license of your own skins; the skins in this repository are all `MIT`. |
| `description` | No | Single-paragraph text, `0..200` Unicode code points. |
| `preview` | Yes* | Object mapping each skin part (`seekbar`, `lyrics`) to `{ "light": "...", "dark": "..." }` or a single path string used for both themes (*required by `tools/check.py` in this repository; optional in the Hilody app — see [Preview Rules](#preview-rules)). |
| `seekbar` | † | Declarative seek bar definition. |
| `lyrics` | † | [Lyrics definition](#lyrics-block-schema) (†a skin has at least one of the two). |

> **Text length units**: Lengths for `name`, `author`, `license`, and `description` are counted in **Unicode code points** (matching Python `len()` and Dart `runes.length`).
>
> **Unknown keys**: The Hilody app ignores unknown keys so skins written for newer versions still open on older app builds. In this repository, `tools/check.py` **treats unknown keys as errors** to catch typos before publishing.

### `seekbar` Block Schema

Colors (`SkinColor`) accept a theme role (`primary`, `secondary`, `tertiary`, `onSurface`, `onSurfaceVariant`) or a 6-digit hex color `#rrggbb` (no alpha).

#### Top-level `seekbar` keys

| Key | Required | Rules & Defaults |
| :--- | :---: | :--- |
| `track` | Yes | Track geometry and style (see below). |
| `colors` | No | `{ "primary"?: SkinColor, "secondary"?: SkinColor }` (omitted follows active theme). |
| `baseline` | No | Number `0.2..0.9` (default `0.5`), vertical anchor fraction inside the 72 dp seek bar band. |
| `glow` | No | Number `0..16` (default `0`), glow radius. |
| `thumb` | No | Custom sprite strip or Lottie animation riding at the playhead. |
| `emitter` | No | Particle emitter spawning images while playing, from the playhead or along the whole bar. |

#### `seekbar.track`

Requires `kind`. Only keys belonging to the chosen `kind` are permitted:

| `kind` | Allowed keys & values |
| :--- | :--- |
| `bars`, `dots`, `line`, `mirror` | `density`: `loose` \| `mid` *(default)* \| `dense`; `color`: `solid` *(default)* \| `grad` \| `height`; `rest`: `dim` *(default)* \| `outline` \| `hide` |
| `squig` | `amplitude`: `low` \| `mid` *(default)* \| `high`; `wavelength`: `short` \| `mid` *(default)* \| `long`; `motion`: `drift` *(default)* \| `music` \| `still`; `thumb`: `bar` *(default)* \| `dot` \| `none` |
| `strands` | `count`: integer `2..4` *(default `4`)*; `amplitude`: `low` \| `mid` *(default)* \| `high`; `motion`: `drift` \| `music` *(default)* \| `still`; `thumb`: `bar` *(default)* \| `dot` \| `none`; `color`: `solid` *(default)* \| `grad` \| `perStrand`; `pinch`: boolean *(default `false`)* |
| `flat` | `thickness`: `thin` \| `mid` *(default)* \| `thick`; `stroke`: `solid` *(default)* \| `dots` \| `dashes`; `thumb`: `bar` *(default)* \| `dot` \| `none`; `color`: `solid` *(default)* \| `grad` |
| `scene` | `rest`, `played`, `tileWidth` *(all required)*, `restTint` — see [Scenes](#scenes) |

#### `seekbar.thumb`

Specify **exactly one** of `image` (sprite strip) or `lottie` (Lottie JSON):

- **Common keys**:
  - `size` *(required)*: `[width, height]` in dp, each `4..32` (thumbs are capped at `32 × 32` dp so they always fit inside the seek bar bleed margin).
  - `anchor`: `[x, y]`, each `0..1` (default `[0.5, 0.5]`).
  - `bob`, `sway`, `bounce`, `pulse`: optional [motion](#motion).
  - `grow`: `[from, to]`, each `0.2..1`, optional: see [Size along the song](#size-along-the-song).
- **Sprite (`image`)**:
  - `image` *(required)*: `assets/<name>.png` or `.webp` (`[A-Za-z0-9_.-]{1,64}`).
  - `frames`: integer `1..64` (default `1`); image pixel width must be divisible by `frames`.
  - `fps`: integer `1..30` (default `12`).
  - `tint`: `SkinColor`.
  - `paused`: integer `0..frames-1` (default `0`).
  - `loop`: `[first, last]`, the frames repeated while playing (`0 <= first <= last <= frames-1`, default all). Leave the paused frame out when it is a resting pose, or it flashes once per round. Older app versions ignore this key and repeat every frame.
- **Lottie (`lottie`)**:
  - `lottie` *(required)*: `assets/<name>.json` (`[A-Za-z0-9_.-]{1,64}`, ≤ 256 KiB; validated against the strict safe-subset whitelist in [`tools/lottie_rules.py`](../tools/lottie_rules.py): shape (`ty: 4`) and null (`ty: 3`) layers only, 1–20 layers with unique integer `ind` and acyclic `parent`, ≤ 300 frames with `ip < op`, `fr` `1..60`, canvas `w`/`h` `1..1024`, `ddd` `0` or omitted, empty `assets`/`fonts`/`chars`, max nesting depth 32, ≤ 20,000 JSON nodes, finite numbers `|n| <= 1e5`, allowed shape items `gr sh rc el sr fl st gf gs tr tm`, star points ≤ 64, gradient stops `1..16`, easing handles `x` in `0..1` and `y` in `-1..2` with ≤ 64 distinct curves, and no expressions, mattes, effects, slots, dashed strokes, or duplicate keys).
  - `recolor`: `{ "<groupName>": SkinColor }` (max 8 group names, each 1..64 UTF-16 code units matching a shape group `nm` in the Lottie file).
  - `paused`: frame index (`0 <= paused < op - ip`) or `"freeze"` (default `0`).

#### `seekbar.emitter`

| Key | Required | Rules |
| :--- | :---: | :--- |
| `image` | Yes | `assets/<name>.png` or `.webp` (`[A-Za-z0-9_.-]{1,64}`). |
| `size` | Yes | `[width, height]` in dp: width `4..64`, height `4..72`. |
| `rate` | Yes | Number `0 < rate <= 20` particles per second. |
| `life` | Yes | `[min, max]` seconds with `0 < min <= max <= 3`. |
| `velocity` | Yes | `{ "x": [min, max], "y": [min, max] }` in px/s, each `-200..200` with `min <= max`. |
| `tint` | No | `SkinColor`. |
| `spin` | No | `[min, max]` deg/s within `-720..720` (`min <= max`). |
| `fade` | No | Boolean (`true` or `false`). |
| `follow` | No | `"music"`: more particles in loud parts (see [Motion](#motion)). |
| `area` | No | `"bar"`: particles are born anywhere along the bar instead of at the playhead. |

With `"area": "bar"`, a particle is born on an edge of the 72 dp band: the top one when `velocity.y` points down, the bottom one when it points up. Give `velocity.y` one direction. The limits do not grow with the bar (20 per second, 60 at once), so a wider bar looks sparser. Without `fade: true`, make `life` times the slowest `velocity.y` at least 72 dp plus half the particle height, or the particle vanishes in mid-air; `check.py` warns about that. An app build without `area` ignores the key and spawns at the playhead. On the Curved layout a skin with `area` drops no particles.

### Scenes

`"kind": "scene"` draws a picture along the bar instead of a line or waveform: houses whose lanterns light up, buds that bloom. A scene is **two still pictures of one tile**, 72 dp high. The app repeats the tile across the bar, draws `rest` everywhere and `played` up to the playhead, with a soft 16 dp edge. Scenes need an app build that supports them; older builds show a plain flat bar instead.

```json
"seekbar": {
  "baseline": 0.86,
  "track": { "kind": "scene", "rest": "assets/rest.webp", "played": "assets/played.webp", "tileWidth": 120 },
  "colors": { "primary": "#5cbf5f" },
  "thumb": { "image": "assets/thumb.webp", "size": [30, 22.5], "anchor": [0.5, 0.99] }
}
```

| Key | Required | Rules |
| :--- | :---: | :--- |
| `rest`, `played` | Yes | `assets/<name>.png` or `.webp`, static, **both the same pixel size**. |
| `tileWidth` | Yes | `24..144` dp. The pictures' aspect must be `tileWidth : 72` (within 2 %, or one pixel). |
| `restTint` | No | `SkinColor`, default `onSurfaceVariant`. |

How to draw one:

- Transparent background, so one pair works on light, dark and cover-coloured themes.
- **The left and right edges must join**, since the tile repeats. `check.py` cannot see this: look at the preview.
- `rest` is drawn **with opacity only** (black with alpha). The app tints it, so its colours are lost.
- Export at three times the drawn size: `tileWidth × 3` by `216` px.
- Keep `tileWidth` at 112–128. The app stretches tiles so a whole number fits: a 144 dp tile is stretched 22 % on a 352 dp phone bar, and `check.py` warns past 12 %.
- Set `baseline` to the line the thumb stands on, and declare a `thumb`: without one nothing marks the playhead.
- Set `colors.primary`: the curved Now Playing layout cannot bend a picture and draws a plain line in that colour with your thumb.

An app build without scenes installs the skin but draws a plain line, and does not keep the two pictures. After upgrading such a build the skin must be installed again, or published with a higher `version`.

The scene skins in this repository are exported by [`tools/export_scenes.py`](../tools/export_scenes.py).

### Motion

All optional. A skin that declares none draws as before. Motion needs a newer app build than scenes do: a build without motion ignores these keys and the thumb stays still.

| Key | Value | Effect |
| :--- | :--- | :--- |
| `thumb.bob` | `[dp 0..6, seconds 1..8]` | Floats up and down, up to that many dp each way. |
| `thumb.sway` | `[degrees 0..15, seconds 1..8]` | Tilts from side to side about `anchor`. |
| `thumb.bounce` | `[dp 0..6, seconds 0.3..1]` | Hops at its own steady beat; louder parts hop higher. |
| `thumb.pulse` | number `0..0.4` | Full size on the loudest beat, smaller by up to this share in quiet parts. |
| `emitter.follow` | `"music"` | Particle rate × 0.4 (quietest) to × 2 (loudest), still at most 20 per second. |

Loudness comes from the track's waveform, about four levels per second, so motion does not land on individual drum beats. While a track has no waveform yet (common for online tracks), `bounce` and `pulse` stay still at full size and `follow` keeps the normal particle rate. Everything rests while paused and with reduced motion. The thumb should stay inside the 72 dp band while it moves; `check.py` warns when it can leave it.

### Size along the song

`thumb.grow` is `[from, to]`: the thumb's size, as a share of `size`, at the start and at the end of the song, changing evenly with the position. `[0.375, 1]` turns a 32 dp snowball from 12 dp into 32 dp; `[1, 0.5]` shrinks it. It scales about `anchor`, so an anchor at the bottom keeps the thumb on the ground. The size follows the position, not time: it stays while paused, follows a drag, and applies with reduced motion too. `check.py` judges whether the thumb leaves the band at its largest size. An app build without `grow` ignores the key and draws the thumb at full `size`.

### `lyrics` Block Schema

`kind` picks how the lines are drawn: `list` (the lyrics list, restyled), `chat` (a two-sided conversation), `route` (stations on a rail line) or `dialog` (the box of a game). A package can hold `seekbar`, `lyrics` or both; a lyrics-only skin lives under `src/lyrics/<id>/`, a pair stays under `src/seekbar/<id>/`. Released app builds do not draw lyrics skins yet.

```json
"lyrics": { "kind": "chat", "font": "serif", "colors": { "primary": "#2b4c8c", "secondary": "#8a3b2e" } }
```

```json
"lyrics": { "kind": "route", "font": "mono", "align": "center", "colors": { "primary": "#c2570c" } }
```

| Key | Kinds | Rules & Defaults |
| :--- | :--- | :--- |
| `kind` | all, required | `list` \| `chat` \| `route` \| `dialog` |
| `font` | all | `sans` \| `serif` \| `mono` \| `jetbrainsMono` \| `vt323` \| `xanhMono` \| `plexMono` \| `mplusCode` \| `alegreya` \| `itim`; default `sans`, the app's font. The names after `mono` are faces the app ships, cut to Latin and Vietnamese; a letter the face lacks uses the app's font. Packages carry no font files. |
| `align` | `list`, `route` | `start` \| `center`. When set it wins over the user's "Align lyrics" setting. |
| `colors.primary` | `chat`, `route` | `SkinColor`: the sung bubble of side one; the rail, stations and train. Default `primary`. |
| `colors.secondary` | `chat` | `SkinColor`: the sung bubble of side two. Default `tertiary`. |

![The app's lyrics faces](images/lyrics-fonts.webp)

`tools/check.py` refuses any other key, including a key of another kind, and a key whose "needs" below is not met. The app drops such a key with a warning.

#### `list`: the lyrics list, restyled

`{ "kind": "list" }` is exactly the plain list; every other key is optional. A list skin is one of four things: words that fill as they are sung (the default), words a ball bounces on (`"reveal": "bounce"`), words typed as code (`"reveal": "type"`), or pictures beside the lyrics (`scene`).

**For every list skin without a scene**

| Key | Rules & Defaults |
| :--- | :--- |
| `align` | `start` \| `center`; default the user's setting. |
| `reveal` | `sweep` *(default)*: filled as sung. `bounce`: a ball bounces on the words, see below. `type`: typed out. |
| `past`, `upcoming` | `dim` *(default)* \| `hide`: lines already sung, lines still to come. With `type`, `upcoming` defaults to `hide`. A hidden line keeps its place and shows again while the user scrolls. |
| `gap` | A stretch without words: `notes` *(default)* \| `dots` (three dots filling, with the seconds left; empty after the last line). |
| `activeLine` | Mark of the sung line: `fill` *(default)* \| `band` (a strip with a bar; centred, only the strip) \| `marker` \| `fade` \| `none` |
| `activeWord` | The word being sung, in songs timed by word: `color`, `mark` `none` *(default)* \| `pill` \| `underline`, `markColor` (needs a mark). |
| `glow` | `0..8`, default `0`: glow behind the sung line. |
| `texture` | `halo` \| `scanlines` \| `dots`; default none. Seen only with `colors.pattern`. |
| `colors.primary` | `SkinColor`: dots, caret, bar. May stand alone: the ground still follows the cover. |
| `colors.background` | `#rrggbb`, or a list of 1 to 3, top to bottom. Required once any colour below is set. |
| `colors.text`, `line`, `pattern` | `#rrggbb`: the words (default black or white, whichever reads), the fill of the sung line, the texture. |
| `colors.comment` | `SkinColor`: translation and romanisation lines. |
| `dark` | `{ "colors": { … } }`: only the colours that differ in the dark theme. |

**The bouncing ball (`"reveal": "bounce"`)**

A ball jumps from word to word and each word lights up as the ball touches it. It needs a song timed by word; a song timed by line shows each line at once, without a ball. With reduced motion there is no ball and the words still change.

| Key | Rules & Defaults |
| :--- | :--- |
| `ball` | Needs `bounce`. `"dot"` *(default)*: a round dot. Or `{ "image": "assets/<name>.png" }` (`.png` or `.webp`, static, at most 96 px a side). |
| `colors.primary` | The colour of the dot. With `bounce` it must also read 3:1 on the sung line (`colors.line`), which the ball crosses. |

```json
"lyrics": { "kind": "list", "reveal": "bounce" }
```

With a picture for the ball, the accent in another colour and the ground still following the cover:

```json
"lyrics": { "kind": "list", "reveal": "bounce", "ball": { "image": "assets/ball.png" }, "colors": { "primary": "tertiary" } }
```

**Only with `"reveal": "type"`**

| Key | Rules & Defaults |
| :--- | :--- |
| `statement` | What stands around the words. At most 48 characters: `{text}` once, `{artist}` at most once, `{fn}` at most twice, no other braces, at most 32 before `{text}`. Default the words alone. |
| `functions` | 1 to 16 names of 1 to 12 letters or digits, for `{fn}`; default the app's. |
| `comment` | Frame of the translation line: at most 16 characters with `{text}` once. |
| `numbers` | Line numbers, default `false`. |
| `caret` | `bar` *(default)* \| `block` \| `underline` \| `{ "image": "assets/…" }` |
| `pictures` | At most 6 images drawn after some lines. They and the caret image are at most 96 px a side. |
| `texture` | Also `ruled` (ruled paper) and `guides` (indent rules). |
| `colors.artist`, `function`, `code` | `SkinColor`: the artist, `{fn}`, brackets and line numbers. |

`align: "center"` and `gap` do not go with `type`.

**A scene beside the lyrics**

| Key | Rules & Defaults |
| :--- | :--- |
| `scene.rest`, `scene.played` | Required: `assets/<name>.png` or `.webp`, static, both the same pixel size. |
| `scene.tileHeight` | Required: `240..480` dp. The pictures' aspect must be `168 : tileHeight` (within 2 %, or one pixel). |
| `scene.restTint` | `SkinColor`, default `onSurfaceVariant`. |

With `scene` only `align`, `font`, `colors.primary` (also under `dark`) and `"reveal": "sweep"` may stand beside it.

**Colours that read**

Colours are checked on every ground they stand on: each background stop and the steps between, the texture, and the sung line. Words and `comment` need 4.5:1, the other colours 3:1 (`primary` on the bare background, and with `bounce` on the sung line too). The letters of `activeWord` need 4.5:1 on their pill, or on the grounds of the words, the part not sung yet too; an underline needs 3:1. `tools/check.py` refuses what does not read; the app would replace or drop it. Theme roles are checked by the app only. The app also keeps dimmed lines at 3:1 or more.

**Where a skin shows**

- On the lyrics screen and on the lyrics page under Now Playing. Not in the lyrics over the cover, under the cover or under the title.
- The page under Now Playing is always aligned left, even with `align: "center"`, draws no `activeLine`, and no `pictures` on the sung line.
- Lyrics without timing keep only the ground, colours and texture; a typed line shows whole.
- A skin cannot change the text size, the scrolling back to the sung line, the screen staying on, translation and romanisation, or the user's dimming (unless it hides the lines).

**Adding keys later.** An older app ignores a key it does not know. Keep `"schema": 1` when the skin still works without the new key; `tools/check.py` accepts only `1` today. A skin that is pointless without it, or brings a new sort of picture, will need `"schema": 2` so that older apps ask for an update.

**Short examples**

| Skin | `lyrics` |
| :--- | :--- |
| The plain list | `{ "kind": "list" }` |
| Film subtitles (only the sung line) | `{ "kind": "list", "align": "center", "past": "hide", "upcoming": "hide", "activeLine": "none", "colors": { "background": "#000000", "text": "#fff3c4" } }` |
| Bouncing ball | `{ "kind": "list", "reveal": "bounce" }` |
| Writing code | `{ "kind": "list", "align": "start", "reveal": "type", "font": "jetbrainsMono", "statement": "{artist}.{fn}(\"{text}\");", "comment": "// {text}", "numbers": true, "activeLine": "band" }` |
| A pill on the word | `{ "kind": "list", "activeWord": { "color": "#0a1440", "mark": "pill", "markColor": "#ffd54a" } }` |
| A scene | `{ "kind": "list", "scene": { "rest": "assets/lyrics-rest.webp", "played": "assets/lyrics-played.webp", "tileHeight": 360 } }` |

#### `dialog`: the box of a game

The lines show in the dialogue box of a game, with a portrait and a scene behind. Every key is optional. The smallest one:

```json
"lyrics": { "kind": "dialog" }
```

| Key | Rules & Defaults |
| :--- | :--- |
| `colors.background` | `#rrggbb`: the box, rows and log. Required once any colour is set. |
| `colors.text` | `#rrggbb`; default black or white, whichever reads. |
| `colors.primary`, `secondary` | `SkinColor`: name box, portrait ring, marks (`secondary` is not drawn yet). Default the text colour. |
| `dark` | For the dark theme: `colors` (laid over `colors`), `frame.image` (needs `frame`), `scene[].image` by position. |
| `corners` | `round` *(default)* \| `square`: the name box, a `square` portrait and the rows of lines beside the box. |
| `frame` | `image` (required), `slice` `8..40` dp (default `18`), `edge` `stretch` *(default)* \| `repeat`, `inset` `0..16` dp (default `9`): how far in the background starts. |
| `mark` | The end of a line: `image` (required), then `bob` `[dp 0..6, seconds 1..8]` or `spin: true`; with neither it blinks. |
| `portrait` | `place` `inside` \| `above` *(default)* \| `stand`, `shape` `square` *(default)* \| `round` \| `arch` \| `soft`, `cells` `0` or `8..48` (default `16`, `0` is smooth), `duotone` `["#dark", "#light"]`, `hard`. Whose picture it is the app chooses. |
| `scene` | 1 or 2 layers `{ "image", "drift": -8..8 dp/s, "pixelated": bool }`: a 480 x 520 dp tile repeated across, standing on the foot of the area. Default the cover of the song. |

Pictures: the frame is drawn at **two pixels to the dp**, at most 384 px a side, each side over `slice x 4` px, and its middle piece is never drawn. The mark is at most 96 px a side, a scene layer at most 1440 x 1560 (three times the tile; pixel art can stay small with `pixelated`).

Words need 4.5:1 on the box and on the box at 86 % over black and over white (a row over the scene); `primary` and `secondary` need 3:1 on the box. `tools/check.py` refuses what does not read.

The pictures of `pixel`, `anime`, `scroll` and `puppet` come from the mockup drawings through `tools/export_dialog.py`.

#### Drawing a lyrics scene

- One tile is 168 dp wide and `tileHeight` high; the app repeats it downwards, so **the top and bottom edges must join**.
- The strip stands at the right edge of the screen. Keep the main objects within the **88 dp nearest that edge**: under the words the app leaves only **10 %** of the picture.
- **Draw no text**: the picture may be mirrored.
- `rest` is drawn with opacity only (black with alpha), because the app tints it. `played` has the colours.
- Export at three times the drawn size: `504 × tileHeight × 3` px.

## Package & Asset Limits

All file-size limits use **binary units** (KiB = 1,024 bytes, MiB = 1,048,576 bytes):

- `skin.json`: ≤ 256 KiB (`262,144` bytes), valid UTF-8 JSON without duplicate keys or non-JSON constants (`NaN`, `Infinity`).
- Total unpacked size ≤ 1 MiB (`1,048,576` bytes); compressed `skin.zip` ≤ 1 MiB (`1,048,576` bytes); max 50 zip entries in the Hilody app.
- Asset images (`assets/*.png|webp`): static PNG or WebP (extension must match file header; no APNG or animated WebP), ≤ 512 KiB (`524,288` bytes), each side `1..2048` px.
- Lottie files (`assets/*.json`): ≤ 256 KiB (`262,144` bytes), valid against [`tools/lottie_rules.py`](../tools/lottie_rules.py).
- No `.js` files anywhere in the package, and no unreferenced files inside the skin folder.
- Full rendering and runtime specification: [`docs/skins.md`](https://github.com/hilody/hilody/blob/dev/docs/skins.md) and [`docs/plugin-host-api.md#seekbar-plugins`](https://github.com/hilody/hilody/blob/dev/docs/plugin-host-api.md#seekbar-plugins) in the main Hilody repository (`dev` branch).

## Preview Rules

- **Optional in the Hilody app**: Preview images are optional in `skin.json` when installing a `.zip` file or hosting your own repository — if a skin has no preview (or a preview image is unreadable), Hilody still installs and renders the skin and shows a placeholder tile in the store/list. In this official `hilody-skins` repository, `tools/check.py` requires `preview` so every published skin has a preview for the Skin store and README gallery.
- **Light & dark variants**: Under `preview.seekbar`, provide either both theme variants (`{ "light": "preview/seekbar-light.webp", "dark": "preview/seekbar-dark.webp" }`) or a **single path string** (e.g. `"preview/seekbar.webp"`) when the skin uses one look for both themes. Paths may live under `preview/` (recommended) or at the skin root.
- **Format**: Static WebP or PNG (extension must match header; no animated images).
- **Dimensions**: **Exactly `800 × 320` px** (5:2) for `seekbar` and `lyrics` (and never exceeding 2048 px on any side).
- **File size**: **≤ 100 KiB (`102,400` bytes)** each (binary KiB).
- **Where previews go**: Previews are stored inside `skin.zip` (for offline display in Installed Skins) and extracted to `dist/<id>/` by `tools/build.py` (for Store listings without downloading packages, and for the README gallery). For single-string previews, `tools/build.py` extracts one file (`dist/<id>/seekbar.<ext>`) and sets both `light` and `dark` in `skins.json` to that file so the app always reads one catalog shape.

### Preview Images

`preview.lyrics` follows the same rules (`lyrics-light` / `lyrics-dark`). The renderer below does not draw lyrics yet.

There are two ways to generate canonical `800 × 320` preview images rendered by Hilody itself:

1. **In the Hilody app (for skin authors):** open your `.zip` skin in **Preview** (**Skin store › `⋮` › Install from .zip file…**) and tap **Export preview images**. Hilody saves a `.zip` containing `preview/seekbar-light.png` and `preview/seekbar-dark.png`. Copy them into your skin folder (`src/seekbar/<id>/`) and either update the file extensions in `skin.json` to `.png` (provided each file is ≤ 100 KiB) or convert them to WebP (e.g. `cwebp -q 90 -m 6 -metadata none`).
2. **`tools/render_previews.py` (for this repository):** render selected skins (or all seek bar skins when no `id` is passed) using a local `hilody-community` checkout:
   ```bash
   nix shell 'nixpkgs#libwebp' -c python3 -I tools/render_previews.py \
     --app /path/to/hilody-community [id ...]
   ```
   The script builds fresh `dist/<id>/skin.zip` packages, runs `tool/skin_preview/render.sh` via `nix develop -c nice -n 19`, preserves the exact filenames and extensions declared in `preview.seekbar` (converting `.webp` with `cwebp -q 90 -m 6 -metadata none` and stepping quality `90 → 80 → 70` if needed to stay ≤ 100 KiB; copying `.png` directly), leaves `version` in `skin.json` unchanged, and runs `tools/build.py` again to update `dist/`, `skins.json`, and the README galleries. For skins whose `preview.seekbar` is a single shared path string, the script writes that one file from the **dark-theme** PNG (`seekbar-dark.png`). Pass `--dry-run` (optionally with `--out-dir <dir>`) to render, convert, and check file sizes without writing to `src/` or running the second build.

## Check, Build & Test

Requires Python 3.10+ (standard library only):

```bash
python3 -I tools/check.py        # validate all skins under src/*/<id>/
python3 -I tools/build.py        # run checks, build dist/<id>/skin.zip + previews, write skins.json, update README galleries
python3 -I tools/test_tools.py   # run checker, deterministic-build, and README gallery sync tests
```

The one-off migration converter kept for reference (idempotent, re-runnable):

```bash
python3 -I tools/import_from_plugins.py /path/to/hilody-plugins
```

## Testing Locally in Hilody

> Skin store and `.zip` skin installation ship with the next Hilody release.

To test your skin on-device before opening a pull request:

1. Build the package with `python3 -I tools/build.py` (or zip `skin.json`, `preview/`, and `assets/` directly into a `.zip` file).
2. Copy `dist/<id>/skin.zip` to your phone or desktop.
3. Open Hilody and go to **Settings › Appearance › Seek bar** → store button (**Skin store**) → `⋮` menu → **Install from .zip file…**.
4. Pick your `.zip` file. Hilody opens the live **Preview** screen where you can inspect both light and dark themes, toggle waveform/no-waveform tracks, review any manifest warnings, and tap **Install & use** to test it on Now Playing.

## Submitting a Skin (PR)

1. Fork this repository and create a new branch from `main`.
2. Add your skin under `src/seekbar/<id>/` with `skin.json`, `preview/`, and any optional `assets/`.
   - Set `license` to `MIT` (skins of this repository are MIT; elsewhere the choice is yours) and make sure you own or have permission to distribute all images/Lottie assets.
3. Run the build and self-tests so `dist/<id>/`, `skins.json`, `README.md`, and `README.vi.md` are all generated and in sync:
   ```bash
   python3 -I tools/build.py
   python3 -I tools/test_tools.py
   ```
4. Add a short note to [`CHANGELOG.md`](../CHANGELOG.md) under `## [Unreleased]` if appropriate.
5. Commit your changes and open a pull request against `main`.

## Known Gaps

- **Hostile rule test suite**: `tools/test_tools.py` currently covers core schema, preview, type-safety, deterministic-build, and README gallery sync checks. Porting the full hostile seekbar rule tests and Lottie fixture/limit suites from `hilody-plugins` is planned as a follow-up.
