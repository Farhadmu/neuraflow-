"""Repeatable CLI to initialize DB, load Data_Pack, validate invalid_ingest, and optionally replay a scenario."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.db.session import SessionLocal, init_db
from app.ingestion.loader import (
    apply_scenario_replay,
    load_baseline_datapack,
    process_invalid_ingest_file,
)
from app.services.prioritization_service import run_offline_validation


def main() -> None:
    parser = argparse.ArgumentParser(description="Import and validate NeuraHack 2026 Data_Pack.")
    parser.add_argument("--no-extend", action="store_true", help="Skip 28-day synthetic history extension")
    parser.add_argument("--test-invalid", action="store_true", help="Also run samples/invalid_ingest.csv")
    parser.add_argument("--validate-offline", action="store_true", help="Run offline validation against ground_truth_tag & holdout_injection.csv")
    parser.add_argument("--scenario", type=str, default=None, help="Optionally replay scenario A/B/C/D/E")
    args = parser.parse_args()

    init_db()
    with SessionLocal() as db:
        res = load_baseline_datapack(db, reset=True, extend_history=not args.no_extend)
        print("Baseline load:", json.dumps(res, indent=2))
        if args.test_invalid:
            inv = process_invalid_ingest_file(db)
            print("Invalid ingest test:", json.dumps(inv, indent=2))
        if args.scenario:
            sc = apply_scenario_replay(db, args.scenario)
            print(f"Scenario {args.scenario}:", json.dumps(sc, indent=2, default=str))
        if args.validate_offline:
            val = run_offline_validation(db)
            print("Offline validation:", json.dumps(val, indent=2))


if __name__ == "__main__":
    main()
