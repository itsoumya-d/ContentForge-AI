import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "vite";

function hasSurfaceKaryaModule() {
  try {
    const env = { ...process.env };
    if (process.env.SURFACE_KARYA_PYTHONPATH) {
      env.PYTHONPATH = process.env.SURFACE_KARYA_PYTHONPATH;
    }
    execFileSync("python3", ["-c", "import surface_karya"], {
      stdio: "ignore",
      env,
      timeout: 5000,
    });
    return true;
  } catch {
    return false;
  }
}

function localContractRunner(envelope) {
  const validComponents = new Set([
    "button",
    "card",
    "form",
    "modal",
    "table",
    "input",
    "chart",
  ]);
  const hasEnvelope =
    Boolean(envelope.surface_id) &&
    Boolean(envelope.component_type) &&
    typeof envelope.props === "object" &&
    envelope.props !== null &&
    Boolean(envelope.status);
  const titleValid =
    typeof envelope.title === "string" &&
    envelope.title.trim().length > 0 &&
    !/[\u0000-\u001f]/.test(envelope.title);
  const typeValid = validComponents.has(envelope.component_type);
  const confValid =
    typeof envelope.confidence_score === "number" &&
    envelope.confidence_score >= 0 &&
    envelope.confidence_score <= 1;
  const propsSafe =
    !Object.prototype.hasOwnProperty.call(envelope.props, "constructor") &&
    !Object.prototype.hasOwnProperty.call(envelope.props, "prototype");

  const score =
    (hasEnvelope ? 20 : 0) +
    (titleValid ? 20 : 0) +
    (typeValid ? 20 : 0) +
    (confValid ? 20 : 0) +
    (propsSafe ? 20 : 0);
  const passed =
    score >= 80 && envelope.status === "ready" && envelope.confidence_score >= 0.6;
  return {
    exitCode: passed ? 0 : 1,
    stdout: JSON.stringify({ score, threshold: 80, passed }),
  };
}

async function main() {
  const fixturePath = resolve(
    process.cwd(),
    "integrations/surface-karya/fixtures/content-cards.json"
  );
  const raw = JSON.parse(readFileSync(fixturePath, "utf-8"));
  const server = await createServer({
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true },
    appType: "custom",
    resolve: { alias: { "@": resolve(process.cwd(), "src") } },
  });

  try {
    const { evaluateContentSurfaceBatch, runSurfaceKaryaPythonCli } =
      await server.ssrLoadModule("/integrations/surface-karya/adapter.ts");
    const live = hasSurfaceKaryaModule();
    const runner = live
      ? (env) => runSurfaceKaryaPythonCli(env)
      : localContractRunner;
    const report = evaluateContentSurfaceBatch(raw.items, runner);
    console.log(
      JSON.stringify(
        {
          cliMode: live ? "surface_karya_cli" : "contract_runner",
          totalItems: report.totalItems,
          approvedCount: report.approvedCount,
          heldCount: report.heldCount,
          failedCount: report.failedCount,
          outcomes: report.results.map((r) => ({
            surfaceId: r.surfaceId,
            outcome: r.outcome,
            contentScore: r.contentScore,
            surfaceScore: r.surfaceScore,
          })),
        },
        null,
        2
      )
    );
  } finally {
    await server.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
