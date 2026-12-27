import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "purana-parcha-tests-"));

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
      "ES2020",
      "--esModuleInterop",
      "--strict",
      "--skipLibCheck",
      "--outDir",
      outDir,
      "--rootDir",
      repoRoot,
      path.join(repoRoot, "tests", "regression.test.ts"),
    ],
    { cwd: repoRoot, stdio: "inherit" },
  );

  if (compile.status !== 0) {
    process.exit(compile.status ?? 1);
  }

  const testFile = path.join(outDir, "tests", "regression.test.js");
  const run = spawnSync(process.execPath, ["--test", testFile], {
    cwd: repoRoot,
    stdio: "inherit",
  });
  process.exit(run.status ?? 1);
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
