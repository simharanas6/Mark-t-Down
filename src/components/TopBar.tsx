import { Download, FileDown } from 'lucide-react';

interface TopBarProps {
  canDownload: boolean;
  isExporting: boolean;
  onDownloadZip: () => void;
  onDownloadMarkdown: () => void;
}

export function TopBar({
  canDownload,
  isExporting,
  onDownloadZip,
  onDownloadMarkdown,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-6 py-3.5">
        <a
          href="#workbench"
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-sm"
        >
          Mark&apos;t Down
        </a>

        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
        >
          <a
            href="#workbench"
            className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Workbench
          </a>
          <a
            href="#adapters"
            className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Adapters
          </a>
          <a
            href="#export-spec"
            className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Export Spec
          </a>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onDownloadMarkdown}
            disabled={!canDownload}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
          >
            <FileDown className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Download .MD Only</span>
          </button>

          <button
            type="button"
            onClick={onDownloadZip}
            disabled={!canDownload || isExporting}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isExporting ? 'Packaging...' : 'Download .ZIP Bundle'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
