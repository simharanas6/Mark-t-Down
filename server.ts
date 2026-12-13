import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import { listAdapters, routeAndExtractFile, routeAndExtractUrl } from './src/server/router/smart_router.ts';
import { packageExtractionArchive } from './src/server/utils/zip_packager.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB max upload
    files: 1,
  },
});

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '50mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: "Mark't Down" });
  });

  app.get('/api/adapters', (_req, res) => {
    res.json({ adapters: listAdapters() });
  });

  app.post('/api/extract', upload.single('file'), async (req, res) => {
    try {
      if (req.file) {
        const result = await routeAndExtractFile({
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          buffer: req.file.buffer,
        });
        res.json(result);
        return;
      }

      const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
      if (!rawUrl.trim()) {
        res.status(400).json({ error: 'Provide either a URL or an uploaded PDF/image file.' });
        return;
      }

      const result = await routeAndExtractUrl(rawUrl);
      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to process extraction request.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/export-zip', async (req, res) => {
    try {
      const markdown = req.body?.markdown;
      const images = req.body?.images;
      const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
      const archiveName =
        typeof req.body?.archiveName === 'string' ? req.body.archiveName : undefined;

      if (typeof markdown !== 'string') {
        res.status(400).json({ error: 'Markdown content must be a string.' });
        return;
      }
      if (!Array.isArray(images)) {
        res.status(400).json({ error: 'Images must be an array.' });
        return;
      }

      const validatedImages = images.map((entry: unknown) => {
        if (
          !entry ||
          typeof entry !== 'object' ||
          typeof (entry as { relativePath?: unknown }).relativePath !== 'string' ||
          typeof (entry as { base64Png?: unknown }).base64Png !== 'string'
        ) {
          throw new Error('Malformed image payload entry.');
        }
        return {
          relativePath: (entry as { relativePath: string }).relativePath,
          base64Png: (entry as { base64Png: string }).base64Png,
        };
      });

      const { zipBuffer, archiveFileName } = await packageExtractionArchive({
        markdown,
        images: validatedImages,
        title,
        sourceLabel: archiveName,
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${archiveFileName}"`);
      res.setHeader('X-Archive-Filename', archiveFileName);
      res.setHeader('Content-Length', String(zipBuffer.byteLength));
      res.send(zipBuffer);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to package ZIP archive.';
      res.status(400).json({ error: message });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Production build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mark't Down server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
