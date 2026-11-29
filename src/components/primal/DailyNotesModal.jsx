import React, { useState, useEffect, useRef } from 'react';
import {
  BookOpen, X, ChevronLeft, ChevronRight, Flame, Sparkles, Plus, Trash2, Edit3,
  Check, Target, TrendingDown, TrendingUp, Utensils, FileText, Search, Zap,
  QrCode, Camera, MapPin, ExternalLink, Loader2, ShieldCheck, AlertTriangle
} from 'lucide-react';
import { getApiBaseUrl } from '../../services/apiConfig';
import { getBiochemicalProfile, scaleBiochemicalValues } from '../../services/deepNutritionService';

const API_BASE = getApiBaseUrl();

const MICRO_TARGETS = {
  vitamins: [
    { key: 'vitA', label: 'Vitamin A (Retinol)', unit: 'µg', target: 900 },
    { key: 'vitD', label: 'Vitamin D3', unit: 'µg', target: 20 },
    { key: 'vitE', label: 'Vitamin E', unit: 'mg', target: 15 },
    { key: 'vitC', label: 'Vitamin C', unit: 'mg', target: 100 },
    { key: 'vitB1', label: 'Vitamin B1 (Thiamin)', unit: 'mg', target: 1.2 },
    { key: 'vitB2', label: 'Vitamin B2 (Riboflavin)', unit: 'mg', target: 1.4 },
    { key: 'vitB6', label: 'Vitamin B6', unit: 'mg', target: 1.6 },
    { key: 'vitB12', label: 'Vitamin B12', unit: 'µg', target: 4.0 },
    { key: 'folat', label: 'Folat (B9)', unit: 'µg', target: 300 },
    { key: 'cholin', label: 'Cholin (Gehirn & Leber)', unit: 'mg', target: 550 }
  ],
  minerals: [
    { key: 'magnesium', label: 'Magnesium', unit: 'mg', target: 400 },
    { key: 'zink', label: 'Zink', unit: 'mg', target: 15 },
    { key: 'eisen', label: 'Eisen', unit: 'mg', target: 12 },
    { key: 'kalium', label: 'Kalium', unit: 'mg', target: 4000 },
    { key: 'kalzium', label: 'Kalzium', unit: 'mg', target: 1000 },
    { key: 'phosphor', label: 'Phosphor', unit: 'mg', target: 700 },
    { key: 'selen', label: 'Selen', unit: 'µg', target: 70 },
    { key: 'kupfer', label: 'Kupfer', unit: 'mg', target: 1.2 },
    { key: 'chlorid', label: 'Chlorid / Elektrolyte', unit: 'mg', target: 2300 }
  ]
};

function parseGramsFromMeal(meal) {
  if (Number(meal.grams) > 0) return Number(meal.grams);
  if (typeof meal.amount === 'string') {
    const parenMatch = meal.amount.match(/\((\d+(?:[.,]\d+)?)\s*g\)/i);
    if (parenMatch) return parseFloat(parenMatch[1].replace(',', '.')) || 100;
    const directMatch = meal.amount.match(/(\d+(?:[.,]\d+)?)\s*(?:g|ml)\b/i);
    if (directMatch) return parseFloat(directMatch[1].replace(',', '.')) || 100;
  }
  if (typeof meal.name === 'string') {
    const nameMatch = meal.name.match(/\((\d+(?:[.,]\d+)?)\s*g\)/i);
    if (nameMatch) return parseFloat(nameMatch[1].replace(',', '.')) || 100;
  }
  return 100;
}

function parseMacroVal(val, fallback = 0) {
  if (val === 0 || val === '0') return 0;
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  if (typeof val === 'string') {
    const m = val.replace(',', '.').match(/-?\d+(?:\.\d+)?/);
    if (m) return parseFloat(m[0]);
  }
  return fallback;
}

function isValidGs1Barcode(raw) {
  const digits = String(raw || '').trim();
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length - 1; i++) {
    const num = parseInt(digits[digits.length - 2 - i], 10);
    sum += (i % 2 === 0) ? num * 3 : num;
  }
  const expectedCheck = (10 - (sum % 10)) % 10;
  return expectedCheck === parseInt(digits[digits.length - 1], 10);
}

export default function DailyNotesModal({ isOpen, onClose, userProfile }) {
  const [dayOffset, setDayOffset] = useState(0);
  const [activeSection, setActiveSection] = useState('all'); // 'all' | 'meals' | 'micros' | 'notebook'
  const [meals, setMeals] = useState([]);
  const [noteText, setNoteText] = useState('');
  const [noteSavedAt, setNoteSavedAt] = useState('');

  // Editable Targets
  const [isEditingTargets, setIsEditingTargets] = useState(false);
  const [targets, setTargets] = useState({
    dailyGoalKcal: 2400,
    maintenanceTdeeKcal: 2650,
    proteinG: 170,
    fatG: 85,
    carbsG: 220
  });

  // Inline Meal Edit State
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState({
    name: '',
    grams: 100,
    baseGrams: 100,
    baseCalories: 100,
    baseProtein: 0,
    baseFat: 0,
    baseCarbs: 0,
    calories: 100,
    protein: 0,
    fat: 0,
    carbs: 0,
    category: 'Mittagessen'
  });

  // Quick Add Food State
  const [showAddForm, setShowAddForm] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const [searchHits, setSearchHits] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const searchSeqRef = useRef(0);
  const [newMeal, setNewMeal] = useState({
    name: '',
    grams: 100,
    base100Kcal: null,
    base100Prot: null,
    base100Fat: null,
    base100Carbs: null,
    calories: '',
    protein: '',
    fat: '',
    carbs: '',
    category: 'Mittagessen'
  });

  // Integrated Barcode & Photo Scanner inside /notes!
  const [showScannerPanel, setShowScannerPanel] = useState(false);
  const [isLiveCamOpen, setIsLiveCamOpen] = useState(false);
  const [camError, setCamError] = useState(null);
  const [scanInput, setScanInput] = useState('');
  const [isScanLoading, setIsScanLoading] = useState(false);
  const [scanError, setScanError] = useState(null);
  const [scannedProduct, setScannedProduct] = useState(null);
  const [scanGrams, setScanGrams] = useState(100);
  const [scanCategory, setScanCategory] = useState('Mittagessen');
  const scannerInstanceRef = useRef(null);
  const scanBufferRef = useRef({ lastCode: null, count: 0 });

  // Compute dateKey (YYYY-MM-DD) & human label
  const selectedDate = new Date();
  selectedDate.setDate(selectedDate.getDate() + dayOffset);
  const dateKey = selectedDate.toISOString().split('T')[0];
  const dateLabel =
    dayOffset === 0
      ? `Heute, ${selectedDate.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: 'short' })}`
      : dayOffset === -1
        ? `Gestern, ${selectedDate.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: 'short' })}`
        : selectedDate.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });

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

  const stopLiveCamera = () => {
    try {
      if (scannerInstanceRef.current && scannerInstanceRef.current.isScanning) {
        scannerInstanceRef.current.stop().then(() => scannerInstanceRef.current?.clear()).catch(() => {});
      }
    } catch (e) {}
    setIsLiveCamOpen(false);
  };

  // Load Targets from userProfile + custom overrides
  useEffect(() => {
    try {
      const weight = Number(userProfile?.weightKg) || 80;
      const height = Number(userProfile?.heightCm) || 180;
      const age = Number(userProfile?.age) || 26;
      const pal = parseFloat(userProfile?.pal) || 1.6;
      const bmr = Math.round(10 * weight + 6.25 * height - 5 * age + 5);
      const calcTdee = Math.round(bmr * pal);
      const profileGoal = Number(userProfile?.targetCalories || userProfile?.customMacros?.calories) || 2400;
      const profileProt = Number(userProfile?.customMacros?.protein) || Math.round(weight * 2.1);
      const profileFat = Number(userProfile?.customMacros?.fat) || Math.round(weight * 1.0);
      const profileCarbs = Number(userProfile?.customMacros?.carbs) || Math.max(40, Math.round((profileGoal - profileProt * 4 - profileFat * 9) / 4));

      const savedCustom = localStorage.getItem('aura_notes_targets');
      if (savedCustom) {
        const parsed = JSON.parse(savedCustom);
        setTargets({
          dailyGoalKcal: Number(parsed.dailyGoalKcal) || profileGoal,
          maintenanceTdeeKcal: Number(parsed.maintenanceTdeeKcal) || calcTdee,
          proteinG: Number(parsed.proteinG) || profileProt,
          fatG: Number(parsed.fatG) || profileFat,
          carbsG: Number(parsed.carbsG) || profileCarbs
        });
      } else {
        setTargets({
          dailyGoalKcal: profileGoal,
          maintenanceTdeeKcal: calcTdee,
          proteinG: profileProt,
          fatG: profileFat,
          carbsG: profileCarbs
        });
      }
    } catch (e) {}
  }, [userProfile, isOpen]);

  // Load Meals & Daily Note for dateKey
  useEffect(() => {
    if (!isOpen) {
      stopLiveCamera();
      return;
    }
    const loadDayData = () => {
      try {
        const rawMeals = localStorage.getItem(`aura_meals_${dateKey}`);
        const parsed = rawMeals ? JSON.parse(rawMeals) : [];
        setMeals(Array.isArray(parsed) ? parsed : []);
      } catch (e) {
        setMeals([]);
      }
      try {
        const rawNote = localStorage.getItem(`aura_daily_notes_${dateKey}`);
        setNoteText(rawNote || '');
        setNoteSavedAt('');
      } catch (e) {
        setNoteText('');
      }
    };
    loadDayData();

    const onUpdate = () => loadDayData();
    window.addEventListener('storage', onUpdate);
    window.addEventListener('aura_meals_updated', onUpdate);
    return () => {
      window.removeEventListener('storage', onUpdate);
      window.removeEventListener('aura_meals_updated', onUpdate);
    };
  }, [dateKey, isOpen]);

  // Live Camera Barcode Scanner Lifecycle inside /notes
  useEffect(() => {
    if (!isOpen || !showScannerPanel || !isLiveCamOpen || typeof window === 'undefined') return;
    let html5QrCode = null;
    let cancelled = false;

    const startCam = async () => {
      try {
        scanBufferRef.current = { lastCode: null, count: 0 };
        setCamError(null);
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
        if (cancelled) return;
        const el = document.getElementById('aura-notes-barcode-reader');
        if (!el) return;

        html5QrCode = new Html5Qrcode('aura-notes-barcode-reader', {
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
        scannerInstanceRef.current = html5QrCode;

        await html5QrCode.start(
          { facingMode: 'environment' },
          {
            fps: 20,
            qrbox: (vw, vh) => ({
              width: Math.min(300, Math.floor(vw * 0.85)),
              height: Math.min(140, Math.floor(vh * 0.5))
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

            try { if (navigator.vibrate) navigator.vibrate([40, 30, 40]); } catch (e) {}
            stopLiveCamera();
            setScanInput(cleaned);
            executeNotesBarcodeLookup(cleaned);
          },
          () => {}
        );
      } catch (err) {
        setCamError('Kamera konnte nicht geöffnet werden – nutze rechts „📸 Foto-Scan“ oder tippe Barcode/Name ein.');
        setIsLiveCamOpen(false);
      }
    };

    const timer = setTimeout(startCam, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (html5QrCode && html5QrCode.isScanning) {
        html5QrCode.stop().then(() => html5QrCode.clear()).catch(() => {});
      }
    };
  }, [isLiveCamOpen, showScannerPanel, isOpen]);

  // Escape key handler
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (isLiveCamOpen) stopLiveCamera();
        else if (editingId) setEditingId(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isLiveCamOpen, editingId, onClose]);

  if (!isOpen) return null;

  const persistMeals = (updatedList) => {
    setMeals(updatedList);
    try {
      localStorage.setItem(`aura_meals_${dateKey}`, JSON.stringify(updatedList));
      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(new CustomEvent('aura_meals_updated', { detail: { dateKey } }));
    } catch (e) {}
  };

  const handleNoteChange = (val) => {
    setNoteText(val);
    try {
      localStorage.setItem(`aura_daily_notes_${dateKey}`, val);
      setNoteSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch (e) {}
  };

  const handleSaveTargets = () => {
    try {
      localStorage.setItem('aura_notes_targets', JSON.stringify(targets));
    } catch (e) {}
    setIsEditingTargets(false);
  };

  // === INTEGRATED BARCODE & PHOTO SCANNER ACTIONS INSIDE /NOTES ===
  const executeNotesBarcodeLookup = async (overrideCode) => {
    const q = String(overrideCode !== undefined ? overrideCode : scanInput).trim();
    if (!q) return;
    setIsScanLoading(true);
    setScanError(null);
    setScannedProduct(null);
    try {
      const coords = getSavedCoords();
      const res = await fetch(`${API_BASE}/api/barcode?code=${encodeURIComponent(q)}&lat=${coords.lat}&lon=${coords.lon}`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.error) {
        throw new Error(data?.error || data?.message || 'Produkt nicht gefunden');
      }
      setScannedProduct(data);
      setScanGrams(100);
    } catch (err) {
      setScanError(err.message || 'Scan fehlgeschlagen');
    } finally {
      setIsScanLoading(false);
    }
  };

  const handleNotesPhotoScan = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    stopLiveCamera();
    setIsScanLoading(true);
    setScanError(null);
    setScannedProduct(null);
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
        throw new Error(data?.error || data?.message || 'Produkt auf Foto nicht erkannt');
      }
      setScannedProduct(data);
      setScanGrams(100);
    } catch (err) {
      setScanError(err.message || 'Foto-Scan fehlgeschlagen');
    } finally {
      setIsScanLoading(false);
    }
  };

  const commitScannedProductToNotes = () => {
    if (!scannedProduct) return;
    const g = Math.max(1, Math.round(Number(scanGrams) || 100));
    const factor = g / 100;
    const baseKcal = parseMacroVal(scannedProduct.calories ?? scannedProduct.nutrients?.calories, 0);
    const baseProt = parseMacroVal(scannedProduct.protein ?? scannedProduct.nutrients?.protein, 0);
    const baseFat = parseMacroVal(scannedProduct.fat ?? scannedProduct.nutrients?.fat, 0);
    const baseCarbs = parseMacroVal(scannedProduct.carbs ?? scannedProduct.nutrients?.carbs, 0);

    const entry = {
      id: 'scan_notes_' + Date.now(),
      name: `${scannedProduct.brand ? scannedProduct.brand.split(',')[0].trim() + ' – ' : ''}${scannedProduct.name || scannedProduct.productName}`,
      grams: g,
      amount: `${g}g`,
      category: scanCategory,
      calories: Math.round(baseKcal * factor),
      protein: Math.round(baseProt * factor * 10) / 10,
      fat: Math.round(baseFat * factor * 10) / 10,
      carbs: Math.round(baseCarbs * factor * 10) / 10,
      isClean: (scannedProduct.science?.auraScore ?? 80) >= 70,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    persistMeals([entry, ...meals]);
    setScannedProduct(null);
    setScanInput('');
    setShowScannerPanel(false);
  };

  // Start editing a meal inline
  const startEditMeal = (meal) => {
    const g = parseGramsFromMeal(meal);
    const kcal = Number(meal.calories) || 0;
    const prot = Number(meal.protein) || 0;
    const fat = Number(meal.fat) || 0;
    const carbs = Number(meal.carbs) || 0;
    setEditingId(meal.id);
    setEditDraft({
      name: meal.name || 'Lebensmittel',
      grams: g,
      baseGrams: g > 0 ? g : 100,
      baseCalories: kcal,
      baseProtein: prot,
      baseFat: fat,
      baseCarbs: carbs,
      calories: kcal,
      protein: prot,
      fat: fat,
      carbs: carbs,
      category: meal.category || 'Mittagessen'
    });
  };

  const handleEditGramsChange = (newGramsRaw) => {
    const g = Math.max(1, parseFloat(newGramsRaw) || 0);
    const factor = editDraft.baseGrams > 0 ? g / editDraft.baseGrams : 1;
    setEditDraft(prev => ({
      ...prev,
      grams: newGramsRaw,
      calories: Math.round(prev.baseCalories * factor),
      protein: Math.round(prev.baseProtein * factor * 10) / 10,
      fat: Math.round(prev.baseFat * factor * 10) / 10,
      carbs: Math.round(prev.baseCarbs * factor * 10) / 10
    }));
  };

  const saveEditedMeal = () => {
    const cleanG = Math.max(1, Math.round(Number(editDraft.grams) || 100));
    const cleanName = (editDraft.name || 'Lebensmittel').replace(/\s*\(\d+\s*g\)\s*$/i, '').trim();
    const updated = meals.map(m => {
      if (m.id !== editingId) return m;
      return {
        ...m,
        name: cleanName,
        grams: cleanG,
        amount: `${cleanG}g`,
        category: editDraft.category,
        calories: Math.max(0, Math.round(Number(editDraft.calories) || 0)),
        protein: Math.max(0, Math.round((Number(editDraft.protein) || 0) * 10) / 10),
        fat: Math.max(0, Math.round((Number(editDraft.fat) || 0) * 10) / 10),
        carbs: Math.max(0, Math.round((Number(editDraft.carbs) || 0) * 10) / 10)
      };
    });
    persistMeals(updated);
    setEditingId(null);
  };

  // Remove meal ("Rauspacken")
  const removeMeal = (id) => {
    const updated = meals.filter(m => m.id !== id);
    persistMeals(updated);
    if (editingId === id) setEditingId(null);
  };

  // Quick search FDDB / Food catalog (race-condition safe!)
  const handleQuickSearch = async (q) => {
    setQuickSearch(q);
    const seq = ++searchSeqRef.current;
    if (!q || q.trim().length < 2) {
      setSearchHits([]);
      setIsSearching(false);
      return;
    }
    setIsSearching(true);
    try {
      const res = await fetch(`${API_BASE}/api/food/search?q=${encodeURIComponent(q.trim())}`);
      if (seq !== searchSeqRef.current) return;
      if (res.ok) {
        const data = await res.json();
        if (seq !== searchSeqRef.current) return;
        setSearchHits((data.foods || data.results || []).slice(0, 8));
      }
    } catch (e) {} finally {
      if (seq === searchSeqRef.current) setIsSearching(false);
    }
  };

  const selectSearchHit = (item) => {
    searchSeqRef.current += 1;
    const profile = getBiochemicalProfile(item);
    const p100 = profile.per100g;
    const g = Math.max(1, Number(newMeal.grams) || 100);
    const f = g / 100;
    setNewMeal(prev => ({
      ...prev,
      name: item.name,
      grams: g,
      base100Kcal: p100.calories,
      base100Prot: p100.protein,
      base100Fat: p100.fat,
      base100Carbs: p100.carbs,
      calories: Math.round(p100.calories * f),
      protein: Math.round(p100.protein * f * 10) / 10,
      fat: Math.round(p100.fat * f * 10) / 10,
      carbs: Math.round(p100.carbs * f * 10) / 10
    }));
    setSearchHits([]);
    setQuickSearch('');
  };

  const handleNewMealGramsChange = (rawG) => {
    const g = Math.max(1, parseFloat(rawG) || 0);
    setNewMeal(prev => {
      if (prev.base100Kcal !== null) {
        const f = g / 100;
        return {
          ...prev,
          grams: rawG,
          calories: Math.round(prev.base100Kcal * f),
          protein: Math.round(prev.base100Prot * f * 10) / 10,
          fat: Math.round(prev.base100Fat * f * 10) / 10,
          carbs: Math.round(prev.base100Carbs * f * 10) / 10
        };
      }
      return { ...prev, grams: rawG };
    });
  };

  const handleAddMealSubmit = (e) => {
    e.preventDefault();
    if (!newMeal.name.trim()) return;
    const g = Math.max(1, Math.round(Number(newMeal.grams) || 100));
    const entry = {
      id: 'note_meal_' + Date.now(),
      name: newMeal.name.trim(),
      grams: g,
      amount: `${g}g`,
      category: newMeal.category || 'Mittagessen',
      calories: Math.max(0, Math.round(Number(newMeal.calories) || 0)),
      protein: Math.max(0, Math.round((Number(newMeal.protein) || 0) * 10) / 10),
      fat: Math.max(0, Math.round((Number(newMeal.fat) || 0) * 10) / 10),
      carbs: Math.max(0, Math.round((Number(newMeal.carbs) || 0) * 10) / 10),
      isClean: true,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    persistMeals([entry, ...meals]);
    setNewMeal({
      name: '',
      grams: 100,
      base100Kcal: null,
      base100Prot: null,
      base100Fat: null,
      base100Carbs: null,
      calories: '',
      protein: '',
      fat: '',
      carbs: '',
      category: newMeal.category
    });
    setShowAddForm(false);
  };

  // === AGGREGATE DAILY CALORIES, MACROS & ALL 19 MICRONUTRIENTS (LIVE REACTIVE!) ===
  const totalKcal = Math.round(meals.reduce((s, m) => s + (Number(m.calories) || 0), 0));
  const totalProt = Math.round(meals.reduce((s, m) => s + (Number(m.protein) || 0), 0) * 10) / 10;
  const totalFat = Math.round(meals.reduce((s, m) => s + (Number(m.fat) || 0), 0) * 10) / 10;
  const totalCarbs = Math.round(meals.reduce((s, m) => s + (Number(m.carbs) || 0), 0) * 10) / 10;

  const microTotals = {
    vitA: 0, vitD: 0, vitE: 0, vitC: 0, vitB1: 0, vitB2: 0, vitB6: 0, vitB12: 0, folat: 0, cholin: 0,
    magnesium: 0, zink: 0, eisen: 0, kalium: 0, kalzium: 0, phosphor: 0, selen: 0, kupfer: 0, chlorid: 0,
    saturatedFat: 0, sugar: 0
  };

  meals.forEach((meal) => {
    const g = parseGramsFromMeal(meal);
    const mealKcal = Number(meal.calories) || 0;
    // Reference 100g profile for this food
    const refProfile = getBiochemicalProfile({
      name: meal.name,
      serving: `${g}g`,
      calories: mealKcal,
      protein: Number(meal.protein) || 0,
      fat: Number(meal.fat) || 0,
      carbs: Number(meal.carbs) || 0
    });
    // Also scale micronutrients if user manually edited calories without changing grams!
    const expectedRefKcalForG = (refProfile.per100g.calories * g) / 100;
    const effectiveGrams =
      expectedRefKcalForG > 5 && mealKcal > 0
        ? g * (mealKcal / expectedRefKcalForG)
        : g;

    const scaled = scaleBiochemicalValues(refProfile, effectiveGrams);
    microTotals.saturatedFat += Math.min(Number(meal.fat) || 0, Number(scaled.saturatedFat) || 0);
    microTotals.sugar += Math.min(Number(meal.carbs) || 0, Number(scaled.sugar) || 0);
    Object.keys(scaled.vitamins || {}).forEach(k => {
      if (k in microTotals) microTotals[k] += Number(scaled.vitamins[k]) || 0;
    });
    Object.keys(scaled.minerals || {}).forEach(k => {
      if (k in microTotals) microTotals[k] += Number(scaled.minerals[k]) || 0;
    });
  });

  // Deficit / Surplus & Daily Goal Math
  const goalDiff = targets.dailyGoalKcal - totalKcal;
  const tdeeDiff = totalKcal - targets.maintenanceTdeeKcal;
  const isDeficit = tdeeDiff <= 0;
  const absDeficitOrSurplus = Math.abs(tdeeDiff);
  const estFatGramsPerDay = Math.round(absDeficitOrSurplus / 7.7);
  const goalPct = Math.min(100, Math.round((totalKcal / Math.max(1, targets.dailyGoalKcal)) * 100));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-4xl bg-[#090b11] border border-zinc-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh]">

        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-zinc-800/80 bg-zinc-900/50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-emerald-500/20 to-cyan-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <BookOpen size={20} />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                <span>Aura Notizbuch & Tages-Bilanz</span>
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-mono text-[11px]">/notes</span>
              </h2>
              <p className="text-[11px] text-zinc-400">Tägliche Kalorien, Defizit/Überschuss, Makros, Mikros, Barcode-Scan & Einträge</p>
            </div>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <div className="flex items-center bg-[#111520] border border-zinc-800 rounded-xl px-1.5 py-1">
              <button
                type="button"
                onClick={() => setDayOffset(d => d - 1)}
                className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
                title="Vorheriger Tag"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => setDayOffset(0)}
                className="px-2.5 text-xs font-semibold text-white hover:text-emerald-300 transition-colors"
                title="Zurück zu Heute"
              >
                {dateLabel}
              </button>
              <button
                type="button"
                onClick={() => setDayOffset(d => d + 1)}
                className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
                title="Nächster Tag"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsEditingTargets(v => !v)}
              className="px-2.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/70 text-xs text-amber-300 font-semibold flex items-center gap-1"
              title="Tagesziel & Erhaltungskalorien anpassen"
            >
              <Target size={14} />
              <span className="hidden sm:inline">Ziele anpassen</span>
            </button>

            <button
              type="button"
              onClick={() => {
                stopLiveCamera();
                onClose();
              }}
              className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800/70 transition-colors"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Optional Target Customization Bar */}
        {isEditingTargets && (
          <div className="px-4 sm:px-6 py-3 bg-[#101420] border-b border-amber-500/30 space-y-2.5 animate-in fade-in">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-300">🎯 Deine persönlichen Tagesziele & Erhaltungskalorien (TDEE):</span>
              <button
                type="button"
                onClick={handleSaveTargets}
                className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs flex items-center gap-1"
              >
                <Check size={13} /> Ziele speichern
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
              <label className="bg-black/40 border border-zinc-800 rounded-xl p-2">
                <span className="text-[10px] text-zinc-400 block">Daily-Ziel (kcal)</span>
                <input
                  type="number"
                  value={targets.dailyGoalKcal}
                  onChange={e => setTargets(p => ({ ...p, dailyGoalKcal: Number(e.target.value) || 0 }))}
                  className="w-full bg-transparent text-white font-mono font-bold text-sm focus:outline-none mt-0.5"
                />
              </label>
              <label className="bg-black/40 border border-zinc-800 rounded-xl p-2">
                <span className="text-[10px] text-zinc-400 block">Erhaltungs-TDEE (kcal)</span>
                <input
                  type="number"
                  value={targets.maintenanceTdeeKcal}
                  onChange={e => setTargets(p => ({ ...p, maintenanceTdeeKcal: Number(e.target.value) || 0 }))}
                  className="w-full bg-transparent text-cyan-300 font-mono font-bold text-sm focus:outline-none mt-0.5"
                />
              </label>
              <label className="bg-black/40 border border-zinc-800 rounded-xl p-2">
                <span className="text-[10px] text-zinc-400 block">Protein-Ziel (g)</span>
                <input
                  type="number"
                  value={targets.proteinG}
                  onChange={e => setTargets(p => ({ ...p, proteinG: Number(e.target.value) || 0 }))}
                  className="w-full bg-transparent text-emerald-400 font-mono font-bold text-sm focus:outline-none mt-0.5"
                />
              </label>
              <label className="bg-black/40 border border-zinc-800 rounded-xl p-2">
                <span className="text-[10px] text-zinc-400 block">Fett-Ziel (g)</span>
                <input
                  type="number"
                  value={targets.fatG}
                  onChange={e => setTargets(p => ({ ...p, fatG: Number(e.target.value) || 0 }))}
                  className="w-full bg-transparent text-rose-400 font-mono font-bold text-sm focus:outline-none mt-0.5"
                />
              </label>
              <label className="bg-black/40 border border-zinc-800 rounded-xl p-2">
                <span className="text-[10px] text-zinc-400 block">KH-Ziel (g)</span>
                <input
                  type="number"
                  value={targets.carbsG}
                  onChange={e => setTargets(p => ({ ...p, carbsG: Number(e.target.value) || 0 }))}
                  className="w-full bg-transparent text-sky-400 font-mono font-bold text-sm focus:outline-none mt-0.5"
                />
              </label>
            </div>
          </div>
        )}

        {/* Section Filter Tabs */}
        <div className="px-4 sm:px-6 py-2 bg-[#0d1018] border-b border-zinc-800/80 flex items-center gap-2 overflow-x-auto no-scrollbar text-xs font-semibold">
          {[
            { id: 'all', label: '📊 Komplett-Übersicht' },
            { id: 'meals', label: `🍽️ Einträge & Scanner (${meals.length})` },
            { id: 'micros', label: '🧬 Alle Mikronährstoffe (19)' },
            { id: 'notebook', label: '📝 Freie Tages-Notizen' }
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSection(tab.id)}
              className={`px-3 py-1.5 rounded-xl whitespace-nowrap transition-all ${
                activeSection === tab.id
                  ? 'bg-emerald-500 text-black font-bold shadow-md shadow-emerald-500/20'
                  : 'text-zinc-400 hover:text-white hover:bg-zinc-800/60'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Main Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">

          {/* 1. HERO STATUS: KALORIEN, DAILY ZIEL FEHLT & DEFIZIT / ÜBERSCHUSS */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-4 rounded-2xl bg-[#111520] border border-zinc-800/90 space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span className="font-semibold flex items-center gap-1.5">
                  <Flame size={14} className="text-amber-400" /> Heute gegessen
                </span>
                <span className="font-mono text-[11px]">{goalPct}% vom Ziel</span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl sm:text-3xl font-black text-white font-mono">{totalKcal}</span>
                <span className="text-xs text-zinc-400 font-mono">/ {targets.dailyGoalKcal} kcal Ziel</span>
              </div>
              <div className="w-full h-2 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${goalDiff >= 0 ? 'bg-amber-400' : 'bg-rose-500'}`}
                  style={{ width: `${goalPct}%` }}
                />
              </div>
            </div>

            <div className={`p-4 rounded-2xl border space-y-1.5 ${
              goalDiff >= 0 ? 'bg-sky-500/10 border-sky-500/30' : 'bg-amber-500/10 border-amber-500/30'
            }`}>
              <span className="text-xs font-semibold text-sky-300 flex items-center gap-1.5">
                <Target size={14} /> Abstand zum Daily-Ziel
              </span>
              {goalDiff > 0 ? (
                <>
                  <div className="text-2xl sm:text-3xl font-black text-sky-300 font-mono">
                    Noch {goalDiff} kcal
                  </div>
                  <p className="text-[11px] text-zinc-300">
                    Dir fehlen noch <strong>{goalDiff} kcal</strong> bis zu deinem Tagesziel ({targets.dailyGoalKcal} kcal).
                  </p>
                </>
              ) : goalDiff === 0 ? (
                <>
                  <div className="text-2xl font-black text-emerald-400 font-mono">Ziel exakt erreicht!</div>
                  <p className="text-[11px] text-zinc-300">Punktlandung auf {targets.dailyGoalKcal} kcal.</p>
                </>
              ) : (
                <>
                  <div className="text-2xl sm:text-3xl font-black text-amber-300 font-mono">
                    +{Math.abs(goalDiff)} kcal drüber
                  </div>
                  <p className="text-[11px] text-zinc-300">
                    Du liegst <strong>{Math.abs(goalDiff)} kcal</strong> über deinem Tagesziel ({targets.dailyGoalKcal} kcal).
                  </p>
                </>
              )}
            </div>

            <div className={`p-4 rounded-2xl border space-y-1.5 ${
              totalKcal === 0
                ? 'bg-zinc-900/70 border-zinc-800'
                : isDeficit
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : 'bg-orange-500/10 border-orange-500/30'
            }`}>
              <span className={`text-xs font-semibold flex items-center gap-1.5 ${
                totalKcal === 0 ? 'text-zinc-400' : (isDeficit ? 'text-emerald-300' : 'text-orange-300')
              }`}>
                {isDeficit ? <TrendingDown size={14} /> : <TrendingUp size={14} />}
                <span>Kalorien-Bilanz (Erhalt: {targets.maintenanceTdeeKcal} kcal)</span>
              </span>
              {totalKcal === 0 ? (
                <>
                  <div className="text-xl sm:text-2xl font-black text-zinc-200 font-mono">
                    0 kcal gegessen
                  </div>
                  <p className="text-[11px] text-zinc-400">
                    Noch nichts eingetragen (volles Tagesdefizit: -{targets.maintenanceTdeeKcal} kcal).
                  </p>
                </>
              ) : tdeeDiff < 0 ? (
                <>
                  <div className="text-2xl sm:text-3xl font-black text-emerald-400 font-mono">
                    -{absDeficitOrSurplus} kcal Defizit
                  </div>
                  <p className="text-[11px] text-zinc-300">
                    Du bist aktuell <strong>{absDeficitOrSurplus} kcal im Defizit</strong> (rechnerisch ~{estFatGramsPerDay}g Fettabbau).
                  </p>
                </>
              ) : tdeeDiff > 0 ? (
                <>
                  <div className="text-2xl sm:text-3xl font-black text-orange-400 font-mono">
                    +{absDeficitOrSurplus} kcal Überschuss
                  </div>
                  <p className="text-[11px] text-zinc-300">
                    Du bist aktuell <strong>+{absDeficitOrSurplus} kcal im Überschuss</strong> (Aufbau-/Surplus-Zone).
                  </p>
                </>
              ) : (
                <>
                  <div className="text-2xl font-black text-white font-mono">±0 kcal Erhalt</div>
                  <p className="text-[11px] text-zinc-300">Exakt auf deinem Erhaltungsumsatz.</p>
                </>
              )}
            </div>
          </div>

          {/* 2. DAILY MACROS ROW */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              {
                label: '🥩 Protein',
                eaten: totalProt,
                target: targets.proteinG,
                barColor: 'bg-emerald-400',
                textColor: 'text-emerald-400',
                sub: 'Zellreparatur & Muskelschutz'
              },
              {
                label: '🧈 Fett',
                eaten: totalFat,
                target: targets.fatG,
                barColor: 'bg-rose-400',
                textColor: 'text-rose-400',
                sub: `davon gesättigt: ${Math.round(microTotals.saturatedFat * 10) / 10}g`
              },
              {
                label: '🍯 Kohlenhydrate',
                eaten: totalCarbs,
                target: targets.carbsG,
                barColor: 'bg-sky-400',
                textColor: 'text-sky-400',
                sub: `davon Zucker: ${Math.round(microTotals.sugar * 10) / 10}g`
              }
            ].map((m) => {
              const diff = Math.round((m.target - m.eaten) * 10) / 10;
              const pct = Math.min(100, Math.round((m.eaten / Math.max(1, m.target)) * 100));
              return (
                <div key={m.label} className="p-3.5 rounded-2xl bg-[#111520] border border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-white">{m.label}</span>
                    <span className={`font-mono text-[11px] font-semibold ${diff >= 0 ? 'text-zinc-300' : 'text-amber-300'}`}>
                      {diff > 0 ? `fehlt noch ${diff}g` : diff === 0 ? '✓ Ziel erreicht' : `+${Math.abs(diff)}g drüber`}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className={`text-xl font-black font-mono ${m.textColor}`}>{m.eaten}g</span>
                    <span className="text-xs text-zinc-500 font-mono">Ziel: {m.target}g ({pct}%)</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                    <div className={`h-full rounded-full ${m.barColor} transition-all duration-500`} style={{ width: `${pct}%` }} />
                  </div>
                  <span className="text-[10px] text-zinc-500 block">{m.sub}</span>
                </div>
              );
            })}
          </div>

          {/* 3. MEALS LIST + INTEGRATED BARCODE SCANNER + EDIT / REMOVE */}
          {(activeSection === 'all' || activeSection === 'meals') && (
            <div className="p-4 rounded-2xl bg-[#0e121b] border border-zinc-800/90 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Utensils size={15} className="text-amber-400" />
                    <span>Eingetragene Lebensmittel ({meals.length})</span>
                  </h3>
                  <p className="text-[11px] text-zinc-400">Per Barcode scannen, aus Datenbank eintragen, editieren oder mit 1 Klick rauspacken</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !showScannerPanel;
                      setShowScannerPanel(next);
                      if (!next) stopLiveCamera();
                      if (next) setShowAddForm(false);
                    }}
                    className={`px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all border ${
                      showScannerPanel
                        ? 'bg-cyan-400 text-black border-cyan-300 shadow-md shadow-cyan-500/20'
                        : 'bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border-cyan-500/30'
                    }`}
                  >
                    <QrCode size={14} />
                    <span>Barcode scannen</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next = !showAddForm;
                      setShowAddForm(next);
                      if (next) {
                        stopLiveCamera();
                        setShowScannerPanel(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs flex items-center gap-1.5 transition-all"
                  >
                    <Plus size={14} /> Lebensmittel eintragen
                  </button>
                </div>
              </div>

              {/* INTEGRATED BARCODE & PHOTO SCANNER PANEL INSIDE /NOTES */}
              {showScannerPanel && (
                <div className="p-4 rounded-2xl bg-[#111826] border border-cyan-500/35 space-y-3 animate-in fade-in">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                      <QrCode size={15} /> Direkt-Scanner für dein Notizbuch ({dateLabel})
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (isLiveCamOpen) stopLiveCamera();
                          else setIsLiveCamOpen(true);
                        }}
                        className={`px-2.5 py-1 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-all ${
                          isLiveCamOpen
                            ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                            : 'bg-cyan-500 text-black font-bold border-cyan-400'
                        }`}
                      >
                        <Camera size={13} />
                        <span>{isLiveCamOpen ? 'Kamera stoppen' : 'Live-Kamera starten'}</span>
                      </button>

                      <label className="px-2.5 py-1 rounded-xl text-xs font-semibold flex items-center gap-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 cursor-pointer transition-all">
                        <Camera size={13} />
                        <span>📸 Foto-Scan (Etikett)</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={handleNotesPhotoScan}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Live Camera Box */}
                  {isLiveCamOpen && (
                    <div className="p-3 rounded-xl bg-black border border-cyan-500/40 flex flex-col items-center">
                      <div id="aura-notes-barcode-reader" className="w-full max-w-xs rounded-xl overflow-hidden" />
                      <span className="text-[10px] text-zinc-400 mt-1.5">Halte den Barcode ruhig in das Kamerafeld</span>
                    </div>
                  )}

                  {camError && (
                    <p className="text-xs text-rose-400">{camError}</p>
                  )}

                  {/* Barcode or Product Name Input */}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Barcode-Nummer ODER Produktname (z.B. 4104420174948 oder Alnatura Ziegenjoghurt)..."
                      value={scanInput}
                      onChange={e => setScanInput(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); executeNotesBarcodeLookup(); } }}
                      className="flex-1 bg-[#0b0e15] border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-cyan-400"
                    />
                    <button
                      type="button"
                      disabled={isScanLoading || !scanInput.trim()}
                      onClick={() => executeNotesBarcodeLookup()}
                      className="px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-black font-bold text-xs flex items-center gap-1.5 shrink-0"
                    >
                      {isScanLoading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                      <span>Prüfen</span>
                    </button>
                  </div>

                  {scanError && (
                    <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                      <AlertTriangle size={14} className="shrink-0" />
                      <span>{scanError}</span>
                    </div>
                  )}

                  {/* Scanned Product Result Preview inside /notes */}
                  {scannedProduct && (() => {
                    const g = Math.max(1, Number(scanGrams) || 100);
                    const f = g / 100;
                    const kcal = Math.round(parseMacroVal(scannedProduct.calories ?? scannedProduct.nutrients?.calories, 0) * f);
                    const prot = Math.round(parseMacroVal(scannedProduct.protein ?? scannedProduct.nutrients?.protein, 0) * f * 10) / 10;
                    const fat = Math.round(parseMacroVal(scannedProduct.fat ?? scannedProduct.nutrients?.fat, 0) * f * 10) / 10;
                    const carbs = Math.round(parseMacroVal(scannedProduct.carbs ?? scannedProduct.nutrients?.carbs, 0) * f * 10) / 10;
                    const topAlt = scannedProduct.cheaperAlternatives?.[0];

                    return (
                      <div className="p-3.5 rounded-2xl bg-[#0b0f18] border border-emerald-500/35 space-y-3 animate-in fade-in">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[10px] font-mono uppercase text-zinc-400 block">
                              {scannedProduct.brand || 'Gescanntes Produkt'}
                            </span>
                            <h4 className="text-sm font-bold text-white">
                              {scannedProduct.name || scannedProduct.productName}
                            </h4>
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold flex items-center gap-1 shrink-0">
                            <ShieldCheck size={12} /> Aura {scannedProduct.science?.auraScore ?? 80}/100
                          </span>
                        </div>

                        <div className="grid grid-cols-4 gap-2 text-center text-xs font-mono">
                          <div className="p-2 rounded-xl bg-[#131824] border border-zinc-800">
                            <span className="text-amber-400 font-bold block">{kcal} kcal</span>
                            <span className="text-[10px] text-zinc-500">Energie</span>
                          </div>
                          <div className="p-2 rounded-xl bg-[#131824] border border-zinc-800">
                            <span className="text-emerald-400 font-bold block">{prot}g</span>
                            <span className="text-[10px] text-zinc-500">Protein</span>
                          </div>
                          <div className="p-2 rounded-xl bg-[#131824] border border-zinc-800">
                            <span className="text-rose-400 font-bold block">{fat}g</span>
                            <span className="text-[10px] text-zinc-500">Fett</span>
                          </div>
                          <div className="p-2 rounded-xl bg-[#131824] border border-zinc-800">
                            <span className="text-sky-400 font-bold block">{carbs}g</span>
                            <span className="text-[10px] text-zinc-500">Carbs</span>
                          </div>
                        </div>

                        {topAlt && (
                          <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-emerald-200 truncate">
                              💰 Günstiger vor Ort: <strong>{topAlt.name}</strong> ({topAlt.whereToBuy || topAlt.storeName})
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              {topAlt.estimatedPrice && (
                                <span className="font-mono font-bold text-emerald-300">{topAlt.estimatedPrice}</span>
                              )}
                              {topAlt.mapsUrl && (
                                <a href={topAlt.mapsUrl} target="_blank" rel="noopener noreferrer" className="text-emerald-400 underline flex items-center gap-0.5">
                                  Route <ExternalLink size={10} />
                                </a>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-1.5 text-xs">
                            {[50, 100, 150, 200, 250].map(preset => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setScanGrams(preset)}
                                className={`px-2 py-1 rounded-lg font-mono ${
                                  Number(scanGrams) === preset ? 'bg-amber-400 text-black font-bold' : 'bg-zinc-800 text-zinc-300'
                                }`}
                              >
                                {preset}g
                              </button>
                            ))}
                            <input
                              type="number"
                              value={scanGrams}
                              onChange={e => setScanGrams(e.target.value)}
                              className="w-16 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-center font-mono text-amber-300 font-bold"
                            />
                            <span className="text-zinc-400 text-[11px]">g</span>
                          </div>

                          <div className="flex items-center gap-1 text-[11px]">
                            {['Frühstück', 'Mittagessen', 'Abendessen', 'Snack'].map(cat => (
                              <button
                                key={cat}
                                type="button"
                                onClick={() => setScanCategory(cat)}
                                className={`px-2 py-1 rounded-lg ${
                                  scanCategory === cat ? 'bg-sky-400 text-black font-bold' : 'bg-zinc-800 text-zinc-400'
                                }`}
                              >
                                {cat}
                              </button>
                            ))}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={commitScannedProductToNotes}
                          className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 hover:from-emerald-300 hover:to-cyan-300 text-black font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-lg"
                        >
                          <Check size={15} />
                          <span>Jetzt {g}g direkt ins Notizbuch eintragen ({kcal} kcal)</span>
                        </button>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Quick Add Form */}
              {showAddForm && (
                <form onSubmit={handleAddMealSubmit} className="p-3.5 rounded-2xl bg-[#141926] border border-emerald-500/30 space-y-3 animate-in fade-in">
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-2.5 text-zinc-400" />
                    <input
                      type="text"
                      placeholder="Schnellsuche in Datenbank (z.B. Alnatura Ziegenjoghurt, Eier, Rumpsteak)..."
                      value={quickSearch}
                      onChange={e => handleQuickSearch(e.target.value)}
                      className="w-full bg-[#0b0e15] border border-zinc-700 rounded-xl pl-9 pr-8 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-400"
                    />
                    {quickSearch && (
                      <button
                        type="button"
                        onClick={() => handleQuickSearch('')}
                        className="absolute right-2.5 top-2 text-zinc-400 hover:text-white"
                      >
                        <X size={14} />
                      </button>
                    )}
                    {isSearching && <span className="absolute right-8 top-2.5 text-[10px] text-emerald-400">Suche...</span>}
                  </div>

                  {quickSearch.trim().length >= 2 && searchHits.length > 0 && (
                    <div className="max-h-40 overflow-y-auto rounded-xl border border-zinc-700 bg-[#0b0e15] divide-y divide-zinc-800">
                      {searchHits.map(hit => (
                        <button
                          key={hit.id}
                          type="button"
                          onClick={() => selectSearchHit(hit)}
                          className="w-full px-3 py-2 text-left hover:bg-zinc-800/80 flex items-center justify-between text-xs"
                        >
                          <span className="text-white font-medium truncate pr-2">{hit.name}</span>
                          <span className="text-amber-300 font-mono shrink-0">{hit.calories} kcal</span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
                    <input
                      type="text"
                      required
                      placeholder="Name des Essens"
                      value={newMeal.name}
                      onChange={e => setNewMeal(p => ({ ...p, name: e.target.value }))}
                      className="col-span-2 bg-[#0b0e15] border border-zinc-700 rounded-xl px-3 py-2 text-white"
                    />
                    <input
                      type="number"
                      placeholder="Gramm (g)"
                      value={newMeal.grams}
                      onChange={e => handleNewMealGramsChange(e.target.value)}
                      className="bg-[#0b0e15] border border-amber-500/40 rounded-xl px-2.5 py-2 text-amber-300 font-mono font-bold"
                    />
                    <input
                      type="number"
                      placeholder="kcal"
                      value={newMeal.calories}
                      onChange={e => setNewMeal(p => ({ ...p, calories: e.target.value }))}
                      className="bg-[#0b0e15] border border-zinc-700 rounded-xl px-2.5 py-2 text-white font-mono"
                    />
                    <input
                      type="number"
                      step="0.1"
                      placeholder="Protein (g)"
                      value={newMeal.protein}
                      onChange={e => setNewMeal(p => ({ ...p, protein: e.target.value }))}
                      className="bg-[#0b0e15] border border-zinc-700 rounded-xl px-2.5 py-2 text-emerald-300 font-mono"
                    />
                    <div className="flex gap-1">
                      <input
                        type="number"
                        step="0.1"
                        placeholder="Fett"
                        value={newMeal.fat}
                        onChange={e => setNewMeal(p => ({ ...p, fat: e.target.value }))}
                        className="w-1/2 bg-[#0b0e15] border border-zinc-700 rounded-xl px-2 py-2 text-rose-300 font-mono"
                      />
                      <input
                        type="number"
                        step="0.1"
                        placeholder="KH"
                        value={newMeal.carbs}
                        onChange={e => setNewMeal(p => ({ ...p, carbs: e.target.value }))}
                        className="w-1/2 bg-[#0b0e15] border border-zinc-700 rounded-xl px-2 py-2 text-sky-300 font-mono"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex gap-1 text-xs">
                      {['Frühstück', 'Mittagessen', 'Abendessen', 'Snack'].map(cat => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setNewMeal(p => ({ ...p, category: cat }))}
                          className={`px-2.5 py-1 rounded-lg ${
                            newMeal.category === cat ? 'bg-amber-500 text-black font-bold' : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAddForm(false)}
                        className="px-3 py-1.5 rounded-xl bg-zinc-800 text-zinc-300 text-xs"
                      >
                        Abbrechen
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-1.5 rounded-xl bg-emerald-500 text-black font-bold text-xs flex items-center gap-1"
                      >
                        <Check size={14} /> Hinzufügen
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Logged Meals List */}
              {meals.length === 0 ? (
                <div className="py-8 text-center text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-2xl">
                  Noch keine Lebensmittel für {dateLabel} eingetragen. Nutze oben <strong>„Barcode scannen“</strong> oder <strong>„+ Lebensmittel eintragen“</strong>!
                </div>
              ) : (
                <div className="space-y-2">
                  {meals.map((meal) => {
                    const isEditing = editingId === meal.id;
                    return (
                      <div
                        key={meal.id}
                        className="p-3 rounded-2xl bg-[#131824] border border-zinc-800/90 hover:border-zinc-700 transition-all"
                      >
                        {!isEditing ? (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-300 text-[10px] font-semibold">
                                  {meal.category || 'Mahlzeit'}
                                </span>
                                {meal.time && (
                                  <span className="text-[10px] text-zinc-500 font-mono">{meal.time}</span>
                                )}
                                <span className="text-xs sm:text-sm font-bold text-white truncate">{meal.name}</span>
                                <span className="text-[11px] text-amber-300 font-mono">({meal.amount || '100g'})</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] font-mono">
                                <span className="text-amber-400 font-bold">{meal.calories} kcal</span>
                                <span className="text-emerald-400">{meal.protein}g P</span>
                                <span className="text-rose-400">{meal.fat}g F</span>
                                <span className="text-sky-400">{meal.carbs}g KH</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => startEditMeal(meal)}
                                className="px-2.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-sky-300 border border-zinc-700 text-xs font-semibold flex items-center gap-1 transition-colors"
                              >
                                <Edit3 size={13} />
                                <span>Editieren</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => removeMeal(meal.id)}
                                className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-semibold flex items-center gap-1 transition-colors"
                              >
                                <Trash2 size={13} />
                                <span>Rauspacken</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2.5 animate-in fade-in">
                            <div className="flex items-center justify-between text-xs font-bold text-sky-300">
                              <span>✏️ Eintrag bearbeiten (Gramm-Änderung skaliert Kalorien, Makros & Mikros live mit):</span>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
                              <label className="col-span-2 bg-[#0b0e15] border border-zinc-700 rounded-xl px-2.5 py-1.5">
                                <span className="text-[10px] text-zinc-400 block">Name</span>
                                <input
                                  type="text"
                                  value={editDraft.name}
                                  onChange={e => setEditDraft(p => ({ ...p, name: e.target.value }))}
                                  className="w-full bg-transparent text-white font-semibold focus:outline-none"
                                />
                              </label>
                              <label className="bg-[#0b0e15] border border-amber-500/40 rounded-xl px-2.5 py-1.5">
                                <span className="text-[10px] text-amber-300 block">Menge (g)</span>
                                <input
                                  type="number"
                                  value={editDraft.grams}
                                  onChange={e => handleEditGramsChange(e.target.value)}
                                  className="w-full bg-transparent text-amber-300 font-mono font-bold focus:outline-none"
                                />
                              </label>
                              <label className="bg-[#0b0e15] border border-zinc-700 rounded-xl px-2.5 py-1.5">
                                <span className="text-[10px] text-zinc-400 block">Kalorien</span>
                                <input
                                  type="number"
                                  value={editDraft.calories}
                                  onChange={e => setEditDraft(p => ({ ...p, calories: e.target.value }))}
                                  className="w-full bg-transparent text-white font-mono font-bold focus:outline-none"
                                />
                              </label>
                              <label className="bg-[#0b0e15] border border-zinc-700 rounded-xl px-2.5 py-1.5">
                                <span className="text-[10px] text-emerald-400 block">Protein (g)</span>
                                <input
                                  type="number"
                                  step="0.1"
                                  value={editDraft.protein}
                                  onChange={e => setEditDraft(p => ({ ...p, protein: e.target.value }))}
                                  className="w-full bg-transparent text-emerald-300 font-mono font-bold focus:outline-none"
                                />
                              </label>
                              <div className="grid grid-cols-2 gap-1">
                                <label className="bg-[#0b0e15] border border-zinc-700 rounded-xl px-2 py-1.5">
                                  <span className="text-[9px] text-rose-400 block">Fett</span>
                                  <input
                                    type="number"
                                    step="0.1"
                                    value={editDraft.fat}
                                    onChange={e => setEditDraft(p => ({ ...p, fat: e.target.value }))}
                                    className="w-full bg-transparent text-rose-300 font-mono font-bold focus:outline-none"
                                  />
                                </label>
                                <label className="bg-[#0b0e15] border border-zinc-700 rounded-xl px-2 py-1.5">
                                  <span className="text-[9px] text-sky-400 block">KH</span>
                                  <input
                                    type="number"
                                    step="0.1"
                                    value={editDraft.carbs}
                                    onChange={e => setEditDraft(p => ({ ...p, carbs: e.target.value }))}
                                    className="w-full bg-transparent text-sky-300 font-mono font-bold focus:outline-none"
                                  />
                                </label>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <div className="flex gap-1 text-[11px]">
                                {['Frühstück', 'Mittagessen', 'Abendessen', 'Snack'].map(cat => (
                                  <button
                                    key={cat}
                                    type="button"
                                    onClick={() => setEditDraft(p => ({ ...p, category: cat }))}
                                    className={`px-2 py-1 rounded-lg ${
                                      editDraft.category === cat ? 'bg-sky-400 text-black font-bold' : 'bg-zinc-800 text-zinc-400'
                                    }`}
                                  >
                                    {cat}
                                  </button>
                                ))}
                              </div>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingId(null)}
                                  className="px-3 py-1 rounded-xl bg-zinc-800 text-zinc-300 text-xs"
                                >
                                  Abbrechen
                                </button>
                                <button
                                  type="button"
                                  onClick={saveEditedMeal}
                                  className="px-3.5 py-1 rounded-xl bg-sky-400 hover:bg-sky-300 text-black font-bold text-xs flex items-center gap-1"
                                >
                                  <Check size={13} /> Änderungen speichern
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 4. FULL DAILY MICRONUTRIENTS (ALWAYS VISIBLE ON 'all', 'micros', AND 'meals' SO USER SEES LIVE UPDATES IMMEDIATELY!) */}
          {(activeSection === 'all' || activeSection === 'micros' || activeSection === 'meals') && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Vitamins */}
              <div className="p-4 rounded-2xl bg-[#0e121b] border border-zinc-800/90 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
                  <Sparkles size={14} className="text-purple-400" />
                  <span>Tägliche Vitamine & Cholin (Ist / Tagesziel)</span>
                </h3>
                <div className="space-y-2">
                  {MICRO_TARGETS.vitamins.map(v => {
                    const val = Math.round((microTotals[v.key] || 0) * 10) / 10;
                    const pct = Math.min(100, Math.round((val / v.target) * 100));
                    const missing = Math.max(0, Math.round((v.target - val) * 10) / 10);
                    return (
                      <div key={v.key} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-zinc-300 font-medium">{v.label}</span>
                          <span className="font-mono text-[11px]">
                            <strong className="text-white">{val}</strong>
                            <span className="text-zinc-500"> / {v.target} {v.unit} </span>
                            <span className={missing === 0 ? 'text-emerald-400 font-bold' : 'text-zinc-400'}>
                              ({missing === 0 ? '✓ voll' : `fehlt ${missing} ${v.unit}`})
                            </span>
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${pct >= 100 ? 'bg-emerald-400' : 'bg-purple-400'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Minerals */}
              <div className="p-4 rounded-2xl bg-[#0e121b] border border-zinc-800/90 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                  <Zap size={14} className="text-emerald-400" />
                  <span>Tägliche Mineralstoffe & Elektrolyte (Ist / Tagesziel)</span>
                </h3>
                <div className="space-y-2">
                  {MICRO_TARGETS.minerals.map(m => {
                    const val = Math.round((microTotals[m.key] || 0) * 10) / 10;
                    const pct = Math.min(100, Math.round((val / m.target) * 100));
                    const missing = Math.max(0, Math.round((m.target - val) * 10) / 10);
                    return (
                      <div key={m.key} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-zinc-300 font-medium">{m.label}</span>
                          <span className="font-mono text-[11px]">
                            <strong className="text-white">{val}</strong>
                            <span className="text-zinc-500"> / {m.target} {m.unit} </span>
                            <span className={missing === 0 ? 'text-emerald-400 font-bold' : 'text-zinc-400'}>
                              ({missing === 0 ? '✓ voll' : `fehlt ${missing} ${m.unit}`})
                            </span>
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${pct >= 100 ? 'bg-emerald-400' : 'bg-cyan-400'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* 5. PERSONAL DAILY NOTEBOOK */}
          {(activeSection === 'all' || activeSection === 'notebook') && (
            <div className="p-4 rounded-2xl bg-[#0e121b] border border-zinc-800/90 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <FileText size={15} className="text-emerald-400" />
                  <span>Persönliche Tages-Notizen ({dateLabel})</span>
                </h3>
                {noteSavedAt && (
                  <span className="text-[11px] text-emerald-400 font-mono">✓ Gespeichert ({noteSavedAt})</span>
                )}
              </div>
              <textarea
                rows={4}
                placeholder="Notizen für heute festhalten (z. B. Körpergewicht morgens, Training, Energielevel, Verdauung, Schlaf oder Einkaufs-/Meal-Prep-Ideen)..."
                value={noteText}
                onChange={e => handleNoteChange(e.target.value)}
                className="w-full bg-[#131824] border border-zinc-800 rounded-xl p-3 text-xs sm:text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500/60 leading-relaxed resize-y"
              />
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
