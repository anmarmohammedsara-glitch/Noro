import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Film,
  Upload,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  Subtitles,
  RotateCcw,
  FileAudio,
  AlertTriangle,
  RefreshCw,
  Trash2,
  Download,
  Sparkles,
  Mic,
  Settings,
  CheckCircle2,
  XCircle,
  Clock,
  Sliders,
  FileText,
  Square,
  Layers,
} from 'lucide-react';

// ============================================================================
// Safe Storage, Environment & Number Helpers (Zero Top-Level Side Effects)
// ============================================================================

function safeStorageGet(key, fallback = '') {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const value = window.localStorage.getItem(key);
    return value !== null ? value : fallback;
  } catch (_) {
    return fallback;
  }
}

function safeStorageSet(key, value) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(key, String(value));
    return true;
  } catch (_) {
    return false;
  }
}

function safeClearCineSubStorage() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const keys = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('cinesub_')) keys.push(k);
    }
    keys.forEach((k) => {
      try {
        window.localStorage.removeItem(k);
      } catch (_) {}
    });
  } catch (_) {}
}

function safeNumber(val, fallback = 0) {
  const num = Number(val);
  return Number.isFinite(num) ? num : fallback;
}

function normalizeArabicCue(text) {
  if (!text) return '';
  return String(text)
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([،؛؟!.])/g, '$1')
    .replace(/([،؛؟!])(?=\S)/g, '$1 ')
    .trim();
}

function resolveDefaultApiKey() {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env) {
      const envKey =
        import.meta.env.VITE_GEMINI_API_KEY ||
        import.meta.env.VITE_GOOGLE_API_KEY ||
        '';
      if (typeof envKey === 'string' && envKey.trim()) return envKey.trim();
    }
  } catch (_) {}
  try {
    if (typeof process !== 'undefined' && process?.env) {
      const procKey =
        process.env.REACT_APP_GEMINI_API_KEY ||
        process.env.GEMINI_API_KEY ||
        '';
      if (typeof procKey === 'string' && procKey.trim()) return procKey.trim();
    }
  } catch (_) {}
  return '';
}

function formatClockDisplay(seconds) {
  const total = Math.max(0, Math.floor(safeNumber(seconds, 0)));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatGregorianDateArabic(dateObj) {
  const safeDate = dateObj instanceof Date && !Number.isNaN(dateObj.getTime()) ? dateObj : new Date();
  try {
    return new Intl.DateTimeFormat('ar-u-ca-gregory-nu-latn', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(safeDate);
  } catch (_) {
    try {
      return safeDate.toLocaleDateString('ar');
    } catch (__) {
      return safeDate.toISOString().slice(0, 10);
    }
  }
}

function formatSrtTime(seconds) {
  const totalMs = Math.max(0, Math.round(safeNumber(seconds, 0) * 1000));
  const hrs = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function formatVttTime(seconds) {
  return formatSrtTime(seconds).replace(',', '.');
}

function parseTimestampToSeconds(raw) {
  if (!raw) return 0;
  const cleaned = String(raw).trim().replace(',', '.');
  const parts = cleaned.split(':').map((p) => parseFloat(p));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

// ============================================================================
// Subtitle Parser & Exporters (.SRT, .VTT, .TXT)
// ============================================================================

function parseSubtitleFile(content, fileName = '') {
  const text = String(content || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!text) return [];

  const isVtt = fileName.toLowerCase().endsWith('.vtt') || text.startsWith('WEBVTT');
  const blocks = text.split(/\n\s*\n/);
  const cues = [];

  blocks.forEach((block, idx) => {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    if (isVtt && lines[0].startsWith('WEBVTT')) return;

    const timeLineIndex = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIndex === -1) {
      cues.push({
        id: `cue-${Date.now()}-${idx}`,
        start: idx * 3,
        end: (idx + 1) * 3,
        originalText: '',
        arabicText: lines.join(' '),
        status: 'done',
      });
      return;
    }

    const [startRaw, endRaw] = lines[timeLineIndex].split('-->').map((s) => s.trim().split(' ')[0]);
    const start = parseTimestampToSeconds(startRaw);
    const end = Math.max(start + 0.5, parseTimestampToSeconds(endRaw));
    const bodyLines = lines.slice(timeLineIndex + 1);
    const joined = bodyLines.join(' ');

    cues.push({
      id: `cue-${Date.now()}-${idx}`,
      start,
      end,
      originalText: '',
      arabicText: joined,
      status: 'done',
    });
  });

  return cues;
}

function buildSrtExport(cues, mode = 'arabic') {
  return cues
    .map((cue, i) => {
      const arabic = cue.arabicText || '';
      const original = cue.originalText || '';
      let text = arabic || original;
      if (mode === 'dual' && original && arabic) {
        text = `${arabic}\n${original}`;
      } else if (mode === 'original') {
        text = original || arabic;
      }
      return `${i + 1}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(cue.end)}\n${text}\n`;
    })
    .join('\n');
}

function buildVttExport(cues, mode = 'arabic') {
  const body = cues
    .map((cue) => {
      const arabic = cue.arabicText || '';
      const original = cue.originalText || '';
      let text = arabic || original;
      if (mode === 'dual' && original && arabic) {
        text = `${arabic}\n${original}`;
      } else if (mode === 'original') {
        text = original || arabic;
      }
      return `${formatVttTime(cue.start)} --> ${formatVttTime(cue.end)}\n${text}\n`;
    })
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

function buildTxtExport(cues, mode = 'arabic') {
  return cues
    .map((cue) => {
      const stamp = `[${formatClockDisplay(cue.start)}]`;
      const arabic = cue.arabicText || '';
      const original = cue.originalText || '';
      if (mode === 'dual' && original && arabic) {
        return `${stamp} ${arabic} (${original})`;
      }
      if (mode === 'original') {
        return `${stamp} ${original || arabic}`;
      }
      return `${stamp} ${arabic || original}`;
    })
    .join('\n');
}

// ============================================================================
// 16kHz Mono WAV Encoder (Chunked Audio Helper)
// ============================================================================

function encodeMonoWav16k(samples, sampleRate = 16000) {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i] || 0));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, slice);
  }
  return btoa(binary);
}

// ============================================================================
// Crash Recovery View & Top-Level ErrorBoundary
// ============================================================================

function CrashRecoveryScreen({ errorMessage, onReload, onResetSession }) {
  return (
    <div
      dir="rtl"
      className="min-h-screen w-full bg-[#090704] bg-[radial-gradient(ellipse_at_top,_rgba(212,175,55,0.16),_transparent_55%)] text-amber-50 flex items-center justify-center p-6"
    >
      <div className="max-w-md w-full rounded-3xl border border-[#D4AF37]/40 bg-[#120e08]/95 p-6 shadow-[0_0_40px_rgba(212,175,55,0.15)] space-y-4 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-black text-[#F5D76E]">تعذر عرض واجهة أوريوم صب</h2>
        <p className="text-xs leading-relaxed text-amber-100/80 break-words">
          {errorMessage || 'حدث خطأ غير متوقع أثناء تشغيل التطبيق.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
          <button
            type="button"
            onClick={onReload}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#B8860B] via-[#D4AF37] to-[#F5D76E] px-4 py-2 text-xs font-black text-[#0a0804] hover:brightness-110 transition"
          >
            <RefreshCw className="h-4 w-4" />
            <span>إعادة تحميل</span>
          </button>
          <button
            type="button"
            onClick={onResetSession}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4AF37]/30 bg-[#1a140b] px-4 py-2 text-xs font-bold text-amber-100 hover:bg-[#241b0f] transition"
          >
            <Trash2 className="h-4 w-4" />
            <span>مسح الجلسة واستعادة التطبيق</span>
          </button>
        </div>
        <p className="pt-2 text-[10px] text-[#D4AF37]/70">© 2026 Anmar Mohameed</p>
      </div>
    </div>
  );
}

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'حدث خطأ غير متوقع أثناء عرض التطبيق.',
    };
  }

  componentDidCatch(error, info) {
    try {
      console.error('CineSub Pro ErrorBoundary caught:', error, info);
    } catch (_) {}
  }

  handleClearSession = () => {
    safeClearCineSubStorage();
    this.setState({ hasError: false, errorMessage: '' });
  };

  handleReload = () => {
    try {
      window.location.reload();
    } catch (_) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <CrashRecoveryScreen
          errorMessage={this.state.errorMessage}
          onReload={this.handleReload}
          onResetSession={this.handleClearSession}
        />
      );
    }
    return this.props.children;
  }
}

// ============================================================================
// Mount-Guarded SafePortal (Only calls createPortal after mount + body check)
// ============================================================================

function SafePortal({ children }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    return () => setMounted(false);
  }, []);

  if (!mounted || typeof document === 'undefined' || !document.body) {
    return null;
  }

  try {
    return createPortal(children, document.body);
  } catch (_) {
    return null;
  }
}

// ============================================================================
// Gemini Flash Translation Engine (No Pro Model, Automatic Fallback)
// ============================================================================

const GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
];

const PRIMARY_FLASH_MODEL = GEMINI_MODELS[0];

async function translateChunkWithGemini({
  apiKey,
  wavBase64,
  chunkStart,
  chunkEnd,
  mode,
  contextSummary,
  onLog,
}) {
  const effectiveKey =
    (apiKey && apiKey.trim()) ||
    safeStorageGet('cinesub_api_key', '').trim() ||
    resolveDefaultApiKey();

  const styleInstruction =
    mode === 'literal'
      ? [
          'ترجم الحوار إلى اللغة العربية الفصحى الحرفية الدقيقة جداً والمطابقة للنص الأصلي دون زيادة أو نقصان.',
          'يُمنع منعاً باتاً استخدام أي لهجة عامية أو دارجة أو تعبيرات غير فصيحة.',
        ].join(' ')
      : [
          'ترجم الحوار إلى اللغة العربية الفصحى البليغة والسليمة نحوياً وصرفياً وبأعلى درجات الدقة والإتقان.',
          'يُمنع منعاً باتاً استخدام أي لهجة عامية أو دارجة أو إقليمية أو تعبيرات غير رسمية تحت أي ظرف.',
        ].join(' ');

  const prompt = [
    `You are AureumSub (أوريوم صب), an expert Modern Standard Arabic (العربية الفصحى) subtitle transcriber, translator, and senior Arabic linguist/proofreader for audio segment ${formatClockDisplay(chunkStart)} to ${formatClockDisplay(chunkEnd)}.`,
    styleInstruction,
    'Strict Linguistic, Orthographic & Proofreading Rules (التدقيق اللغوي والإملائي الصارم):',
    '1. Strictly Modern Standard Arabic (العربية الفصحى السليمة) only. Zero colloquial, slang, regional dialects, broken machine-translation calques, or gibberish words.',
    '2. Flawless Arabic spelling (الإملاء الدقيق): strictly verify hamzat al-wasl vs hamzat al-qat (همزات الوصل والقطع), ta marbuta vs ha (التاء المربوطة والهاء), alif maqsura vs ya (الألف المقصورة والياء), correct tanwin (التنوين الصحيح), and exact gender/number agreement (مطابقة التذكير والتأنيث والإفراد والتثنية والجمع).',
    '3. Apply accurate Arabic diacritics (التشكيل الصحيح للنطق) specifically to all detached and attached pronouns (الضمائر المنفصلة والمتصلة مثل: هُوَ، هِيَ، أَنْتَ، أَنْتِ، أَنْتُمْ، نَحْنُ، هُمْ، هُنَّ، ـهُ، ـهَا، ـكَ، ـكِ، ـنَا، ـهُمْ) and to any ambiguous words or verb endings where diacritics prevent misreading or mispronunciation (e.g., كَتَبْتَ vs كَتَبْتُ vs كَتَبْتِ).',
    '4. Natural, eloquent phrasing matching the speaker’s actual intent and tone with proper punctuation (، ؛ . ؟ ! :).',
    '5. Mandatory Self-Proofreading Pass: Before emitting the final JSON, carefully review every single Arabic subtitle cue against the original spoken English/audio context to eliminate any spelling, grammatical, pronunciation, or semantic errors.',
    contextSummary ? `Previous context summary: ${contextSummary}` : '',
    '6. Exact Speech-Aligned Timing Rules (CRITICAL):',
    '   - Measure offset_start and offset_end in precise decimal seconds (e.g. 1.24, 4.82) relative to the start of THIS audio segment.',
    '   - offset_start MUST match the exact millisecond the first spoken syllable begins; offset_end MUST match the exact millisecond the last spoken syllable finishes.',
    '   - Do NOT include leading/trailing silence, do NOT drift early or late, and do NOT overlap consecutive cues (each cue offset_start >= previous cue offset_end).',
    '7. Return STRICT JSON only with zero explanations or meta-commentary, matching this exact schema:',
    '{"context_summary":"short updated summary","cues":[{"offset_start":0.0,"offset_end":3.0,"original":"spoken text","arabic":"Proofread Arabic Fusha subtitle with accurate pronoun diacritics"}]}',
    'Keep offsets relative to the start of this segment.',
  ]
    .filter(Boolean)
    .join('\n');

  let lastError = null;

  for (const model of GEMINI_MODELS) {
    try {
      const endpoint = effectiveKey
        ? `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(effectiveKey)}`
        : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                {
                  inline_data: {
                    mime_type: 'audio/wav',
                    data: wavBase64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(`HTTP ${response.status} (${model}): ${errText.slice(0, 140)}`);
      }

      const data = await response.json();
      const rawText =
        data?.candidates?.[0]?.content?.parts
          ?.map((p) => p?.text || '')
          .join('')
          .trim() || '';

      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText);

      const cues = Array.isArray(parsed?.cues)
        ? parsed.cues.map((c, i) => {
            const relStart = Math.max(0, safeNumber(c.offset_start, i * 3));
            const relEnd = Math.max(relStart + 1.2, safeNumber(c.offset_end, relStart + 3));
            return {
              id: `gem-${chunkStart}-${i}-${Math.random().toString(36).slice(2, 7)}`,
              start: chunkStart + relStart,
              end: chunkStart + relEnd,
              originalText: String(c.original || '').trim(),
              arabicText: normalizeArabicCue(c.arabic),
              status: 'done',
            };
          })
        : [];

      return {
        modelUsed: model,
        contextSummary: String(parsed?.context_summary || contextSummary || '').trim(),
        cues,
      };
    } catch (err) {
      lastError = err;
      onLog?.(`تعذر استخدام ${model}، جارٍ المحاولة بالنموذج التالي...`, 'warn');
    }
  }

  throw lastError || new Error('فشلت الترجمة عبر جميع نماذج Gemini Flash.');
}

// ============================================================================
// Main CineSub Pro Core Application
// ============================================================================

function CineSubProCore() {
  // Dynamic Gregorian date & year (auto-updates forever)
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const intervalId = setInterval(() => {
      setNow(new Date());
    }, 60 * 1000);
    return () => clearInterval(intervalId);
  }, []);

  const currentYear = useMemo(() => now.getFullYear(), [now]);
  const formattedGregorianDate = useMemo(() => formatGregorianDateArabic(now), [now]);

  // Media & playback state
  const [mediaFile, setMediaFile] = useState(null);
  const [mediaUrl, setMediaUrl] = useState('');
  const [isA
