import { useCallback, useEffect, useRef, useState } from 'react';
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
  Flashlight,
  FlashlightOff,
  Maximize2,
  Minimize2,
  SwitchCamera,
  ZoomIn,
  Focus,
} from 'lucide-react';
import { parseBulkCodes } from '../utils/postal';

let decoderModulePromise = null;
function loadBarcodeDecoder() {
  if (!decoderModulePromise) {
    decoderModulePromise = import('../utils/barcodeDecoder');
  }
  return decoderModulePromise;
}

export default function ScannerPanel({
  onScanCode,
  onBulkAdd,
  onLoadSamples,
  lastFeedback,
  articleCount = 0,
  latestArticle = null,
  activeTab: controlledTab,
  onTabChange,
  cameraLaunchKey = 0,
}) {
  const [internalTab, setInternalTab] = useState('manual');
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = useCallback(
    (next) => {
      if (onTabChange) onTabChange(next);
      setInternalTab(next);
    },
    [onTabChange],
  );

  const [manualCode, setManualCode] = useState('');
  const [manualLabel, setManualLabel] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');

  // Camera state
  const [cameras, setCameras] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [facingMode, setFacingMode] = useState('environment');
  const [isCameraRunning, setIsCameraRunning] = useState(false);
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [isFullscreenCamera, setIsFullscreenCamera] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomRange, setZoomRange] = useState(null); // { min, max, step }
  const [zoomValue, setZoomValue] = useState(1);
  const [focusSupported, setFocusSupported] = useState(false);
  const [tapFocusPoint, setTapFocusPoint] = useState(null); // { x, y, at }
  const [scanFlash, setScanFlash] = useState(null); // { text, format, engine, at }

  // Image upload state
  const [isScanningFile, setIsScanningFile] = useState(false);
  const [imageError, setImageError] = useState('');
  const [imageFormatBadge, setImageFormatBadge] = useState('');
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState('');

  const manualInputRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const scanTimerRef = useRef(null);
  const decodeStateRef = useRef({ canvas: null, frameIndex: 0 });
  const isDecodingFrameRef = useRef(false);
  const cameraSessionRef = useRef(0);
  const wakeLockRef = useRef(null);
  const lastCameraReadRef = useRef({ code: '', time: 0 });
  const onScanRef = useRef(onScanCode);
  onScanRef.current = onScanCode;

  const isFinePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: fine)').matches;

  const releaseWakeLock = useCallback(() => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    cameraSessionRef.current += 1;
    if (scanTimerRef.current) {
      clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    isDecodingFrameRef.current = false;

    const stream = streamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track cleanup errors
        }
      }
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    releaseWakeLock();
    setIsCameraRunning(false);
    setTorchOn(false);
    setTorchSupported(false);
    setZoomRange(null);
    setZoomValue(1);
    setFocusSupported(false);
  }, [releaseWakeLock]);

  const refreshCameraList = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === 'videoinput');
      setCameras(videoInputs);
      return videoInputs;
    } catch {
      return [];
    }
  }, []);

  const scheduleNextScan = useCallback(() => {
    if (!streamRef.current) return;
    scanTimerRef.current = setTimeout(async () => {
      if (!streamRef.current || !videoRef.current) return;

      if (!isDecodingFrameRef.current && videoRef.current.readyState >= 2) {
        isDecodingFrameRef.current = true;
        try {
          decodeStateRef.current.frameIndex += 1;
          const { decodeVideoFrame } = await loadBarcodeDecoder();
          const result = await decodeVideoFrame(videoRef.current, decodeStateRef.current);
          if (result && result.text) {
            const now = Date.now();
            const prev = lastCameraReadRef.current;
            if (prev.code !== result.text || now - prev.time >= 1800) {
              lastCameraReadRef.current = { code: result.text, time: now };
              setScanFlash({
                text: result.text,
                format: result.format,
                engine: result.engine,
                at: now,
              });
              onScanRef.current(result.text, {
                source: 'camera',
                format: result.format,
              });
            }
          }
        } catch {
          // Ignore individual frame decode failures
        } finally {
          isDecodingFrameRef.current = false;
        }
      }

      if (streamRef.current) {
        scheduleNextScan();
      }
    }, 55);
  }, []);

  const startCamera = useCallback(
    async (overrides = {}) => {
      setCameraError('');
      setIsStartingCamera(true);
      stopCamera();
      const sessionId = ++cameraSessionRef.current;
      // Preload decoder chunk in parallel with camera hardware warm-up
      loadBarcodeDecoder().catch(() => {});

      if (typeof window !== 'undefined' && !window.isSecureContext) {
        setCameraError(
          'Live camera scanning requires HTTPS or localhost. Use Take Photo, Image File, or Manual entry.',
        );
        setIsStartingCamera(false);
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera API is not supported in this browser.');
        setIsStartingCamera(false);
        return;
      }

      const targetDeviceId =
        overrides.deviceId !== undefined ? overrides.deviceId : selectedCameraId;
      const targetFacing = overrides.facingMode || facingMode;

      const buildConstraints = (highRes) => {
        const video = {};
        if (targetDeviceId) {
          video.deviceId = { exact: targetDeviceId };
        } else {
          video.facingMode = { ideal: targetFacing };
        }
        if (highRes) {
          video.width = { ideal: 1920, min: 1280 };
          video.height = { ideal: 1080, min: 720 };
        }
        return { audio: false, video };
      };

      try {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia(buildConstraints(true));
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia(buildConstraints(false));
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
          }
        }

        if (sessionId !== cameraSessionRef.current) {
          for (const track of stream.getTracks()) {
            try {
              track.stop();
            } catch {
              // Ignore stopped tracks
            }
          }
          return;
        }

        streamRef.current = stream;

        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.srcObject = stream;
          await videoEl.play().catch(() => {});
        }

        const track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities();

          // Enable continuous autofocus if camera supports it
          if (Array.isArray(caps.focusMode)) {
            if (caps.focusMode.includes('continuous')) {
              track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
            }
            setFocusSupported(
              caps.focusMode.includes('single-shot') || caps.focusMode.includes('continuous'),
            );
          }

          setTorchSupported(Boolean(caps.torch));

          if (caps.zoom && typeof caps.zoom.min === 'number' && typeof caps.zoom.max === 'number') {
            const maxZoom = Math.min(caps.zoom.max, 4);
            if (maxZoom > caps.zoom.min) {
              setZoomRange({
                min: caps.zoom.min,
                max: maxZoom,
                step: caps.zoom.step || 0.1,
              });
              const settings = track.getSettings ? track.getSettings() : {};
              setZoomValue(settings.zoom || caps.zoom.min || 1);
            }
          }
        }

        const deviceList = await refreshCameraList();
        if (!targetDeviceId && track?.getSettings?.().deviceId) {
          const activeId = track.getSettings().deviceId;
          if (deviceList.some((d) => d.deviceId === activeId)) {
            setSelectedCameraId(activeId);
          }
        }

        if (navigator.wakeLock?.request) {
          navigator.wakeLock
            .request('screen')
            .then((lock) => {
              wakeLockRef.current = lock;
            })
            .catch(() => {});
        }

        setIsCameraRunning(true);
        scheduleNextScan();
      } catch (err) {
        const msg =
          err?.name === 'NotAllowedError'
            ? 'Camera permission denied. Allow camera access in your browser site settings and tap Retry.'
            : err?.message || 'Could not start camera stream. Ensure no other app is using the camera.';
        setCameraError(msg);
        stopCamera();
      } finally {
        setIsStartingCamera(false);
      }
    },
    [facingMode, refreshCameraList, scheduleNextScan, selectedCameraId, stopCamera],
  );

  // Trigger camera start when launched externally (e.g. mobile bottom dock)
  const lastLaunchKeyRef = useRef(cameraLaunchKey);
  useEffect(() => {
    if (cameraLaunchKey !== lastLaunchKeyRef.current) {
      lastLaunchKeyRef.current = cameraLaunchKey;
      if (activeTab === 'camera' && !isCameraRunning && !isStartingCamera) {
        startCamera();
      }
    }
  }, [cameraLaunchKey, activeTab, isCameraRunning, isStartingCamera, startCamera]);

  // Auto-stop when leaving camera tab or hiding page
  useEffect(() => {
    if (activeTab !== 'camera') {
      setIsFullscreenCamera(false);
      stopCamera();
    }
  }, [activeTab, stopCamera]);

  useEffect(() => {
    const onVisChange = () => {
      if (document.hidden && isCameraRunning) {
        stopCamera();
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, [isCameraRunning, stopCamera]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  // Clear scan flash badge cleanly
  useEffect(() => {
    if (!scanFlash) return;
    const timer = setTimeout(() => setScanFlash(null), 1600);
    return () => clearTimeout(timer);
  }, [scanFlash]);

  useEffect(() => {
    if (!tapFocusPoint) return;
    const timer = setTimeout(() => setTapFocusPoint(null), 900);
    return () => clearTimeout(timer);
  }, [tapFocusPoint]);

  useEffect(() => {
    return () => {
      if (uploadedPreviewUrl) {
        URL.revokeObjectURL(uploadedPreviewUrl);
      }
    };
  }, [uploadedPreviewUrl]);

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      // Ignore if device rejects torch mid-stream
    }
  };

  const handleZoomChange = async (nextZoom) => {
    setZoomValue(nextZoom);
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track || !zoomRange) return;
    try {
      await track.applyConstraints({ advanced: [{ zoom: nextZoom }] });
    } catch {
      // Ignore unsupported dynamic zoom
    }
  };

  const handleFlipCamera = () => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    setSelectedCameraId('');
    startCamera({ deviceId: '', facingMode: nextFacing });
  };

  const handleTapToFocus = async (e) => {
    if (!isCameraRunning) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setTapFocusPoint({ x, y, at: Date.now() });

    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track || typeof track.getCapabilities !== 'function') return;
    const caps = track.getCapabilities();

    try {
      if (Array.isArray(caps.pointsOfInterest)) {
        await track.applyConstraints({
          advanced: [{ pointsOfInterest: [{ x: x / 100, y: y / 100 }] }],
        });
      }
      if (Array.isArray(caps.focusMode)) {
        if (caps.focusMode.includes('single-shot')) {
          await track.applyConstraints({ advanced: [{ focusMode: 'single-shot' }] });
        }
        if (caps.focusMode.includes('continuous')) {
          setTimeout(() => {
            track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
          }, 350);
        }
      }
    } catch {
      // Ignore focus constraints on browsers without manual focus trigger
    }
  };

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
    if (isFinePointer) {
      manualInputRef.current?.focus();
    }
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
    setImageFormatBadge('');
    setIsScanningFile(true);

    if (uploadedPreviewUrl) {
      URL.revokeObjectURL(uploadedPreviewUrl);
    }
    setUploadedPreviewUrl(URL.createObjectURL(file));

    try {
      const { decodeImageFile } = await loadBarcodeDecoder();
      const result = await decodeImageFile(file);
      if (result && result.text) {
        setImageFormatBadge(result.format || 'BARCODE');
        onScanCode(result.text, { source: 'image', format: result.format });
      } else {
        setImageError(
          'No readable barcode found in that image. Try getting closer, avoiding glare, or ensuring the full barcode with white margins is visible.',
        );
      }
    } catch {
      setImageError(
        'Could not process that image file. Try a standard JPG, PNG, or WEBP photo of the barcode.',
      );
    } finally {
      setIsScanningFile(false);
    }
  };

  const handleTabSwitch = (nextTab) => {
    if (nextTab === activeTab) {
      if (nextTab === 'camera' && !isCameraRunning && !isStartingCamera) {
        startCamera();
      }
      return;
    }
    if (activeTab === 'camera') {
      setIsFullscreenCamera(false);
      stopCamera();
    }
    setActiveTab(nextTab);
    if (nextTab === 'camera') {
      // Direct user tap on Camera tab starts live scanning immediately
      startCamera();
    }
  };

  return (
    <section
      id="scanner-panel"
      className="flex flex-col gap-3.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs sm:gap-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-[#e11d48]">
            <ScanBarcode className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Scan Postal Barcode</h2>
            <p className="text-[11px] text-slate-500 sm:text-xs">
              Camera, USB scanner, manual ID, or photo
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onLoadSamples}
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 active:scale-[0.98]"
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
          className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-1.5 py-2 text-xs font-semibold transition sm:px-2 ${
            activeTab === 'manual'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Keyboard className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Manual / USB</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabSwitch('camera')}
          className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-1.5 py-2 text-xs font-semibold transition sm:px-2 ${
            activeTab === 'camera'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Camera className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Live Camera</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabSwitch('image')}
          className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-1.5 py-2 text-xs font-semibold transition sm:px-2 ${
            activeTab === 'image'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ImageUp className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Photo / File</span>
        </button>
      </div>

      {/* Scan Feedback Toast */}
      {lastFeedback && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium ${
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
          <span className="min-w-0 flex-1 break-all">{lastFeedback.message}</span>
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
                  autoFocus={isFinePointer}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="done"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="Scan or type e.g. EE847291047IN"
                  className="min-w-0 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-mono text-base font-medium text-slate-900 placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:text-slate-400 focus:border-[#0f2942] focus:ring-2 focus:ring-[#0f2942]/15 focus:outline-none sm:text-sm"
                />
                <button
                  type="submit"
                  disabled={!manualCode.trim()}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl bg-[#0f2942] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#163a5c] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add</span>
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">
                Tip: USB handheld barcode scanners type automatically here and press Enter.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-base text-slate-800 placeholder:text-xs placeholder:text-slate-400 focus:border-[#0f2942] focus:bg-white focus:outline-none sm:rounded-lg sm:px-2.5 sm:py-1.5 sm:text-xs"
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
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-base text-slate-800 placeholder:text-xs placeholder:text-slate-400 focus:border-[#0f2942] focus:bg-white focus:outline-none sm:rounded-lg sm:px-2.5 sm:py-1.5 sm:text-xs"
                />
              </div>
            </div>
          </form>

          {/* Collapsible Bulk Paste */}
          <div className="border-t border-slate-100 pt-2.5">
            <button
              type="button"
              onClick={() => setBulkOpen((v) => !v)}
              className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#0f2942] hover:underline"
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
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 font-mono text-base text-slate-900 placeholder:text-xs placeholder:text-slate-400 focus:border-[#0f2942] focus:bg-white focus:outline-none sm:text-xs"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Separate codes by newline or comma
                  </span>
                  <button
                    type="button"
                    onClick={handleBulkSubmit}
                    disabled={!bulkText.trim()}
                    className="min-h-[38px] rounded-lg bg-[#0f2942] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#163a5c] disabled:opacity-45"
                  >
                    Import List
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Live Mobile & Desktop Camera Scanner */}
      {activeTab === 'camera' && (
        <div className="flex flex-col gap-3">
          {/* Camera Picker when multiple lenses exist */}
          {cameras.length > 1 && !isFullscreenCamera && (
            <div className="flex items-center gap-2">
              <select
                aria-label="Select camera lens"
                value={selectedCameraId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedCameraId(id);
                  if (isCameraRunning) startCamera({ deviceId: id });
                }}
                className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-base text-slate-700 focus:border-[#0f2942] focus:outline-none sm:text-xs"
              >
                {cameras.map((cam, idx) => (
                  <option key={cam.deviceId || idx} value={cam.deviceId}>
                    {cam.label || `Camera ${idx + 1}`}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={refreshCameraList}
                title="Refresh camera list"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Camera Viewport (Inline or Fullscreen Mobile Scanner) */}
          <div
            className={
              isFullscreenCamera
                ? 'fixed inset-0 z-50 flex flex-col bg-black'
                : 'relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-950'
            }
          >
            {/* Fullscreen Top Overlay Controls */}
            {isFullscreenCamera && (
              <div className="relative z-20 flex items-center justify-between gap-2 bg-gradient-to-b from-black/80 to-transparent px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-4 text-white">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center rounded-full bg-white/15 px-3 py-1 text-xs font-semibold backdrop-blur-md">
                    {articleCount} scanned
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {torchSupported && (
                    <button
                      type="button"
                      onClick={handleToggleTorch}
                      aria-label={torchOn ? 'Turn flashlight off' : 'Turn flashlight on'}
                      className={`flex h-10 w-10 items-center justify-center rounded-full backdrop-blur-md transition ${
                        torchOn ? 'bg-amber-400 text-slate-900' : 'bg-white/15 text-white'
                      }`}
                    >
                      {torchOn ? <FlashlightOff className="h-5 w-5" /> : <Flashlight className="h-5 w-5" />}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleFlipCamera}
                    aria-label="Flip front or back camera"
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md"
                  >
                    <SwitchCamera className="h-5 w-5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsFullscreenCamera(false)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-bold text-slate-900"
                  >
                    <Minimize2 className="h-4 w-4" />
                    <span>Done</span>
                  </button>
                </div>
              </div>
            )}

            {/* Video Stream Surface */}
            <div
              onClick={handleTapToFocus}
              className={`relative flex-1 cursor-crosshair overflow-hidden ${
                isFullscreenCamera ? 'min-h-0 w-full' : 'aspect-[4/3] w-full sm:aspect-[16/10]'
              }`}
            >
              <video
                ref={videoRef}
                muted
                playsInline
                autoPlay
                className="h-full w-full object-cover"
              />

              {/* Idle / Starting Overlay */}
              {!isCameraRunning && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900/92 p-5 text-center text-white">
                  <Camera className="h-9 w-9 text-slate-400" />
                  <p className="text-xs font-semibold text-slate-100 sm:text-sm">
                    {isStartingCamera
                      ? 'Opening high-resolution camera...'
                      : 'Point camera at any postal barcode'}
                  </p>
                  <p className="max-w-xs text-[11px] text-slate-400">
                    Sub-pixel 1D + 2D decoder for Code 128, S10 Speed Post, Code 39, EAN-13, ITF,
                    QR &amp; DataMatrix
                  </p>
                </div>
              )}

              {/* Active Targeting Reticle */}
              {isCameraRunning && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-5">
                  <div
                    className={`relative w-[88%] max-w-sm rounded-2xl border-2 transition-colors duration-200 ${
                      isFullscreenCamera ? 'h-44 sm:h-48' : 'h-[62%]'
                    } ${
                      scanFlash
                        ? 'border-emerald-400 bg-emerald-400/10 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]'
                        : 'border-white/55 shadow-[0_0_0_9999px_rgba(2,6,23,0.42)]'
                    }`}
                  >
                    {/* Corner brackets */}
                    <span className="absolute -top-0.5 -left-0.5 h-5 w-5 rounded-tl-xl border-t-4 border-l-4 border-rose-500" />
                    <span className="absolute -top-0.5 -right-0.5 h-5 w-5 rounded-tr-xl border-t-4 border-r-4 border-rose-500" />
                    <span className="absolute -bottom-0.5 -left-0.5 h-5 w-5 rounded-bl-xl border-b-4 border-l-4 border-rose-500" />
                    <span className="absolute -right-0.5 -bottom-0.5 h-5 w-5 rounded-br-xl border-r-4 border-b-4 border-rose-500" />

                    {/* Laser sweep */}
                    <div className="absolute inset-x-3 top-2 bottom-2 overflow-hidden">
                      <div className="animate-scan-sweep h-0.5 w-full bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.95)]" />
                    </div>

                    {/* Decoded Format Badge */}
                    {scanFlash && (
                      <div className="absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-emerald-500 px-3 py-1 text-[11px] font-bold text-white shadow-lg">
                        {scanFlash.format}: {scanFlash.text}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Tap-to-Focus Indicator */}
              {tapFocusPoint && (
                <div
                  style={{ left: `${tapFocusPoint.x}%`, top: `${tapFocusPoint.y}%` }}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                >
                  <div className="flex h-12 w-12 animate-ping items-center justify-center rounded-full border-2 border-amber-400/90" />
                </div>
              )}

              {/* Inline Floating Camera Quick Controls */}
              {isCameraRunning && !isFullscreenCamera && (
                <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5">
                  {torchSupported && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleTorch();
                      }}
                      title={torchOn ? 'Turn flashlight off' : 'Turn flashlight on'}
                      className={`flex h-9 w-9 items-center justify-center rounded-full backdrop-blur-md transition ${
                        torchOn
                          ? 'bg-amber-400 text-slate-900 shadow-sm'
                          : 'bg-slate-900/65 text-white hover:bg-slate-900/85'
                      }`}
                    >
                      {torchOn ? <FlashlightOff className="h-4 w-4" /> : <Flashlight className="h-4 w-4" />}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleFlipCamera();
                    }}
                    title="Switch front/back camera"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900/65 text-white backdrop-blur-md transition hover:bg-slate-900/85"
                  >
                    <SwitchCamera className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsFullscreenCamera(true);
                    }}
                    title="Expand full-screen scanner"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900/65 text-white backdrop-blur-md transition hover:bg-slate-900/85"
                  >
                    <Maximize2 className="h-4 w-4" />
                  </button>
                </div>
              )}

              {isCameraRunning && focusSupported && !isFullscreenCamera && (
                <div className="pointer-events-none absolute bottom-2 left-2.5 flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-xs">
                  <Focus className="h-3 w-3" />
                  <span>Tap viewfinder to focus</span>
                </div>
              )}
            </div>

            {/* Fullscreen Bottom Bar: Zoom + Latest Scanned Article */}
            {isFullscreenCamera && (
              <div className="relative z-20 flex flex-col gap-3 bg-gradient-to-t from-black/90 via-black/75 to-transparent px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-white">
                {zoomRange && (
                  <div className="mx-auto flex w-full max-w-sm items-center gap-3 rounded-xl bg-white/10 px-3 py-2 backdrop-blur-md">
                    <ZoomIn className="h-4 w-4 shrink-0 text-white/80" />
                    <input
                      type="range"
                      min={zoomRange.min}
                      max={zoomRange.max}
                      step={zoomRange.step}
                      value={zoomValue}
                      onChange={(e) => handleZoomChange(parseFloat(e.target.value))}
                      aria-label="Camera zoom"
                      className="w-full accent-rose-500"
                    />
                    <span className="w-10 text-right font-mono text-xs font-semibold tabular-nums">
                      {zoomValue.toFixed(1)}x
                    </span>
                  </div>
                )}

                {latestArticle ? (
                  <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 backdrop-blur-md">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold tracking-wider text-emerald-300 uppercase">
                        Latest Scanned Article
                      </p>
                      <p className="truncate font-mono text-sm font-bold text-white">
                        {latestArticle.code}
                      </p>
                      <p className="truncate text-[11px] text-slate-300">
                        {latestArticle.label || latestArticle.service}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-lg bg-emerald-500/20 px-2 py-1 text-[11px] font-semibold text-emerald-200">
                      #{articleCount}
                    </span>
                  </div>
                ) : (
                  <p className="text-center text-xs text-slate-300">
                    Align barcode inside frame • Tap screen to refocus
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Inline Zoom Slider when camera supports optical/digital zoom */}
          {isCameraRunning && zoomRange && !isFullscreenCamera && (
            <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <ZoomIn className="h-4 w-4 shrink-0 text-slate-500" />
              <input
                type="range"
                min={zoomRange.min}
                max={zoomRange.max}
                step={zoomRange.step}
                value={zoomValue}
                onChange={(e) => handleZoomChange(parseFloat(e.target.value))}
                aria-label="Camera zoom"
                className="w-full accent-[#0f2942]"
              />
              <span className="w-10 text-right font-mono text-xs font-semibold text-slate-700 tabular-nums">
                {zoomValue.toFixed(1)}x
              </span>
            </div>
          )}

          {cameraError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{cameraError}</span>
            </div>
          )}

          {/* Start / Stop / Fullscreen Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {!isCameraRunning ? (
              <button
                type="button"
                onClick={() => startCamera()}
                disabled={isStartingCamera}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#0f2942] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#163a5c] active:scale-[0.99] disabled:opacity-50"
              >
                <Camera className="h-4 w-4" />
                <span>{isStartingCamera ? 'Starting Camera...' : 'Start Barcode Camera'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-rose-700 active:scale-[0.99]"
                >
                  <CameraOff className="h-4 w-4" />
                  <span>Stop Camera</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsFullscreenCamera(true)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 sm:hidden"
                >
                  <Maximize2 className="h-4 w-4" />
                  <span>Full Screen</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Take Photo (Mobile Native Camera) & Image Upload */}
      {activeTab === 'image' && (
        <div className="flex flex-col gap-3">
          {/* Mobile Native Camera Capture Button — uses phone's full macro/HDR camera */}
          <label className="flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0f2942] px-4 py-3 text-xs font-semibold text-white shadow-xs transition hover:bg-[#163a5c] active:scale-[0.99] sm:hidden">
            <Camera className="h-4 w-4" />
            <span>{isScanningFile ? 'Decoding photo...' : 'Take Photo of Barcode'}</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImageFileChange(file);
                e.target.value = '';
              }}
            />
          </label>

          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer?.files?.[0];
              if (file) handleImageFileChange(file);
            }}
            className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center transition hover:border-[#0f2942] hover:bg-slate-100/70"
          >
            <ImageUp className="h-7 w-7 text-slate-500" />
            <div>
              <p className="text-xs font-semibold text-slate-800">
                {isScanningFile
                  ? 'Decoding barcode with multi-stage engine...'
                  : 'Choose barcode image, screenshot, or drop file'}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Handles rotated, tilted, low-light, and high-res mobile photos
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
            <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
              <img
                src={uploadedPreviewUrl}
                alt="Uploaded barcode label preview"
                className="mx-auto max-h-40 rounded object-contain"
              />
              {imageFormatBadge && (
                <span className="absolute top-2 right-2 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                  {imageFormatBadge}
                </span>
              )}
            </div>
          )}

          {imageError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{imageError}</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
