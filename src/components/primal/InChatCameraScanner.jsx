import React, { useState, useEffect, useRef } from 'react';
import { Camera, X, Zap, AlertCircle, Sparkles, Search, Flashlight } from 'lucide-react';

// Strict GS1 Modulo-10 Checksum Validator (prevents blurry single-frame barcode misreads!)
function isValidGs1Barcode(code) {
  if (!/^\d+$/.test(code)) return false;
  if (![8, 12, 13, 14].includes(code.length)) return true; // CODE_128 / QR allowed
  const digits = code.split('').map(Number);
  const checkDigit = digits.pop();
  let sum = 0;
  // From right to left before check digit: weight alternates 3, 1, 3, 1...
  for (let i = digits.length - 1, pos = 0; i >= 0; i--, pos++) {
    sum += digits[i] * (pos % 2 === 0 ? 3 : 1);
  }
  const expected = (10 - (sum % 10)) % 10;
  return checkDigit === expected;
}

export default function InChatCameraScanner({ isOpen, onClose, onDetectedCode, onDetectedPhoto }) {
  const [error, setError] = useState(null);
  const [isScanning, setIsScanning] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const scannerRef = useRef(null);
  const fileInputRef = useRef(null);
  const scanBufferRef = useRef({ lastCode: null, count: 0 });
  const lockedRef = useRef(false);

  const safeStopScanner = async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    setTorchSupported(false);
    setTorchOn(false);
    if (inst) {
      try {
        if (inst.isScanning) {
          await inst.stop();
        }
        inst.clear();
      } catch (e) {}
    }
  };

  useEffect(() => {
    let cancelled = false;

    if (isOpen && typeof window !== 'undefined') {
      lockedRef.current = false;
      scanBufferRef.current = { lastCode: null, count: 0 };
      setError(null);

      const initScanner = async () => {
        try {
          const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
          if (cancelled) return;
          const element = document.getElementById('in-chat-barcode-reader');
          if (!element) return;

          const html5QrCode = new Html5Qrcode('in-chat-barcode-reader', {
            formatsToSupport: [
              Html5QrcodeSupportedFormats.EAN_13,
              Html5QrcodeSupportedFormats.EAN_8,
              Html5QrcodeSupportedFormats.UPC_A,
              Html5QrcodeSupportedFormats.UPC_E,
              Html5QrcodeSupportedFormats.CODE_128,
              Html5QrcodeSupportedFormats.QR_CODE
            ],
            verbose: false,
            experimentalFeatures: {
              useBarCodeDetectorIfSupported: true
            }
          });
          scannerRef.current = html5QrCode;

          await html5QrCode.start(
            { facingMode: 'environment' },
            {
              fps: 20,
              qrbox: (viewfinderWidth, viewfinderHeight) => {
                const width = Math.floor(viewfinderWidth * 0.84);
                const height = Math.floor(Math.min(viewfinderHeight * 0.65, 260));
                return { width: Math.max(width, 240), height: Math.max(height, 150) };
              },
              aspectRatio: 1.333333
            },
            (decodedText) => {
              if (lockedRef.current) return;
              const clean = (decodedText || '').trim();
              if (!clean) return;

              // Reject invalid GS1 checksums from blurry frames!
              if (/^\d{8,14}$/.test(clean) && !isValidGs1Barcode(clean)) {
                return;
              }

              if (scanBufferRef.current.lastCode === clean) {
                scanBufferRef.current.count += 1;
              } else {
                scanBufferRef.current = { lastCode: clean, count: 1 };
                return;
              }

              // Require at least 2 identical consecutive frames for rock-solid accuracy!
              if (scanBufferRef.current.count >= 2) {
                lockedRef.current = true;
                if (navigator.vibrate) navigator.vibrate([50, 30, 50]);
                safeStopScanner().finally(() => {
                  onDetectedCode(clean);
                });
              }
            },
            () => {}
          );

          if (!cancelled) {
            setIsScanning(true);
            // Try enabling continuous autofocus & checking torch capability on active video track
            setTimeout(() => {
              try {
                const videoEl = document.querySelector('#in-chat-barcode-reader video');
                const track = videoEl?.srcObject?.getVideoTracks?.()?.[0];
                if (track && track.getCapabilities) {
                  const caps = track.getCapabilities();
                  if (caps.torch) setTorchSupported(true);
                  if (caps.focusMode && caps.focusMode.includes('continuous')) {
                    track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
                  }
                }
              } catch (e) {}
            }, 400);
          }
        } catch (err) {
          console.error('In-Chat Camera Scanner Error:', err);
          if (!cancelled) {
            setError('Live-Kamera konnte nicht gestartet werden — nutze einfach den Foto-Scan oder das Suchfeld unten!');
            setIsScanning(false);
          }
        }
      };

      initScanner();
    }

    return () => {
      cancelled = true;
      safeStopScanner();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        safeStopScanner();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const toggleTorch = async () => {
    try {
      const videoEl = document.querySelector('#in-chat-barcode-reader video');
      const track = videoEl?.srcObject?.getVideoTracks?.()?.[0];
      if (track) {
        const next = !torchOn;
        await track.applyConstraints({ advanced: [{ torch: next }] });
        setTorchOn(next);
      }
    } catch (e) {}
  };

  // Snap current live video frame OR open file/camera chooser so AI Vision reads packaging/barcode directly!
  const handleAiPhotoCapture = () => {
    const videoEl = document.querySelector('#in-chat-barcode-reader video');
    if (isScanning && videoEl && videoEl.videoWidth > 0) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = videoEl.videoWidth;
        canvas.height = videoEl.videoHeight;
        canvas.getContext('2d').drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        if (navigator.vibrate) navigator.vibrate(50);
        safeStopScanner().finally(() => {
          if (onDetectedPhoto) onDetectedPhoto(dataUrl);
        });
        return;
      } catch (e) {}
    }
    fileInputRef.current?.click();
  };

  const handleFileSelected = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      safeStopScanner().finally(() => {
        if (onDetectedPhoto) onDetectedPhoto(dataUrl);
      });
    };
    reader.readAsDataURL(file);
    e.target.value = null;
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/90 backdrop-blur-xl animate-in fade-in duration-200">
      <div className="relative w-full max-w-xl bg-[#090b10] border border-cyan-500/50 rounded-3xl p-4 sm:p-5 shadow-[0_0_50px_rgba(6,182,212,0.15)] overflow-hidden flex flex-col items-center">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileSelected}
          className="hidden"
        />

        {/* Header */}
        <div className="w-full flex items-center justify-between pb-3 border-b border-zinc-800/80 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center shadow-lg shadow-cyan-500/10">
              <Camera className="w-4 h-4 text-cyan-400" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <span>HD Barcode & KI-Etikett Scanner</span>
                {isScanning && !error && (
                  <span className="flex h-2 w-2 relative">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                  </span>
                )}
              </h3>
              <p className="text-[11px] text-zinc-400">Scanne den Strichcode, mach ein Foto vom Becher oder tippe den Namen ein</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {torchSupported && (
              <button
                type="button"
                onClick={toggleTorch}
                className={`p-2 rounded-xl transition-colors ${torchOn ? 'bg-amber-400 text-black' : 'bg-zinc-800/80 text-zinc-300 hover:text-white'}`}
                title="Taschenlampe / Blitz"
              >
                <Flashlight className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={() => { safeStopScanner(); onClose(); }}
              className="p-2 rounded-xl bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Camera Viewfinder */}
        <div className="relative w-full h-[300px] sm:h-[360px] rounded-2xl overflow-hidden bg-black border border-zinc-800 flex items-center justify-center shadow-2xl">
          <div id="in-chat-barcode-reader" className="w-full h-full [&_video]:w-full [&_video]:h-full [&_video]:object-cover" />

          {/* Laser Line Overlay */}
          {isScanning && !error && (
            <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-0.5 bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_16px_#22d3ee] pointer-events-none animate-pulse" />
          )}

          {/* Corner Viewfinder Guides */}
          <div className="absolute inset-4 sm:inset-6 pointer-events-none border-2 border-cyan-400/30 rounded-2xl flex flex-col justify-between p-2">
            <div className="flex justify-between">
              <span className="w-6 h-6 border-t-2 border-l-2 border-cyan-400 rounded-tl-lg" />
              <span className="w-6 h-6 border-t-2 border-r-2 border-cyan-400 rounded-tr-lg" />
            </div>
            <div className="flex justify-between">
              <span className="w-6 h-6 border-b-2 border-l-2 border-cyan-400 rounded-bl-lg" />
              <span className="w-6 h-6 border-b-2 border-r-2 border-cyan-400 rounded-br-lg" />
            </div>
          </div>

          {/* 1-Click AI Label / Photo Scan Button overlaid at bottom of viewfinder! */}
          <button
            type="button"
            onClick={handleAiPhotoCapture}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 text-black font-bold text-xs shadow-xl flex items-center gap-1.5 whitespace-nowrap active:scale-95 transition-all"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{isScanning ? '📸 Foto machen (KI liest Etikett & Barcode)' : '📸 Produkt-Foto aufnehmen / wählen'}</span>
          </button>
        </div>

        {error && (
          <div className="mt-2.5 w-full p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Universal Barcode OR Product Name Search Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (manualCode.trim()) {
              const val = manualCode.trim();
              setManualCode('');
              safeStopScanner().finally(() => {
                onDetectedCode(val);
              });
            }
          }}
          className="mt-3 w-full flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Barcode ODER Produktname (z.B. Alnatura Ziegenjoghurt)..."
              className="w-full bg-zinc-900 border border-zinc-700 focus:border-cyan-500 rounded-xl pl-8 pr-3 py-2.5 text-xs text-white placeholder-zinc-500 outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={!manualCode.trim()}
            className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-black font-bold text-xs transition-colors shrink-0"
          >
            Prüfen
          </button>
        </form>

        {/* Footer info */}
        <div className="mt-2.5 w-full flex items-center justify-between text-[11px] text-zinc-400 px-1">
          <span className="flex items-center gap-1.5 text-zinc-300 font-medium">
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            <span>GS1-Prüfsumme + günstigere Supermarkt-Alternativen</span>
          </span>
          <button
            onClick={() => { safeStopScanner(); onClose(); }}
            className="text-xs text-zinc-200 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 px-3.5 py-1.5 rounded-lg transition-colors"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
}
