import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "vite";

function parseArgs(argv) {
  let fixturePath = null;
  let shouldRepair = false;
  let writePath = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--repair") {
      shouldRepair = true;
    } else if (arg === "--write") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("--write requires a target output file path.");
      }
      writePath = next;
      i += 1;
    } else if (arg.startsWith("--")) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!fixturePath) {
      fixturePath = arg;
    } else {
      throw new Error(`Unexpected extra positional argument: ${arg}`);
    }
  }

  if (!fixturePath) {
    throw new Error(
      "Usage: node scripts/verify-fixture.mjs <fixture.json> [--repair] [--write <out.json>]"
    );
  }

  return { fixturePath: resolve(process.cwd(), fixturePath), shouldRepair, writePath };
}

async function main() {
  const { fixturePath, shouldRepair, writePath } = parseArgs(process.argv.slice(2));
  const payload = JSON.parse(readFileSync(fixturePath, "utf-8"));
  const server = await createServer({
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true },
    appType: "custom",
    resolve: { alias: { "@": resolve(process.cwd(), "src") } },
  });

  try {
    const { verifyContent } = await server.ssrLoadModule("/src/lib/verify.ts");
    const { repairContent } = await server.ssrLoadModule("/src/lib/repair.ts");

    const initial = verifyContent(payload);
    const report = { fixture: fixturePath, initial };

    if (shouldRepair) {
      const repaired = repairContent(payload, 3);
      report.repaired = repaired;
      if (writePath) {
        writeFileSync(
          resolve(process.cwd(), writePath),
          `${JSON.stringify(repaired.content, null, 2)}\n`,
          "utf-8"
        );
      }
      console.log(JSON.stringify(report, null, 2));
      process.exitCode = repaired.passed ? 0 : 2;
      return;
    }

    console.log(JSON.stringify(report, null, 2));
    process.exitCode = initial.passed ? 0 : 2;
  } finally {
    await server.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
