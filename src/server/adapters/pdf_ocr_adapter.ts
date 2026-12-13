import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { RawExtractedImage } from '../utils/image_enumerator.ts';
import type { AdapterInput, AdapterRawOutput, ExtractionAdapter } from './types.ts';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PDF_OCR_SCRIPT_PATH = path.resolve(__dirname, '../python/pdf_ocr_extract.py');

const ALLOWED_DOCUMENT_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.tif',
  '.tiff',
  '.bmp',
]);

interface PythonPdfPayload {
  title?: string;
  engine?: string;
  markdown?: string;
  images?: Array<{
    token: string;
    filePath: string;
    alt?: string;
  }>;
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

export const pdfOcrAdapter: ExtractionAdapter = {
  descriptor: {
    id: 'pdf_ocr_adapter',
    title: 'PDF & Document OCR',
    repositoryName: 'Marker-master',
    handles: 'Uploaded PDFs and scanned document images',
    status: 'ready',
  },

  async execute(input: AdapterInput): Promise<AdapterRawOutput> {
    if (!input.file || !input.file.buffer.byteLength) {
      throw new Error('A non-empty PDF or image file is required for pdf_ocr_adapter.');
    }

    const originalName = path.basename(input.file.originalName || 'document.pdf');
    const rawExt = path.extname(originalName).toLowerCase();
    const safeExt = ALLOWED_DOCUMENT_EXTENSIONS.has(rawExt) ? rawExt : '.pdf';
    const docTitle = path.basename(originalName, path.extname(originalName)) || 'Document';

    const workDir = path.join(os.tmpdir(), `marktdown-doc-${crypto.randomUUID()}`);
    const tempImagesDir = path.join(workDir, 'images');
    const tempDocPath = path.join(workDir, `input${safeExt}`);

    await fs.promises.mkdir(tempImagesDir, { recursive: true });
    await fs.promises.writeFile(tempDocPath, input.file.buffer);

    try {
      const pythonBin = resolvePythonBinary();
      const { stdout } = await execFileAsync(
        pythonBin,
        [
          PDF_OCR_SCRIPT_PATH,
          '--file',
          tempDocPath,
          '--images-dir',
          tempImagesDir,
          '--title',
          docTitle,
        ],
        {
          shell: false,
          timeout: 5 * 60 * 1000,
          maxBuffer: 20 * 1024 * 1024,
          env: {
            ...process.env,
            PYTHONIOENCODING: 'utf-8',
          },
        },
      );

      const payload = JSON.parse(stdout.trim()) as PythonPdfPayload;
      const rawImages: RawExtractedImage[] = [];

      for (const entry of payload.images ?? []) {
        const resolvedImgPath = path.resolve(entry.filePath);
        if (!resolvedImgPath.startsWith(`${path.resolve(tempImagesDir)}${path.sep}`)) {
          continue;
        }
        try {
          const pngBuffer = await fs.promises.readFile(resolvedImgPath);
          rawImages.push({
            token: entry.token,
            pngBuffer,
            sourceLabel: entry.alt || `${docTitle} extracted figure`,
          });
        } catch {
          // Skip unreadable extracted figure
        }
      }

      return {
        title: payload.title || docTitle,
        engineLabel: 'Marker PDF/OCR',
        rawMarkdown: payload.markdown?.trim() || `# ${docTitle}\n\n*No text extracted from document.*`,
        rawImages,
        isScaffoldResponse: false,
      };
    } finally {
      await fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  },
};
