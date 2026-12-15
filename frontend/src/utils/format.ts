/**
 * Formatting helpers for durations, distances, ETAs, and datetime-local inputs.
 */

export function formatDurationMinutes(minutes: number): string {
  const totalMins = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

export function formatMiles(miles: number, decimals = 1): string {
  return `${miles.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} mi`;
}

export function formatLocalAndUtcEta(isoString: string): {
  local: string;
  utc: string;
} {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return { local: isoString, utc: isoString };
  }
  const local = date.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const utc = date.toLocaleString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }) + " UTC";
  return { local, utc };
}

export function formatSliderTimestamp(isoString: string, offsetHours: number): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return `+${offsetHours}h`;
  }
  const formatted = date.toLocaleString(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
  return `+${offsetHours}h • ${formatted}`;
}

export function getDefaultDepartureLocalInput(): string {
  const now = new Date();
  const ms15 = 15 * 60 * 1000;
  const rounded = new Date(Math.ceil(now.getTime() / ms15) * ms15);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${rounded.getFullYear()}-${pad(rounded.getMonth() + 1)}-${pad(
    rounded.getDate()
  )}T${pad(rounded.getHours())}:${pad(rounded.getMinutes())}`;
}

export function localInputToUtcIso(localValue: string): string {
  const dt = new Date(localValue);
  if (Number.isNaN(dt.getTime())) {
    return new Date().toISOString();
  }
  return dt.toISOString();
}
