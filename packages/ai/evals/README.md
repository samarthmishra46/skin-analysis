# Analysis evals

Claude is a general vision model, not one trained on Indian skin. This harness is how we measure
accuracy honestly. **Run it on every prompt change and every model change** and compare against
the previous result file.

```bash
pnpm --filter @repo/ai eval -- --self-test          # harness check, synthetic images, no API cost
pnpm --filter @repo/ai eval                         # full dataset, 3 runs per image (real API cost)
pnpm --filter @repo/ai eval -- --runs 1 --limit 10  # quick check
```

## Dataset (not committed)

Face photos are personal data. `dataset/` is gitignored except this example. Every photo needs
**written consent for this purpose** from an adult subject.

Target: 50–100 photos covering Fitzpatrick III–VI, daylight / indoor / mixed light, with and
without makeup, plus 2 photos of the same face for a subset (same `subjectId`).

```
evals/dataset/
  labels.json          # see labels.example.json
  images/*.jpg         # ≤1280px long edge, frontal
  landmarks/*.json     # optional: 478 {x,y,z} from Face Landmarker (enables the zone overlay)
```

Labels come from a dermatologist or trained aesthetician, using concern and zone ids from
`@repo/core` (`concerns.ts`, `zones.ts`). Label only what is visible in the photo.

Export landmarks for a photo with the dev page `/dev/scan` (the JSON is in the browser
console), or leave `landmarksFile` out; the pipeline then runs without the zone overlay.

## Metrics

- **Per-concern precision / recall / F1:** detection at image level.
- **Zone accuracy:** Jaccard of predicted vs labelled zones for true positives.
- **Run consistency:** the same photo analysed N times (concern-set Jaccard + overall score std).
- **Same-subject consistency:** two photos of the same face.
- **By Fitzpatrick type:** watch for regressions on III–VI.

Results land in `results/` with the prompt version and model in the file name.
