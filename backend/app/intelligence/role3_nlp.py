from __future__ import annotations

import math
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from app.intelligence.contracts import RoleOutput, confidence_label_from_score

_BANGLA_RE = re.compile(r"[\u0980-\u09FF]")
_BANGLISH_TOKENS = {
    "pani", "paani", "kom", "chap", "chapa", "nei", "nai", "fata", "matro",
    "puro", "rat", "raat", "ekdom", "khub", "ase", "ashe", "na", "e",
}

_CANONICAL_MAP = {
    "পানি": "water", "pani": "water", "paani": "water", "water": "water", "line": "pipe", "wasa": "wasa",
    "চাপ": "pressure", "chap": "pressure", "chapa": "pressure", "pressure": "pressure",
    "কম": "low", "kom": "low", "low": "low", "trickle": "low", "ekdom": "very", "খুব": "very",
    "নেই": "none", "nai": "none", "nei": "none", "no": "none", "dry": "none", "আসে": "flow",
    "লিক": "leak", "leak": "leak", "fata": "leak", "burst": "leak", "ফাটা": "leak",
    "জলাবদ্ধতা": "waterlogging", "overflow": "waterlogging",
    "বেড়িবাঁধ": "beribadh", "বেড়িবাধ": "beribadh", "beribadh": "beribadh", "beribandh": "beribadh",
    "ধানমন্ডি": "dhanmondi", "dhanmondi": "dhanmondi", "২৭": "27", "27": "27",
    "মিরপুর": "mirpur", "mirpur": "mirpur", "১০": "10", "10": "10",
}


def _ensure_utc(dt: Any) -> datetime:
    if isinstance(dt, datetime):
        return dt.astimezone(timezone.utc) if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    s = str(dt)
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    parsed = datetime.fromisoformat(s)
    return parsed.astimezone(timezone.utc) if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def detect_language(text: str, raw_language: Optional[str] = None) -> str:
    has_bn = bool(_BANGLA_RE.search(text or ""))
    tokens = set(re.findall(r"[a-zA-Z]+", (text or "").lower()))
    has_banglish = len(tokens & (_BANGLISH_TOKENS - {"e"})) > 0 or (" e " in f" {(text or '').lower()} ")
    has_en = len(tokens - _BANGLISH_TOKENS) > 0

    if has_bn and (has_en or has_banglish):
        return "mixed"
    if has_bn:
        return "bn"
    if has_banglish:
        return "mixed"
    if has_en:
        return "en"
    return raw_language or "en"


def classify_report_category(text: str) -> str:
    low = (text or "").lower()
    if any(k in low for k in ["জলাবদ্ধতা", "waterlog", "overflow", "জমে"]):
        if any(k in low for k in ["পানি নেই", "no water", "pani nei"]):
            return "waterlogging_or_no_water_ambiguous"
        return "waterlogging_ambiguous"
    if any(k in low for k in ["leak", "লিক", "fata", "ফাটা", "burst", "pipe broken", "ভাসছে"]):
        return "suspected_leak"
    if any(k in low for k in ["পানি নেই", "পানি আসে না", "no water", "line dry", "pani nai", "pani nei"]):
        return "no_water"
    if any(k in low for k in ["চাপ কম", "চাপ একদম কম", "low pressure", "trickle", "pani kom", "pressure"]):
        return "low_pressure"
    return "general_water_complaint"


def _canonical_tokens(text: str) -> Set[str]:
    raw_tokens = re.findall(r"[\w\u0980-\u09FF]+", (text or "").lower())
    out: Set[str] = set()
    for t in raw_tokens:
        out.add(_CANONICAL_MAP.get(t, t))
    return out


def resolve_report_dma(
    report: Dict[str, Any],
    gazetteer: List[Dict[str, Any]],
) -> Tuple[Optional[str], str, List[str]]:
    """
    Resolve DMA using dma_id_hint first, otherwise landmark_gazetteer aliases.
    Flags ambiguous matches (e.g. 'Mirpur' alone matching Mirpur-10 and Mirpur-12) for human review.
    """
    hint = (report.get("dma_id_hint") or "").strip()
    if hint:
        return hint, "hinted", []

    search_blob = f"{report.get('landmark') or ''} {report.get('text') or ''}".lower().strip()
    if not search_blob:
        return None, "unmapped", ["No dma_id_hint or landmark/text cues."]

    matched_dmas: Dict[str, List[str]] = {}
    for entry in gazetteer:
        aliases = entry.get("aliases") or []
        if isinstance(aliases, str):
            aliases = [a.strip() for a in aliases.split("|") if a.strip()]
        aliases = list(aliases) + [entry.get("landmark", "")]
        # Prefer longer specific aliases first
        for alias in sorted(aliases, key=len, reverse=True):
            alias_low = alias.strip().lower()
            if not alias_low:
                continue
            if alias_low in search_blob:
                matched_dmas.setdefault(entry["dma_id"], []).append(alias)
                break

    if len(matched_dmas) == 1:
        dma_id = next(iter(matched_dmas))
        return dma_id, "gazetteer_matched", []

    if len(matched_dmas) > 1:
        # Check if a specific multi-token alias matched uniquely when generic 'mirpur' matched multiple
        specific = {
            d: als for d, als in matched_dmas.items()
            if any(len(a.split()) >= 2 or "-" in a or any(ch.isdigit() for ch in a) for a in als)
        }
        if len(specific) == 1:
            dma_id = next(iter(specific))
            return dma_id, "gazetteer_matched", []
        return None, "ambiguous_review_required", [
            f"Ambiguous landmark match across multiple DMAs: {sorted(matched_dmas.keys())}"
        ]

    # Check if generic ambiguous token like 'mirpur' appears in text when gazetteer didn't hit
    if "mirpur" in search_blob or "মিরপুর" in search_blob:
        return None, "ambiguous_review_required", [
            "Generic area 'Mirpur' without block/sector cannot be safely assigned to a single DMA."
        ]

    return None, "unmapped", ["No matching landmark alias found in gazetteer."]


def enrich_and_cluster_reports(
    reports: List[Dict[str, Any]],
    gazetteer: List[Dict[str, Any]],
    time_window_hours: float = 6.0,
) -> List[Dict[str, Any]]:
    """
    Enrich all reports with detected_language, report_category, resolved_dma_id,
    inferred_duplicate_of, and cluster_id across multilingual Bangla/English/Banglish text.
    """
    enriched: List[Dict[str, Any]] = []
    for r in reports:
        item = dict(r)
        item["detected_language"] = detect_language(item.get("text", ""), item.get("raw_language") or item.get("language"))
        item["report_category"] = classify_report_category(item.get("text", ""))
        resolved_dma, res_status, _ = resolve_report_dma(item, gazetteer)
        item["resolved_dma_id"] = resolved_dma
        item["dma_resolution_status"] = res_status
        item["ts_dt"] = _ensure_utc(item["ts"])
        item["canon_tokens"] = _canonical_tokens(item.get("text", ""))
        enriched.append(item)

    enriched.sort(key=lambda x: x["ts_dt"])
    n = len(enriched)
    if n == 0:
        return []

    texts = [e.get("text", "") for e in enriched]
    try:
        vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), min_df=1)
        tfidf = vec.fit_transform(texts)
        sim_matrix = cosine_similarity(tfidf)
    except Exception:
        sim_matrix = np.eye(n)

    parent = {e["report_id"]: e["report_id"] for e in enriched}

    def find(rid: str) -> str:
        while parent[rid] != rid:
            parent[rid] = parent[parent[rid]]
            rid = parent[rid]
        return rid

    def union(a: str, b: str) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            # Keep earlier report as cluster root
            parent[rb] = ra

    id_to_idx = {e["report_id"]: idx for idx, e in enumerate(enriched)}
    for i, r in enumerate(enriched):
        explicit_dup = (r.get("duplicate_of") or "").strip()
        if explicit_dup and explicit_dup in id_to_idx:
            union(explicit_dup, r["report_id"])
            r["inferred_duplicate_of"] = explicit_dup
            continue

        inferred_dup: Optional[str] = None
        for j in range(i):
            prev = enriched[j]
            # Must be within time window and compatible DMA
            dt_hours = abs((r["ts_dt"] - prev["ts_dt"]).total_seconds()) / 3600.0
            if dt_hours > time_window_hours:
                continue
            if r["resolved_dma_id"] and prev["resolved_dma_id"] and r["resolved_dma_id"] != prev["resolved_dma_id"]:
                continue

            char_sim = float(sim_matrix[i, j])
            t1, t2 = r["canon_tokens"], prev["canon_tokens"]
            jaccard = len(t1 & t2) / max(1, len(t1 | t2))
            same_landmark = (
                bool(r.get("landmark"))
                and bool(prev.get("landmark"))
                and str(r["landmark"]).lower() == str(prev["landmark"]).lower()
            )
            same_cat = r["report_category"] == prev["report_category"]

            # Cross-lingual / paraphrases in the same burst window at the same landmark
            if char_sim >= 0.42 or jaccard >= 0.45 or (same_landmark and same_cat and dt_hours <= 1.0):
                union(prev["report_id"], r["report_id"])
                inferred_dup = prev["report_id"]
                break

        r["inferred_duplicate_of"] = inferred_dup

    for r in enriched:
        root_id = find(r["report_id"])
        r["cluster_id"] = f"CLU-{root_id}"
        r.pop("ts_dt", None)
        r.pop("canon_tokens", None)

    return enriched


def analyze_citizen_reports(
    dma_id: str,
    dma_reports: List[Dict[str, Any]],
    ambiguous_reports_count: int = 0,
    role_available: bool = True,
) -> RoleOutput:
    """
    Role 3: Citizen Report NLP & Clustering Intelligence for a single DMA.

    Applies duplicate dampening so viral/duplicate bursts raise verification suspicion
    without falsely inflating physical-leak certainty.
    """
    if not role_available:
        return RoleOutput(
            role_name="role3_nlp",
            available=False,
            result_classification="role_unavailable",
            risk_score=0.0,
            confidence_score=0.0,
            confidence_label="low",
            supporting_evidence=["Citizen report NLP intelligence module is currently unavailable."],
            contributing_signals={},
            limitations=["Multilingual Bangla/English/Banglish citizen complaints not analyzed."],
            recommended_next_action="manual_review_nlp_unavailable",
            human_review_required=True,
            details={},
        )

    total = len(dma_reports)
    if total == 0:
        return RoleOutput(
            role_name="role3_nlp",
            available=True,
            result_classification="no_recent_reports",
            risk_score=0.05,
            confidence_score=0.70,
            confidence_label="medium",
            supporting_evidence=[f"No citizen water-loss reports mapped to {dma_id}."],
            contributing_signals={
                "total_reports": 0,
                "unique_clusters": 0,
                "duplicate_reports": 0,
                "burst_ratio": 0.0,
            },
            limitations=(
                [f"{ambiguous_reports_count} unmapped/ambiguous report(s) pending human landmark review."]
                if ambiguous_reports_count > 0
                else []
            ),
            recommended_next_action="none",
            human_review_required=False,
            details={"clusters": [], "languages": {}},
        )

    clusters: Dict[str, List[Dict[str, Any]]] = {}
    lang_counts: Dict[str, int] = {}
    cat_counts: Dict[str, int] = {}
    explicit_dups = 0
    inferred_dups = 0
    ambiguous_text_count = 0

    for r in dma_reports:
        cid = r.get("cluster_id") or r["report_id"]
        clusters.setdefault(cid, []).append(r)
        lang = r.get("detected_language") or r.get("raw_language") or "en"
        lang_counts[lang] = lang_counts.get(lang, 0) + 1
        cat = r.get("report_category") or "general_water_complaint"
        cat_counts[cat] = cat_counts.get(cat, 0) + 1
        if r.get("duplicate_of"):
            explicit_dups += 1
        elif r.get("inferred_duplicate_of"):
            inferred_dups += 1
        if "ambiguous" in cat:
            ambiguous_text_count += 1

    unique_clusters = len(clusters)
    dup_count = max(0, total - unique_clusters)
    burst_ratio = dup_count / max(1, total)

    # Effective signal dampens duplicate floods logarithmically
    effective_signals = unique_clusters + 0.25 * math.log1p(dup_count)
    # Cap pure report risk at 0.78; reports alone never prove physical pipe burst with 1.0 certainty
    risk_score = float(np.clip(0.18 + 0.16 * effective_signals, 0.15, 0.78))

    # Confidence drops when burst_ratio is high (social media echo/rumor flood) or ambiguous text exists
    conf = 0.74 - 0.24 * burst_ratio - (0.08 if ambiguous_text_count > 0 else 0.0)
    if total >= 5 and burst_ratio >= 0.5:
        classification = "duplicate_report_burst"
    elif unique_clusters >= 2:
        classification = "multi_report_cluster"
    else:
        classification = "isolated_citizen_report"

    conf = float(np.clip(conf, 0.32, 0.85))
    evidence = [
        f"{total} citizen report(s) mapped to {dma_id} consolidated into {unique_clusters} unique issue cluster(s) ({dup_count} duplicate/related)."
    ]
    if explicit_dups or inferred_dups:
        evidence.append(
            f"Deduplication identified {explicit_dups} explicit and {inferred_dups} text/time-similarity duplicate(s); burst dampening applied."
        )
    evidence.append(f"Languages detected: {lang_counts}; Categories: {cat_counts}.")

    limitations: List[str] = []
    if burst_ratio >= 0.5:
        limitations.append("High duplicate ratio (>50%) indicates possible social-media echo/burst; avoid mistaking viral volume for confirmed leak.")
    if ambiguous_text_count > 0:
        limitations.append(f"{ambiguous_text_count} report(s) contain ambiguous wording (e.g. waterlogging vs no water).")
    if ambiguous_reports_count > 0:
        limitations.append(f"{ambiguous_reports_count} system-wide report(s) have ambiguous DMA/landmark resolution awaiting review.")

    return RoleOutput(
        role_name="role3_nlp",
        available=True,
        result_classification=classification,
        risk_score=risk_score,
        confidence_score=conf,
        confidence_label=confidence_label_from_score(conf),
        supporting_evidence=evidence,
        contributing_signals={
            "total_reports": total,
            "unique_clusters": unique_clusters,
            "duplicate_reports": dup_count,
            "explicit_duplicates": explicit_dups,
            "inferred_duplicates": inferred_dups,
            "effective_signal_count": round(effective_signals, 2),
            "burst_ratio": round(burst_ratio, 3),
        },
        limitations=limitations,
        recommended_next_action="verify_citizen_cluster" if unique_clusters >= 2 else "log_and_correlate",
        human_review_required=burst_ratio >= 0.5 or ambiguous_text_count > 0,
        details={
            "clusters": [
                {
                    "cluster_id": cid,
                    "count": len(items),
                    "sample_text": items[0].get("text"),
                    "landmark": items[0].get("landmark"),
                    "category": items[0].get("report_category"),
                }
                for cid, items in clusters.items()
            ],
            "languages": lang_counts,
            "categories": cat_counts,
        },
    )
