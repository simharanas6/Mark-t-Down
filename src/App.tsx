import { useEffect, useState } from 'react';
import { AdapterArchitectureSection } from './components/AdapterArchitectureSection.tsx';
import { InputRouterBar } from './components/InputRouterBar.tsx';
import { SplitPreviewWorkspace } from './components/SplitPreviewWorkspace.tsx';
import { TopBar } from './components/TopBar.tsx';
import { buildMarkdownFilename, buildZipArchiveFilename } from './shared/filename.ts';
import type { AdapterDescriptor, ExtractionResult } from './shared/types.ts';

const FALLBACK_ADAPTERS: AdapterDescriptor[] = [
  {
    id: 'web_adapter',
    title: 'Webpage Extractor',
    repositoryName: 'crawl4ai-main',
    handles: 'Article, documentation, and general webpage URLs',
    status: 'ready',
  },
  {
    id: 'pdf_ocr_adapter',
    title: 'PDF & Document OCR',
    repositoryName: 'Marker-master',
    handles: 'Uploaded PDFs and scanned document images',
    status: 'ready',
  },
  {
    id: 'video_adapter',
    title: 'Video & Social Extractor',
    repositoryName: 'yt-dlp-master',
    handles: 'YouTube, Instagram, Facebook, TikTok, and X URLs',
    status: 'ready',
  },
  {
    id: 'whisper_fallback',
    title: 'Audio Transcription Fallback',
    repositoryName: 'faster-whisper-master',
    handles: 'Fallback speech-to-text via faster-whisper WhisperModel when video URLs lack native captions',
    status: 'ready',
    fallbackFor: 'video_adapter',
  },
];

export default function App() {
  const [adapters, setAdapters] = useState<AdapterDescriptor[]>(FALLBACK_ADAPTERS);
  const [result, setResult] = useState<ExtractionResult | null>(null);
  const [markdownDraft, setMarkdownDraft] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/adapters')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { adapters?: AdapterDescriptor[] } | null) => {
        if (active && data?.adapters?.length) {
          setAdapters(data.adapters);
        }
      })
      .catch(() => {
        // Keep static adapter descriptors if initial fetch fails
      });
    return () => {
      active = false;
    };
  }, []);

  const handleExtractUrl = async (url: string) => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const response = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error ?? 'Failed to route URL.');
      }
      setResult(payload as ExtractionResult);
      setMarkdownDraft((payload as ExtractionResult).markdown);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to process URL.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleExtractFile = async (file: File) => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch('/api/extract', {
        method: 'POST',
        body: formData,
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error ?? 'Failed to process uploaded file.');
      }
      setResult(payload as ExtractionResult);
      setMarkdownDraft((payload as ExtractionResult).markdown);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to process file.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDownloadMarkdown = () => {
    if (!markdownDraft.trim()) return;
    const fileName = buildMarkdownFilename(
      markdownDraft,
      result?.documentTitle,
      result?.sourceLabel,
    );
    const blob = new Blob([markdownDraft], { type: 'text/markdown;charset=utf-8' });
    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
  };

  const handleDownloadZip = async () => {
    if (!markdownDraft.trim()) return;
    setIsExporting(true);
    setErrorMessage(null);
    try {
      const fallbackZipName = buildZipArchiveFilename(
        markdownDraft,
        result?.documentTitle,
        result?.sourceLabel,
      );

      const response = await fetch('/api/export-zip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          markdown: markdownDraft,
          images: (result?.images ?? []).map((img) => ({
            relativePath: img.relativePath,
            base64Png: img.base64Png,
          })),
          title: result?.documentTitle,
          archiveName: result?.sourceLabel,
        }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => null);
        throw new Error(err?.error ?? 'Failed to package .zip archive.');
      }

      const headerFileName = response.headers.get('X-Archive-Filename');
      const downloadName = headerFileName || fallbackZipName;

      const blob = await response.blob();
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = downloadName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to export ZIP archive.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <TopBar
        canDownload={Boolean(markdownDraft.trim())}
        isExporting={isExporting}
        onDownloadZip={handleDownloadZip}
        onDownloadMarkdown={handleDownloadMarkdown}
      />

      <main className="flex-1">
        <InputRouterBar
          isLoading={isLoading}
          errorMessage={errorMessage}
          onSubmitUrl={handleExtractUrl}
          onSubmitFile={handleExtractFile}
        />

        <SplitPreviewWorkspace
          result={result}
          markdownDraft={markdownDraft}
          isLoading={isLoading}
          onMarkdownChange={setMarkdownDraft}
        />

        <AdapterArchitectureSection adapters={adapters} />
      </main>
    </div>
  );
}
