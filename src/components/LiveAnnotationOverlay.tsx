import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Hand,
  MousePointer2,
  Square,
  Diamond,
  Circle,
  ArrowUpRight,
  Minus,
  Pencil,
  Highlighter,
  Type,
  StickyNote,
  Eraser,
  Sparkles,
  Undo2,
  Redo2,
  Trash2,
  Eye,
  EyeOff,
  Check,
  X,
} from 'lucide-react';

export type AnnotationTool =
  | 'hand'
  | 'select'
  | 'rectangle'
  | 'diamond'
  | 'ellipse'
  | 'arrow'
  | 'line'
  | 'freedraw'
  | 'highlighter'
  | 'text'
  | 'sticky'
  | 'eraser'
  | 'laser';

export interface NormalizedPoint {
  x: number; // 0..1 relative to stage width
  y: number; // 0..1 relative to stage height
}

export interface AnnotationElement {
  id: string;
  type: 'rectangle' | 'diamond' | 'ellipse' | 'arrow' | 'line' | 'freedraw' | 'highlighter' | 'text' | 'sticky';
  x: number; // 0..1
  y: number; // 0..1
  x2?: number; // 0..1
  y2?: number; // 0..1
  points?: NormalizedPoint[];
  text?: string;
  color: string;
  strokeWidth: number; // px (2, 4, 7)
  filled?: boolean;
}

interface LaserTrail {
  id: string;
  points: NormalizedPoint[];
  createdAt: number;
}

interface LiveAnnotationOverlayProps {
  slideId: string;
  elements: AnnotationElement[];
  onChangeElements: (next: AnnotationElement[]) => void;
  toolbarVisible: boolean;
  onEditingTextChange?: (isEditing: boolean) => void;
}

const COLORS = [
  { hex: '#EF4444', label: 'Kırmızı' },
  { hex: '#F59E0B', label: 'Sarı' },
  { hex: '#10B981', label: 'Yeşil' },
  { hex: '#3B82F6', label: 'Mavi' },
  { hex: '#A855F7', label: 'Mor' },
  { hex: '#FFFFFF', label: 'Beyaz' },
  { hex: '#0F172A', label: 'Siyah' },
];

const STROKE_WIDTHS = [
  { value: 2.5, label: 'İnce' },
  { value: 4.5, label: 'Orta' },
  { value: 8, label: 'Kalın' },
];

const TOOLS: {
  id: AnnotationTool;
  label: string;
  shortcut?: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'hand', label: 'Slayt Etkileşimi (Çizim Kapalı)', shortcut: 'V', icon: Hand },
  { id: 'select', label: 'Seç ve Taşı', shortcut: '1', icon: MousePointer2 },
  { id: 'rectangle', label: 'Dikdörtgen', shortcut: '2', icon: Square },
  { id: 'diamond', label: 'Eşkenar Dörtgen', shortcut: '3', icon: Diamond },
  { id: 'ellipse', label: 'Elips / Daire', shortcut: '4', icon: Circle },
  { id: 'arrow', label: 'Ok', shortcut: '5', icon: ArrowUpRight },
  { id: 'line', label: 'Çizgi', shortcut: '6', icon: Minus },
  { id: 'freedraw', label: 'Kalem (Serbest Çizim)', shortcut: '7', icon: Pencil },
  { id: 'highlighter', label: 'Fosforlu İşaretleyici', shortcut: '8', icon: Highlighter },
  { id: 'text', label: 'Metin Yaz', shortcut: '9', icon: Type },
  { id: 'sticky', label: 'Yapışkan Not Ekle', shortcut: 'N', icon: StickyNote },
  { id: 'eraser', label: 'Silgi', shortcut: '0', icon: Eraser },
  { id: 'laser', label: 'Lazer İşaretçi', shortcut: 'Z', icon: Sparkles },
];

function buildSmoothPath(points: NormalizedPoint[], w: number, h: number): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const px = points[0].x * w;
    const py = points[0].y * h;
    return `M ${px} ${py} L ${px + 0.5} ${py + 0.5}`;
  }
  let d = `M ${points[0].x * w} ${points[0].y * h}`;
  for (let i = 1; i < points.length - 1; i++) {
    const currX = points[i].x * w;
    const currY = points[i].y * h;
    const nextX = points[i + 1].x * w;
    const nextY = points[i + 1].y * h;
    const midX = (currX + nextX) / 2;
    const midY = (currY + nextY) / 2;
    d += ` Q ${currX} ${currY} ${midX} ${midY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x * w} ${last.y * h}`;
  return d;
}

function getElementBoundsPx(el: AnnotationElement, w: number, h: number) {
  if ((el.type === 'freedraw' || el.type === 'highlighter') && el.points && el.points.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of el.points) {
      const px = p.x * w;
      const py = p.y * h;
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
    return { x: minX - 8, y: minY - 8, width: Math.max(16, maxX - minX + 16), height: Math.max(16, maxY - minY + 16) };
  }
  if (el.type === 'sticky') {
    return { x: el.x * w, y: el.y * h, width: 220, height: 120 };
  }
  if (el.type === 'text') {
    const lines = (el.text || 'Not').split('\n');
    const maxLen = Math.max(4, ...lines.map((l) => l.length));
    return {
      x: el.x * w - 6,
      y: el.y * h - 6,
      width: Math.min(460, Math.max(80, maxLen * 11 + 24)),
      height: Math.max(34, lines.length * 28 + 16),
    };
  }
  const x1 = el.x * w;
  const y1 = el.y * h;
  const x2 = (el.x2 ?? el.x) * w;
  const y2 = (el.y2 ?? el.y) * h;
  const minX = Math.min(x1, x2);
  const minY = Math.min(y1, y2);
  return {
    x: minX,
    y: minY,
    width: Math.max(12, Math.abs(x2 - x1)),
    height: Math.max(12, Math.abs(y2 - y1)),
  };
}

function pointToSegmentDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function hitTestElement(el: AnnotationElement, px: number, py: number, w: number, h: number): boolean {
  const tol = 14;
  if ((el.type === 'freedraw' || el.type === 'highlighter') && el.points && el.points.length > 0) {
    if (el.points.length === 1) {
      return Math.hypot(px - el.points[0].x * w, py - el.points[0].y * h) <= tol + el.strokeWidth;
    }
    for (let i = 0; i < el.points.length - 1; i++) {
      const dist = pointToSegmentDist(
        px,
        py,
        el.points[i].x * w,
        el.points[i].y * h,
        el.points[i + 1].x * w,
        el.points[i + 1].y * h
      );
      if (dist <= tol + el.strokeWidth) return true;
    }
    return false;
  }

  if (el.type === 'line' || el.type === 'arrow') {
    const dist = pointToSegmentDist(
      px,
      py,
      el.x * w,
      el.y * h,
      (el.x2 ?? el.x) * w,
      (el.y2 ?? el.y) * h
    );
    return dist <= tol + el.strokeWidth;
  }

  const box = getElementBoundsPx(el, w, h);
  return (
    px >= box.x - tol &&
    px <= box.x + box.width + tol &&
    py >= box.y - tol &&
    py <= box.y + box.height + tol
  );
}

export const LiveAnnotationOverlay: React.FC<LiveAnnotationOverlayProps> = ({
  slideId,
  elements,
  onChangeElements,
  toolbarVisible,
  onEditingTextChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ width: 1280, height: 720 });

  // Active tool & style settings
  const [activeTool, setActiveTool] = useState<AnnotationTool>('hand');
  const [strokeColor, setStrokeColor] = useState<string>('#EF4444');
  const [strokeWidth, setStrokeWidth] = useState<number>(4.5);
  const [filledShapes, setFilledShapes] = useState<boolean>(false);
  const [annotationsHidden, setAnnotationsHidden] = useState<boolean>(false);

  // Undo/Redo stacks per current slide session
  const [undoStack, setUndoStack] = useState<AnnotationElement[][]>([]);
  const [redoStack, setRedoStack] = useState<AnnotationElement[][]>([]);

  // Drawing / dragging / editing state
  const [draftElement, setDraftElement] = useState<AnnotationElement | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<{
    elementId: string;
    startNx: number;
    startNy: number;
    originalElement: AnnotationElement;
  } | null>(null);
  const [isErasing, setIsErasing] = useState(false);

  // Laser trails
  const [laserTrails, setLaserTrails] = useState<LaserTrail[]>([]);
  const activeLaserIdRef = useRef<string | null>(null);

  // Inline text / sticky note editor
  const [textEditor, setTextEditor] = useState<{
    id: string | null; // null = creating new
    kind: 'text' | 'sticky';
    nx: number;
    ny: number;
    value: string;
    color: string;
  } | null>(null);

  // Reset per-slide transient states when switching slides
  useEffect(() => {
    setUndoStack([]);
    setRedoStack([]);
    setSelectedId(null);
    setDraftElement(null);
    setDragState(null);
    setTextEditor(null);
    setLaserTrails([]);
  }, [slideId]);

  useEffect(() => {
    onEditingTextChange?.(Boolean(textEditor));
  }, [textEditor, onEditingTextChange]);

  // Keep stage dimensions accurately measured
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Auto-fade laser trails
  useEffect(() => {
    if (laserTrails.length === 0) return;
    const interval = setInterval(() => {
      const now = Date.now();
      setLaserTrails((prev) => prev.filter((t) => now - t.createdAt < 1300));
    }, 150);
    return () => clearInterval(interval);
  }, [laserTrails.length]);

  const commitElements = useCallback(
    (next: AnnotationElement[]) => {
      setUndoStack((prev) => [...prev.slice(-29), elements]);
      setRedoStack([]);
      onChangeElements(next);
    },
    [elements, onChangeElements]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, elements]);
    setSelectedId(null);
    onChangeElements(previous);
  }, [undoStack, elements, onChangeElements]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, elements]);
    setSelectedId(null);
    onChangeElements(next);
  }, [redoStack, elements, onChangeElements]);

  const handleClearSlide = useCallback(() => {
    if (elements.length === 0) return;
    commitElements([]);
    setSelectedId(null);
  }, [elements.length, commitElements]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedId) return;
    commitElements(elements.filter((el) => el.id !== selectedId));
    setSelectedId(null);
  }, [selectedId, elements, commitElements]);

  const commitTextEditor = useCallback(() => {
    if (!textEditor) return;
    const trimmed = textEditor.value.trim();
    if (textEditor.id) {
      if (!trimmed) {
        commitElements(elements.filter((el) => el.id !== textEditor.id));
      } else {
        commitElements(
          elements.map((el) =>
            el.id === textEditor.id ? { ...el, text: trimmed, color: textEditor.color } : el
          )
        );
      }
    } else if (trimmed) {
      const newEl: AnnotationElement = {
        id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: textEditor.kind,
        x: textEditor.nx,
        y: textEditor.ny,
        text: trimmed,
        color: textEditor.color,
        strokeWidth,
      };
      commitElements([...elements, newEl]);
      setSelectedId(newEl.id);
    }
    setTextEditor(null);
  }, [textEditor, elements, commitElements, strokeWidth]);

  // Excalidraw keyboard shortcuts (when toolbar is visible and not typing in an input)
  useEffect(() => {
    if (!toolbarVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        handleDeleteSelected();
        return;
      }
      if (e.key === 'Escape') {
        if (selectedId) {
          setSelectedId(null);
        } else if (activeTool !== 'hand') {
          setActiveTool('hand');
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'v') setActiveTool('hand');
      else if (key === '1') setActiveTool('select');
      else if (key === '2') setActiveTool('rectangle');
      else if (key === '3') setActiveTool('diamond');
      else if (key === '4') setActiveTool('ellipse');
      else if (key === '5') setActiveTool('arrow');
      else if (key === '6') setActiveTool('line');
      else if (key === '7') setActiveTool('freedraw');
      else if (key === '8') setActiveTool('highlighter');
      else if (key === '9') setActiveTool('text');
      else if (key === 'n') setActiveTool('sticky');
      else if (key === '0') setActiveTool('eraser');
      else if (key === 'z') setActiveTool('laser');
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toolbarVisible, selectedId, activeTool, handleUndo, handleRedo, handleDeleteSelected]);

  const getNormalizedCoords = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) {
      return { nx: 0, ny: 0, px: 0, py: 0 };
    }
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    return {
      nx: Math.max(0, Math.min(1, px / rect.width)),
      ny: Math.max(0, Math.min(1, py / rect.height)),
      px,
      py,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool === 'hand') return;
    // Ignore pointer events originating from toolbar or inline text editor
    const target = e.target as HTMLElement;
    if (target.closest('[data-annotation-ui="true"]')) return;

    // Commit open text editor if clicking outside it
    if (textEditor) {
      commitTextEditor();
      return;
    }

    const { nx, ny, px, py } = getNormalizedCoords(e);

    if (activeTool === 'text' || activeTool === 'sticky') {
      e.preventDefault();
      setSelectedId(null);
      setTextEditor({
        id: null,
        kind: activeTool,
        nx: Math.min(0.84, nx),
        ny: Math.min(0.84, ny),
        value: '',
        color: activeTool === 'sticky' ? (strokeColor === '#0F172A' ? '#F59E0B' : strokeColor) : strokeColor,
      });
      return;
    }

    if (activeTool === 'select') {
      e.preventDefault();
      // Find topmost element hit
      for (let i = elements.length - 1; i >= 0; i--) {
        const el = elements[i];
        if (hitTestElement(el, px, py, stageSize.width, stageSize.height)) {
          setSelectedId(el.id);
          setDragState({
            elementId: el.id,
            startNx: nx,
            startNy: ny,
            originalElement: JSON.parse(JSON.stringify(el)),
          });
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
          return;
        }
      }
      setSelectedId(null);
      return;
    }

    if (activeTool === 'eraser') {
      e.preventDefault();
      setIsErasing(true);
      (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
      const hit = [...elements]
        .reverse()
        .find((el) => hitTestElement(el, px, py, stageSize.width, stageSize.height));
      if (hit) {
        commitElements(elements.filter((el) => el.id !== hit.id));
      }
      return;
    }

    if (activeTool === 'laser') {
      e.preventDefault();
      const trailId = `laser-${Date.now()}`;
      activeLaserIdRef.current = trailId;
      setLaserTrails((prev) => [...prev, { id: trailId, points: [{ x: nx, y: ny }], createdAt: Date.now() }]);
      (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
      return;
    }

    // Shape / Arrow / Line / Freedraw / Highlighter
    e.preventDefault();
    setSelectedId(null);
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);

    const newId = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (activeTool === 'freedraw' || activeTool === 'highlighter') {
      setDraftElement({
        id: newId,
        type: activeTool,
        x: nx,
        y: ny,
        points: [{ x: nx, y: ny }],
        color: strokeColor,
        strokeWidth: activeTool === 'highlighter' ? Math.max(16, strokeWidth * 3.8) : strokeWidth,
      });
    } else {
      setDraftElement({
        id: newId,
        type: activeTool,
        x: nx,
        y: ny,
        x2: nx,
        y2: ny,
        color: strokeColor,
        strokeWidth,
        filled: filledShapes,
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool === 'hand') return;
    const { nx, ny, px, py } = getNormalizedCoords(e);

    if (activeTool === 'laser' && activeLaserIdRef.current) {
      const id = activeLaserIdRef.current;
      setLaserTrails((prev) =>
        prev.map((t) =>
          t.id === id
            ? { ...t, points: [...t.points.slice(-45), { x: nx, y: ny }], createdAt: Date.now() }
            : t
        )
      );
      return;
    }

    if (activeTool === 'eraser' && isErasing) {
      const hit = [...elements]
        .reverse()
        .find((el) => hitTestElement(el, px, py, stageSize.width, stageSize.height));
      if (hit) {
        commitElements(elements.filter((el) => el.id !== hit.id));
      }
      return;
    }

    if (activeTool === 'select' && dragState) {
      const dx = nx - dragState.startNx;
      const dy = ny - dragState.startNy;
      const orig = dragState.originalElement;
      const moved: AnnotationElement = {
        ...orig,
        x: orig.x + dx,
        y: orig.y + dy,
        x2: orig.x2 !== undefined ? orig.x2 + dx : undefined,
        y2: orig.y2 !== undefined ? orig.y2 + dy : undefined,
        points: orig.points ? orig.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) : undefined,
      };
      onChangeElements(elements.map((el) => (el.id === dragState.elementId ? moved : el)));
      return;
    }

    if (!draftElement) return;

    if (draftElement.type === 'freedraw' || draftElement.type === 'highlighter') {
      const pts = draftElement.points || [];
      const last = pts[pts.length - 1];
      if (!last || Math.hypot((nx - last.x) * stageSize.width, (ny - last.y) * stageSize.height) >= 2.5) {
        setDraftElement({
          ...draftElement,
          points: [...pts, { x: nx, y: ny }],
        });
      }
    } else {
      let endX = nx;
      let endY = ny;
      // Hold Shift for square / circle / 45-deg snapped line
      if (e.shiftKey) {
        const dxPx = (nx - draftElement.x) * stageSize.width;
        const dyPx = (ny - draftElement.y) * stageSize.height;
        const side = Math.max(Math.abs(dxPx), Math.abs(dyPx));
        endX = draftElement.x + (Math.sign(dxPx) * side) / stageSize.width;
        endY = draftElement.y + (Math.sign(dyPx) * side) / stageSize.height;
      }
      setDraftElement({
        ...draftElement,
        x2: endX,
        y2: endY,
      });
    }
  };

  const handlePointerUp = () => {
    if (activeTool === 'laser') {
      activeLaserIdRef.current = null;
      return;
    }
    if (isErasing) {
      setIsErasing(false);
      return;
    }
    if (dragState) {
      setUndoStack((prev) => [
        ...prev.slice(-29),
        elements.map((el) => (el.id === dragState.elementId ? dragState.originalElement : el)),
      ]);
      setRedoStack([]);
      setDragState(null);
      return;
    }
    if (draftElement) {
      const dxPx = Math.abs(((draftElement.x2 ?? draftElement.x) - draftElement.x) * stageSize.width);
      const dyPx = Math.abs(((draftElement.y2 ?? draftElement.y) - draftElement.y) * stageSize.height);
      const isTinyShape =
        draftElement.type !== 'freedraw' &&
        draftElement.type !== 'highlighter' &&
        dxPx < 5 &&
        dyPx < 5;

      if (!isTinyShape) {
        commitElements([...elements, draftElement]);
      }
      setDraftElement(null);
    }
  };

  const isDrawingActive = activeTool !== 'hand';
  const renderedElements = draftElement ? [...elements, draftElement] : elements;
  const selectedElement = elements.find((el) => el.id === selectedId) || null;
  const selectedBox = selectedElement
    ? getElementBoundsPx(selectedElement, stageSize.width, stageSize.height)
    : null;

  const cursorClass =
    activeTool === 'hand'
      ? ''
      : activeTool === 'select'
      ? dragState
        ? 'cursor-grabbing'
        : 'cursor-default'
      : activeTool === 'text' || activeTool === 'sticky'
      ? 'cursor-text'
      : activeTool === 'eraser'
      ? 'cursor-cell'
      : 'cursor-crosshair';

  const renderSvgElement = (el: AnnotationElement) => {
    const w = stageSize.width;
    const h = stageSize.height;
    const x1 = el.x * w;
    const y1 = el.y * h;
    const x2 = (el.x2 ?? el.x) * w;
    const y2 = (el.y2 ?? el.y) * h;

    if (el.type === 'freedraw' || el.type === 'highlighter') {
      const d = buildSmoothPath(el.points || [], w, h);
      return (
        <path
          key={el.id}
          d={d}
          fill="none"
          stroke={el.color}
          strokeWidth={el.strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeOpacity={el.type === 'highlighter' ? 0.38 : 0.96}
        />
      );
    }

    if (el.type === 'rectangle') {
      const rx = Math.min(x1, x2);
      const ry = Math.min(y1, y2);
      const rw = Math.abs(x2 - x1);
      const rh = Math.abs(y2 - y1);
      return (
        <rect
          key={el.id}
          x={rx}
          y={ry}
          width={rw}
          height={rh}
          rx={10}
          ry={10}
          fill={el.filled ? el.color : 'none'}
          fillOpacity={el.filled ? 0.18 : 0}
          stroke={el.color}
          strokeWidth={el.strokeWidth}
          strokeLinejoin="round"
        />
      );
    }

    if (el.type === 'diamond') {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const pts = `${cx},${Math.min(y1, y2)} ${Math.max(x1, x2)},${cy} ${cx},${Math.max(y1, y2)} ${Math.min(x1, x2)},${cy}`;
      return (
        <polygon
          key={el.id}
          points={pts}
          fill={el.filled ? el.color : 'none'}
          fillOpacity={el.filled ? 0.18 : 0}
          stroke={el.color}
          strokeWidth={el.strokeWidth}
          strokeLinejoin="round"
        />
      );
    }

    if (el.type === 'ellipse') {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const rx = Math.abs(x2 - x1) / 2;
      const ry = Math.abs(y2 - y1) / 2;
      return (
        <ellipse
          key={el.id}
          cx={cx}
          cy={cy}
          rx={rx}
          ry={ry}
          fill={el.filled ? el.color : 'none'}
          fillOpacity={el.filled ? 0.18 : 0}
          stroke={el.color}
          strokeWidth={el.strokeWidth}
        />
      );
    }

    if (el.type === 'line') {
      return (
        <line
          key={el.id}
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={el.color}
          strokeWidth={el.strokeWidth}
          strokeLinecap="round"
        />
      );
    }

    if (el.type === 'arrow') {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = Math.max(14, el.strokeWidth * 3.8);
      const wing1X = x2 - headLen * Math.cos(angle - Math.PI / 6);
      const wing1Y = y2 - headLen * Math.sin(angle - Math.PI / 6);
      const wing2X = x2 - headLen * Math.cos(angle + Math.PI / 6);
      const wing2Y = y2 - headLen * Math.sin(angle + Math.PI / 6);
      return (
        <g key={el.id}>
          <line
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={el.color}
            strokeWidth={el.strokeWidth}
            strokeLinecap="round"
          />
          <polyline
            points={`${wing1X},${wing1Y} ${x2},${y2} ${wing2X},${wing2Y}`}
            fill="none"
            stroke={el.color}
            strokeWidth={el.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    }

    return null;
  };

  return (
    <div
      ref={containerRef}
      id="live-annotation-overlay"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className={`absolute inset-0 z-20 overflow-hidden touch-none ${
        isDrawingActive ? `pointer-events-auto ${cursorClass}` : 'pointer-events-none'
      }`}
    >
      {/* Vector Annotation SVG Layer */}
      {!annotationsHidden && (
        <svg
          width={stageSize.width}
          height={stageSize.height}
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          {renderedElements.map(renderSvgElement)}

          {/* Active Laser Pointer Trails */}
          {laserTrails.map((trail) => {
            const d = buildSmoothPath(trail.points, stageSize.width, stageSize.height);
            const last = trail.points[trail.points.length - 1];
            return (
              <g key={trail.id}>
                <path
                  d={d}
                  fill="none"
                  stroke="#EF4444"
                  strokeWidth={10}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeOpacity={0.28}
                />
                <path
                  d={d}
                  fill="none"
                  stroke="#F87171"
                  strokeWidth={4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeOpacity={0.95}
                />
                {last && (
                  <circle
                    cx={last.x * stageSize.width}
                    cy={last.y * stageSize.height}
                    r={6}
                    fill="#EF4444"
                  />
                )}
              </g>
            );
          })}

          {/* Selection Bounding Box */}
          {selectedBox && activeTool === 'select' && (
            <rect
              x={selectedBox.x}
              y={selectedBox.y}
              width={selectedBox.width}
              height={selectedBox.height}
              rx={8}
              fill="rgba(59,130,246,0.06)"
              stroke="#60A5FA"
              strokeWidth={1.75}
              strokeDasharray="6 4"
            />
          )}
        </svg>
      )}

      {/* Text Labels & Sticky Notes Layer */}
      {!annotationsHidden &&
        elements
          .filter((el) => (el.type === 'text' || el.type === 'sticky') && el.id !== textEditor?.id)
          .map((el) => {
            const leftPx = el.x * stageSize.width;
            const topPx = el.y * stageSize.height;
            const isSel = selectedId === el.id && activeTool === 'select';

            if (el.type === 'sticky') {
              const bgStyle =
                el.color === '#F59E0B'
                  ? 'bg-amber-300 text-slate-950 border-amber-400'
                  : el.color === '#10B981'
                  ? 'bg-emerald-300 text-slate-950 border-emerald-400'
                  : el.color === '#3B82F6'
                  ? 'bg-sky-300 text-slate-950 border-sky-400'
                  : el.color === '#EF4444'
                  ? 'bg-rose-300 text-slate-950 border-rose-400'
                  : el.color === '#A855F7'
                  ? 'bg-violet-300 text-slate-950 border-violet-400'
                  : 'bg-white text-slate-950 border-slate-300';

              return (
                <div
                  key={el.id}
                  onDoubleClick={(e) => {
                    if (activeTool !== 'select' && activeTool !== 'sticky') return;
                    e.stopPropagation();
                    setTextEditor({
                      id: el.id,
                      kind: 'sticky',
                      nx: el.x,
                      ny: el.y,
                      value: el.text || '',
                      color: el.color,
                    });
                  }}
                  style={{ left: `${leftPx}px`, top: `${topPx}px` }}
                  className={`absolute w-56 min-h-[112px] p-3.5 rounded-xl border shadow-xl font-sans text-sm font-semibold leading-snug whitespace-pre-wrap break-words ${bgStyle} ${
                    isSel ? 'ring-2 ring-blue-400' : ''
                  } ${activeTool === 'select' ? 'pointer-events-auto cursor-grab' : 'pointer-events-none'}`}
                >
                  {el.text}
                </div>
              );
            }

            return (
              <div
                key={el.id}
                onDoubleClick={(e) => {
                  if (activeTool !== 'select' && activeTool !== 'text') return;
                  e.stopPropagation();
                  setTextEditor({
                    id: el.id,
                    kind: 'text',
                    nx: el.x,
                    ny: el.y,
                    value: el.text || '',
                    color: el.color,
                  });
                }}
                style={{
                  left: `${leftPx}px`,
                  top: `${topPx}px`,
                  color: el.color,
                }}
                className={`absolute max-w-md px-2.5 py-1 rounded-lg bg-slate-950/65 backdrop-blur-xs text-base sm:text-xl font-extrabold leading-snug whitespace-pre-wrap break-words shadow-sm ${
                  isSel ? 'ring-2 ring-blue-400' : ''
                } ${activeTool === 'select' ? 'pointer-events-auto cursor-grab' : 'pointer-events-none'}`}
              >
                {el.text}
              </div>
            );
          })}

      {/* Inline Text / Sticky Note Editor */}
      {textEditor && (
        <div
          data-annotation-ui="true"
          style={{
            left: `${Math.min(stageSize.width - 270, Math.max(16, textEditor.nx * stageSize.width))}px`,
            top: `${Math.min(stageSize.height - 150, Math.max(72, textEditor.ny * stageSize.height))}px`,
          }}
          className="absolute z-40 pointer-events-auto w-64 rounded-2xl bg-slate-900 border border-blue-400/70 shadow-2xl p-2.5 space-y-2"
        >
          <textarea
            autoFocus
            rows={3}
            value={textEditor.value}
            onChange={(e) => setTextEditor({ ...textEditor, value: e.target.value })}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') {
                setTextEditor(null);
              } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                commitTextEditor();
              }
            }}
            placeholder={
              textEditor.kind === 'sticky'
                ? 'Yapışkan notunuzu yazın...'
                : 'Slayt üzerine metin notu yazın...'
            }
            className="w-full p-2 rounded-xl bg-slate-950 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-hidden focus:ring-2 focus:ring-blue-500 resize-none font-medium"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-400">Ctrl+Enter kaydet</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTextEditor(null)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-300 cursor-pointer"
                title="İptal"
              >
                <X className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={commitTextEditor}
                className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Ekle</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EXCALIDRAW-STYLE FLOATING TOP TOOLBAR */}
      {toolbarVisible && (
        <div
          data-annotation-ui="true"
          className="absolute top-3 left-1/2 -translate-x-1/2 z-30 pointer-events-auto flex flex-col items-center gap-2 max-w-[96vw]"
        >
          {/* Main Tool Dock */}
          <div className="flex items-center gap-0.5 sm:gap-1 px-2 py-1.5 rounded-2xl bg-slate-900/95 backdrop-blur-md border border-white/15 shadow-2xl overflow-x-auto max-w-full">
            {TOOLS.map((tool, idx) => {
              const Icon = tool.icon;
              const active = activeTool === tool.id;
              return (
                <React.Fragment key={tool.id}>
                  {(idx === 1 || idx === 9 || idx === 11) && (
                    <div className="w-px h-5 bg-white/10 mx-0.5 shrink-0" />
                  )}
                  <button
                    type="button"
                    id={`excalidraw-tool-${tool.id}`}
                    onClick={() => {
                      if (textEditor) commitTextEditor();
                      setActiveTool(tool.id);
                      if (tool.id !== 'select') setSelectedId(null);
                    }}
                    title={`${tool.label}${tool.shortcut ? ` (${tool.shortcut})` : ''}`}
                    className={`relative w-9 h-9 rounded-xl flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {tool.shortcut && (
                      <span
                        className={`absolute bottom-0.5 right-1 text-[8px] font-mono font-bold leading-none ${
                          active ? 'text-blue-100' : 'text-slate-500'
                        }`}
                      >
                        {tool.shortcut}
                      </span>
                    )}
                  </button>
                </React.Fragment>
              );
            })}

            <div className="w-px h-5 bg-white/10 mx-1 shrink-0" />

            {/* Undo / Redo / Hide / Clear */}
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="Geri Al (Ctrl+Z)"
              className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed shrink-0 cursor-pointer"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="İleri Al (Ctrl+Shift+Z)"
              className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed shrink-0 cursor-pointer"
            >
              <Redo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setAnnotationsHidden((prev) => !prev)}
              title={annotationsHidden ? 'Çizimleri Göster' : 'Çizimleri Gizle'}
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                annotationsHidden
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              {annotationsHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
            <button
              type="button"
              disabled={elements.length === 0}
              onClick={handleClearSlide}
              title="Bu Slayttaki Çizimleri Temizle"
              className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-300 hover:bg-rose-500/20 hover:text-rose-400 disabled:opacity-30 disabled:cursor-not-allowed shrink-0 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          {/* Secondary Style Bar (Visible when any drawing/text/select tool is active) */}
          {isDrawingActive && activeTool !== 'laser' && activeTool !== 'eraser' && (
            <div className="flex flex-wrap items-center justify-center gap-2.5 px-3 py-1.5 rounded-xl bg-slate-900/92 backdrop-blur-md border border-white/10 shadow-xl text-xs">
              {/* Color Swatches */}
              <div className="flex items-center gap-1.5">
                {COLORS.map((c) => {
                  const isSelColor = strokeColor === c.hex;
                  return (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.label}
                      onClick={() => {
                        setStrokeColor(c.hex);
                        if (selectedId) {
                          commitElements(
                            elements.map((el) => (el.id === selectedId ? { ...el, color: c.hex } : el))
                          );
                        }
                      }}
                      className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
                        isSelColor
                          ? 'scale-115 ring-2 ring-blue-400 border-white'
                          : 'border-white/30 hover:scale-110'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  );
                })}
              </div>

              <div className="w-px h-4 bg-white/15" />

              {/* Stroke Width Selector */}
              <div className="flex items-center gap-1">
                {STROKE_WIDTHS.map((sw) => (
                  <button
                    key={sw.value}
                    type="button"
                    onClick={() => {
                      setStrokeWidth(sw.value);
                      if (selectedId) {
                        commitElements(
                          elements.map((el) =>
                            el.id === selectedId ? { ...el, strokeWidth: sw.value } : el
                          )
                        );
                      }
                    }}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      strokeWidth === sw.value
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {sw.label}
                  </button>
                ))}
              </div>

              {/* Fill Toggle for Closed Shapes */}
              {(activeTool === 'rectangle' || activeTool === 'diamond' || activeTool === 'ellipse') && (
                <>
                  <div className="w-px h-4 bg-white/15" />
                  <button
                    type="button"
                    onClick={() => setFilledShapes((prev) => !prev)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      filledShapes
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {filledShapes ? 'Dolgulu' : 'Şeffaf İç'}
                  </button>
                </>
              )}

              {/* Delete Selected Button */}
              {selectedId && activeTool === 'select' && (
                <>
                  <div className="w-px h-4 bg-white/15" />
                  <button
                    type="button"
                    onClick={handleDeleteSelected}
                    className="px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Seçiliyi Sil</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
