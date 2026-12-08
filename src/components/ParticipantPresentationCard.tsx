import React, { useState, useEffect } from 'react';
import {
  Presentation as PresentationIcon,
  Send,
  CheckCircle2,
  Lock,
  Check,
  Cloud,
  BarChart3,
  MessageSquareQuote,
  AlertCircle,
  Monitor,
  Star,
  Contact,
  User,
  Mail,
  Phone,
} from 'lucide-react';
import { LivePresentationPublicState, ContactFormValue } from '../types';
import { getInteractionLabel } from './SlideVisualizations';

interface ParticipantPresentationCardProps {
  livePresentation: LivePresentationPublicState;
  onSubmitResponse: (
    presentationId: string,
    slideId: string,
    value: string | string[] | number | ContactFormValue
  ) => Promise<{ success: boolean; error?: string }>;
}

export const ParticipantPresentationCard: React.FC<ParticipantPresentationCardProps> = ({
  livePresentation,
  onSubmitResponse,
}) => {
  const currentSlide = livePresentation.currentSlide;
  const interaction = currentSlide?.interaction || null;
  const myResponses = livePresentation.participantResponses || [];
  const hasSubmitted = myResponses.length > 0;

  // Word cloud entries state
  const maxEntries = Math.max(1, Math.min(5, interaction?.maxEntries || 3));
  const [words, setWords] = useState<string[]>(() => Array(maxEntries).fill(''));

  // Multiple choice state
  const [selectedChoice, setSelectedChoice] = useState<string>('');
  const [selectedMulti, setSelectedMulti] = useState<string[]>([]);

  // Open ended state
  const [openText, setOpenText] = useState('');

  // 5-star rating state
  const [selectedStar, setSelectedStar] = useState<number>(0);
  const [hoverStar, setHoverStar] = useState<number>(0);

  // Contact form state
  const [contactFullName, setContactFullName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');

  // Submission feedback
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [justSubmittedNotice, setJustSubmittedNotice] = useState(false);

  // Reset local inputs whenever presenter moves to another slide
  useEffect(() => {
    const entriesCount = Math.max(1, Math.min(5, currentSlide?.interaction?.maxEntries || 3));
    setWords(Array(entriesCount).fill(''));
    setSelectedChoice('');
    setSelectedMulti([]);
    setOpenText('');
    setSelectedStar(0);
    setHoverStar(0);
    setContactFullName('');
    setContactEmail('');
    setContactPhone('');
    setErrorMsg('');
    setJustSubmittedNotice(false);
  }, [currentSlide?.id, currentSlide?.interaction?.type, currentSlide?.interaction?.maxEntries]);

  const handleWordChange = (idx: number, val: string) => {
    setWords((prev) => {
      const next = [...prev];
      next[idx] = val;
      return next;
    });
  };

  const toggleMultiOption = (opt: string) => {
    setSelectedMulti((prev) =>
      prev.includes(opt) ? prev.filter((x) => x !== opt) : [...prev, opt]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSlide || !interaction || livePresentation.votingLocked || isSubmitting) return;
    setErrorMsg('');

    let value: string | string[] | number | ContactFormValue | null = null;
    if (interaction.type === 'word_cloud') {
      const cleaned = words.map((w) => w.trim()).filter(Boolean);
      if (cleaned.length === 0) {
        setErrorMsg('Lütfen en az bir kelime yazın.');
        return;
      }
      value = cleaned;
    } else if (interaction.type === 'multiple_choice') {
      if (interaction.allowMultiple) {
        if (selectedMulti.length === 0) {
          setErrorMsg('Lütfen en az bir seçenek işaretleyin.');
          return;
        }
        value = selectedMulti;
      } else {
        if (!selectedChoice) {
          setErrorMsg('Lütfen bir seçenek seçin.');
          return;
        }
        value = selectedChoice;
      }
    } else if (interaction.type === 'rating') {
      if (selectedStar < 1 || selectedStar > 5) {
        setErrorMsg('Lütfen 1 ile 5 arasında bir yıldız seçin.');
        return;
      }
      value = selectedStar;
    } else if (interaction.type === 'contact_form') {
      const cleanName = contactFullName.trim();
      const cleanEmail = contactEmail.trim();
      const cleanPhone = contactPhone.trim();
      if (cleanName.length < 2) {
        setErrorMsg('Lütfen Ad Soyad alanını doldurun.');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
        setErrorMsg('Lütfen geçerli bir e-posta adresi girin.');
        return;
      }
      if (cleanPhone && cleanPhone.replace(/\D/g, '').length < 7) {
        setErrorMsg('Cep telefonu en az 7 rakam içermeli veya boş bırakılmalıdır.');
        return;
      }
      value = {
        fullName: cleanName,
        email: cleanEmail,
        ...(cleanPhone ? { phone: cleanPhone } : {}),
      };
    } else if (interaction.type === 'open_ended') {
      if (!openText.trim()) {
        setErrorMsg('Lütfen yanıtınızı yazın.');
        return;
      }
      value = openText.trim();
    }

    if (value === null) return;

    setIsSubmitting(true);
    const res = await onSubmitResponse(livePresentation.presentationId, currentSlide.id, value);
    setIsSubmitting(false);

    if (res.success) {
      setJustSubmittedNotice(true);
      if (interaction.type === 'open_ended') {
        setOpenText('');
      }
      setTimeout(() => setJustSubmittedNotice(false), 3500);
    } else {
      setErrorMsg(res.error || 'Yanıtınız iletilemedi.');
    }
  };

  const InteractionIcon =
    interaction?.type === 'word_cloud'
      ? Cloud
      : interaction?.type === 'multiple_choice'
      ? BarChart3
      : interaction?.type === 'open_ended'
      ? MessageSquareQuote
      : interaction?.type === 'rating'
      ? Star
      : interaction?.type === 'contact_form'
      ? Contact
      : Monitor;

  const canSubmitAgain =
    interaction?.type === 'open_ended' && interaction.allowMultiple !== false;

  return (
    <div
      id="participant-live-presentation-card"
      className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden"
    >
      {/* Top Synced Presentation Strip */}
      <div className="px-5 py-3 bg-slate-900 text-white flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
            <PresentationIcon className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-white truncate">
              {livePresentation.presentationTitle}
            </p>
            <p className="text-[11px] text-slate-400 font-mono tabular-nums">
              Slayt {(livePresentation.currentSlideIndex || 0) + 1} / {livePresentation.totalSlides}
              {interaction ? ` · ${getInteractionLabel(interaction.type)}` : ''}
            </p>
          </div>
        </div>

        <span
          className={`text-[11px] font-bold shrink-0 ${
            livePresentation.votingLocked
              ? 'text-amber-400'
              : interaction
              ? 'text-emerald-400'
              : 'text-slate-400'
          }`}
        >
          {livePresentation.votingLocked
            ? 'Kilitli'
            : interaction
            ? 'Canlı'
            : 'İzleniyor'}
        </span>
      </div>

      {/* Slide Body */}
      <div className="p-5 sm:p-6">
        {!currentSlide || !interaction ? (
          /* Non-interactive Google Slide Synced State */
          <div className="py-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
              <Monitor className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-slate-900">
                {currentSlide?.title || 'Sunum Devam Ediyor'}
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 max-w-sm mx-auto leading-relaxed">
                Sunucu şu anda sunum slaytını gösteriyor. İnteraktif bir soruya geçildiğinde telefonunuzdaki yanıt ekranı otomatik olarak açılacaktır.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Question Heading */}
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold text-blue-600 mb-1.5">
                <InteractionIcon className="w-3.5 h-3.5" />
                <span>{getInteractionLabel(interaction.type)}</span>
              </div>
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 leading-snug">
                {interaction.question}
              </h2>
              {interaction.subtitle && (
                <p className="text-xs sm:text-sm text-slate-500 mt-1.5 leading-relaxed">
                  {interaction.subtitle}
                </p>
              )}
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {justSubmittedNotice && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Yanıtınız sunum ekranına canlı olarak iletildi!</span>
              </div>
            )}

            {/* Voting Locked Banner */}
            {livePresentation.votingLocked && (
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center gap-2.5">
                <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Sunucu bu slayt için oylamayı kilitledi.</span>
              </div>
            )}

            {/* Already Submitted State (for Word Cloud, Multiple Choice, or Single Open Ended) */}
            {hasSubmitted && !canSubmitAgain ? (
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2">
                <div className="flex items-center gap-2 text-emerald-900 font-bold text-sm">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>Yanıtınız Sunuma Gönderildi!</span>
                </div>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  Gönderdiğiniz yanıt:{' '}
                  <strong className="font-bold">
                    {myResponses
                      .map((r) => {
                        if (Array.isArray(r.value)) return r.value.join(', ');
                        if (r.type === 'rating') return `${r.value} / 5 Yıldız`;
                        if (r.value && typeof r.value === 'object') {
                          const c = r.value as ContactFormValue;
                          return [c.fullName, c.email, c.phone].filter(Boolean).join(' · ');
                        }
                        return String(r.value);
                      })
                      .join(' · ')}
                  </strong>
                </p>
                <p className="text-[11px] text-emerald-700">
                  Sunucu bir sonraki slayta geçtiğinde ekranınız otomatik güncellenecektir.
                </p>
              </div>
            ) : !livePresentation.votingLocked ? (
              <form onSubmit={handleSubmit} className="space-y-4">
                {/* WORD CLOUD INPUTS */}
                {interaction.type === 'word_cloud' && (
                  <div className="space-y-2.5">
                    {Array.from({ length: maxEntries }).map((_, idx) => (
                      <div key={idx}>
                        <input
                          type="text"
                          maxLength={40}
                          value={words[idx] || ''}
                          onChange={(e) => handleWordChange(idx, e.target.value)}
                          placeholder={
                            idx === 0
                              ? 'Bir kelime veya kısa ifade yazın...'
                              : `${idx + 1}. kelime (opsiyonel)`
                          }
                          className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 font-medium"
                        />
                      </div>
                    ))}
                    <p className="text-[11px] text-slate-400">
                      En fazla {maxEntries} kelime gönderebilirsiniz (her biri en fazla 40 karakter).
                    </p>
                  </div>
                )}

                {/* MULTIPLE CHOICE OPTIONS */}
                {interaction.type === 'multiple_choice' && (
                  <div className="space-y-2">
                    {(interaction.options || []).map((opt, idx) => {
                      const isSelected = interaction.allowMultiple
                        ? selectedMulti.includes(opt)
                        : selectedChoice === opt;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            if (interaction.allowMultiple) {
                              toggleMultiOption(opt);
                            } else {
                              setSelectedChoice(opt);
                            }
                          }}
                          className={`w-full min-h-[48px] text-left p-3.5 rounded-2xl border transition-colors flex items-center justify-between gap-3 text-sm font-semibold cursor-pointer ${
                            isSelected
                              ? 'border-blue-600 bg-blue-50 text-blue-950'
                              : 'border-slate-200 bg-white hover:border-blue-300 text-slate-800'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-7 h-7 rounded-lg font-mono text-xs font-bold flex items-center justify-center shrink-0 ${
                                isSelected
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {String.fromCharCode(65 + idx)}
                            </span>
                            <span className="break-words">{opt}</span>
                          </div>
                          {isSelected && (
                            <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* 5-STAR RATING INPUT */}
                {interaction.type === 'rating' && (
                  <div className="space-y-3 py-2">
                    <div
                      className="flex items-center justify-center gap-2 sm:gap-3"
                      onMouseLeave={() => setHoverStar(0)}
                    >
                      {[1, 2, 3, 4, 5].map((starVal) => {
                        const activeStar = (hoverStar || selectedStar) >= starVal;
                        return (
                          <button
                            key={starVal}
                            type="button"
                            aria-label={`${starVal} Yıldız`}
                            onMouseEnter={() => setHoverStar(starVal)}
                            onClick={() => setSelectedStar(starVal)}
                            className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl border flex items-center justify-center transition-transform active:scale-95 cursor-pointer ${
                              activeStar
                                ? 'bg-amber-50 border-amber-300'
                                : 'bg-slate-50 border-slate-200 hover:border-amber-200'
                            }`}
                          >
                            <Star
                              className={`w-7 h-7 sm:w-8 sm:h-8 transition-colors ${
                                activeStar
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-slate-300'
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>

                    <div className="text-center">
                      <span className="text-xs font-mono font-bold tabular-nums text-slate-700">
                        {selectedStar > 0 ? `${selectedStar} / 5 Yıldız seçildi` : 'Puan vermek için yıldızlara dokunun'}
                      </span>
                    </div>

                    {interaction.ratingLabels && (
                      <div className="flex items-center justify-between text-[11px] text-slate-500 font-medium px-1">
                        <span>1 · {interaction.ratingLabels.min}</span>
                        <span>5 · {interaction.ratingLabels.max}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* CONTACT FORM INPUTS */}
                {interaction.type === 'contact_form' && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Ad Soyad <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          required
                          autoComplete="name"
                          maxLength={120}
                          value={contactFullName}
                          onChange={(e) => setContactFullName(e.target.value)}
                          placeholder="Adınız ve Soyadınız"
                          className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 font-medium"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        E-posta Adresi <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          maxLength={160}
                          value={contactEmail}
                          onChange={(e) => setContactEmail(e.target.value)}
                          placeholder="ornek@alanadi.com"
                          className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 font-medium"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Cep Telefonu <span className="text-slate-400 font-normal">(Opsiyonel)</span>
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="tel"
                          autoComplete="tel"
                          maxLength={32}
                          value={contactPhone}
                          onChange={(e) => setContactPhone(e.target.value)}
                          placeholder="05XX XXX XX XX"
                          className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 font-medium"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* OPEN ENDED TEXTAREA */}
                {interaction.type === 'open_ended' && (
                  <div>
                    <textarea
                      rows={3}
                      maxLength={320}
                      value={openText}
                      onChange={(e) => setOpenText(e.target.value)}
                      placeholder="Düşüncenizi veya sorunuzu yazın, canlı ekranda paylaşılsın..."
                      className="w-full p-3.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 font-medium resize-none"
                    />
                    <div className="flex justify-between text-[11px] text-slate-400 mt-1 px-1">
                      <span>Yanıtınız sunum ekranında canlı gösterilir</span>
                      <span className="font-mono tabular-nums">{openText.length}/320</span>
                    </div>
                  </div>
                )}

                <button
                  id="participant-submit-presentation-response-btn"
                  type="submit"
                  disabled={
                    isSubmitting ||
                    (interaction.type === 'rating' && selectedStar === 0)
                  }
                  className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{isSubmitting ? 'Gönderiliyor...' : 'Sunuma Gönder'}</span>
                </button>
              </form>
            ) : null}

            {/* Previous Open-Ended Responses sent by this participant on this slide */}
            {interaction.type === 'open_ended' && myResponses.length > 0 && canSubmitAgain && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Bu Slayta Gönderdikleriniz ({myResponses.length})
                </p>
                <div className="space-y-1.5">
                  {myResponses.map((r) => (
                    <div
                      key={r.id}
                      className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-700 font-medium"
                    >
                      {Array.isArray(r.value) ? r.value.join(', ') : String(r.value)}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
