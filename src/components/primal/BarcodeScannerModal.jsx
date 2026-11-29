import React, { useState, useEffect, useRef } from 'react';
import { getApiBaseUrl } from '../../services/apiConfig';
const API_BASE = getApiBaseUrl();
import { QrCode, Search, AlertTriangle, ShieldCheck, BookOpen, MapPin, Sparkles, X, ChevronRight, ExternalLink, Flame, Check, Camera, Type, Zap, Scale } from 'lucide-react';
import { getBiochemicalProfile, scaleBiochemicalValues } from '../../services/deepNutritionService';

export default function BarcodeScannerModal({ isOpen, onClose, onOpenMapWithStore, onAddToTracker }) {
  const [barcodeInput, setBarcodeInput] = useState('');
  const [scanMode, setScanMode] = useState('text'); // 'text' | 'camera'
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const scannerRef = useRef(null);
  const [isLoading, setIsLoading] = useState(false);
  const [productData, setProductData] = useState(null);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState('nutrition'); // Default to nutrition/laboratory
  const [activePortionObj, setActivePortionObj] = useState(null);
  const [portionMultiplier, setPortionMultiplier] = useState(1);
  const [currentGrams, setCurrentGrams] = useState(100);
  const [isAddedToast, setIsAddedToast] = useState(false);

  // Reset or initialize state when opening modal + Escape key support
  useEffect(() => {
    if (!isOpen) {
      setProductData(null);
      setError(null);
      setBarcodeInput('');
      setIsAddedToast(false);
      setPortionMultiplier(1);
      setActivePortionObj(null);
      setCurrentGrams(100);
      return;
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        stopCamera();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const getSavedCoords = () => {
    try {
      const saved = localStorage.getItem('aura_user_coords');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Number.isFinite(Number(parsed?.lat)) && Number.isFinite(Number(parsed?.lon))) {
          return { lat: Number(parsed.lat), lon: Number(parsed.lon) };
        }
      }
    } catch (e) {}
    return { lat: 54.5571, lon: 9.4022 };
  };

  const isValidGs1Barcode = (raw) => {
    const digits = String(raw || '').trim();
    if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(digits)) return false;
    let sum = 0;
    for (let i = 0; i < digits.length - 1; i++) {
      const num = parseInt(digits[digits.length - 2 - i], 10);
      sum += (i % 2 === 0) ? num * 3 : num;
    }
    const expectedCheck = (10 - (sum % 10)) % 10;
    return expectedCheck === parseInt(digits[digits.length - 1], 10);
  };

  const handleScanOrSubmit = async (codeToSearch) => {
    const code = (codeToSearch || barcodeInput || '').trim();
    if (!code) return;

    setIsLoading(true);
    setError(null);
    setProductData(null);
    setIsAddedToast(false);

    try {
      const coords = getSavedCoords();
      const res = await fetch(`${API_BASE}/api/barcode?code=${encodeURIComponent(code)}&lat=${coords.lat}&lon=${coords.lon}`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.error) {
        throw new Error(data?.message || 'Produkt konnte nicht gefunden werden. Tipp: Gib Marke + Produktname ein (z.B. Alnatura Ziegenjoghurt) oder nutze den Foto-Scan.');
      }
      setProductData(data);

      // Initialize default portion
      const profile = getBiochemicalProfile(data);
      const defaultPortion = profile.smartPortions?.[0] || { label: '100g Standard', grams: 100 };
      setActivePortionObj(defaultPortion);
      setPortionMultiplier(1);
      setCurrentGrams(defaultPortion.grams);
      setActiveTab('nutrition');
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handlePhotoUploadScan = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setIsLoading(true);
    setError(null);
    setProductData(null);
    stopCamera();
    setScanMode('text');

    try {
      const imageBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const coords = getSavedCoords();
      const res = await fetch(`${API_BASE}/api/barcode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64, lat: coords.lat, lon: coords.lon })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.error) {
        throw new Error(data?.message || 'Produkt auf dem Foto konnte nicht erkannt werden.');
      }
      setProductData(data);
      const profile = getBiochemicalProfile(data);
      const defaultPortion = profile.smartPortions?.[0] || { label: '100g Standard', grams: 100 };
      setActivePortionObj(defaultPortion);
      setPortionMultiplier(1);
      setCurrentGrams(defaultPortion.grams);
      setActiveTab('nutrition');
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSelectPortion = (portion, mult = 1) => {
    setActivePortionObj(portion);
    setPortionMultiplier(mult);
    setCurrentGrams(Math.round(portion.grams * mult));
  };

  const handleMultiplierChange = (newMult) => {
    const mult = Math.max(1, parseInt(newMult, 10) || 1);
    setPortionMultiplier(mult);
    if (activePortionObj) {
      setCurrentGrams(Math.round(activePortionObj.grams * mult));
    }
  };

  // Consecutive read stabilization state
  const scanBufferRef = useRef({ lastCode: null, count: 0 });

  // Safe Camera Lifecycle (No double getUserMedia hardware lock!)
  useEffect(() => {
    let html5QrCode = null;
    let cancelled = false;

    if (scanMode === 'camera' && isOpen && typeof window !== 'undefined') {
      const startScanner = async () => {
        try {
          scanBufferRef.current = { lastCode: null, count: 0 };

          const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
          if (cancelled) return;
          const element = document.getElementById("aura-barcode-reader");
          if (!element) return;

          html5QrCode = new Html5Qrcode("aura-barcode-reader", {
            formatsToSupport: [
              Html5QrcodeSupportedFormats.EAN_13,
              Html5QrcodeSupportedFormats.EAN_8,
              Html5QrcodeSupportedFormats.UPC_A,
              Html5QrcodeSupportedFormats.UPC_E,
              Html5QrcodeSupportedFormats.CODE_128
            ],
            useBarCodeDetectorIfSupported: true,
            verbose: false
          });
          scannerRef.current = html5QrCode;
          setIsCameraActive(true);
          setCameraError(null);

          await html5QrCode.start(
            { facingMode: "environment" },
            {
              fps: 20,
              qrbox: (vw, vh) => ({
                width: Math.min(320, Math.floor(vw * 0.85)),
                height: Math.min(160, Math.floor(vh * 0.5))
              }),
              aspectRatio: 1.777778
            },
            (decodedText) => {
              const cleaned = String(decodedText || '').trim();
              if (/^\d+$/.test(cleaned) && !isValidGs1Barcode(cleaned)) return;

              if (scanBufferRef.current.lastCode === cleaned) {
                scanBufferRef.current.count += 1;
              } else {
                scanBufferRef.current = { lastCode: cleaned, count: 1 };
                return;
              }

              if (scanBufferRef.current.count < 2) return;

              try {
                if (navigator.vibrate) navigator.vibrate([40, 30, 40]);
                const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
                const osc = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(880, audioCtx.currentTime);
                osc.frequency.exponentialRampToValueAtTime(1320, audioCtx.currentTime + 0.1);
                gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.1);
                osc.connect(gain);
                gain.connect(audioCtx.destination);
                osc.start();
                osc.stop(audioCtx.currentTime + 0.1);
              } catch(e) {}

              setBarcodeInput(cleaned);
              handleScanOrSubmit(cleaned);
              stopCamera();
              setScanMode('text');
            },
            () => {}
          );
        } catch (err) {
          console.warn("Camera start failed:", err);
          setCameraError("Kamera nicht verfügbar oder blockiert — nutze rechts daneben 'Foto-Scan' oder gib den Produktnamen ein.");
          setIsCameraActive(false);
        }
      };

      const timer = setTimeout(startScanner, 180);

      return () => {
        cancelled = true;
        clearTimeout(timer);
        if (html5QrCode && html5QrCode.isScanning) {
          html5QrCode.stop().then(() => html5QrCode.clear()).catch(() => {});
        }
      };
    }
  }, [scanMode, isOpen]);

  const stopCamera = () => {
    try {
      if (scannerRef.current && scannerRef.current.isScanning) {
        scannerRef.current.stop().then(() => {
          scannerRef.current.clear();
        }).catch(() => {});
      }
    } catch(e) {}
    setIsCameraActive(false);
  };

  const getVerdictBadge = (verdict) => {
    if (verdict === 'PRIMAL_APPROVED') {
      return (
        <span className="px-3 py-1 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-full text-xs font-semibold flex items-center gap-1.5">
          <ShieldCheck size={14} /> PRIMAL APPROVED
        </span>
      );
    }
    if (verdict === 'QUESTIONABLE') {
      return (
        <span className="px-3 py-1 bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-full text-xs font-semibold flex items-center gap-1.5">
          <AlertTriangle size={14} /> FRAGWÜRDIG
        </span>
      );
    }
    return (
      <span className="px-3 py-1 bg-rose-500/20 text-rose-400 border border-rose-500/30 rounded-full text-xs font-semibold flex items-center gap-1.5 animate-pulse">
        <AlertTriangle size={14} /> TOXIC / SEED OIL HEAVY
      </span>
    );
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-2xl bg-zinc-950/95 border border-zinc-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="p-6 border-b border-zinc-800/80 flex items-center justify-between bg-zinc-900/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-amber-500/20 to-orange-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <QrCode size={22} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white tracking-wide flex items-center gap-2">
                Aura Deep-Science Scanner <Sparkles size={16} className="text-amber-400" />
              </h2>
              <p className="text-xs text-zinc-400">Barcode-Scan & Zelluläre Toxizitätsanalyse</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800/60 transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Mode Selector */}
        <div className="px-6 py-2.5 border-b border-zinc-800/60 bg-zinc-900/40 flex flex-wrap items-center gap-2">
          <button
            onClick={() => { stopCamera(); setScanMode('text'); }}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all ${
              scanMode === 'text'
                ? 'bg-amber-500 text-black shadow-md shadow-amber-500/20 font-bold'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800/50'
            }`}
          >
            <Type size={14} /> Barcode / Produktname
          </button>
          <button
            onClick={() => setScanMode('camera')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all ${
              scanMode === 'camera'
                ? 'bg-amber-500 text-black shadow-md shadow-amber-500/20 font-bold'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800/50'
            }`}
          >
            <Camera size={14} /> Live Kamera-Scan
          </button>
          <label className="px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 cursor-pointer transition-all">
            <Camera size={14} /> 📸 Foto-Scan (Etikett & Barcode)
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handlePhotoUploadScan}
              className="hidden"
            />
          </label>
        </div>

        {/* Input Bar or Camera Viewfinder */}
        {scanMode === 'camera' ? (
          <div className="p-4 border-b border-zinc-800/50 bg-black flex flex-col items-center justify-center">
            <div id="aura-barcode-reader" className="w-full max-w-sm rounded-2xl overflow-hidden border border-amber-500/50 shadow-lg" />
            {cameraError && (
              <p className="text-xs text-rose-400 mt-2 text-center max-w-sm">{cameraError}</p>
            )}
            <p className="text-[11px] text-zinc-400 mt-2">Halte den Produkt-Barcode ruhig vor deine Kamera oder nutze oben „📸 Foto-Scan“</p>
          </div>
        ) : (
          <div className="p-6 border-b border-zinc-800/50 bg-zinc-900/30">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  type="text"
                  placeholder="Barcode ODER Produktname (z.B. Alnatura Ziegenjoghurt)..."
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleScanOrSubmit()}
                  className="w-full bg-zinc-900/90 border border-zinc-700/60 rounded-xl px-4 py-3 pr-10 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500/70 focus:ring-1 focus:ring-amber-500/50 transition-all"
                />
                {barcodeInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setBarcodeInput('');
                      setProductData(null);
                      setError(null);
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white p-1 rounded-full hover:bg-zinc-800"
                    title="Eingabe leeren"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
              <button
                onClick={() => handleScanOrSubmit()}
                disabled={isLoading || !barcodeInput.trim()}
                className="px-6 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-black font-semibold text-sm transition-all shadow-lg shadow-amber-500/20 disabled:opacity-50 flex items-center gap-2"
              >
                {isLoading ? (
                  <div className="w-5 h-5 border-2 border-black border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <Search size={18} /> Scannen
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-sm flex items-center gap-3">
              <AlertTriangle size={20} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {isLoading && (
            <div className="py-16 text-center space-y-4">
              <div className="w-12 h-12 mx-auto border-3 border-amber-500 border-t-transparent rounded-full animate-spin" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-white">Analysiere Biochemie & Inhaltsstoffe...</p>
                <p className="text-xs text-zinc-400">Zelluläre Mechanismen & Studien werden abgefragt</p>
              </div>
            </div>
          )}

          {productData && (
            <div className="space-y-6 animate-in fade-in duration-300">
              {/* Product Header Card */}
              <div className="p-5 rounded-2xl bg-zinc-900/60 border border-zinc-800 flex gap-4 items-center">
                {productData.imageUrl && (
                  <img 
                    src={productData.imageUrl} 
                    alt={productData.name} 
                    className="w-20 h-20 object-contain rounded-xl bg-white/5 p-1 border border-zinc-700/50"
                  />
                )}
                <div className="flex-1">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs font-mono text-zinc-400 uppercase tracking-wider">{productData.brand || 'Markenprodukt'}</span>
                    {getVerdictBadge(productData.science?.verdict)}
                  </div>
                  <h3 className="text-lg font-bold text-white">{productData.name}</h3>
                  <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-zinc-400">
                    <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-zinc-800/80 border border-zinc-700/50">
                      <div className={`w-2.5 h-2.5 rounded-full animate-pulse ${
                        (productData.science?.auraScore || 0) >= 80 ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' :
                        (productData.science?.auraScore || 0) >= 40 ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]' :
                        'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)]'
                      }`} />
                      <span className="text-amber-400 font-bold">Aura-Score: {productData.science?.auraScore || 0}/100</span>
                    </div>
                    {productData.novaGroup && (
                      <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300">NOVA {productData.novaGroup}</span>
                    )}
                    {productData.nutrients?.calories && (
                      <span className="px-2 py-0.5 rounded bg-zinc-800/80 text-orange-300 font-semibold">{productData.nutrients.calories}</span>
                    )}
                    {productData.nutrients?.protein && (
                      <span className="px-2 py-0.5 rounded bg-zinc-800/80 text-emerald-300">{productData.nutrients.protein}</span>
                    )}
                    {productData.nutrients?.fat && (
                      <span className="px-2 py-0.5 rounded bg-zinc-800/80 text-amber-300">{productData.nutrients.fat}</span>
                    )}
                    {onAddToTracker && (
                      <button
                        onClick={() => {
                          const profile = getBiochemicalProfile(productData);
                          const scaled = scaleBiochemicalValues(profile, currentGrams);
                          onAddToTracker({
                            name: `${productData.name} (${currentGrams}g)`,
                            calories: scaled.calories,
                            protein: scaled.protein,
                            fat: scaled.fat,
                            carbs: scaled.carbs,
                            isClean: (productData.science?.auraScore || 0) >= 70
                          });
                          setIsAddedToast(true);
                          setTimeout(() => setIsAddedToast(false), 2000);
                        }}
                        className="ml-auto px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-black text-xs font-black flex items-center gap-1.5 shadow-md shadow-amber-500/20 active:scale-95 transition-all"
                        title="Zu Kalorien & Makro-Log hinzufügen"
                      >
                        <Check size={14} /> + In Tracker ({currentGrams}g)
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Detected Toxins Pill List */}
              {productData.detectedToxins && productData.detectedToxins.length > 0 && (
                <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20">
                  <p className="text-xs font-semibold text-rose-400 mb-2 uppercase tracking-wider flex items-center gap-1.5">
                    <AlertTriangle size={14} /> Erkannte Problemstoffe:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {productData.detectedToxins.map((toxin, i) => {
                      const label = typeof toxin === 'string' ? toxin : (toxin?.label || toxin?.name || toxin?.code || 'Zusatzstoff');
                      const tip = typeof toxin === 'object' && toxin ? [toxin.risk, toxin.impact].filter(Boolean).join(' — ') : '';
                      return (
                        <span key={i} title={tip} className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 text-xs font-medium border border-rose-500/30">
                          {label}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Tab Navigation */}
              <div className="flex border-b border-zinc-800 gap-2 overflow-x-auto no-scrollbar">
                {[
                  { id: 'nutrition', label: '3-Säulen Labor & Vitamine', icon: Zap },
                  { id: 'summary', label: 'Zellwirkung & Zutaten', icon: AlertTriangle },
                  { id: 'hormones', label: 'Hormon- & Vitalitäts-Index', icon: Sparkles },
                  { id: 'studies', label: 'Studien & Quellen', icon: BookOpen },
                  { id: 'alternatives', label: 'Clean Alternativen & Stores', icon: MapPin },
                ].map(tab => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      className={`pb-3 px-3 text-xs font-semibold flex items-center gap-2 border-b-2 transition-all ${
                        activeTab === tab.id
                          ? 'border-amber-400 text-amber-400'
                          : 'border-transparent text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Icon size={14} />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Tab: 3-Column Biochemical Laboratory & Vitamins */}
              {activeTab === 'nutrition' && (() => {
                const profile = getBiochemicalProfile(productData);
                const scaled = scaleBiochemicalValues(profile, currentGrams);
                return (
                  <div className="space-y-4 text-xs">
                    {/* Dynamic 1-Click Smart Portion Pills & Multiplier Stepper */}
                    <div className="p-3 bg-zinc-900/60 border border-zinc-800 rounded-2xl space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                          <Scale size={13} /> Portionsgröße wählen:
                        </span>

                        {/* Multiplier Stepper (Anzahl: - 1 +) */}
                        <div className="flex items-center gap-1.5 bg-black/60 border border-zinc-700/80 rounded-xl px-2 py-1">
                          <span className="text-[10px] text-zinc-400 font-semibold uppercase">Anzahl:</span>
                          <button
                            type="button"
                            onClick={() => handleMultiplierChange(portionMultiplier - 1)}
                            className="w-5 h-5 rounded bg-zinc-800 text-white font-bold flex items-center justify-center hover:bg-zinc-700 text-xs"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min="1"
                            value={portionMultiplier}
                            onChange={(e) => handleMultiplierChange(e.target.value)}
                            className="w-7 bg-transparent text-center text-amber-400 font-bold font-mono text-xs focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleMultiplierChange(portionMultiplier + 1)}
                            className="w-5 h-5 rounded bg-zinc-800 text-white font-bold flex items-center justify-center hover:bg-zinc-700 text-xs"
                          >
                            +
                          </button>
                          <span className="text-[10px] text-amber-300 font-medium">({currentGrams}g)</span>
                        </div>
                      </div>

                      {/* Portion Pills */}
                      <div className="flex flex-wrap gap-1.5 items-center">
                        {scaled.smartPortions?.map(p => {
                          const isSelected = activePortionObj?.label === p.label;
                          return (
                            <button
                              key={p.label}
                              type="button"
                              onClick={() => handleSelectPortion(p, portionMultiplier)}
                              className={`px-2.5 py-1.5 rounded-xl font-medium text-xs transition-all ${
                                isSelected
                                  ? 'bg-amber-500 text-black font-bold shadow-md shadow-amber-500/20'
                                  : 'bg-zinc-800/80 text-zinc-300 hover:text-white border border-zinc-700/60'
                              }`}
                            >
                              {p.label}
                            </button>
                          );
                        })}

                        {/* Custom Gram Input */}
                        <div className="flex items-center gap-1 ml-auto bg-black/60 border border-zinc-700/80 rounded-xl px-2 py-1">
                          <span className="text-[10px] text-zinc-400 font-medium">Frei:</span>
                          <input
                            type="number"
                            min="1"
                            value={currentGrams}
                            onChange={(e) => {
                              const g = Math.max(1, parseInt(e.target.value, 10) || 1);
                              setCurrentGrams(g);
                              setActivePortionObj(null);
                            }}
                            className="w-12 bg-transparent text-right text-amber-400 font-mono text-xs font-bold focus:outline-none"
                          />
                          <span className="text-[10px] text-zinc-400">g</span>
                        </div>
                      </div>
                    </div>

                    {/* 3-Column Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {/* Col 1 */}
                      <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-3 space-y-1.5">
                        <span className="text-[11px] font-bold text-amber-400 flex items-center gap-1 border-b border-zinc-800 pb-1">
                          <Flame size={12} /> Nährwerte ({currentGrams}g)
                        </span>
                        <div className="flex justify-between py-0.5 border-b border-zinc-800/40">
                          <span className="text-zinc-400">Brennwert</span>
                          <span className="font-mono text-zinc-200">{scaled.brennwertKj} kJ</span>
                        </div>
                        <div className="flex justify-between py-0.5 border-b border-zinc-800/40 font-bold text-white">
                          <span>Kalorien</span>
                          <span className="font-mono text-amber-400">{scaled.calories} kcal</span>
                        </div>
                        <div className="flex justify-between py-0.5 border-b border-zinc-800/40">
                          <span className="text-zinc-400">Protein</span>
                          <span className="font-mono text-emerald-400 font-bold">{scaled.protein} g</span>
                        </div>
                        <div className="flex justify-between py-0.5 border-b border-zinc-800/40">
                          <span className="text-zinc-400">Fett</span>
                          <span className="font-mono text-amber-400 font-bold">{scaled.fat} g</span>
                        </div>
                        <div className="flex justify-between py-0.5 border-b border-zinc-800/40">
                          <span className="text-zinc-400">Kohlenhydrate</span>
                          <span className="font-mono text-blue-400 font-bold">{scaled.carbs} g</span>
                        </div>
                        <div className="flex justify-between py-0.5 text-zinc-400">
                          <span>Cholesterin</span>
                          <span className="font-mono text-zinc-300">{scaled.cholesterol} mg</span>
                        </div>
                      </div>

                      {/* Col 2 */}
                      <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-3 space-y-1.5">
                        <span className="text-[11px] font-bold text-purple-400 flex items-center gap-1 border-b border-zinc-800 pb-1">
                          <Sparkles size={12} /> Vitamine
                        </span>
                        <div className="flex justify-between py-0.5 border-b border-zinc-800/40">
                          <span className="text-zinc-400">Vitamin A (Retinol)</span>
                          <span className="font-mono text-zinc-200">{scaled.vitamins.vitA} µg</span>
                        </div>
                        <div className="flex justify-between py-0.5 border-b border-zinc-800/40">
                          <span className="text-zinc-400">Vitamin D3</span>
                          <span className="font-mono text-zinc-200">{scaled.vitamins.vitD} µg</span>
                        </div>
                        <div className="flex justify-between py-0.5 border-b border-zinc-800/40">
                          <span className="text-zinc-400">Vitamin C</span>
                          <span className="font-mono text-zinc-200">{scaled.vitamins.vitC} mg</span>
                        </div>
                        <div className="flex justify-between py-0.5 border-b border-zinc-800/40">
                          <span className="text-zinc-400">Vitamin E</span>
                          <span className="font-mono text-zinc-200">{scaled.vitamins.vitE} mg</span>
                        </div>
                        <div className="flex justify-between py-0.5 border-b border-zinc-800/40">
                          <span className="text-zinc-400 font-semibold text-purple-300">Vitamin B12</span>
                          <span className="font-mono font-bold text-purple-300">{scaled.vitamins.vitB12} µg</span>
                        </div>
                        <div className="flex justify-between py-0.5 text-zinc-400">
                          <span className="text-zinc-300">Cholin (Fokus)</span>
                          <span className="font-mono font-bold text-amber-300">{scaled.vitamins.cholin} mg</span>
                        </div>
                      </div>

                      {/* Col 3 */}
                      <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-3 space-y-1.5">
                        <span className="text-[11px] font-bold text-emerald-400 flex items-center gap-1 border-b border-zinc-800 pb-1">
                          <Zap size={12} /> Mineralstoffe
                        </span>
                        <div className="flex justify-between py-0.5 border-b border-zinc-800/40">
                          <span className="text-zinc-400 font-semibold text-emerald-300">Magnesium</span>
                          <span className="font-mono font-bold text-emerald-300">{scaled.minerals.magnesium} mg</span>
                        </div>
                        <div className="flex justify-between py-0.5 border-b border-zinc-800/40">
                          <span className="text-zinc-400 font-semibold text-emerald-300">Zink</span>
                          <span className="font-mono font-bold text-emerald-300">{scaled.minerals.zink} mg</span>
                        </div>
                        <div className="flex justify-between py-0.5 border-b border-zinc-800/40">
                          <span className="text-zinc-400">Eisen {scaled.minerals.isHemeIron ? '(Häm)' : ''}</span>
                          <span className="font-mono text-zinc-200">{scaled.minerals.eisen} mg</span>
                        </div>
                        <div className="flex justify-between py-0.5 border-b border-zinc-800/40">
                          <span className="text-zinc-400">Kalium</span>
                          <span className="font-mono text-zinc-200">{scaled.minerals.kalium} mg</span>
                        </div>
                        <div className="flex justify-between py-0.5 border-b border-zinc-800/40">
                          <span className="text-zinc-400">Kalzium</span>
                          <span className="font-mono text-zinc-200">{scaled.minerals.kalzium} mg</span>
                        </div>
                        <div className="flex justify-between py-0.5 text-zinc-400">
                          <span>Selen / Kupfer</span>
                          <span className="font-mono text-zinc-200">{scaled.minerals.selen} µg</span>
                        </div>
                      </div>
                    </div>

                    {/* Direct Eintragen Button in Nutrition Tab */}
                    {onAddToTracker && (
                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            onAddToTracker({
                              name: `${productData.name} (${currentGrams}g)`,
                              calories: scaled.calories,
                              protein: scaled.protein,
                              fat: scaled.fat,
                              carbs: scaled.carbs,
                              isClean: (productData.science?.auraScore || 0) >= 70
                            });
                            setIsAddedToast(true);
                            setTimeout(() => setIsAddedToast(false), 2000);
                          }}
                          className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-black font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 active:scale-95 transition-all"
                        >
                          <Check size={18} />
                          <span>Jetzt eintragen ({currentGrams}g • {scaled.calories} kcal)</span>
                        </button>
                        {isAddedToast && (
                          <p className="text-center text-xs text-emerald-400 font-bold mt-1.5 animate-bounce">
                            ✓ Erfolgreich ins Ernährungstagebuch eingetragen!
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Tab: Cellular Breakdown */}
              {activeTab === 'summary' && (
                <div className="space-y-4 text-sm">
                  {/* Detailed Ingredients Breakdown List */}
                  {productData.science?.ingredientsBreakdown && productData.science.ingredientsBreakdown.length > 0 && (
                    <div className="p-4 rounded-2xl bg-zinc-900/50 border border-zinc-800 space-y-2.5">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                        <Sparkles size={14} /> Einzelne Zutaten im Detail-Scan:
                      </h4>
                      <div className="space-y-2">
                        {productData.science.ingredientsBreakdown.map((item, idx) => (
                          <div key={idx} className="p-2.5 rounded-xl bg-zinc-900/80 border border-zinc-800/80 flex flex-col gap-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-white">{item.name}</span>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                item.status === 'TOXIC' ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' :
                                item.status === 'SUSPECT' ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' :
                                'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                              }`}>
                                {item.status}
                              </span>
                            </div>
                            <p className="text-[11px] text-zinc-400 leading-snug">{item.explanation}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Pros & Cons Grid */}
                  {productData.science?.ingredientsProsAndCons && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-xs space-y-1.5">
                        <span className="font-bold text-emerald-400 flex items-center gap-1.5">
                          <ShieldCheck size={14} /> Vorteile & Nährstoff-Dichte:
                        </span>
                        <ul className="space-y-1 list-disc list-inside text-zinc-300">
                          {productData.science.ingredientsProsAndCons.pros?.map((p, idx) => (
                            <li key={idx}>{p}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-xs space-y-1.5">
                        <span className="font-bold text-rose-400 flex items-center gap-1.5">
                          <AlertTriangle size={14} /> Nachteile / Antinährstoffe:
                        </span>
                        <ul className="space-y-1 list-disc list-inside text-zinc-300">
                          {productData.science.ingredientsProsAndCons.cons?.map((c, idx) => (
                            <li key={idx}>{c}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}

                  <div className="p-4 rounded-2xl bg-zinc-900/40 border border-zinc-800">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-amber-400 mb-2 flex items-center gap-2">
                      <Sparkles size={14} /> Zellulärer Mechanismus (Biochemie)
                    </h4>
                    <p className="text-zinc-300 leading-relaxed text-xs sm:text-sm">
                      {productData.science?.cellularMechanism}
                    </p>
                  </div>

                  {productData.science?.healthMinistryWarnings && (
                    <div className="p-4 rounded-2xl bg-zinc-900/40 border border-zinc-800">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-orange-400 mb-2">
                        Behörden- & EFSA-Einstufung
                      </h4>
                      <p className="text-zinc-300 leading-relaxed text-xs">
                        {productData.science?.healthMinistryWarnings}
                      </p>
                    </div>
                  )}

                  {productData.science?.ancestralPerspective && (
                    <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/10 to-transparent border border-amber-500/20">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300 mb-2">
                        Ancestrale Einordnung (Aajonus Vonderplanitz & Weston A. Price)
                      </h4>
                      <p className="text-zinc-200 text-xs leading-relaxed">
                        {String(productData.science.ancestralPerspective).replace(/^["„“]+|["“”]+$/g, '')}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Tab: Hormones & Vitality Index */}
              {activeTab === 'hormones' && (
                <div className="space-y-4 text-xs">
                  <div className="p-5 rounded-2xl bg-zinc-900/60 border border-zinc-800 space-y-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-2">
                      <Sparkles size={16} /> Hormon- & Steroidsynthese-Einfluss:
                    </h4>
                    <p className="text-sm font-semibold text-white leading-relaxed">
                      {productData.science?.hormoneIndex?.testosteroneImpact || 'Keine hormonelle Dysregulation erkannt.'}
                    </p>
                    <p className="text-zinc-400 leading-relaxed border-t border-zinc-800 pt-2">
                      {productData.science?.hormoneIndex?.vitalitySummary || 'Stabilisiert Energie- und Dopaminlevel.'}
                    </p>
                  </div>
                </div>
              )}

              {/* Tab: Studies */}
              {activeTab === 'studies' && (
                <div className="space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-400">Wissenschaftliche Studien & PubMed-Quellen (auf Deutsch erklärt):</h4>
                  {productData.science?.scientificStudies?.map((study, idx) => {
                    const displayTitle = study.titleDe || study.title;
                    const doiClean = study.doi ? study.doi.replace(/^(doi:|pmid:|\s+)/gi, '').trim() : '';
                    const studyUrl = study.url
                      ? study.url
                      : study.pmid
                        ? `https://pubmed.ncbi.nlm.nih.gov/${study.pmid}/`
                        : doiClean.startsWith('10.')
                          ? `https://doi.org/${doiClean}`
                          : (doiClean.match(/^\d+$/) ? `https://pubmed.ncbi.nlm.nih.gov/${doiClean}/` : `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent((displayTitle || study.journal) + ' ' + study.finding)}`);

                    return (
                      <div key={idx} className="p-4 rounded-2xl bg-zinc-900/60 border border-zinc-800 space-y-2 hover:border-amber-500/40 transition-colors">
                        <div className="flex items-start justify-between text-xs gap-2">
                          <div>
                            <span className="font-bold text-amber-400 block">
                              {study.journal}
                              {Number(study.citedBy) > 0 ? ` • ${study.citedBy} Zitate` : ''}
                            </span>
                            {displayTitle && (
                              <span className="font-semibold text-white block mt-0.5 leading-snug">{displayTitle}</span>
                            )}
                          </div>
                          <a
                            href={studyUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 font-mono text-[11px] flex items-center gap-1.5 transition-all border border-amber-500/20"
                            title="Originalquelle auf PubMed öffnen"
                          >
                            <span>{study.pmid ? `Quelle (PMID ${study.pmid})` : 'Quelle öffnen'}</span>
                            <ExternalLink size={12} />
                          </a>
                        </div>
                        <p className="text-xs text-zinc-300 leading-relaxed">{study.finding}</p>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Tab: Alternatives */}
              {activeTab === 'alternatives' && (
                <div className="space-y-4">
                  <p className="text-xs text-zinc-400">
                    💰 <strong className="text-emerald-300">Günstigere & saubere Alternativen</strong> aus Supermärkten und Bio-Märkten in deiner direkten Umgebung:
                  </p>
                  <div className="grid gap-3">
                    {(productData.cheaperAlternatives || productData.science?.cleanAlternatives || []).map((alt, idx) => (
                      <div key={idx} className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex flex-col justify-between gap-3">
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <h5 className="font-bold text-white text-sm flex items-center gap-2">
                              <ShieldCheck size={16} className="text-emerald-400 shrink-0" />
                              <span>{alt.name}</span>
                            </h5>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {alt.savingsBadge && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                                  {alt.savingsBadge}
                                </span>
                              )}
                              {alt.estimatedPrice && (
                                <span className="px-2.5 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono text-xs font-extrabold">
                                  {alt.estimatedPrice}
                                </span>
                              )}
                            </div>
                          </div>
                          <p className="text-xs text-emerald-200/85 mt-1.5 leading-relaxed">{alt.whyBetter}</p>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-emerald-500/15 text-xs">
                          <span className="text-zinc-300 flex items-center gap-1.5">
                            <MapPin size={13} className="text-amber-400 shrink-0" />
                            <span>
                              {alt.storeName || alt.whereToBuy}
                              {alt.distanceKm !== null && alt.distanceKm !== undefined ? ` • ${alt.distanceKm} km entfernt` : ''}
                              {alt.address ? ` (${alt.address})` : ''}
                            </span>
                          </span>
                          <div className="flex items-center gap-3">
                            {alt.mapsUrl && (
                              <a
                                href={alt.mapsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-emerald-400 hover:text-emerald-300 flex items-center gap-1 font-bold"
                              >
                                Google Maps <ExternalLink size={12} />
                              </a>
                            )}
                            {onOpenMapWithStore && (
                              <button 
                                onClick={() => onOpenMapWithStore(alt.storeName || alt.whereToBuy)}
                                className="text-amber-400 hover:text-amber-300 flex items-center gap-1 font-semibold"
                              >
                                In Karte öffnen <ChevronRight size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
