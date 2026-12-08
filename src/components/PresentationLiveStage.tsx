import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import QRCode from 'qrcode';
import {
  ChevronLeft,
  ChevronRight,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  QrCode,
  Maximize2,
  Minimize2,
  X,
  RotateCcw,
  Columns2,
  Monitor,
  BarChart2,
  Users,
  SlidersHorizontal,
  Radio,
  PenTool,
  Camera,
  CameraOff,
} from 'lucide-react';
import {
  Presentation,
  PresentationSlideResponse,
  LivePresentationState,
  SlideDisplayLayout,
} from '../types';
import { buildGoogleSlideEmbedUrl } from '../utils/googleSlides';
import {
  SlideVisualizationRouter,
  computeClientSlideStats,
  getInteractionLabel,
} from './SlideVisualizations';
import { LiveAnnotationOverlay, AnnotationElement } from './LiveAnnotationOverlay';
import { PresenterWebcamBubble } from './PresenterWebcamBubble';

interface PresentationLiveStageProps {
  presentation: Presentation;
  liveState: LivePresentationState;
  responses: PresentationSlideResponse[];
  sessionCode: string;
  participantCount: number;
  onUpdateLiveState: (patch: Partial<LivePresentationState>) => Promise<boolean>;
  onResetSlideResponses: (presentationId: string, slideId: string) => Promise<boolean>;
  onHighlightResponse: (presentationId: string, responseId: string) => Promise<boolean>;
  onDeleteResponse: (presentationId: string, responseId: string) => Promise<boolean>;
  onExitStage: (stopLiveSession: boolean) => void;
}

export const PresentationLiveStage: React.FC<PresentationLiveStageProps> = ({
  presentation,
  liveState,
  responses,
  sessionCode,
  participantCount,
  onUpdateLiveState,
  onResetSlideResponses,
  onHighlightResponse,
  onDeleteResponse,
  onExitStage,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const mainStageRef = useRef<HTMLElement>(null);
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [showNativeControls, setShowNativeControls] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [showAnnotationToolbar, setShowAnnotationToolbar] = useState(true);
  const [isEditingAnnotationText, setIsEditingAnnotationText] = useState(false);
  const [showWebcam, setShowWebcam] = useState(true);

  // Per-slide annotations (drawings, shapes, arrows, text & sticky notes) persisted per presentation
  const storageKey = `meeting_pres_annotations_${presentation.id}`;
  const [annotationsBySlide, setAnnotationsBySlide] = useState<Record<string, AnnotationElement[]>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const saved = localStorage.getItem(storageKey);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(annotationsBySlide));
    } catch {
      // ignore storage quota errors
    }
  }, [storageKey, annotationsBySlide]);

  const slides = presentation.slides || [];
  const safeIndex = Math.max(0, Math.min(slides.length - 1, liveState.currentSlideIndex || 0));
  const currentSlide = slides[safeIndex] || null;

  const joinUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return window.location.origin;
  }, []);

  const joinDisplayHost = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return window.location.host;
  }, []);

  // Generate QR code data URL once when modal opens or origin is available
  useEffect(() => {
    if (!joinUrl) return;
    QRCode.toDataURL(joinUrl, {
      width: 280,
      margin: 2,
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [joinUrl]);

  // Reset confirmation resets when slide changes
  useEffect(() => {
    setConfirmReset(false);
  }, [currentSlide?.id]);

  // Listen for fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && stageRef.current) {
        await stageRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be blocked in sandboxed iframe; ignore gracefully
    }
  }, []);

  const goToSlide = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(slides.length - 1, nextIndex));
      if (clamped === safeIndex) return;
      onUpdateLiveState({
        currentSlideIndex: clamped,
        displayLayoutOverride: null,
      });
    },
    [slides.length, safeIndex, onUpdateLiveState]
  );

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditingAnnotationText) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        goToSlide(safeIndex + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goToSlide(safeIndex - 1);
      } else if (e.key === 'Escape') {
        if (showQrModal) {
          setShowQrModal(false);
        }
      } else if (e.key === 'q' || e.key === 'Q') {
        setShowQrModal((prev) => !prev);
      } else if (e.key === 'l' || e.key === 'L') {
        onUpdateLiveState({ votingLocked: !liveState.votingLocked });
      } else if (e.key === 'h' || e.key === 'H') {
        onUpdateLiveState({ showResultsOnScreen: !liveState.showResultsOnScreen });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    goToSlide,
    safeIndex,
    showQrModal,
    isEditingAnnotationText,
    liveState.votingLocked,
    liveState.showResultsOnScreen,
    onUpdateLiveState,
  ]);

  const currentStats = useMemo(
    () => computeClientSlideStats(currentSlide, responses, presentation.id),
    [currentSlide, responses, presentation.id]
  );

  const hasGoogleSlide = currentSlide?.kind === 'google_slide';
  const hasInteraction = Boolean(currentSlide?.interaction);

  const effectiveLayout: SlideDisplayLayout = useMemo(() => {
    if (!hasInteraction) return 'slide_only';
    if (!hasGoogleSlide) return 'full_results';
    if (liveState.displayLayoutOverride) return liveState.displayLayoutOverride;
    return currentSlide?.interaction?.displayLayout || 'split';
  }, [hasInteraction, hasGoogleSlide, liveState.displayLayoutOverride, currentSlide]);

  const embedUrl = useMemo(() => {
    if (!hasGoogleSlide || !currentSlide) return '';
    return buildGoogleSlideEmbedUrl(presentation, currentSlide, showNativeControls);
  }, [hasGoogleSlide, presentation, currentSlide, showNativeControls]);

  const handleResetConfirm = async () => {
    if (!currentSlide) return;
    if (!confirmReset) {
      setConfirmReset(true);
      setTimeout(() => setConfirmReset(false), 4000);
      return;
    }
    await onResetSlideResponses(presentation.id, currentSlide.id);
    setConfirmReset(false);
  };

  return (
    <div
      ref={stageRef}
      id="presentation-live-stage"
      className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col select-none"
    >
      {/* Top Presenter Bar */}
      <header className="h-14 px-4 sm:px-6 border-b border-white/10 bg-slate-950/95 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
            <Radio className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-white truncate">{presentation.title}</h1>
            <p className="text-[11px] text-slate-400 font-medium truncate tabular-nums">
              Slayt {safeIndex + 1} / {slides.length}
              {currentSlide ? ` · ${currentSlide.title}` : ''}
              {hasInteraction ? ` · ${getInteractionLabel(currentSlide?.interaction?.type)}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Join Instructions */}
          <div className="hidden md:flex items-center gap-3 px-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/10 text-xs">
            <span className="text-slate-400">Katıl:</span>
            <span className="font-mono font-semibold text-white">{joinDisplayHost}</span>
            {sessionCode && (
              <>
                <span className="text-slate-600">·</span>
                <span className="font-mono font-bold text-blue-400">#{sessionCode}</span>
              </>
            )}
          </div>

          <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-300 font-mono tabular-nums px-2">
            <Users className="w-3.5 h-3.5 text-slate-400" />
            <span>{participantCount}</span>
          </div>

          <button
            type="button"
            id="toggle-webcam-bubble-btn"
            onClick={() => setShowWebcam((prev) => !prev)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showWebcam
                ? 'bg-emerald-600 text-white'
                : 'bg-white/10 hover:bg-white/15 text-slate-100'
            }`}
            title={showWebcam ? 'Sunucu Kamerasını Kapat' : 'Sunucu Kamerasını Aç'}
          >
            {showWebcam ? <Camera className="w-3.5 h-3.5" /> : <CameraOff className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">Kamera</span>
          </button>

          <button
            type="button"
            id="toggle-annotation-toolbar-btn"
            onClick={() => setShowAnnotationToolbar((prev) => !prev)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showAnnotationToolbar
                ? 'bg-blue-600 text-white'
                : 'bg-white/10 hover:bg-white/15 text-slate-100'
            }`}
            title="Çizim ve Not Araç Çubuğunu Aç / Kapat"
          >
            <PenTool className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Çizim &amp; Not</span>
          </button>

          <button
            type="button"
            onClick={() => setShowQrModal((prev) => !prev)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showQrModal
                ? 'bg-blue-600 text-white'
                : 'bg-white/10 hover:bg-white/15 text-slate-100'
            }`}
            title="Katılım QR Kodu (Q)"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">QR Kod</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-2 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 transition-colors shrink-0 cursor-pointer"
            title={isFullscreen ? 'Tam Ekrandan Çık' : 'Tam Ekran'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => onExitStage(false)}
            className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            title="Canlı sunumu arka planda açık bırakıp panele dön"
          >
            Panele Dön
          </button>

          <button
            type="button"
            onClick={() => onExitStage(true)}
            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Sunumu Bitir</span>
          </button>
        </div>
      </header>

      {/* Main Stage Area */}
      <main
        ref={mainStageRef}
        className="relative flex-1 min-h-0 p-4 sm:p-6 pt-16 sm:pt-16 flex items-center justify-center overflow-hidden"
      >
        {!currentSlide ? (
          <div className="text-center text-slate-400 text-sm">
            Bu sunumda gösterilecek slayt bulunmuyor.
          </div>
        ) : effectiveLayout === 'slide_only' && hasGoogleSlide ? (
          /* FULL 16:9 GOOGLE SLIDE */
          <div className="w-full h-full max-w-6xl flex flex-col items-center justify-center">
            <div className="w-full aspect-video max-h-full rounded-2xl overflow-hidden bg-black border border-white/10 shadow-2xl">
              <iframe
                key={embedUrl}
                src={embedUrl}
                title={currentSlide.title}
                className="w-full h-full border-0"
                allowFullScreen
                referrerPolicy="no-referrer"
                sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
              />
            </div>
          </div>
        ) : effectiveLayout === 'split' && hasGoogleSlide && hasInteraction ? (
          /* SPLIT VIEW: GOOGLE SLIDE LEFT + LIVE INTERACTIVE RESULTS RIGHT */
          <div className="w-full h-full max-w-[1600px] grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch min-h-0">
            <div className="lg:col-span-7 flex flex-col justify-center min-h-0">
              <div className="w-full aspect-video max-h-full rounded-2xl overflow-hidden bg-black border border-white/10 shadow-2xl">
                <iframe
                  key={embedUrl}
                  src={embedUrl}
                  title={currentSlide.title}
                  className="w-full h-full border-0"
                  allowFullScreen
                  referrerPolicy="no-referrer"
                  sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
                />
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col rounded-2xl bg-slate-900/90 border border-white/10 p-5 sm:p-6 overflow-y-auto min-h-0">
              <div className="mb-4 pb-4 border-b border-white/10">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400 font-medium mb-1.5">
                  <span>{getInteractionLabel(currentSlide.interaction?.type)}</span>
                  <span className="font-mono font-bold tabular-nums text-blue-400">
                    {currentStats?.totalResponses || 0} yanıt
                    {liveState.votingLocked ? ' · Kilitli' : ' · Canlı'}
                  </span>
                </div>
                <h2 className="text-lg sm:text-xl font-extrabold text-white leading-snug">
                  {currentSlide.interaction?.question}
                </h2>
                {currentSlide.interaction?.subtitle && (
                  <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                    {currentSlide.interaction.subtitle}
                  </p>
                )}
              </div>

              <div className="flex-1 flex flex-col justify-center min-h-0">
                <SlideVisualizationRouter
                  slide={currentSlide}
                  stats={currentStats}
                  showResults={liveState.showResultsOnScreen}
                  theme="dark"
                  compact={
                    currentSlide.interaction?.type === 'open_ended' ||
                    currentSlide.interaction?.type === 'contact_form'
                  }
                  onToggleHighlight={(responseId) =>
                    onHighlightResponse(presentation.id, responseId)
                  }
                  onDeleteResponse={(responseId) =>
                    onDeleteResponse(presentation.id, responseId)
                  }
                />
              </div>
            </div>
          </div>
        ) : (
          /* FULL-SCREEN INTERACTIVE RESULTS SLIDE */
          <div className="w-full h-full max-w-5xl flex flex-col justify-between rounded-3xl bg-slate-900/85 border border-white/10 p-6 sm:p-10 overflow-y-auto">
            <div className="space-y-2 mb-6">
              <div className="flex items-center justify-between gap-4 text-xs text-slate-400 font-medium">
                <span>
                  {getInteractionLabel(currentSlide.interaction?.type)}
                  {liveState.votingLocked ? ' · Oylama Kilitli' : ' · Telefonunuzdan yanıtlayın'}
                </span>
                <span className="font-mono font-bold tabular-nums text-blue-400">
                  {currentStats?.totalResponses || 0} yanıt · {currentStats?.uniqueParticipants || 0} katılımcı
                </span>
              </div>
              <h2 className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight leading-tight">
                {currentSlide.interaction?.question || currentSlide.title}
              </h2>
              {currentSlide.interaction?.subtitle && (
                <p className="text-sm sm:text-base text-slate-400 max-w-3xl">
                  {currentSlide.interaction.subtitle}
                </p>
              )}
            </div>

            <div className="flex-1 flex flex-col justify-center min-h-0">
              <SlideVisualizationRouter
                slide={currentSlide}
                stats={currentStats}
                showResults={liveState.showResultsOnScreen}
                theme="dark"
                onToggleHighlight={(responseId) =>
                  onHighlightResponse(presentation.id, responseId)
                }
                onDeleteResponse={(responseId) =>
                  onDeleteResponse(presentation.id, responseId)
                }
              />
            </div>
          </div>
        )}

        {/* Excalidraw-Style Transparent Drawing, Shapes & Notes Overlay */}
        {currentSlide && (
          <LiveAnnotationOverlay
            slideId={currentSlide.id}
            elements={annotationsBySlide[currentSlide.id] || []}
            onChangeElements={(nextElements) => {
              setAnnotationsBySlide((prev) => ({
                ...prev,
                [currentSlide.id]: nextElements,
              }));
            }}
            toolbarVisible={showAnnotationToolbar}
            onEditingTextChange={setIsEditingAnnotationText}
          />
        )}

        {/* Draggable Circular Presenter Webcam with Real-time Background Removal */}
        {showWebcam && (
          <PresenterWebcamBubble
            stageBoundsRef={mainStageRef}
            onClose={() => setShowWebcam(false)}
          />
        )}
      </main>

      {/* Bottom Presenter Control Bar */}
      <footer className="px-4 sm:px-6 py-3 border-t border-white/10 bg-slate-900/95 flex flex-wrap items-center justify-between gap-3 shrink-0">
        {/* Slide Navigation */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={safeIndex <= 0}
            onClick={() => goToSlide(safeIndex - 1)}
            className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-35 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Önceki</span>
          </button>

          <select
            aria-label="Slayt seçin"
            value={safeIndex}
            onChange={(e) => goToSlide(Number(e.target.value))}
            className="px-3 py-2 rounded-xl bg-slate-800 border border-white/10 text-xs font-semibold text-white max-w-[200px] sm:max-w-[260px] focus:outline-hidden focus:ring-2 focus:ring-blue-500 cursor-pointer"
          >
            {slides.map((s, idx) => (
              <option key={s.id} value={idx}>
                {idx + 1}. {s.title} {s.interaction ? `(${getInteractionLabel(s.interaction.type)})` : ''}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={safeIndex >= slides.length - 1}
            onClick={() => goToSlide(safeIndex + 1)}
            className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-35 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Sonraki</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Live Interaction Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {hasGoogleSlide && hasInteraction && (
            <div className="flex items-center bg-slate-800 p-0.5 rounded-xl border border-white/10 text-xs">
              <button
                type="button"
                onClick={() => onUpdateLiveState({ displayLayoutOverride: 'split' })}
                className={`px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  effectiveLayout === 'split'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span>Yan Yana</span>
              </button>
              <button
                type="button"
                onClick={() => onUpdateLiveState({ displayLayoutOverride: 'full_results' })}
                className={`px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  effectiveLayout === 'full_results'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <BarChart2 className="w-3.5 h-3.5" />
                <span>Tam Ekran Sonuç</span>
              </button>
              <button
                type="button"
                onClick={() => onUpdateLiveState({ displayLayoutOverride: 'slide_only' })}
                className={`px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  effectiveLayout === 'slide_only'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Sadece Slayt</span>
              </button>
            </div>
          )}

          {hasInteraction && (
            <>
              <button
                type="button"
                onClick={() => onUpdateLiveState({ votingLocked: !liveState.votingLocked })}
                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  liveState.votingLocked
                    ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                    : 'bg-white/10 hover:bg-white/15 text-slate-100'
                }`}
                title="Oylamayı Kilitle / Aç (L)"
              >
                {liveState.votingLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                <span>{liveState.votingLocked ? 'Oylama Kilitli' : 'Oylamayı Kilitle'}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateLiveState({ showResultsOnScreen: !liveState.showResultsOnScreen })
                }
                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  !liveState.showResultsOnScreen
                    ? 'bg-slate-700 text-white border border-white/20'
                    : 'bg-white/10 hover:bg-white/15 text-slate-100'
                }`}
                title="Sonuçları Gizle / Göster (H)"
              >
                {liveState.showResultsOnScreen ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{liveState.showResultsOnScreen ? 'Sonuçları Gizle' : 'Sonuçları Göster'}</span>
              </button>

              <button
                type="button"
                onClick={handleResetConfirm}
                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  confirmReset
                    ? 'bg-rose-600 text-white hover:bg-rose-700'
                    : 'bg-white/10 hover:bg-white/15 text-slate-200'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{confirmReset ? 'Emin misiniz? Sıfırla' : 'Yanıtları Sıfırla'}</span>
              </button>
            </>
          )}

          {hasGoogleSlide && (
            <button
              type="button"
              onClick={() => setShowNativeControls((prev) => !prev)}
              className={`px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showNativeControls
                  ? 'bg-blue-600 text-white'
                  : 'bg-white/10 hover:bg-white/15 text-slate-300'
              }`}
              title="Google Slides alt çubuğunu göster/gizle"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Google Kontrolleri</span>
            </button>
          )}
        </div>
      </footer>

      {/* QR Code Overlay Modal */}
      {showQrModal && (
        <div
          className="fixed inset-0 z-60 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowQrModal(false)}
        >
          <div
            className="bg-white text-slate-900 rounded-3xl p-6 sm:p-8 max-w-sm w-full shadow-2xl text-center space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base text-slate-900">Telefondan Katıl</h3>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {qrDataUrl ? (
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 inline-block mx-auto">
                <img src={qrDataUrl} alt="Katılım QR Kodu" className="w-56 h-56 mx-auto" />
              </div>
            ) : (
              <div className="w-56 h-56 mx-auto rounded-2xl bg-slate-100 flex items-center justify-center text-xs text-slate-400">
                QR hazırlanıyor...
              </div>
            )}

            <div className="space-y-1">
              <p className="text-xs text-slate-500 font-medium">
                Kameranızla QR kodu okutun veya tarayıcıdan açın:
              </p>
              <p className="font-mono text-sm font-bold text-blue-700 break-all">{joinUrl}</p>
              {sessionCode && (
                <p className="text-xs text-slate-600 font-semibold pt-1">
                  Oturum Kodu: <span className="font-mono font-extrabold text-slate-900">#{sessionCode}</span>
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
