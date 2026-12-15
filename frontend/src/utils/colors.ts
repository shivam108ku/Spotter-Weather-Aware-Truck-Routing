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
    badgeBg: "bg-emerald-500/15",
    badgeText: "text-emerald-300",
    badgeBorder: "border-emerald-500/40",
    barClass: "bg-emerald-500",
  },
  MODERATE: {
    level: "MODERATE",
    score: 2,
    label: "Moderate",
    hex: "#eab308",
    badgeBg: "bg-yellow-500/15",
    badgeText: "text-yellow-300",
    badgeBorder: "border-yellow-500/40",
    barClass: "bg-yellow-500",
  },
  HIGH: {
    level: "HIGH",
    score: 3,
    label: "High",
    hex: "#f97316",
    badgeBg: "bg-orange-500/15",
    badgeText: "text-orange-300",
    badgeBorder: "border-orange-500/40",
    barClass: "bg-orange-500",
  },
  SEVERE: {
    level: "SEVERE",
    score: 4,
    label: "Severe",
    hex: "#ef4444",
    badgeBg: "bg-red-500/15",
    badgeText: "text-red-300",
    badgeBorder: "border-red-500/40",
    barClass: "bg-red-500",
  },
  NO_TRAVEL: {
    level: "NO_TRAVEL",
    score: 5,
    label: "No Travel",
    hex: "#a855f7",
    badgeBg: "bg-purple-500/20",
    badgeText: "text-purple-200",
    badgeBorder: "border-purple-400/50",
    barClass: "bg-purple-500",
  },
};

export const RISK_LEVEL_ORDER: RiskLevel[] = [
  "LOW",
  "MODERATE",
  "HIGH",
  "SEVERE",
  "NO_TRAVEL",
];
