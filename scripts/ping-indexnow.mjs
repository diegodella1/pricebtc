import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const INDEXNOW_KEY = "7b4e9c2a1f8d6035e2a4b9c7d1f0e8a3";
const HOST = "priceb.tc";
const ORIGIN = `https://${HOST}`;
const KEY_LOCATION = `${ORIGIN}/${INDEXNOW_KEY}.txt`;

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const seoPages = JSON.parse(await readFile(join(root, "src/shared/seo-pages.json"), "utf8"));
const urlList = seoPages.indexable.map((path) => `${ORIGIN}${path}`);

const res = await fetch("https://api.indexnow.org/IndexNow", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify({
    host: HOST,
    key: INDEXNOW_KEY,
    keyLocation: KEY_LOCATION,
    urlList,
  }),
  signal: AbortSignal.timeout(15_000),
});

const body = await res.text().catch(() => "");
if (!res.ok) {
  console.error(`IndexNow submission failed: HTTP ${res.status} ${body}`);
  process.exit(1);
}
console.log(`IndexNow OK (HTTP ${res.status}): submitted ${urlList.length} URLs for ${HOST}`);
