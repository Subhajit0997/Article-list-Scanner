import { useEffect, useState } from 'react';
import { X, FileDown, ExternalLink, Share2, FileText, LayoutList } from 'lucide-react';
import BarcodeSvg from './BarcodeSvg';

export default function PdfPreviewModal({
  previewUrl,
  articles = [],
  manifestTitle = 'Postal Articles Dispatch Manifest',
  manifestRef = '',
  barcodeFormat = 'AUTO',
  pdfLayout = 'side-by-side',
  onClose,
  onDownload,
  onShare,
  canShare = false,
}) {
  const [viewMode, setViewMode] = useState('auto'); // 'auto' | 'sheet' | 'iframe'
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );

  useEffect(() => {
    const onResize = () => setIsMobileViewport(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!previewUrl) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewUrl, onClose]);

  if (!previewUrl) return null;

  const effectiveMode =
    viewMode === 'auto' ? (isMobileViewport ? 'sheet' : 'iframe') : viewMode;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-0 backdrop-blur-xs sm:p-4 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="PDF Preview"
    >
      <div className="flex h-dvh w-full max-w-5xl flex-col overflow-hidden bg-white shadow-2xl sm:h-[88vh] sm:rounded-2xl sm:border sm:border-slate-200">
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3.5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 sm:px-5 sm:py-3">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-bold text-slate-900">
              PDF Preview ({articles.length}{' '}
              {articles.length === 1 ? 'article' : 'articles'})
            </h3>
            <p className="hidden text-xs text-slate-500 sm:block">
              Verify article IDs and barcodes before downloading or printing
            </p>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Switch between Sheet preview (works everywhere on mobile) and raw PDF iframe */}
            <button
              type="button"
              onClick={() =>
                setViewMode(effectiveMode === 'sheet' ? 'iframe' : 'sheet')
              }
              title={
                effectiveMode === 'sheet'
                  ? 'Switch to browser PDF viewer'
                  : 'Switch to mobile sheet preview'
              }
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {effectiveMode === 'sheet' ? (
                <>
                  <FileText className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">PDF View</span>
                </>
              ) : (
                <>
                  <LayoutList className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sheet View</span>
                </>
              )}
            </button>

            {canShare && onShare && (
              <button
                type="button"
                onClick={onShare}
                aria-label="Share PDF"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Share</span>
              </button>
            )}

            <a
              href={previewUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="Open PDF in new tab"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Open</span>
            </a>

            <button
              type="button"
              onClick={onDownload}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#e11d48] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#be123c]"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>Download</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Preview Body */}
        <div className="min-h-0 flex-1 overflow-y-auto bg-slate-100 p-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4">
          {effectiveMode === 'iframe' ? (
            <iframe
              title="Postal Articles PDF Preview"
              src={previewUrl}
              className="h-full min-h-[420px] w-full rounded-xl border border-slate-200 bg-white"
            />
          ) : (
            <div className="mx-auto max-w-3xl overflow-hidden rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
              {/* Manifest Banner mirroring PDF */}
              <div className="relative flex flex-wrap items-center justify-between gap-2 overflow-hidden rounded-lg bg-[#0f2942] px-4 py-3 text-white">
                <span className="absolute inset-y-0 left-0 w-1.5 bg-[#e11d48]" />
                <div className="min-w-0 pl-1.5">
                  <h4 className="truncate text-sm font-bold sm:text-base">
                    {manifestTitle || 'Postal Articles Dispatch Manifest'}
                  </h4>
                  <p className="text-[11px] text-slate-300">
                    {manifestRef ? `Ref: ${manifestRef} • ` : ''}
                    Side-by-Side A4 Manifest Preview
                  </p>
                </div>
                <span className="rounded bg-[#1e3a5f] px-2.5 py-1 text-[11px] font-bold tracking-wide uppercase">
                  {articles.length} {articles.length === 1 ? 'Article' : 'Articles'}
                </span>
              </div>

              {/* Rows / Compact Cards mirroring PDF layout */}
              <div
                className={
                  pdfLayout === 'compact-grid'
                    ? 'mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2'
                    : 'mt-3 flex flex-col gap-2.5'
                }
              >
                {articles.map((article, idx) => (
                  <div
                    key={article.id}
                    className={`flex flex-col justify-between gap-2.5 rounded-lg border border-slate-200 p-2.5 sm:flex-row sm:items-center ${
                      idx % 2 === 1 && pdfLayout !== 'compact-grid' ? 'bg-slate-50/70' : 'bg-white'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <span className="inline-flex h-6 min-w-7 shrink-0 items-center justify-center rounded bg-[#0f2942] px-1.5 text-[11px] font-bold text-white tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="break-all font-mono text-xs font-bold text-slate-900 sm:text-sm">
                          {article.code}
                        </p>
                        <p className="truncate text-xs font-semibold text-slate-700">
                          {article.label || 'Postal Article'}
                        </p>
                        <p className="truncate text-[10px] text-slate-500">
                          {[article.service, article.notes].filter(Boolean).join(' • ')}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center justify-center overflow-hidden rounded border border-slate-200 bg-white px-2 py-1 sm:w-[210px]">
                      <BarcodeSvg
                        value={article.code}
                        format={barcodeFormat}
                        height={38}
                        barWidth={1.45}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
