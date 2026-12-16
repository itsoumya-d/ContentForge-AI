import fs from "node:fs";
import path from "node:path";
import defaultWatchSettings from "@/config/watch-settings.json";

export interface WatchSettings {
  country: string;
  timeZone: string;
  rulesUpdatedAt: string;
}

export interface WatchLatestSource {
  source_id: string;
  name?: string;
  country: string;
  topic?: string;
  url: string;
  sha256: string;
  changed_at: string;
  rules_updated_at?: string | null;
  rule_target?: string | null;
  report_path?: string;
}

export interface WatchLatestManifest {
  generated_at: string | null;
  sources: Record<string, WatchLatestSource>;
}

export interface SourceStalenessWarning {
  sourceId: string;
  name: string;
  country: string;
  url: string;
  changedAt: string;
  rulesUpdatedAt: string;
  formattedChangedAt: string;
  timeZone: string;
  ruleTarget: string | null;
  reportPath: string | null;
  message: string;
}

export interface WatchStatusSummary {
  country: string;
  timeZone: string;
  stale: boolean;
  checkedSources: number;
  warnings: SourceStalenessWarning[];
}

function getSystemTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function normalizeTimeZone(candidate?: string): string {
  const raw = (candidate ?? "").trim();
  const target = !raw || raw.toLowerCase() === "system" ? getSystemTimeZone() : raw;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: target }).format(new Date(0));
    return target;
  } catch {
    return "UTC";
  }
}

function formatTimestampInZone(isoString: string, timeZone: string): string {
  const ms = Date.parse(isoString);
  if (Number.isNaN(ms)) return isoString;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(ms));
}

export function resolveWatchSettings(
  overrides?: Partial<WatchSettings>,
  settingsPath?: string
): WatchSettings {
  let fileSettings: Partial<WatchSettings> = defaultWatchSettings as Partial<WatchSettings>;
  if (settingsPath) {
    try {
      if (fs.existsSync(settingsPath)) {
        fileSettings = JSON.parse(fs.readFileSync(settingsPath, "utf-8")) as Partial<WatchSettings>;
      }
    } catch {
      fileSettings = defaultWatchSettings as Partial<WatchSettings>;
    }
  }

  const country = (
    overrides?.country ??
    process.env.CONTENTFORGE_COUNTRY ??
    fileSettings.country ??
    "global"
  )
    .trim()
    .toLowerCase() || "global";

  const timeZone = normalizeTimeZone(
    overrides?.timeZone ?? process.env.CONTENTFORGE_TIMEZONE ?? fileSettings.timeZone
  );

  const rulesUpdatedAt =
    overrides?.rulesUpdatedAt ??
    process.env.CONTENTFORGE_RULES_UPDATED_AT ??
    fileSettings.rulesUpdatedAt ??
    "2026-12-16T00:00:00Z";

  return { country, timeZone, rulesUpdatedAt };
}

export function loadWatchManifest(manifestPath: string): WatchLatestManifest {
  try {
    if (!fs.existsSync(manifestPath)) {
      return { generated_at: null, sources: {} };
    }
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf-8")) as Partial<WatchLatestManifest>;
    return {
      generated_at: parsed.generated_at ?? null,
      sources: parsed.sources && typeof parsed.sources === "object" ? parsed.sources : {},
    };
  } catch {
    return { generated_at: null, sources: {} };
  }
}

export function checkWatchStaleness(
  manifest: WatchLatestManifest,
  settings: WatchSettings
): WatchStatusSummary {
  const configuredCountry = settings.country.toLowerCase();
  const entries = Object.values(manifest.sources || {}).filter((entry) => {
    const entryCountry = (entry.country || "global").toLowerCase();
    return entryCountry === configuredCountry || entryCountry === "global";
  });

  const warnings: SourceStalenessWarning[] = [];
  for (const entry of entries) {
    const sourceChangedMs = Date.parse(entry.changed_at);
    const effectiveRulesAt = entry.rules_updated_at || settings.rulesUpdatedAt;
    const rulesUpdatedMs = Date.parse(effectiveRulesAt);

    if (Number.isNaN(sourceChangedMs) || Number.isNaN(rulesUpdatedMs)) {
      continue;
    }

    if (sourceChangedMs > rulesUpdatedMs) {
      const formattedChangedAt = formatTimestampInZone(entry.changed_at, settings.timeZone);
      const label = entry.name || entry.source_id;
      warnings.push({
        sourceId: entry.source_id,
        name: label,
        country: (entry.country || "global").toLowerCase(),
        url: entry.url,
        changedAt: entry.changed_at,
        rulesUpdatedAt: effectiveRulesAt,
        formattedChangedAt,
        timeZone: settings.timeZone,
        ruleTarget: entry.rule_target ?? null,
        reportPath: entry.report_path ?? null,
        message: `Rules for "${label}" (${entry.country}) are older than the upstream change detected at ${formattedChangedAt} (${settings.timeZone}).`,
      });
    }
  }

  return {
    country: settings.country,
    timeZone: settings.timeZone,
    stale: warnings.length > 0,
    checkedSources: entries.length,
    warnings,
  };
}

export function getWatchStatusSummary(
  rootDir: string = process.cwd(),
  overrides?: Partial<WatchSettings>
): WatchStatusSummary {
  const settings = resolveWatchSettings(
    overrides,
    path.join(rootDir, "src", "config", "watch-settings.json")
  );
  const manifest = loadWatchManifest(path.join(rootDir, "watch", "latest.json"));
  const summary = checkWatchStaleness(manifest, settings);

  if (summary.stale && typeof console !== "undefined") {
    for (const warning of summary.warnings) {
      console.warn(`[source-watch] ${warning.message}`);
    }
  }

  return summary;
}
