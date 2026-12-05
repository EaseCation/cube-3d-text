import { Text3DData, TextMaterials } from "../types/text";
import { builtinFontsMap } from "./fonts";
import { materialLoader } from "./materialLoader";
import {
  deserializeMaterial,
  isSerializedMaterial,
  isTextMaterials,
  SerializedMaterial,
} from "./materialSerializer";

export type InlineMaterialSpec = SerializedMaterial | TextMaterials;

export interface TitleCameraSpec {
  type?: "perspective" | "orthographic";
  fov?: number;
  elevationDeg?: number;
  azimuthDeg?: number;
  position?: [number, number, number];
  target?: [number, number, number];
  zoom?: number;
}

export interface TitleScreenOutlineSpec {
  width: number;
  color?: string;
}

export interface TitleLineSpec {
  text: string;
  fontId?: string;
  presetId?: string;
  material?: InlineMaterialSpec;
  size?: number;
  depth?: number;
  outlineWidth?: number;
  letterSpacing?: number;
  x?: number;
  y?: number;
  z?: number;
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  pitch?: number;
  yaw?: number;
  roll?: number;
}

export interface TitleRenderSpec {
  version: 1;
  width?: number;
  height?: number;
  padding?: number;
  camera?: TitleCameraSpec;
  screenOutline?: TitleScreenOutlineSpec;
  materials?: Record<string, InlineMaterialSpec>;
  lines: TitleLineSpec[];
}

export interface TitleRenderOptions {
  triggerDownload?: boolean;
  returnBase64?: boolean;
}

export interface TitleRenderCapabilities {
  version: 1;
  fonts: string[];
  materialPresets: Array<{ id: string; kind: "texture" | "gradient" | "color"; colors: string[] }>;
  defaults: { width: number; height: number; padding: number; fontId: string; presetId: string };
  features: {
    inlineMaterials: boolean;
    cameraTypes: Array<"perspective" | "orthographic">;
    screenOutlineMaxWidth: number;
    returnBase64: boolean;
  };
}

export interface TitleRenderResult {
  width: number;
  height: number;
  fileName: string;
  downloadUrl: string;
  pngBase64?: string;
}

export interface Cube3DTextAPI {
  getCapabilities: () => Promise<TitleRenderCapabilities>;
  renderTitle: (spec: TitleRenderSpec, options?: TitleRenderOptions) => Promise<TitleRenderResult>;
}

declare global {
  interface Window {
    cube3DText?: Cube3DTextAPI;
  }
}

export const TITLE_DEFAULTS = {
  width: 1200,
  height: 600,
  padding: 0.08,
  fontId: "Fusion Pixel 10px",
  presetId: "gradient_blue",
} as const;

function objectAt(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function numberAt(value: unknown, path: string, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${path} must be a number between ${min} and ${max}`);
  }
  return value;
}

export async function getTitleCapabilities(): Promise<TitleRenderCapabilities> {
  const presets = await materialLoader.loadAllMaterials();
  return {
    version: 1,
    fonts: Object.keys(builtinFontsMap),
    materialPresets: [...presets].map(([id, material]) => {
      const colors = [material.front, material.up, material.outline].flatMap((face) => {
        if (face.mode === "color") return [face.color];
        if (face.mode === "gradient") return [face.colorGradualStart, face.colorGradualEnd];
        return [];
      });
      return {
        id,
        kind: material.front.mode === "image" ? "texture" : material.front.mode,
        colors: [...new Set(colors)].slice(0, 4),
      };
    }),
    defaults: TITLE_DEFAULTS,
    features: {
      inlineMaterials: true,
      cameraTypes: ["perspective", "orthographic"],
      screenOutlineMaxWidth: 48,
      returnBase64: true,
    },
  };
}

function requiredNumberAt(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${path} must be a number between ${min} and ${max}`);
  }
  return value;
}

function parseInlineMaterial(value: unknown, path: string): TextMaterials {
  const mat = isSerializedMaterial(value)
    ? deserializeMaterial(value)
    : isTextMaterials(value)
      ? value
      : null;
  if (!mat) {
    throw new Error(`${path} must be a valid TextMaterials or SerializedMaterial object`);
  }
  for (const face of ["front", "back", "up", "down", "left", "right", "outline"] as const) {
    const opt = mat[face];
    if (opt.mode === "image" && (!opt.image || !opt.image.trim())) {
      throw new Error(`${path}.${face}.image must be a non-empty image URL or data URI`);
    }
  }
  return mat;
}

function vec3At(value: unknown, path: string): [number, number, number] {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new Error(`${path} must be a [x, y, z] array of 3 numbers`);
  }
  return [
    requiredNumberAt(value[0], `${path}[0]`, -10000, 10000),
    requiredNumberAt(value[1], `${path}[1]`, -10000, 10000),
    requiredNumberAt(value[2], `${path}[2]`, -10000, 10000),
  ];
}

function parseCameraSpec(value: unknown): TitleCameraSpec | undefined {
  if (value === undefined) return undefined;
  const cam = objectAt(value, "spec.camera");
  let type: "perspective" | "orthographic" | undefined;
  if (cam.type !== undefined) {
    if (cam.type !== "perspective" && cam.type !== "orthographic") {
      throw new Error('spec.camera.type must be "perspective" or "orthographic"');
    }
    type = cam.type;
  }
  return {
    type,
    fov: cam.fov === undefined ? undefined : numberAt(cam.fov, "spec.camera.fov", 75, 10, 120),
    elevationDeg: cam.elevationDeg === undefined
      ? undefined
      : numberAt(cam.elevationDeg, "spec.camera.elevationDeg", -21.8, -80, 80),
    azimuthDeg: cam.azimuthDeg === undefined
      ? undefined
      : numberAt(cam.azimuthDeg, "spec.camera.azimuthDeg", 0, -180, 180),
    position: cam.position === undefined ? undefined : vec3At(cam.position, "spec.camera.position"),
    target: cam.target === undefined ? undefined : vec3At(cam.target, "spec.camera.target"),
    zoom: cam.zoom === undefined ? undefined : numberAt(cam.zoom, "spec.camera.zoom", 1, 0.1, 10),
  };
}

function parseScreenOutlineSpec(value: unknown): TitleScreenOutlineSpec | undefined {
  if (value === undefined) return undefined;
  const outline = objectAt(value, "spec.screenOutline");
  const width = requiredNumberAt(outline.width, "spec.screenOutline.width", 0, 48);
  let color = "#141418";
  if (outline.color !== undefined) {
    if (typeof outline.color !== "string" || !outline.color.trim()) {
      throw new Error("spec.screenOutline.color must be a non-empty color string");
    }
    color = outline.color.trim();
  }
  return { width, color };
}

export async function prepareTitle(spec: unknown): Promise<{
  width: number;
  height: number;
  padding: number;
  camera?: TitleCameraSpec;
  screenOutline?: TitleScreenOutlineSpec;
  texts: Text3DData[];
}> {
  const input = objectAt(spec, "spec");
  if (input.version !== 1) throw new Error("spec.version must be 1");
  const width = numberAt(input.width, "spec.width", TITLE_DEFAULTS.width, 256, 4096);
  const height = numberAt(input.height, "spec.height", TITLE_DEFAULTS.height, 256, 4096);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width * height > 8_000_000) {
    throw new Error("spec dimensions must be whole pixels and at most 8 megapixels");
  }
  const padding = numberAt(input.padding, "spec.padding", TITLE_DEFAULTS.padding, 0, 0.4);
  const camera = parseCameraSpec(input.camera);
  const screenOutline = parseScreenOutlineSpec(input.screenOutline);
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 6) {
    throw new Error("spec.lines must contain 1 to 6 lines");
  }

  const customMaterials = new Map<string, TextMaterials>();
  if (input.materials !== undefined) {
    const rawMaterials = objectAt(input.materials, "spec.materials");
    for (const [id, rawMat] of Object.entries(rawMaterials)) {
      if (!id.trim()) throw new Error("spec.materials keys must be non-empty strings");
      customMaterials.set(id, parseInlineMaterial(rawMat, `spec.materials.${id}`));
    }
  }

  let builtinPresets: string[] | null = null;
  const ensureBuiltinPresets = async () => {
    if (!builtinPresets) {
      builtinPresets = await materialLoader.loadIndex();
    }
    return builtinPresets;
  };

  const lines: Array<{
    text: string;
    fontId: string;
    presetId?: string;
    inlineMaterial?: TextMaterials;
    size: number;
    depth: number;
    outlineWidth: number;
    letterSpacing: number;
    x: number;
    y: number | undefined;
    z: number;
    rotX: number;
    rotY: number;
    rotZ: number;
  }> = [];

  for (let index = 0; index < input.lines.length; index++) {
    const line = objectAt(input.lines[index], `spec.lines[${index}]`);
    if (typeof line.text !== "string" || !line.text.trim() || line.text.length > 80) {
      throw new Error(`spec.lines[${index}].text must contain 1 to 80 characters`);
    }
    const fontId = line.fontId === undefined ? TITLE_DEFAULTS.fontId : line.fontId;
    if (typeof fontId !== "string" || !(fontId in builtinFontsMap)) {
      throw new Error(`spec.lines[${index}].fontId is not an available built-in font`);
    }

    let inlineMaterial: TextMaterials | undefined;
    let presetId: string | undefined;
    if (line.material !== undefined) {
      inlineMaterial = parseInlineMaterial(line.material, `spec.lines[${index}].material`);
    } else {
      const requestedPreset = line.presetId === undefined ? TITLE_DEFAULTS.presetId : line.presetId;
      if (typeof requestedPreset !== "string") {
        throw new Error(`spec.lines[${index}].presetId is not an available material preset`);
      }
      if (customMaterials.has(requestedPreset)) {
        inlineMaterial = customMaterials.get(requestedPreset)!;
      } else {
        const presets = await ensureBuiltinPresets();
        if (!presets.includes(requestedPreset)) {
          throw new Error(`spec.lines[${index}].presetId is not an available material preset`);
        }
        presetId = requestedPreset;
      }
    }

    const size = numberAt(line.size, `spec.lines[${index}].size`, 10, 1, 50);
    lines.push({
      text: line.text,
      fontId,
      presetId,
      inlineMaterial,
      size,
      depth: numberAt(line.depth, `spec.lines[${index}].depth`, 3, 0.1, 20),
      outlineWidth: numberAt(line.outlineWidth, `spec.lines[${index}].outlineWidth`, 0.4, 0, 3),
      letterSpacing: numberAt(line.letterSpacing, `spec.lines[${index}].letterSpacing`, 1, 0, 5),
      x: numberAt(line.x, `spec.lines[${index}].x`, 0, -100, 100),
      y: line.y === undefined ? undefined : numberAt(line.y, `spec.lines[${index}].y`, 0, -100, 100),
      z: numberAt(line.z, `spec.lines[${index}].z`, 0, -100, 100),
      rotX: numberAt(line.yaw ?? line.rotX, `spec.lines[${index}].${line.yaw !== undefined ? "yaw" : "rotX"}`, 0, -180, 180),
      rotY: numberAt(line.pitch ?? line.rotY, `spec.lines[${index}].${line.pitch !== undefined ? "pitch" : "rotY"}`, 0, -180, 180),
      rotZ: numberAt(line.roll ?? line.rotZ, `spec.lines[${index}].${line.roll !== undefined ? "roll" : "rotZ"}`, 0, -180, 180),
    });
  }

  const uniquePresets = [...new Set(lines.map((line) => line.presetId).filter((id): id is string => Boolean(id)))];
  const materials = new Map(await Promise.all(uniquePresets.map(async (id) => [id, await materialLoader.loadMaterial(id)] as const)));
  const totalHeight = lines.reduce((sum, line) => sum + line.size * 1.25, 0);
  let cursor = totalHeight / 2;
  const texts: Text3DData[] = lines.map((line) => {
    const y = line.y ?? cursor - line.size * 0.625;
    cursor -= line.size * 1.25;
    return {
      content: line.text,
      fontId: line.fontId,
      opts: {
        size: line.size,
        depth: line.depth,
        outlineWidth: line.outlineWidth,
        letterSpacing: line.letterSpacing,
        spacingWidth: 0.2,
        x: line.x,
        y,
        z: line.z,
        rotX: line.rotX,
        rotY: line.rotY,
        rotZ: line.rotZ,
        materials: line.inlineMaterial ?? materials.get(line.presetId!)!,
      },
      position: [0, 0, 0],
      rotation: [0, 0, 0],
    };
  });
  return { width, height, padding, camera, screenOutline, texts };
}
