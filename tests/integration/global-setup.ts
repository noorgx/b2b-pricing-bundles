// Migrates the test database and starts the Admin API simulator once per run.
import { execSync, spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";

export const SIM_PORT = 4402;
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://app:app_local_only@127.0.0.1:55440/pricing_test";
let sim: ChildProcess | undefined;

export async function setup() {
  const root = join(__dirname, "..", "..");
  execSync("npx prisma migrate deploy", {
    cwd: root,
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
  });
  sim = spawn(process.execPath, [join(root, "sim", "server.mjs")], {
    env: { ...process.env, PORT: String(SIM_PORT) },
    stdio: "ignore",
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${SIM_PORT}/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("simulator did not start");
}

export async function teardown() {
  sim?.kill();
}
