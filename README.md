# SLIME SYNTH — Physarum Polycephalum Sound Lab

An interactive living slime-mold simulation wired directly into a procedural Web Audio polyphonic synthesizer.

Drop harmonic food nodes, draw glowing pheromone trails, build toxic salt mazes, and unleash up to 3 competing bioluminescent strains—as the organism solves paths and pulses through nodes, it plays generative ambient music in real time.

## Quick Start

```bash
npm start
```

Then open [http://127.0.0.1:4173](http://127.0.0.1:4173) and click anywhere on the petri dish to activate sound.

## Controls

- **1 — Feed Note**: Click to drop a harmonic food node (vertical position maps to scale pitch); drag existing nodes to retune live; right-click to delete.
- **2 — Pheromone**: Paint attractive trails to guide the colony.
- **3 — Salt Wall**: Draw repeller barriers that force the slime to route around them (hold `Shift` to erase).
- **4 — Spore Burst**: Inject a live burst of spores under the cursor.
- **Space**: Pause / Resume · **M**: Mute / Unmute · **S**: Save PNG snapshot · **H**: Hide / Show Lab Drawer.

## Tests

```bash
npm test
```
