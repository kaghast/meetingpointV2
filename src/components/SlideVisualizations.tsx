import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Cloud,
  BarChart3,
  MessageSquareQuote,
  Eye,
  EyeOff,
  Sparkles,
  Pin,
  Trash2,
  Users,
  X,
  Star,
  Contact,
  Mail,
  Phone,
  Download,
  UserCheck,
} from 'lucide-react';
import {
  PresentationSlide,
  PresentationSlideResponse,
  PresentationSlideStats,
  WordCloudItem,
  ContactFormValue,
  ContactSubmissionEntry,
} from '../types';
import { downloadCSV, generateContactsCSV } from '../utils/csv';

const WORD_PALETTE_LIGHT = [
  '#2563EB', // blue-600
  '#0D9488', // teal-600
  '#7C3AED', // violet-600
  '#D97706', // amber-600
  '#E11D48', // rose-600
  '#059669', // emerald-600
  '#4F46E5', // indigo-600
  '#0284C7', // sky-600
];

const WORD_PALETTE_DARK = [
  '#60A5FA', // blue-400
  '#2DD4BF', // teal-400
  '#A78BFA', // violet-400
  '#FBBF24', // amber-400
  '#FB7185', // rose-400
  '#34D399', // emerald-400
  '#818CF8', // indigo-400
  '#38BDF8', // sky-400
];

const BAR_COLORS = [
  { fill: '#2563EB', darkFill: '#3B82F6', soft: 'bg-blue-500/15 text-blue-600 dark:text-blue-300' },
  { fill: '#0D9488', darkFill: '#14B8A6', soft: 'bg-teal-500/15 text-teal-600 dark:text-teal-300' },
  { fill: '#D97706', darkFill: '#F59E0B', soft: 'bg-amber-500/15 text-amber-600 dark:text-amber-300' },
  { fill: '#E11D48', darkFill: '#F43F5E', soft: 'bg-rose-500/15 text-rose-600 dark:text-rose-300' },
  { fill: '#7C3AED', darkFill: '#8B5CF6', soft: 'bg-violet-500/15 text-violet-600 dark:text-violet-300' },
  { fill: '#059669', darkFill: '#10B981', soft: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' },
  { fill: '#0284C7', darkFill: '#0EA5E9', soft: 'bg-sky-500/15 text-sky-600 dark:text-sky-300' },
  { fill: '#EA580C', darkFill: '#F97316', soft: 'bg-orange-500/15 text-orange-600 dark:text-orange-300' },
];

/**
 * Computes slide response statistics on the client from raw PresentationSlideResponse records.
 */
export function computeClientSlideStats(
  slide: PresentationSlide | null | undefined,
  allResponses: PresentationSlideResponse[],
  presentationId: string
): PresentationSlideStats | null {
  if (!slide || !slide.interaction) return null;

  const slideResponses = allResponses.filter(
    (r) => r.presentationId === presentationId && r.slideId === slide.id
  );
  const uniqueParticipants = new Set(slideResponses.map((r) => r.participantId)).size;

  const stats: PresentationSlideStats = {
    slideId: slide.id,
    type: slide.interaction.type,
    totalResponses: slideResponses.length,
    uniqueParticipants,
  };

  if (slide.interaction.type === 'word_cloud') {
    const wordMap: Record<string, { label: string; count: number }> = {};
    for (const resp of slideResponses) {
      const words = Array.isArray(resp.value) ? resp.value : [String(resp.value || '')];
      for (const raw of words) {
        const cleaned = String(raw || '').trim().replace(/\s+/g, ' ');
        if (!cleaned) continue;
        const key = cleaned.toLocaleLowerCase('tr-TR');
        if (!wordMap[key]) {
          wordMap[key] = { label: cleaned, count: 0 };
        }
        wordMap[key].count += 1;
      }
    }
    stats.wordCloud = Object.values(wordMap)
      .map((item) => ({ word: item.label, count: item.count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 60);
  } else if (slide.interaction.type === 'multiple_choice') {
    const dist: Record<string, number> = {};
    (slide.interaction.options || []).forEach((opt) => {
      dist[opt] = 0;
    });
    for (const resp of slideResponses) {
      if (Array.isArray(resp.value)) {
        for (const v of resp.value) {
          dist[String(v)] = (dist[String(v)] || 0) + 1;
        }
      } else {
        const key = String(resp.value);
        dist[key] = (dist[key] || 0) + 1;
      }
    }
    stats.choiceDistribution = dist;
  } else if (slide.interaction.type === 'rating') {
    const dist: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let sum = 0;
    let validCount = 0;
    for (const resp of slideResponses) {
      const num = Math.round(Number(resp.value));
      if (!isNaN(num) && num >= 1 && num <= 5) {
        dist[num] = (dist[num] || 0) + 1;
        sum += num;
        validCount++;
      }
    }
    stats.ratingDistribution = dist;
    stats.ratingAverage = validCount > 0 ? Number((sum / validCount).toFixed(1)) : 0;
  } else if (slide.interaction.type === 'contact_form') {
    stats.contactEntries = [...slideResponses]
      .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime())
      .map((r) => {
        const val =
          r.value && typeof r.value === 'object' && !Array.isArray(r.value)
            ? (r.value as ContactFormValue)
            : { fullName: String(r.value || ''), email: '' };
        return {
          id: r.id,
          fullName: val.fullName || 'İsimsiz',
          email: val.email || '',
          phone: val.phone,
          submittedAt: r.submittedAt,
        };
      });
  } else if (slide.interaction.type === 'open_ended') {
    stats.openEndedEntries = [...slideResponses]
      .sort((a, b) => {
        if (Boolean(a.highlighted) !== Boolean(b.highlighted)) {
          return a.highlighted ? -1 : 1;
        }
        return new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime();
      })
      .map((r) => ({
        id: r.id,
        text: Array.isArray(r.value) ? r.value.join(', ') : String(r.value || ''),
        participantName: r.participantName,
        participantAvatar: r.participantAvatar,
        submittedAt: r.submittedAt,
        highlighted: Boolean(r.highlighted),
      }));
  }

  return stats;
}

interface WordCloudProps {
  words: WordCloudItem[];
  theme?: 'light' | 'dark';
  compact?: boolean;
}

export const WordCloudVisualization: React.FC<WordCloudProps> = ({
  words,
  theme = 'light',
  compact = false,
}) => {
  // Center-weighted ordering so the most popular words gravitate to the visual center
  const arrangedWords = useMemo(() => {
    if (!words || words.length === 0) return [];
    const sorted = [...words].sort((a, b) => b.count - a.count);
    const result: (WordCloudItem & { rank: number })[] = [];
    sorted.forEach((item, index) => {
      const entry = { ...item, rank: index };
      if (index % 2 === 0) {
        result.push(entry);
      } else {
        result.unshift(entry);
      }
    });
    return result;
  }, [words]);

  const maxCount = useMemo(
    () => Math.max(1, ...words.map((w) => w.count)),
    [words]
  );

  const palette = theme === 'dark' ? WORD_PALETTE_DARK : WORD_PALETTE_LIGHT;

  if (!words || words.length === 0) {
    return (
      <div
        className={`flex flex-col items-center justify-center text-center py-10 px-6 ${
          theme === 'dark' ? 'text-slate-400' : 'text-slate-500'
        }`}
      >
        <Cloud className={`w-10 h-10 mb-3 ${theme === 'dark' ? 'text-slate-600' : 'text-slate-300'}`} />
        <p className={`font-bold ${compact ? 'text-sm' : 'text-base'} ${theme === 'dark' ? 'text-slate-200' : 'text-slate-700'}`}>
          Kelime Bulutu Bekleniyor
        </p>
        <p className="text-xs mt-1 max-w-xs">
          Katılımcılar telefonlarından kelime gönderdikçe sık tekrarlanan ifadeler büyüyerek burada canlı belirecektir.
        </p>
      </div>
    );
  }

  const minSize = compact ? 0.85 : 1.05;
  const maxSize = compact ? 2.15 : 3.45;

  return (
    <div className={`w-full flex flex-wrap items-center justify-center content-center ${compact ? 'gap-x-3 gap-y-2 py-4 px-2' : 'gap-x-5 gap-y-3 py-6 px-4'}`}>
      <AnimatePresence mode="popLayout">
        {arrangedWords.map((item) => {
          const ratio = maxCount > 1 ? (item.count - 1) / (maxCount - 1) : 1;
          const fontSizeRem =
            words.length === 1
              ? compact
                ? 1.9
                : 2.8
              : minSize + Math.pow(ratio, 0.78) * (maxSize - minSize);
          const color = palette[item.rank % palette.length];
          const fontWeight = ratio > 0.65 ? 800 : ratio > 0.3 ? 700 : 600;

          return (
            <motion.span
              key={item.word.toLocaleLowerCase('tr-TR')}
              layout
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.6 }}
              transition={{ type: 'spring', stiffness: 320, damping: 24 }}
              title={`${item.word}: ${item.count} kez`}
              className="group relative inline-flex items-baseline gap-1 leading-none tracking-tight select-none cursor-default transition-transform hover:scale-105"
              style={{
                fontSize: `${fontSizeRem.toFixed(2)}rem`,
                fontWeight,
                color,
              }}
            >
              <span>{item.word}</span>
              {item.count > 1 && (
                <sup
                  className={`font-mono font-bold tabular-nums opacity-70 ${
                    compact ? 'text-[10px]' : 'text-xs'
                  }`}
                >
                  {item.count}
                </sup>
              )}
            </motion.span>
          );
        })}
      </AnimatePresence>
    </div>
  );
};

interface MultipleChoiceProps {
  options: string[];
  distribution: Record<string, number>;
  totalResponses: number;
  theme?: 'light' | 'dark';
  compact?: boolean;
}

export const MultipleChoiceVisualization: React.FC<MultipleChoiceProps> = ({
  options,
  distribution,
  totalResponses,
  theme = 'light',
  compact = false,
}) => {
  const orderedOptions = useMemo(() => {
    const base = options.length > 0 ? options : Object.keys(distribution || {});
    const extraKeys = Object.keys(distribution || {}).filter((k) => !base.includes(k));
    return [...base, ...extraKeys];
  }, [options, distribution]);

  const counts = orderedOptions.map((opt) => distribution[opt] || 0);
  const totalSelections = counts.reduce((sum, c) => sum + c, 0);
  const maxCount = Math.max(1, ...counts);

  if (orderedOptions.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-400">
        Henüz seçenek tanımlanmamış.
      </div>
    );
  }

  // Use crisp horizontal bars when there are > 6 options or in very compact view; vertical Mentimeter bars otherwise
  const useVerticalBars = orderedOptions.length <= 6;

  if (!useVerticalBars) {
    return (
      <div className="w-full space-y-3 py-2">
        {orderedOptions.map((opt, idx) => {
          const count = distribution[opt] || 0;
          const pct = totalSelections > 0 ? Math.round((count / totalSelections) * 100) : 0;
          const color = BAR_COLORS[idx % BAR_COLORS.length];
          return (
            <div key={opt} className="space-y-1.5">
              <div className="flex items-center justify-between gap-3 text-xs sm:text-sm">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-6 h-6 rounded-md font-mono font-bold text-xs flex items-center justify-center shrink-0 text-white"
                    style={{ backgroundColor: theme === 'dark' ? color.darkFill : color.fill }}
                  >
                    {String.fromCharCode(65 + idx)}
                  </span>
                  <span className={`font-semibold truncate ${theme === 'dark' ? 'text-slate-100' : 'text-slate-800'}`}>
                    {opt}
                  </span>
                </div>
                <span className={`font-mono font-bold tabular-nums shrink-0 ${theme === 'dark' ? 'text-slate-200' : 'text-slate-700'}`}>
                  {count} <span className="opacity-65 font-medium">({pct}%)</span>
                </span>
              </div>
              <div className={`w-full h-3 rounded-lg overflow-hidden ${theme === 'dark' ? 'bg-white/10' : 'bg-slate-100'}`}>
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={{ type: 'spring', stiffness: 180, damping: 24 }}
                  className="h-full rounded-lg"
                  style={{ backgroundColor: theme === 'dark' ? color.darkFill : color.fill }}
                />
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col justify-end">
      <div
        className={`w-full grid items-end ${compact ? 'gap-2.5 h-44 pt-6' : 'gap-4 sm:gap-6 h-64 sm:h-72 pt-8'}`}
        style={{ gridTemplateColumns: `repeat(${orderedOptions.length}, minmax(0, 1fr))` }}
      >
        {orderedOptions.map((opt, idx) => {
          const count = distribution[opt] || 0;
          const pct = totalSelections > 0 ? Math.round((count / totalSelections) * 100) : 0;
          const heightPct = totalSelections > 0 ? Math.max(6, Math.round((count / maxCount) * 100)) : 4;
          const color = BAR_COLORS[idx % BAR_COLORS.length];

          return (
            <div key={opt} className="h-full flex flex-col justify-end items-center min-w-0">
              <div className="mb-2 text-center">
                <div
                  className={`font-mono font-extrabold tabular-nums leading-none ${
                    compact ? 'text-sm' : 'text-lg sm:text-2xl'
                  } ${theme === 'dark' ? 'text-white' : 'text-slate-900'}`}
                >
                  {count}
                </div>
                <div
                  className={`font-mono font-medium tabular-nums mt-0.5 ${
                    compact ? 'text-[10px]' : 'text-xs'
                  } ${theme === 'dark' ? 'text-slate-400' : 'text-slate-500'}`}
                >
                  %{pct}
                </div>
              </div>

              <div className="w-full flex-1 flex items-end justify-center">
                <motion.div
                  initial={{ height: '4%' }}
                  animate={{ height: `${heightPct}%` }}
                  transition={{ type: 'spring', stiffness: 190, damping: 22 }}
                  className="w-full max-w-[96px] rounded-t-xl shadow-xs"
                  style={{
                    backgroundColor: theme === 'dark' ? color.darkFill : color.fill,
                    opacity: count === 0 ? 0.25 : 1,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Baseline + Option Labels */}
      <div
        className={`w-full border-t pt-3 mt-1 grid ${compact ? 'gap-2.5' : 'gap-4 sm:gap-6'} ${
          theme === 'dark' ? 'border-white/15' : 'border-slate-200'
        }`}
        style={{ gridTemplateColumns: `repeat(${orderedOptions.length}, minmax(0, 1fr))` }}
      >
        {orderedOptions.map((opt, idx) => {
          const color = BAR_COLORS[idx % BAR_COLORS.length];
          return (
            <div key={opt} className="text-center min-w-0 px-0.5">
              <div
                className="w-5 h-5 mx-auto mb-1 rounded-md font-mono font-bold text-[11px] flex items-center justify-center text-white"
                style={{ backgroundColor: theme === 'dark' ? color.darkFill : color.fill }}
              >
                {String.fromCharCode(65 + idx)}
              </div>
              <p
                title={opt}
                className={`font-semibold leading-snug line-clamp-2 ${
                  compact ? 'text-[11px]' : 'text-xs sm:text-sm'
                } ${theme === 'dark' ? 'text-slate-200' : 'text-slate-700'}`}
              >
                {opt}
              </p>
            </div>
          );
        })}
      </div>

      {totalResponses === 0 && (
        <p className={`text-center text-xs mt-4 ${theme === 'dark' ? 'text-slate-400' : 'text-slate-400'}`}>
          Katılımcı oyları geldiğinde sütunlar canlı olarak yükselecektir.
        </p>
      )}
    </div>
  );
};

interface OpenEndedProps {
  entries: NonNullable<PresentationSlideStats['openEndedEntries']>;
  theme?: 'light' | 'dark';
  compact?: boolean;
  onToggleHighlight?: (responseId: string) => void;
  onDeleteResponse?: (responseId: string) => void;
}

export const OpenEndedVisualization: React.FC<OpenEndedProps> = ({
  entries,
  theme = 'light',
  compact = false,
  onToggleHighlight,
  onDeleteResponse,
}) => {
  const highlightedEntry = useMemo(
    () => entries.find((e) => e.highlighted),
    [entries]
  );

  if (!entries || entries.length === 0) {
    return (
      <div
        className={`flex flex-col items-center justify-center text-center py-10 px-6 ${
          theme === 'dark' ? 'text-slate-400' : 'text-slate-500'
        }`}
      >
        <MessageSquareQuote className={`w-10 h-10 mb-3 ${theme === 'dark' ? 'text-slate-600' : 'text-slate-300'}`} />
        <p className={`font-bold ${compact ? 'text-sm' : 'text-base'} ${theme === 'dark' ? 'text-slate-200' : 'text-slate-700'}`}>
          Açık Uçlu Yanıtlar Bekleniyor
        </p>
        <p className="text-xs mt-1 max-w-xs">
          Katılımcıların gönderdiği görüşler ve fikirler kartlar halinde burada canlı akacaktır.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full space-y-4">
      {/* Spotlight Featured Card */}
      <AnimatePresence>
        {highlightedEntry && !compact && (
          <motion.div
            key={`spotlight-${highlightedEntry.id}`}
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.98 }}
            className={`relative rounded-2xl p-5 sm:p-6 border ${
              theme === 'dark'
                ? 'bg-blue-600/20 border-blue-400/50 text-white'
                : 'bg-blue-50 border-blue-300 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-blue-500">
                <Sparkles className="w-4 h-4" />
                <span>Öne Çıkarılan Yanıt</span>
              </div>
              {onToggleHighlight && (
                <button
                  type="button"
                  onClick={() => onToggleHighlight(highlightedEntry.id)}
                  className={`p-1 rounded-lg transition-colors cursor-pointer ${
                    theme === 'dark'
                      ? 'hover:bg-white/10 text-slate-300'
                      : 'hover:bg-blue-100 text-slate-600'
                  }`}
                  title="Öne çıkarmayı kaldır"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <p className="text-lg sm:text-2xl font-bold leading-snug">
              “{highlightedEntry.text}”
            </p>
            <div className={`mt-3 text-xs font-medium ${theme === 'dark' ? 'text-blue-200/80' : 'text-slate-600'}`}>
              {highlightedEntry.participantAvatar || '👤'} {highlightedEntry.participantName || 'Anonim'}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Response Cards Grid */}
      <div
        className={`grid gap-3 ${
          compact
            ? 'grid-cols-1 max-h-56 overflow-y-auto pr-1'
            : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 max-h-[54vh] overflow-y-auto pr-1'
        }`}
      >
        <AnimatePresence initial={false}>
          {entries.map((entry) => (
            <motion.div
              key={entry.id}
              layout
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94 }}
              transition={{ duration: 0.2 }}
              className={`group rounded-2xl p-4 border transition-colors flex flex-col justify-between gap-3 ${
                entry.highlighted
                  ? theme === 'dark'
                    ? 'bg-blue-500/15 border-blue-400/50 text-white'
                    : 'bg-blue-50/80 border-blue-300 text-slate-900'
                  : theme === 'dark'
                  ? 'bg-white/[0.06] border-white/10 text-slate-100 hover:bg-white/[0.09]'
                  : 'bg-white border-slate-200 text-slate-800 hover:border-slate-300'
              }`}
            >
              <p className={`${compact ? 'text-xs' : 'text-sm sm:text-base'} font-medium leading-relaxed break-words`}>
                {entry.text}
              </p>

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className={`text-[11px] font-medium truncate ${theme === 'dark' ? 'text-slate-400' : 'text-slate-500'}`}>
                  {entry.participantAvatar || '👤'} {entry.participantName || 'Anonim'} ·{' '}
                  <span className="font-mono tabular-nums">
                    {new Date(entry.submittedAt).toLocaleTimeString('tr-TR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </span>

                {(onToggleHighlight || onDeleteResponse) && (
                  <div className="flex items-center gap-1 opacity-75 group-hover:opacity-100 transition-opacity shrink-0">
                    {onToggleHighlight && (
                      <button
                        type="button"
                        onClick={() => onToggleHighlight(entry.id)}
                        title={entry.highlighted ? 'Öne çıkarmayı kaldır' : 'Ekranda öne çıkar'}
                        className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                          entry.highlighted
                            ? 'bg-blue-600 text-white'
                            : theme === 'dark'
                            ? 'text-slate-400 hover:text-white hover:bg-white/10'
                            : 'text-slate-400 hover:text-blue-600 hover:bg-blue-50'
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onDeleteResponse && (
                      <button
                        type="button"
                        onClick={() => onDeleteResponse(entry.id)}
                        title="Yanıtı gizle / sil"
                        className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                          theme === 'dark'
                            ? 'text-slate-400 hover:text-rose-400 hover:bg-rose-500/15'
                            : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
};

interface StarRatingProps {
  average: number;
  distribution: Record<number, number>;
  totalResponses: number;
  labels?: { min: string; max: string };
  theme?: 'light' | 'dark';
  compact?: boolean;
}

export const StarRatingVisualization: React.FC<StarRatingProps> = ({
  average,
  distribution,
  totalResponses,
  labels,
  theme = 'light',
  compact = false,
}) => {
  const starTiers = [5, 4, 3, 2, 1];
  const isDark = theme === 'dark';

  return (
    <div className="w-full space-y-5">
      {/* Average Score Hero */}
      <div
        className={`rounded-2xl border ${compact ? 'p-4' : 'p-6 sm:p-7'} flex flex-col sm:flex-row items-center justify-between gap-4 ${
          isDark
            ? 'bg-white/[0.04] border-white/10'
            : 'bg-amber-50/50 border-amber-200/80'
        }`}
      >
        <div className="text-center sm:text-left">
          <p className={`text-xs font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Ortalama Değerlendirme
          </p>
          <div className="flex items-baseline justify-center sm:justify-start gap-1.5 mt-1">
            <span
              className={`font-mono font-extrabold tabular-nums leading-none ${
                compact ? 'text-3xl' : 'text-5xl sm:text-6xl'
              } ${isDark ? 'text-white' : 'text-slate-900'}`}
            >
              {totalResponses > 0 ? average.toFixed(1) : '0.0'}
            </span>
            <span className={`font-mono font-bold ${compact ? 'text-sm' : 'text-lg'} ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              / 5
            </span>
          </div>
          <p className={`text-xs font-mono tabular-nums mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            {totalResponses} oy
          </p>
        </div>

        {/* Proportional 5-Star Display */}
        <div className="flex flex-col items-center sm:items-end gap-2">
          <div className="flex items-center gap-1.5">
            {[1, 2, 3, 4, 5].map((starIndex) => {
              const fillRatio = Math.max(0, Math.min(1, average - (starIndex - 1)));
              const iconSize = compact ? 'w-6 h-6' : 'w-8 h-8 sm:w-9 sm:h-9';
              return (
                <div key={starIndex} className={`relative ${iconSize}`}>
                  <Star
                    className={`${iconSize} ${isDark ? 'text-slate-700' : 'text-slate-200'}`}
                  />
                  {fillRatio > 0 && (
                    <div
                      className="absolute inset-0 overflow-hidden"
                      style={{ width: `${Math.round(fillRatio * 100)}%` }}
                    >
                      <Star className={`${iconSize} fill-amber-400 text-amber-400`} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {labels && (labels.min || labels.max) && (
            <div className={`text-[11px] font-medium flex items-center gap-2 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              <span>1: {labels.min}</span>
              <span aria-hidden="true">·</span>
              <span>5: {labels.max}</span>
            </div>
          )}
        </div>
      </div>

      {/* 5-to-1 Star Distribution Bars */}
      <div className="space-y-2.5">
        {starTiers.map((star) => {
          const count = distribution?.[star] || 0;
          const pct = totalResponses > 0 ? Math.round((count / totalResponses) * 100) : 0;
          return (
            <div key={star} className="flex items-center gap-3">
              <div className="w-12 flex items-center justify-end gap-1 shrink-0">
                <span className={`font-mono font-bold tabular-nums ${compact ? 'text-xs' : 'text-sm'} ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>
                  {star}
                </span>
                <Star className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} fill-amber-400 text-amber-400`} />
              </div>

              <div className={`flex-1 ${compact ? 'h-2.5' : 'h-3.5'} rounded-lg overflow-hidden ${isDark ? 'bg-white/10' : 'bg-slate-100'}`}>
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={{ type: 'spring', stiffness: 180, damping: 24 }}
                  className="h-full rounded-lg bg-amber-400"
                />
              </div>

              <div className={`w-20 text-right font-mono font-bold tabular-nums shrink-0 ${compact ? 'text-[11px]' : 'text-xs'} ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                {count} <span className="opacity-65 font-medium">(%{pct})</span>
              </div>
            </div>
          );
        })}
      </div>

      {totalResponses === 0 && (
        <p className={`text-center text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          Katılımcılar 1-5 arası yıldız verdikçe ortalama puan ve dağılım burada canlı güncellenecektir.
        </p>
      )}
    </div>
  );
};

function maskContactEmail(email: string): string {
  const parts = String(email || '').split('@');
  if (parts.length !== 2) return '***';
  const [local, domain] = parts;
  const visible = local.length <= 2 ? local.charAt(0) + '*' : local.slice(0, 2) + '***';
  return `${visible}@${domain}`;
}

function maskContactPhone(phone?: string): string | undefined {
  if (!phone) return undefined;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '***';
  return `*** *** ${digits.slice(-4)}`;
}

interface ContactFormVizProps {
  entries: ContactSubmissionEntry[];
  slideTitle?: string;
  theme?: 'light' | 'dark';
  compact?: boolean;
  onDeleteResponse?: (responseId: string) => void;
}

export const ContactFormVisualization: React.FC<ContactFormVizProps> = ({
  entries,
  slideTitle = 'iletisim-bilgileri',
  theme = 'light',
  compact = false,
  onDeleteResponse,
}) => {
  const [revealDetails, setRevealDetails] = useState(false);
  const isDark = theme === 'dark';

  const handleExport = () => {
    if (!entries || entries.length === 0) return;
    const slug = slideTitle
      .toLocaleLowerCase('tr-TR')
      .replace(/[^a-z0-9ğüşıöç]+/gi, '-')
      .replace(/^-|-$/g, '') || 'iletisim';
    downloadCSV(`${slug}-iletisim-${Date.now()}.csv`, generateContactsCSV(entries));
  };

  if (!entries || entries.length === 0) {
    return (
      <div
        className={`flex flex-col items-center justify-center text-center py-10 px-6 ${
          isDark ? 'text-slate-400' : 'text-slate-500'
        }`}
      >
        <Contact className={`w-10 h-10 mb-3 ${isDark ? 'text-slate-600' : 'text-slate-300'}`} />
        <p className={`font-bold ${compact ? 'text-sm' : 'text-base'} ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
          İletişim Formu Yanıtları Bekleniyor
        </p>
        <p className="text-xs mt-1 max-w-xs">
          Katılımcılar ad soyad, e-posta ve opsiyonel cep telefonu bilgilerini gönderdikçe kayıtlar burada toplanacaktır.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full space-y-4">
      {/* Summary & Privacy Action Strip */}
      <div
        className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
          isDark
            ? 'bg-white/[0.04] border-white/10'
            : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              isDark ? 'bg-blue-500/20 text-blue-300' : 'bg-blue-50 text-blue-600'
            }`}
          >
            <UserCheck className="w-5 h-5" />
          </div>
          <div>
            <p className={`font-mono font-extrabold tabular-nums ${compact ? 'text-lg' : 'text-2xl'} leading-none ${isDark ? 'text-white' : 'text-slate-900'}`}>
              {entries.length}
            </p>
            <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              İletişim formu kaydedildi
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setRevealDetails((prev) => !prev)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isDark
                ? 'bg-white/10 hover:bg-white/15 border-white/15 text-slate-100'
                : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700'
            }`}
            title="E-posta ve telefon numaralarını ekranda göster veya gizle"
          >
            {revealDetails ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{revealDetails ? 'Bilgileri Gizle' : 'Detayları Göster'}</span>
          </button>

          <button
            type="button"
            onClick={handleExport}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Toplanan iletişim bilgilerini CSV olarak indir"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV İndir</span>
          </button>
        </div>
      </div>

      {/* Submissions List */}
      <div
        className={`space-y-2 overflow-y-auto pr-1 ${
          compact ? 'max-h-52' : 'max-h-[46vh]'
        }`}
      >
        <AnimatePresence initial={false}>
          {entries.map((entry) => {
            const shownEmail = revealDetails ? entry.email : maskContactEmail(entry.email);
            const shownPhone = entry.phone
              ? revealDetails
                ? entry.phone
                : maskContactPhone(entry.phone)
              : null;

            return (
              <motion.div
                key={entry.id}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96 }}
                className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 ${
                  isDark
                    ? 'bg-white/[0.05] border-white/10 text-slate-100'
                    : 'bg-white border-slate-200 text-slate-800'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={`font-bold truncate ${compact ? 'text-xs' : 'text-sm'} ${isDark ? 'text-white' : 'text-slate-900'}`}>
                      {entry.fullName}
                    </span>
                    <span className={`text-[11px] font-mono tabular-nums shrink-0 ${isDark ? 'text-slate-400' : 'text-slate-400'}`}>
                      {new Date(entry.submittedAt).toLocaleTimeString('tr-TR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  <div className={`mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                    <span className="inline-flex items-center gap-1 truncate">
                      <Mail className="w-3 h-3 opacity-70 shrink-0" />
                      <span className="font-mono text-[11px] truncate">{shownEmail}</span>
                    </span>
                    {shownPhone && (
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <Phone className="w-3 h-3 opacity-70 shrink-0" />
                        <span className="font-mono text-[11px] tabular-nums">{shownPhone}</span>
                      </span>
                    )}
                  </div>
                </div>

                {onDeleteResponse && (
                  <button
                    type="button"
                    onClick={() => onDeleteResponse(entry.id)}
                    title="Kaydı sil"
                    className={`p-1.5 rounded-lg transition-colors shrink-0 cursor-pointer ${
                      isDark
                        ? 'text-slate-400 hover:text-rose-400 hover:bg-rose-500/15'
                        : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
};

interface SlideVisualizationRouterProps {
  slide: PresentationSlide;
  stats: PresentationSlideStats | null;
  showResults?: boolean;
  theme?: 'light' | 'dark';
  compact?: boolean;
  onToggleHighlight?: (responseId: string) => void;
  onDeleteResponse?: (responseId: string) => void;
}

export const SlideVisualizationRouter: React.FC<SlideVisualizationRouterProps> = ({
  slide,
  stats,
  showResults = true,
  theme = 'light',
  compact = false,
  onToggleHighlight,
  onDeleteResponse,
}) => {
  if (!slide.interaction) return null;

  if (!showResults) {
    return (
      <div
        className={`flex flex-col items-center justify-center text-center py-12 px-6 rounded-2xl border ${
          theme === 'dark'
            ? 'bg-white/[0.04] border-white/10 text-slate-300'
            : 'bg-slate-50 border-slate-200 text-slate-600'
        }`}
      >
        <div
          className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-3 ${
            theme === 'dark' ? 'bg-white/10 text-slate-200' : 'bg-white border border-slate-200 text-slate-600'
          }`}
        >
          <EyeOff className="w-6 h-6" />
        </div>
        <h4 className={`font-bold text-base ${theme === 'dark' ? 'text-white' : 'text-slate-900'}`}>
          Sonuçlar Geçici Olarak Gizlendi
        </h4>
        <p className={`text-xs mt-1 max-w-xs ${theme === 'dark' ? 'text-slate-400' : 'text-slate-500'}`}>
          Katılımcılar yanıt göndermeye devam edebilir. Hazır olduğunuzda alt bardan sonuçları açabilirsiniz.
        </p>
        {stats && (
          <div className={`mt-4 inline-flex items-center gap-1.5 text-xs font-mono font-bold tabular-nums ${theme === 'dark' ? 'text-blue-400' : 'text-blue-600'}`}>
            <Users className="w-3.5 h-3.5" />
            <span>{stats.totalResponses} yanıt toplandı</span>
          </div>
        )}
      </div>
    );
  }

  if (slide.interaction.type === 'word_cloud') {
    return (
      <WordCloudVisualization
        words={stats?.wordCloud || []}
        theme={theme}
        compact={compact}
      />
    );
  }

  if (slide.interaction.type === 'multiple_choice') {
    return (
      <MultipleChoiceVisualization
        options={slide.interaction.options || []}
        distribution={stats?.choiceDistribution || {}}
        totalResponses={stats?.totalResponses || 0}
        theme={theme}
        compact={compact}
      />
    );
  }

  if (slide.interaction.type === 'rating') {
    return (
      <StarRatingVisualization
        average={stats?.ratingAverage || 0}
        distribution={stats?.ratingDistribution || { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }}
        totalResponses={stats?.totalResponses || 0}
        labels={slide.interaction.ratingLabels}
        theme={theme}
        compact={compact}
      />
    );
  }

  if (slide.interaction.type === 'contact_form') {
    return (
      <ContactFormVisualization
        entries={stats?.contactEntries || []}
        slideTitle={slide.title}
        theme={theme}
        compact={compact}
        onDeleteResponse={onDeleteResponse}
      />
    );
  }

  return (
    <OpenEndedVisualization
      entries={stats?.openEndedEntries || []}
      theme={theme}
      compact={compact}
      onToggleHighlight={onToggleHighlight}
      onDeleteResponse={onDeleteResponse}
    />
  );
};

export function getInteractionLabel(type?: string | null): string {
  if (type === 'word_cloud') return 'Kelime Bulutu';
  if (type === 'multiple_choice') return 'Çoktan Seçmeli';
  if (type === 'open_ended') return 'Açık Uçlu';
  if (type === 'rating') return '5 Yıldız Puanlama';
  if (type === 'contact_form') return 'İletişim Formu';
  return 'Sadece Slayt';
}

export function getInteractionIcon(type?: string | null) {
  if (type === 'word_cloud') return Cloud;
  if (type === 'multiple_choice') return BarChart3;
  if (type === 'open_ended') return MessageSquareQuote;
  if (type === 'rating') return Star;
  if (type === 'contact_form') return Contact;
  return Sparkles;
}
