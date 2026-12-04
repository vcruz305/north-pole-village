# North Pole

A walkable North Pole village at night, in one self-contained HTML file.
Three.js r180 with TSL shaders: every mesh, texture and animation is generated in code, so there are no models, images, audio or fonts to load.

**[Open the village](https://vcruz305.github.io/north-pole-village/)**

![The Great Tree and the village square](docs/preview.jpg)

## What you can do

- **Guided tour** (44 s): a camera path through the arch, the Great Tree, the frozen pond, the candy-cane lamps, the reindeer paddock and Santa's workshop, with captions.
- **Free walk**: switch at any time and explore on foot. You collide with buildings, fences and props.
- **Interact** with 12 things: light the eight candy-cane lamps, change the Great Tree's light pattern, open the workshop doors and walk inside, pack and throw a snowball.
- **Raise the snowfall**: Steady → Heavy → Blizzard, with wind, haze and flake size changing with it.
- **Touch**: left thumb walks, right thumb looks, tap interacts.

## Controls

| Input | Action |
| --- | --- |
| `W` `A` `S` `D` or arrows | Walk |
| Mouse | Look (click the scene to capture the pointer, `Esc` to release) |
| `Shift` | Run |
| Click or `E` | Interact with what is in front of you |
| `F` | Pack a snowball, press again to throw it |
| `T` | Toggle tour / free walk |
| `N` | Next snow level |
| `Enter` or any walk key during the tour | Leave the tour and start walking |

## How it is built

- **Renderer**: `WebGPURenderer` from `three/webgpu`, with node materials written in TSL (`three/tsl`).
- **Backend**: WebGL2 by default. Add `?webgpu` to the URL to run the same shaders on WebGPU.
- **Lighting**: cold moonlight with shadows, a snow-bounce fill and a sky light; lamps, windows and the fireplace add warm light (16 lights in all). A baked environment map of the aurora sky lets the pond ice and gold trim reflect it.
- **Materials**: snow, wood, ice, gold and lacquer are procedural PBR materials with generated grain and relief.
- **Particles**: snowfall, bulbs, sparkles, chimney smoke and bursts are instanced sprites, which works on both backends. A shared roof mask keeps snow and mist out of buildings.
- **Post-processing**: 4× MSAA and TSL bloom.
- **Adaptive quality**: when frames run slow, the render resolution drops — the pixel budget can fall to about a sixth of its default — and, if that is not enough, the optional lights are switched off. It recovers when frames are fast again.

The main pass draws about 105 calls and 0.51 M triangles; there are 26,310 sprite instances, 24,000 of them snowflakes.

## Run locally

Open `index.html` in a desktop browser. It needs an internet connection for the three.js CDN and nothing else.

To serve it instead:

```bash
python3 -m http.server 8000
# then open http://localhost:8000/
```

### URL options

| Option | Effect |
| --- | --- |
| `?webgpu` | Use the WebGPU backend instead of WebGL2 |
| `?cdn=unpkg` | Load three.js from unpkg instead of jsDelivr |
| `#noadapt` | Turn off adaptive quality (used for deterministic captures) |

## Repository layout

```
index.html            the built page (what Pages serves)
src/00_head.html      document shell, HUD, responsive CSS, CDN import map
src/10_core.js        renderer, TSL helpers, sky, terrain, materials, post-processing
src/20_village.js     village geometry, workshop, stable, colliders, lights
src/30_life.js        bulbs, snowfall, smoke, sparkles, creatures
src/40_app.js         tour, player, input, interactions, HUD, render loop
src/99_tail.html      closing markup
build.py              assembles src/ into index.html and runs node --check
tools/                browser driver, checks and the frame-exact video recorder
docs/preview.jpg      screenshot used in this README and in link previews
```

`index.html` is generated. Edit the fragments in `src/`, then rebuild:

```bash
python3 build.py      # needs Node for the syntax check
```

The scripts in `tools/` were written for the machine the project was built on: they assume Google Chrome at `/usr/bin/google-chrome` and absolute paths under `/root/work/northpole`, so adjust those before using them elsewhere.

## What was tested

Checked in headless Chrome on a real GPU (NVIDIA GB10), WebGL2 backend:

- The page boots with no console errors or warnings.
- Tour, free walk, look, collision, lamps, tree, workshop doors, snow levels and the snowball.
- Phone portrait at 390×844 @2x: no overlapping or off-screen HUD; rotation resizes the canvas.
- The CDN mirror (`?cdn=unpkg`).
- 60 fps at 1920×1080.

Not tested:

- WebGPU on screen. Headless Chromium on that machine cannot present a WebGPU canvas, so the WebGPU path was validated only by reading the scene render target back. That is why it is opt-in.
- Frame rate on other hardware.
- Real pointer capture and touch gestures, which headless browsers cannot exercise.

## Video

A 49 s capture (1920×1080, 30 fps, H.264, no audio) of the guided tour plus a closing shot was rendered from this page. `tools/record.mjs` steps the page clock 1/30 s at a time and screenshots every frame, so no frames are dropped however long a frame takes.

## Credits

[three.js](https://threejs.org/) r180 (MIT), loaded from jsDelivr with an unpkg fallback.

## License

No license has been chosen yet. Add one if you want others to reuse the code.
