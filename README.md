# Ordo Oculi — The Masque at Château de Vauclair

A dark, third-person investigation RPG set at a masked ball in a castle
belonging to an old banking dynasty. The guests wear Venetian masks; the
House of Vauclair keeps its ledgers, its portraits and its dead below the
ballroom. Your sister Élise came here last month and did not come back.

The House of Vauclair, its members and the Order of the Eye are fictional.

## Running it

```bash
npm install
npm run dev
```

Then open the address Vite prints (usually http://localhost:5173). For an
optimised build, use `npm run build` and then `npm run preview`.

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move |
| Mouse (click to capture) | Look |
| Q, ← / → | Turn |
| E or Enter | Interact, talk, read |
| Shift | Hurry (guests notice) |
| C or Ctrl | Sneak |
| J, Tab or I | Journal, clues and Insight points |
| 1–5 | Pick a dialogue option |
| Esc | Pause |

Breaking the house's rules raises suspicion: the Masque forgives one
mistake. There are four endings.

## Graphics

The pause menu (Esc) toggles **Graphics: High / Balanced**, and the choice
is remembered. High renders shadows at 2048 px with ambient occlusion,
4× MSAA and depth of field in conversations. Balanced halves the shadow
resolution, drops those three, and takes fewer volumetric, parallax and
dust samples for laptops. `?quality=balanced` in the URL selects it too.

What the shaders do:

- **Volumetric light.** A post pass integrates light scattering in closed
  form along every view ray for the 16 nearest candles, sconces and
  fireplaces, clipped to the room that holds each light. Moonlight through
  the tall windows is ray-marched as shafts shaped by the panes. In the
  sanctum and the crypt, a low ground mist drifts and takes on the light
  of nearby flames.
- **Dust.** Thousands of motes drift on slow eddies around the camera,
  lit by the same lights, so they glitter in the moon shafts and vanish in
  the dark.
- **Parallax occlusion mapping** on stone walls, flagstones and brick, so
  mortar joints are cut back into the surface.
- **Fire.** Candle flames lean and taper with a white core and a blue
  root; hearth fires are layered flame sheets over glowing coals.
- **Cloth.** Coats, gowns and robes are deformed in the vertex shader:
  hems lag behind turns, flare when running, and are pushed by the legs.
- **Film grade.** Bloom with warm halation, filmic tone mapping, grain
  and vignette.

## Animation

Characters walk with a procedural gait: two-bone IK legs that plant each
foot and roll it from heel to toe, pelvis bob, sway and twist, arms that
counter-swing and bend at the elbow, and a head that follows where you
look. Walking, hurrying, sneaking and standing each have their own rhythm.
Guests gather in conversation circles where one speaks and the others turn
to listen, sip from goblets and glance around; couples in the ballroom
waltz with the rise and fall of the step.

## How it is built

Three.js and Vite, no engine. Most of the château is generated in code:

- `src/world.js`, `src/props.js`: rooms, furniture, stairs, columns, tombs.
- `src/characters.js`: the masked guests, built from parametric surfaces.
- `src/portraits.js`: the oil portraits on the walls are 3D sitters rendered
  off-screen and then painted (Kuwahara filter, brush strokes, varnish,
  craquelure).
- `src/sculpt.js`: the gilded owl, skulls and tomb effigies, sculpted as
  signed distance fields and polygonised with marching cubes.
- `src/probes.js`: box-projected reflection probes for polished floors and
  mirrors.
- `src/lights.js`: candlelight pooling, flicker, the shadow-casting light
  and the data the volumetric pass reads.
- `src/postfx.js`: the post chain (volumetrics, ambient occlusion, depth of
  field, bloom, grade).
- `src/pom.js`, `src/dust.js`: parallax mapping and dust motes.
- `src/gait.js`: the procedural walk, run, sneak and idle.

## Assets and credits

Scanned models, PBR textures and the interior HDRI are CC0 (public domain)
from [Poly Haven](https://polyhaven.com). `tools/fetch_assets.py` downloads
and optimises them again into `public/assets/`; `tools/make_textures.py`
builds the composite textures. Fonts: Cinzel and Cormorant Garamond (SIL
Open Font License), via Fontsource.
