from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List


def confidence_label_from_score(score: float) -> str:
    if score >= 0.72:
        return "high"
    if score >= 0.45:
        return "medium"
    return "low"


@dataclass
class RoleOutput:
    role_name: str
    available: bool
    result_classification: str
    risk_score: float
    confidence_score: float
    confidence_label: str
    supporting_evidence: List[str] = field(default_factory=list)
    contributing_signals: Dict[str, Any] = field(default_factory=dict)
    limitations: List[str] = field(default_factory=list)
    recommended_next_action: str = "monitor"
    human_review_required: bool = False
    details: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "role_name": self.role_name,
            "available": self.available,
            "result_classification": self.result_classification,
            "risk_score": round(float(self.risk_score), 4),
            "confidence_score": round(float(self.confidence_score), 4),
            "confidence_label": self.confidence_label,
            "supporting_evidence": self.supporting_evidence,
            "contributing_signals": self.contributing_signals,
            "limitations": self.limitations,
            "recommended_next_action": self.recommended_next_action,
            "human_review_required": self.human_review_required,
            "details": self.details,
        }
