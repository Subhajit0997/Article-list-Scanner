import {
  FileDown,
  Eye,
  Volume2,
  VolumeX,
  ShieldCheck,
  ShieldAlert,
  PackageCheck,
  FileSpreadsheet,
} from 'lucide-react';

export default function Header({
  articleCount,
  soundEnabled,
  onToggleSound,
  allowDuplicates,
  onToggleDuplicates,
  onGeneratePdf,
  onPreviewPdf,
  onExportCsv,
  isGeneratingPdf,
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0f2942] text-white shadow-sm">
            <PackageCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                PostScan Manifest
              </h1>
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                {articleCount} {articleCount === 1 ? 'article' : 'articles'}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Postal Barcode Scanner &amp; Side-by-Side PDF Generator
            </p>
          </div>
        </div>

        {/* Utility Toggles & Primary PDF Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleSound}
            title={soundEnabled ? 'Mute scan beep' : 'Enable scan beep'}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              soundEnabled
                ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                : 'border-slate-200 bg-white text-slate-400 hover:text-slate-600'
            }`}
          >
            {soundEnabled ? <Volume2 className="h-3.5 w-3.5 text-emerald-600" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{soundEnabled ? 'Beep On' : 'Muted'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleDuplicates}
            title={
              allowDuplicates
                ? 'Duplicate scans are currently allowed'
                : 'Duplicate scans are blocked automatically'
            }
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              allowDuplicates
                ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            }`}
          >
            {allowDuplicates ? (
              <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            )}
            <span className="hidden md:inline">
              {allowDuplicates ? 'Duplicates Allowed' : 'Skip Duplicates'}
            </span>
          </button>

          {articleCount > 0 && (
            <button
              type="button"
              onClick={onExportCsv}
              title="Export scanned article list as CSV"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-slate-500" />
              <span className="hidden lg:inline">CSV</span>
            </button>
          )}

          <button
            type="button"
            onClick={onPreviewPdf}
            disabled={articleCount === 0 || isGeneratingPdf}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm"
          >
            <Eye className="h-4 w-4 text-slate-600" />
            <span>Preview PDF</span>
          </button>

          <button
            type="button"
            onClick={onGeneratePdf}
            disabled={articleCount === 0 || isGeneratingPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#e11d48] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#be123c] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm"
          >
            <FileDown className="h-4 w-4" />
            <span>{isGeneratingPdf ? 'Generating...' : 'Generate PDF'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
