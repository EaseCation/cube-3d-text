import * as THREE from "three";
import type { TitleCameraSpec, TitleScreenOutlineSpec } from "./titleRender";

const DEFAULT_ELEVATION_DEG = Math.atan2(20, 50) * (180 / Math.PI);

function cameraDirectionFromSpec(cameraSpec?: TitleCameraSpec): THREE.Vector3 {
  const elevRad = THREE.MathUtils.degToRad(cameraSpec?.elevationDeg ?? DEFAULT_ELEVATION_DEG);
  const azimRad = THREE.MathUtils.degToRad(cameraSpec?.azimuthDeg ?? 0);
  const cosElev = Math.cos(elevRad);
  return new THREE.Vector3(
    cosElev * Math.sin(azimRad),
    -Math.sin(elevRad),
    cosElev * Math.cos(azimRad),
  ).normalize();
}

function fittedCamera(
  group: THREE.Group,
  width: number,
  height: number,
  padding: number,
  cameraSpec?: TitleCameraSpec,
): THREE.PerspectiveCamera {
  const box = new THREE.Box3().setFromObject(group);
  if (box.isEmpty()) throw new Error("The title has no visible geometry");
  const center = box.getCenter(new THREE.Vector3());
  const fov = cameraSpec?.fov ?? 75;
  const camera = new THREE.PerspectiveCamera(fov, width / height, 0.1, 10000);
  const direction = cameraDirectionFromSpec(cameraSpec);
  camera.position.copy(center).add(direction);
  camera.lookAt(center);
  camera.updateMatrixWorld();

  const inverseRotation = camera.quaternion.clone().invert();
  const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (1 - padding * 2);
  const tanX = tanY * camera.aspect;
  let distance = 1;
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        const corner = new THREE.Vector3(x, y, z).sub(center).applyQuaternion(inverseRotation);
        distance = Math.max(distance, corner.z + Math.abs(corner.x) / tanX, corner.z + Math.abs(corner.y) / tanY);
      }
    }
  }
  camera.position.copy(center).addScaledVector(direction, distance * 1.02);
  camera.far = Math.max(2000, distance + box.getSize(new THREE.Vector3()).length() * 2);
  camera.lookAt(center);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
}

function applyScreenOutline(
  sourceCanvas: HTMLCanvasElement,
  outlineSpec: TitleScreenOutlineSpec,
): HTMLCanvasElement {
  const radius = outlineSpec.width;
  if (radius <= 0) return sourceCanvas;
  const color = outlineSpec.color || "#141418";
  const width = sourceCanvas.width;
  const height = sourceCanvas.height;

  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = width;
  maskCanvas.height = height;
  const maskCtx = maskCanvas.getContext("2d");
  if (!maskCtx) throw new Error("Could not create outline mask canvas");
  maskCtx.drawImage(sourceCanvas, 0, 0);
  maskCtx.globalCompositeOperation = "source-in";
  maskCtx.fillStyle = color;
  maskCtx.fillRect(0, 0, width, height);

  const outCanvas = document.createElement("canvas");
  outCanvas.width = width;
  outCanvas.height = height;
  const outCtx = outCanvas.getContext("2d");
  if (!outCtx) throw new Error("Could not create outlined PNG canvas");

  const ringCount = Math.max(1, Math.ceil(radius / 3));
  for (let ring = 1; ring <= ringCount; ring++) {
    const r = (radius * ring) / ringCount;
    const steps = Math.max(16, Math.ceil(2 * Math.PI * r));
    for (let i = 0; i < steps; i++) {
      const ang = (2 * Math.PI * i) / steps;
      outCtx.drawImage(maskCanvas, Math.cos(ang) * r, Math.sin(ang) * r);
    }
  }
  outCtx.drawImage(sourceCanvas, 0, 0);
  return outCanvas;
}

export async function renderTitlePng(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  group: THREE.Group,
  width: number,
  height: number,
  padding: number,
  options?: {
    camera?: TitleCameraSpec;
    screenOutline?: TitleScreenOutlineSpec;
  },
): Promise<Blob> {
  const camera = fittedCamera(group, width, height, padding, options?.camera);
  const target = new THREE.WebGLRenderTarget(width, height, {
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
  });
  target.texture.colorSpace = THREE.SRGBColorSpace;
  const previousTarget = renderer.getRenderTarget();
  const previousViewport = renderer.getViewport(new THREE.Vector4());
  const previousScissor = renderer.getScissor(new THREE.Vector4());
  const previousScissorTest = renderer.getScissorTest();
  const previousClearColor = renderer.getClearColor(new THREE.Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const previousAutoClear = renderer.autoClear;

  try {
    renderer.setRenderTarget(target);
    renderer.setViewport(0, 0, width, height);
    renderer.setScissorTest(false);
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = true;
    renderer.clear(true, true, true);
    renderer.render(scene, camera);

    const pixels = new Uint8Array(width * height * 4);
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    const flipped = new Uint8ClampedArray(pixels.length);
    const rowBytes = width * 4;
    for (let y = 0; y < height; y++) {
      flipped.set(pixels.subarray(y * rowBytes, (y + 1) * rowBytes), (height - y - 1) * rowBytes);
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create a PNG canvas");
    context.putImageData(new ImageData(flipped, width, height), 0, 0);
    const finalCanvas = options?.screenOutline && options.screenOutline.width > 0
      ? applyScreenOutline(canvas, options.screenOutline)
      : canvas;
    return await new Promise<Blob>((resolve, reject) => {
      finalCanvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG encoding failed")), "image/png");
    });
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setViewport(previousViewport);
    renderer.setScissor(previousScissor);
    renderer.setScissorTest(previousScissorTest);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    renderer.autoClear = previousAutoClear;
    target.dispose();
  }
}
