import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { AdapterInput, AdapterRawOutput, ExtractionAdapter } from './types.ts';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WHISPER_SCRIPT_PATH = path.resolve(__dirname, '../python/whisper_transcribe.py');

export const ALLOWED_WHISPER_MODELS = new Set([
  'tiny',
  'tiny.en',
  'base',
  'base.en',
  'small',
  'small.en',
  'distil-small.en',
  'medium',
  'medium.en',
  'distil-medium.en',
  'large-v1',
  'large-v2',
  'large-v3',
  'large',
  'distil-large-v2',
  'distil-large-v3',
  'large-v3-turbo',
  'turbo',
]);

export const DEFAULT_WHISPER_MODEL_SIZE = 'base';

const ALLOWED_AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.wav',
  '.flac',
  '.m4a',
  '.ogg',
  '.opus',
  '.aac',
  '.webm',
  '.mp4',
]);

export interface WhisperFallbackOptions {
  audioFilePath: string;
  modelSize?: string;
  language?: string;
  beamSize?: number;
  allowedTempDir?: string;
}

export interface WhisperFallbackResult {
  transcriptMarkdown: string;
  paragraphs: string[];
  rawSegments: string[];
  language: string;
  languageProbability: number;
  durationSeconds: number;
  modelSize: string;
  tempAudioDeleted: boolean;
}

interface PythonWhisperPayload {
  language?: string;
  languageProbability?: number;
  duration?: number;
  modelSize?: string;
  segments?: string[];
}

export function resolveWhisperModelSize(requested?: string): string {
  const candidate = (requested ?? process.env.WHISPER_MODEL_SIZE ?? DEFAULT_WHISPER_MODEL_SIZE)
    .trim()
    .toLowerCase();

  if (!ALLOWED_WHISPER_MODELS.has(candidate)) {
    throw new Error(
      `Unsupported Whisper model size "${candidate}". Allowed models: ${Array.from(ALLOWED_WHISPER_MODELS).join(', ')}.`,
    );
  }
  return candidate;
}

function resolvePythonBinary(): string {
  const envBin = process.env.WHISPER_PYTHON_BIN?.trim();
  if (envBin && fs.existsSync(envBin)) {
    return envBin;
  }
  const venvPython = '/opt/whisper-venv/bin/python';
  if (fs.existsSync(venvPython)) {
    return venvPython;
  }
  return 'python3';
}

function assertTempAudioPath(audioFilePath: string, allowedTempDir?: string): string {
  if (!audioFilePath || !audioFilePath.trim()) {
    throw new Error('Temporary audio file path is required for whisper_fallback.');
  }

  const tempRoot = path.resolve(allowedTempDir ?? os.tmpdir());
  const resolvedPath = path.resolve(audioFilePath);
  const expectedPrefix = tempRoot.endsWith(path.sep) ? tempRoot : `${tempRoot}${path.sep}`;

  if (!resolvedPath.startsWith(expectedPrefix)) {
    throw new Error('Audio path must reside inside the application temporary directory.');
  }

  const ext = path.extname(resolvedPath).toLowerCase();
  if (ext && !ALLOWED_AUDIO_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported temporary audio extension "${ext}".`);
  }

  return resolvedPath;
}

async function deleteTempAudioFile(filePath: string): Promise<boolean> {
  try {
    await fs.promises.unlink(filePath);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return true;
    }
    return false;
  }
}

function stripAnyTimestamps(segment: string): string {
  return segment
    .replace(/^\s*\[\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?(?:\s*-->\s*\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?)?\]\s*/g, '')
    .replace(/^\s*\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?\s*-->\s*\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePunctuationSpacing(text: string): string {
  return text
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:])([^\s\d"'\])])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

function ensureTerminalPunctuation(text: string): string {
  if (!text) return '';
  if (/[.!?…。！？"'\])]$/.test(text)) {
    return text;
  }
  return `${text}.`;
}

/**
 * Joins raw Whisper segments cleanly without timestamps and groups them into
 * readable, punctuated Markdown paragraphs.
 */
export function formatTranscriptParagraphs(segments: string[]): {
  paragraphs: string[];
  markdown: string;
} {
  const cleanedSegments: string[] = [];
  let previousNormalized = '';

  for (const raw of segments) {
    const cleaned = normalizePunctuationSpacing(stripAnyTimestamps(raw));
    if (!cleaned) continue;

    const normalizedForDedupe = cleaned.toLowerCase();
    if (normalizedForDedupe === previousNormalized) continue;
    previousNormalized = normalizedForDedupe;

    cleanedSegments.push(cleaned);
  }

  if (cleanedSegments.length === 0) {
    return { paragraphs: [], markdown: '' };
  }

  const combinedText = normalizePunctuationSpacing(cleanedSegments.join(' '));
  const rawSentences = combinedText
    .split(/(?<=[.!?…。！？])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);

  const paragraphs: string[] = [];
  let currentSentences: string[] = [];
  let currentLength = 0;

  for (const sentence of rawSentences) {
    const formattedSentence =
      sentence.charAt(0) === sentence.charAt(0).toLowerCase() && /^[a-z]/.test(sentence)
        ? sentence.charAt(0).toUpperCase() + sentence.slice(1)
        : sentence;

    currentSentences.push(formattedSentence);
    currentLength += formattedSentence.length;

    if (currentSentences.length >= 4 || currentLength >= 400) {
      paragraphs.push(ensureTerminalPunctuation(currentSentences.join(' ')));
      currentSentences = [];
      currentLength = 0;
    }
  }

  if (currentSentences.length > 0) {
    paragraphs.push(ensureTerminalPunctuation(currentSentences.join(' ')));
  }

  return {
    paragraphs,
    markdown: paragraphs.join('\n\n'),
  };
}

/**
 * Transcribes a temporary audio file via faster-whisper (`WhisperModel`),
 * returns clean punctuated paragraphs without timestamps, and immediately deletes
 * the temporary audio file afterward.
 */
export async function transcribeAudioFile(
  options: WhisperFallbackOptions,
): Promise<WhisperFallbackResult> {
  const resolvedAudioPath = assertTempAudioPath(options.audioFilePath, options.allowedTempDir);
  const modelSize = resolveWhisperModelSize(options.modelSize);

  let tempAudioDeleted = false;

  try {
    const stat = await fs.promises.stat(resolvedAudioPath);
    if (!stat.isFile() || stat.size === 0) {
      throw new Error('Temporary audio file is missing or empty.');
    }

    const pythonBin = resolvePythonBinary();
    const args: string[] = [
      WHISPER_SCRIPT_PATH,
      '--audio',
      resolvedAudioPath,
      '--model',
      modelSize,
    ];

    if (options.language && /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/.test(options.language.trim())) {
      args.push('--language', options.language.trim());
    }

    if (typeof options.beamSize === 'number' && Number.isFinite(options.beamSize)) {
      const clampedBeam = Math.max(1, Math.min(Math.round(options.beamSize), 10));
      args.push('--beam-size', String(clampedBeam));
    }

    const { stdout } = await execFileAsync(pythonBin, args, {
      shell: false,
      timeout: 10 * 60 * 1000,
      maxBuffer: 10 * 1024 * 1024,
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
      },
    });

    let payload: PythonWhisperPayload;
    try {
      payload = JSON.parse(stdout.trim()) as PythonWhisperPayload;
    } catch {
      throw new Error('Whisper transcription runner returned invalid JSON output.');
    }

    const rawSegments = Array.isArray(payload.segments)
      ? payload.segments.filter((item): item is string => typeof item === 'string')
      : [];

    const { paragraphs, markdown } = formatTranscriptParagraphs(rawSegments);

    return {
      transcriptMarkdown: markdown,
      paragraphs,
      rawSegments,
      language: typeof payload.language === 'string' ? payload.language : 'unknown',
      languageProbability:
        typeof payload.languageProbability === 'number' ? payload.languageProbability : 0,
      durationSeconds: typeof payload.duration === 'number' ? payload.duration : 0,
      modelSize: typeof payload.modelSize === 'string' ? payload.modelSize : modelSize,
      tempAudioDeleted: true,
    };
  } finally {
    tempAudioDeleted = await deleteTempAudioFile(resolvedAudioPath);
    if (!tempAudioDeleted) {
      console.warn(`[whisper_fallback] Failed to remove temporary audio file: ${resolvedAudioPath}`);
    }
  }
}

export const whisperFallbackAdapter: ExtractionAdapter = {
  descriptor: {
    id: 'whisper_fallback',
    title: 'Audio Transcription Fallback',
    repositoryName: 'faster-whisper-master',
    handles: 'Fallback speech-to-text via faster-whisper WhisperModel when video URLs lack native captions',
    status: 'ready',
    fallbackFor: 'video_adapter',
  },

  async execute(input: AdapterInput): Promise<AdapterRawOutput> {
    let audioPathToProcess = input.audioFilePath;

    if (!audioPathToProcess && input.file) {
      const safeExt = path.extname(input.file.originalName).toLowerCase();
      const ext = ALLOWED_AUDIO_EXTENSIONS.has(safeExt) ? safeExt : '.wav';
      const tempPath = path.join(os.tmpdir(), `marktdown-whisper-${crypto.randomUUID()}${ext}`);
      await fs.promises.writeFile(tempPath, input.file.buffer);
      audioPathToProcess = tempPath;
    }

    if (!audioPathToProcess) {
      const targetUrl = input.url ?? 'audio-stream';
      return {
        title: 'Audio Transcription Standby',
        engineLabel: 'yt-dlp + Faster-Whisper',
        isScaffoldResponse: true,
        rawMarkdown: [
          `# Audio Transcription Standby`,
          ``,
          `Adapter **whisper_fallback** (\`faster-whisper-master\`) is ready and awaiting temporary audio extracted by **video_adapter**.`,
          ``,
          `- **Source:** ${targetUrl}`,
          `- **Configured Model:** \`${resolveWhisperModelSize(input.whisperModelSize)}\``,
        ].join('\n'),
        rawImages: [],
      };
    }

    const result = await transcribeAudioFile({
      audioFilePath: audioPathToProcess,
      modelSize: input.whisperModelSize,
      language: input.language,
    });

    const headerLines = [
      `# Audio Transcript`,
      ``,
      `- **Source:** ${input.url ?? input.file?.originalName ?? 'Temporary audio stream'}`,
      `- **Model:** \`faster-whisper\` (\`${result.modelSize}\`)`,
      `- **Detected Language:** ${result.language} (${Math.round(result.languageProbability * 100)}%)`,
      `- **Duration:** ${result.durationSeconds.toFixed(1)}s`,
      ``,
      `## Transcript`,
      ``,
      result.transcriptMarkdown || '*No speech detected in audio stream.*',
    ];

    return {
      title: 'Audio Transcript',
      engineLabel: 'yt-dlp + Faster-Whisper',
      isScaffoldResponse: false,
      rawMarkdown: headerLines.join('\n'),
      rawImages: [],
    };
  },
};
