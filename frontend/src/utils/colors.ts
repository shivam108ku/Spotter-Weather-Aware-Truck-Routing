import type { RiskLevel, RiskScore } from "../types/routing";

export interface RiskColorSpec {
  level: RiskLevel;
  score: RiskScore;
  label: string;
  hex: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
  barClass: string;
}

export const RISK_PALETTE: Record<RiskLevel, RiskColorSpec> = {
  LOW: {
    level: "LOW",
    score: 1,
    label: "Low",
    hex: "#22c55e",
    badgeBg: "bg-emerald-50",
    badgeText: "text-emerald-700",
    badgeBorder: "border-emerald-200",
    barClass: "bg-emerald-500",
  },
  MODERATE: {
    level: "MODERATE",
    score: 2,
    label: "Moderate",
    hex: "#eab308",
    badgeBg: "bg-amber-50",
    badgeText: "text-amber-800",
    badgeBorder: "border-amber-200",
    barClass: "bg-yellow-400",
  },
  HIGH: {
    level: "HIGH",
    score: 3,
    label: "High",
    hex: "#f97316",
    badgeBg: "bg-orange-50",
    badgeText: "text-orange-700",
    badgeBorder: "border-orange-200",
    barClass: "bg-orange-500",
  },
  SEVERE: {
    level: "SEVERE",
    score: 4,
    label: "Severe",
    hex: "#ef4444",
    badgeBg: "bg-red-50",
    badgeText: "text-red-700",
    badgeBorder: "border-red-200",
    barClass: "bg-red-500",
  },
  NO_TRAVEL: {
    level: "NO_TRAVEL",
    score: 5,
    label: "No Travel",
    hex: "#a855f7",
    badgeBg: "bg-purple-50",
    badgeText: "text-purple-700",
    badgeBorder: "border-purple-200",
    barClass: "bg-purple-600",
  },
};

export const RISK_LEVEL_ORDER: RiskLevel[] = [
  "LOW",
  "MODERATE",
  "HIGH",
  "SEVERE",
  "NO_TRAVEL",
];
