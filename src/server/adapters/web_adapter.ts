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
const CRAWL4AI_SCRIPT_PATH = path.resolve(__dirname, '../python/crawl4ai_extract.py');

interface PythonCrawlPayload {
  title?: string;
  url?: string;
  markdown?: string;
  images?: Array<{
    token: string;
    filePath: string;
    sourceUrl?: string;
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

export const webAdapter: ExtractionAdapter = {
  descriptor: {
    id: 'web_adapter',
    title: 'Webpage Extractor',
    repositoryName: 'crawl4ai-main',
    handles: 'Article, documentation, and general webpage URLs',
    status: 'ready',
  },

  async execute(input: AdapterInput): Promise<AdapterRawOutput> {
    const targetUrl = input.url;
    if (!targetUrl) {
      throw new Error('A valid webpage URL is required for web_adapter.');
    }

    const tempImagesDir = path.join(os.tmpdir(), `marktdown-web-${crypto.randomUUID()}`);
    await fs.promises.mkdir(tempImagesDir, { recursive: true });

    try {
      const pythonBin = resolvePythonBinary();
      const { stdout } = await execFileAsync(
        pythonBin,
        [CRAWL4AI_SCRIPT_PATH, '--url', targetUrl, '--images-dir', tempImagesDir],
        {
          shell: false,
          timeout: 2 * 60 * 1000,
          maxBuffer: 15 * 1024 * 1024,
          env: {
            ...process.env,
            PYTHONIOENCODING: 'utf-8',
            CRAWL4AI_NO_CLOUD_NOTICE: '1',
          },
        },
      );

      const payload = JSON.parse(stdout.trim()) as PythonCrawlPayload;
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
            sourceLabel: entry.alt || entry.sourceUrl || 'Webpage content image',
          });
        } catch {
          // Skip unreadable temp image
        }
      }

      return {
        title: payload.title,
        engineLabel: 'Crawl4AI Web',
        rawMarkdown: payload.markdown?.trim() || `# ${payload.title ?? 'Extracted Webpage'}\n\n*No body text extracted.*`,
        rawImages,
        isScaffoldResponse: false,
      };
    } finally {
      await fs.promises.rm(tempImagesDir, { recursive: true, force: true }).catch(() => {});
    }
  },
};
