import { useCallback, useEffect, useRef, useState } from 'react';
import Header from './components/Header';
import ScannerPanel from './components/ScannerPanel';
import ArticleList from './components/ArticleList';
import PdfPreviewModal from './components/PdfPreviewModal';
import {
  classifyPostalCode,
  normalizeBarcodeValue,
  SAMPLE_POSTAL_ARTICLES,
} from './utils/postal';
import { playScanSound } from './utils/sound';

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
        showFeedback('duplicate', `Duplicate skipped: ${normalizedCheck}`);
        return false;
      }

      const newRecord = createArticleRecord(cleaned, meta);
      const next = [newRecord, ...existing];
      articlesRef.current = next;
      setArticles(next);

      if (soundEnabled) playScanSound('success');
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

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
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

      <main className="mx-auto grid max-w-7xl grid-cols-1 items-start gap-5 px-4 py-5 sm:px-6 lg:grid-cols-12">
        <div className="lg:sticky lg:top-20 lg:col-span-5 xl:col-span-4">
          <ScannerPanel
            onScanCode={handleScanCode}
            onBulkAdd={handleBulkAdd}
            onLoadSamples={handleLoadSamples}
            lastFeedback={lastFeedback}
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

      <PdfPreviewModal
        previewUrl={previewUrl}
        articleCount={articles.length}
        onClose={() => {
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          setPreviewUrl('');
        }}
        onDownload={handleGeneratePdf}
      />
    </div>
  );
}
