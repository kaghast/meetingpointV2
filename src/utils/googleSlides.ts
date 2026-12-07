import { Presentation, PresentationSlide } from '../types';

export interface ParsedGoogleSlidesUrl {
  valid: boolean;
  canonicalUrl: string;
  googleSlidesId: string;
  isPublishedUrl: boolean;
  slideObjectId?: string;
  error?: string;
}

const SLIDE_ID_REGEX = /^[a-zA-Z0-9_-]{10,160}$/;
const SLIDE_OBJECT_ID_REGEX = /^(id\.[a-zA-Z0-9_.-]+|p\d+)$/;

/**
 * Safely parses and validates a Google Slides URL (or iframe snippet containing a Google Slides URL).
 * Strictly restricts protocol to https: and hostname to docs.google.com to prevent unsafe iframe sources.
 */
export function parseGoogleSlidesInput(rawInput: string): ParsedGoogleSlidesUrl {
  if (!rawInput || typeof rawInput !== 'string') {
    return {
      valid: false,
      canonicalUrl: '',
      googleSlidesId: '',
      isPublishedUrl: false,
      error: 'Lütfen geçerli bir Google Slides bağlantısı girin.',
    };
  }

  let candidate = rawInput.trim();

  // If user pasted an <iframe> embed code from Google Slides, safely extract its src attribute
  if (candidate.toLowerCase().includes('<iframe')) {
    const srcMatch = candidate.match(/src\s*=\s*["']([^"']+)["']/i);
    if (srcMatch && srcMatch[1]) {
      candidate = srcMatch[1].trim();
    }
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(candidate);
  } catch {
    return {
      valid: false,
      canonicalUrl: '',
      googleSlidesId: '',
      isPublishedUrl: false,
      error: 'Geçersiz URL formatı. Örnek: https://docs.google.com/presentation/d/.../edit',
    };
  }

  // Strict security check: only https://docs.google.com
  if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname.toLowerCase() !== 'docs.google.com') {
    return {
      valid: false,
      canonicalUrl: '',
      googleSlidesId: '',
      isPublishedUrl: false,
      error: 'Yalnızca https://docs.google.com/presentation/... adresleri desteklenir.',
    };
  }

  // Match published format: /presentation/d/e/{PUB_ID}/...
  const pubMatch = parsedUrl.pathname.match(/^\/presentation\/d\/e\/([a-zA-Z0-9_-]+)(?:\/|$)/);
  // Match standard format: /presentation/d/{DECK_ID}/...
  const stdMatch = parsedUrl.pathname.match(/^\/presentation\/d\/([a-zA-Z0-9_-]+)(?:\/|$)/);

  let googleSlidesId = '';
  let isPublishedUrl = false;

  if (pubMatch && pubMatch[1] && SLIDE_ID_REGEX.test(pubMatch[1])) {
    googleSlidesId = pubMatch[1];
    isPublishedUrl = true;
  } else if (stdMatch && stdMatch[1] && stdMatch[1] !== 'e' && SLIDE_ID_REGEX.test(stdMatch[1])) {
    googleSlidesId = stdMatch[1];
    isPublishedUrl = false;
  } else {
    return {
      valid: false,
      canonicalUrl: '',
      googleSlidesId: '',
      isPublishedUrl: false,
      error: 'Google Slides sunum kimliği (ID) bulunamadı. Paylaşım veya Web\'de Yayınla bağlantısını yapıştırın.',
    };
  }

  // Optional slide object id from hash (#slide=id.g...) or query (?slide=id.g...)
  let slideObjectId: string | undefined;
  const hashSlideMatch = parsedUrl.hash.match(/slide=([a-zA-Z0-9_.-]+)/);
  const querySlide = parsedUrl.searchParams.get('slide');
  const rawSlideId = hashSlideMatch?.[1] || querySlide || '';
  if (rawSlideId && SLIDE_OBJECT_ID_REGEX.test(rawSlideId)) {
    slideObjectId = rawSlideId.startsWith('id.') ? rawSlideId : `id.${rawSlideId}`;
  }

  const canonicalUrl = isPublishedUrl
    ? `https://docs.google.com/presentation/d/e/${googleSlidesId}/pub`
    : `https://docs.google.com/presentation/d/${googleSlidesId}/edit`;

  return {
    valid: true,
    canonicalUrl,
    googleSlidesId,
    isPublishedUrl,
    slideObjectId,
  };
}

/**
 * Extracts a safe Google Slide object ID from either a full slide URL or raw fragment like "id.g2ab12..."
 */
export function sanitizeGoogleSlideObjectId(input: string): string | undefined {
  const trimmed = (input || '').trim();
  if (!trimmed) return undefined;

  // Check if full URL with #slide=...
  const match = trimmed.match(/slide=([a-zA-Z0-9_.-]+)/);
  const candidate = match ? match[1] : trimmed.replace(/^#/, '');

  if (SLIDE_OBJECT_ID_REGEX.test(candidate)) {
    return candidate.startsWith('id.') ? candidate : `id.${candidate}`;
  }
  return undefined;
}

/**
 * Builds a clean, safe Google Slides iframe embed URL targeting a specific slide.
 */
export function buildGoogleSlideEmbedUrl(
  presentation: Pick<Presentation, 'googleSlidesId' | 'isPublishedUrl'>,
  slide?: Pick<PresentationSlide, 'googleSlideNumber' | 'googleSlideObjectId'> | null,
  showNativeControls = false
): string {
  if (!presentation.googleSlidesId || !SLIDE_ID_REGEX.test(presentation.googleSlidesId)) {
    return '';
  }

  const basePath = presentation.isPublishedUrl
    ? `https://docs.google.com/presentation/d/e/${encodeURIComponent(presentation.googleSlidesId)}/embed`
    : `https://docs.google.com/presentation/d/${encodeURIComponent(presentation.googleSlidesId)}/embed`;

  const params = new URLSearchParams({
    start: 'false',
    loop: 'false',
    delayms: '60000',
  });

  if (!showNativeControls) {
    params.set('rm', 'minimal');
  }

  let slideFragment = '';
  if (slide?.googleSlideObjectId && SLIDE_OBJECT_ID_REGEX.test(slide.googleSlideObjectId)) {
    slideFragment = `#slide=${encodeURIComponent(slide.googleSlideObjectId)}`;
  } else if (slide?.googleSlideNumber && slide.googleSlideNumber >= 1) {
    const num = Math.floor(slide.googleSlideNumber);
    slideFragment = num === 1 ? '#slide=id.p' : `#slide=id.p${num}`;
  }

  return `${basePath}?${params.toString()}${slideFragment}`;
}
