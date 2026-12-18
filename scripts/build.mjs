// Reproducible build: minified ES modules plus a deployable tree in build/.
// The source web/ folder stays untouched so `python web/server.py` still works.
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { transform } from "esbuild";

const ROOT = process.cwd();
const WEB = path.join(ROOT, "web");
const OUT = path.join(ROOT, "build");
const OUT_WEB = path.join(OUT, "web");
const MAX_JS_BYTES = 1_600_000;
const MAX_TOTAL_BYTES = 60_000_000;

async function totalSize(directory) {
  let total = 0;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    total += entry.isDirectory() ? await totalSize(target) : (await readFile(target)).length;
  }
  return total;
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT_WEB, { recursive: true });

const entries = await readdir(WEB, { withFileTypes: true });
const jsSizes = [];
for (const entry of entries) {
  const source = path.join(WEB, entry.name);
  if (entry.isFile() && entry.name.endsWith(".js")) {
    const code = await readFile(source, "utf8");
    const result = await transform(code, {
      loader: "js",
      format: "esm",
      target: "es2022",
      minify: true,
      legalComments: "none",
    });
    await writeFile(path.join(OUT_WEB, entry.name), result.code);
    jsSizes.push([entry.name, result.code.length]);
  } else {
    await cp(source, path.join(OUT_WEB, entry.name), { recursive: true });
  }
}

// The app reads galleries from ../assets and the hand model from ../models.
for (const folder of ["assets", "models"]) {
  await cp(path.join(ROOT, folder), path.join(OUT, folder), { recursive: true });
}

const html = await readFile(path.join(OUT_WEB, "index.html"), "utf8");
if (!html.includes('src="./app.js"')) throw new Error("Built index.html is missing the app entry point.");
if (/cdn\.jsdelivr|storage\.googleapis/i.test(html)) throw new Error("Built shell references a CDN.");

const oversized = jsSizes.filter(([, size]) => size > MAX_JS_BYTES);
if (oversized.length) {
  throw new Error(`JS size budget exceeded: ${oversized.map(([name, size]) => `${name} ${size}`).join(", ")}`);
}
const total = await totalSize(OUT);
if (total > MAX_TOTAL_BYTES) throw new Error(`Total build size ${total} exceeds budget ${MAX_TOTAL_BYTES}.`);

console.log(`Build ready: build/ (${jsSizes.length} minified modules, ${(total / 1024 / 1024).toFixed(1)} MB total)`);
for (const [name, size] of jsSizes) console.log(`  ${name.padEnd(24)} ${(size / 1024).toFixed(1)} KB`);
