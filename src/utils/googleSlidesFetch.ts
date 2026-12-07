import { PresentationSlide } from '../types';
import { parseGoogleSlidesInput } from './googleSlides';

export interface FetchedGoogleSlideItem {
  googleSlideNumber: number;
  googleSlideObjectId: string;
  title: string;
}

export interface GoogleSlidesFetchResult {
  ok: boolean;
  canonicalUrl?: string;
  googleSlidesId?: string;
  isPublishedUrl?: boolean;
  presentationTitle?: string;
  slides: FetchedGoogleSlideItem[];
  isPrivate?: boolean;
  error?: string;
}

const FETCH_TIMEOUT_MS = 8500;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024; // 8 MB safety cap

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCharCode(code)
        : '';
    })
    .replace(/\uFFFD/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanPresentationTitle(rawTitle: string): string {
  const decoded = decodeHtmlEntities(rawTitle || '');
  return decoded.replace(/\s*[-–—]\s*Google\s+Slides\s*$/i, '').trim();
}

function buildSlideDisplayTitle(slideNumber: number, extractedText?: string): string {
  const cleaned = (extractedText || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return `Slayt ${slideNumber}`;
  }
  const snippet = cleaned.length > 46 ? `${cleaned.slice(0, 45).trim()}…` : cleaned;
  return `Slayt ${slideNumber} — ${snippet}`;
}

/**
 * Safely fetches a Google Slides endpoint with strict SSRF controls:
 * - Only https://docs.google.com/presentation/... URLs constructed from validated IDs
 * - Manual redirect inspection (never follows redirects to non-Google or private hosts)
 * - Timeout and response size cap
 */
async function safeFetchGoogleSlidesPage(
  url: string
): Promise<{ status: number; html?: string; isPrivate?: boolean; error?: string }> {
  let currentUrl = url;

  for (let hop = 0; hop < 3; hop++) {
    let parsed: URL;
    try {
      parsed = new URL(currentUrl);
    } catch {
      return { status: 0, error: 'Geçersiz Google Slides adresi.' };
    }

    if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'docs.google.com') {
      return { status: 0, error: 'Güvenlik nedeniyle yalnızca docs.google.com adresine erişilebilir.' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; InteractiveSlidesReader/1.0)',
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const loc = response.headers.get('location');
        if (!loc) {
          return { status: response.status, error: 'Google Slides yönlendirmesi okunamadı.' };
        }
        const nextUrl = new URL(loc, currentUrl);
        const nextHost = nextUrl.hostname.toLowerCase();
        if (nextHost === 'accounts.google.com' || nextUrl.pathname.includes('ServiceLogin')) {
          return {
            status: 401,
            isPrivate: true,
            error:
              'Bu Google Slides sunumu özel/kısıtlı görünüyor. Slaytların otomatik alınması için Google Slides\'ta "Paylaş → Bağlantıya sahip olan herkes (Görüntüleyen)" veya "Dosya → Paylaş → Web\'de yayınla" ayarını açın.',
          };
        }
        if (nextUrl.protocol !== 'https:' || nextHost !== 'docs.google.com') {
          return {
            status: 403,
            error: 'Sunum bağlantısı harici bir adrese yönlendirildi.',
          };
        }
        currentUrl = nextUrl.toString();
        continue;
      }

      if (response.status === 401 || response.status === 403) {
        return {
          status: response.status,
          isPrivate: true,
          error:
            'Sunuma erişim izni yok. Google Slides\'ta "Paylaş → Bağlantıya sahip olan herkes (Görüntüleyen)" veya "Web\'de yayınla" seçeneğini aktif edin.',
        };
      }

      if (response.status === 404) {
        return {
          status: 404,
          error: 'Google Slides sunumu bulunamadı. Bağlantının doğru olduğundan emin olun.',
        };
      }

      if (!response.ok) {
        return {
          status: response.status,
          error: `Google Slides yanıt vermedi (HTTP ${response.status}).`,
        };
      }

      // Enforce byte size limit while reading stream
      const reader = response.body?.getReader();
      if (!reader) {
        const text = await response.text();
        return { status: 200, html: text.slice(0, MAX_RESPONSE_BYTES) };
      }

      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_RESPONSE_BYTES) {
            await reader.cancel();
            break;
          }
          chunks.push(value);
        }
      }
      const html = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
      return { status: 200, html };
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { status: 0, error: 'Google Slides sunumu zaman aşımına uğradı. Lütfen tekrar deneyin.' };
      }
      return { status: 0, error: 'Google Slides sunumuna bağlanılamadı.' };
    } finally {
      clearTimeout(timer);
    }
  }

  return { status: 0, error: 'Çok fazla yönlendirme nedeniyle sunum okunamadı.' };
}

/**
 * Extracts ordered slides + text snippets from Google Slides /htmlpresent HTML.
 */
function parseHtmlPresentDocument(html: string): {
  title?: string;
  slides: FetchedGoogleSlideItem[];
} {
  const metaTitleMatch = html.match(/<meta\s+itemprop=["']name["']\s+content=["']([^"']+)["']/i);
  const tagTitleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = cleanPresentationTitle(metaTitleMatch?.[1] || tagTitleMatch?.[1] || '');

  const sections = html.match(/<section\s+class=["']slide-content["'][\s\S]*?<\/section>/gi) || [];
  const slides: FetchedGoogleSlideItem[] = [];

  sections.forEach((sec, idx) => {
    const slideNumber = idx + 1;
    const pageIdMatch = sec.match(/pageid=([a-zA-Z0-9_.-]+)/i);
    const rawPageId = pageIdMatch?.[1] || `p${slideNumber}`;
    const googleSlideObjectId = rawPageId.startsWith('id.') ? rawPageId : `id.${rawPageId}`;

    // Extract clean visible text from slide shapes to give each slide a helpful title
    const visibleText = decodeHtmlEntities(
      sec
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
    );

    slides.push({
      googleSlideNumber: slideNumber,
      googleSlideObjectId,
      title: buildSlideDisplayTitle(slideNumber, visibleText),
    });
  });

  return { title: title || undefined, slides };
}

/**
 * Extracts ordered slide IDs and presentation title from Google Slides /embed viewerData.
 * Works for BOTH standard (/d/{id}/embed) and published (/d/e/{pubId}/embed) presentations.
 */
function parseEmbedViewerData(html: string): {
  title?: string;
  slides: FetchedGoogleSlideItem[];
} {
  let title = '';
  const viewerTitleMatch = html.match(/viewerData\s*=\s*\{[\s\S]{0,1200}?title:\s*'((?:\\'|[^'])*)'/);
  if (viewerTitleMatch?.[1]) {
    title = cleanPresentationTitle(viewerTitleMatch[1].replace(/\\'/g, "'"));
  } else {
    const tagTitleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    title = cleanPresentationTitle(tagTitleMatch?.[1] || '');
  }

  const slides: FetchedGoogleSlideItem[] = [];
  const docDataIdx = html.indexOf('docData:');
  if (docDataIdx >= 0) {
    const arrStart = html.indexOf('[', docDataIdx);
    if (arrStart >= 0) {
      let depth = 0;
      let inStr = false;
      let esc = false;
      let endIdx = -1;

      for (let i = arrStart; i < html.length; i++) {
        const ch = html[i];
        if (inStr) {
          if (esc) {
            esc = false;
          } else if (ch === '\\') {
            esc = true;
          } else if (ch === '"') {
            inStr = false;
          }
        } else {
          if (ch === '"') {
            inStr = true;
          } else if (ch === '[') {
            depth++;
          } else if (ch === ']') {
            depth--;
            if (depth === 0) {
              endIdx = i;
              break;
            }
          }
        }
      }

      if (endIdx > arrStart) {
        try {
          const parsedDocData = JSON.parse(html.slice(arrStart, endIdx + 1));
          const slidesArray = Array.isArray(parsedDocData?.[1]) ? parsedDocData[1] : [];
          slidesArray.forEach((entry: unknown, idx: number) => {
            if (!Array.isArray(entry) || typeof entry[0] !== 'string') return;
            const slideNumber = idx + 1;
            const rawId = entry[0].trim();
            if (!rawId) return;
            const googleSlideObjectId = rawId.startsWith('id.') ? rawId : `id.${rawId}`;

            // Some embed entries contain speaker notes or slide text in index 9
            let textHint = '';
            if (typeof entry[2] === 'string' && entry[2].trim()) {
              textHint = decodeHtmlEntities(entry[2]);
            }

            slides.push({
              googleSlideNumber: slideNumber,
              googleSlideObjectId,
              title: buildSlideDisplayTitle(slideNumber, textHint),
            });
          });
        } catch {
          // Fallback below
        }
      }
    }
  }

  return { title: title || undefined, slides };
}

/**
 * Fetches all slides in exact order from a Google Slides presentation URL.
 */
export async function fetchGoogleSlidesDeckInfo(
  rawUrl: string
): Promise<GoogleSlidesFetchResult> {
  const parsed = parseGoogleSlidesInput(rawUrl);
  if (!parsed.valid) {
    return {
      ok: false,
      slides: [],
      error: parsed.error || 'Geçersiz Google Slides bağlantısı.',
    };
  }

  const encodedId = encodeURIComponent(parsed.googleSlidesId);
  let lastError = 'Google Slides slaytları alınamadı.';
  let isPrivate = false;

  // 1. For standard shared presentations (/d/{id}), try /htmlpresent first because it includes slide text titles + exact object IDs
  if (!parsed.isPublishedUrl) {
    const htmlPresentUrl = `https://docs.google.com/presentation/d/${encodedId}/htmlpresent`;
    const hpRes = await safeFetchGoogleSlidesPage(htmlPresentUrl);
    if (hpRes.isPrivate) isPrivate = true;
    if (hpRes.error) lastError = hpRes.error;

    if (hpRes.status === 200 && hpRes.html) {
      const extracted = parseHtmlPresentDocument(hpRes.html);
      if (extracted.slides.length > 0) {
        return {
          ok: true,
          canonicalUrl: parsed.canonicalUrl,
          googleSlidesId: parsed.googleSlidesId,
          isPublishedUrl: parsed.isPublishedUrl,
          presentationTitle: extracted.title,
          slides: extracted.slides,
        };
      }
    }
  }

  // 2. Try /embed (works for BOTH published /d/e/{pubId}/embed AND standard /d/{id}/embed)
  const embedUrl = parsed.isPublishedUrl
    ? `https://docs.google.com/presentation/d/e/${encodedId}/embed?start=false&loop=false&delayms=60000`
    : `https://docs.google.com/presentation/d/${encodedId}/embed?start=false&loop=false&delayms=60000`;

  const embedRes = await safeFetchGoogleSlidesPage(embedUrl);
  if (embedRes.isPrivate) isPrivate = true;
  if (embedRes.error) lastError = embedRes.error;

  if (embedRes.status === 200 && embedRes.html) {
    const extracted = parseEmbedViewerData(embedRes.html);
    if (extracted.slides.length > 0) {
      return {
        ok: true,
        canonicalUrl: parsed.canonicalUrl,
        googleSlidesId: parsed.googleSlidesId,
        isPublishedUrl: parsed.isPublishedUrl,
        presentationTitle: extracted.title,
        slides: extracted.slides,
      };
    }
  }

  // 3. Fallback for published URLs: try /pub
  if (parsed.isPublishedUrl) {
    const pubUrl = `https://docs.google.com/presentation/d/e/${encodedId}/pub?start=false&loop=false&delayms=60000`;
    const pubRes = await safeFetchGoogleSlidesPage(pubUrl);
    if (pubRes.isPrivate) isPrivate = true;
    if (pubRes.error) lastError = pubRes.error;

    if (pubRes.status === 200 && pubRes.html) {
      const extracted = parseEmbedViewerData(pubRes.html);
      if (extracted.slides.length > 0) {
        return {
          ok: true,
          canonicalUrl: parsed.canonicalUrl,
          googleSlidesId: parsed.googleSlidesId,
          isPublishedUrl: parsed.isPublishedUrl,
          presentationTitle: extracted.title,
          slides: extracted.slides,
        };
      }
    }
  }

  return {
    ok: false,
    canonicalUrl: parsed.canonicalUrl,
    googleSlidesId: parsed.googleSlidesId,
    isPublishedUrl: parsed.isPublishedUrl,
    slides: [],
    isPrivate,
    error: lastError,
  };
}

/**
 * Merges freshly fetched Google Slides in their exact order with existing slides,
 * preserving attached interactive questions on matching Google slides AND keeping standalone interactive slides.
 */
export function mergeSyncedGoogleSlides(
  existingSlides: PresentationSlide[],
  fetchedSlides: FetchedGoogleSlideItem[]
): PresentationSlide[] {
  const existingByObjectId = new Map<string, PresentationSlide>();
  const existingByNumber = new Map<number, PresentationSlide>();

  existingSlides.forEach((s) => {
    if (s.kind === 'google_slide') {
      if (s.googleSlideObjectId) {
        existingByObjectId.set(s.googleSlideObjectId, s);
      }
      if (s.googleSlideNumber) {
        existingByNumber.set(s.googleSlideNumber, s);
      }
    }
  });

  // Track standalone interactive slides anchored after a specific Google Slide objectId or index
  const standaloneAfterKey = new Map<string, PresentationSlide[]>();
  const leadingStandalone: PresentationSlide[] = [];
  let lastGoogleKey: string | null = null;

  existingSlides.forEach((s) => {
    if (s.kind === 'google_slide') {
      lastGoogleKey = s.googleSlideObjectId || `num:${s.googleSlideNumber || 0}`;
    } else {
      if (!lastGoogleKey) {
        leadingStandalone.push(s);
      } else {
        const list = standaloneAfterKey.get(lastGoogleKey) || [];
        list.push(s);
        standaloneAfterKey.set(lastGoogleKey, list);
      }
    }
  });

  const merged: PresentationSlide[] = [...leadingStandalone];
  const usedStandaloneKeys = new Set<string>();

  fetchedSlides.forEach((item, idx) => {
    const matched =
      existingByObjectId.get(item.googleSlideObjectId) ||
      existingByNumber.get(item.googleSlideNumber);

    const slide: PresentationSlide = matched
      ? {
          ...matched,
          googleSlideNumber: item.googleSlideNumber,
          googleSlideObjectId: item.googleSlideObjectId,
          // Keep user's custom title if they edited it away from generic "Slayt N", otherwise use fetched title
          title: /^Slayt\s+\d+$/i.test(matched.title.trim()) ? item.title : matched.title,
        }
      : {
          id: `slide-${Date.now()}-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'google_slide',
          title: item.title,
          googleSlideNumber: item.googleSlideNumber,
          googleSlideObjectId: item.googleSlideObjectId,
          interaction: null,
        };

    merged.push(slide);

    const anchorKey1 = item.googleSlideObjectId;
    const anchorKey2 = `num:${item.googleSlideNumber}`;
    if (standaloneAfterKey.has(anchorKey1)) {
      merged.push(...(standaloneAfterKey.get(anchorKey1) || []));
      usedStandaloneKeys.add(anchorKey1);
    } else if (standaloneAfterKey.has(anchorKey2)) {
      merged.push(...(standaloneAfterKey.get(anchorKey2) || []));
      usedStandaloneKeys.add(anchorKey2);
    }
  });

  // Append any remaining standalone interactive slides whose anchor slide was deleted in Google Slides
  standaloneAfterKey.forEach((slides, key) => {
    if (!usedStandaloneKeys.has(key)) {
      merged.push(...slides);
    }
  });

  return merged;
}
