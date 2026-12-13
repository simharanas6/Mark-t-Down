import React, { useRef, useState } from 'react';
import { ArrowRight, FileText, Globe, Image as ImageIcon, Upload, Video, X } from 'lucide-react';
import { classifyFileInput, classifyUrlInput } from '../shared/router_classifier.ts';
import type { RouteClassification } from '../shared/types.ts';

interface InputRouterBarProps {
  isLoading: boolean;
  errorMessage: string | null;
  onSubmitUrl: (url: string) => void;
  onSubmitFile: (file: File) => void;
}

const ACCEPTED_FILE_EXTENSIONS = '.pdf,.png,.jpg,.jpeg,.webp,.tif,.tiff,.bmp';

function RouteIcon({ classification }: { classification: RouteClassification }) {
  switch (classification.kind) {
    case 'video_social_url':
      return <Video className="h-4 w-4 text-blue-600 shrink-0" aria-hidden="true" />;
    case 'pdf_document':
      return <FileText className="h-4 w-4 text-blue-600 shrink-0" aria-hidden="true" />;
    case 'scanned_image':
      return <ImageIcon className="h-4 w-4 text-blue-600 shrink-0" aria-hidden="true" />;
    default:
      return <Globe className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />;
  }
}

export function InputRouterBar({
  isLoading,
  errorMessage,
  onSubmitUrl,
  onSubmitFile,
}: InputRouterBarProps) {
  const [urlValue, setUrlValue] = useState('');
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const liveClassification: RouteClassification = stagedFile
    ? classifyFileInput(stagedFile.name, stagedFile.type)
    : classifyUrlInput(urlValue);

  const handleFileSelection = (file: File | undefined) => {
    if (!file) return;
    setStagedFile(file);
    setUrlValue('');
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const droppedFile = event.dataTransfer.files?.[0];
    handleFileSelection(droppedFile);
  };

  const handleFormSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isLoading || !liveClassification.isValid) return;

    if (stagedFile) {
      onSubmitFile(stagedFile);
      return;
    }
    if (urlValue.trim()) {
      onSubmitUrl(urlValue.trim());
    }
  };

  const handleClearFile = () => {
    setStagedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <section
      id="workbench"
      aria-label="Content Input Router"
      className="mx-auto w-full max-w-[1440px] px-6 pt-6 pb-4"
    >
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`rounded-xl border bg-white p-4 transition-colors ${
          isDragging
            ? 'border-blue-600 bg-blue-50/40'
            : 'border-slate-200'
        }`}
      >
        <form onSubmit={handleFormSubmit} className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex flex-1 items-center">
            {stagedFile ? (
              <div className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <RouteIcon classification={liveClassification} />
                  <span className="truncate text-sm font-medium text-slate-900">
                    {stagedFile.name}
                  </span>
                  <span className="text-xs text-slate-500 tabular-nums shrink-0">
                    {(stagedFile.size / 1024).toFixed(1)} KB
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleClearFile}
                  aria-label="Remove selected file"
                  className="rounded-md p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900 transition-colors shrink-0"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <input
                type="url"
                inputMode="url"
                value={urlValue}
                onChange={(e) => setUrlValue(e.target.value)}
                placeholder="Paste a webpage or video URL (YouTube, Instagram, Facebook, TikTok, X) or drop a PDF/image..."
                aria-label="Source URL"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_FILE_EXTENSIONS}
              onChange={(e) => handleFileSelection(e.target.files?.[0])}
              className="hidden"
              aria-label="Upload PDF or scanned image"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 whitespace-nowrap shrink-0"
            >
              <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Upload File</span>
            </button>

            <button
              type="submit"
              disabled={isLoading || !liveClassification.isValid}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
            >
              <span>{isLoading ? 'Routing...' : 'Convert'}</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          </div>
        </form>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-2">
            <RouteIcon classification={liveClassification} />
            <span className="font-medium text-slate-700">{liveClassification.routeLabel}</span>
            {liveClassification.isValid ? (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Adapter: <code className="font-mono text-slate-700">{liveClassification.primaryAdapter}</code>
                </span>
                {liveClassification.fallbackAdapter && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      Fallback: <code className="font-mono text-slate-700">{liveClassification.fallbackAdapter}</code>
                    </span>
                  </>
                )}
              </>
            ) : (
              liveClassification.reason &&
              (urlValue.trim() || stagedFile) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-700">{liveClassification.reason}</span>
                </>
              )
            )}
          </div>

          <div className="flex items-center gap-3 text-slate-500">
            <button
              type="button"
              onClick={() => {
                setStagedFile(null);
                setUrlValue('https://example.com/research-paper');
              }}
              className="hover:text-slate-900 hover:underline underline-offset-2 transition-colors whitespace-nowrap shrink-0"
            >
              Sample Web URL
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => {
                setStagedFile(null);
                setUrlValue('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
              }}
              className="hover:text-slate-900 hover:underline underline-offset-2 transition-colors whitespace-nowrap shrink-0"
            >
              Sample Video URL
            </button>
          </div>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
          >
            {errorMessage}
          </div>
        )}
      </div>
    </section>
  );
}
