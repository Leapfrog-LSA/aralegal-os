import { execFile } from "child_process";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { pathToFileURL } from "url";
import { promisify } from "util";
import JSZip from "jszip";
import { safeSpawnEnv } from "./safeSpawn";
import { probeLibreOffice } from "./libreofficeStatus";

/**
 * Some older Windows/Word archives store .docx entries with backslash
 * separators (e.g. `word\document.xml`). Mammoth and LibreOffice both look
 * up entries by exact string and miss those files, producing empty output
 * or conversion failures. Rewrite any such entries to the canonical
 * forward-slash form before handing the buffer off.
 */
export async function normalizeDocxZipPaths(buffer: Buffer): Promise<Buffer> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    return buffer;
  }
  const renames: [string, string][] = [];
  zip.forEach((relativePath) => {
    if (relativePath.includes("\\")) {
      renames.push([relativePath, relativePath.replace(/\\/g, "/")]);
    }
  });
  if (renames.length === 0) return buffer;
  for (const [oldPath, newPath] of renames) {
    const entry = zip.file(oldPath);
    if (!entry) continue;
    const content = await entry.async("nodebuffer");
    zip.remove(oldPath);
    zip.file(newPath, content);
  }
  return zip.generateAsync({ type: "nodebuffer" });
}

// One conversion at a time: each one starts a LibreOffice process.
let convertChain: Promise<unknown> = Promise.resolve();

// Hard caps for LibreOffice conversion. A pathological DOCX can hang
// soffice indefinitely or produce a runaway PDF; these limit blast radius.
const CONVERT_TIMEOUT_MS = 120_000;
const CONVERT_MAX_OUTPUT_BYTES = 200 * 1024 * 1024;

// Creating a LibreOffice profile takes many seconds, so it is kept.
const PROFILE_DIR = path.join(os.tmpdir(), "aralegal-soffice-profile");

/**
 * Convert a DOCX/DOC buffer to PDF using LibreOffice.
 * Throws if LibreOffice is missing, fails, runs longer than
 * CONVERT_TIMEOUT_MS, or produces more than CONVERT_MAX_OUTPUT_BYTES.
 */
export async function docxToPdf(buffer: Buffer): Promise<Buffer> {
  const run = async () => {
    const soffice = await probeLibreOffice();
    if (!soffice.available) throw new Error("LibreOffice is not available");
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "aralegal-convert-"));
    try {
      const source = path.join(dir, "source");
      const output = path.join(dir, "source.pdf");
      await fs.writeFile(source, await normalizeDocxZipPaths(buffer));
      await promisify(execFile)(
        soffice.path ?? "soffice",
        [
          `-env:UserInstallation=${pathToFileURL(PROFILE_DIR)}`,
          "--headless",
          "--convert-to",
          "pdf",
          "--outdir",
          dir,
          source,
        ],
        {
          timeout: CONVERT_TIMEOUT_MS,
          windowsHide: true,
          // Keeps JWT_SECRET and the provider API keys from the child.
          env: safeSpawnEnv(),
        },
      );
      const { size } = await fs.stat(output);
      if (size > CONVERT_MAX_OUTPUT_BYTES) {
        throw new Error(
          `LibreOffice conversion produced ${size} bytes; max is ${CONVERT_MAX_OUTPUT_BYTES}`,
        );
      }
      return await fs.readFile(output);
    } finally {
      // Windows may still hold a file of the closing process.
      await fs
        .rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
        .catch(() => undefined);
    }
  };
  const next = convertChain.then(run, run);
  convertChain = next.catch(() => undefined);
  return next;
}

export function convertedPdfKey(userId: string, docId: string): string {
  return `converted-pdfs/${userId}/${docId}.pdf`;
}
