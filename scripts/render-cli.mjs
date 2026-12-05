#!/usr/bin/env node
/**
 * Official headless CLI for Cube 3D Text.
 *
 * Examples:
 *   node scripts/render-cli.mjs --spec title.json --out title.png
 *   node scripts/render-cli.mjs --jobs jobs.json --materials-dir ./materials --json
 *
 * Job file format (JSON array):
 *   [{ "out": "out/title.png", "spec": { "version": 1, "lines": [...] } }]
 */

import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

function expandHome(p) {
  if (!p) return p;
  return p.startsWith("~/") ? path.join(os.homedir(), p.slice(2)) : p;
}

function parseArgs(argv) {
  const args = { json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") {
      args.help = true;
    } else if (a === "--json") {
      args.json = true;
    } else if (a.startsWith("--")) {
      const key = a.slice(2);
      const val = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
      args[key] = val;
    }
  }
  return args;
}

function printHelp() {
  console.log(`Usage:
  cube-3d-text-render --spec <spec.json|-> --out <output.png> [options]
  cube-3d-text-render --jobs <jobs.json> [options]

Options:
  --spec <path|->         Single TitleRenderSpec JSON file (or "-" for stdin)
  --out <path>            Output PNG path (required with --spec)
  --jobs <path>           Batch JSON array of { "out": "...", "spec": { ... } }
  --materials-dir <dir>   Directory of <id>.json custom material files injected into spec.materials
  --dist <dir>            Path to built dist/ directory (defaults to <repo>/dist)
  --chrome <path>         Explicit Chromium/Chrome/Edge executable path (or CHROME_PATH env)
  --json                  Print structured JSON result to stdout
  -h, --help              Show this help message
`);
}

function detectBrowserExecutable(explicitPath) {
  const candidates = [
    explicitPath ? expandHome(explicitPath) : null,
    process.env.CHROME_PATH ? expandHome(process.env.CHROME_PATH) : null,
  ];
  if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    );
  } else if (process.platform === "win32") {
    const programFiles = process.env["ProgramFiles"] || "C:\\Program Files";
    const programFilesX86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
    const localAppData = process.env.LOCALAPPDATA || "";
    candidates.push(
      path.join(programFiles, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"),
      localAppData ? path.join(localAppData, "Google", "Chrome", "Application", "chrome.exe") : null,
      path.join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
      path.join(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe"),
    );
  } else {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/microsoft-edge",
    );
  }
  return candidates.filter(Boolean).find((p) => fs.existsSync(p));
}

function startStaticServer(rootDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || "/").split("?")[0];
      let filePath = path.join(rootDir, reqPath === "/" ? "index.html" : reqPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(rootDir, "index.html");
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function readStdinText() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function loadMaterialsDir(dirPath) {
  const resolved = path.resolve(expandHome(dirPath));
  if (!fs.existsSync(resolved)) {
    throw new Error(`Materials directory not found: ${resolved}`);
  }
  const map = {};
  for (const entry of fs.readdirSync(resolved)) {
    if (!entry.endsWith(".json")) continue;
    const id = entry.slice(0, -5);
    map[id] = JSON.parse(fs.readFileSync(path.join(resolved, entry), "utf8"));
  }
  return map;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const distDir = path.resolve(expandHome(args.dist || path.join(REPO_ROOT, "dist")));
  if (!fs.existsSync(path.join(distDir, "index.html"))) {
    throw new Error(
      `Built dist/ not found at ${distDir}. Run "yarn build" inside ${REPO_ROOT} first.`,
    );
  }

  let jobs = [];
  let baseDir = process.cwd();
  if (args.jobs) {
    const jobsPath = path.resolve(expandHome(args.jobs));
    if (!fs.existsSync(jobsPath)) throw new Error(`Jobs file not found: ${jobsPath}`);
    jobs = JSON.parse(fs.readFileSync(jobsPath, "utf8"));
    if (!Array.isArray(jobs) || jobs.length === 0) {
      throw new Error("--jobs must point to a non-empty JSON array");
    }
    baseDir = path.dirname(jobsPath);
  } else if (args.spec) {
    if (!args.out) throw new Error("--out <output.png> is required when using --spec");
    const raw = args.spec === "-"
      ? await readStdinText()
      : fs.readFileSync(path.resolve(expandHome(args.spec)), "utf8");
    jobs = [{ out: expandHome(args.out), spec: JSON.parse(raw) }];
  } else {
    printHelp();
    process.exitCode = 1;
    return;
  }

  const dirMaterials = args["materials-dir"] ? loadMaterialsDir(args["materials-dir"]) : {};

  const manifestPath = path.join(REPO_ROOT, "cube-static-assets.json");
  const fontMap = new Map();
  let manifestBaseUrl = null;
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    manifestBaseUrl = manifest.baseUrl;
    for (const [source, record] of Object.entries(manifest.files || {})) {
      const url = `${manifest.baseUrl}/${record.object}`;
      const rel = source.startsWith("/font/") ? source.slice("/font/".length) : path.basename(source);
      const localInDist = path.join(distDir, "font", rel);
      const localInStatic = path.join(REPO_ROOT, ".static-assets", "font", rel);
      fontMap.set(url, fs.existsSync(localInDist) ? localInDist : localInStatic);
    }
  }

  const { server, port } = await startStaticServer(distDir);
  const executablePath = detectBrowserExecutable(args.chrome);

  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  const outputs = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    if (manifestBaseUrl) {
      await page.route(`${manifestBaseUrl}/**`, async (route) => {
        const localPath = fontMap.get(route.request().url());
        if (localPath && fs.existsSync(localPath)) {
          await route.fulfill({
            contentType: "application/json",
            headers: { "Access-Control-Allow-Origin": "*" },
            body: await fsp.readFile(localPath),
          });
        } else {
          await route.continue();
        }
      });
    }

    await page.goto(`http://127.0.0.1:${port}/?mode=render`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => Boolean(window.cube3DText), { timeout: 20000 });

    for (const job of jobs) {
      const outPath = path.isAbsolute(job.out) ? job.out : path.resolve(baseDir, job.out);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      const mergedSpec = Object.keys(dirMaterials).length > 0
        ? { ...job.spec, materials: { ...dirMaterials, ...(job.spec.materials || {}) } }
        : job.spec;
      const res = await page.evaluate(
        (spec) => window.cube3DText.renderTitle(spec, { triggerDownload: false, returnBase64: true }),
        mergedSpec,
      );
      if (!res.pngBase64) {
        throw new Error(`Render succeeded but pngBase64 was missing for ${outPath}`);
      }
      await fsp.writeFile(outPath, Buffer.from(res.pngBase64, "base64"));
      outputs.push({ out: outPath, width: res.width, height: res.height });
      if (!args.json) {
        console.log(`Rendered: ${outPath} (${res.width}x${res.height})`);
      }
    }
  } finally {
    await browser.close();
    server.close();
  }

  if (args.json) {
    console.log(JSON.stringify({ ok: true, outputs }));
  }
}

main().catch((err) => {
  if (process.argv.includes("--json")) {
    console.error(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
  } else {
    console.error(err);
  }
  process.exit(1);
});
