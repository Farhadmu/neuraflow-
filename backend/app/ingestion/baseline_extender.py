from __future__ import annotations

import math
import random
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List


def generate_extended_baseline_metrics(
    baseline_rows: List[Dict[str, Any]],
    history_days: int = 28,
    seed: int = 2026,
) -> List[Dict[str, Any]]:
    """
    Extend starter dma_metrics rows backwards to cover a multi-week (28-day) baseline
    per DMA while keeping all original Data_Pack rows completely untouched.

    Every generated row is explicitly flagged with:
      - is_generated = True
      - source = "synthetic_baseline_ext"
    """
    rng = random.Random(seed)
    by_dma: Dict[str, List[Dict[str, Any]]] = {}
    for row in baseline_rows:
        by_dma.setdefault(row["dma_id"], []).append(row)

    generated: List[Dict[str, Any]] = []
    for dma_id, rows in sorted(by_dma.items()):
        rows_sorted = sorted(rows, key=lambda r: r["ts"])
        # Use earliest healthy ("ok" and non-leak) day as the anchor for healthy historical baseline
        healthy_candidates = [
            r for r in rows_sorted
            if "ok" in r["data_quality_flags"] and not r.get("ground_truth_tag")
        ]
        anchor = healthy_candidates[0] if healthy_candidates else rows_sorted[0]

        earliest_ts: datetime = rows_sorted[0]["ts"]
        base_metered = float(anchor["metered_consumption_kl"])
        base_night = float(anchor["night_flow_kl_h"])
        base_inflow = float(anchor["inflow_kl"]) if anchor.get("inflow_kl") is not None else base_metered + 12.0
        base_loss = max(5.0, base_inflow - base_metered)

        for days_back in range(history_days, 0, -1):
            ts = (earliest_ts - timedelta(days=days_back)).replace(
                hour=0, minute=0, second=0, microsecond=0, tzinfo=timezone.utc
            )
            # Mild weekly periodicity (Fri/Sat weekend in Bangladesh has slightly different morning/day pattern)
            dow = ts.weekday()
            weekly_factor = 1.0 + 0.015 * math.sin(2 * math.pi * dow / 7.0)
            noise_m = rng.uniform(-0.018, 0.018)
            noise_n = rng.uniform(-0.025, 0.025)
            noise_l = rng.uniform(-0.06, 0.06)

            metered = round(max(10.0, base_metered * weekly_factor * (1.0 + noise_m)), 2)
            loss = max(3.0, base_loss * (1.0 + noise_l))
            inflow = round(metered + loss, 2)
            # Enforce Data_Pack invariant: night_flow_kl_h < inflow_kl / 24
            max_allowed_night = max(1.0, (inflow / 24.0) * 0.88)
            night_flow = round(min(max_allowed_night, max(1.0, base_night * (1.0 + noise_n))), 2)

            generated.append(
                {
                    "dma_id": dma_id,
                    "ts": ts,
                    "metered_consumption_kl": metered,
                    "night_flow_kl_h": night_flow,
                    "inflow_kl": inflow,
                    "data_quality_flags": ["ok"],
                    "ground_truth_tag": None,
                    "is_generated": True,
                    "source": "synthetic_baseline_ext",
                    "observation_ts": ts,
                    "overlay_ts": None,
                }
            )
    return generated


def synthesize_dma_polygon(centroid_lat: float, centroid_lon: float, pipe_km: float) -> Dict[str, Any]:
    """
    Generate a small synthetic bounding polygon around the DMA centroid when
    dma_boundaries.geojson does not provide one (Data_Pack has polygons for 2 of 8 DMAs).
    """
    half_lat = 0.0022 + min(0.0015, pipe_km * 0.00004)
    half_lon = 0.0025 + min(0.0015, pipe_km * 0.00004)
    min_lon = round(centroid_lon - half_lon, 5)
    max_lon = round(centroid_lon + half_lon, 5)
    min_lat = round(centroid_lat - half_lat, 5)
    max_lat = round(centroid_lat + half_lat, 5)
    return {
        "type": "Polygon",
        "coordinates": [
            [
                [min_lon, min_lat],
                [max_lon, min_lat],
                [max_lon, max_lat],
                [min_lon, max_lat],
                [min_lon, min_lat],
            ]
        ],
    }
