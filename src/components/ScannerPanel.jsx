import { useCallback, useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  Camera,
  CameraOff,
  Keyboard,
  ImageUp,
  Plus,
  Sparkles,
  ScanBarcode,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
} from 'lucide-react';
import { parseBulkCodes } from '../utils/postal';

const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.CODABAR,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.DATA_MATRIX,
  Html5QrcodeSupportedFormats.PDF_417,
];

const CAMERA_ELEMENT_ID = 'postal-camera-reader';
const FILE_ELEMENT_ID = 'postal-file-reader-hidden';

/**
 * Pad an uploaded barcode image with a clean white quiet zone and upscale small
 * screenshots so 1D barcode decoders (like Code 128) read them reliably.
 */
async function createWhitePaddedImageFile(file) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = objectUrl;
    });

    const scale = img.width < 520 ? 2 : 1;
    const pad = 64;
    const drawW = img.width * scale;
    const drawH = img.height * scale;

    const canvas = document.createElement('canvas');
    canvas.width = drawW + pad * 2;
    canvas.height = drawH + pad * 2;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = scale === 1;
    ctx.drawImage(img, pad, pad, drawW, drawH);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return new File([blob], 'padded-barcode.png', { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export default function ScannerPanel({
  onScanCode,
  onBulkAdd,
  onLoadSamples,
  lastFeedback,
}) {
  const [activeTab, setActiveTab] = useState('manual'); // 'camera' | 'manual' | 'image'
  const [manualCode, setManualCode] = useState('');
  const [manualLabel, setManualLabel] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');

  // Camera state
  const [cameras, setCameras] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [isCameraRunning, setIsCameraRunning] = useState(false);
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [cameraError, setCameraError] = useState('');

  // Image upload state
  const [isScanningFile, setIsScanningFile] = useState(false);
  const [imageError, setImageError] = useState('');
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState('');

  const manualInputRef = useRef(null);
  const scannerRef = useRef(null);
  const lastCameraReadRef = useRef({ code: '', time: 0 });
  const onScanRef = useRef(onScanCode);
  onScanRef.current = onScanCode;

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    if (!instance) {
      setIsCameraRunning(false);
      return;
    }
    try {
      if (instance.isScanning) {
        await instance.stop();
      }
      await instance.clear();
    } catch {
      // Ignore cleanup errors if element already unmounted
    } finally {
      scannerRef.current = null;
      setIsCameraRunning(false);
    }
  }, []);

  // Stop camera automatically when switching away from camera tab or unmounting
  useEffect(() => {
    if (activeTab !== 'camera') {
      stopCamera();
    }
  }, [activeTab, stopCamera]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    return () => {
      if (uploadedPreviewUrl) {
        URL.revokeObjectURL(uploadedPreviewUrl);
      }
    };
  }, [uploadedPreviewUrl]);

  const loadCameraList = useCallback(async () => {
    setCameraError('');
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setCameraError(
        'Live camera scanning requires HTTPS or localhost. You can still use USB/Manual entry or Image Upload.',
      );
      return [];
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera API is not supported in this browser.');
      return [];
    }

    try {
      const devices = await Html5Qrcode.getCameras();
      setCameras(devices || []);
      if (devices && devices.length > 0) {
        setSelectedCameraId((prev) => prev || devices[devices.length - 1].id);
      } else {
        setCameraError('No camera device was detected.');
      }
      return devices || [];
    } catch (err) {
      setCameraError(
        err?.message || 'Camera permission denied or unavailable. Check browser site permissions.',
      );
      return [];
    }
  }, []);

  const startCamera = async () => {
    setCameraError('');
    setIsStartingCamera(true);
    try {
      await stopCamera();
      let cameraIdToUse = selectedCameraId;
      if (!cameraIdToUse) {
        const list = await loadCameraList();
        if (!list.length) {
          setIsStartingCamera(false);
          return;
        }
        cameraIdToUse = list[list.length - 1].id;
      }

      const html5Qr = new Html5Qrcode(CAMERA_ELEMENT_ID, {
        formatsToSupport: SUPPORTED_FORMATS,
        verbose: false,
      });
      scannerRef.current = html5Qr;

      await html5Qr.start(
        cameraIdToUse,
        {
          fps: 12,
          qrbox: (viewW, viewH) => ({
            width: Math.min(viewW, Math.max(50, Math.min(Math.floor(viewW * 0.84), 340))),
            height: Math.min(viewH, Math.max(50, Math.min(Math.floor(viewH * 0.56), 190))),
          }),
          aspectRatio: 1.5,
        },
        (decodedText) => {
          const now = Date.now();
          const prev = lastCameraReadRef.current;
          if (prev.code === decodedText && now - prev.time < 1800) {
            return;
          }
          lastCameraReadRef.current = { code: decodedText, time: now };
          onScanRef.current(decodedText, { source: 'camera' });
        },
        () => {
          // Ignore per-frame miss notifications
        },
      );

      setIsCameraRunning(true);
    } catch (err) {
      setCameraError(
        err?.message || 'Could not start camera stream. Ensure no other app is locking the webcam.',
      );
      await stopCamera();
    } finally {
      setIsStartingCamera(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'camera' && cameras.length === 0) {
      loadCameraList();
    }
  }, [activeTab, cameras.length, loadCameraList]);

  const handleManualSubmit = (e) => {
    e.preventDefault();
    const trimmed = manualCode.trim();
    if (!trimmed) return;

    const added = onScanCode(trimmed, {
      label: manualLabel.trim() || undefined,
      notes: manualNotes.trim() || undefined,
      source: 'manual',
    });

    if (added) {
      setManualCode('');
      setManualLabel('');
      setManualNotes('');
    } else {
      setManualCode('');
    }
    manualInputRef.current?.focus();
  };

  const handleBulkSubmit = () => {
    const codes = parseBulkCodes(bulkText);
    if (!codes.length) return;
    onBulkAdd(codes);
    setBulkText('');
    setBulkOpen(false);
  };

  const handleImageFileChange = async (file) => {
    if (!file) return;
    setImageError('');
    setIsScanningFile(true);

    if (uploadedPreviewUrl) {
      URL.revokeObjectURL(uploadedPreviewUrl);
    }
    setUploadedPreviewUrl(URL.createObjectURL(file));

    try {
      const fileScanner = new Html5Qrcode(FILE_ELEMENT_ID, {
        formatsToSupport: SUPPORTED_FORMATS,
        verbose: false,
      });
      let decodedText;
      try {
        decodedText = await fileScanner.scanFile(file, false);
      } catch {
        const paddedFile = await createWhitePaddedImageFile(file);
        decodedText = await fileScanner.scanFile(paddedFile, false);
      }
      fileScanner.clear();
      onScanCode(decodedText, { source: 'image' });
    } catch {
      setImageError(
        'No readable barcode found in that image. Try a sharper, well-lit photo cropped close to the barcode.',
      );
    } finally {
      setIsScanningFile(false);
    }
  };

  const handleTabSwitch = async (nextTab) => {
    if (nextTab === activeTab) return;
    if (activeTab === 'camera') {
      await stopCamera();
    }
    setActiveTab(nextTab);
  };

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 text-[#e11d48]">
            <ScanBarcode className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Scan Postal Barcode</h2>
            <p className="text-xs text-slate-500">Camera, USB scanner, manual ID, or photo</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onLoadSamples}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
        >
          <Sparkles className="h-3.5 w-3.5 text-amber-500" />
          <span>Load Sample</span>
        </button>
      </div>

      {/* Mode Tabs */}
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => handleTabSwitch('manual')}
          className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-2 text-xs font-semibold transition ${
            activeTab === 'manual'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Keyboard className="h-3.5 w-3.5 shrink-0" />
          <span>USB / Manual</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabSwitch('camera')}
          className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-2 text-xs font-semibold transition ${
            activeTab === 'camera'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Camera className="h-3.5 w-3.5 shrink-0" />
          <span>Live Camera</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabSwitch('image')}
          className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-2 text-xs font-semibold transition ${
            activeTab === 'image'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ImageUp className="h-3.5 w-3.5 shrink-0" />
          <span>Image File</span>
        </button>
      </div>

      {/* Scan Feedback Toast */}
      {lastFeedback && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
            lastFeedback.type === 'duplicate'
              ? 'border-amber-200 bg-amber-50 text-amber-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {lastFeedback.type === 'duplicate' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          )}
          <span className="truncate">{lastFeedback.message}</span>
        </div>
      )}

      {/* TAB 1: USB Scanner & Manual Entry */}
      {activeTab === 'manual' && (
        <div className="flex flex-col gap-3">
          <form onSubmit={handleManualSubmit} className="flex flex-col gap-2.5">
            <div>
              <label
                htmlFor="postal-code-input"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Tracking / Barcode Number
              </label>
              <div className="flex gap-2">
                <input
                  ref={manualInputRef}
                  id="postal-code-input"
                  type="text"
                  autoFocus
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="Scan or type e.g. EE847291047IN"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm font-medium text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:border-[#0f2942] focus:ring-2 focus:ring-[#0f2942]/15 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!manualCode.trim()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#0f2942] px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#163a5c] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add</span>
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Tip: USB handheld barcode scanners type automatically into this box and press Enter.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="postal-label-input"
                  className="mb-1 block text-[11px] font-medium text-slate-600"
                >
                  Article Description (optional)
                </label>
                <input
                  id="postal-label-input"
                  type="text"
                  value={manualLabel}
                  onChange={(e) => setManualLabel(e.target.value)}
                  placeholder="Auto-detected if blank"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0f2942] focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="postal-notes-input"
                  className="mb-1 block text-[11px] font-medium text-slate-600"
                >
                  Bag / Recipient Note (optional)
                </label>
                <input
                  id="postal-notes-input"
                  type="text"
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  placeholder="e.g. Bag #A14, Urgent"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0f2942] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          </form>

          {/* Collapsible Bulk Paste */}
          <div className="border-t border-slate-100 pt-2.5">
            <button
              type="button"
              onClick={() => setBulkOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f2942] hover:underline"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              <span>{bulkOpen ? 'Hide Bulk Paste' : 'Bulk Paste Multiple Article IDs'}</span>
            </button>

            {bulkOpen && (
              <div className="mt-2 flex flex-col gap-2">
                <textarea
                  rows={4}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={'EE847291047IN\nRK392018476IN\nCP519043284IN'}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0f2942] focus:bg-white focus:outline-none"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Separate codes by newline or comma
                  </span>
                  <button
                    type="button"
                    onClick={handleBulkSubmit}
                    disabled={!bulkText.trim()}
                    className="rounded-lg bg-[#0f2942] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#163a5c] disabled:opacity-45"
                  >
                    Import List
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Live Camera Scanner */}
      {activeTab === 'camera' && (
        <div className="flex flex-col gap-3">
          {cameras.length > 1 && (
            <div className="flex items-center gap-2">
              <select
                value={selectedCameraId}
                onChange={(e) => setSelectedCameraId(e.target.value)}
                disabled={isCameraRunning}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 focus:border-[#0f2942] focus:outline-none disabled:opacity-60"
              >
                {cameras.map((cam, idx) => (
                  <option key={cam.id} value={cam.id}>
                    {cam.label || `Camera ${idx + 1}`}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={loadCameraList}
                disabled={isCameraRunning}
                title="Refresh camera list"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Camera Viewport */}
          <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
            <div id={CAMERA_ELEMENT_ID} className="min-h-[220px] w-full" />

            {!isCameraRunning && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900/90 p-4 text-center text-white">
                <Camera className="h-8 w-8 text-slate-400" />
                <p className="text-xs font-medium text-slate-200">
                  Hold any postal barcode inside the frame
                </p>
                <p className="text-[11px] text-slate-400">
                  Supports Code 128, Code 39, EAN-13, ITF, QR &amp; DataMatrix
                </p>
              </div>
            )}

            {isCameraRunning && (
              <div className="pointer-events-none absolute inset-x-8 top-1/2 -translate-y-1/2 border-y border-rose-500/30 py-8">
                <div className="animate-scan-sweep h-0.5 w-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.9)]" />
              </div>
            )}
          </div>

          {cameraError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{cameraError}</span>
            </div>
          )}

          <div className="flex items-center gap-2">
            {!isCameraRunning ? (
              <button
                type="button"
                onClick={startCamera}
                disabled={isStartingCamera}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0f2942] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#163a5c] disabled:opacity-50"
              >
                <Camera className="h-4 w-4" />
                <span>{isStartingCamera ? 'Starting Camera...' : 'Start Barcode Camera'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCamera}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-rose-700"
              >
                <CameraOff className="h-4 w-4" />
                <span>Stop Camera</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Image Upload Scan */}
      {activeTab === 'image' && (
        <div className="flex flex-col gap-3">
          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer?.files?.[0];
              if (file) handleImageFileChange(file);
            }}
            className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-7 text-center transition hover:border-[#0f2942] hover:bg-slate-100/70"
          >
            <ImageUp className="h-7 w-7 text-slate-500" />
            <div>
              <p className="text-xs font-semibold text-slate-800">
                {isScanningFile ? 'Decoding barcode...' : 'Click or drop a barcode image'}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                PNG, JPG, or WEBP photo of a postal label
              </p>
            </div>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImageFileChange(file);
                e.target.value = '';
              }}
            />
          </label>

          {uploadedPreviewUrl && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
              <img
                src={uploadedPreviewUrl}
                alt="Uploaded barcode label preview"
                className="mx-auto max-h-36 rounded object-contain"
              />
            </div>
          )}

          {imageError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{imageError}</span>
            </div>
          )}
        </div>
      )}

      {/* Hidden offscreen element required by Html5Qrcode file scanning */}
      <div id={FILE_ELEMENT_ID} className="hidden" />
    </section>
  );
}
