import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ListChecks, Eye, FileDown } from 'lucide-react';
import Header from './components/Header';
import ScannerPanel from './components/ScannerPanel';
import ArticleList from './components/ArticleList';
import PdfPreviewModal from './components/PdfPreviewModal';
import {
  classifyPostalCode,
  normalizeBarcodeValue,
  SAMPLE_POSTAL_ARTICLES,
} from './utils/postal';
import { playScanSound, triggerScanHaptic } from './utils/sound';

const STORAGE_KEY = 'postscan_articles_v1';

function createArticleRecord(rawCode, overrides = {}) {
  const info = classifyPostalCode(rawCode);
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    code: info.code,
    service: overrides.service || info.service,
    label: overrides.label || info.defaultLabel,
    notes: overrides.notes || '',
    isS10: info.isS10,
    s10Valid: info.s10Valid,
    source: overrides.source || 'manual',
    scannedAt: new Date().toISOString(),
  };
}

export default function App() {
  const [articles, setArticles] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const [barcodeFormat, setBarcodeFormat] = useState('AUTO');
  const [pdfLayout, setPdfLayout] = useState('side-by-side');
  const [manifestTitle, setManifestTitle] = useState('Postal Articles Dispatch Manifest');
  const [manifestRef, setManifestRef] = useState('');
  const [lastFeedback, setLastFeedback] = useState(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [scannerTab, setScannerTab] = useState('manual');
  const [cameraLaunchKey, setCameraLaunchKey] = useState(0);

  const articlesRef = useRef(articles);
  articlesRef.current = articles;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(articles));
    } catch {
      // Ignore storage quota errors
    }
  }, [articles]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const showFeedback = useCallback((type, message) => {
    setLastFeedback({ type, message, at: Date.now() });
  }, []);

  const handleScanCode = useCallback(
    (rawCode, meta = {}) => {
      const cleaned = normalizeBarcodeValue(rawCode);
      if (!cleaned) return false;

      const normalizedCheck = classifyPostalCode(cleaned).code;
      const existing = articlesRef.current;

      if (!allowDuplicates && existing.some((item) => item.code === normalizedCheck)) {
        if (soundEnabled) playScanSound('duplicate');
        triggerScanHaptic('duplicate');
        showFeedback('duplicate', `Duplicate skipped: ${normalizedCheck}`);
        return false;
      }

      const newRecord = createArticleRecord(cleaned, meta);
      const next = [newRecord, ...existing];
      articlesRef.current = next;
      setArticles(next);

      if (soundEnabled) playScanSound('success');
      triggerScanHaptic('success');
      showFeedback('success', `Scanned ${normalizedCheck}`);
      return true;
    },
    [allowDuplicates, soundEnabled, showFeedback],
  );

  // Global USB keyboard-wedge barcode scanner listener when focus isn't inside an input
  useEffect(() => {
    let buffer = '';
    let lastKeyTime = 0;

    const handleGlobalKeyDown = (event) => {
      const target = event.target;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        buffer = '';
        return;
      }

      if (event.ctrlKey || event.altKey || event.metaKey) return;

      const now = Date.now();
      if (now - lastKeyTime > 90) {
        buffer = '';
      }
      lastKeyTime = now;

      if (event.key === 'Enter') {
        if (buffer.length >= 4) {
          event.preventDefault();
          const scanned = buffer;
          buffer = '';
          handleScanCode(scanned, { source: 'usb-wedge' });
        } else {
          buffer = '';
        }
        return;
      }

      if (event.key.length === 1) {
        buffer += event.key;
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [handleScanCode]);

  const handleBulkAdd = useCallback(
    (codes) => {
      const existing = articlesRef.current;
      const existingCodes = new Set(existing.map((a) => a.code));
      const nextItems = [];
      let addedCount = 0;
      let skippedCount = 0;

      for (const raw of codes) {
        const info = classifyPostalCode(raw);
        if (!info.code) continue;
        if (
          !allowDuplicates &&
          (existingCodes.has(info.code) || nextItems.some((n) => n.code === info.code))
        ) {
          skippedCount += 1;
          continue;
        }
        nextItems.push(createArticleRecord(raw, { source: 'bulk' }));
        addedCount += 1;
      }

      if (addedCount > 0) {
        const next = [...nextItems.reverse(), ...existing];
        articlesRef.current = next;
        setArticles(next);
        if (soundEnabled) playScanSound('success');
        triggerScanHaptic('success');
      }

      showFeedback(
        addedCount > 0 ? 'success' : 'duplicate',
        `Imported ${addedCount} ${addedCount === 1 ? 'article' : 'articles'}${
          skippedCount > 0 ? ` (${skippedCount} duplicates skipped)` : ''
        }`,
      );
    },
    [allowDuplicates, soundEnabled, showFeedback],
  );

  const handleLoadSamples = useCallback(() => {
    const existing = articlesRef.current;
    const existingCodes = new Set(existing.map((a) => a.code));
    const newSamples = SAMPLE_POSTAL_ARTICLES.filter(
      (s) => allowDuplicates || !existingCodes.has(s.code),
    ).map((s) =>
      createArticleRecord(s.code, {
        label: s.label,
        notes: s.notes,
        source: 'sample',
      }),
    );

    if (newSamples.length > 0) {
      const next = [...newSamples, ...existing];
      articlesRef.current = next;
      setArticles(next);
      if (soundEnabled) playScanSound('success');
      triggerScanHaptic('success');
    }

    showFeedback(
      newSamples.length > 0 ? 'success' : 'duplicate',
      newSamples.length > 0
        ? `Loaded ${newSamples.length} sample postal articles`
        : 'Sample postal articles are already in your list',
    );
  }, [allowDuplicates, soundEnabled, showFeedback]);

  const handleUpdateArticle = useCallback((id, updates) => {
    setArticles((prev) => {
      const next = prev.map((item) => (item.id === id ? { ...item, ...updates } : item));
      articlesRef.current = next;
      return next;
    });
  }, []);

  const handleRemoveArticle = useCallback((id) => {
    setArticles((prev) => {
      const next = prev.filter((item) => item.id !== id);
      articlesRef.current = next;
      return next;
    });
  }, []);

  const handleMoveArticle = useCallback((index, delta) => {
    setArticles((prev) => {
      const targetIndex = index + delta;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(targetIndex, 0, moved);
      articlesRef.current = copy;
      return copy;
    });
  }, []);

  const handleClearAll = useCallback(() => {
    articlesRef.current = [];
    setArticles([]);
    setLastFeedback(null);
  }, []);

  const getPdfOptions = () => ({
    title: manifestTitle.trim() || 'Postal Articles Dispatch Manifest',
    reference: manifestRef.trim(),
    barcodeFormat,
    layout: pdfLayout,
    pageSize: 'a4',
  });

  const handleGeneratePdf = async () => {
    if (articles.length === 0) return;
    setIsGeneratingPdf(true);
    try {
      const { downloadArticlesPdf } = await import('./utils/pdfGenerator');
      downloadArticlesPdf(articles, getPdfOptions());
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handlePreviewPdf = async () => {
    if (articles.length === 0) return;
    setIsGeneratingPdf(true);
    try {
      const { createArticlesPdfPreviewUrl } = await import('./utils/pdfGenerator');
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const url = createArticlesPdfPreviewUrl(articles, getPdfOptions());
      setPreviewUrl(url);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const canNativeSharePdf =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleSharePdf = async () => {
    if (articles.length === 0 || !canNativeSharePdf) return;
    setIsGeneratingPdf(true);
    try {
      const { createArticlesPdfBlob, getArticlesPdfFilename } = await import('./utils/pdfGenerator');
      const opts = getPdfOptions();
      const blob = createArticlesPdfBlob(articles, opts);
      const file = new File([blob], getArticlesPdfFilename(opts), {
        type: 'application/pdf',
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: opts.title,
        });
      } else {
        await handleGeneratePdf();
      }
    } catch {
      // User cancelled share sheet or browser rejected file share
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleExportCsv = () => {
    if (articles.length === 0) return;
    const escape = (val) => `"${String(val || '').replace(/"/g, '""')}"`;
    const rows = [
      ['Sl. No.', 'Tracking Code', 'Service', 'Article Description', 'Notes', 'Scanned At'].join(','),
      ...articles.map((a, idx) =>
        [
          idx + 1,
          escape(a.code),
          escape(a.service),
          escape(a.label),
          escape(a.notes),
          escape(a.scannedAt),
        ].join(','),
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `postal-articles-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const scrollToSection = (id) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <Header
        articleCount={articles.length}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((v) => !v)}
        allowDuplicates={allowDuplicates}
        onToggleDuplicates={() => setAllowDuplicates((v) => !v)}
        onGeneratePdf={handleGeneratePdf}
        onPreviewPdf={handlePreviewPdf}
        onExportCsv={handleExportCsv}
        isGeneratingPdf={isGeneratingPdf}
      />

      <main className="mx-auto grid max-w-7xl grid-cols-1 items-start gap-4 px-3.5 pt-4 pb-24 sm:gap-5 sm:px-6 sm:py-5 lg:grid-cols-12">
        <div className="lg:sticky lg:top-20 lg:col-span-5 xl:col-span-4">
          <ScannerPanel
            onScanCode={handleScanCode}
            onBulkAdd={handleBulkAdd}
            onLoadSamples={handleLoadSamples}
            lastFeedback={lastFeedback}
            articleCount={articles.length}
            latestArticle={articles[0] || null}
            activeTab={scannerTab}
            onTabChange={setScannerTab}
            cameraLaunchKey={cameraLaunchKey}
          />
        </div>

        <div className="lg:col-span-7 xl:col-span-8">
          <ArticleList
            articles={articles}
            barcodeFormat={barcodeFormat}
            onBarcodeFormatChange={setBarcodeFormat}
            pdfLayout={pdfLayout}
            onPdfLayoutChange={setPdfLayout}
            manifestTitle={manifestTitle}
            onManifestTitleChange={setManifestTitle}
            manifestRef={manifestRef}
            onManifestRefChange={setManifestRef}
            onUpdateArticle={handleUpdateArticle}
            onRemoveArticle={handleRemoveArticle}
            onMoveArticle={handleMoveArticle}
            onClearAll={handleClearAll}
            onLoadSamples={handleLoadSamples}
            onGeneratePdf={handleGeneratePdf}
            onPreviewPdf={handlePreviewPdf}
            isGeneratingPdf={isGeneratingPdf}
          />
        </div>
      </main>

      {/* Mobile Sticky Bottom Action Bar */}
      <nav
        aria-label="Mobile quick actions"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(15,23,42,0.08)] backdrop-blur-md sm:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={() => {
              setScannerTab('camera');
              setCameraLaunchKey((k) => k + 1);
              scrollToSection('scanner-panel');
            }}
            className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl bg-[#0f2942] px-2 py-1 text-[11px] font-semibold text-white active:scale-[0.98]"
          >
            <Camera className="h-4 w-4" />
            <span>Scan</span>
          </button>

          <button
            type="button"
            onClick={() => scrollToSection('article-list-panel')}
            className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 active:scale-[0.98]"
          >
            <ListChecks className="h-4 w-4" />
            <span>List ({articles.length})</span>
          </button>

          <button
            type="button"
            onClick={handlePreviewPdf}
            disabled={articles.length === 0 || isGeneratingPdf}
            className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 disabled:opacity-40 active:scale-[0.98]"
          >
            <Eye className="h-4 w-4" />
            <span>Preview</span>
          </button>

          <button
            type="button"
            onClick={handleGeneratePdf}
            disabled={articles.length === 0 || isGeneratingPdf}
            className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl bg-[#e11d48] px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-40 active:scale-[0.98]"
          >
            <FileDown className="h-4 w-4" />
            <span>PDF</span>
          </button>
        </div>
      </nav>

      <PdfPreviewModal
        previewUrl={previewUrl}
        articles={articles}
        manifestTitle={manifestTitle}
        manifestRef={manifestRef}
        barcodeFormat={barcodeFormat}
        pdfLayout={pdfLayout}
        onClose={() => {
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          setPreviewUrl('');
        }}
        onDownload={handleGeneratePdf}
        onShare={handleSharePdf}
        canShare={canNativeSharePdf}
      />
    </div>
  );
}
