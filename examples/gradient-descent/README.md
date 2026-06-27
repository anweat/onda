# Gradient Descent Example

This example exercises the continuous-data path:

- `algorithm.js` updates scalar values `theta` and `loss`.
- `watch.json` pairs those scalars into the `path` point-series channel.
- `manifest.json` renders `path` with `plot/Trajectory` inside a `cartesian2d` space.

Run:

```bash
pnpm onda run examples/gradient-descent --out runs/gradient-descent
```
