# HOLLOW SIGNAL — Roblox source

The same design as the browser build, written as Roblox Luau so it can be
dropped into Studio. This is source, not a place file: sync it with
[Rojo](https://rojo.space) and build your own map around it.

```bash
rojo serve default.project.json     # then connect from the Rojo Studio plugin
```

## What is here

| File | Job |
| --- | --- |
| `ReplicatedStorage/Shared/Config.luau` | Roster and balance table. Same numbers as the web build, in studs and WalkSpeed. |
| `ReplicatedStorage/Shared/Net.luau` | Creates/waits on the RemoteEvent folder. Every remote is named in one place. |
| `ServerScriptService/Server/init.server.luau` | Entry point: waits for `Workspace.Map`, starts the round loop. |
| `ServerScriptService/Server/RoundManager.luau` | Intermission, Hollow draft, match clock, verdict. |
| `ServerScriptService/Server/RelayService.luau` | The five relays, who is working them, calibration prompts. |
| `ServerScriptService/Server/GateService.luau` | Exit gates and the escape hold. |
| `ServerScriptService/Server/ActorService.luau` | Health, downs, bleed-out, revives, escapes — one place where a runner can die. |
| `ServerScriptService/Server/Abilities/Runner.luau` | Flarelight, Overclock, Stimshot, Echo, Snare. |
| `ServerScriptService/Server/Abilities/Hollow.luau` | The shared swing plus Lunge, Phase, Wail, Thornbed. |
| `StarterPlayer/StarterPlayerScripts/Client/init.client.luau` | Input binding, clock, objective line, calibration ring. |

## What your place has to provide

The scripts do not build a map. They expect one:

```
Workspace/
  Map/
    RelaySites/     -- ≥5 Models or Parts; five are drafted per round
    Gates/          -- ≥1 Model or Part; each becomes an exit pad
```

Optional: put a `RelayModel` Model in `ReplicatedStorage/Shared` and the relay
service clones it onto each drafted site instead of using the site itself.

Player loadout is read from two attributes, which your lobby UI sets:
`LoadoutRunner` (e.g. `"Wick"`) and `LoadoutHollow` (e.g. `"Gaunt"`). Invalid
or cross-side picks fall back to the two free characters. `Malice` is the
draft weight — the round manager raises it for every round you spend as a
runner and resets it when you are drafted.

## Status

Written against the Roblox API and checked with `luau-analyze`, but it has not
been run inside Studio — there is no engine in this environment. Treat it as a
clean starting point rather than a shipped build: wire it to a map, playtest,
and expect to tune `Config.Rules` for your own geometry (the browser numbers
assume rooms roughly 20–40 studs across).
