import { useState } from 'react';
import {
  Captions,
  Check,
  Copy,
  Eye,
  FileCode2,
  FileText,
  Globe,
  Mic,
} from 'lucide-react';
import type { EngineLabel, ExtractionResult } from '../shared/types.ts';
import { MarkdownPreviewPane } from './MarkdownPreviewPane.tsx';

interface SplitPreviewWorkspaceProps {
  result: ExtractionResult | null;
  markdownDraft: string;
  isLoading: boolean;
  onMarkdownChange: (nextMarkdown: string) => void;
}

function EngineIcon({ engineLabel }: { engineLabel: EngineLabel }) {
  switch (engineLabel) {
    case 'Crawl4AI Web':
      return <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'Marker PDF/OCR':
      return <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'yt-dlp Captions':
      return <Captions className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'yt-dlp + Faster-Whisper':
      return <Mic className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function SplitPreviewWorkspace({
  result,
  markdownDraft,
  isLoading,
  onMarkdownChange,
}: SplitPreviewWorkspaceProps) {
  const [copied, setCopied] = useState(false);

  const lineCount = markdownDraft ? markdownDraft.split('\n').length : 0;
  const wordCount = markdownDraft.trim() ? markdownDraft.trim().split(/\s+/).length : 0;
  const imageCount = result?.images.length ?? 0;

  const handleCopy = async () => {
    if (!markdownDraft) return;
    try {
      await navigator.clipboard.writeText(markdownDraft);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback for restricted iframe clipboard permissions
      try {
        const textarea = document.createElement('textarea');
        textarea.value = markdownDraft;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        textarea.remove();
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      } catch {
        // Ignore if copy is blocked completely
      }
    }
  };

  return (
    <section
      aria-label="Split Markdown Workspace"
      className="mx-auto w-full max-w-[1440px] px-6 pb-8 space-y-3"
    >
      {result && !isLoading && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span
              data-testid="engine-status-badge"
              className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 font-medium text-blue-700"
            >
              <EngineIcon engineLabel={result.engineLabel} />
              <span>{result.engineLabel}</span>
            </span>

            <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700 tabular-nums">
              {imageCount} {imageCount === 1 ? 'image' : 'images'} extracted
            </span>
          </div>

          <span className="truncate max-w-md text-xs text-slate-500">
            {result.documentTitle}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-stretch">
        {/* Left Pane: Rendered Markdown Preview */}
        <div className="flex min-h-[520px] flex-col rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Eye className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />
              <span>Rendered Preview</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
              <span>document.md</span>
              <span aria-hidden="true">·</span>
              <span>
                {imageCount} {imageCount === 1 ? 'image' : 'images'}
              </span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-6">
            {isLoading ? (
              <div className="space-y-4 animate-pulse" aria-busy="true">
                <div className="h-7 w-2/3 rounded bg-slate-100" />
                <div className="h-4 w-full rounded bg-slate-100" />
                <div className="h-4 w-5/6 rounded bg-slate-100" />
                <div className="h-28 w-full rounded-lg bg-slate-100" />
                <div className="h-4 w-3/4 rounded bg-slate-100" />
              </div>
            ) : markdownDraft ? (
              <MarkdownPreviewPane
                markdown={markdownDraft}
                images={result?.images ?? []}
                isScaffoldResponse={result?.isScaffoldResponse ?? false}
              />
            ) : (
              <div className="flex h-full min-h-[380px] flex-col items-center justify-center text-center px-6">
                <p className="font-serif text-xl font-semibold text-slate-900">
                  Clean Markdown output appears here
                </p>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-500">
                  Paste any article or social video URL, or drop a PDF or scanned document above.
                  The Smart Input Router selects the matching adapter and formats headings, tables,
                  lists, and sequential image links.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Right Pane: Raw Markdown */}
        <div className="flex min-h-[520px] flex-col rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FileCode2 className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />
              <span>Raw Markdown</span>
            </div>

            <div className="flex items-center gap-4">
              <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                <span>{lineCount} lines</span>
                <span aria-hidden="true">·</span>
                <span>{wordCount} words</span>
              </div>

              <button
                type="button"
                onClick={handleCopy}
                disabled={!markdownDraft}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 whitespace-nowrap shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Copy Markdown</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-1 overflow-hidden">
            {isLoading ? (
              <div className="w-full p-6 space-y-3 animate-pulse">
                <div className="h-4 w-1/2 rounded bg-slate-100" />
                <div className="h-4 w-4/5 rounded bg-slate-100" />
                <div className="h-4 w-2/3 rounded bg-slate-100" />
                <div className="h-4 w-3/4 rounded bg-slate-100" />
              </div>
            ) : (
              <textarea
                value={markdownDraft}
                onChange={(e) => onMarkdownChange(e.target.value)}
                readOnly={!result && !markdownDraft}
                spellCheck={false}
                aria-label="Raw Markdown source"
                placeholder="# document.md&#10;&#10;Raw Markdown and relative image links (![img_001](images/img_001.png)) will appear here."
                className="h-full min-h-[450px] w-full resize-none bg-slate-50/40 p-5 font-mono text-[13px] leading-relaxed text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none"
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
