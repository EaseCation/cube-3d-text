import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Cube3DTextAPI, TitleRenderSpec } from "../src/utils/titleRender";

type RenderWindow = Window & { cube3DText: Cube3DTextAPI };

const manifest = JSON.parse(readFileSync(new URL("../cube-static-assets.json", import.meta.url), "utf8")) as {
  baseUrl: string;
  files: Record<string, { object: string }>;
};

const fontPaths = new Map(Object.entries(manifest.files).map(([source, record]) => [
  `${manifest.baseUrl}/${record.object}`,
  resolve(".static-assets/font", source.slice("/font/".length)),
]));

test.beforeEach(async ({ page }) => {
  await page.route(`${manifest.baseUrl}/objects/*.json`, async (route) => {
    const path = fontPaths.get(route.request().url());
    if (!path) throw new Error(`Unknown font asset: ${route.request().url()}`);
    await route.fulfill({
      contentType: "application/json",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: await readFile(path),
    });
  });
});

test("renders preset titles in three languages without changing saved work", async ({ page }, testInfo) => {
  const savedWorkspace = JSON.stringify({ version: 1, data: { fontId: "Minecraft Ten", texts: [] } });
  await page.addInitScript((saved) => localStorage.setItem("workspace", saved), savedWorkspace);
  await page.goto("/?mode=render");
  await page.waitForFunction(() => !!(window as RenderWindow).cube3DText);
  await expect(page.getByText(/Restore to the last scene|恢复到上次的场景|前回のシーンに戻りますか/)).toHaveCount(0);

  const capabilities = await page.evaluate(() => (window as RenderWindow).cube3DText.getCapabilities());
  expect(capabilities.materialPresets.find((preset) => preset.id === "grass")?.kind).toBe("texture");
  expect(capabilities.materialPresets.find((preset) => preset.id === "gradient_blue")?.colors.length).toBeGreaterThan(0);

  const lines = [
    { text: "我的世界", presetId: "grass", fontId: "Fusion Pixel 10px" },
    { text: "BEDROCK", presetId: "gradient_purple", fontId: "Minecraft Ten" },
    { text: "マインクラフト", presetId: "snow", fontId: "Fusion Pixel 10px" },
  ];
  for (const [index, line] of lines.entries()) {
    const spec: TitleRenderSpec = { version: 1, width: 800, height: 400, lines: [line] };
    const [download, result] = await Promise.all([
      page.waitForEvent("download"),
      page.evaluate((input) => (window as RenderWindow).cube3DText.renderTitle(input), spec),
    ]);
    expect(download.suggestedFilename()).toBe("cube-3d-text.png");
    expect(result.width).toBe(800);
    if (index === 0) await download.saveAs(testInfo.outputPath("title-grass.png"));
    const pixels = await page.evaluate(async (url) => {
      const blob = await fetch(url).then((response) => response.blob());
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let opaque = 0;
      let transparent = 0;
      let minX = canvas.width;
      let minY = canvas.height;
      let maxX = 0;
      let maxY = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] > 0) {
          opaque++;
          const pixel = (i - 3) / 4;
          const x = pixel % canvas.width;
          const y = Math.floor(pixel / canvas.width);
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
        } else transparent++;
      }
      return { width: bitmap.width, height: bitmap.height, bytes: blob.size, opaque, transparent, minX, minY, maxX, maxY };
    }, result.downloadUrl);
    expect(pixels).toMatchObject({ width: 800, height: 400 });
    expect(pixels.bytes).toBeGreaterThan(1000);
    expect(pixels.opaque, `render ${index} should contain text`).toBeGreaterThan(100);
    expect(pixels.transparent).toBeGreaterThan(100);
    expect(pixels.minX).toBeGreaterThan(30);
    expect(pixels.maxX).toBeLessThan(770);
    expect(pixels.minY).toBeGreaterThan(20);
    expect(pixels.maxY).toBeLessThan(380);
  }

  expect(await page.evaluate(() => localStorage.getItem("workspace"))).toBe(savedWorkspace);
  await expect(page.evaluate(() => (window as RenderWindow).cube3DText.renderTitle({
    version: 1, lines: [{ text: "Invalid", presetId: "missing" }],
  }))).rejects.toThrow(/presetId/);
});

test("renders inline custom materials with camera override, screenOutline, and base64 return", async ({ page }) => {
  await page.goto("/?mode=render");
  await page.waitForFunction(() => !!(window as RenderWindow).cube3DText);

  const tinyPixelPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const texturedMat = {
    version: 1 as const,
    material: {
      front: { mode: "image" as const, image: tinyPixelPng, repeatX: 1, repeatY: 1, offsetX: 0, offsetY: 0 },
      back: { mode: "color" as const, color: "#7a3b10" },
      up: { mode: "color" as const, color: "#fff2a8" },
      down: { mode: "color" as const, color: "#4d1e0a" },
      left: { mode: "color" as const, color: "#8c3f12" },
      right: { mode: "color" as const, color: "#8c3f12" },
      outline: { mode: "color" as const, color: "#141418" },
    },
  };

  const result = await page.evaluate((mat) => (window as RenderWindow).cube3DText.renderTitle(
    {
      version: 1,
      width: 960,
      height: 420,
      padding: 0.14,
      camera: { fov: 40, elevationDeg: -5, azimuthDeg: 0 },
      screenOutline: { width: 4, color: "#141418" },
      materials: { custom_gold: mat },
      lines: [
        {
          text: "CUSTOM",
          fontId: "Minecraft Ten",
          presetId: "custom_gold",
          outlineWidth: 0,
        },
      ],
    },
    { triggerDownload: false, returnBase64: true },
  ), texturedMat);

  expect(result.width).toBe(960);
  expect(result.height).toBe(420);
  expect(result.pngBase64).toBeTruthy();
  const buf = Buffer.from(result.pngBase64!, "base64");
  expect(buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
  expect(buf.length).toBeGreaterThan(2000);

  // Verify orthographic mode + explicit camera position/target + intuitive pitch/yaw/roll
  const orthoRes = await page.evaluate((mat) => (window as RenderWindow).cube3DText.renderTitle(
    {
      version: 1,
      width: 960,
      height: 420,
      padding: 0.14,
      camera: {
        type: "orthographic",
        position: [0, -10, 60],
        target: [0, 0, 0],
        zoom: 1.0,
      },
      lines: [
        {
          text: "ORTHO",
          fontId: "Minecraft Ten",
          material: mat,
          pitch: 4,
          yaw: -6,
          roll: 0,
          outlineWidth: 0,
        },
      ],
    },
    { triggerDownload: false, returnBase64: true },
  ), texturedMat);
  expect(orthoRes.pngBase64).toBeTruthy();
  expect(Buffer.from(orthoRes.pngBase64!, "base64").length).toBeGreaterThan(1500);
});

test("shows and copies localized skill text without narrow-screen overlap", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  for (const [language, title, copyLabel, phrase] of [
    ["zh_CN", "AI 制作 Skill", "复制 Skill", "PNG 标题图"],
    ["en_US", "AI Creation Skill", "Copy Skill", "PNG titles"],
    ["ja_JP", "AI 制作 Skill", "Skill をコピー", "PNG タイトル"],
  ]) {
    await page.evaluate((lang) => localStorage.setItem("language", lang), language);
    await page.reload();
    await page.getByRole("button", { name: title }).click();
    const dialog = page.getByRole("dialog", { name: title });
    await expect(dialog).toContainText(phrase);
    await dialog.getByRole("button", { name: copyLabel }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain(phrase);
    expect(copied).toContain("gradient_blue");
    await dialog.getByRole("button", { name: "Close" }).click();
  }

  await page.setViewportSize({ width: 320, height: 700 });
  const aiBounds = await page.getByRole("button", { name: "AI 制作 Skill" }).boundingBox();
  const settingsBounds = await page.getByRole("button", { name: /カメラ設定/ }).boundingBox();
  expect(aiBounds).not.toBeNull();
  expect(settingsBounds).not.toBeNull();
  expect(aiBounds!.x).toBeGreaterThan(settingsBounds!.x + settingsBounds!.width);
  await page.getByRole("button", { name: "AI 制作 Skill" }).click();
  const dialogBounds = await page.getByRole("dialog").boundingBox();
  expect(dialogBounds).not.toBeNull();
  expect(dialogBounds!.x).toBeGreaterThanOrEqual(0);
  expect(dialogBounds!.x + dialogBounds!.width).toBeLessThanOrEqual(320);
});
