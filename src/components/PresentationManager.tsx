import React, { useState, useEffect, useMemo } from 'react';
import {
  Presentation as PresentationIcon,
  Plus,
  Play,
  Pencil,
  Trash2,
  ArrowLeft,
  Save,
  Check,
  Cloud,
  BarChart3,
  MessageSquareQuote,
  Monitor,
  ChevronUp,
  ChevronDown,
  Copy,
  Link2,
  Columns2,
  BarChart2,
  AlertCircle,
  CheckCircle2,
  X,
  Radio,
  Sparkles,
  SlidersHorizontal,
  RefreshCw,
  Loader2,
  Star,
  Contact,
} from 'lucide-react';
import {
  Presentation,
  PresentationSlide,
  PresentationSlideResponse,
  LivePresentationState,
  SlideInteractionType,
  SlideDisplayLayout,
} from '../types';
import {
  parseGoogleSlidesInput,
  sanitizeGoogleSlideObjectId,
  buildGoogleSlideEmbedUrl,
} from '../utils/googleSlides';
import {
  SlideVisualizationRouter,
  computeClientSlideStats,
  getInteractionLabel,
} from './SlideVisualizations';

export interface InspectedGoogleSlide {
  googleSlideNumber: number;
  googleSlideObjectId: string;
  title: string;
}

export interface InspectGoogleSlidesResult {
  success: boolean;
  presentationTitle?: string;
  slides?: InspectedGoogleSlide[];
  isPrivate?: boolean;
  error?: string;
}

interface PresentationManagerProps {
  presentations: Presentation[];
  presentationResponses: PresentationSlideResponse[];
  livePresentation: LivePresentationState;
  onInspectGoogleSlides: (googleSlidesUrl: string) => Promise<InspectGoogleSlidesResult>;
  onCreatePresentation: (payload: {
    title: string;
    description?: string;
    googleSlidesUrl: string;
    slideCount?: number;
    slides?: PresentationSlide[];
  }) => Promise<Presentation | null>;
  onUpdatePresentation: (
    id: string,
    payload: {
      title?: string;
      description?: string;
      googleSlidesUrl?: string;
      slides?: PresentationSlide[];
    }
  ) => Promise<Presentation | null>;
  onSyncPresentation: (
    id: string,
    googleSlidesUrl?: string
  ) => Promise<{ presentation: Presentation | null; syncedCount?: number; error?: string }>;
  onDeletePresentation: (id: string) => Promise<boolean>;
  onStartLivePresentation: (presentationId: string, slideIndex?: number) => Promise<boolean>;
  onStopLivePresentation: () => Promise<boolean>;
  onOpenLiveStage: () => void;
}

function createDefaultInteraction(
  type: SlideInteractionType,
  kind: 'google_slide' | 'interactive'
) {
  const defaultLayout: SlideDisplayLayout = kind === 'google_slide' ? 'split' : 'full_results';
  if (type === 'word_cloud') {
    return {
      type,
      question: 'Bu slaytı tek bir kelimeyle nasıl özetlersiniz?',
      subtitle: 'En fazla 3 kelime gönderebilirsiniz.',
      maxEntries: 3,
      displayLayout: defaultLayout,
    };
  }
  if (type === 'multiple_choice') {
    return {
      type,
      question: 'Aşağıdaki seçeneklerden hangisi size daha yakın?',
      subtitle: '',
      options: ['Seçenek A', 'Seçenek B', 'Seçenek C'],
      allowMultiple: false,
      displayLayout: defaultLayout,
    };
  }
  if (type === 'rating') {
    return {
      type,
      question: 'Bu bölümü 5 yıldız üzerinden nasıl değerlendirirsiniz?',
      subtitle: 'Yıldızlara dokunarak puanınızı verin.',
      ratingLabels: { min: 'Geliştirilmeli', max: 'Mükemmel' },
      displayLayout: defaultLayout,
    };
  }
  if (type === 'contact_form') {
    return {
      type,
      question: 'İletişim Bilgilerinizi Paylaşın',
      subtitle: 'Sunum materyalleri ve takip iletişimi için bilgilerinizi bırakabilirsiniz.',
      displayLayout: defaultLayout,
    };
  }
  return {
    type,
    question: 'Bu konu hakkındaki görüş veya sorunuz nedir?',
    subtitle: 'Yanıtlarınız canlı olarak ekranda paylaşılacaktır.',
    allowMultiple: true,
    displayLayout: defaultLayout,
  };
}

export const PresentationManager: React.FC<PresentationManagerProps> = ({
  presentations,
  presentationResponses,
  livePresentation,
  onInspectGoogleSlides,
  onCreatePresentation,
  onUpdatePresentation,
  onSyncPresentation,
  onDeletePresentation,
  onStartLivePresentation,
  onStopLivePresentation,
  onOpenLiveStage,
}) => {
  // List vs Studio Editor view
  const [editingPresentationId, setEditingPresentationId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftGoogleUrl, setDraftGoogleUrl] = useState('');
  const [draftSlides, setDraftSlides] = useState<PresentationSlide[]>([]);
  const [selectedSlideId, setSelectedSlideId] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncingSlides, setIsSyncingSlides] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [studioError, setStudioError] = useState<string | null>(null);
  const [showDeckSettings, setShowDeckSettings] = useState(false);
  const [showNativePreviewControls, setShowNativePreviewControls] = useState(false);

  // Create Modal State
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [titleEditedManually, setTitleEditedManually] = useState(false);
  const [newDescription, setNewDescription] = useState('');
  const [newGoogleUrl, setNewGoogleUrl] = useState('');
  const [fallbackSlideCount, setFallbackSlideCount] = useState(5);
  const [isInspectingUrl, setIsInspectingUrl] = useState(false);
  const [inspectedSlides, setInspectedSlides] = useState<InspectedGoogleSlide[] | null>(null);
  const [inspectWarning, setInspectWarning] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Delete confirmation state (no window.confirm)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const activePresentation = useMemo(
    () => presentations.find((p) => p.id === editingPresentationId) || null,
    [presentations, editingPresentationId]
  );

  // Open Studio Editor for a presentation
  const openStudio = (pres: Presentation) => {
    setEditingPresentationId(pres.id);
    setDraftTitle(pres.title);
    setDraftDescription(pres.description || '');
    setDraftGoogleUrl(pres.googleSlidesUrl);
    setDraftSlides(JSON.parse(JSON.stringify(pres.slides || [])));
    setSelectedSlideId(pres.slides?.[0]?.id || null);
    setHasUnsavedChanges(false);
    setSaveNotice(null);
    setStudioError(null);
    setShowDeckSettings(false);
  };

  const closeStudio = () => {
    setEditingPresentationId(null);
    setSelectedSlideId(null);
    setHasUnsavedChanges(false);
    setStudioError(null);
  };

  // Keep selectedSlideId valid if slides change
  useEffect(() => {
    if (!editingPresentationId) return;
    if (draftSlides.length > 0 && !draftSlides.some((s) => s.id === selectedSlideId)) {
      setSelectedSlideId(draftSlides[0].id);
    }
  }, [editingPresentationId, draftSlides, selectedSlideId]);

  const selectedSlideIndex = useMemo(
    () => draftSlides.findIndex((s) => s.id === selectedSlideId),
    [draftSlides, selectedSlideId]
  );
  const selectedSlide = selectedSlideIndex >= 0 ? draftSlides[selectedSlideIndex] : null;

  const parsedNewUrl = useMemo(() => {
    if (!newGoogleUrl.trim()) return null;
    return parseGoogleSlidesInput(newGoogleUrl);
  }, [newGoogleUrl]);

  const parsedDraftUrl = useMemo(() => {
    if (!draftGoogleUrl.trim()) return null;
    return parseGoogleSlidesInput(draftGoogleUrl);
  }, [draftGoogleUrl]);

  // Automatically fetch slides from Google Slides as soon as user enters a valid URL
  useEffect(() => {
    if (!isCreateModalOpen) return;
    const trimmed = newGoogleUrl.trim();
    if (!trimmed) {
      setInspectedSlides(null);
      setInspectWarning(null);
      setIsInspectingUrl(false);
      return;
    }

    const parsed = parseGoogleSlidesInput(trimmed);
    if (!parsed.valid) {
      setInspectedSlides(null);
      setInspectWarning(null);
      setIsInspectingUrl(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsInspectingUrl(true);
      setInspectWarning(null);
      setCreateError('');
      const res = await onInspectGoogleSlides(trimmed);
      if (cancelled) return;
      setIsInspectingUrl(false);

      if (res.success && res.slides && res.slides.length > 0) {
        setInspectedSlides(res.slides);
        setInspectWarning(null);
        if (!titleEditedManually && res.presentationTitle) {
          setNewTitle(res.presentationTitle);
        }
      } else {
        setInspectedSlides(null);
        setInspectWarning(
          res.error ||
            'Slaytlar otomatik okunamadı. Google Slides paylaşım iznini kontrol edin veya aşağıdan manuel slayt sayısı girin.'
        );
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isCreateModalOpen, newGoogleUrl, onInspectGoogleSlides, titleEditedManually]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError('');
    const parsed = parseGoogleSlidesInput(newGoogleUrl);
    if (!parsed.valid) {
      setCreateError(parsed.error || 'Geçerli bir Google Slides bağlantısı girin.');
      return;
    }

    setIsCreating(true);
    const preparedSlides: PresentationSlide[] | undefined =
      inspectedSlides && inspectedSlides.length > 0
        ? inspectedSlides.map((s, idx) => ({
            id: `slide-${Date.now()}-${idx + 1}`,
            kind: 'google_slide' as const,
            title: s.title,
            googleSlideNumber: s.googleSlideNumber,
            googleSlideObjectId: s.googleSlideObjectId,
            interaction: null,
          }))
        : undefined;

    const created = await onCreatePresentation({
      title: newTitle.trim(),
      description: newDescription.trim(),
      googleSlidesUrl: newGoogleUrl.trim(),
      slides: preparedSlides,
      slideCount: preparedSlides
        ? undefined
        : inspectWarning
        ? Math.max(1, Math.min(100, Number(fallbackSlideCount) || 5))
        : undefined,
    });
    setIsCreating(false);

    if (created) {
      setIsCreateModalOpen(false);
      setNewTitle('');
      setTitleEditedManually(false);
      setNewDescription('');
      setNewGoogleUrl('');
      setInspectedSlides(null);
      setInspectWarning(null);
      setFallbackSlideCount(5);
      openStudio(created);
    } else {
      setCreateError(
        'Sunum oluşturulamadı. Google Slides paylaşım ayarının "Bağlantıya sahip olan herkes görüntüleyebilir" olduğundan emin olun.'
      );
    }
  };

  const handleSyncFromGoogleSlides = async () => {
    if (!editingPresentationId || isSyncingSlides) return;
    setStudioError(null);
    const parsed = parseGoogleSlidesInput(draftGoogleUrl);
    if (!parsed.valid) {
      setStudioError(parsed.error || 'Geçerli bir Google Slides bağlantısı girin.');
      return;
    }

    setIsSyncingSlides(true);
    // Save current unsaved interaction changes before syncing so nothing is lost
    if (hasUnsavedChanges) {
      await onUpdatePresentation(editingPresentationId, {
        title: draftTitle.trim() || 'Sunum',
        description: draftDescription.trim(),
        googleSlidesUrl: draftGoogleUrl.trim(),
        slides: draftSlides,
      });
    }

    const res = await onSyncPresentation(editingPresentationId, draftGoogleUrl.trim());
    setIsSyncingSlides(false);

    if (res.presentation) {
      setDraftGoogleUrl(res.presentation.googleSlidesUrl);
      setDraftSlides(JSON.parse(JSON.stringify(res.presentation.slides || [])));
      setHasUnsavedChanges(false);
      setSaveNotice(`${res.syncedCount || res.presentation.slides.length} Google slaytı sırasıyla eşitlendi`);
      setTimeout(() => setSaveNotice(null), 4000);
    } else {
      setStudioError(res.error || 'Google Slides slaytları eşitlenemedi.');
    }
  };

  const updateSlide = (slideId: string, updater: (slide: PresentationSlide) => PresentationSlide) => {
    setDraftSlides((prev) => prev.map((s) => (s.id === slideId ? updater(s) : s)));
    setHasUnsavedChanges(true);
    setSaveNotice(null);
  };

  const handleAddGoogleSlide = () => {
    const maxNum = draftSlides.reduce(
      (max, s) => (s.kind === 'google_slide' && s.googleSlideNumber ? Math.max(max, s.googleSlideNumber) : max),
      0
    );
    const nextNum = maxNum + 1;
    const newSlide: PresentationSlide = {
      id: `slide-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'google_slide',
      title: `Slayt ${nextNum}`,
      googleSlideNumber: nextNum,
      interaction: null,
    };
    const insertIdx = selectedSlideIndex >= 0 ? selectedSlideIndex + 1 : draftSlides.length;
    const updated = [...draftSlides];
    updated.splice(insertIdx, 0, newSlide);
    setDraftSlides(updated);
    setSelectedSlideId(newSlide.id);
    setHasUnsavedChanges(true);
  };

  const handleAddInteractiveSlide = (type: SlideInteractionType = 'word_cloud') => {
    const newSlide: PresentationSlide = {
      id: `slide-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'interactive',
      title: getInteractionLabel(type),
      interaction: createDefaultInteraction(type, 'interactive'),
    };
    const insertIdx = selectedSlideIndex >= 0 ? selectedSlideIndex + 1 : draftSlides.length;
    const updated = [...draftSlides];
    updated.splice(insertIdx, 0, newSlide);
    setDraftSlides(updated);
    setSelectedSlideId(newSlide.id);
    setHasUnsavedChanges(true);
  };

  const handleMoveSlide = (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    if (target < 0 || target >= draftSlides.length) return;
    const copy = [...draftSlides];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    setDraftSlides(copy);
    setHasUnsavedChanges(true);
  };

  const handleDuplicateSlide = (slide: PresentationSlide, idx: number) => {
    const copy: PresentationSlide = {
      ...JSON.parse(JSON.stringify(slide)),
      id: `slide-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: `${slide.title} (Kopya)`,
    };
    const next = [...draftSlides];
    next.splice(idx + 1, 0, copy);
    setDraftSlides(next);
    setSelectedSlideId(copy.id);
    setHasUnsavedChanges(true);
  };

  const handleRemoveSlide = (slideId: string) => {
    if (draftSlides.length <= 1) return;
    const idx = draftSlides.findIndex((s) => s.id === slideId);
    const next = draftSlides.filter((s) => s.id !== slideId);
    setDraftSlides(next);
    if (selectedSlideId === slideId) {
      setSelectedSlideId(next[Math.max(0, idx - 1)]?.id || next[0]?.id || null);
    }
    setHasUnsavedChanges(true);
  };

  const handleSaveStudio = async (): Promise<boolean> => {
    if (!editingPresentationId) return false;
    setStudioError(null);

    if (!draftTitle.trim()) {
      setStudioError('Sunum başlığı boş bırakılamaz.');
      return false;
    }

    const parsed = parseGoogleSlidesInput(draftGoogleUrl);
    if (!parsed.valid) {
      setStudioError(parsed.error || 'Geçersiz Google Slides bağlantısı.');
      setShowDeckSettings(true);
      return false;
    }

    setIsSaving(true);
    const updated = await onUpdatePresentation(editingPresentationId, {
      title: draftTitle.trim(),
      description: draftDescription.trim(),
      googleSlidesUrl: draftGoogleUrl.trim(),
      slides: draftSlides,
    });
    setIsSaving(false);

    if (updated) {
      setHasUnsavedChanges(false);
      setSaveNotice('Değişiklikler kaydedildi');
      setTimeout(() => setSaveNotice(null), 3000);
      return true;
    }
    setStudioError('Sunum kaydedilirken bir hata oluştu.');
    return false;
  };

  const handleLaunchFromStudio = async (startIdx?: number) => {
    if (!editingPresentationId) return;
    if (hasUnsavedChanges) {
      const ok = await handleSaveStudio();
      if (!ok) return;
    }
    const targetIdx = startIdx !== undefined ? startIdx : Math.max(0, selectedSlideIndex);
    const started = await onStartLivePresentation(editingPresentationId, targetIdx);
    if (started) {
      onOpenLiveStage();
    }
  };

  // Preview Embed URL for Studio center stage
  const previewPresentationMeta = useMemo(() => {
    if (parsedDraftUrl?.valid) {
      return {
        googleSlidesId: parsedDraftUrl.googleSlidesId,
        isPublishedUrl: parsedDraftUrl.isPublishedUrl,
      };
    }
    if (activePresentation) {
      return {
        googleSlidesId: activePresentation.googleSlidesId,
        isPublishedUrl: activePresentation.isPublishedUrl,
      };
    }
    return null;
  }, [parsedDraftUrl, activePresentation]);

  const previewEmbedUrl = useMemo(() => {
    if (!previewPresentationMeta || !selectedSlide || selectedSlide.kind !== 'google_slide') {
      return '';
    }
    return buildGoogleSlideEmbedUrl(
      previewPresentationMeta,
      selectedSlide,
      showNativePreviewControls
    );
  }, [previewPresentationMeta, selectedSlide, showNativePreviewControls]);

  const selectedSlideStats = useMemo(() => {
    if (!editingPresentationId || !selectedSlide) return null;
    return computeClientSlideStats(selectedSlide, presentationResponses, editingPresentationId);
  }, [editingPresentationId, selectedSlide, presentationResponses]);

  // ==========================================
  // STUDIO EDITOR VIEW
  // ==========================================
  if (editingPresentationId && activePresentation) {
    const previewLayout: SlideDisplayLayout = !selectedSlide?.interaction
      ? 'slide_only'
      : selectedSlide.kind === 'interactive'
      ? 'full_results'
      : selectedSlide.interaction.displayLayout || 'split';

    return (
      <div id="presentation-studio" className="space-y-4">
        {/* Studio Top Toolbar */}
        <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={closeStudio}
              className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 transition-colors shrink-0 cursor-pointer"
              title="Sunum Listesine Dön"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                  {draftTitle || 'Adsız Sunum'}
                </h2>
                {hasUnsavedChanges && (
                  <span className="text-[11px] font-semibold text-amber-700 whitespace-nowrap">
                    · Kaydedilmemiş değişiklik
                  </span>
                )}
                {saveNotice && (
                  <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1 whitespace-nowrap">
                    <Check className="w-3.5 h-3.5" />
                    {saveNotice}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 truncate">
                {draftSlides.length} slayt ·{' '}
                {draftSlides.filter((s) => Boolean(s.interaction)).length} interaktif soru
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isSyncingSlides}
              onClick={handleSyncFromGoogleSlides}
              className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-50 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              title="Google Slides'taki güncel slayt sırasını çek (mevcut interaktif sorular korunur)"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-blue-600 ${isSyncingSlides ? 'animate-spin' : ''}`} />
              <span>{isSyncingSlides ? 'Eşitleniyor...' : "Google Slides'tan Eşitle"}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowDeckSettings((prev) => !prev)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                showDeckSettings
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Google Slides Bağlantısı</span>
            </button>

            <button
              type="button"
              disabled={isSaving}
              onClick={handleSaveStudio}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                hasUnsavedChanges
                  ? 'bg-slate-900 hover:bg-slate-800 text-white border-slate-900'
                  : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Kaydediliyor...' : 'Kaydet'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleLaunchFromStudio(0)}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-white" />
              <span>Canlı Sunumu Başlat</span>
            </button>
          </div>
        </div>

        {studioError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{studioError}</span>
          </div>
        )}

        {/* Collapsible Google Slides Deck Settings Drawer */}
        {showDeckSettings && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Sunum Başlığı</label>
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => {
                  setDraftTitle(e.target.value);
                  setHasUnsavedChanges(true);
                }}
                className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 font-medium"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Google Slides Bağlantısı veya Iframe Kodu
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={draftGoogleUrl}
                  onChange={(e) => {
                    setDraftGoogleUrl(e.target.value);
                    setHasUnsavedChanges(true);
                  }}
                  placeholder="https://docs.google.com/presentation/d/.../edit"
                  className="flex-1 px-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 font-mono"
                />
                <button
                  type="button"
                  disabled={isSyncingSlides || !parsedDraftUrl?.valid}
                  onClick={handleSyncFromGoogleSlides}
                  className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSlides ? 'animate-spin' : ''}`} />
                  <span>Slaytları Çek</span>
                </button>
              </div>
              {parsedDraftUrl && (
                <p
                  className={`text-[11px] mt-1 font-medium ${
                    parsedDraftUrl.valid ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {parsedDraftUrl.valid
                    ? `Geçerli Google Slides sunumu (${parsedDraftUrl.isPublishedUrl ? 'Web\'de Yayınlanmış' : 'Standart Paylaşım'})`
                    : parsedDraftUrl.error}
                </p>
              )}
            </div>
          </div>
        )}

        {/* 3-Column Mentimeter Studio Workspace */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* LEFT RAIL: SLIDES LIST */}
          <aside className="xl:col-span-3 bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Slayt Sırası
              </h3>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {draftSlides.length} slayt
              </span>
            </div>

            <div className="p-2.5 space-y-1.5 max-h-[540px] overflow-y-auto">
              {draftSlides.map((slide, idx) => {
                const isSelected = slide.id === selectedSlideId;
                const interType = slide.interaction?.type;
                return (
                  <div
                    key={slide.id}
                    onClick={() => setSelectedSlideId(slide.id)}
                    className={`group rounded-xl p-2.5 border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/70 border-blue-400'
                        : 'bg-white border-slate-200/80 hover:border-slate-300 hover:bg-slate-50/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-lg font-mono text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums ${
                            isSelected
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">{slide.title}</p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {slide.kind === 'google_slide'
                              ? `Google Slayt #${slide.googleSlideNumber || idx + 1}`
                              : 'İnteraktif Slayt'}
                            {interType ? ` · ${getInteractionLabel(interType)}` : ''}
                          </p>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-0.5 opacity-70 group-hover:opacity-100 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveSlide(idx, -1)}
                          className="p-1 rounded-md hover:bg-white text-slate-500 disabled:opacity-30 cursor-pointer"
                          title="Yukarı taşı"
                        >
                          <ChevronUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === draftSlides.length - 1}
                          onClick={() => handleMoveSlide(idx, 1)}
                          className="p-1 rounded-md hover:bg-white text-slate-500 disabled:opacity-30 cursor-pointer"
                          title="Aşağı taşı"
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateSlide(slide, idx)}
                          className="p-1 rounded-md hover:bg-white text-slate-500 cursor-pointer"
                          title="Çoğalt"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={draftSlides.length <= 1}
                          onClick={() => handleRemoveSlide(slide.id)}
                          className="p-1 rounded-md hover:bg-rose-50 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                          title="Slaytı sil"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="p-3 border-t border-slate-100 bg-slate-50/70 space-y-2">
              <button
                type="button"
                onClick={handleAddGoogleSlide}
                className="w-full py-2 px-3 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-blue-600" />
                <span>Google Slaytı Ekle</span>
              </button>
              <button
                type="button"
                onClick={() => handleAddInteractiveSlide('word_cloud')}
                className="w-full py-2 px-3 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                <span>İnteraktif Slayt Ekle</span>
              </button>
            </div>
          </aside>

          {/* CENTER STAGE: LIVE PREVIEW */}
          <section className="xl:col-span-5 space-y-3 min-w-0">
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-xs font-bold text-slate-900">
                    Canlı Sahne Önizlemesi
                  </span>
                  {selectedSlide && (
                    <span className="text-xs text-slate-400 ml-2">
                      · Slayt {selectedSlideIndex + 1} / {draftSlides.length}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {selectedSlide?.kind === 'google_slide' && (
                    <button
                      type="button"
                      onClick={() => setShowNativePreviewControls((prev) => !prev)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors flex items-center gap-1 cursor-pointer ${
                        showNativePreviewControls
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <SlidersHorizontal className="w-3 h-3" />
                      <span>Google Bar</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleLaunchFromStudio(selectedSlideIndex)}
                    className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Play className="w-3 h-3 fill-blue-700" />
                    <span>Bu Slayttan Sun</span>
                  </button>
                </div>
              </div>

              <div className="p-4 bg-slate-950">
                {!selectedSlide ? (
                  <div className="aspect-video flex items-center justify-center text-slate-400 text-xs">
                    Düzenlemek için soldan bir slayt seçin.
                  </div>
                ) : previewLayout === 'slide_only' && selectedSlide.kind === 'google_slide' ? (
                  <div className="w-full aspect-video rounded-xl overflow-hidden bg-black border border-white/10">
                    {previewEmbedUrl ? (
                      <iframe
                        key={previewEmbedUrl}
                        src={previewEmbedUrl}
                        title={selectedSlide.title}
                        className="w-full h-full border-0"
                        allowFullScreen
                        referrerPolicy="no-referrer"
                        sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-slate-400 p-4 text-center">
                        Google Slides bağlantısı geçersiz. Üstteki bağlantı ayarlarından güncelleyin.
                      </div>
                    )}
                  </div>
                ) : previewLayout === 'split' && selectedSlide.kind === 'google_slide' && selectedSlide.interaction ? (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
                    <div className="md:col-span-6 aspect-video rounded-xl overflow-hidden bg-black border border-white/10">
                      {previewEmbedUrl && (
                        <iframe
                          key={previewEmbedUrl}
                          src={previewEmbedUrl}
                          title={selectedSlide.title}
                          className="w-full h-full border-0"
                          allowFullScreen
                          referrerPolicy="no-referrer"
                          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
                        />
                      )}
                    </div>
                    <div className="md:col-span-6 rounded-xl bg-slate-900 border border-white/10 p-3.5 flex flex-col justify-between">
                      <div className="mb-2">
                        <p className="text-[10px] font-bold text-blue-400 uppercase tracking-wider">
                          {getInteractionLabel(selectedSlide.interaction.type)}
                        </p>
                        <h4 className="text-sm font-extrabold text-white leading-snug mt-0.5">
                          {selectedSlide.interaction.question || 'Soru başlığı girin'}
                        </h4>
                        {selectedSlide.interaction.subtitle && (
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            {selectedSlide.interaction.subtitle}
                          </p>
                        )}
                      </div>
                      <SlideVisualizationRouter
                        slide={selectedSlide}
                        stats={selectedSlideStats}
                        showResults={true}
                        theme="dark"
                        compact={true}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-slate-900 border border-white/10 p-5 min-h-[300px] flex flex-col justify-between">
                    <div className="mb-4">
                      <p className="text-[11px] font-bold text-blue-400 uppercase tracking-wider">
                        {getInteractionLabel(selectedSlide.interaction?.type)}
                      </p>
                      <h4 className="text-lg font-extrabold text-white leading-snug mt-1">
                        {selectedSlide.interaction?.question || selectedSlide.title}
                      </h4>
                      {selectedSlide.interaction?.subtitle && (
                        <p className="text-xs text-slate-400 mt-1">
                          {selectedSlide.interaction.subtitle}
                        </p>
                      )}
                    </div>
                    <SlideVisualizationRouter
                      slide={selectedSlide}
                      stats={selectedSlideStats}
                      showResults={true}
                      theme="dark"
                      compact={true}
                    />
                  </div>
                )}
              </div>

              <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>
                  {selectedSlide?.interaction
                    ? `Katılımcılar bu slayta geldiğinizde telefonlarından anında yanıt verebilir.`
                    : `Bu slayta sağ panelden Kelime Bulutu, Çoktan Seçmeli, Açık Uçlu, 5 Yıldız Puanlama veya İletişim Formu bağlayabilirsiniz.`}
                </span>
                {selectedSlideStats && (
                  <span className="font-mono font-bold text-slate-700 tabular-nums shrink-0 ml-2">
                    {selectedSlideStats.totalResponses} yanıt
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* RIGHT INSPECTOR: SLIDE & INTERACTION CONFIG */}
          <aside className="xl:col-span-4 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
            {!selectedSlide ? (
              <p className="text-xs text-slate-500">Düzenlemek için bir slayt seçin.</p>
            ) : (
              <>
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <h3 className="text-sm font-extrabold text-slate-900">Slayt Ayarları</h3>
                  <span className="text-xs text-slate-500 font-medium">
                    {selectedSlide.kind === 'google_slide' ? 'Google Slides Slaytı' : 'İnteraktif Slayt'}
                  </span>
                </div>

                {/* Slide Title */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Slayt Etiketi
                  </label>
                  <input
                    type="text"
                    value={selectedSlide.title}
                    onChange={(e) =>
                      updateSlide(selectedSlide.id, (s) => ({ ...s, title: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 font-medium"
                  />
                </div>

                {/* Google Slide Target Settings */}
                {selectedSlide.kind === 'google_slide' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Google Slayt No
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={selectedSlide.googleSlideNumber || 1}
                        onChange={(e) =>
                          updateSlide(selectedSlide.id, (s) => ({
                            ...s,
                            googleSlideNumber: Math.max(1, Math.min(200, Number(e.target.value) || 1)),
                          }))
                        }
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono font-bold tabular-nums focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Özel Slayt ID (Opsiyonel)
                      </label>
                      <input
                        type="text"
                        placeholder="#slide=id.g..."
                        value={selectedSlide.googleSlideObjectId || ''}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const cleaned = raw.trim() ? sanitizeGoogleSlideObjectId(raw) : undefined;
                          updateSlide(selectedSlide.id, (s) => ({
                            ...s,
                            googleSlideObjectId: cleaned || (raw.trim() ? raw.trim() : undefined),
                          }));
                        }}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <p className="sm:col-span-2 text-[11px] text-slate-500 leading-relaxed">
                      Google Slides'ta slayt sırasını değiştirdiyseniz ilgili slaytın tarayıcı adresindeki <code className="font-mono text-slate-700">#slide=id...</code> kısmını yapıştırabilirsiniz.
                    </p>
                  </div>
                )}

                {/* Interaction Type Selector */}
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700">
                    Bu Slayttaki İnteraktif Soru
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {selectedSlide.kind === 'google_slide' && (
                      <button
                        type="button"
                        onClick={() =>
                          updateSlide(selectedSlide.id, (s) => ({ ...s, interaction: null }))
                        }
                        className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          !selectedSlide.interaction
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <Monitor className="w-4 h-4 mb-1 opacity-80" />
                        <div className="text-xs font-bold">Sadece Slayt</div>
                        <div className={`text-[10px] ${!selectedSlide.interaction ? 'text-slate-300' : 'text-slate-400'}`}>
                          Etkileşim yok
                        </div>
                      </button>
                    )}

                    {(
                      [
                        {
                          type: 'word_cloud' as SlideInteractionType,
                          label: 'Kelime Bulutu',
                          desc: 'Canlı kelime ağı',
                          Icon: Cloud,
                        },
                        {
                          type: 'multiple_choice' as SlideInteractionType,
                          label: 'Çoktan Seçmeli',
                          desc: 'Canlı sütun grafik',
                          Icon: BarChart3,
                        },
                        {
                          type: 'open_ended' as SlideInteractionType,
                          label: 'Açık Uçlu',
                          desc: 'Canlı görüş kartları',
                          Icon: MessageSquareQuote,
                        },
                        {
                          type: 'rating' as SlideInteractionType,
                          label: '5 Yıldız Puanlama',
                          desc: '5 yıldız ortalama',
                          Icon: Star,
                        },
                        {
                          type: 'contact_form' as SlideInteractionType,
                          label: 'İletişim Formu',
                          desc: 'Ad, e-posta, tel',
                          Icon: Contact,
                        },
                      ] as const
                    ).map(({ type, label, desc, Icon }) => {
                      const active = selectedSlide.interaction?.type === type;
                      return (
                        <button
                          key={type}
                          type="button"
                          onClick={() =>
                            updateSlide(selectedSlide.id, (s) => {
                              if (s.interaction?.type === type) return s;
                              const nextConfig = createDefaultInteraction(type, s.kind);
                              // Keep existing question text if user already wrote one
                              if (s.interaction?.question?.trim()) {
                                nextConfig.question = s.interaction.question;
                                nextConfig.subtitle = s.interaction.subtitle || '';
                              }
                              return { ...s, interaction: nextConfig };
                            })
                          }
                          className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <Icon className="w-4 h-4 mb-1 opacity-90" />
                          <div className="text-xs font-bold">{label}</div>
                          <div className={`text-[10px] ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                            {desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Interaction Config Form */}
                {selectedSlide.interaction && (
                  <div className="space-y-3.5 pt-2 border-t border-slate-100">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Katılımcılara Sorulacak Soru
                      </label>
                      <textarea
                        rows={2}
                        value={selectedSlide.interaction.question}
                        onChange={(e) =>
                          updateSlide(selectedSlide.id, (s) => ({
                            ...s,
                            interaction: s.interaction
                              ? { ...s.interaction, question: e.target.value }
                              : null,
                          }))
                        }
                        placeholder="Sorunuzu buraya yazın..."
                        className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 font-medium resize-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Alt Açıklama (Opsiyonel)
                      </label>
                      <input
                        type="text"
                        value={selectedSlide.interaction.subtitle || ''}
                        onChange={(e) =>
                          updateSlide(selectedSlide.id, (s) => ({
                            ...s,
                            interaction: s.interaction
                              ? { ...s.interaction, subtitle: e.target.value }
                              : null,
                          }))
                        }
                        placeholder="Kısa yönlendirme metni..."
                        className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    {/* Word Cloud Config */}
                    {selectedSlide.interaction.type === 'word_cloud' && (
                      <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                        <div>
                          <div className="text-xs font-bold text-slate-800">
                            Katılımcı Başına Kelime Hakkı
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Her katılımcının gönderebileceği kelime kutusu sayısı
                          </div>
                        </div>
                        <select
                          value={selectedSlide.interaction.maxEntries || 3}
                          onChange={(e) =>
                            updateSlide(selectedSlide.id, (s) => ({
                              ...s,
                              interaction: s.interaction
                                ? { ...s.interaction, maxEntries: Number(e.target.value) }
                                : null,
                            }))
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-mono font-bold text-slate-900 cursor-pointer"
                        >
                          {[1, 2, 3, 4, 5].map((n) => (
                            <option key={n} value={n}>
                              {n} kelime
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Multiple Choice Config */}
                    {selectedSlide.interaction.type === 'multiple_choice' && (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-bold text-slate-700">Seçenekler</label>
                          <button
                            type="button"
                            disabled={(selectedSlide.interaction.options?.length || 0) >= 10}
                            onClick={() =>
                              updateSlide(selectedSlide.id, (s) => {
                                if (!s.interaction) return s;
                                const opts = [...(s.interaction.options || [])];
                                opts.push(`Seçenek ${String.fromCharCode(65 + opts.length)}`);
                                return { ...s, interaction: { ...s.interaction, options: opts } };
                              })
                            }
                            className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Seçenek Ekle</span>
                          </button>
                        </div>

                        <div className="space-y-2">
                          {(selectedSlide.interaction.options || []).map((opt, optIdx) => (
                            <div key={optIdx} className="flex items-center gap-2">
                              <span className="w-6 h-6 rounded-md bg-slate-100 text-slate-600 font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
                                {String.fromCharCode(65 + optIdx)}
                              </span>
                              <input
                                type="text"
                                value={opt}
                                onChange={(e) =>
                                  updateSlide(selectedSlide.id, (s) => {
                                    if (!s.interaction) return s;
                                    const nextOpts = [...(s.interaction.options || [])];
                                    nextOpts[optIdx] = e.target.value;
                                    return {
                                      ...s,
                                      interaction: { ...s.interaction, options: nextOpts },
                                    };
                                  })
                                }
                                className="flex-1 px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 font-medium"
                              />
                              <button
                                type="button"
                                disabled={(selectedSlide.interaction?.options?.length || 0) <= 2}
                                onClick={() =>
                                  updateSlide(selectedSlide.id, (s) => {
                                    if (!s.interaction) return s;
                                    const nextOpts = (s.interaction.options || []).filter(
                                      (_, i) => i !== optIdx
                                    );
                                    return {
                                      ...s,
                                      interaction: { ...s.interaction, options: nextOpts },
                                    };
                                  })
                                }
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>

                        <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                          <span className="text-xs font-semibold text-slate-700">
                            Birden fazla seçenek seçilebilsin
                          </span>
                          <input
                            type="checkbox"
                            checked={Boolean(selectedSlide.interaction.allowMultiple)}
                            onChange={(e) =>
                              updateSlide(selectedSlide.id, (s) => ({
                                ...s,
                                interaction: s.interaction
                                  ? { ...s.interaction, allowMultiple: e.target.checked }
                                  : null,
                              }))
                            }
                            className="w-4 h-4 rounded accent-blue-600"
                          />
                        </label>
                      </div>
                    )}

                    {/* Open Ended Config */}
                    {selectedSlide.interaction.type === 'open_ended' && (
                      <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                        <div>
                          <span className="text-xs font-bold text-slate-800 block">
                            Çoklu Yanıt İzni
                          </span>
                          <span className="text-[11px] text-slate-500">
                            Katılımcılar birden fazla görüş gönderebilir
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={selectedSlide.interaction.allowMultiple !== false}
                          onChange={(e) =>
                            updateSlide(selectedSlide.id, (s) => ({
                              ...s,
                              interaction: s.interaction
                                ? { ...s.interaction, allowMultiple: e.target.checked }
                                : null,
                            }))
                          }
                          className="w-4 h-4 rounded accent-blue-600 shrink-0"
                        />
                      </label>
                    )}

                    {/* 5-Star Rating Config */}
                    {selectedSlide.interaction.type === 'rating' && (
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-800">5 Yıldız Ölçeği Etiketleri</span>
                          <span className="inline-flex items-center gap-0.5 text-amber-500">
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Star key={s} className="w-3 h-3 fill-amber-400 text-amber-400" />
                            ))}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">
                              1 Yıldız Etiketi
                            </label>
                            <input
                              type="text"
                              value={selectedSlide.interaction.ratingLabels?.min || 'Geliştirilmeli'}
                              onChange={(e) =>
                                updateSlide(selectedSlide.id, (s) => ({
                                  ...s,
                                  interaction: s.interaction
                                    ? {
                                        ...s.interaction,
                                        ratingLabels: {
                                          min: e.target.value,
                                          max: s.interaction.ratingLabels?.max || 'Mükemmel',
                                        },
                                      }
                                    : null,
                                }))
                              }
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">
                              5 Yıldız Etiketi
                            </label>
                            <input
                              type="text"
                              value={selectedSlide.interaction.ratingLabels?.max || 'Mükemmel'}
                              onChange={(e) =>
                                updateSlide(selectedSlide.id, (s) => ({
                                  ...s,
                                  interaction: s.interaction
                                    ? {
                                        ...s.interaction,
                                        ratingLabels: {
                                          min: s.interaction.ratingLabels?.min || 'Geliştirilmeli',
                                          max: e.target.value,
                                        },
                                      }
                                    : null,
                                }))
                              }
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Contact Form Info */}
                    {selectedSlide.interaction.type === 'contact_form' && (
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                        <div className="font-bold text-slate-800">Toplanacak İletişim Alanları</div>
                        <div className="text-[11px] text-slate-600 space-y-1">
                          <div className="flex items-center justify-between">
                            <span>Ad Soyad</span>
                            <span className="font-semibold text-blue-700">Zorunlu</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span>E-posta Adresi</span>
                            <span className="font-semibold text-blue-700">Zorunlu</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span>Cep Telefonu</span>
                            <span className="text-slate-500">Opsiyonel</span>
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-200/70">
                          Canlı ekranda e-posta ve telefonlar gizlilik için maskelenir; verileri CSV olarak indirebilirsiniz.
                        </p>
                      </div>
                    )}

                    {/* Stage Layout Selector for Google Slides with Interaction */}
                    {selectedSlide.kind === 'google_slide' && (
                      <div className="space-y-1.5">
                        <label className="block text-xs font-bold text-slate-700">
                          Sunum Ekranı Yerleşimi
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              updateSlide(selectedSlide.id, (s) => ({
                                ...s,
                                interaction: s.interaction
                                  ? { ...s.interaction, displayLayout: 'split' }
                                  : null,
                              }))
                            }
                            className={`p-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                              (selectedSlide.interaction.displayLayout || 'split') === 'split'
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <Columns2 className="w-3.5 h-3.5" />
                            <span>Yan Yana</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateSlide(selectedSlide.id, (s) => ({
                                ...s,
                                interaction: s.interaction
                                  ? { ...s.interaction, displayLayout: 'full_results' }
                                  : null,
                              }))
                            }
                            className={`p-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                              selectedSlide.interaction.displayLayout === 'full_results'
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <BarChart2 className="w-3.5 h-3.5" />
                            <span>Tam Ekran Sonuç</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </aside>
        </div>
      </div>
    );
  }

  // ==========================================
  // PRESENTATION LIST VIEW
  // ==========================================
  const livePres = livePresentation.isActive
    ? presentations.find((p) => p.id === livePresentation.presentationId) || null
    : null;

  return (
    <div id="presentation-manager-list" className="space-y-5">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Sunum Yönetimi
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Google Slides sunumlarınızı ekleyin, ilgili slaytlara Kelime Bulutu, Çoktan Seçmeli ve Açık Uçlu interaktif sorular bağlayın.
          </p>
        </div>
        <button
          id="add-google-slides-btn"
          type="button"
          onClick={() => {
            setCreateError('');
            setIsCreateModalOpen(true);
          }}
          className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Google Slides Sunumu Ekle</span>
        </button>
      </div>

      {/* Live Presentation Running Banner */}
      {livePres && (
        <div className="bg-slate-900 text-white rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Radio className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs text-blue-300 font-semibold">Canlı Sunum Yayında</p>
              <p className="text-sm font-bold text-white truncate">
                {livePres.title} · Slayt {(livePresentation.currentSlideIndex || 0) + 1} /{' '}
                {livePres.slides.length}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenLiveStage}
              className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              Sunum Sahnesini Aç
            </button>
            <button
              type="button"
              onClick={onStopLivePresentation}
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              Yayını Durdur
            </button>
          </div>
        </div>
      )}

      {/* Presentation Cards Grid or Onboarding Empty State */}
      {presentations.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-10 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
            <PresentationIcon className="w-7 h-7" />
          </div>
          <div className="max-w-lg mx-auto space-y-1.5">
            <h3 className="text-lg font-extrabold text-slate-900">
              İlk İnteraktif Google Slides Sunumunuzu Ekleyin
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
              Mevcut Google Slides sunum bağlantınızı yapıştırın; dilediğiniz slaytların üzerine veya arasına canlı Kelime Bulutu, Çoktan Seçmeli ve Açık Uçlu sorular ekleyin.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl mx-auto text-left pt-2">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="text-xs font-mono font-bold text-blue-600 mb-1">01</div>
              <div className="text-xs font-bold text-slate-900">Google Slides Ekle</div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Paylaşım veya Web'de Yayınla linkini yapıştırın.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="text-xs font-mono font-bold text-blue-600 mb-1">02</div>
              <div className="text-xs font-bold text-slate-900">İnteraktif Soru Bağla</div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Slaytlara Kelime Bulutu, Çoktan Seçmeli veya Açık Uçlu ekleyin.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="text-xs font-mono font-bold text-blue-600 mb-1">03</div>
              <div className="text-xs font-bold text-slate-900">Canlı Sun &amp; Yanıt Al</div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Katılımcılar telefondan yanıtlasın, sonuçlar slaytta canlı aksın.
              </p>
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setIsCreateModalOpen(true)}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Google Slides Sunumu Ekle</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {presentations.map((pres) => {
            const wcCount = pres.slides.filter((s) => s.interaction?.type === 'word_cloud').length;
            const mcCount = pres.slides.filter((s) => s.interaction?.type === 'multiple_choice').length;
            const oeCount = pres.slides.filter((s) => s.interaction?.type === 'open_ended').length;
            const ratingCount = pres.slides.filter((s) => s.interaction?.type === 'rating').length;
            const contactCount = pres.slides.filter((s) => s.interaction?.type === 'contact_form').length;
            const totalResponses = presentationResponses.filter(
              (r) => r.presentationId === pres.id
            ).length;
            const isCurrentlyLive =
              livePresentation.isActive && livePresentation.presentationId === pres.id;

            const metadataParts = [
              `${pres.slides.length} slayt`,
              wcCount > 0 ? `${wcCount} Kelime Bulutu` : null,
              mcCount > 0 ? `${mcCount} Çoktan Seçmeli` : null,
              oeCount > 0 ? `${oeCount} Açık Uçlu` : null,
              ratingCount > 0 ? `${ratingCount} Puanlama` : null,
              contactCount > 0 ? `${contactCount} İletişim Formu` : null,
            ].filter(Boolean);

            return (
              <article
                key={pres.id}
                className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-4 hover:border-slate-300 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-base font-extrabold text-slate-900 leading-snug truncate">
                        {pres.title}
                      </h3>
                      <p className="text-xs text-slate-500 font-medium mt-1">
                        {metadataParts.join(' · ')}
                      </p>
                    </div>
                    {isCurrentlyLive && (
                      <span className="text-[11px] font-bold text-blue-600 shrink-0">
                        Canlı
                      </span>
                    )}
                  </div>

                  {pres.description && (
                    <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {pres.description}
                    </p>
                  )}

                  <div className="pt-1 flex items-center justify-between text-[11px] text-slate-400 font-medium">
                    <span className="font-mono tabular-nums">
                      {totalResponses} toplam yanıt
                    </span>
                    <span className="font-mono tabular-nums">
                      {new Date(pres.updatedAt).toLocaleDateString('tr-TR')}
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        if (isCurrentlyLive) {
                          onOpenLiveStage();
                          return;
                        }
                        const ok = await onStartLivePresentation(pres.id, 0);
                        if (ok) onOpenLiveStage();
                      }}
                      className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-white" />
                      <span>{isCurrentlyLive ? 'Sahneye Dön' : 'Canlı Sun'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openStudio(pres)}
                      className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Düzenle</span>
                    </button>
                  </div>

                  {confirmDeleteId === pres.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeletePresentation(pres.id);
                          setConfirmDeleteId(null);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Sil
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-semibold cursor-pointer"
                      >
                        İptal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(pres.id)}
                      className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                      title="Sunumu Sil"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* CREATE GOOGLE SLIDES MODAL */}
      {isCreateModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsCreateModalOpen(false)}
        >
          <div
            className="bg-white rounded-3xl border border-slate-200 max-w-lg w-full p-6 shadow-xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  Google Slides Sunumu Ekle
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sunum bağlantınızı yapıştırın; ardından slaytlarınıza interaktif sorular ekleyin.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2 font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{createError}</span>
              </div>
            )}

            <form onSubmit={handleCreateSubmit} className="space-y-4">
              {/* STEP 1: Google Slides URL first so slides auto-populate immediately */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Google Slides Bağlantısı (URL veya Embed Kodu)
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newGoogleUrl}
                  onChange={(e) => setNewGoogleUrl(e.target.value)}
                  placeholder="https://docs.google.com/presentation/d/.../edit"
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 font-mono"
                />

                {/* Live Validation & Auto-Fetch Status */}
                {parsedNewUrl && !parsedNewUrl.valid && (
                  <div className="mt-1.5 text-xs font-medium text-rose-600 flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{parsedNewUrl.error}</span>
                  </div>
                )}

                {isInspectingUrl && (
                  <div className="mt-2 p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800 font-semibold flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
                    <span>Google Slides sunumu taranıyor ve slaytlar sırasıyla alınıyor...</span>
                  </div>
                )}

                {!isInspectingUrl && inspectedSlides && inspectedSlides.length > 0 && (
                  <div className="mt-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-emerald-900">
                      <span className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{inspectedSlides.length} slayt otomatik algılandı (sıralı)</span>
                      </span>
                      <span className="text-[11px] font-medium text-emerald-700">
                        Slayt Sırasına aktarılacak
                      </span>
                    </div>
                    <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                      {inspectedSlides.map((s) => (
                        <div
                          key={s.googleSlideObjectId}
                          className="text-[11px] text-slate-700 bg-white/90 border border-emerald-100 rounded-lg px-2.5 py-1.5 flex items-center gap-2"
                        >
                          <span className="font-mono font-bold text-emerald-700 tabular-nums shrink-0">
                            {String(s.googleSlideNumber).padStart(2, '0')}
                          </span>
                          <span className="truncate font-medium">{s.title}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {!isInspectingUrl && inspectWarning && (
                  <div className="mt-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2.5">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span className="leading-relaxed font-medium">{inspectWarning}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3 pt-1 border-t border-amber-200/70">
                      <label className="text-[11px] font-bold text-amber-900">
                        Yedek Manuel Slayt Sayısı:
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={fallbackSlideCount}
                        onChange={(e) => setFallbackSlideCount(Number(e.target.value))}
                        className="w-20 px-2.5 py-1 text-xs bg-white border border-amber-300 rounded-lg font-mono font-bold tabular-nums text-slate-900"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Sunum Başlığı
                </label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => {
                    setNewTitle(e.target.value);
                    setTitleEditedManually(true);
                  }}
                  placeholder="Bağlantıdan otomatik alınır veya özel başlık yazın..."
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Kısa Açıklama (Opsiyonel)
                </label>
                <input
                  type="text"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Toplantı notu..."
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
                <strong className="text-slate-800">Otomatik Slayt Çekme:</strong> Google Slides'ta{' '}
                <em>Paylaş → Bağlantıya sahip olan herkes (Görüntüleyen)</em> veya{' '}
                <em>Dosya → Paylaş → Web'de yayınla</em> açık olduğunda tüm slaytlarınız sırasıyla otomatik yüklenir.
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  disabled={isCreating || isInspectingUrl || !parsedNewUrl?.valid}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {isCreating
                    ? 'Slaytlar Yükleniyor...'
                    : inspectedSlides?.length
                    ? `${inspectedSlides.length} Slaytı Ekle ve Düzenle`
                    : 'Sunumu Ekle ve Düzenle'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
