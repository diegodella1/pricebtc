import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { BidError } from "./domain.js";

const MAX_CONCURRENT_NORMALIZERS = 2;
let activeNormalizers = 0;
const queue: Array<() => void> = [];

function acquireSlot(): Promise<void> {
  if (activeNormalizers < MAX_CONCURRENT_NORMALIZERS) {
    activeNormalizers += 1;
    return Promise.resolve();
  }
  return new Promise((resolveSlot) => {
    queue.push(() => {
      activeNormalizers += 1;
      resolveSlot();
    });
  });
}

function releaseSlot(): void {
  activeNormalizers = Math.max(0, activeNormalizers - 1);
  const next = queue.shift();
  if (next) next();
}

export async function normalizeLogo(
  buffer: Buffer,
): Promise<{ data: Buffer; width: number; height: number }> {
  await acquireSlot();
  try {
    return await new Promise((done, reject) => {
      const child = execFile(
        globalThis.process.execPath,
        ["--max-old-space-size=96", resolve("scripts/normalize-logo.mjs")],
        { timeout: 5000, maxBuffer: 3 * 1024 * 1024 },
        (error, stdout) => {
          if (error) {
            reject(
              new BidError(
                "INVALID_ASSET",
                "Use a still PNG, JPEG or WebP, at most 2 MiB and 4 megapixels.",
              ),
            );
            return;
          }
          try {
            const result = JSON.parse(stdout);
            done({
              data: Buffer.from(result.data, "base64"),
              width: result.width,
              height: result.height,
            });
          } catch {
            reject(
              new BidError("INVALID_ASSET", "The image could not be processed."),
            );
          }
        },
      );
      child.stdin?.on("error", () => undefined);
      child.stdin?.end(buffer);
    });
  } finally {
    releaseSlot();
  }
}
