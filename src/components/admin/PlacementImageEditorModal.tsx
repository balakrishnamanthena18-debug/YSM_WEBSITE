'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MAX_PLACEMENT_UPLOAD_BYTES } from '@/lib/storage/placement-constants';
import {
  computeSmartCrop,
  type CropRect,
  type FitMode,
} from '@/lib/placements/crop-math';

export type EditorKind = 'candidate' | 'logo';
export type ExportFormat = 'image/webp' | 'image/jpeg' | 'image/png';

interface EditorState {
  crop: CropRect;
  aspectKey: string;
  fitMode: FitMode;
  bgColor: string;
  zoom: number;
  panX: number;
  panY: number;
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  brightness: number;
  contrast: number;
  saturation: number;
  sharpness: number;
}

interface PlacementImageEditorModalProps {
  open: boolean;
  kind: EditorKind;
  sourceUrl: string;
  originalFileSize?: number | null;
  onCancel: () => void;
  onApply: (file: File, previewDataUrl: string) => Promise<void> | void;
}

const CANDIDATE_PRESETS: Array<{ key: string; label: string; ratio: number | null }> = [
  { key: 'free', label: 'Free', ratio: null },
  { key: '1:1', label: '1:1', ratio: 1 },
  { key: '4:3', label: '4:3', ratio: 4 / 3 },
  { key: '3:4', label: '3:4', ratio: 3 / 4 },
  { key: '4:5', label: '4:5', ratio: 4 / 5 },
  { key: '16:9', label: '16:9', ratio: 16 / 9 },
];

const LOGO_PRESETS: Array<{ key: string; label: string; ratio: number | null }> = [
  { key: 'free', label: 'Free', ratio: null },
  { key: '1:1', label: '1:1', ratio: 1 },
  { key: '4:3', label: '4:3', ratio: 4 / 3 },
  { key: '16:9', label: '16:9', ratio: 16 / 9 },
];

const BG_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'White', value: '#FFFFFF' },
  { label: 'Neutral', value: '#F4F6F8' },
  { label: 'Ice', value: '#EBF6F9' },
];

function createDefaultState(kind: EditorKind, img?: HTMLImageElement | null, ws?: HTMLElement | null): EditorState {
  const aspectKey = kind === 'candidate' ? '4:3' : 'free';
  const fitMode: FitMode = 'fit';
  const presets = kind === 'candidate' ? CANDIDATE_PRESETS : LOGO_PRESETS;
  const ratio = presets.find((p) => p.key === aspectKey)?.ratio ?? null;

  let crop: CropRect =
    kind === 'candidate'
      ? { x: 0.04, y: 0.04, w: 0.92, h: 0.92 }
      : { x: 0.04, y: 0.04, w: 0.92, h: 0.92 };

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const wsW = ws?.clientWidth || 680;
    const wsH = ws?.clientHeight || 510;
    crop = computeSmartCrop({
      natW: img.naturalWidth,
      natH: img.naturalHeight,
      wsW,
      wsH,
      rotation: 0,
      ratio,
      fitMode,
      isCandidate: kind === 'candidate',
    }).crop;
  }

  return {
    crop,
    aspectKey,
    fitMode,
    bgColor: '#FFFFFF',
    zoom: 1,
    panX: 0,
    panY: 0,
    rotation: 0,
    flipH: false,
    flipV: false,
    brightness: 100,
    contrast: 100,
    saturation: 100,
    sharpness: 0,
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function applySharpen(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number) {
  if (amount <= 0) return;
  const strength = (amount / 100) * 0.6;
  const imgData = ctx.getImageData(0, 0, w, h);
  const src = imgData.data;
  const out = new Uint8ClampedArray(src);
  const stride = w * 4;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * stride + x * 4;
      for (let c = 0; c < 3; c++) {
        const center = src[idx + c];
        const neighbors =
          (src[idx - 4 + c] + src[idx + 4 + c] + src[idx - stride + c] + src[idx + stride + c]) *
          0.25;
        out[idx + c] = clamp(center + (center - neighbors) * strength, 0, 255);
      }
    }
  }
  imgData.data.set(out);
  ctx.putImageData(imgData, 0, 0);
}

type DragMode = null | 'move' | 'pan' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';

export function PlacementImageEditorModal({
  open,
  kind,
  sourceUrl,
  originalFileSize = null,
  onCancel,
  onApply,
}: PlacementImageEditorModalProps) {
  const presets = kind === 'candidate' ? CANDIDATE_PRESETS : LOGO_PRESETS;
  const maxBytes = MAX_PLACEMENT_UPLOAD_BYTES; // Strict 1 MB (1,048,576 bytes)

  const [state, setState] = useState<EditorState>(() => createDefaultState(kind));
  const [history, setHistory] = useState<EditorState[]>([]);
  const [redoStack, setRedoStack] = useState<EditorState[]>([]);
  const [compareOriginal, setCompareOriginal] = useState(false);

  const [exportFormat, setExportFormat] = useState<ExportFormat>(
    kind === 'candidate' ? 'image/webp' : 'image/png'
  );
  const [quality, setQuality] = useState<number>(88);
  const [maxDimension, setMaxDimension] = useState<number>(kind === 'candidate' ? 1200 : 800);

  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [estimatedBytes, setEstimatedBytes] = useState<number | null>(null);
  const [outputDims, setOutputDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [effectiveFormat, setEffectiveFormat] = useState<ExportFormat>(
    kind === 'candidate' ? 'image/webp' : 'image/png'
  );
  const [compressing, setCompressing] = useState(false);
  const [exporting, setExporting] = useState(false);

  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{
    mode: DragMode;
    startX: number;
    startY: number;
    startState: EditorState;
  } | null>(null);

  useEffect(() => {
    if (!open || !sourceUrl) return;
    let cancelled = false;
    setLoadError(null);
    setImgEl(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!cancelled) {
        setImgEl(img);
        setState(createDefaultState(kind, img, workspaceRef.current));
        setHistory([]);
        setRedoStack([]);
      }
    };
    img.onerror = () => {
      if (!cancelled) {
        setLoadError('Unable to load image into editor. Ensure the file is a valid JPEG, PNG, or WebP.');
      }
    };
    img.src = sourceUrl;
    return () => {
      cancelled = true;
    };
  }, [open, sourceUrl, kind]);

  const activeRatio = useMemo(
    () => presets.find((p) => p.key === state.aspectKey)?.ratio ?? null,
    [presets, state.aspectKey]
  );

  const isCroppingUnavoidable = useMemo(() => {
    if (!imgEl || !activeRatio) return false;
    const ws = workspaceRef.current;
    const wsW = ws?.clientWidth || 680;
    const wsH = ws?.clientHeight || 510;
    const res = computeSmartCrop({
      natW: imgEl.naturalWidth,
      natH: imgEl.naturalHeight,
      wsW,
      wsH,
      rotation: state.rotation,
      ratio: activeRatio,
      fitMode: state.fitMode,
      isCandidate: kind === 'candidate',
    });
    return res.isCropping || state.zoom > 1.02;
  }, [imgEl, activeRatio, state.rotation, state.fitMode, state.zoom, kind]);

  const commitState = useCallback((updater: (prev: EditorState) => EditorState) => {
    setState((prev) => {
      const next = updater(prev);
      setHistory((h) => [...h.slice(-24), prev]);
      setRedoStack([]);
      return next;
    });
  }, []);

  const handleUndo = () => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setRedoStack((r) => [...r, state]);
      setState(previous);
      return h.slice(0, -1);
    });
  };

  const handleRedo = () => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const next = r[r.length - 1];
      setHistory((h) => [...h, state]);
      setState(next);
      return r.slice(0, -1);
    });
  };

  const handleSelectAspect = (key: string, ratio: number | null) => {
    commitState((prev) => {
      if (!imgEl) return { ...prev, aspectKey: key };
      const ws = workspaceRef.current;
      const wsW = ws?.clientWidth || 680;
      const wsH = ws?.clientHeight || 510;
      const { crop } = computeSmartCrop({
        natW: imgEl.naturalWidth,
        natH: imgEl.naturalHeight,
        wsW,
        wsH,
        rotation: prev.rotation,
        ratio,
        fitMode: prev.fitMode,
        isCandidate: kind === 'candidate',
      });
      return {
        ...prev,
        aspectKey: key,
        zoom: 1,
        panX: 0,
        panY: 0,
        crop,
      };
    });
  };

  const handleSelectFitMode = (nextMode: FitMode) => {
    commitState((prev) => {
      if (!imgEl) return { ...prev, fitMode: nextMode };
      const ws = workspaceRef.current;
      const wsW = ws?.clientWidth || 680;
      const wsH = ws?.clientHeight || 510;
      const ratio = presets.find((p) => p.key === prev.aspectKey)?.ratio ?? null;
      const { crop } = computeSmartCrop({
        natW: imgEl.naturalWidth,
        natH: imgEl.naturalHeight,
        wsW,
        wsH,
        rotation: prev.rotation,
        ratio,
        fitMode: nextMode,
        isCandidate: kind === 'candidate',
      });
      return {
        ...prev,
        fitMode: nextMode,
        zoom: 1,
        panX: 0,
        panY: 0,
        crop,
      };
    });
  };

  const renderToCanvas = useCallback(
    (
      targetCanvas: HTMLCanvasElement,
      forExport: boolean,
      wsWidth: number,
      wsHeight: number,
      dimLimit: number,
      formatForFill: ExportFormat
    ) => {
      if (!imgEl) return;
      const ctx = targetCanvas.getContext('2d');
      if (!ctx) return;

      const rad = (state.rotation * Math.PI) / 180;
      const rot90 = Math.abs(state.rotation % 180) === 90;
      const natW = imgEl.naturalWidth;
      const natH = imgEl.naturalHeight;
      const dispNatW = rot90 ? natH : natW;
      const dispNatH = rot90 ? natW : natH;

      const baseScale = Math.min(wsWidth / dispNatW, wsHeight / dispNatH) * 0.92;
      const drawW = natW * baseScale * (compareOriginal ? 1 : state.zoom);
      const drawH = natH * baseScale * (compareOriginal ? 1 : state.zoom);

      if (!forExport) {
        targetCanvas.width = wsWidth;
        targetCanvas.height = wsHeight;
        ctx.clearRect(0, 0, wsWidth, wsHeight);
        if (!compareOriginal && kind === 'candidate' && state.fitMode === 'fit') {
          ctx.fillStyle = state.bgColor;
          ctx.fillRect(0, 0, wsWidth, wsHeight);
        }
        ctx.save();
        if (!compareOriginal) {
          ctx.filter = `brightness(${state.brightness}%) contrast(${state.contrast}%) saturate(${state.saturation}%)`;
        }
        const cx = wsWidth / 2 + (compareOriginal ? 0 : state.panX * wsWidth);
        const cy = wsHeight / 2 + (compareOriginal ? 0 : state.panY * wsHeight);
        ctx.translate(cx, cy);
        if (!compareOriginal) {
          ctx.rotate(rad);
          ctx.scale(state.flipH ? -1 : 1, state.flipV ? -1 : 1);
        }
        ctx.drawImage(imgEl, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
        return;
      }

      const cropPxX = state.crop.x * wsWidth;
      const cropPxY = state.crop.y * wsHeight;
      const cropPxW = Math.max(1, state.crop.w * wsWidth);
      const cropPxH = Math.max(1, state.crop.h * wsHeight);

      const scaleToSource = 1 / (baseScale * state.zoom);
      let outW = Math.round(cropPxW * scaleToSource);
      let outH = Math.round(cropPxH * scaleToSource);

      const largest = Math.max(outW, outH);
      if (largest > dimLimit) {
        const down = dimLimit / largest;
        outW = Math.max(1, Math.round(outW * down));
        outH = Math.max(1, Math.round(outH * down));
      }

      targetCanvas.width = outW;
      targetCanvas.height = outH;
      ctx.clearRect(0, 0, outW, outH);

      if (formatForFill === 'image/jpeg' || (kind === 'candidate' && state.fitMode === 'fit')) {
        ctx.fillStyle = kind === 'candidate' && state.fitMode === 'fit' ? state.bgColor : '#FFFFFF';
        ctx.fillRect(0, 0, outW, outH);
      }

      const factor = outW / cropPxW;
      ctx.save();
      ctx.filter = `brightness(${state.brightness}%) contrast(${state.contrast}%) saturate(${state.saturation}%)`;
      const cx = (wsWidth / 2 + state.panX * wsWidth - cropPxX) * factor;
      const cy = (wsHeight / 2 + state.panY * wsHeight - cropPxY) * factor;
      ctx.translate(cx, cy);
      ctx.rotate(rad);
      ctx.scale(state.flipH ? -1 : 1, state.flipV ? -1 : 1);
      ctx.drawImage(imgEl, (-drawW / 2) * factor, (-drawH / 2) * factor, drawW * factor, drawH * factor);
      ctx.restore();

      if (state.sharpness > 0) {
        applySharpen(ctx, outW, outH, state.sharpness);
      }
    },
    [imgEl, state, compareOriginal, kind]
  );

  // Automatic progressive compression under 1 MB (never converts transparent logo to JPEG)
  const compressUnderLimit = useCallback(
    async (wsWidth: number, wsHeight: number) => {
      const off = document.createElement('canvas');
      const tryExport = (dim: number, fmt: ExportFormat, q: number) => {
        renderToCanvas(off, true, wsWidth, wsHeight, dim, fmt);
        return new Promise<Blob | null>((resolve) =>
          off.toBlob(resolve, fmt, fmt === 'image/png' ? undefined : q)
        );
      };

      // 1. Try user's chosen format, maxDimension, and quality
      let chosenFmt: ExportFormat = exportFormat;
      let blob = await tryExport(maxDimension, chosenFmt, quality / 100);

      // 2. If logo PNG exceeds 1 MB, switch to WebP to preserve alpha transparency
      if (blob && blob.size > maxBytes && chosenFmt === 'image/png') {
        chosenFmt = 'image/webp';
        blob = await tryExport(maxDimension, chosenFmt, quality / 100);
      }

      // 3. Progressively step down quality, then dimensions if still > 1 MB
      const dimSteps = Array.from(
        new Set([maxDimension, 1000, 800, 640, 480, 360].filter((d) => d <= maxDimension))
      ).sort((a, b) => b - a);
      const qSteps = Array.from(
        new Set([quality / 100, 0.82, 0.74, 0.66, 0.58, 0.5].filter((q) => q <= quality / 100))
      ).sort((a, b) => b - a);

      if (blob && blob.size > maxBytes) {
        for (const dim of dimSteps) {
          for (const q of qSteps) {
            const candidateBlob = await tryExport(dim, chosenFmt, q);
            if (candidateBlob) {
              blob = candidateBlob;
              if (candidateBlob.size <= maxBytes) {
                return {
                  blob: candidateBlob,
                  format: chosenFmt,
                  w: off.width,
                  h: off.height,
                  dataUrl: off.toDataURL(chosenFmt, q),
                };
              }
            }
          }
        }
      }

      return {
        blob,
        format: chosenFmt,
        w: off.width,
        h: off.height,
        dataUrl: off.toDataURL(chosenFmt, quality / 100),
      };
    },
    [exportFormat, maxDimension, quality, maxBytes, renderToCanvas]
  );

  useEffect(() => {
    const ws = workspaceRef.current;
    const canvas = canvasRef.current;
    if (!open || !ws || !canvas || !imgEl) return;
    renderToCanvas(canvas, false, ws.clientWidth, ws.clientHeight, maxDimension, exportFormat);
  }, [open, imgEl, state, compareOriginal, maxDimension, exportFormat, renderToCanvas]);

  useEffect(() => {
    const ws = workspaceRef.current;
    if (!open || !ws || !imgEl) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setCompressing(true);
      try {
        const res = await compressUnderLimit(ws.clientWidth, ws.clientHeight);
        if (!cancelled && res.blob) {
          setEstimatedBytes(res.blob.size);
          setOutputDims({ w: res.w, h: res.h });
          setEffectiveFormat(res.format);
        }
      } finally {
        if (!cancelled) setCompressing(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, imgEl, state, exportFormat, quality, maxDimension, compressUnderLimit]);

  const startDrag = (mode: DragMode, e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    dragRef.current = { mode, startX: e.clientX, startY: e.clientY, startState: state };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    const ws = workspaceRef.current;
    if (!drag || !ws) return;
    const dx = (e.clientX - drag.startX) / Math.max(1, ws.clientWidth);
    const dy = (e.clientY - drag.startY) / Math.max(1, ws.clientHeight);
    const s = drag.startState;

    if (drag.mode === 'pan') {
      setState({
        ...s,
        panX: clamp(s.panX + dx, -0.8, 0.8),
        panY: clamp(s.panY + dy, -0.8, 0.8),
      });
      return;
    }

    if (drag.mode === 'move') {
      setState({
        ...s,
        crop: {
          ...s.crop,
          x: clamp(s.crop.x + dx, 0.01, 0.99 - s.crop.w),
          y: clamp(s.crop.y + dy, 0.01, 0.99 - s.crop.h),
        },
      });
      return;
    }

    let { x, y, w, h } = s.crop;
    const minSize = 0.12;
    if (drag.mode?.includes('e')) w = clamp(s.crop.w + dx, minSize, 0.99 - x);
    if (drag.mode?.includes('s')) h = clamp(s.crop.h + dy, minSize, 0.99 - y);
    if (drag.mode?.includes('w')) {
      const nextW = clamp(s.crop.w - dx, minSize, s.crop.x + s.crop.w - 0.01);
      x = s.crop.x + (s.crop.w - nextW);
      w = nextW;
    }
    if (drag.mode?.includes('n')) {
      const nextH = clamp(s.crop.h - dy, minSize, s.crop.y + s.crop.h - 0.01);
      y = s.crop.y + (s.crop.h - nextH);
      h = nextH;
    }

    if (activeRatio) {
      const wsRatio = ws.clientWidth / Math.max(1, ws.clientHeight);
      const normRatio = activeRatio / wsRatio;
      h = clamp(w / normRatio, minSize, 0.99 - y);
      w = h * normRatio;
    }

    setState({ ...s, crop: { x, y, w, h } });
  };

  const endDrag = () => {
    if (dragRef.current) {
      const prev = dragRef.current.startState;
      setHistory((h) => [...h.slice(-24), prev]);
      setRedoStack([]);
      dragRef.current = null;
    }
  };

  const handleApply = async () => {
    const ws = workspaceRef.current;
    if (!ws || !imgEl) return;
    setExporting(true);
    setLoadError(null);
    try {
      const res = await compressUnderLimit(ws.clientWidth, ws.clientHeight);
      if (!res.blob) throw new Error('Failed to export edited image.');
      if (res.blob.size > maxBytes) {
        throw new Error(
          `Unable to compress image below the 1 MB limit (${formatBytes(
            res.blob.size
          )}). Please crop tighter or choose a smaller image.`
        );
      }
      const ext =
        res.format === 'image/webp' ? 'webp' : res.format === 'image/jpeg' ? 'jpg' : 'png';
      const file = new File([res.blob], `${kind}-edited.${ext}`, { type: res.format });
      await onApply(file, res.dataUrl);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to process image.');
    } finally {
      setExporting(false);
    }
  };

  if (!open) return null;

  const exceedsInitialLimit = originalFileSize !== null && originalFileSize > maxBytes;
  const isOverFinalLimit = estimatedBytes !== null && estimatedBytes > maxBytes;
  const reductionPct =
    originalFileSize && estimatedBytes && originalFileSize > 0
      ? Math.max(0, Math.round(((originalFileSize - estimatedBytes) / originalFileSize) * 100))
      : null;

  return (
    <div
      className="fixed inset-0 z-[60] bg-[#142B3A]/45 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Placement image editor"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
      }}
    >
      <div className="bg-[#F7F8FA] text-[#142B3A] rounded-2xl border border-[#E2E8F0] w-full max-w-6xl max-h-[95vh] flex flex-col overflow-hidden shadow-xl">
        {/* Top Bar */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3 bg-[#FFFFFF]">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#142B3A]">
              {kind === 'candidate' ? 'Candidate Photograph Editor' : 'Company Logo Editor'}
            </h3>
            <p className="text-xs text-[#64748B]">
              Drag corners or edges to crop, drag inside to reposition, or pan the image.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleUndo}
              disabled={history.length === 0}
              className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#142B3A] hover:bg-[#F7F8FA] disabled:opacity-40 cursor-pointer"
            >
              Undo
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#142B3A] hover:bg-[#F7F8FA] disabled:opacity-40 cursor-pointer"
            >
              Redo
            </button>
            <button
              type="button"
              onClick={() => setCompareOriginal((v) => !v)}
              aria-pressed={compareOriginal}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                compareOriginal
                  ? 'border-[#168C83] bg-[#168C83] text-white'
                  : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#142B3A] hover:bg-[#F7F8FA]'
              }`}
            >
              {compareOriginal ? 'Showing Original' : 'Before / After'}
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto">
          {/* Central Light Canvas Workspace */}
          <div className="lg:col-span-8 p-4 sm:p-6 flex flex-col items-center justify-center bg-[#EEF1F4]">
            {exceedsInitialLimit && (
              <div className="mb-3 w-full rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                <p className="font-semibold">
                  Image exceeds 1 MB. We will automatically compress it before uploading while
                  preserving the best possible visual quality.
                </p>
                <p className="mt-0.5 text-amber-800">
                  Images larger than 1 MB are compressed automatically and uploaded only when the
                  final file is within the 1 MB limit.
                </p>
              </div>
            )}

            {loadError && (
              <div className="mb-3 w-full rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                {loadError}
              </div>
            )}

            <div
              ref={workspaceRef}
              onPointerDown={(e) => startDrag('pan', e)}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              className="relative w-full max-w-[680px] aspect-[4/3] bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden select-none touch-none cursor-grab active:cursor-grabbing"
            >
              <canvas ref={canvasRef} className="w-full h-full block" />

              {imgEl && !compareOriginal && (
                <div
                  onPointerDown={(e) => startDrag('move', e)}
                  style={{
                    left: `${state.crop.x * 100}%`,
                    top: `${state.crop.y * 100}%`,
                    width: `${state.crop.w * 100}%`,
                    height: `${state.crop.h * 100}%`,
                    boxShadow: '0 0 0 9999px rgba(20, 43, 58, 0.34)',
                  }}
                  className="absolute border-2 border-white ring-1 ring-[#102B46] cursor-move"
                >
                  <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3">
                    <div className="border-r border-b border-white/40" />
                    <div className="border-r border-b border-white/40" />
                    <div className="border-b border-white/40" />
                    <div className="border-r border-b border-white/40" />
                    <div className="border-r border-b border-white/40" />
                    <div className="border-b border-white/40" />
                    <div className="border-r border-white/40" />
                    <div className="border-r border-white/40" />
                    <div />
                  </div>

                  {(
                    [
                      ['nw', '-top-1.5 -left-1.5 cursor-nwse-resize'],
                      ['ne', '-top-1.5 -right-1.5 cursor-nesw-resize'],
                      ['sw', '-bottom-1.5 -left-1.5 cursor-nesw-resize'],
                      ['se', '-bottom-1.5 -right-1.5 cursor-nwse-resize'],
                      ['n', '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize'],
                      ['s', '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize'],
                      ['w', 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize'],
                      ['e', 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize'],
                    ] as Array<[DragMode, string]>
                  ).map(([mode, cls]) => (
                    <div
                      key={String(mode)}
                      onPointerDown={(e) => startDrag(mode, e)}
                      className={`absolute w-3.5 h-3.5 rounded-full bg-white border-2 border-[#168C83] shadow-xs ${cls}`}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Quick Transform Toolbar */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => commitState((p) => ({ ...p, zoom: clamp(p.zoom - 0.15, 0.5, 3) }))}
                className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#142B3A] hover:bg-[#F7F8FA] cursor-pointer"
              >
                Zoom &minus;
              </button>
              <span className="text-xs font-mono text-[#64748B] w-12 text-center">
                {Math.round(state.zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => commitState((p) => ({ ...p, zoom: clamp(p.zoom + 0.15, 0.5, 3) }))}
                className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#142B3A] hover:bg-[#F7F8FA] cursor-pointer"
              >
                Zoom +
              </button>
              <button
                type="button"
                onClick={() => commitState((p) => ({ ...p, rotation: (p.rotation + 270) % 360 }))}
                className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#142B3A] hover:bg-[#F7F8FA] cursor-pointer"
              >
                Rotate Left
              </button>
              <button
                type="button"
                onClick={() => commitState((p) => ({ ...p, rotation: (p.rotation + 90) % 360 }))}
                className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#142B3A] hover:bg-[#F7F8FA] cursor-pointer"
              >
                Rotate Right
              </button>
              <button
                type="button"
                onClick={() => commitState((p) => ({ ...p, flipH: !p.flipH }))}
                className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#142B3A] hover:bg-[#F7F8FA] cursor-pointer"
              >
                Flip H
              </button>
              <button
                type="button"
                onClick={() => commitState((p) => ({ ...p, flipV: !p.flipV }))}
                className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#142B3A] hover:bg-[#F7F8FA] cursor-pointer"
              >
                Flip V
              </button>
              <button
                type="button"
                onClick={() => commitState(() => createDefaultState(kind, imgEl, workspaceRef.current))}
                className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#168C83] hover:bg-[#F7F8FA] cursor-pointer"
              >
                Reset All
              </button>
            </div>
          </div>

          {/* Right Light Sidebar Inspector */}
          <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-[#E2E8F0] p-4 sm:p-5 space-y-5 bg-[#FFFFFF]">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-2">
                Aspect Ratio Presets
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {presets.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => handleSelectAspect(p.key, p.ratio)}
                    className={`py-1.5 px-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                      state.aspectKey === p.key
                        ? 'border-[#168C83] bg-[#168C83] text-white'
                        : 'border-[#E2E8F0] bg-[#F7F8FA] text-[#142B3A] hover:bg-[#EEF1F4]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {kind === 'candidate' && (
                <div className="mt-3 space-y-2.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSelectFitMode('fit')}
                      aria-pressed={state.fitMode === 'fit'}
                      className={`py-1.5 px-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                        state.fitMode === 'fit'
                          ? 'border-[#102B46] bg-[#102B46] text-white'
                          : 'border-[#E2E8F0] bg-[#F7F8FA] text-[#142B3A] hover:bg-[#EEF1F4]'
                      }`}
                    >
                      Fit (Full Photo)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectFitMode('fill')}
                      aria-pressed={state.fitMode === 'fill'}
                      className={`py-1.5 px-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                        state.fitMode === 'fill'
                          ? 'border-[#102B46] bg-[#102B46] text-white'
                          : 'border-[#E2E8F0] bg-[#F7F8FA] text-[#142B3A] hover:bg-[#EEF1F4]'
                      }`}
                    >
                      Fill (Crop)
                    </button>
                  </div>

                  {state.fitMode === 'fit' && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#64748B]">Frame BG</span>
                        <div className="flex items-center gap-1.5">
                          {BG_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => commitState((p) => ({ ...p, bgColor: opt.value }))}
                              className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium border cursor-pointer ${
                                state.bgColor === opt.value
                                  ? 'border-[#168C83] text-[#102B46] bg-[#E6F4F8]'
                                  : 'border-[#E2E8F0] text-[#64748B] bg-white'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <p className="text-[10.5px] leading-snug text-[#64748B]">
                        Fit preserves the full photo inside side margins. Switch to <strong>Fill (Crop)</strong> for edge-to-edge placement cards without empty sides.
                      </p>
                    </div>
                  )}

                  {isCroppingUnavoidable && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-snug text-amber-900">
                      This preset crops part of the original image. Switch to <strong>Fit (Full Photo)</strong> or drag the frame to preserve head &amp; shoulders.
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-3 pt-3 border-t border-[#E2E8F0]">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block">
                Optional Adjustments
              </span>

              {(
                [
                  ['brightness', 'Brightness', 50, 150, 100, '%'],
                  ['contrast', 'Contrast', 50, 150, 100, '%'],
                  ['saturation', 'Saturation', 0, 200, 100, '%'],
                  ['sharpness', 'Sharpness', 0, 100, 0, ''],
                ] as const
              ).map(([field, label, min, max, def, suffix]) => (
                <div key={field}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-[#142B3A] font-medium">{label}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[#64748B]">
                        {state[field]}
                        {suffix}
                      </span>
                      {state[field] !== def && (
                        <button
                          type="button"
                          onClick={() => commitState((p) => ({ ...p, [field]: def }))}
                          className="text-[11px] font-semibold text-[#168C83] hover:underline cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    value={state[field]}
                    onChange={(e) =>
                      setState((p) => ({ ...p, [field]: Number(e.target.value) }))
                    }
                    className="w-full accent-[#168C83]"
                  />
                </div>
              ))}
            </div>

            <div className="space-y-3 pt-3 border-t border-[#E2E8F0]">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block">
                Export &amp; 1 MB Compression
              </span>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-[#64748B] mb-1">Format</label>
                  <select
                    value={exportFormat}
                    onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs text-[#142B3A]"
                  >
                    <option value="image/webp">WebP (Recommended)</option>
                    <option value="image/jpeg">JPEG</option>
                    <option value="image/png">PNG (Transparent)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[#64748B] mb-1">Max Dimension</label>
                  <select
                    value={maxDimension}
                    onChange={(e) => setMaxDimension(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs text-[#142B3A]"
                  >
                    <option value={800}>800 px</option>
                    <option value={1200}>1200 px</option>
                    <option value={1600}>1600 px</option>
                  </select>
                </div>
              </div>

              {exportFormat !== 'image/png' && (
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-[#142B3A] font-medium">Quality</span>
                    <span className="font-mono text-[#64748B]">{quality}%</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={100}
                    value={quality}
                    onChange={(e) => setQuality(Number(e.target.value))}
                    className="w-full accent-[#168C83]"
                  />
                </div>
              )}

              <div className="rounded-xl border border-[#E2E8F0] bg-[#F7F8FA] p-3 text-xs space-y-1.5">
                {originalFileSize !== null && (
                  <div className="flex justify-between">
                    <span className="text-[#64748B]">Original Size:</span>
                    <span className="font-mono text-[#142B3A] font-medium">
                      {formatBytes(originalFileSize)}
                    </span>
                  </div>
                )}
                {imgEl && (
                  <div className="flex justify-between">
                    <span className="text-[#64748B]">Original Dimensions:</span>
                    <span className="font-mono text-[#142B3A]">
                      {imgEl.naturalWidth} &times; {imgEl.naturalHeight} px
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Exported Dimensions:</span>
                  <span className="font-mono text-[#142B3A]">
                    {outputDims.w} &times; {outputDims.h} px
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#64748B]">
                    {compressing ? 'Compressing...' : 'Final Compressed Size:'}
                  </span>
                  <span
                    className={`font-mono font-semibold ${
                      isOverFinalLimit ? 'text-red-600' : 'text-[#168C83]'
                    }`}
                  >
                    {compressing ? 'Calculating...' : formatBytes(estimatedBytes)}
                  </span>
                </div>
                {reductionPct !== null && !compressing && (
                  <div className="flex justify-between">
                    <span className="text-[#64748B]">Reduction:</span>
                    <span className="font-mono font-semibold text-[#168C83]">
                      {reductionPct}% ({effectiveFormat.replace('image/', '').toUpperCase()})
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-[#E2E8F0] bg-[#FFFFFF] flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={exporting}
            className="px-4 py-2 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] text-xs sm:text-sm font-semibold text-[#64748B] hover:bg-[#F7F8FA] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={exporting || compressing || !imgEl || isOverFinalLimit}
            className="px-5 py-2 rounded-xl bg-[#102B46] text-white text-xs sm:text-sm font-semibold hover:bg-[#168C83] disabled:opacity-50 cursor-pointer"
          >
            {exporting ? 'Compressing & Uploading...' : 'Apply & Upload'}
          </button>
        </div>
      </div>
    </div>
  );
}
