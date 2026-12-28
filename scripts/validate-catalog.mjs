import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "purana-parcha-validate-"));
let exitCode = 1;

try {
  const tscBin = path.join(repoRoot, "node_modules", "typescript", "bin", "tsc");
  const compile = spawnSync(
    process.execPath,
    [
      tscBin,
      "--module",
      "commonjs",
      "--moduleResolution",
      "node",
      "--target",
      "ES2022",
      "--esModuleInterop",
      "--strict",
      "--skipLibCheck",
      "--outDir",
      outDir,
      "--rootDir",
      repoRoot,
      path.join(repoRoot, "src", "data", "papers", "index.ts"),
      path.join(repoRoot, "src", "lib", "catalog-validator.ts"),
    ],
    { cwd: repoRoot, stdio: "inherit" },
  );

  if (compile.status !== 0) {
    exitCode = compile.status ?? 1;
  } else {
    const require = createRequire(import.meta.url);
    const papersMod = require(
      path.join(outDir, "src", "data", "papers", "index.js"),
    );
    const validatorMod = require(
      path.join(outDir, "src", "lib", "catalog-validator.js"),
    );

    const result = validatorMod.validateCatalog(papersMod.REAL_PAPERS, {
      recordsByDepartment: papersMod.REAL_PAPERS_BY_DEPARTMENT,
    });

    if (result.ok) {
      console.log(
        `Catalog validation passed (${result.checkedCount} Real paper record${result.checkedCount === 1 ? "" : "s"} checked, 0 errors).`,
      );
      exitCode = 0;
    } else {
      console.error(
        `Catalog validation failed with ${result.errors.length} error${result.errors.length === 1 ? "" : "s"} across ${result.checkedCount} record${result.checkedCount === 1 ? "" : "s"}:`,
      );
      for (const issue of result.errors) {
        console.error(
          `  [${issue.recordId}] (${issue.rule}) ${issue.field}: ${issue.message}`,
        );
      }
      exitCode = 1;
    }
  }
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}

process.exitCode = exitCode;
