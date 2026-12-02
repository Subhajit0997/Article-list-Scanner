import { jsPDF } from 'jspdf';
import { renderBarcodeToPngDataUrl } from './barcode';

function formatTimestamp(isoString) {
  if (!isoString) return '';
  try {
    return new Date(isoString).toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(isoString);
  }
}

function drawPageHeader(doc, options, pageWidth, margin, isFirstPage) {
  const { title, reference, totalCount, generatedAt } = options;
  const contentWidth = pageWidth - margin * 2;

  if (isFirstPage) {
    // Deep postal navy banner
    doc.setFillColor(15, 41, 66);
    doc.roundedRect(margin, 11, contentWidth, 21, 2, 2, 'F');

    // Express crimson accent stripe on left edge
    doc.setFillColor(225, 29, 72);
    doc.rect(margin, 11, 2.5, 21, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(title || 'Postal Articles Barcode Manifest', margin + 6, 19);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    const subtitleParts = [`Generated: ${generatedAt}`];
    if (reference) subtitleParts.push(`Ref: ${reference}`);
    doc.text(subtitleParts.join('   •   '), margin + 6, 26.5);

    // Total count badge on right
    const badgeText = `${totalCount} ${totalCount === 1 ? 'ARTICLE' : 'ARTICLES'}`;
    doc.setFillColor(30, 58, 95);
    doc.roundedRect(pageWidth - margin - 34, 15.5, 30, 12, 1.5, 1.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(badgeText, pageWidth - margin - 19, 22.8, { align: 'center' });

    return 36;
  }

  // Compact continuation header on pages 2+
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, 10, contentWidth, 10, 'F');
  doc.setTextColor(15, 41, 66);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(title || 'Postal Articles Barcode Manifest', margin + 3, 16.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  const rightText = reference ? `Ref: ${reference}  •  ${totalCount} Articles` : `${totalCount} Articles`;
  doc.text(rightText, pageWidth - margin - 3, 16.5, { align: 'right' });

  return 23;
}

const SIDE_BY_SIDE_SPLIT_RATIO = 0.46;
const COMPACT_SPLIT_RATIO = 0.44;
const COMPACT_COL_GAP = 7;

function drawColumnHeader(doc, y, pageWidth, margin, layout) {
  const contentWidth = pageWidth - margin * 2;
  doc.setFillColor(226, 232, 240);
  doc.rect(margin, y, contentWidth, 7.5, 'F');

  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);

  if (layout === 'compact-grid') {
    const colWidth = (contentWidth - COMPACT_COL_GAP) / 2;
    doc.text('ARTICLE DETAILS', margin + 3, y + 5);
    doc.text('BARCODE', margin + colWidth * COMPACT_SPLIT_RATIO + 2, y + 5);
    doc.text('ARTICLE DETAILS', margin + colWidth + COMPACT_COL_GAP + 3, y + 5);
    doc.text(
      'BARCODE',
      margin + colWidth + COMPACT_COL_GAP + colWidth * COMPACT_SPLIT_RATIO + 2,
      y + 5,
    );
  } else {
    const splitX = margin + contentWidth * SIDE_BY_SIDE_SPLIT_RATIO;
    doc.text('#', margin + 3.5, y + 5);
    doc.text('POSTAL ARTICLE DETAILS & TRACKING ID', margin + 12, y + 5);
    doc.text('SCANNABLE BARCODE', splitX + 4, y + 5);
  }

  return y + 11;
}

function fitImageDimensions(pixelWidth, pixelHeight, maxW, maxH) {
  if (!pixelWidth || !pixelHeight) {
    return { w: maxW, h: maxH };
  }
  const ratio = pixelWidth / pixelHeight;
  let w = maxW;
  let h = w / ratio;
  if (h > maxH) {
    h = maxH;
    w = h * ratio;
  }
  return { w, h };
}

function drawSideBySideRow(doc, article, index, x, y, width, height, barcodeFormat, isStriped) {
  const splitX = x + width * SIDE_BY_SIDE_SPLIT_RATIO;

  // Row background & crisp frame
  doc.setFillColor(isStriped ? 248 : 255, isStriped ? 250 : 255, isStriped ? 252 : 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.28);
  doc.roundedRect(x, y, width, height, 1.8, 1.8, 'FD');

  // Vertical divider between Article Details (left) and Barcode (right)
  doc.setDrawColor(226, 232, 240);
  doc.line(splitX, y + 2.5, splitX, y + height - 2.5);

  // Serial Number Pill
  const slText = String(index + 1).padStart(2, '0');
  doc.setFillColor(15, 41, 66);
  doc.roundedRect(x + 3, y + 5.5, 8.5, 6.5, 1, 1, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(slText, x + 7.25, y + 9.8, { align: 'center' });

  // Tracking Code (Monospace bold)
  const textStartX = x + 14;
  const maxLeftTextWidth = splitX - textStartX - 3.5;
  doc.setTextColor(15, 23, 42);
  doc.setFont('courier', 'bold');
  doc.setFontSize(12);
  const codeLines = doc.splitTextToSize(article.code, maxLeftTextWidth);
  doc.text(codeLines[0] || article.code, textStartX, y + 10.2);

  // Article Title / Label
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  const labelText = article.label || 'Postal Article';
  const labelLines = doc.splitTextToSize(labelText, maxLeftTextWidth).slice(0, 2);
  doc.text(labelLines, textStartX, y + 17.5);

  // Meta Line: Service + Notes + Timestamp
  const metaParts = [];
  if (article.service) metaParts.push(article.service);
  if (article.notes) metaParts.push(article.notes);
  if (article.scannedAt) metaParts.push(formatTimestamp(article.scannedAt));

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(100, 116, 139);
  const metaLine = doc.splitTextToSize(metaParts.join('  •  '), maxLeftTextWidth)[0] || '';
  doc.text(metaLine, textStartX, y + height - 4.5);

  // Right Side: Large High-Contrast Barcode with generous vertical clearance
  const barcodeBoxX = splitX + 2.5;
  const barcodeBoxW = x + width - barcodeBoxX - 2.5;
  const barcodeBoxH = height - 5;

  const { dataUrl, pixelWidth, pixelHeight } = renderBarcodeToPngDataUrl(article.code, barcodeFormat, {
    barWidth: 3,
    barHeight: 112,
    fontSize: 24,
    margin: 20,
  });

  const { w, h } = fitImageDimensions(pixelWidth, pixelHeight, barcodeBoxW, barcodeBoxH);
  const imgX = barcodeBoxX + (barcodeBoxW - w) / 2;
  const imgY = y + (height - h) / 2;
  doc.addImage(dataUrl, 'PNG', imgX, imgY, w, h, undefined, 'FAST');
}

function drawCompactCard(doc, article, index, x, y, width, height, barcodeFormat) {
  const splitX = x + width * COMPACT_SPLIT_RATIO;

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.roundedRect(x, y, width, height, 1.5, 1.5, 'FD');

  doc.setDrawColor(226, 232, 240);
  doc.line(splitX, y + 2, splitX, y + height - 2);

  const leftPad = x + 2.5;
  const maxTextW = splitX - leftPad - 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(225, 29, 72);
  doc.text(`#${String(index + 1).padStart(2, '0')}  ${article.service || 'POSTAL'}`, leftPad, y + 6);

  doc.setFont('courier', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  const codeLine = doc.splitTextToSize(article.code, maxTextW)[0] || article.code;
  doc.text(codeLine, leftPad, y + 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(51, 65, 85);
  const labelLines = doc.splitTextToSize(article.label || 'Postal Article', maxTextW).slice(0, 2);
  doc.text(labelLines, leftPad, y + 16.5);

  if (article.notes) {
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    const noteLine = doc.splitTextToSize(article.notes, maxTextW)[0] || '';
    doc.text(noteLine, leftPad, y + height - 3);
  }

  // Right Side Barcode
  const bx = splitX + 1.5;
  const bw = x + width - bx - 1.5;
  const bh = height - 4;

  const { dataUrl, pixelWidth, pixelHeight } = renderBarcodeToPngDataUrl(article.code, barcodeFormat, {
    barWidth: 2.5,
    barHeight: 96,
    fontSize: 21,
    margin: 16,
  });

  const { w, h } = fitImageDimensions(pixelWidth, pixelHeight, bw, bh);
  doc.addImage(dataUrl, 'PNG', bx + (bw - w) / 2, y + (height - h) / 2, w, h, undefined, 'FAST');
}

function drawFooters(doc, pageWidth, pageHeight, margin, reference) {
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    const leftFooter = reference
      ? `PostScan Manifest  •  Ref: ${reference}`
      : 'PostScan — Postal Article Barcode Manifest';
    doc.text(leftFooter, margin, pageHeight - 7.5);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 7.5, { align: 'right' });
  }
}

/**
 * Build a jsPDF document containing postal articles and their barcodes side by side.
 */
export function buildArticlesPdfDocument(articles, options = {}) {
  const {
    title = 'Postal Articles Dispatch Manifest',
    reference = '',
    barcodeFormat = 'AUTO',
    layout = 'side-by-side',
    pageSize = 'a4',
  } = options;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: pageSize,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const bottomLimit = pageHeight - 16;
  const contentWidth = pageWidth - margin * 2;

  const headerMeta = {
    title,
    reference,
    totalCount: articles.length,
    generatedAt: new Date().toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }),
  };

  let y = drawPageHeader(doc, headerMeta, pageWidth, margin, true);
  y = drawColumnHeader(doc, y, pageWidth, margin, layout);

  if (layout === 'compact-grid') {
    const gap = COMPACT_COL_GAP;
    const colWidth = (contentWidth - gap) / 2;
    const cardHeight = 32;
    const rowGap = 6.5;

    for (let i = 0; i < articles.length; i += 2) {
      if (y + cardHeight > bottomLimit) {
        doc.addPage();
        y = drawPageHeader(doc, headerMeta, pageWidth, margin, false);
        y = drawColumnHeader(doc, y, pageWidth, margin, layout);
      }

      drawCompactCard(doc, articles[i], i, margin, y, colWidth, cardHeight, barcodeFormat);
      if (i + 1 < articles.length) {
        drawCompactCard(
          doc,
          articles[i + 1],
          i + 1,
          margin + colWidth + gap,
          y,
          colWidth,
          cardHeight,
          barcodeFormat,
        );
      }
      y += cardHeight + rowGap;
    }
  } else {
    const rowHeight = 38;
    const rowGap = 7.5;

    articles.forEach((article, index) => {
      if (y + rowHeight > bottomLimit) {
        doc.addPage();
        y = drawPageHeader(doc, headerMeta, pageWidth, margin, false);
        y = drawColumnHeader(doc, y, pageWidth, margin, layout);
      }

      drawSideBySideRow(
        doc,
        article,
        index,
        margin,
        y,
        contentWidth,
        rowHeight,
        barcodeFormat,
        index % 2 === 1,
      );
      y += rowHeight + rowGap;
    });
  }

  drawFooters(doc, pageWidth, pageHeight, margin, reference);
  return doc;
}

export function getArticlesPdfFilename(options = {}) {
  const stamp = new Date().toISOString().slice(0, 10);
  const safeRef = options.reference
    ? `-${options.reference.replace(/[^a-zA-Z0-9_-]+/g, '_')}`
    : '';
  return `postal-articles${safeRef}-${stamp}.pdf`;
}

/**
 * Trigger immediate download of the generated side-by-side PDF.
 */
export function downloadArticlesPdf(articles, options = {}) {
  const doc = buildArticlesPdfDocument(articles, options);
  doc.save(getArticlesPdfFilename(options));
}

/**
 * Return a PDF Blob for in-browser preview or native Web Share API.
 */
export function createArticlesPdfBlob(articles, options = {}) {
  const doc = buildArticlesPdfDocument(articles, options);
  return doc.output('blob');
}

/**
 * Return an object URL for in-browser PDF preview.
 */
export function createArticlesPdfPreviewUrl(articles, options = {}) {
  return URL.createObjectURL(createArticlesPdfBlob(articles, options));
}
