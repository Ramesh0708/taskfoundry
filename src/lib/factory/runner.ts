import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { SuiteResult, SuiteTest } from "./types";

const invokeCache = new Map<string, unknown>();

type NodeResult = {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
};

function runNode(
  args: string[],
  options: { cwd?: string; timeoutMs: number },
): Promise<NodeResult> {
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn("node", args, {
      cwd: options.cwd,
      env: {
        PATH: process.env.PATH ?? "",
        LANG: "C.UTF-8",
        HOME: options.cwd ?? os.tmpdir(),
        TMPDIR: options.cwd ?? os.tmpdir(),
        NODE_ENV: "test",
      } as NodeJS.ProcessEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, options.timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
      if (stdout.length > 1_000_000) child.kill("SIGKILL");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
      if (stderr.length > 200_000) child.kill("SIGKILL");
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        code,
        stdout,
        stderr,
        timedOut,
        durationMs: Date.now() - started,
      });
    });
  });
}

export async function invokeExport(
  file: string,
  exportName: string,
  args: unknown[],
): Promise<unknown> {
  const key = `${file}\0${exportName}\0${JSON.stringify(args)}`;
  if (invokeCache.has(key)) return invokeCache.get(key);
  const script = `
    import { pathToFileURL } from "node:url";
    const mod = await import(pathToFileURL(${JSON.stringify(file)}).href);
    const fn = mod[${JSON.stringify(exportName)}];
    if (typeof fn !== "function") {
      console.error("Missing export ${exportName}");
      process.exit(2);
    }
    process.stdout.write(JSON.stringify(fn(...${JSON.stringify(args)})));
  `;
  const result = await runNode(["--input-type=module", "-e", script], {
    timeoutMs: 8000,
  });
  if (result.timedOut || result.code !== 0) {
    throw new Error(
      `Could not call ${exportName} in ${path.basename(file)}: ${result.stderr || result.stdout}`,
    );
  }
  const value = JSON.parse(result.stdout) as unknown;
  invokeCache.set(key, value);
  return value;
}

async function copyJavaScript(from: string, workdir: string) {
  async function walk(dir: string) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      if (!entry.name.endsWith(".js")) continue;
      const relative = path.relative(from, full);
      const destination = path.join(workdir, relative);
      await fs.mkdir(path.dirname(destination), { recursive: true });
      await fs.copyFile(full, destination);
    }
  }
  await walk(from);
}

function parseTap(stdout: string): SuiteTest[] {
  const tests: SuiteTest[] = [];
  const lines = stdout.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const passed = line.match(/^ok \d+ - (.+)$/);
    const failed = line.match(/^not ok \d+ - (.+)$/);
    if (!passed && !failed) continue;
    const name = (passed?.[1] ?? failed?.[1] ?? "").trim();
    if (!name || name.startsWith("test/")) continue;
    if (passed) {
      tests.push({ name, status: "pass" });
      continue;
    }
    let error = "";
    for (let look = index + 1; look < Math.min(lines.length, index + 30); look += 1) {
      const candidate = lines[look] ?? "";
      if (/^(not )?ok \d+ - /.test(candidate)) break;
      if (/^\s+error:\s*\|[-+>]?\s*$/.test(candidate)) {
        const block: string[] = [];
        for (let inner = look + 1; inner < lines.length; inner += 1) {
          const row = lines[inner] ?? "";
          if (row.trim() === "") continue;
          if (!/^\s{4}/.test(row)) break;
          block.push(row.trim());
          if (block.join(" ").length > 480) break;
        }
        error = block.join("\n").slice(0, 500);
        break;
      }
      const inline = candidate.match(/^\s+error:\s+(.+)$/);
      if (inline?.[1] && !inline[1].startsWith("|")) {
        error = inline[1].replace(/^['"]|['"]$/g, "").slice(0, 500);
        break;
      }
    }
    tests.push({ name, status: "fail", error });
  }
  return tests;
}

export async function runSuite(options: {
  fixtureRoot: string;
  solutionFilename: string;
  solutionSource: string;
  testSource: string;
}): Promise<SuiteResult> {
  const workdir = await fs.mkdtemp(path.join(os.tmpdir(), "taskfoundry-"));
  try {
    await copyJavaScript(options.fixtureRoot, workdir);
    await fs.mkdir(path.join(workdir, "test"), { recursive: true });
    await fs.writeFile(
      path.join(workdir, "src", options.solutionFilename),
      options.solutionSource,
    );
    await fs.writeFile(path.join(workdir, "test", "task.test.js"), options.testSource);
    await fs.writeFile(
      path.join(workdir, "package.json"),
      JSON.stringify({ type: "module" }),
    );
    const result = await runNode(["--test", "test/task.test.js"], {
      cwd: workdir,
      timeoutMs: 10000,
    });
    const tests = parseTap(result.stdout);
    const passed = tests.filter((item) => item.status === "pass").length;
    const failed = tests.filter((item) => item.status === "fail").length;
    return {
      passed,
      failed,
      exitCode: result.code,
      timedOut: result.timedOut,
      durationMs: result.durationMs,
      tests,
      stderr: result.stderr.slice(0, 2000),
    };
  } finally {
    await fs.rm(workdir, { recursive: true, force: true });
  }
}

export function suiteAccepted(result: SuiteResult): boolean {
  return (
    !result.timedOut &&
    result.exitCode === 0 &&
    result.failed === 0 &&
    result.passed > 0
  );
}

export function suiteRejected(result: SuiteResult): boolean {
  return !result.timedOut && result.failed > 0;
}
