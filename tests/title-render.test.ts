import assert from "node:assert/strict";
import test from "node:test";
import { prepareTitle } from "../src/utils/titleRender";
import { MaterialVersion } from "../src/utils/materialSerializer";

const sampleSerializedMaterial = {
  version: MaterialVersion.V1,
  material: {
    front: { mode: "color" as const, color: "#ffd84d" },
    back: { mode: "color" as const, color: "#7a3b10" },
    up: { mode: "color" as const, color: "#fff2a8" },
    down: { mode: "color" as const, color: "#4d1e0a" },
    left: { mode: "color" as const, color: "#8c3f12" },
    right: { mode: "color" as const, color: "#8c3f12" },
    outline: { mode: "color" as const, color: "#141418" },
  },
};

test("prepareTitle resolves inline materials dictionary and per-line material without fetching presets", async () => {
  const prepared = await prepareTitle({
    version: 1,
    width: 1600,
    height: 600,
    padding: 0.12,
    camera: {
      type: "orthographic",
      elevationDeg: -6,
      azimuthDeg: 10,
      position: [0, -10, 60],
      target: [0, 0, 0],
      zoom: 1.2,
    },
    screenOutline: { width: 8, color: "#1a0c0a" },
    materials: { custom_gold: sampleSerializedMaterial },
    lines: [
      {
        text: "HERO",
        fontId: "Minecraft Ten",
        presetId: "custom_gold",
        pitch: 5,
        yaw: -8,
        roll: 2,
      },
      {
        text: "INLINE",
        fontId: "Minecraft Ten",
        material: sampleSerializedMaterial.material,
      },
    ],
  });

  assert.equal(prepared.width, 1600);
  assert.equal(prepared.camera?.type, "orthographic");
  assert.equal(prepared.camera?.elevationDeg, -6);
  assert.deepEqual(prepared.camera?.position, [0, -10, 60]);
  assert.deepEqual(prepared.screenOutline, { width: 8, color: "#1a0c0a" });
  assert.equal(prepared.texts.length, 2);
  assert.equal(prepared.texts[0].opts.rotY, 5);
  assert.equal(prepared.texts[0].opts.rotX, -8);
  assert.equal(prepared.texts[0].opts.rotZ, 2);
  assert.deepEqual(prepared.texts[0].opts.materials.front, { mode: "color", color: "#ffd84d" });
  assert.deepEqual(prepared.texts[1].opts.materials.front, { mode: "color", color: "#ffd84d" });
});

test("prepareTitle validates camera, screenOutline, vec3, image URL, and pitch/yaw field names", async () => {
  await assert.rejects(
    prepareTitle({
      version: 1,
      camera: { type: "invalid" },
      lines: [{ text: "A", material: sampleSerializedMaterial }],
    }),
    /spec\.camera\.type/,
  );

  await assert.rejects(
    prepareTitle({
      version: 1,
      camera: { position: [undefined, 0, 50] },
      lines: [{ text: "A", material: sampleSerializedMaterial }],
    }),
    /spec\.camera\.position\[0\]/,
  );

  await assert.rejects(
    prepareTitle({
      version: 1,
      screenOutline: { color: "#000" },
      lines: [{ text: "A", material: sampleSerializedMaterial }],
    }),
    /spec\.screenOutline\.width/,
  );

  await assert.rejects(
    prepareTitle({
      version: 1,
      lines: [{ text: "A", material: sampleSerializedMaterial, pitch: 999 }],
    }),
    /spec\.lines\[0\]\.pitch/,
  );

  await assert.rejects(
    prepareTitle({
      version: 1,
      lines: [{
        text: "A",
        material: {
          ...sampleSerializedMaterial.material,
          front: { mode: "image", image: "   ", repeatX: 1, repeatY: 1, offsetX: 0, offsetY: 0 },
        },
      }],
    }),
    /front\.image/,
  );
});
