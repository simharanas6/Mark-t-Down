import { FolderArchive, Layers } from 'lucide-react';
import type { AdapterDescriptor } from '../shared/types.ts';

interface AdapterArchitectureSectionProps {
  adapters: AdapterDescriptor[];
}

export function AdapterArchitectureSection({ adapters }: AdapterArchitectureSectionProps) {
  return (
    <section
      id="adapters"
      aria-label="Modular Adapter Architecture and Archive Specification"
      className="mx-auto w-full max-w-[1440px] px-6 pb-12 space-y-8"
    >
      <div className="border-t border-slate-200 pt-8">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-slate-600 shrink-0" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              Modular Backend Adapters
            </h2>
          </div>
          <p className="text-xs text-slate-500">
            Smart Input Router dispatches inputs to the active engine while enforcing a single output schema.
          </p>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {adapters.map((adapter) => (
            <div
              key={adapter.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4"
            >
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">{adapter.title}</h3>
                  <span
                    className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                      adapter.status === 'ready' ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {adapter.status === 'ready' ? 'Ready' : 'Awaiting repo'}
                  </span>
                </div>
                <p className="mt-1 font-mono text-xs text-slate-600">
                  {adapter.id} · {adapter.repositoryName}
                </p>
                <p className="mt-2.5 text-xs leading-relaxed text-slate-500">
                  {adapter.handles}
                </p>
              </div>
              {adapter.fallbackFor && (
                <p className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-500">
                  Standby fallback for <code className="font-mono">{adapter.fallbackFor}</code>
                </p>
              )}
            </div>
          ))}
        </div>
      </div>

      <div
        id="export-spec"
        className="rounded-xl border border-slate-200 bg-white p-5"
      >
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3">
            <FolderArchive className="mt-0.5 h-5 w-5 text-slate-700 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Unified ZIP &amp; Image Enumeration Contract
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Every adapter routes extracted assets through <code className="font-mono text-slate-700">image_enumerator</code> and{' '}
                <code className="font-mono text-slate-700">zip_packager</code> before export.
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 font-mono text-xs text-slate-700 shrink-0">
            <div>bundle.zip/</div>
            <div className="pl-3">├── document.md</div>
            <div className="pl-3">└── images/img_001.png, img_002.png, ...</div>
          </div>
        </div>
      </div>
    </section>
  );
}
