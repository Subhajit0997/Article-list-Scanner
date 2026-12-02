import { useState } from 'react';
import {
  Search,
  Trash2,
  ArrowUp,
  ArrowDown,
  Pencil,
  Check,
  X,
  Copy,
  FileDown,
  Eye,
  Inbox,
  Sparkles,
} from 'lucide-react';
import BarcodeSvg from './BarcodeSvg';
import { BARCODE_FORMAT_OPTIONS } from '../utils/barcode';

export default function ArticleList({
  articles,
  barcodeFormat,
  onBarcodeFormatChange,
  pdfLayout,
  onPdfLayoutChange,
  manifestTitle,
  onManifestTitleChange,
  manifestRef,
  onManifestRefChange,
  onUpdateArticle,
  onRemoveArticle,
  onMoveArticle,
  onClearAll,
  onLoadSamples,
  onGeneratePdf,
  onPreviewPdf,
  isGeneratingPdf,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState({ label: '', service: '', notes: '' });
  const [confirmClear, setConfirmClear] = useState(false);
  const [copiedId, setCopiedId] = useState(null);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredArticles = normalizedQuery
    ? articles.filter(
        (item) =>
          item.code.toLowerCase().includes(normalizedQuery) ||
          (item.label || '').toLowerCase().includes(normalizedQuery) ||
          (item.service || '').toLowerCase().includes(normalizedQuery) ||
          (item.notes || '').toLowerCase().includes(normalizedQuery),
      )
    : articles;

  const startEditing = (article) => {
    setEditingId(article.id);
    setEditDraft({
      label: article.label || '',
      service: article.service || '',
      notes: article.notes || '',
    });
  };

  const saveEdit = (id) => {
    onUpdateArticle(id, {
      label: editDraft.label.trim() || 'Postal Article',
      service: editDraft.service.trim() || 'Postal Article',
      notes: editDraft.notes.trim(),
    });
    setEditingId(null);
  };

  const handleCopy = async (id, code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1400);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
      {/* Manifest Header Settings */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3 sm:grid-cols-2 lg:grid-cols-[1.45fr_0.85fr_1fr_1.05fr]">
        <div>
          <label
            htmlFor="manifest-title"
            className="mb-1 block text-[11px] font-semibold tracking-wide text-slate-500 uppercase"
          >
            PDF Title
          </label>
          <input
            id="manifest-title"
            type="text"
            value={manifestTitle}
            onChange={(e) => onManifestTitleChange(e.target.value)}
            placeholder="Postal Articles Dispatch Manifest"
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#0f2942] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="manifest-ref"
            className="mb-1 block text-[11px] font-semibold tracking-wide text-slate-500 uppercase"
          >
            Dispatch / Bag Ref
          </label>
          <input
            id="manifest-ref"
            type="text"
            value={manifestRef}
            onChange={(e) => onManifestRefChange(e.target.value)}
            placeholder="e.g. BAG-402"
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#0f2942] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="barcode-format"
            className="mb-1 block text-[11px] font-semibold tracking-wide text-slate-500 uppercase"
          >
            Barcode Symbology
          </label>
          <select
            id="barcode-format"
            value={barcodeFormat}
            onChange={(e) => onBarcodeFormatChange(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#0f2942] focus:outline-none"
          >
            {BARCODE_FORMAT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="pdf-layout"
            className="mb-1 block text-[11px] font-semibold tracking-wide text-slate-500 uppercase"
          >
            PDF Side-by-Side Layout
          </label>
          <select
            id="pdf-layout"
            value={pdfLayout}
            onChange={(e) => onPdfLayoutChange(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#0f2942] focus:outline-none"
          >
            <option value="side-by-side">1-Col Side-by-Side</option>
            <option value="compact-grid">2-Col Compact Cards</option>
          </select>
        </div>
      </div>

      {/* List Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative min-w-[210px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter scanned articles by tracking ID, label, or note..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0f2942] focus:bg-white focus:outline-none"
          />
        </div>

        {articles.length > 0 && (
          <div className="flex items-center gap-2">
            {confirmClear ? (
              <div className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5">
                <span className="text-xs font-semibold text-rose-800">Clear all?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                  }}
                  className="rounded bg-rose-600 px-2 py-0.5 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded border border-rose-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  No
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear List</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Column Legend matching PDF Side-by-Side Structure */}
      {articles.length > 0 && (
        <div className="hidden items-center justify-between rounded-lg bg-slate-100 px-3.5 py-2 text-[11px] font-bold tracking-wider text-slate-600 uppercase sm:flex">
          <span>Article Details &amp; Tracking ID</span>
          <span className="w-[240px] text-center">Side-by-Side Barcode</span>
        </div>
      )}

      {/* Empty State */}
      {articles.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-6 py-12 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-slate-400 shadow-xs">
            <Inbox className="h-6 w-6" />
          </div>
          <h3 className="text-sm font-bold text-slate-800">No postal articles scanned yet</h3>
          <p className="mt-1 max-w-md text-xs text-slate-500">
            Scan a barcode with your camera, USB barcode scanner, image upload, or type a tracking
            number on the left. Each scanned article appears here alongside its barcode ready for PDF
            export.
          </p>
          <button
            type="button"
            onClick={onLoadSamples}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
            <span>Load 5 Sample Postal Articles</span>
          </button>
        </div>
      ) : filteredArticles.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-8 text-center text-xs text-slate-500">
          No articles match <span className="font-semibold text-slate-700">“{searchQuery}”</span>.
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {filteredArticles.map((article) => {
            const actualIndex = articles.findIndex((a) => a.id === article.id);
            const isEditing = editingId === article.id;

            return (
              <article
                key={article.id}
                className="group flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 transition hover:border-slate-300 hover:shadow-xs sm:flex-row sm:items-center sm:gap-4"
              >
                {/* Left Side: Article Details */}
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span className="mt-0.5 inline-flex h-6 min-w-7 shrink-0 items-center justify-center rounded-md bg-[#0f2942] px-1.5 text-xs font-bold text-white tabular-nums">
                    {String(actualIndex + 1).padStart(2, '0')}
                  </span>

                  <div className="min-w-0 flex-1">
                    {/* Tracking ID & Badges */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-mono text-sm font-bold tracking-tight text-slate-900">
                        {article.code}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleCopy(article.id, article.code)}
                        title="Copy tracking ID"
                        className="rounded p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                      >
                        {copiedId === article.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        {article.service || 'Postal Article'}
                      </span>

                      {article.isS10 && (
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            article.s10Valid
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {article.s10Valid ? 'S10 Valid' : 'S10 Check'}
                        </span>
                      )}
                    </div>

                    {/* Editable Description & Notes */}
                    {isEditing ? (
                      <div className="mt-2 flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            type="text"
                            value={editDraft.label}
                            onChange={(e) =>
                              setEditDraft((prev) => ({ ...prev, label: e.target.value }))
                            }
                            placeholder="Article description"
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-[#0f2942] focus:outline-none"
                          />
                          <input
                            type="text"
                            value={editDraft.service}
                            onChange={(e) =>
                              setEditDraft((prev) => ({ ...prev, service: e.target.value }))
                            }
                            placeholder="Service type"
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-[#0f2942] focus:outline-none"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={editDraft.notes}
                            onChange={(e) =>
                              setEditDraft((prev) => ({ ...prev, notes: e.target.value }))
                            }
                            placeholder="Notes / destination / weight"
                            className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-[#0f2942] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => saveEdit(article.id)}
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="inline-flex items-center rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-1 flex flex-col gap-0.5">
                        <p className="truncate text-xs font-medium text-slate-700">
                          {article.label || 'Postal Article'}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                          {article.notes && (
                            <span className="font-medium text-slate-600">{article.notes}</span>
                          )}
                          {article.notes && <span>•</span>}
                          <span>
                            Scanned{' '}
                            {new Date(article.scannedAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Row Controls */}
                    {!isEditing && (
                      <div className="mt-2 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEditing(article)}
                          title="Edit article details"
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-50"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onMoveArticle(actualIndex, -1)}
                          disabled={actualIndex === 0 || Boolean(normalizedQuery)}
                          title="Move up"
                          className="rounded-md border border-slate-200 p-1 text-slate-500 transition hover:bg-slate-50 disabled:opacity-35"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onMoveArticle(actualIndex, 1)}
                          disabled={
                            actualIndex === articles.length - 1 || Boolean(normalizedQuery)
                          }
                          title="Move down"
                          className="rounded-md border border-slate-200 p-1 text-slate-500 transition hover:bg-slate-50 disabled:opacity-35"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveArticle(article.id)}
                          title="Remove article"
                          className="ml-1 rounded-md border border-slate-200 p-1 text-slate-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Side: Side-by-Side Live Barcode */}
                <div className="flex shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-2.5 py-2 sm:w-[240px]">
                  <BarcodeSvg value={article.code} format={barcodeFormat} height={42} barWidth={1.55} />
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Bottom PDF Action Footer */}
      {articles.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
          <p className="text-xs text-slate-500">
            Ready to export{' '}
            <span className="font-semibold text-slate-800">{articles.length}</span>{' '}
            {articles.length === 1 ? 'article' : 'articles'} and barcodes side by side.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onPreviewPdf}
              disabled={isGeneratingPdf}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <Eye className="h-4 w-4" />
              <span>Preview Side-by-Side PDF</span>
            </button>
            <button
              type="button"
              onClick={onGeneratePdf}
              disabled={isGeneratingPdf}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#e11d48] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#be123c] disabled:opacity-50"
            >
              <FileDown className="h-4 w-4" />
              <span>{isGeneratingPdf ? 'Generating PDF...' : 'Generate PDF'}</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
