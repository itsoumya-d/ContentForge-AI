import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("Architecture Documentation Verification", () => {
  const archDocPath = join(__dirname, "..", "docs", "ARCHITECTURE.md");

  it("ensures docs/ARCHITECTURE.md exists", () => {
    expect(existsSync(archDocPath)).toBe(true);
  });

  it("contains core architectural components and mermaid diagram", () => {
    const content = readFileSync(archDocPath, "utf-8");
    expect(content).toContain("# ContentForge-AI Architecture");
    expect(content).toContain("## Core Components");
    expect(content).toContain("```mermaid");
    expect(content).toContain("flowchart TD");
  });

  it("documents architectural decisions and load failure modes", () => {
    const content = readFileSync(archDocPath, "utf-8");
    expect(content).toContain("## Key Architectural Decisions");
    expect(content).toContain("## Failure Modes Under Load");
    expect(content).toContain("Chunked Streaming over Polling");
    expect(content).toContain("Provider-Free Test Decoupling");
  });
});
