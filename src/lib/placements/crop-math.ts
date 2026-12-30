export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type FitMode = 'fit' | 'fill';

export interface SmartCropInput {
  natW: number;
  natH: number;
  wsW: number;
  wsH: number;
  rotation: number;
  ratio: number | null;
  fitMode: FitMode;
  isCandidate: boolean;
  /** Margin scale inside workspace preview, matching renderToCanvas baseScale. */
  workspaceFill?: number;
}

export interface SmartCropResult {
  crop: CropRect;
  /** True when the crop rectangle excludes a meaningful portion (>1%) of the image. */
  isCropping: boolean;
  /** Exact normalized image bounds inside the workspace at zoom=1, pan=0. */
  imageRect: CropRect;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function getImageRectInWorkspace(
  natW: number,
  natH: number,
  wsW: number,
  wsH: number,
  rotation: number,
  workspaceFill = 0.92
): CropRect {
  const safeNatW = Math.max(1, natW);
  const safeNatH = Math.max(1, natH);
  const safeWsW = Math.max(1, wsW);
  const safeWsH = Math.max(1, wsH);
  const rot90 = Math.abs(rotation % 180) === 90;
  const dispNatW = rot90 ? safeNatH : safeNatW;
  const dispNatH = rot90 ? safeNatW : safeNatH;

  const baseScale = Math.min(safeWsW / dispNatW, safeWsH / dispNatH) * workspaceFill;
  const w = (dispNatW * baseScale) / safeWsW;
  const h = (dispNatH * baseScale) / safeWsH;
  return {
    x: (1 - w) / 2,
    y: (1 - h) / 2,
    w,
    h,
  };
}

/**
 * Computes an accurate normalized crop rectangle in workspace coordinates.
 *
 * - In `fit` mode (default for candidates), the crop box encloses the COMPLETE
 *   source photograph with zero unintended clipping, using the requested aspect
 *   ratio (letterboxed/pillarboxed on a neutral studio background).
 * - In `fill` mode (manual crop), the crop box fits inside the source image and
 *   biases vertically toward the upper center (headroom + face + shoulders) for
 *   candidate portraits rather than blindly centering.
 */
export function computeSmartCrop(input: SmartCropInput): SmartCropResult {
  const {
    natW,
    natH,
    wsW,
    wsH,
    rotation,
    ratio,
    fitMode,
    isCandidate,
    workspaceFill = 0.92,
  } = input;

  const safeWsW = Math.max(1, wsW);
  const safeWsH = Math.max(1, wsH);
  const wsRatio = safeWsW / safeWsH;
  const imageRect = getImageRectInWorkspace(natW, natH, safeWsW, safeWsH, rotation, workspaceFill);

  // Free preset always wraps the full image without clipping.
  if (!ratio) {
    return {
      crop: {
        x: clamp(imageRect.x, 0.01, 0.99),
        y: clamp(imageRect.y, 0.01, 0.99),
        w: clamp(imageRect.w, 0.05, 0.98),
        h: clamp(imageRect.h, 0.05, 0.98),
      },
      isCropping: false,
      imageRect,
    };
  }

  const normRatio = ratio / wsRatio; // width/height in normalized [0..1] workspace coordinates

  if (fitMode === 'fit') {
    // Smallest box with aspect `ratio` that CONTAINS the full imageRect.
    let w = imageRect.w;
    let h = w / normRatio;
    if (h < imageRect.h) {
      h = imageRect.h;
      w = h * normRatio;
    }

    // Clamp to workspace bounds [0.02..0.98] while preserving exact aspect ratio.
    const maxW = 0.96;
    const maxH = 0.96;
    if (w > maxW) {
      w = maxW;
      h = w / normRatio;
    }
    if (h > maxH) {
      h = maxH;
      w = h * normRatio;
    }

    const x = clamp((1 - w) / 2, 0.02, 0.98 - w);
    const y = clamp((1 - h) / 2, 0.02, 0.98 - h);

    // Report cropping only if the bounded box ends up smaller than imageRect.
    const cropsW = w < imageRect.w - 0.015;
    const cropsH = h < imageRect.h - 0.015;
    return {
      crop: { x, y, w, h },
      isCropping: cropsW || cropsH,
      imageRect,
    };
  }

  // Fill / crop mode: largest box with aspect `ratio` that fits INSIDE imageRect.
  let w = imageRect.w;
  let h = w / normRatio;
  if (h > imageRect.h) {
    h = imageRect.h;
    w = h * normRatio;
  }

  const slackX = Math.max(0, imageRect.w - w);
  const slackY = Math.max(0, imageRect.h - h);

  // Preserve headroom & face for candidates (upper-center bias instead of blind center).
  const anchorY = isCandidate ? 0.22 : 0.5;
  const x = clamp(imageRect.x + slackX * 0.5, 0.01, 0.99 - w);
  const y = clamp(imageRect.y + slackY * anchorY, 0.01, 0.99 - h);

  const areaRatio = (w * h) / Math.max(0.0001, imageRect.w * imageRect.h);
  return {
    crop: { x, y, w, h },
    isCropping: areaRatio < 0.985,
    imageRect,
  };
}
