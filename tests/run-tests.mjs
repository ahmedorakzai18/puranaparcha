import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "purana-parcha-tests-"));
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
      path.join(repoRoot, "tests", "regression.test.ts"),
      path.join(repoRoot, "tests", "seo-policy.test.ts"),
      path.join(repoRoot, "tests", "step4b.test.ts"),
      path.join(repoRoot, "tests", "step4b1.test.ts"),
      path.join(repoRoot, "tests", "step4b2.test.ts"),
      path.join(repoRoot, "tests", "step4b3.test.ts"),
      path.join(repoRoot, "tests", "step5a1.test.ts"),
      path.join(repoRoot, "tests", "step5a2.test.ts"),
      path.join(repoRoot, "tests", "step5a21.test.ts"),
      path.join(repoRoot, "tests", "step5a3.test.ts"),
      path.join(repoRoot, "tests", "step5a4.test.ts"),
      path.join(repoRoot, "tests", "step5a42.test.ts"),
      path.join(repoRoot, "tests", "step5a5.test.ts"),
      path.join(repoRoot, "tests", "step5b0.test.ts"),
      path.join(repoRoot, "tests", "step5b3.test.ts"),
    ],
    { cwd: repoRoot, stdio: "inherit" },
  );

  if (compile.status !== 0) {
    exitCode = compile.status ?? 1;
  } else {
    const testFiles = [
      path.join(outDir, "tests", "regression.test.js"),
      path.join(outDir, "tests", "seo-policy.test.js"),
      path.join(outDir, "tests", "step4b.test.js"),
      path.join(outDir, "tests", "step4b1.test.js"),
      path.join(outDir, "tests", "step4b2.test.js"),
      path.join(outDir, "tests", "step4b3.test.js"),
      path.join(outDir, "tests", "step5a1.test.js"),
      path.join(outDir, "tests", "step5a2.test.js"),
      path.join(outDir, "tests", "step5a21.test.js"),
      path.join(outDir, "tests", "step5a3.test.js"),
      path.join(outDir, "tests", "step5a4.test.js"),
      path.join(outDir, "tests", "step5a42.test.js"),
      path.join(outDir, "tests", "step5a5.test.js"),
      path.join(outDir, "tests", "step5b0.test.js"),
      path.join(outDir, "tests", "step5b3.test.js"),
    ];
    const nodeModulesPath = path.join(repoRoot, "node_modules");
    const run = spawnSync(process.execPath, ["--test", ...testFiles], {
      cwd: repoRoot,
      env: {
        ...process.env,
        NODE_PATH: process.env.NODE_PATH
          ? `${nodeModulesPath}${path.delimiter}${process.env.NODE_PATH}`
          : nodeModulesPath,
      },
      stdio: "inherit",
    });
    exitCode = run.status ?? 1;
  }
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}

process.exitCode = exitCode;
