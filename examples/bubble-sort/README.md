# Bubble Sort MVP Example

Run:

```bash
pnpm onda run examples/bubble-sort --out runs/bubble-sort
```

Inputs:

- `algorithm.js`: ES5 bubble sort source executed by JS-Interpreter.
- `watch.json`: tracks `arr`, `i`, and `j`.
- `manifest.json`: renders the array, pointer, and narrator overlay.

Outputs:

- `snapshot_log.json`
- `stage_ir.json`
- `layout_result.json`
- `animation.lottie.json`
- `frames/*.png`
- `animation.mp4`

The MP4 uses Canvas raster frames with simple FLIP interpolation between trace snapshots.
