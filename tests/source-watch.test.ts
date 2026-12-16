import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  checkWatchStaleness,
  getWatchStatusSummary,
  resolveWatchSettings,
  type WatchLatestManifest,
} from "@/lib/source-watch";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cf-watch-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("runtime source watch staleness checks", () => {
  it("defaults timeZone to the system time zone and respects country overrides", () => {
    const settings = resolveWatchSettings({ country: "NZ", timeZone: "system" });
    const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

    expect(settings.country).toBe("nz");
    expect(settings.timeZone).toBe(systemZone);
  });

  it("warns when matching country or global rules are older than latest source change", () => {
    const manifest: WatchLatestManifest = {
      generated_at: "2026-12-17T06:00:00Z",
      sources: {
        "nz-privacy-act-2020": {
          source_id: "nz-privacy-act-2020",
          name: "New Zealand Privacy Act 2020",
          country: "nz",
          url: "https://example.invalid/nz-privacy",
          sha256: "abc123",
          changed_at: "2026-12-17T06:00:00Z",
          rules_updated_at: "2026-12-10T00:00:00Z",
          rule_target: "src/lib/legal-compliance-redaction.ts",
          report_path: "watch/nz/2026-12-17.json",
        },
        "de-gdpr-note": {
          source_id: "de-gdpr-note",
          name: "Germany Regulatory Note",
          country: "de",
          url: "https://example.invalid/de",
          sha256: "def456",
          changed_at: "2026-12-17T06:00:00Z",
          rules_updated_at: "2026-12-10T00:00:00Z",
        },
      },
    };

    const status = checkWatchStaleness(manifest, {
      country: "nz",
      timeZone: "Pacific/Auckland",
      rulesUpdatedAt: "2026-12-10T00:00:00Z",
    });

    expect(status.stale).toBe(true);
    expect(status.checkedSources).toBe(1);
    expect(status.warnings).toHaveLength(1);
    expect(status.warnings[0]?.sourceId).toBe("nz-privacy-act-2020");
    expect(status.warnings[0]?.message).toContain("Pacific/Auckland");
  });

  it("reads watch/latest.json from workspace root and stays silent when rules are newer", () => {
    const root = makeTempDir();
    fs.mkdirSync(path.join(root, "src", "config"), { recursive: true });
    fs.mkdirSync(path.join(root, "watch"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "src", "config", "watch-settings.json"),
      JSON.stringify({
        country: "nz",
        timeZone: "Pacific/Auckland",
        rulesUpdatedAt: "2026-12-18T00:00:00Z",
      })
    );
    fs.writeFileSync(
      path.join(root, "watch", "latest.json"),
      JSON.stringify({
        generated_at: "2026-12-17T06:00:00Z",
        sources: {
          "nz-privacy-act-2020": {
            source_id: "nz-privacy-act-2020",
            name: "New Zealand Privacy Act 2020",
            country: "nz",
            url: "https://example.invalid/nz",
            sha256: "abc",
            changed_at: "2026-12-17T06:00:00Z",
            rules_updated_at: "2026-12-18T00:00:00Z",
          },
        },
      })
    );

    const status = getWatchStatusSummary(root);
    expect(status.stale).toBe(false);
    expect(status.warnings).toHaveLength(0);
    expect(status.timeZone).toBe("Pacific/Auckland");
  });

  it("executes scripts/watch.py offline against fixture HTML without network", () => {
    const pyCheck = spawnSync("python3", ["--version"], { encoding: "utf-8" });
    if (pyCheck.status !== 0) return;

    const root = makeTempDir();
    const fixtureSrc = path.resolve(process.cwd(), "tests", "fixtures", "watch-source-page.html");
    const html = fs.readFileSync(fixtureSrc, "utf-8");
    const normalizedText = html
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<head[\s\S]*?<\/head>/gi, "")
      .replace(/<[^>]+>/g, "\n")
      .replace(/&amp;/g, "&")
      .split(/\r?\n/)
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("\n");
    const initialHash = createHash("sha256").update(normalizedText, "utf-8").digest("hex");

    const url = "https://example.invalid/spec";
    const lockPath = path.join(root, "sources.lock.json");
    const fixtureFile = path.join(root, "page.html");
    const fixtureMap = path.join(root, "fixtures.json");

    fs.writeFileSync(fixtureFile, html);
    fs.writeFileSync(fixtureMap, JSON.stringify({ [url]: fixtureFile }));
    fs.writeFileSync(
      lockPath,
      JSON.stringify({
        version: "1.0.0",
        sources: [
          {
            id: "fixture-spec",
            country: "nz",
            topic: "spec",
            name: "Fixture Spec",
            source_url: url,
            rules_updated_at: "2026-12-16T00:00:00Z",
            sha256: initialHash,
          },
        ],
      })
    );

    const scriptPath = path.resolve(process.cwd(), "scripts", "watch.py");

    const unchangedRun = spawnSync(
      "python3",
      [scriptPath, "--root", root, "--date", "2026-12-17", "--fixture-map", fixtureMap],
      { encoding: "utf-8" }
    );
    expect(unchangedRun.status).toBe(0);
    expect(fs.existsSync(path.join(root, "watch"))).toBe(false);

    fs.writeFileSync(
      fixtureFile,
      html.replace("Default model ID: gemini-2.5-flash.", "Default model ID: gemini-2.5-pro.")
    );

    const changedRun = spawnSync(
      "python3",
      [scriptPath, "--root", root, "--date", "2026-12-17", "--fixture-map", fixtureMap],
      { encoding: "utf-8" }
    );
    expect(changedRun.status).toBe(0);

    const countryFiles = fs.readdirSync(path.join(root, "watch", "nz"));
    expect(countryFiles).toEqual(["2026-12-17.json"]);

    const datedReport = JSON.parse(
      fs.readFileSync(path.join(root, "watch", "nz", "2026-12-17.json"), "utf-8")
    ) as { old_hash: string; new_hash: string; changed_lines: string[] };
    expect(datedReport.old_hash).toBe(initialHash);
    expect(datedReport.new_hash).not.toBe(initialHash);
    expect(datedReport.changed_lines.length).toBeGreaterThan(0);

    const latest = JSON.parse(fs.readFileSync(path.join(root, "watch", "latest.json"), "utf-8")) as {
      sources: Record<string, { changed_at: string }>;
    };
    expect(latest.sources["fixture-spec"]?.changed_at).toBeTruthy();
  });
});
