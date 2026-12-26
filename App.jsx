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
  const [isAudioOnly, setIsAudioOnly] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // Subtitles & translation mode state
  const [cues, setCues] = useState([]);
  const [activeCueId, setActiveCueId] = useState(null);
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [translationMode, setTranslationMode] = useState('fusha');
  const [exportFormat, setExportFormat] = useState('arabic');

  // Subtitle styling (10px - 48px) & draggable position + sync offset
  const [fontSize, setFontSize] = useState(() => {
    const saved = Number(safeStorageGet('cinesub_font_size', '22'));
    return Number.isFinite(saved) && saved >= 10 && saved <= 48 ? saved : 22;
  });
  const [bgOpacity, setBgOpacity] = useState(80);
  const [verticalPos, setVerticalPos] = useState(12);
  const [fontColor, setFontColor] = useState('#fef08a');
  const [showCustomize, setShowCustomize] = useState(false);

  const [syncOffset, setSyncOffset] = useState(() => {
    const saved = Number(safeStorageGet('cinesub_sync_offset', '0'));
    return Number.isFinite(saved) ? Math.max(-2, Math.min(2, saved)) : 0;
  });
  const [subtitlePos, setSubtitlePos] = useState(() => {
    try {
      const raw = safeStorageGet('cinesub_subtitle_pos', '');
      if (raw) {
        const parsed = JSON.parse(raw);
        const x = safeNumber(parsed?.x, 50);
        const y = safeNumber(parsed?.y, 88);
        return {
          x: Math.max(5, Math.min(95, x)),
          y: Math.max(4, Math.min(92, y)),
        };
      }
    } catch (_) {}
    return { x: 50, y: 88 };
  });
  const [isDraggingSubtitle, setIsDraggingSubtitle] = useState(false);

  // Environment/session API key (no UI input or blocker)
  const [apiKey] = useState(() => {
    const stored = safeStorageGet('cinesub_api_key', '').trim();
    return stored || resolveDefaultApiKey();
  });
  const [activeEngineModel, setActiveEngineModel] = useState(PRIMARY_FLASH_MODEL);
  const [showSettings, setShowSettings] = useState(false);
  const [chunkSeconds, setChunkSeconds] = useState(45);

  // Chunked processing controls
  const [chunks, setChunks] = useState([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [logs, setLogs] = useState([]);
  const [micStatus, setMicStatus] = useState('جاهز للاختبار');
  const [toast, setToast] = useState(null);

  // Global error recovery banner (captures window error & unhandledrejection)
  const [fatalError, setFatalError] = useState('');

  // Fullscreen & Landscape Overlay (SafePortal-based, no CSS rotate freezes)
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isOverlayOpen, setIsOverlayOpen] = useState(false);
  const [manualLandscapeLock, setManualLandscapeLock] = useState(false);
  const [showOverlayControls, setShowOverlayControls] = useState(true);

  // Refs
  const mediaRef = useRef(null);
  const mediaUrlRef = useRef('');
  const playerContainerRef = useRef(null);
  const fileInputRef = useRef(null);
  const subInputRef = useRef(null);
  const rafRef = useRef(null);
  const currentTimeRef = useRef(0);
  const activeCueIdRef = useRef(null);
  const cuesRef = useRef([]);
  const controlFlagRef = useRef({ cancelled: false, paused: false });
  const overlayTimerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const lastLogRef = useRef('');
  const syncOffsetRef = useRef(syncOffset);
  const dragHoldTimerRef = useRef(null);
  const dragStateRef = useRef({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    origX: 50,
    origY: 88,
  });

  useEffect(() => {
    cuesRef.current = cues;
  }, [cues]);

  useEffect(() => {
    syncOffsetRef.current = syncOffset;
    safeStorageSet('cinesub_sync_offset', syncOffset);
  }, [syncOffset]);

  useEffect(() => {
    try {
      safeStorageSet('cinesub_subtitle_pos', JSON.stringify(subtitlePos));
    } catch (_) {}
  }, [subtitlePos]);

  const addLog = useCallback((message, level = 'info') => {
    const key = `${level}:${message}`;
    if (lastLogRef.current === key) return;
    lastLogRef.current = key;
    const stamp = new Date().toLocaleTimeString('ar-IQ', { hour12: false });
    setLogs((prev) => [{ id: `${Date.now()}-${Math.random()}`, stamp, message, level }, ...prev].slice(0, 80));
  }, []);

  const showToast = useCallback((message, tone = 'info') => {
    setToast({ message, tone });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  // Global window error & unhandledrejection listeners (prevents blank white screens)
  useEffect(() => {
    const onWindowError = (event) => {
      try {
        const msg = event?.error?.message || event?.message || '';
        if (msg && /Script error/i.test(msg)) return;
        addLog(`خطأ غير متوقع: ${msg || 'تعذر إكمال العملية'}`, 'error');
      } catch (_) {}
    };

    const onUnhandledRejection = (event) => {
      try {
        const reason = event?.reason;
        const msg =
          typeof reason === 'string'
            ? reason
            : reason?.message || 'رفض وعد غير معالج (Unhandled Rejection)';
        addLog(`تنبيه شبكة/وعد: ${msg}`, 'warn');
      } catch (_) {}
    };

    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, [addLog]);

  // Persist settings safely
  useEffect(() => {
    safeStorageSet('cinesub_font_size', fontSize);
  }, [fontSize]);

  // Persist cues per media session
  useEffect(() => {
    if (!mediaFile || cues.length === 0) return;
    const sessionKey = `cinesub_cues_${mediaFile.name}_${mediaFile.size}`;
    try {
      safeStorageSet(sessionKey, JSON.stringify(cues.slice(0, 1500)));
    } catch (_) {}
  }, [cues, mediaFile]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      controlFlagRef.current.cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (overlayTimerRef.current) clearTimeout(overlayTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (dragHoldTimerRef.current) clearTimeout(dragHoldTimerRef.current);
      if (mediaUrlRef.current) {
        try {
          URL.revokeObjectURL(mediaUrlRef.current);
        } catch (_) {}
      }
    };
  }, []);

  // requestAnimationFrame subtitle synchronization (with real-time sync offset)
  const syncActiveCueForTime = useCallback((rawTime) => {
    const adjustedTime = safeNumber(rawTime, 0) - safeNumber(syncOffsetRef.current, 0);
    const list = cuesRef.current;
    let matchedId = null;
    for (let i = 0; i < list.length; i += 1) {
      if (adjustedTime >= list[i].start && adjustedTime <= list[i].end) {
        matchedId = list[i].id;
        break;
      }
    }
    if (matchedId !== activeCueIdRef.current) {
      activeCueIdRef.current = matchedId;
      setActiveCueId(matchedId);
    }
  }, []);

  useEffect(() => {
    const tick = () => {
      try {
        const el = mediaRef.current;
        if (el) {
          const t = safeNumber(el.currentTime, 0);
          if (!el.paused && !el.ended) {
            currentTimeRef.current = t;
            setCurrentTime(t);
          }
          syncActiveCueForTime(t);
        }
      } catch (_) {}
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [syncActiveCueForTime]);

  const activeCue = useMemo(
    () => cues.find((c) => c.id === activeCueId) || null,
    [cues, activeCueId]
  );

  // Press-and-Hold (~180ms) Pointer Events Drag-to-Reposition Subtitle Overlay
  const handleSubtitlePointerDown = useCallback((e) => {
    e.stopPropagation();
    try {
      if (dragHoldTimerRef.current) clearTimeout(dragHoldTimerRef.current);
      const pointerId = e.pointerId;
      const clientX = e.clientX;
      const clientY = e.clientY;
      const target = e.currentTarget;

      dragStateRef.current = {
        active: false,
        pointerId,
        startX: clientX,
        startY: clientY,
        origX: subtitlePos.x,
        origY: subtitlePos.y,
      };

      dragHoldTimerRef.current = setTimeout(() => {
        try {
          dragStateRef.current.active = true;
          setIsDraggingSubtitle(true);
          if (target && typeof target.setPointerCapture === 'function') {
            target.setPointerCapture(pointerId);
          }
        } catch (_) {}
      }, 180);
    } catch (_) {}
  }, [subtitlePos.x, subtitlePos.y]);

  const handleSubtitlePointerMove = useCallback((e) => {
    const ds = dragStateRef.current;
    if (!ds.active || e.pointerId !== ds.pointerId) return;
    e.preventDefault();
    e.stopPropagation();

    try {
      const container = playerContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dxPct = ((e.clientX - ds.startX) / rect.width) * 100;
      const dyPct = ((e.clientY - ds.startY) / rect.height) * 100;

      const nextX = Math.max(5, Math.min(95, ds.origX + dxPct));
      const nextY = Math.max(4, Math.min(92, ds.origY + dyPct));

      setSubtitlePos({ x: nextX, y: nextY });
      setVerticalPos(Math.round(Math.max(4, Math.min(92, 100 - nextY))));
    } catch (_) {}
  }, []);

  const endSubtitleDrag = useCallback((e) => {
    try {
      if (dragHoldTimerRef.current) {
        clearTimeout(dragHoldTimerRef.current);
        dragHoldTimerRef.current = null;
      }
      const ds = dragStateRef.current;
      if (ds.active) {
        try {
          if (e?.currentTarget && typeof e.currentTarget.releasePointerCapture === 'function') {
            e.currentTarget.releasePointerCapture(ds.pointerId);
          }
        } catch (_) {}
        ds.active = false;
        setIsDraggingSubtitle(false);
      }
    } catch (_) {
      setIsDraggingSubtitle(false);
    }
  }, []);

  const handleResetSubtitlePosition = useCallback(() => {
    setSubtitlePos({ x: 50, y: 88 });
    setVerticalPos(12);
    showToast('تمت إعادة تمركز الترجمة', 'info');
  }, [showToast]);

  // Safe file upload (no eager audio decoding on selection)
  const handleFileChange = (e) => {
    const file = e.target?.files?.[0];
    if (!file) return;

    try {
      controlFlagRef.current.cancelled = true;
      setIsProcessing(false);
      setIsPaused(false);
      setChunks([]);
      setCurrentTime(0);
      currentTimeRef.current = 0;
      setDuration(0);
      setActiveCueId(null);
      activeCueIdRef.current = null;

      if (mediaUrlRef.current) {
        try {
          URL.revokeObjectURL(mediaUrlRef.current);
        } catch (_) {}
      }

      const nextUrl = URL.createObjectURL(file);
      mediaUrlRef.current = nextUrl;
      setMediaUrl(nextUrl);
      setMediaFile(file);
      setIsAudioOnly(file.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg)$/i.test(file.name));

      const savedKey = `cinesub_cues_${file.name}_${file.size}`;
      const savedRaw = safeStorageGet(savedKey, '');
      if (savedRaw) {
        try {
          const parsed = JSON.parse(savedRaw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setCues(parsed);
            addLog(`تمت استعادة ${parsed.length} سطر ترجمة محفوظ تلقائياً.`, 'success');
          } else {
            setCues([]);
          }
        } catch (_) {
          setCues([]);
        }
      } else {
        setCues([]);
      }

      addLog(`تم تحميل الملف: ${file.name} (${(file.size / (1024 * 1024)).toFixed(1)} MB)`, 'info');
      showToast('تم تحميل الملف بنجاح', 'success');
    } catch (err) {
      addLog(`فشل تحميل الملف: ${err?.message || 'خطأ غير معروف'}`, 'error');
      showToast('تعذر فتح الملف', 'error');
    }
  };

  const handleSubtitleImport = (e) => {
    const file = e.target?.files?.[0];
    if (!file) return;
    try {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = parseSubtitleFile(String(reader.result || ''), file.name);
          if (parsed.length === 0) {
            showToast('لم يتم العثور على أسطر ترجمة صالحة', 'warn');
            return;
          }
          setCues(parsed);
          addLog(`تم استيراد ${parsed.length} سطر من ${file.name}`, 'success');
          showToast('تم استيراد ملف الترجمة', 'success');
        } catch (_) {
          showToast('فشل قراءة ملف الترجمة', 'error');
        }
      };
      reader.onerror = () => showToast('تعذر قراءة ملف الترجمة', 'error');
      reader.readAsText(file);
    } catch (_) {
      showToast('تعذر فتح ملف الترجمة', 'error');
    }
  };

  const handleExport = (ext) => {
    if (cues.length === 0) {
      showToast('لا توجد ترجمة للتصدير', 'warn');
      return;
    }
    try {
      let content = '';
      let mime = 'text/plain;charset=utf-8';
      if (ext === 'srt') {
        content = buildSrtExport(cues, exportFormat);
      } else if (ext === 'vtt') {
        content = buildVttExport(cues, exportFormat);
        mime = 'text/vtt;charset=utf-8';
      } else {
        content = buildTxtExport(cues, exportFormat);
      }

      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const baseName = (mediaFile?.name || 'aureumsub-gold').replace(/\.[^/.]+$/, '');
      a.href = url;
      a.download = `${baseName}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => {
        try {
          URL.revokeObjectURL(url);
        } catch (_) {}
      }, 1000);
      showToast(`تم تصدير ملف ${ext.toUpperCase()}`, 'success');
    } catch (_) {
      showToast('تعذر تصدير ملف الترجمة', 'error');
    }
  };

  const togglePlay = useCallback(async () => {
    const el = mediaRef.current;
    if (!el || !mediaUrl) return;
    try {
      if (el.paused) {
        await el.play();
        setIsPlaying(true);
      } else {
        el.pause();
        setIsPlaying(false);
      }
    } catch (err) {
      addLog(`تعذر تشغيل الوسائط: ${err?.message || 'تحقق من المتصفح'}`, 'warn');
    }
  }, [mediaUrl, addLog]);

  const seekTo = useCallback((sec, shouldPlay = false) => {
    const el = mediaRef.current;
    const clamped = Math.max(0, safeNumber(sec, 0));
    currentTimeRef.current = clamped;
    setCurrentTime(clamped);
    if (el) {
      try {
        el.currentTime = clamped;
        if (shouldPlay) {
          const p = el.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      } catch (_) {}
    }
  }, []);

  const revealOverlayControls = useCallback(() => {
    setShowOverlayControls(true);
    if (overlayTimerRef.current) clearTimeout(overlayTimerRef.current);
    overlayTimerRef.current = setTimeout(() => {
      setShowOverlayControls(false);
    }, 3200);
  }, []);

  const toggleFullscreenMode = async () => {
    const container = playerContainerRef.current;
    let fsEl = null;
    try {
      fsEl =
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.msFullscreenElement;
    } catch (_) {}

    const active = Boolean(fsEl) || isOverlayOpen;

    if (active) {
      setIsOverlayOpen(false);
      setManualLandscapeLock(false);
      try {
        screen.orientation?.unlock?.();
      } catch (_) {}
      if (fsEl) {
        try {
          if (document.exitFullscreen) await document.exitFullscreen();
          else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
          else if (document.msExitFullscreen) await document.msExitFullscreen();
        } catch (_) {}
      }
      setIsFullscreen(false);
      return;
    }

    setIsOverlayOpen(true);
    revealOverlayControls();

    if (container) {
      try {
        if (container.requestFullscreen) await container.requestFullscreen();
        else if (container.webkitRequestFullscreen) await container.webkitRequestFullscreen();
        else if (container.msRequestFullscreen) await container.msRequestFullscreen();
      } catch (_) {}
    }
  };

  const handleLandscapeLockToggle = async () => {
    const next = !manualLandscapeLock;
    setManualLandscapeLock(next);
    revealOverlayControls();
    try {
      if (next && screen.orientation && typeof screen.orientation.lock === 'function') {
        await screen.orientation.lock('landscape');
        addLog('تم طلب قفل الاتجاه الأفقي من النظام.', 'info');
      } else if (!next && screen.orientation && typeof screen.orientation.unlock === 'function') {
        screen.orientation.unlock();
      }
    } catch (_) {
      addLog('تم تبديل وضع العرض الأفقي (بدون تدوير CSS مجمّد للمس).', 'info');
    }
  };

  // Chunked 16kHz Mono WAV Extraction & Sequential Gemini Flash Translation
  const runChunkedTranslation = async (retryOnlyFailed = false) => {
    if (!mediaFile || !mediaUrl) {
      showToast('ارفع فيديو أو ملفاً صوتياً أولاً', 'warn');
      return;
    }

    controlFlagRef.current.cancelled = false;
    controlFlagRef.current.paused = false;
    setIsProcessing(true);
    setIsPaused(false);

    let audioCtx = null;

    try {
      let workingChunks = chunks;

      if (!retryOnlyFailed || chunks.length === 0) {
        addLog('جارٍ استخراج الصوت وتحويله إلى 16kHz Mono WAV على دفعات...', 'info');
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) {
          throw new Error('متصفحك لا يدعم Web Audio API لاستخراج الصوت.');
        }

        const rawBuffer = await mediaFile.arrayBuffer();
        audioCtx = new AudioCtx();
        const decoded = await audioCtx.decodeAudioData(rawBuffer.slice(0));
        try {
          await audioCtx.close();
          audioCtx = null;
        } catch (_) {}

        const totalDuration = decoded.duration;
        setDuration(totalDuration);

        const targetRate = 16000;
        const stepSec = Math.max(15, safeNumber(chunkSeconds, 45));
        const planned = [];

        for (let start = 0; start < totalDuration; start += stepSec) {
          const end = Math.min(totalDuration, start + stepSec);
          const startSample = Math.floor(start * decoded.sampleRate);
          const endSample = Math.floor(end * decoded.sampleRate);
          const length = Math.max(1, endSample - startSample);

          const mono = new Float32Array(length);
          const numChannels = decoded.numberOfChannels || 1;
          for (let ch = 0; ch < numChannels; ch += 1) {
            const channelData = decoded.getChannelData(ch);
            for (let i = 0; i < length; i += 1) {
              mono[i] += (channelData[startSample + i] || 0) / numChannels;
            }
          }

          const targetLength = Math.max(1, Math.round((length * targetRate) / decoded.sampleRate));
          const resampled = new Float32Array(targetLength);
          for (let i = 0; i < targetLength; i += 1) {
            const srcIdx = (i * decoded.sampleRate) / targetRate;
            const idx0 = Math.floor(srcIdx);
            const idx1 = Math.min(length - 1, idx0 + 1);
            const frac = srcIdx - idx0;
            resampled[i] = mono[idx0] * (1 - frac) + mono[idx1] * frac;
          }

          const wavBlob = encodeMonoWav16k(resampled, targetRate);
          const wavBase64 = arrayBufferToBase64(await wavBlob.arrayBuffer());

          planned.push({
            index: planned.length,
            start,
            end,
            wavBase64,
            status: 'pending',
          });
        }

        workingChunks = planned;
        setChunks(planned.map(({ wavBase64, ...meta }) => meta));
        setCues([]);
        addLog(`تم تقسيم الصوت إلى ${planned.length} مقطعاً جاهزاً للترجمة.`, 'success');
      }

      let contextSummary = '';
      const collectedCues = retryOnlyFailed ? [...cues] : [];

      for (let i = 0; i < workingChunks.length; i += 1) {
        if (controlFlagRef.current.cancelled) {
          addLog('تم إلغاء عملية الترجمة.', 'warn');
          break;
        }

        while (controlFlagRef.current.paused && !controlFlagRef.current.cancelled) {
          await new Promise((r) => setTimeout(r, 250));
        }

        const chunk = workingChunks[i];
        if (retryOnlyFailed && chunk.status === 'done') continue;

        setChunks((prev) =>
          prev.map((c, idx) => (idx === i ? { ...c, status: 'processing' } : c))
        );

        try {
          const result = await translateChunkWithGemini({
            apiKey,
            wavBase64: chunk.wavBase64,
            chunkStart: chunk.start,
            chunkEnd: chunk.end,
            mode: translationMode,
            contextSummary,
            onLog: addLog,
          });

          contextSummary = result.contextSummary;
          chunk.status = 'done';
          setActiveEngineModel(result.modelUsed || PRIMARY_FLASH_MODEL);
          setChunks((prev) =>
            prev.map((c, idx) =>
              idx === i ? { ...c, status: 'done', modelUsed: result.modelUsed } : c
            )
          );

          if (result.cues.length > 0) {
            collectedCues.push(...result.cues);
            collectedCues.sort((a, b) => a.start - b.start);
            setCues([...collectedCues]);
          }
          addLog(`اكتمل المقطع ${i + 1}/${workingChunks.length} (${result.modelUsed})`, 'success');
        } catch (err) {
          chunk.status = 'error';
          setChunks((prev) =>
            prev.map((c, idx) => (idx === i ? { ...c, status: 'error' } : c))
          );
          addLog(`فشل المقطع ${i + 1}: ${err?.message || 'خطأ'}`, 'error');
        }
      }

      if (!controlFlagRef.current.cancelled && mediaRef.current) {
        seekTo(0, true);
        addLog('اكتملت الترجمة — تم تشغيل الفيديو تلقائياً من البداية.', 'success');
      }
    } catch (err) {
      addLog(`خطأ أثناء المعالجة: ${err?.message || 'تعذر استخراج الصوت'}`, 'error');
      showToast('حدث خطأ أثناء الترجمة', 'error');
    } finally {
      if (audioCtx) {
        try {
          await audioCtx.close();
        } catch (_) {}
      }
      setIsProcessing(false);
      setIsPaused(false);
    }
  };

  const togglePauseProcessing = () => {
    const next = !isPaused;
    controlFlagRef.current.paused = next;
    setIsPaused(next);
    addLog(next ? 'تم إيقاف الترجمة مؤقتاً.' : 'تم استئناف الترجمة.', 'info');
  };

  const cancelProcessing = () => {
    controlFlagRef.current.cancelled = true;
    controlFlagRef.current.paused = false;
    setIsProcessing(false);
    setIsPaused(false);
  };

  const handleMicTest = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMicStatus('غير مدعوم في هذا المتصفح');
        return;
      }
      setMicStatus('جارٍ الاختبار...');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicStatus('الميكروفون يعمل بنجاح');
      showToast('اختبار الميكروفون ناجح', 'success');
    } catch (_) {
      setMicStatus('تم رفض إذن الميكروفون');
      showToast('تعذر الوصول للميكروفون', 'warn');
    }
  };

  const updateCueArabic = (id, arabicText) => {
    setCues((prev) => prev.map((c) => (c.id === id ? { ...c, arabicText } : c)));
  };

  if (fatalError) {
    return (
      <CrashRecoveryScreen
        errorMessage={fatalError}
        onReload={() => {
          try {
            window.location.reload();
          } catch (_) {
            setFatalError('');
          }
        }}
        onResetSession={() => {
          safeClearCineSubStorage();
          setFatalError('');
        }}
      />
    );
  }

  const isOverlayActive = isOverlayOpen || isFullscreen;
  const failedChunksCount = chunks.filter((c) => c.status === 'error').length;

  const playerNode = (
    <div
      ref={playerContainerRef}
      dir="rtl"
      onMouseMove={isOverlayActive ? revealOverlayControls : undefined}
      onTouchStart={isOverlayActive ? revealOverlayControls : undefined}
      className={
        isOverlayActive
          ? 'fixed inset-0 z-[9999] h-screen w-screen bg-black flex items-center justify-center overflow-hidden touch-manipulation'
          : 'relative h-full w-full bg-black flex items-center justify-center overflow-hidden'
      }
    >
      {isAudioOnly ? (
        <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#0b0905] via-[#1c1509] to-[#090704] p-6">
          <FileAudio className="h-14 w-14 text-[#F5D76E] drop-shadow-[0_0_16px_rgba(212,175,55,0.45)] mb-3" />
          <p className="text-sm font-bold text-amber-100">{mediaFile?.name || 'ملف صوتي'}</p>
          <audio
            ref={mediaRef}
            src={mediaUrl || undefined}
            muted={isMuted}
            playsInline
            preload="metadata"
            onLoadedMetadata={(e) => setDuration(safeNumber(e.currentTarget?.duration, 0))}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => setIsPlaying(false)}
            className="hidden"
          />
        </div>
      ) : (
        <video
          ref={mediaRef}
          src={mediaUrl || undefined}
          muted={isMuted}
          playsInline
          preload="metadata"
          onClick={togglePlay}
          onLoadedMetadata={(e) => setDuration(safeNumber(e.currentTarget?.duration, 0))}
          onTimeUpdate={(e) => {
            const t = safeNumber(e.currentTarget?.currentTime, 0);
            currentTimeRef.current = t;
            setCurrentTime(t);
            syncActiveCueForTime(t);
          }}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
          className="h-full w-full object-contain bg-black cursor-pointer"
        />
      )}
      {/* Synchronized & Draggable Arabic Subtitle Overlay (Press & Hold 180ms) */}
      {showSubtitles && activeCue && (activeCue.arabicText || activeCue.originalText) && (
        <div
          onPointerDown={handleSubtitlePointerDown}
          onPointerMove={handleSubtitlePointerMove}
          onPointerUp={endSubtitleDrag}
          onPointerCancel={endSubtitleDrag}
          onClick={(e) => e.stopPropagation()}
          title="اضغط باستمرار واسحب لتغيير مكان الترجمة"
          className={`absolute z-30 select-none ${
            isDraggingSubtitle
              ? 'cursor-grabbing ring-2 ring-amber-400/90 rounded-xl shadow-[0_0_24px_rgba(251,191,36,0.45)]'
              : 'cursor-grab'
          }`}
          style={{
            left: `${subtitlePos.x}%`,
            top: `${subtitlePos.y}%`,
            transform: 'translate(-50%, -50%)',
            maxWidth: '92%',
            touchAction: isDraggingSubtitle ? 'none' : 'manipulation',
          }}
        >
          <div
            dir="rtl"
            className="rounded-xl px-4 py-2 text-center font-extrabold leading-snug shadow-2xl"
            style={{
              fontSize: `${isOverlayActive ? Math.max(fontSize, 20) : fontSize}px`,
              color: fontColor,
              backgroundColor: `rgba(7, 9, 14, ${bgOpacity / 100})`,
              textShadow: '0 2px 8px rgba(0,0,0,0.98)',
            }}
          >
            {activeCue.arabicText || activeCue.originalText}
          </div>
        </div>
      )}

      {/* Overlay Top Controls */}
      {isOverlayActive && (
        <div
          className={`absolute top-4 inset-x-4 z-40 flex items-center justify-between gap-2 transition-opacity duration-300 ${
            showOverlayControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <button
            type="button"
            onClick={toggleFullscreenMode}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-black/80 px-4 py-2 text-xs font-black text-white backdrop-blur-md hover:bg-rose-600/90 transition"
          >
            <Minimize className="h-4 w-4" />
            <span>خروج من التكبير</span>
          </button>
          <button
            type="button"
            onClick={handleLandscapeLockToggle}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-black backdrop-blur-md transition ${
              manualLandscapeLock
                ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                : 'border-white/20 bg-black/80 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{manualLandscapeLock ? 'إلغاء قفل العرض' : 'قفل العرض'}</span>
          </button>
        </div>
      )}

      {/* Overlay Floating Bottom Control Bar */}
      {isOverlayActive && (
        <div
          className={`absolute bottom-3 inset-x-4 z-40 rounded-2xl border border-white/15 bg-black/85 px-4 py-2.5 backdrop-blur-xl transition-opacity duration-300 space-y-2 ${
            showOverlayControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={Math.min(currentTime, duration || 1)}
            onChange={(e) => seekTo(parseFloat(e.target.value), false)}
            className="w-full h-1.5 cursor-pointer accent-amber-400"
            dir="ltr"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={togglePlay}
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#F5D76E] via-[#D4AF37] to-[#B8860B] text-[#090704] shadow-[0_0_14px_rgba(212,175,55,0.35)] hover:brightness-110 transition"
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setIsMuted((m) => !m)}
                className="rounded-lg p-1.5 text-amber-200/80 hover:bg-[#D4AF37]/15 transition"
              >
                {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <span className="font-mono text-xs text-amber-100/90" dir="ltr">
                {formatClockDisplay(currentTime)} / {formatClockDisplay(duration)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowSubtitles((s) => !s)}
              className="inline-flex items-center gap-1 rounded-xl border border-[#D4AF37]/45 bg-[#D4AF37]/15 px-2.5 py-1 text-[11px] font-bold text-[#F5D76E]"
            >
              <Subtitles className="h-3.5 w-3.5" />
              <span>{showSubtitles ? 'الترجمة مفعّلة' : 'الترجمة مخفية'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div
      dir="rtl"
      className="relative min-h-screen flex flex-col bg-[#090704] bg-[radial-gradient(ellipse_at_top_right,_rgba(212,175,55,0.16),_transparent_50%),radial-gradient(ellipse_at_bottom_left,_rgba(184,134,11,0.14),_transparent_55%),radial-gradient(circle_at_center,_rgba(245,215,110,0.05),_transparent_65%)] text-amber-50 selection:bg-[#D4AF37]/30 selection:text-[#F5D76E]"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,audio/*"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={subInputRef}
        type="file"
        accept=".srt,.vtt,.txt"
        onChange={handleSubtitleImport}
        className="hidden"
      />

      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[10000] rounded-2xl border border-[#D4AF37]/50 bg-[#120e07]/95 px-4 py-2 text-xs font-bold text-[#F5D76E] shadow-[0_8px_30px_rgba(212,175,55,0.25)] backdrop-blur-xl">
          {toast.message}
        </div>
      )}

      <header className="sticky top-0 z-30 border-b border-[#D4AF37]/25 bg-[#090704]/85 backdrop-blur-xl shadow-[0_4px_24px_rgba(0,0,0,0.6)]">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#F5D76E] via-[#D4AF37] to-[#B8860B] text-[#090704] shadow-[0_0_20px_rgba(212,175,55,0.4)]">
              <Film className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-black tracking-tight bg-gradient-to-r from-[#F5D76E] via-[#D4AF37] to-[#F5D76E] bg-clip-text text-transparent">
                  أوريوم صب
                </h1>
                <span className="hidden sm:inline-flex items-center rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-2 py-0.5 text-[10px] font-bold text-[#F5D76E]">
                  Anmar Mohameed
                </span>
                <span className="hidden md:inline-flex items-center gap-1 rounded-full border border-[#D4AF37]/25 bg-[#1a140a]/80 px-2.5 py-0.5 text-[10px] font-semibold text-amber-200/85">
                  <Clock className="h-3 w-3 text-[#F5D76E]" />
                  <span>{formattedGregorianDate}</span>
                </span>
              </div>
              <p className="text-[11px] text-amber-200/65">AureumSub • الترجمة السينمائية الملكية</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4AF37]/30 bg-[#1a140a]/80 px-3 py-2 text-xs font-bold text-amber-100 hover:border-[#D4AF37]/60 hover:bg-[#241b0d] transition"
            >
              <Upload className="h-4 w-4 text-[#F5D76E]" />
              <span>رفع فيديو</span>
            </button>
            <button
              type="button"
              onClick={() => subInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4AF37]/30 bg-[#1a140a]/80 px-3 py-2 text-xs font-bold text-amber-100 hover:border-[#D4AF37]/60 hover:bg-[#241b0d] transition"
            >
              <FileText className="h-4 w-4 text-[#D4AF37]" />
              <span className="hidden sm:inline">استيراد ترجمة</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSettings((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4AF37]/30 bg-[#1a140a]/80 px-3 py-2 text-xs font-bold text-amber-100 hover:border-[#D4AF37]/60 hover:bg-[#241b0d] transition"
            >
              <Settings className="h-4 w-4 text-[#F5D76E]" />
              <span className="hidden sm:inline">الإعدادات</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full flex-1 grid max-w-7xl grid-cols-1 gap-5 p-4 lg:grid-cols-12">
        <section className="space-y-4 lg:col-span-7">
          <div className="overflow-hidden rounded-3xl border border-[#D4AF37]/30 bg-[#110d07]/85 shadow-[0_12px_40px_rgba(0,0,0,0.65),0_0_25px_rgba(212,175,55,0.08)] backdrop-blur-xl">
            <div className="relative aspect-video w-full bg-black">
              {isOverlayActive ? (
                <SafePortal>{playerNode}</SafePortal>
              ) : (
                playerNode
              )}
            </div>

            <div className="space-y-3 p-4 border-t border-[#D4AF37]/15">
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.1}
                value={Math.min(currentTime, duration || 1)}
                onChange={(e) => seekTo(parseFloat(e.target.value), false)}
                className="w-full h-1.5 cursor-pointer accent-[#D4AF37]"
                dir="ltr"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#F5D76E] via-[#D4AF37] to-[#B8860B] text-[#090704] shadow-[0_0_16px_rgba(212,175,55,0.35)] hover:brightness-110 transition"
                  >
                    {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsMuted((m) => !m)}
                    className="rounded-xl border border-[#D4AF37]/25 bg-[#1a140a]/80 p-2 text-amber-200 hover:bg-[#261d0f] transition"
                  >
                    {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  </button>
                  <span className="font-mono text-xs text-amber-100/90" dir="ltr">
                    {formatClockDisplay(currentTime)} / {formatClockDisplay(duration)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCustomize((s) => !s)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4AF37]/25 bg-[#1a140a]/80 px-3 py-2 text-xs font-bold text-amber-100 hover:border-[#D4AF37]/50 hover:bg-[#261d0f] transition"
                  >
                    <Sliders className="h-3.5 w-3.5 text-[#F5D76E]" />
                    <span>تخصيص الترجمة</span>
                  </button>
                  <button
                    type="button"
                    onClick={toggleFullscreenMode}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4AF37]/50 bg-[#D4AF37]/15 px-3 py-2 text-xs font-black text-[#F5D76E] hover:bg-[#D4AF37]/25 transition"
                  >
                    <Maximize className="h-3.5 w-3.5" />
                    <span>تكبير بالعرض</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-[#D4AF37]/25 bg-[#110d07]/85 p-4 space-y-4 shadow-[0_8px_32px_rgba(0,0,0,0.5)] backdrop-blur-xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 rounded-2xl border border-[#D4AF37]/25 bg-[#0c0905]/90 p-1">
                <button
                  type="button"
                  onClick={() => setTranslationMode('fusha')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-black transition ${
                    translationMode === 'fusha'
                      ? 'bg-gradient-to-r from-[#B8860B] via-[#D4AF37] to-[#F5D76E] text-[#090704] shadow-md'
                      : 'text-amber-200/75 hover:text-[#F5D76E]'
                  }`}
                >
                  فصحى دقيقة / مُشكَّلة الضمائر
                </button>
                <button
                  type="button"
                  onClick={() => setTranslationMode('literal')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-black transition ${
                    translationMode === 'literal'
                      ? 'bg-gradient-to-r from-[#B8860B] via-[#D4AF37] to-[#F5D76E] text-[#090704] shadow-md'
                      : 'text-amber-200/75 hover:text-[#F5D76E]'
                  }`}
                >
                  فصحى حرفية
                </button>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value)}
                  className="rounded-xl border border-[#D4AF37]/30 bg-[#1a140a] px-3 py-2 text-xs font-bold text-amber-100 outline-none focus:border-[#F5D76E]"
                >
                  <option value="arabic">العربية فقط</option>
                  <option value="dual">ثنائية اللغة</option>
                  <option value="original">الأصلية فقط</option>
                </select>
                {['srt', 'vtt', 'txt'].map((ext) => (
                  <button
                    key={ext}
                    type="button"
                    onClick={() => handleExport(ext)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#D4AF37]/25 bg-[#1a140a]/80 px-2.5 py-2 text-xs font-bold text-amber-100 hover:border-[#D4AF37]/50 hover:bg-[#261d0f] transition"
                  >
                    <Download className="h-3.5 w-3.5 text-[#F5D76E]" />
                    <span>{ext.toUpperCase()}</span>
                  </button>
                ))}
              </div>
            </div>

            {!isProcessing ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => runChunkedTranslation(false)}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#B8860B] via-[#D4AF37] to-[#F5D76E] px-5 py-3 text-sm font-black text-[#090704] shadow-[0_6px_28px_rgba(212,175,55,0.35)] hover:brightness-110 transition"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>بدء الترجمة (التقطيع الذكي حتى ساعتين+)</span>
                </button>
                {failedChunksCount > 0 && (
                  <button
                    type="button"
                    onClick={() => runChunkedTranslation(true)}
                    className="inline-flex items-center gap-1.5 rounded-2xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-xs font-black text-rose-200 hover:bg-rose-500/25 transition"
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span>إعادة المقاطع الفاشلة ({failedChunksCount})</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={togglePauseProcessing}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#B8860B] to-[#D4AF37] px-4 py-3 text-xs font-black text-[#090704] hover:brightness-110 transition"
                >
                  {isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                  <span>{isPaused ? 'استئناف الترجمة' : 'إيقاف مؤقت'}</span>
                </button>
                <button
                  type="button"
                  onClick={cancelProcessing}
                  className="inline-flex items-center gap-1.5 rounded-2xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-xs font-black text-rose-200 hover:bg-rose-500/25 transition"
                >
                  <Square className="h-4 w-4" />
                  <span>إلغاء</span>
                </button>
              </div>
            )}

            {chunks.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-amber-200/75">
                  <span className="inline-flex items-center gap-1">
                    <Layers className="h-3.5 w-3.5 text-[#F5D76E]" />
                    المقاطع الصوتية ({chunks.filter((c) => c.status === 'done').length}/{chunks.length})
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {chunks.map((ch) => (
                    <span
                      key={ch.index}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold ${
                        ch.status === 'done'
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : ch.status === 'error'
                            ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                            : ch.status === 'processing'
                              ? 'bg-[#D4AF37]/20 text-[#F5D76E] border border-[#D4AF37]/45'
                              : 'bg-[#1a140a] text-amber-200/60 border border-[#D4AF37]/15'
                      }`}
                    >
                      {ch.status === 'done' && <CheckCircle2 className="h-3 w-3" />}
                      {ch.status === 'error' && <XCircle className="h-3 w-3" />}
                      {ch.status === 'pending' && <Clock className="h-3 w-3" />}
                      #{ch.index + 1}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {showCustomize && (
            <div className="rounded-3xl border border-[#D4AF37]/25 bg-[#110d07]/85 p-4 space-y-3 shadow-[0_8px_32px_rgba(0,0,0,0.5)] backdrop-blur-xl">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-black text-[#F5D76E]">تخصيص مظهر الترجمة</h3>
                <button
                  type="button"
                  onClick={handleResetSubtitlePosition}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#D4AF37]/35 bg-[#D4AF37]/10 px-2.5 py-1 text-[11px] font-bold text-[#F5D76E] hover:bg-[#D4AF37]/20 transition"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>إعادة تمركز الترجمة</span>
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-amber-100/90 sm:col-span-2">
                  <div className="flex justify-between">
                    <span>معايرة التزامن (مع النطق)</span>
                    <span className="font-mono text-[#F5D76E]" dir="ltr">
                      {syncOffset >= 0 ? `+${syncOffset.toFixed(1)}s` : `${syncOffset.toFixed(1)}s`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-2}
                    max={2}
                    step={0.1}
                    value={syncOffset}
                    onChange={(e) => setSyncOffset(parseFloat(e.target.value))}
                    className="w-full accent-[#D4AF37]"
                    dir="ltr"
                  />
                </label>
                <label className="space-y-1 text-xs text-amber-100/90">
                  <div className="flex justify-between">
                    <span>حجم الخط</span>
                    <span className="font-mono text-[#F5D76E]">{fontSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={48}
                    value={fontSize}
                    onChange={(e) => setFontSize(Number(e.target.value))}
                    className="w-full accent-[#D4AF37]"
                  />
                </label>
                <label className="space-y-1 text-xs text-amber-100/90">
                  <div className="flex justify-between">
                    <span>شفافية الخلفية</span>
                    <span className="font-mono text-[#F5D76E]">{bgOpacity}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={bgOpacity}
                    onChange={(e) => setBgOpacity(Number(e.target.value))}
                    className="w-full accent-[#D4AF37]"
                  />
                </label>
                <label className="space-y-1 text-xs text-amber-100/90">
                  <div className="flex justify-between">
                    <span>الارتفاع عن الأسفل</span>
                    <span className="font-mono text-[#F5D76E]">{verticalPos}%</span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={45}
                    value={verticalPos}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setVerticalPos(v);
                      setSubtitlePos((prev) => ({
                        x: prev.x,
                        y: Math.max(4, Math.min(92, 100 - v)),
                      }));
                    }}
                    className="w-full accent-[#D4AF37]"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-amber-100/90">
                  <span>لون النص</span>
                  <input
                    type="color"
                    value={fontColor}
                    onChange={(e) => setFontColor(e.target.value)}
                    className="h-8 w-14 rounded-lg border border-[#D4AF37]/30 bg-transparent cursor-pointer"
                  />
                </label>
              </div>
            </div>
          )}

          {showSettings && (
            <div className="rounded-3xl border border-[#D4AF37]/25 bg-[#110d07]/90 p-4 space-y-3 shadow-[0_8px_32px_rgba(0,0,0,0.5)] backdrop-blur-xl">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black text-[#F5D76E]">إعدادات Gemini والميكروفون</h3>
                <button
                  type="button"
                  onClick={handleMicTest}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4AF37]/30 bg-[#1a140a] px-3 py-1.5 text-xs font-bold text-amber-100 hover:bg-[#261d0f]"
                >
                  <Mic className="h-3.5 w-3.5 text-emerald-400" />
                  <span>اختبار الميكروفون</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#D4AF37]/35 bg-[#D4AF37]/10 px-3 py-2 text-[11px]">
                <span className="font-bold text-[#F5D76E]">
                  الوضع التلقائي: {PRIMARY_FLASH_MODEL}
                </span>
                <span className="font-mono text-emerald-300">النشط: {activeEngineModel}</span>
              </div>
              <p className="text-[11px] text-amber-200/70">حالة الميكروفون: {micStatus}</p>
              <label className="block space-y-1 text-xs text-amber-100/90">
                <span>مدة المقطع الصوتي (ثانية)</span>
                <input
                  type="number"
                  min={15}
                  max={180}
                  value={chunkSeconds}
                  onChange={(e) => setChunkSeconds(Math.max(15, Number(e.target.value) || 45))}
                  className="w-full rounded-xl border border-[#D4AF37]/30 bg-[#1a140a] px-3 py-2 text-xs text-amber-50 outline-none focus:border-[#F5D76E]"
                />
              </label>
            </div>
          )}
        </section>

        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-3xl border border-[#D4AF37]/25 bg-[#110d07]/85 p-4 shadow-[0_8px_32px_rgba(0,0,0,0.5)] backdrop-blur-xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-black text-[#F5D76E]">محرر الترجمة ثنائي اللغة</h2>
              <span className="rounded-full border border-[#D4AF37]/30 bg-[#D4AF37]/10 px-2.5 py-0.5 text-[11px] font-bold text-[#F5D76E]">
                {cues.length} سطر
              </span>
            </div>

            <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
              {cues.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#D4AF37]/25 bg-[#0c0905]/50 p-8 text-center text-xs text-amber-200/65">
                  لا توجد أسطر ترجمة بعد. ابدأ الترجمة أو استورد ملف SRT / VTT.
                </div>
              ) : (
                cues.map((cue) => {
                  const isActive = cue.id === activeCueId;
                  return (
                    <div
                      key={cue.id}
                      onClick={() => seekTo(cue.start, true)}
                      className={`cursor-pointer rounded-2xl border p-3 transition space-y-1.5 ${
                        isActive
                          ? 'border-[#D4AF37]/70 bg-[#D4AF37]/15 shadow-[0_0_16px_rgba(212,175,55,0.18)]'
                          : 'border-[#D4AF37]/15 bg-[#17120a]/70 hover:border-[#D4AF37]/40'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono text-amber-200/65" dir="ltr">
                        <span>
                          {formatClockDisplay(cue.start)} → {formatClockDisplay(cue.end)}
                        </span>
                      </div>
                      {cue.originalText && (
                        <p dir="ltr" className="text-left text-xs text-amber-100/65">
                          {cue.originalText}
                        </p>
                      )}
                      <textarea
                        value={cue.arabicText}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => updateCueArabic(cue.id, e.target.value)}
                        rows={2}
                        className="w-full resize-none rounded-xl border border-[#D4AF37]/20 bg-[#0b0804]/90 px-2.5 py-1.5 text-xs font-bold text-[#F5D76E] outline-none focus:border-[#D4AF37]"
                      />
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="rounded-3xl border border-[#D4AF37]/25 bg-[#110d07]/85 p-4 shadow-[0_8px_32px_rgba(0,0,0,0.5)] backdrop-blur-xl">
            <h3 className="mb-2 text-xs font-black text-[#F5D76E]">سجل المعالجة المباشر</h3>
            <div className="max-h-40 space-y-1 overflow-y-auto font-mono text-[11px]">
              {logs.length === 0 ? (
                <p className="text-amber-200/45">لا توجد سجلات بعد.</p>
              ) : (
                logs.map((entry) => (
                  <div
                    key={entry.id}
                    className={`rounded-lg px-2 py-1 ${
                      entry.level === 'error'
                        ? 'bg-rose-500/10 text-rose-300'
                        : entry.level === 'warn'
                          ? 'bg-[#D4AF37]/15 text-[#F5D76E]'
                          : entry.level === 'success'
                            ? 'bg-emerald-500/10 text-emerald-300'
                            : 'bg-[#1a140a]/80 text-amber-100/80'
                    }`}
                  >
                    <span className="ml-2 opacity-60">[{entry.stamp}]</span>
                    <span>{entry.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="mt-6 border-t border-[#D4AF37]/30 bg-[#090704]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-center gap-1.5 px-4 py-4 text-center">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/30 bg-[#D4AF37]/10 px-3 py-1 text-[11px] font-bold text-[#F5D76E]">
            <Clock className="h-3.5 w-3.5 text-[#D4AF37]" />
            <span>{formattedGregorianDate}</span>
          </div>
          <p className="text-xs font-bold tracking-wide bg-gradient-to-r from-[#B8860B] via-[#F5D76E] to-[#B8860B] bg-clip-text text-transparent">
            © جميع الحقوق محفوظة لـ Anmar Mohameed — AureumSub
          </p>
          <p className="text-[10px] text-amber-200/50">
            أوريوم صب • الترجمة السينمائية الملكية بالفصحى الدقيقة
          </p>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <CineSubProCore />
    </AppErrorBoundary>
  );
}