import type { Lang } from "./i18n";
import { humanize } from "./i18n";

export type Tone = "critical" | "high" | "medium" | "low" | "info" | "muted";

type Bi = { bn: string; en: string };

type PatternInfo = { label: Bi; desc: Bi; tone: Tone };

/** Plain-language explanation of each fused pattern from Role 5. */
export const PATTERNS: Record<string, PatternInfo> = {
  night_flow_uplift_plus_report_cluster: {
    label: { bn: "লিক + অভিযোগ", en: "Leak + reports" },
    desc: {
      bn: "রাতে পানির প্রবাহ অনেক বেশি, ক্ষতি বাড়ছে, মানুষও অভিযোগ করছে। লিক হওয়ার সম্ভাবনা বেশি।",
      en: "Night flow is high, loss is rising and people are complaining. Likely a leak.",
    },
    tone: "critical",
  },
  night_flow_uplift_and_apparent_loss: {
    label: { bn: "লিক সন্দেহ", en: "Suspected leak" },
    desc: {
      bn: "রাতে প্রবাহ বেশি এবং বিলের চেয়ে অনেক বেশি পানি যাচ্ছে। পাইপে লিক থাকতে পারে।",
      en: "Night flow is high and far more water goes out than is billed. Possible pipe leak.",
    },
    tone: "critical",
  },
  combined_leak_and_demand: {
    label: { bn: "গরমে চাহিদা + লিক", en: "Heat demand + leak" },
    desc: {
      bn: "দিনে গরমে চাহিদা বেড়েছে, কিন্তু রাতেও প্রবাহ বেশি — আসল লিকও আছে।",
      en: "Daytime demand rose with heat, but night flow is also high — a real leak too.",
    },
    tone: "high",
  },
  report_driven_suspicion: {
    label: { bn: "শুধু অভিযোগ — আগে যাচাই", en: "Reports only — verify first" },
    desc: {
      bn: "অনেক অভিযোগ এসেছে, কিন্তু মিটার স্বাভাবিক। আগে মাঠে যাচাই করুন, খোঁড়াখুঁড়ি নয়।",
      en: "Many complaints, but meters look normal. Check on site first, no digging.",
    },
    tone: "medium",
  },
  billing_batch_artifact: {
    label: { bn: "বিলিং সমস্যা", en: "Billing issue" },
    desc: {
      bn: "বিল হঠাৎ বেশি, কিন্তু সরবরাহ স্বাভাবিক। লিক নয় — বিলিং বিভাগ দেখবে।",
      en: "Bills jumped but supply is flat. Not a leak — billing team should check.",
    },
    tone: "info",
  },
  heat_demand_surge: {
    label: { bn: "গরমে চাহিদা বেশি", en: "Heat demand surge" },
    desc: {
      bn: "গরমের কারণে মানুষ বেশি পানি ব্যবহার করছে। লিক নয়।",
      en: "People use more water due to heat. Not a leak.",
    },
    tone: "low",
  },
  degraded_partial_intelligence: {
    label: { bn: "আংশিক তথ্য", en: "Partial data" },
    desc: {
      bn: "কিছু AI বা ডেটা এখন কাজ করছে না। মানুষকে নিজে দেখে সিদ্ধান্ত নিতে হবে।",
      en: "Some AI checks or data are down. A human must review manually.",
    },
    tone: "medium",
  },
  nominal_or_low_suspicion: {
    label: { bn: "স্বাভাবিক", en: "Normal" },
    desc: {
      bn: "কোনো বড় সমস্যা দেখা যাচ্ছে না। নিয়মিত নজর রাখলেই চলবে।",
      en: "No major problem seen. Routine monitoring is enough.",
    },
    tone: "low",
  },
  unusual_pattern: {
    label: { bn: "অস্বাভাবিক", en: "Unusual" },
    desc: { bn: "ম্যানুয়ালি খোলা কেস।", en: "Manually opened case." },
    tone: "medium",
  },
};

export function patternInfo(p: string, lang: Lang) {
  const info = PATTERNS[p];
  if (!info) return { label: humanize(p), desc: "", tone: "muted" as Tone };
  return { label: info.label[lang], desc: info.desc[lang], tone: info.tone };
}

/** Plain-language next action for recommended_next_action codes. */
const ACTIONS: Record<string, Bi> = {
  acoustic_survey_verify_before_excavation: {
    bn: "শব্দ-যন্ত্র দল পাঠিয়ে লিক নিশ্চিত করুন, তারপর খোঁড়াখুঁড়ি",
    en: "Send acoustic team to confirm the leak before digging",
  },
  verification_first_field_check: {
    bn: "আগে মাঠে গিয়ে ভালভ ও চাপ যাচাই করুন (খোঁড়াখুঁড়ি নয়)",
    en: "Check valves and pressure on site first (no digging)",
  },
  billing_audit_verify_meter_batch: {
    bn: "বিলিং বিভাগকে বিল যাচাই করতে বলুন (ক্রু পাঠাবেন না)",
    en: "Ask billing team to audit bills (do not send crew)",
  },
  monitor_demand_no_leak_dispatch: {
    bn: "চাহিদায় নজর রাখুন, লিক দল লাগবে না",
    en: "Watch demand, no leak crew needed",
  },
  manual_review_degraded_pipeline: {
    bn: "ডেটা আংশিক — নিজে দেখে সিদ্ধান্ত নিন",
    en: "Data is partial — review manually",
  },
  manual_verification_stale_telemetry: {
    bn: "সেন্সর পুরোনো — ক্রু পাঠানোর আগে নিজে যাচাই করুন",
    en: "Sensor data is old — verify before sending a crew",
  },
  routine_monitoring: { bn: "নিয়মিত নজর রাখুন", en: "Routine monitoring" },
};

export function actionLabel(code: string, lang: Lang, fallback?: string) {
  if (ACTIONS[code]) return ACTIONS[code][lang];
  if (code?.startsWith("assign_")) {
    const id = code.replace("assign_", "");
    return lang === "bn" ? `${id} ক্রু পাঠানো যায়` : `Crew ${id} can be sent`;
  }
  return fallback || humanize(code || "");
}

const CLASSIFICATIONS: Record<string, Bi> = {
  physical_leak_suspected: { bn: "লিক সন্দেহ", en: "Leak suspected" },
  combined_leak_and_demand: { bn: "লিক + চাহিদা", en: "Leak + demand" },
  billing_batch_artifact: { bn: "বিলিং সমস্যা", en: "Billing issue" },
  heat_demand_surge: { bn: "গরমে চাহিদা", en: "Heat demand" },
  normal_baseline: { bn: "স্বাভাবিক", en: "Normal" },
  physical_leak_onset: { bn: "লিক শুরু", en: "Leak onset" },
  ok: { bn: "স্বাভাবিক", en: "Normal" },
  insufficient_history: { bn: "পর্যাপ্ত ইতিহাস নেই", en: "Not enough history" },
  role_unavailable: { bn: "বন্ধ", en: "Unavailable" },
  active_hydraulic_stress: { bn: "চাপে সমস্যা", en: "Pressure stress" },
  aging_work_order_backlog: { bn: "পুরোনো কাজ জমে আছে", en: "Old jobs pending" },
  hydraulic_nominal: { bn: "চাপ স্বাভাবিক", en: "Pressure normal" },
  nominal_operational: { bn: "স্বাভাবিক", en: "Normal" },
  hydraulic_stress_stale_feed: { bn: "চাপ সমস্যা, সেন্সর দেরি", en: "Stress, sensor late" },
  sensor_offline_degraded: { bn: "সেন্সর বন্ধ", en: "Sensor offline" },
  stale_pressure_feed: { bn: "সেন্সর দেরিতে", en: "Sensor delayed" },
  unmonitored_pressure_zone: { bn: "সেন্সর নেই", en: "No sensor" },
  duplicate_report_burst: { bn: "একই অভিযোগের ঢল", en: "Duplicate burst" },
  multi_report_cluster: { bn: "একাধিক অভিযোগ", en: "Multiple reports" },
  isolated_citizen_report: { bn: "একটি অভিযোগ", en: "Single report" },
  no_recent_reports: { bn: "কোনো অভিযোগ নেই", en: "No reports" },
  general_water_complaint: { bn: "সাধারণ অভিযোগ", en: "General complaint" },
  mcda_impact_ranker: { bn: "পূর্ণ স্কোরিং", en: "Full scoring" },
  fallback_rule_ranker: { bn: "সহজ নিয়মে স্কোর", en: "Fallback rules" },
};

export function classLabel(code: string, lang: Lang) {
  return CLASSIFICATIONS[code]?.[lang] ?? humanize(code || "");
}

const CREW_TYPES: Record<string, Bi> = {
  acoustic_survey: { bn: "শব্দ-যন্ত্র দল", en: "Acoustic survey" },
  pressure_survey: { bn: "চাপ পরীক্ষা দল", en: "Pressure survey" },
  excavation_repair: { bn: "খনন ও মেরামত দল", en: "Dig & repair" },
  meter_audit: { bn: "মিটার যাচাই দল", en: "Meter audit" },
};

export function crewTypeLabel(code: string, lang: Lang) {
  return CREW_TYPES[code]?.[lang] ?? humanize(code || "");
}

const BLOCK_REASONS: Record<string, Bi> = {
  off_shift: { bn: "ডিউটির বাইরে", en: "Off shift" },
  "status=off_shift": { bn: "ডিউটির বাইরে", en: "Off shift" },
  "status=busy": { bn: "ব্যস্ত", en: "Busy" },
  at_capacity: { bn: "কাজ পূর্ণ", en: "At capacity" },
};

export function blockReasonLabel(r: string, lang: Lang) {
  if (BLOCK_REASONS[r]) return BLOCK_REASONS[r][lang];
  if (r.startsWith("incompatible_type")) return lang === "bn" ? "এই কাজের দল নয়" : "Wrong crew type";
  if (r.startsWith("capacity") || r.includes("capacity")) return lang === "bn" ? "কাজ পূর্ণ" : "At capacity";
  return humanize(r);
}

/** Score → level bucket used for colors everywhere. */
export function scoreLevel(score: number): "critical" | "high" | "medium" | "low" {
  if (score >= 70) return "critical";
  if (score >= 50) return "high";
  if (score >= 30) return "medium";
  return "low";
}

/** CSS color variable for a tone, for charts/maps. */
export const TONE_COLOR: Record<Tone, string> = {
  critical: "var(--destructive)",
  high: "oklch(0.7 0.17 50)",
  medium: "var(--warning)",
  low: "var(--success)",
  info: "var(--info)",
  muted: "var(--muted-foreground)",
};

/** Hex fallbacks for Leaflet (SVG fill doesn't resolve CSS vars in all browsers). */
export const LEVEL_HEX: Record<"critical" | "high" | "medium" | "low", string> = {
  critical: "#e5484d",
  high: "#f2791c",
  medium: "#e5a50a",
  low: "#30a46c",
};
