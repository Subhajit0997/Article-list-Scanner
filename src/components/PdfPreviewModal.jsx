import { X, FileDown, ExternalLink } from 'lucide-react';

export default function PdfPreviewModal({
  previewUrl,
  articleCount,
  onClose,
  onDownload,
}) {
  if (!previewUrl) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="PDF Preview"
    >
      <div className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 sm:px-5">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Side-by-Side PDF Preview ({articleCount}{' '}
              {articleCount === 1 ? 'article' : 'articles'})
            </h3>
            <p className="text-xs text-slate-500">
              Verify article IDs and barcodes before downloading or printing
            </p>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={previewUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Open Tab</span>
            </a>
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#e11d48] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#be123c]"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>Download PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-slate-100 p-2 sm:p-3">
          <iframe
            title="Postal Articles PDF Preview"
            src={previewUrl}
            className="h-full w-full rounded-xl border border-slate-200 bg-white"
          />
        </div>
      </div>
    </div>
  );
}
