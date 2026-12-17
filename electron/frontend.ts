import { ChildProcess, spawn } from "child_process";
import { frontendServerEntry } from "./paths";
// (log redaction is configured by backend.ts at session start; the frontend
//  child inherits the same redactor via the shared logging module.)

const FRONTEND_PORT = 3000;

// The packaged server listens on 127.0.0.1. Load that address, not
// "localhost": Windows may resolve it to ::1, where another program can be.
export const FRONTEND_URL =
  process.env.NODE_ENV === "development"
    ? `http://localhost:${FRONTEND_PORT}`
    : `http://127.0.0.1:${FRONTEND_PORT}`;

// Set when our own server says it is listening: an answer on the port alone
// could come from another program.
let announced = false;

let frontendProc: ChildProcess | null = null;

export function spawnFrontend(): void {
  if (process.env.NODE_ENV === "development") return; // dev runs `next dev` externally
  if (frontendProc !== null) return;
  announced = false;

  const entry = frontendServerEntry();
  if (!entry) {
    console.error(
      "[frontend] could not locate server.js inside frontend/.next/standalone/. " +
        "Was `npm run build:frontend` (which runs scripts/stage-frontend.js) executed before packaging?",
    );
    return;
  }

  console.log(
    `[frontend] spawning: ${process.execPath} ${entry.serverJs} (cwd=${entry.serverDir})`,
  );
  frontendProc = spawn(process.execPath, [entry.serverJs], {
    cwd: entry.serverDir,
    env: {
      ...process.env,
      PORT: String(FRONTEND_PORT),
      HOSTNAME: "127.0.0.1",
      NODE_ENV: "production",
      // process.execPath is AraLegal OS.exe in a packaged app — this env makes it
      // act as a Node interpreter for the standalone server.js.
      ELECTRON_RUN_AS_NODE: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  frontendProc.on("error", (err) => {
    console.error(`[frontend] spawn error:`, err);
  });
  frontendProc.stdout?.on("data", (b: Buffer) => {
    const s = b.toString();
    if (s.includes("Ready")) announced = true;
    process.stdout.write(`[frontend] ${s}`);
    console.log(`[frontend.stdout] ${s.replace(/\n+$/, "")}`);
  });
  frontendProc.stderr?.on("data", (b: Buffer) => {
    const s = b.toString();
    process.stderr.write(`[frontend] ${s}`);
    console.error(`[frontend.stderr] ${s.replace(/\n+$/, "")}`);
  });
  frontendProc.on("exit", (code, signal) => {
    console.log(`[frontend] exited code=${code} signal=${signal}`);
    frontendProc = null;
  });
}

export function isFrontendRunning(): boolean {
  return frontendProc !== null;
}

export function stopFrontend(): void {
  if (frontendProc && !frontendProc.killed) frontendProc.kill();
  frontendProc = null;
}

export async function waitForFrontend(timeoutMs = 30_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  const external = process.env.NODE_ENV === "development";
  while (Date.now() < deadline) {
    if (!external && !isFrontendRunning()) return false;
    try {
      if (!external && !announced) throw new Error("not listening yet");
      const resp = await fetch(FRONTEND_URL, { signal: AbortSignal.timeout(1000) });
      if (resp.ok || resp.status < 500) return true;
    } catch {
      // not ready yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

export function getFrontendPort(): number {
  return FRONTEND_PORT;
}
