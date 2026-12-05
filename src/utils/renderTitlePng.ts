import * as THREE from "three";
import type { TitleCameraSpec, TitleScreenOutlineSpec } from "./titleRender";

const DEFAULT_ELEVATION_DEG = -Math.atan2(20, 50) * (180 / Math.PI);

function cameraDirectionFromSpec(cameraSpec?: TitleCameraSpec): THREE.Vector3 {
  const elevRad = THREE.MathUtils.degToRad(cameraSpec?.elevationDeg ?? DEFAULT_ELEVATION_DEG);
  const azimRad = THREE.MathUtils.degToRad(cameraSpec?.azimuthDeg ?? 0);
  const cosElev = Math.cos(elevRad);
  return new THREE.Vector3(
    cosElev * Math.sin(azimRad),
    Math.sin(elevRad),
    cosElev * Math.cos(azimRad),
  ).normalize();
}

function safeLookAt(camera: THREE.Camera, target: THREE.Vector3, unitDir: THREE.Vector3) {
  if (Math.abs(unitDir.dot(camera.up)) > 0.999) {
    camera.up.set(0, 0, unitDir.y > 0 ? -1 : 1);
  }
  camera.lookAt(target);
}

function fittedCamera(
  group: THREE.Group,
  width: number,
  height: number,
  padding: number,
  cameraSpec?: TitleCameraSpec,
  outlineWidth: number = 0,
): THREE.Camera {
  const box = new THREE.Box3().setFromObject(group);
  if (box.isEmpty()) throw new Error("The title has no visible geometry");
  const center = box.getCenter(new THREE.Vector3());
  const target = cameraSpec?.target
    ? new THREE.Vector3(cameraSpec.target[0], cameraSpec.target[1], cameraSpec.target[2])
    : center.clone();
  const aspect = width / height;
  const zoom = cameraSpec?.zoom ?? 1;
  const boxRadius = Math.max(1, box.getSize(new THREE.Vector3()).length());
  const padX = Math.min(0.45, padding + (outlineWidth > 0 ? (outlineWidth + 2) / width : 0));
  const padY = Math.min(0.45, padding + (outlineWidth > 0 ? (outlineWidth + 2) / height : 0));

  const direction = cameraSpec?.position
    ? new THREE.Vector3(
      cameraSpec.position[0] - target.x,
      cameraSpec.position[1] - target.y,
      cameraSpec.position[2] - target.z,
    )
    : cameraDirectionFromSpec(cameraSpec);
  if (direction.lengthSq() < 1e-8) {
    throw new Error("spec.camera.position must not equal spec.camera.target");
  }
  const unitDir = direction.clone().normalize();

  if (cameraSpec?.type === "orthographic") {
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, Math.max(4000, boxRadius * 10));
    const safeDist = Math.max(50, boxRadius * 2, cameraSpec.position ? direction.length() : 0);
    ortho.position.copy(target).addScaledVector(unitDir, safeDist);
    safeLookAt(ortho, target, unitDir);
    ortho.updateMatrixWorld();

    const inverseRotation = ortho.quaternion.clone().invert();
    let maxAbsX = 0.5;
    let maxAbsY = 0.5;
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          const local = new THREE.Vector3(x, y, z).sub(target).applyQuaternion(inverseRotation);
          maxAbsX = Math.max(maxAbsX, Math.abs(local.x));
          maxAbsY = Math.max(maxAbsY, Math.abs(local.y));
        }
      }
    }
    const usableX = Math.max(0.1, 1 - padX * 2);
    const usableY = Math.max(0.1, 1 - padY * 2);
    const halfH = Math.max(maxAbsY / usableY, maxAbsX / (usableX * aspect)) * 1.02;
    const halfW = halfH * aspect;
    ortho.left = -halfW;
    ortho.right = halfW;
    ortho.top = halfH;
    ortho.bottom = -halfH;
    ortho.zoom = zoom;
    ortho.far = Math.max(4000, ortho.position.distanceTo(target) + boxRadius * 4);
    ortho.updateProjectionMatrix();
    ortho.updateMatrixWorld();
    return ortho;
  }

  const fov = cameraSpec?.fov ?? 75;
  const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 10000);
  if (cameraSpec?.position) {
    camera.position.set(cameraSpec.position[0], cameraSpec.position[1], cameraSpec.position[2]);
    camera.zoom = zoom;
    camera.far = Math.max(2000, camera.position.distanceTo(target) + boxRadius * 4);
    safeLookAt(camera, target, unitDir);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return camera;
  }

  camera.position.copy(target).add(unitDir);
  safeLookAt(camera, target, unitDir);
  camera.updateMatrixWorld();

  const inverseRotation = camera.quaternion.clone().invert();
  const baseTanY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const tanY = baseTanY * Math.max(0.1, 1 - padY * 2);
  const tanX = baseTanY * camera.aspect * Math.max(0.1, 1 - padX * 2);
  let distance = 1;
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        const corner = new THREE.Vector3(x, y, z).sub(target).applyQuaternion(inverseRotation);
        distance = Math.max(distance, corner.z + Math.abs(corner.x) / tanX, corner.z + Math.abs(corner.y) / tanY);
      }
    }
  }
  camera.position.copy(target).addScaledVector(unitDir, distance * 1.02);
  camera.zoom = zoom;
  camera.far = Math.max(2000, distance + boxRadius * 2);
  safeLookAt(camera, target, unitDir);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
}

const INF_DIST = 1e12;

function edt1d(
  f: Float32Array,
  n: number,
  out: Float32Array,
  v: Int32Array,
  z: Float32Array,
) {
  let k = 0;
  v[0] = 0;
  z[0] = -INF_DIST;
  z[1] = INF_DIST;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k]));
    while (k > 0 && s <= z[k]) {
      k--;
      s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k]));
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF_DIST;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dq = q - v[k];
    out[q] = dq * dq + f[v[k]];
  }
}

function parseColorRgb(colorStr: string): [number, number, number] {
  const probe = document.createElement("canvas");
  probe.width = 1;
  probe.height = 1;
  const ctx = probe.getContext("2d");
  if (!ctx) return [20, 20, 24];
  ctx.fillStyle = "#141418";
  ctx.fillStyle = colorStr;
  ctx.fillRect(0, 0, 1, 1);
  const data = ctx.getImageData(0, 0, 1, 1).data;
  probe.width = 0;
  probe.height = 0;
  return [data[0], data[1], data[2]];
}

/**
 * O(W * H) exact Euclidean distance transform (Felzenszwalb-Huttenlocher)
 * restricted to the tight non-transparent bounding box for crisp, hole-preserving 2D outline.
 */
function applyScreenOutlineInPlace(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  outlineSpec: TitleScreenOutlineSpec,
) {
  const radius = outlineSpec.width;
  if (radius <= 0) return;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (rgba[rowOffset + x * 4 + 3] > 32) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return;

  const pad = Math.ceil(radius) + 2;
  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(width - 1, maxX + pad);
  const y1 = Math.min(height - 1, maxY + pad);
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;

  const grid = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    const srcRow = (y0 + y) * width * 4;
    const dstRow = y * bw;
    for (let x = 0; x < bw; x++) {
      grid[dstRow + x] = rgba[srcRow + (x0 + x) * 4 + 3] >= 128 ? 0 : INF_DIST;
    }
  }

  const maxDim = Math.max(bw, bh);
  const fBuf = new Float32Array(maxDim);
  const dBuf = new Float32Array(maxDim);
  const vBuf = new Int32Array(maxDim);
  const zBuf = new Float32Array(maxDim + 1);

  for (let x = 0; x < bw; x++) {
    for (let y = 0; y < bh; y++) fBuf[y] = grid[y * bw + x];
    edt1d(fBuf, bh, dBuf, vBuf, zBuf);
    for (let y = 0; y < bh; y++) grid[y * bw + x] = dBuf[y];
  }

  for (let y = 0; y < bh; y++) {
    const row = y * bw;
    for (let x = 0; x < bw; x++) fBuf[x] = grid[row + x];
    edt1d(fBuf, bw, dBuf, vBuf, zBuf);
    for (let x = 0; x < bw; x++) grid[row + x] = dBuf[x];
  }

  const [or, og, ob] = parseColorRgb(outlineSpec.color || "#141418");
  const outerMaxSq = (radius + 1.0) * (radius + 1.0);

  for (let y = 0; y < bh; y++) {
    const srcRow = (y0 + y) * width * 4;
    const dstRow = y * bw;
    for (let x = 0; x < bw; x++) {
      const distSq = grid[dstRow + x];
      if (distSq > outerMaxSq) continue;
      const dist = Math.sqrt(distSq);
      let outAlpha = 0;
      if (dist <= radius) {
        outAlpha = 1;
      } else if (dist < radius + 1.0) {
        outAlpha = 1.0 - (dist - radius);
      }
      if (outAlpha <= 0) continue;

      const idx = srcRow + (x0 + x) * 4;
      const fgA = rgba[idx + 3] / 255;
      if (fgA >= 0.999) continue;

      const compA = fgA + outAlpha * (1 - fgA);
      if (compA <= 0) continue;
      rgba[idx] = Math.round((rgba[idx] * fgA + or * outAlpha * (1 - fgA)) / compA);
      rgba[idx + 1] = Math.round((rgba[idx + 1] * fgA + og * outAlpha * (1 - fgA)) / compA);
      rgba[idx + 2] = Math.round((rgba[idx + 2] * fgA + ob * outAlpha * (1 - fgA)) / compA);
      rgba[idx + 3] = Math.round(compA * 255);
    }
  }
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
  const outlineWidth = options?.screenOutline?.width ?? 0;
  const camera = fittedCamera(group, width, height, padding, options?.camera, outlineWidth);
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
  const canvas = document.createElement("canvas");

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
    if (options?.screenOutline && options.screenOutline.width > 0) {
      applyScreenOutlineInPlace(flipped, width, height, options.screenOutline);
    }
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create a PNG canvas");
    context.putImageData(new ImageData(flipped, width, height), 0, 0);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG encoding failed")), "image/png");
    });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    renderer.setRenderTarget(previousTarget);
    renderer.setViewport(previousViewport);
    renderer.setScissor(previousScissor);
    renderer.setScissorTest(previousScissorTest);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    renderer.autoClear = previousAutoClear;
    target.dispose();
  }
}
