import React, { useState, useEffect, useRef, useCallback } from 'react';
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import {
  CameraOff,
  FlipHorizontal2,
  Move,
  Sparkles,
  X,
  RefreshCw,
  Loader2,
} from 'lucide-react';

type BackgroundMode = 'transparent' | 'blur' | 'raw';
type BubbleSizeKey = 'sm' | 'md' | 'lg';

const BUBBLE_SIZES: Record<BubbleSizeKey, number> = {
  sm: 156,
  md: 212,
  lg: 276,
};

interface PresenterWebcamBubbleProps {
  stageBoundsRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
}

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export const PresenterWebcamBubble: React.FC<PresenterWebcamBubbleProps> = ({
  stageBoundsRef,
  onClose,
}) => {
  const [sizeKey, setSizeKey] = useState<BubbleSizeKey>('md');
  const [bgMode, setBgMode] = useState<BackgroundMode>('transparent');
  const [mirrored, setMirrored] = useState<boolean>(true);
  const [cameraStatus, setCameraStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [cameraError, setCameraError] = useState<string>('');
  const [segmenterStatus, setSegmenterStatus] = useState<'loading' | 'ready' | 'fallback'>('loading');
  const [retryTick, setRetryTick] = useState(0);

  // Position in px relative to stageBoundsRef — defaults to LEFT side of live stage
  const [position, setPosition] = useState<{ x: number; y: number }>({ x: 24, y: 140 });
  const [isDragging, setIsDragging] = useState(false);
  const [controlsPinned, setControlsPinned] = useState(false);
  const dragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const hasInitializedPositionRef = useRef(false);

  const diameter = BUBBLE_SIZES[sizeKey];

  // Media / Canvas / Segmenter refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const personCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const segmenterRef = useRef<ImageSegmenter | null>(null);
  const personMaskIdxRef = useRef<number>(0);

  // Latest render mode refs for tight rAF loop without restarting camera
  const bgModeRef = useRef<BackgroundMode>(bgMode);
  const mirroredRef = useRef<boolean>(mirrored);
  useEffect(() => {
    bgModeRef.current = bgMode;
  }, [bgMode]);
  useEffect(() => {
    mirroredRef.current = mirrored;
  }, [mirrored]);

  // Clamp position cleanly inside stage bounds
  const clampPosition = useCallback(
    (x: number, y: number, d: number) => {
      const bounds = stageBoundsRef.current?.getBoundingClientRect();
      const maxW = bounds ? bounds.width : window.innerWidth;
      const maxH = bounds ? bounds.height : window.innerHeight - 120;
      const pad = 12;
      return {
        x: Math.max(pad, Math.min(Math.max(pad, maxW - d - pad), x)),
        y: Math.max(pad, Math.min(Math.max(pad, maxH - d - pad), y)),
      };
    },
    [stageBoundsRef]
  );

  // Initial placement on the LEFT side (lower-middle left) + keep clamped on resize
  useEffect(() => {
    const syncBounds = () => {
      const bounds = stageBoundsRef.current?.getBoundingClientRect();
      if (!bounds) return;
      if (!hasInitializedPositionRef.current) {
        hasInitializedPositionRef.current = true;
        const initialY = Math.max(72, Math.round(bounds.height - diameter - 40));
        setPosition(clampPosition(24, initialY, diameter));
      } else {
        setPosition((prev) => clampPosition(prev.x, prev.y, diameter));
      }
    };
    syncBounds();
    window.addEventListener('resize', syncBounds);
    return () => window.removeEventListener('resize', syncBounds);
  }, [stageBoundsRef, diameter, clampPosition]);

  // Initialize Webcam + MediaPipe SelfieSegmenter + Real-time Render Loop
  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let rafId: number | null = null;
    let lastVideoTime = -1;

    setCameraStatus('loading');
    setCameraError('');
    setSegmenterStatus('loading');

    const startCameraAndSegmenter = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (!cancelled) {
          setCameraStatus('error');
          setCameraError('Tarayıcınız kamera erişimini desteklemiyor.');
        }
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });
      } catch (err: any) {
        if (!cancelled) {
          setCameraStatus('error');
          if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
            setCameraError('Kamera izni verilmedi. Tarayıcı iznini açıp tekrar deneyin.');
          } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
            setCameraError('Aktif bir web kamerası bulunamadı.');
          } else {
            setCameraError('Kamera başlatılamadı.');
          }
        }
        return;
      }

      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // Autoplay may already start via muted + playsInline
      }

      if (!cancelled) {
        setCameraStatus('ready');
      }

      // Initialize MediaPipe Selfie Segmenter asynchronously so camera renders immediately
      const initSegmenter = async () => {
        try {
          let vision;
          try {
            vision = await FilesetResolver.forVisionTasks('/mediapipe-wasm');
          } catch {
            vision = await FilesetResolver.forVisionTasks(
              'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm'
            );
          }

          let segmenter: ImageSegmenter;
          try {
            segmenter = await ImageSegmenter.createFromOptions(vision, {
              baseOptions: {
                modelAssetPath: MODEL_URL,
                delegate: 'GPU',
              },
              runningMode: 'VIDEO',
              outputCategoryMask: false,
              outputConfidenceMasks: true,
            });
          } catch {
            // Automatic CPU fallback when WebGL GPU delegate isn't available
            segmenter = await ImageSegmenter.createFromOptions(vision, {
              baseOptions: {
                modelAssetPath: MODEL_URL,
                delegate: 'CPU',
              },
              runningMode: 'VIDEO',
              outputCategoryMask: false,
              outputConfidenceMasks: true,
            });
          }

          if (cancelled) {
            segmenter.close();
            return;
          }

          const labels = segmenter.getLabels().map((l) => l.toLowerCase());
          const foundIdx = labels.findIndex(
            (l) => l.includes('selfie') || l.includes('person') || l.includes('foreground')
          );
          personMaskIdxRef.current = foundIdx >= 0 ? foundIdx : 0;
          segmenterRef.current = segmenter;
          setSegmenterStatus('ready');
        } catch (err) {
          console.warn('Selfie segmenter fallback to raw camera:', err);
          if (!cancelled) {
            setSegmenterStatus('fallback');
          }
        }
      };

      initSegmenter();

      // Prepare offscreen canvases
      const maskCanvas = document.createElement('canvas');
      const personCanvas = document.createElement('canvas');
      maskCanvasRef.current = maskCanvas;
      personCanvasRef.current = personCanvas;

      const renderFrame = () => {
        if (cancelled) return;
        const vid = videoRef.current;
        const outCanvas = canvasRef.current;

        if (vid && outCanvas && vid.readyState >= 2 && vid.videoWidth > 0 && vid.videoHeight > 0) {
          const vw = vid.videoWidth;
          const vh = vid.videoHeight;
          const cropSize = Math.min(vw, vh);
          const sx = (vw - cropSize) / 2;
          const sy = (vh - cropSize) / 2;

          // Keep output canvas crisp square (360x360) for smooth circular rendering
          const outDim = 360;
          if (outCanvas.width !== outDim || outCanvas.height !== outDim) {
            outCanvas.width = outDim;
            outCanvas.height = outDim;
          }
          if (personCanvas.width !== outDim || personCanvas.height !== outDim) {
            personCanvas.width = outDim;
            personCanvas.height = outDim;
          }

          const outCtx = outCanvas.getContext('2d');
          const personCtx = personCanvas.getContext('2d');
          const seg = segmenterRef.current;
          const mode = bgModeRef.current;
          const isMirrored = mirroredRef.current;

          if (outCtx && personCtx) {
            const drawVideoSquare = (ctx: CanvasRenderingContext2D, filter?: string) => {
              ctx.save();
              if (filter) ctx.filter = filter;
              if (isMirrored) {
                ctx.translate(outDim, 0);
                ctx.scale(-1, 1);
              }
              ctx.drawImage(vid, sx, sy, cropSize, cropSize, 0, 0, outDim, outDim);
              ctx.restore();
            };

            if (mode === 'raw' || !seg) {
              outCtx.clearRect(0, 0, outDim, outDim);
              drawVideoSquare(outCtx);
            } else if (vid.currentTime !== lastVideoTime) {
              lastVideoTime = vid.currentTime;
              try {
                seg.segmentForVideo(vid, performance.now(), (result) => {
                  const masks = result.confidenceMasks;
                  if (!masks || masks.length === 0) {
                    outCtx.clearRect(0, 0, outDim, outDim);
                    drawVideoSquare(outCtx);
                    return;
                  }

                  const idx =
                    masks.length === 1
                      ? 0
                      : Math.min(masks.length - 1, personMaskIdxRef.current);
                  const mask = masks[idx];
                  const mw = mask.width;
                  const mh = mask.height;
                  const floatMask = mask.getAsFloat32Array();

                  if (maskCanvas.width !== mw || maskCanvas.height !== mh) {
                    maskCanvas.width = mw;
                    maskCanvas.height = mh;
                  }
                  const maskCtx = maskCanvas.getContext('2d');
                  if (!maskCtx) return;

                  const imgData = maskCtx.createImageData(mw, mh);
                  const data = imgData.data;
                  for (let i = 0; i < floatMask.length; i++) {
                    // Smooth alpha feathering for crisp hair & shoulder edges
                    const alpha = Math.round(smoothstep(0.32, 0.72, floatMask[i]) * 255);
                    const p = i * 4;
                    data[p] = 255;
                    data[p + 1] = 255;
                    data[p + 2] = 255;
                    data[p + 3] = alpha;
                  }
                  maskCtx.putImageData(imgData, 0, 0);

                  // Build foreground person cutout on personCanvas
                  personCtx.clearRect(0, 0, outDim, outDim);
                  personCtx.globalCompositeOperation = 'source-over';
                  drawVideoSquare(personCtx);

                  // Crop mask identically to video square & mirror if needed
                  const mCrop = Math.min(mw, mh);
                  const msx = (mw - mCrop) / 2;
                  const msy = (mh - mCrop) / 2;
                  personCtx.save();
                  personCtx.globalCompositeOperation = 'destination-in';
                  personCtx.filter = 'blur(1.2px)';
                  if (isMirrored) {
                    personCtx.translate(outDim, 0);
                    personCtx.scale(-1, 1);
                  }
                  personCtx.drawImage(maskCanvas, msx, msy, mCrop, mCrop, 0, 0, outDim, outDim);
                  personCtx.restore();

                  // Composite onto final transparent circular canvas
                  outCtx.clearRect(0, 0, outDim, outDim);
                  if (mode === 'blur') {
                    drawVideoSquare(outCtx, 'blur(12px) brightness(0.85)');
                  }
                  outCtx.drawImage(personCanvas, 0, 0);
                });
              } catch {
                outCtx.clearRect(0, 0, outDim, outDim);
                drawVideoSquare(outCtx);
              }
            }
          }
        }

        rafId = requestAnimationFrame(renderFrame);
      };

      rafId = requestAnimationFrame(renderFrame);
    };

    startCameraAndSegmenter();

    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      if (segmenterRef.current) {
        try {
          segmenterRef.current.close();
        } catch {
          // ignore
        }
        segmenterRef.current = null;
      }
    };
  }, [retryTick]);

  // Drag handlers (mouse & touch)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;
    e.stopPropagation();
    e.preventDefault();

    const bounds = stageBoundsRef.current?.getBoundingClientRect();
    const originX = bounds ? bounds.left : 0;
    const originY = bounds ? bounds.top : 0;

    dragOffsetRef.current = {
      dx: e.clientX - originX - position.x,
      dy: e.clientY - originY - position.y,
    };
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    e.stopPropagation();
    const bounds = stageBoundsRef.current?.getBoundingClientRect();
    const originX = bounds ? bounds.left : 0;
    const originY = bounds ? bounds.top : 0;

    const nextX = e.clientX - originX - dragOffsetRef.current.dx;
    const nextY = e.clientY - originY - dragOffsetRef.current.dy;
    setPosition(clampPosition(nextX, nextY, diameter));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    e.stopPropagation();
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  return (
    <div
      id="presenter-webcam-bubble"
      data-annotation-ui="true"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
        width: `${diameter}px`,
      }}
      className={`group absolute z-30 select-none touch-none ${
        isDragging ? 'cursor-grabbing' : 'cursor-grab'
      }`}
    >
      {/* Hidden source video element */}
      <video ref={videoRef} playsInline muted className="hidden" />

      {/* Circular Masked Camera Frame */}
      <div
        style={{ width: `${diameter}px`, height: `${diameter}px` }}
        onClick={() => setControlsPinned((prev) => !prev)}
        className={`relative rounded-full overflow-hidden transition-shadow duration-200 ${
          bgMode === 'transparent'
            ? 'bg-slate-950/20 backdrop-blur-[2px] ring-2 ring-white/35 shadow-[0_18px_42px_rgba(0,0,0,0.55)]'
            : 'bg-slate-900 ring-2 ring-white/40 shadow-[0_18px_42px_rgba(0,0,0,0.6)]'
        } ${isDragging ? 'ring-blue-400 scale-[1.02]' : 'hover:ring-blue-400/80'}`}
      >
        {cameraStatus === 'error' ? (
          <div className="w-full h-full bg-slate-900/95 flex flex-col items-center justify-center p-5 text-center gap-2">
            <CameraOff className="w-6 h-6 text-rose-400 shrink-0" />
            <p className="text-[11px] font-semibold text-slate-200 leading-snug">
              {cameraError}
            </p>
            <div className="flex items-center gap-1.5 pt-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRetryTick((t) => t + 1);
                }}
                className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Tekrar Dene</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                }}
                className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 text-[10px] font-bold cursor-pointer"
              >
                Kapat
              </button>
            </div>
          </div>
        ) : (
          <>
            <canvas
              ref={canvasRef}
              className="w-full h-full block object-cover pointer-events-none"
            />

            {cameraStatus === 'loading' && (
              <div className="absolute inset-0 bg-slate-900/90 flex flex-col items-center justify-center gap-2 text-slate-300">
                <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                <span className="text-[11px] font-semibold">Kamera açılıyor...</span>
              </div>
            )}

            {/* Subtle top drag indicator on hover */}
            <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-slate-950/65 text-white/90 text-[10px] font-semibold flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
              <Move className="w-2.5 h-2.5" />
              <span>Taşı</span>
            </div>

            {/* Subtle badge while AI background remover warms up */}
            {cameraStatus === 'ready' && segmenterStatus === 'loading' && bgMode !== 'raw' && (
              <div className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-slate-950/75 text-blue-300 text-[10px] font-semibold flex items-center gap-1 whitespace-nowrap">
                <Loader2 className="w-2.5 h-2.5 animate-spin" />
                <span>Arka plan temizleniyor...</span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Minimal Floating Hover Controls */}
      {cameraStatus !== 'error' && (
        <div
          className={`mt-2 flex items-center justify-center transition-opacity duration-150 ${
            controlsPinned || isDragging
              ? 'opacity-100'
              : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
          }`}
        >
          <div className="flex items-center gap-1 px-2 py-1 rounded-xl bg-slate-900/95 backdrop-blur-md border border-white/15 shadow-xl text-[10px] font-bold text-slate-200">
            {/* Background Mode */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setBgMode((prev) =>
                  prev === 'transparent' ? 'blur' : prev === 'blur' ? 'raw' : 'transparent'
                );
              }}
              title="Arka Plan Modu (Temiz / Bulanık / Ham)"
              className={`px-2 py-1 rounded-lg flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                bgMode === 'transparent'
                  ? 'bg-blue-600 text-white'
                  : bgMode === 'blur'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white/10 text-slate-200 hover:bg-white/15'
              }`}
            >
              <Sparkles className="w-3 h-3" />
              <span>
                {bgMode === 'transparent' ? 'Temiz' : bgMode === 'blur' ? 'Bulanık' : 'Normal'}
              </span>
            </button>

            {/* Size Cycle */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSizeKey((prev) => (prev === 'sm' ? 'md' : prev === 'md' ? 'lg' : 'sm'));
              }}
              title="Daire Boyutu (S / M / L)"
              className="px-1.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 font-mono cursor-pointer"
            >
              {sizeKey.toUpperCase()}
            </button>

            {/* Mirror Toggle */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMirrored((prev) => !prev);
              }}
              title="Ayna Görüntüsü"
              className={`p-1 rounded-lg transition-colors cursor-pointer ${
                mirrored ? 'bg-white/15 text-white' : 'text-slate-400 hover:bg-white/10'
              }`}
            >
              <FlipHorizontal2 className="w-3 h-3" />
            </button>

            {/* Close */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              title="Kamerayı Kapat"
              className="p-1 rounded-lg text-slate-400 hover:bg-rose-500/20 hover:text-rose-400 transition-colors cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
