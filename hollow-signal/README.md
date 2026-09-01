# HOLLOW SIGNAL

A one-versus-four survival hunt that runs in a browser. Four Runners bring
five relays online and walk out of a gate; one Hollow tries to make sure they
do not. Play either side.

**[Play it](https://soltozinn.github.io/hollow-signal/)** — no install, no
build step, works on phones.

## Where it came from

This is a ground-up revamp of the asymmetric-horror concept behind *Forsaken*
(the uncopylocked Roblox place this repo was handed). The shape of the match
is deliberately the same: a lopsided hunt, a repair objective under pressure,
per-character powers, a downed state that teammates can reverse, and a clock
that ends it either way. Everything else — name, characters, abilities, maps,
audio, code — is new and original.

| Forsaken | Hollow Signal |
| --- | --- |
| Killers vs Survivors | Hollows vs Runners |
| Generators + minigames | Relays + a calibration ring |
| Exit gates | Rift gates, sealed until all five relays are live |
| 240s round, survive to win | 300s until dawn, or escape early |
| Killer draft by "malice" | Same draft weight in the Roblox build |

## The match

- **Five relays.** Hold `E` to work one. A ring snaps open while you work —
  hit `SPACE` inside the green wedge. Miss it and the relay sparks, loudly,
  and the Hollow hears where you are.
- **Getting hit hurts.** Three connects put a Runner down. Downed Runners
  bleed out in 55 seconds; any crewmate can hold `E` to lift them.
- **All five relays live opens both exits.** Stand in one for five seconds.
- **Or outlast the clock.** Dawn ends the hunt whether the relays are up or
  not — but the verdict counts how many of the four are still out of reach.

## The roster

Runners: **Wick** (flare that reveals the Hollow), **Rook** (overclocks a
relay), **Mox** (heals and lifts twice as fast), **Bell** (leaves a phantom
the Hollow chases), **Ash** (wire snares that root it).

Hollows: **Gaunt** (a charging lunge), **Veil** (phases through walls),
**Choir** (a cone scream that slows and reveals), **Marrow** (thorn beds that
root whoever crosses them).

Two of each are free; the rest unlock with Ember earned by playing. Progress
lives in `localStorage` — nothing is uploaded anywhere.

## Controls

`WASD` move · mouse aim · `Shift` sprint (Runners, costs stamina) ·
`E` hold to interact · `Q` ability · `SPACE` attack or calibrate · `ESC` pause.
On touch devices: left stick to move, buttons on the right, drag the stick to
its edge to sprint.

## How it is built

Plain ES modules, no bundler, no dependencies, no network calls.

```
hollow-signal/
  index.html          markup for every screen
  styles.css          interface
  js/config.js        roster + every balance number
  js/map.js           BSP facility generator + shadowcast visibility
  js/pathfind.js      grid A* with a binary heap
  js/game.js          match rules: relays, combat, downs, gates, verdict
  js/ai.js            bot brains for both sides
  js/render.js        canvas rendering, fog of war, off-screen markers
  js/audio.js         every sound, synthesised at runtime (no audio files)
  js/main.js          menus, input, HUD, progression
  roblox/             the same design as Rojo-syncable Luau (see its README)
```

Run it locally with any static server:

```bash
npx http-server -p 8080 .
# then open http://localhost:8080/hollow-signal/
```

### Balance

The bot-versus-bot sim was used to tune the three threat levels. On STANDARD,
across all four Hollows, an average match ends with about two of the four
Runners taken — the point where neither side is winning by default. ROOKIE
gives the crew a slower Hollow and a longer bleed-out clock; NIGHTMARE takes
both away.
