import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildSurfaceEnvelope,
  evaluateContentSurfaceBatch,
  SurfaceKaryaBridgeError,
  SurfaceKaryaCliRunner,
  verifySurfaceWithCli,
  type ContentSurfaceInput,
  type SurfaceEnvelope,
} from "../integrations/surface-karya/adapter";

function makeStubRunner(): SurfaceKaryaCliRunner {
  return (envelope: SurfaceEnvelope) => {
    const scoreChecks = [
      envelope.surface_id.length > 0 && envelope.status.length > 0 ? 20 : 0,
      envelope.title.length > 0 && !/[\u0000-\u001f]/.test(envelope.title) ? 20 : 0,
      ["button", "card", "form", "modal", "table", "input", "chart"].includes(
        envelope.component_type
      )
        ? 20
        : 0,
      envelope.confidence_score >= 0 && envelope.confidence_score <= 1 ? 20 : 0,
      !Object.prototype.hasOwnProperty.call(envelope.props, "constructor") &&
      !Object.prototype.hasOwnProperty.call(envelope.props, "prototype")
        ? 20
        : 0,
    ];
    const score = scoreChecks.reduce((a, b) => a + b, 0);
    return {
      exitCode: score >= 80 && envelope.status === "ready" && envelope.confidence_score >= 0.6 ? 0 : 1,
      stdout: JSON.stringify({
        score,
        threshold: 80,
        passed: score >= 80 && envelope.status === "ready" && envelope.confidence_score >= 0.6,
        checks: [],
      }),
    };
  };
}

describe("surface-karya integration bridge", () => {
  const validItem: ContentSurfaceInput = {
    surfaceId: "card-1",
    componentType: "card",
    title: "Release Summary",
    confidenceScore: 0.92,
    content: {
      linkedin: "Shipped deterministic audit trail.",
    },
    props: { channel: "linkedin" },
  };

  it("1. normal case: maps ContentForge-AI verified output into surface-karya envelope and passes", () => {
    const envelope = buildSurfaceEnvelope(validItem);
    expect(envelope).toEqual({
      surface_id: "card-1",
      component_type: "card",
      status: "ready",
      title: "Release Summary",
      confidence_score: 0.92,
      props: {
        channel: "linkedin",
        contentforge_score: 100,
        contentforge_passed: true,
      },
    });

    const verdict = verifySurfaceWithCli(envelope, makeStubRunner());
    expect(verdict.passed).toBe(true);
    expect(verdict.score).toBe(100);
  });

  it("2. empty input: rejects blank surfaceId, blank title, or empty batch", () => {
    expect(() =>
      buildSurfaceEnvelope({ ...validItem, surfaceId: "   " })
    ).toThrowError(SurfaceKaryaBridgeError);
    expect(() =>
      buildSurfaceEnvelope({ ...validItem, title: "" })
    ).toThrowError(/EMPTY_INPUT/);
    expect(() => evaluateContentSurfaceBatch([], makeStubRunner())).toThrowError(
      /EMPTY_INPUT/
    );
  });

  it("3. malformed input: rejects unknown componentType, non-finite score, or non-object props", () => {
    expect(() =>
      buildSurfaceEnvelope({
        ...validItem,
        componentType: "banner" as unknown as ContentSurfaceInput["componentType"],
      })
    ).toThrowError(/MALFORMED_INPUT/);
    expect(() =>
      buildSurfaceEnvelope({ ...validItem, confidenceScore: Number.NaN })
    ).toThrowError(/MALFORMED_INPUT/);
    expect(() =>
      buildSurfaceEnvelope({
        ...validItem,
        props: null as unknown as Record<string, unknown>,
      })
    ).toThrowError(/MALFORMED_INPUT/);
  });

  it("4. boundary value: accepts confidenceScore 0.0 and 1.0, rejects -0.001 and 1.001", () => {
    expect(buildSurfaceEnvelope({ ...validItem, confidenceScore: 0 }).confidence_score).toBe(0);
    expect(buildSurfaceEnvelope({ ...validItem, confidenceScore: 1 }).confidence_score).toBe(1);
    expect(() =>
      buildSurfaceEnvelope({ ...validItem, confidenceScore: -0.001 })
    ).toThrowError(/MALFORMED_INPUT/);
    expect(() =>
      buildSurfaceEnvelope({ ...validItem, confidenceScore: 1.001 })
    ).toThrowError(/MALFORMED_INPUT/);
  });

  it("5. dependency failure: surfaces non-1 CLI crash and invalid JSON with remediation hint", () => {
    const envelope = buildSurfaceEnvelope(validItem);
    const crashingRunner: SurfaceKaryaCliRunner = () => ({
      exitCode: 127,
      stdout: "No module named surface_karya",
    });
    expect(() => verifySurfaceWithCli(envelope, crashingRunner)).toThrowError(
      /CLI_FAILURE/
    );

    const badJsonRunner: SurfaceKaryaCliRunner = () => ({
      exitCode: 0,
      stdout: "{broken",
    });
    expect(() => verifySurfaceWithCli(envelope, badJsonRunner)).toThrowError(
      /CLI_FAILURE/
    );
  });

  it("6. integration & conservation: strips unsafe props, respects blocked factualDiscrepancy, and runs example CLI", () => {
    const fixturePath = resolve(
      process.cwd(),
      "integrations/surface-karya/fixtures/content-cards.json"
    );
    const raw = JSON.parse(readFileSync(fixturePath, "utf-8")) as {
      items: ContentSurfaceInput[];
    };
    const report = evaluateContentSurfaceBatch(raw.items, makeStubRunner());

    expect(report.totalItems).toBe(raw.items.length);
    expect(report.approvedCount + report.heldCount + report.failedCount).toBe(
      report.totalItems
    );
    expect(report.approvedCount).toBe(2);
    expect(report.heldCount).toBe(1);
    expect(report.failedCount).toBe(1);
    const sanitized = report.results.find((r) => r.surfaceId === "card-polluted-02");
    expect(sanitized?.envelope.title).toBe("Ops Status Update");
    expect(Object.prototype.hasOwnProperty.call(sanitized?.envelope.props ?? {}, "constructor")).toBe(
      false
    );

    const out = execFileSync(
      process.execPath,
      [resolve(process.cwd(), "integrations/surface-karya/example.mjs")],
      { encoding: "utf-8" }
    );
    const parsed = JSON.parse(out) as {
      totalItems: number;
      approvedCount: number;
      heldCount: number;
      failedCount: number;
    };
    expect(parsed.totalItems).toBe(4);
    expect(parsed.approvedCount + parsed.heldCount + parsed.failedCount).toBe(4);
  });
});
