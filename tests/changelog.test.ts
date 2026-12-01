import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("Changelog & Release Metadata Verification", () => {
  const rootDir = join(__dirname, "..");
  const changelogPath = join(rootDir, "CHANGELOG.md");
  const pkgPath = join(rootDir, "package.json");

  it("ensures CHANGELOG.md exists and documents current package version", () => {
    expect(existsSync(changelogPath)).toBe(true);
    const pkg = JSON.parse(readFileSync(pkgPath, "utf-8")) as { version: string };
    const content = readFileSync(changelogPath, "utf-8");

    expect(content).toContain("# Changelog");
    expect(content).toContain(`## [${pkg.version}]`);
    expect(content).toContain("Keep a Changelog");
  });

  it("includes release sections and covers all initial merged PRs (#1 through #14)", () => {
    const content = readFileSync(changelogPath, "utf-8");
    expect(content).toContain("### Added");
    expect(content).toContain("### Fixed");
    expect(content).toContain("### Documentation & Licensing");

    for (let pr = 1; pr <= 14; pr++) {
      expect(content).toContain(`PR #${pr}`);
    }
  });
});
