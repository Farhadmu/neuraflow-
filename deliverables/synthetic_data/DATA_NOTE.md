# Data Methodology Note (`DATA_NOTE.md`)

## 1. Overview of Starter Data_Pack

All Data_Pack assets (`Data_Pack/Data_Pack/samples/`, `schemas/`, `scenarios/`) are synthetic utility datasets:
- **8 DMAs** (`dma_master.csv`), **5 critical sites** (`critical_sites.csv`), **5 crews** (`crews.csv`), **8 landmarks** (`landmark_gazetteer.csv`).
- **17 starter metric rows** (`dma_metrics.csv`): 4 days (`2025-11-28` to `2025-12-01`) for `DMA-GUL-014`, `DMA-DHN-003`, `DMA-MDP-007`, and 1 day (`2025-12-01`) for the remaining 5 DMAs.
- **2 of 8 GeoJSON polygons** (`dma_boundaries.geojson`: `DMA-GUL-014` and `DMA-MDP-007`).

## 2. How History & Map Geography Were Extended

### A. 28-Day Temporal Baseline Extension (`backend/app/ingestion/baseline_extender.py`)
- **Why**: 1 to 4 days of starter history is insufficient for stable seasonal variance, CUSUM baseline calibration, and Isolation Forest fitting.
- **How**: For each of the 8 DMAs, we select the earliest healthy (`ok`, non-leak) observed row as the anchor and deterministically generate 28 preceding daily rows (`seed=2026`) with mild weekly periodicity (`±1.5%`) and bounded Gaussian-like noise (`±1.8%` consumption, `±2.5%` night flow, `±6%` apparent loss).
- **Invariants enforced**:
  - `night_flow_kl_h < inflow_kl / 24` on every generated row.
  - All 17 original `Data_Pack` rows remain **100% unmodified**.
  - Every generated row is explicitly tagged with `is_generated = True` and `source = "synthetic_baseline_ext"`.

### B. Map Geography Extension
- `DMA-GUL-014` and `DMA-MDP-007` render exact polygons from `samples/dma_boundaries.geojson` (`boundary_is_generated = False`).
- The remaining 6 DMAs render a small synthetic rectangular bounding box around their `centroid_lat`/`centroid_lon` (`boundary_is_generated = True`), visually rendered with dashed borders and labeled `"Synthetic Centroid Box"` in map popups.

## 3. Data Quality Quirks Handled in Ingestion (`backend/app/ingestion/loader.py`)

1. **`data_quality_flags`**: CSV tokens (`ok`, `billing_batch`, `stale|estimated`) are split on `|` into validated JSON arrays matching `dma_metrics.schema.json`.
2. **UTC Normalization**: All timestamps are normalized to UTC (`Z` / `TIMESTAMPTZ`), with Bangladesh local time noted as `UTC+6`.
3. **Literal `"null"` strings**: `work_orders.csv` encodes missing `assignee_role` as literal `"null"`; converted to SQL `NULL` on ingest.
4. **Multilingual & mislabeled citizen reports**: `RPT-1010` and `RPT-1020` contain Banglish text labeled `en`. Role 3 runs script + Banglish lexicon detection to record `detected_language` (`bn`, `en`, `mixed`) without altering `raw_language`.
5. **Missing `dma_id_hint` & ambiguity**: Mapped via `landmark_gazetteer.csv` pipe-separated aliases; generic area tokens such as `"Mirpur"` alone without sector/block (`10`/`12`) are flagged `ambiguous_review_required` for operator resolution rather than guessed.
6. **Duplicate reports without `duplicate_of`**: Detected via TF-IDF char n-gram cosine similarity + canonical Bangla/Banglish/English token overlap within a 6-hour window.
7. **Flag-only overlays (Scenario C)**: `pressure_feed_status.json` carries flags without metric values. The loader retains the last known metric values and their original `observation_ts` while recording `overlay_ts` when the stale/estimated flags apply.
8. **Invalid ingestion (`invalid_ingest.csv`)**: Negative consumption, invalid timestamps, unknown `DMA-XXX-999`, invalid flag `unknown_flag`, non-numeric values, and empty `dma_id` are rejected row-by-row and logged in `ingest_logs`.

## 4. Separation of Validation Labels (`ground_truth_tag` & `holdout_injection.csv`)

- `ground_truth_tag` is stored solely for offline validation (`/api/v1/validation/offline` and `scripts/import_datapack.py --validate-offline`).
- Production prioritization (`compute_priority_queue`) **never** reads `ground_truth_tag`.

## 5. Limitations

- Night-flow and apparent-loss values are synthetic; thresholds measure relative uplift against each DMA's own baseline rather than universal physical pipe ratios.
- Extended 28-day baselines assume stationary healthy demand prior to `2025-11-28`; real utility deployments should backfill true SCADA/GIS history.
