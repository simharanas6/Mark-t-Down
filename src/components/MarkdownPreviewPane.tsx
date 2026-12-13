import { useEffect, useMemo } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Image as ImageIcon } from 'lucide-react';
import type { EnumeratedImage } from '../shared/types.ts';

interface MarkdownPreviewPaneProps {
  markdown: string;
  images: EnumeratedImage[];
  isScaffoldResponse?: boolean;
}

function isSafeImageSrc(src: string): boolean {
  return (
    src.startsWith('images/') ||
    src.startsWith('blob:') ||
    src.startsWith('data:image/png;base64,') ||
    src.startsWith('https://') ||
    src.startsWith('http://')
  );
}

function createTemporaryImageUrl(base64Png: string): { url: string; isObjectUrl: boolean } {
  try {
    const binary = atob(base64Png);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: 'image/png' });
    return { url: URL.createObjectURL(blob), isObjectUrl: true };
  } catch {
    return { url: `data:image/png;base64,${base64Png}`, isObjectUrl: false };
  }
}

export function MarkdownPreviewPane({
  markdown,
  images,
  isScaffoldResponse = false,
}: MarkdownPreviewPaneProps) {
  const imageEntries = useMemo(() => {
    const map = new Map<string, { image: EnumeratedImage; previewUrl: string }>();
    const createdObjectUrls: string[] = [];

    for (const img of images) {
      const { url, isObjectUrl } = createTemporaryImageUrl(img.base64Png);
      if (isObjectUrl) {
        createdObjectUrls.push(url);
      }
      map.set(img.relativePath, { image: img, previewUrl: url });
    }

    return { map, createdObjectUrls };
  }, [images]);

  useEffect(() => {
    return () => {
      for (const objectUrl of imageEntries.createdObjectUrls) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [imageEntries]);

  return (
    <div className="prose-editorial max-w-none text-slate-800">
      <Markdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => {
          if (url.startsWith('images/')) return url;
          if (url.startsWith('blob:')) return url;
          if (/^https?:\/\//i.test(url)) return url;
          return '';
        }}
        components={{
          h1: ({ children }) => (
            <h1 className="font-serif text-2xl font-semibold tracking-tight text-slate-900 mt-1 mb-4 pb-2 border-b border-slate-200">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="font-serif text-xl font-semibold tracking-tight text-slate-900 mt-6 mb-3">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="font-serif text-lg font-semibold text-slate-900 mt-5 mb-2">
              {children}
            </h3>
          ),
          p: ({ children }) => (
            <p className="font-serif text-[15.5px] leading-relaxed text-slate-700 mb-3.5">
              {children}
            </p>
          ),
          ul: ({ children }) => (
            <ul className="list-disc pl-5 space-y-1.5 text-[15px] text-slate-700 mb-4 font-serif">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 space-y-1.5 text-[15px] text-slate-700 mb-4 font-serif tabular-nums">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="my-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 italic">
              {children}
            </blockquote>
          ),
          code: ({ children, className }) => {
            const isBlock = Boolean(className);
            if (isBlock) {
              return (
                <code className="block overflow-x-auto rounded-lg border border-slate-200 bg-slate-900 p-3.5 font-mono text-xs text-slate-100 leading-relaxed">
                  {children}
                </code>
              );
            }
            return (
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[12.5px] text-slate-800">
                {children}
              </code>
            );
          },
          pre: ({ children }) => <pre className="my-4">{children}</pre>,
          table: ({ children }) => (
            <div className="my-4 overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full border-collapse text-left text-sm">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
              {children}
            </thead>
          ),
          th: ({ children }) => <th className="px-3.5 py-2.5">{children}</th>,
          td: ({ children }) => (
            <td className="border-t border-slate-100 px-3.5 py-2.5 text-slate-700 tabular-nums">
              {children}
            </td>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-600 underline underline-offset-2 hover:text-blue-700"
            >
              {children}
            </a>
          ),
          img: ({ src = '', alt = '' }) => {
            const matchedEntry = imageEntries.map.get(src);
            const matched = matchedEntry?.image;
            const resolvedSrc = matchedEntry?.previewUrl ?? src;

            if (!matched || isScaffoldResponse || !isSafeImageSrc(src)) {
              return (
                <figure className="my-4 flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500">
                      <ImageIcon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs font-medium text-slate-800">
                        {src || 'images/img_001.png'}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {matched?.sourceLabel ?? (alt || 'Enumerated image slot')}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-xs text-slate-500 shrink-0">
                    {alt || 'img'}
                  </span>
                </figure>
              );
            }

            return (
              <figure className="my-4 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                <img
                  src={resolvedSrc}
                  alt={alt || matched.altText}
                  referrerPolicy="no-referrer"
                  className="max-h-80 w-full object-contain bg-white"
                />
                <figcaption className="flex items-center justify-between gap-3 border-t border-slate-200 px-3.5 py-2 font-mono text-xs text-slate-500">
                  <span className="shrink-0">{matched.relativePath}</span>
                  {matched.sourceLabel && <span className="truncate">{matched.sourceLabel}</span>}
                </figcaption>
              </figure>
            );
          },
        }}
      >
        {markdown}
      </Markdown>
    </div>
  );
}
