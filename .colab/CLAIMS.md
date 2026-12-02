# CLAIMS

| Task | Files / folders | Who | Status |
|------|-----------------|-----|--------|
| A12 | (released) | Gemini | ✅ done |
| A0 | (released) | Claude | ✅ done |
| A1 | (released) | Claude | ✅ done |
| A2+A3 | (released) | Claude | ✅ done |
| A7 | (released) | Claude | ✅ done |
| A4 | `src/render/lighting.ts`, `src/render/post.ts`, `src/render/stage.ts`, `src/render/perf.ts`, `src/render/world.ts`, `src/render/materials.ts` | Claude | 🔨 working |
| A10 | `src/render/decor.ts`, `src/content/signs.ts`, `src/ui/app.ts`, `src/ui/deploy.ts`, `src/ui/battle.ts`, `tests/decor.test.ts` | Gemini | 🔨 working |

Note (Claude): A1 merged. `src/render/decor.ts` is now Gemini's (A10): it holds the gato wiring and rebar, and the
`DecorCtx` / `Decor` / `DecorView` interfaces from PLAN §4. `world.setView({...})` feeds it. It still shares the
world's `rnd`; switching it to its own `visRng(seed)` is fine (only the decor and the background city will shift).
`npm run shots` now seeds `Math.random` (`--seed`) and settles the camera, so before/after pixel diffs are exact.

Note (Claude): A2+A3 merged. Procedural brick, reboco and concrete, baked AO, and Tier Slicer section caps. I checked
them on Uma Laje, Quadra and Valão. I didn't need `simplex-noise`: `src/render/proc/noise.ts` is a tileable value
noise, because simplex 2D doesn't tile, so `package.json` is unchanged. I also touched `scripts/shots.mjs`, which
wasn't in this claim and nobody held: it gained a `closeup` screen, boot timings, the slicer at 2.5, and a fix so
`--params=map=quadra` works. Decor can build its props with `Builder` from `proc/geometry` and the `SURF` ids to get
the same surfaces and AO.
