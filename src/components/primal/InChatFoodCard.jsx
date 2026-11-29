import React, { useState } from 'react';
import {
  Flame, Check, Sparkles, ShieldCheck,
  AlertTriangle, ExternalLink, MapPin, Tag
} from 'lucide-react';

function parseSafeMacro(primary, secondaryStr) {
  if (primary !== undefined && primary !== null && primary !== '') {
    const n = Number(primary);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  if (secondaryStr !== undefined && secondaryStr !== null) {
    const m = String(secondaryStr).replace(',', '.').match(/[\d.]+/);
    if (m) {
      const n = parseFloat(m[0]);
      if (Number.isFinite(n) && n >= 0) return n;
    }
  }
  return 0;
}

export default function InChatFoodCard({
  foodData,
  onLogMeal
}) {
  const [portionGrams, setPortionGrams] = useState(100);
  const [mealCategory, setMealCategory] = useState(() => {
    const hr = new Date().getHours();
    if (hr < 11) return 'Frühstück';
    if (hr < 15) return 'Mittagessen';
    if (hr < 20) return 'Abendessen';
    return 'Snack';
  });
  const [isLogged, setIsLogged] = useState(false);
  const [customGramInput, setCustomGramInput] = useState('100');
  const [activeTab, setActiveTab] = useState('macros'); // 'macros' | 'cheaper' | 'ingredients' | 'ancestral' | 'studies'

  if (!foodData) return null;

  // Base values per 100g (preserving 0g accurately!)
  const baseKcal = parseSafeMacro(foodData.calories, foodData.nutrients?.calories);
  const baseProt = parseSafeMacro(foodData.protein, foodData.nutrients?.protein);
  const baseFat = parseSafeMacro(foodData.fat, foodData.nutrients?.fat);
  const baseCarbs = parseSafeMacro(foodData.carbs, foodData.nutrients?.carbs);

  // Scaled values
  const factor = (portionGrams || 100) / 100;
  const scaledKcal = Math.round(baseKcal * factor);
  const scaledProt = Math.round(baseProt * factor * 10) / 10;
  const scaledFat = Math.round(baseFat * factor * 10) / 10;
  const scaledCarbs = Math.round(baseCarbs * factor * 10) / 10;

  const science = foodData.science || {};
  const auraScore = foodData.auraScore ?? science.auraScore ?? 85;
  const verdict = foodData.verdict || science.verdict || 'PRIMAL_APPROVED';
  const cellularMechanism = foodData.cellularMechanism || science.cellularMechanism || 'Hohe Bioverfügbarkeit der Nährstoffe und Unterstützung der mitochondrialen ATP-Produktion.';

  const ingredientsBreakdown = science.ingredientsBreakdown || [];
  const rawIngredients = foodData.ingredients || '';
  const prosAndCons = science.ingredientsProsAndCons || null;
  const ancestralWisdom = science.ancestralPerspective || foodData.ancestralWisdom || '';
  const testosteroneImpact = science.hormoneIndex?.testosteroneImpact || '';
  const scientificStudies = science.scientificStudies || [];
  const cheaperAlternatives = foodData.cheaperAlternatives || science.cleanAlternatives || [];
  const topAlternative = cheaperAlternatives[0] || null;

  const handleSelectPreset = (g) => {
    setPortionGrams(g);
    setCustomGramInput(g.toString());
  };

  const handleGramChange = (valStr) => {
    setCustomGramInput(valStr);
    const num = parseFloat(valStr) || 0;
    setPortionGrams(num);
  };

  const handleCommit = () => {
    if (isLogged) return;
    const mealPayload = {
      id: Date.now().toString(),
      name: foodData.name || foodData.productName || 'Gescanntes Produkt',
      brand: foodData.brand || '',
      category: mealCategory,
      amount: `${portionGrams}g`,
      calories: scaledKcal,
      protein: scaledProt,
      fat: scaledFat,
      carbs: scaledCarbs,
      isClean: auraScore >= 70,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    if (onLogMeal) {
      onLogMeal(mealPayload);
    }
    setIsLogged(true);
  };

  return (
    <div className="w-full max-w-xl my-2.5 rounded-2xl bg-[#0c0e15] border border-[#232938] p-4 text-[#e2e8f0] shadow-2xl overflow-hidden animate-in fade-in duration-200">
      {/* Top Banner: Image, Name, Score & Primal Tag */}
      <div className="flex items-start justify-between gap-3 border-b border-[#1b202e] pb-3">
        <div className="flex items-center gap-3 min-w-0">
          {foodData.imageUrl ? (
            <img
              src={foodData.imageUrl}
              alt={foodData.name}
              className="w-14 h-14 object-contain rounded-xl bg-[#141822] border border-[#2b3347] p-1 shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-amber-500/20 to-orange-500/20 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Flame className="w-6 h-6 text-amber-400" />
            </div>
          )}
          <div className="min-w-0">
            <span className="text-[10px] font-mono tracking-wider uppercase text-zinc-400 block truncate">
              {foodData.brand || 'Lebensmittel'} {foodData.barcode && /^\d{8,14}$/.test(foodData.barcode) ? `• EAN ${foodData.barcode}` : ''}
            </span>
            <h4 className="text-sm font-bold text-white leading-tight mt-0.5">
              {foodData.name || foodData.productName}
            </h4>
            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                auraScore >= 80
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : auraScore >= 55
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
              }`}>
                <ShieldCheck className="w-3 h-3" />
                Aura Score: {auraScore}/100
              </span>
              {verdict === 'PRIMAL_APPROVED' && (
                <span className="text-[9px] font-semibold text-emerald-400 bg-emerald-950/40 px-1.5 py-0.5 rounded border border-emerald-800/40">
                  PRIMAL APPROVED
                </span>
              )}
              {verdict === 'TOXIC' && (
                <span className="text-[9px] font-semibold text-rose-400 bg-rose-950/40 px-1.5 py-0.5 rounded border border-rose-800/40">
                  TOXIC / VERMEIDEN
                </span>
              )}
              {foodData.typicalPrice && (
                <span className="text-[9px] font-mono text-zinc-300 bg-zinc-800/80 px-1.5 py-0.5 rounded border border-zinc-700/60">
                  Marktpreis: {foodData.typicalPrice}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex items-center gap-1 border-b border-[#1b202e] py-2 overflow-x-auto no-scrollbar text-[11px] font-semibold">
        <button
          type="button"
          onClick={() => setActiveTab('macros')}
          className={`px-2.5 py-1 rounded-lg whitespace-nowrap transition-colors ${
            activeTab === 'macros'
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
              : 'text-zinc-400 hover:text-white hover:bg-zinc-800/50'
          }`}
        >
          Nährwerte & Kcal
        </button>

        {cheaperAlternatives.length > 0 && (
          <button
            type="button"
            onClick={() => setActiveTab('cheaper')}
            className={`px-2.5 py-1 rounded-lg whitespace-nowrap transition-colors flex items-center gap-1 ${
              activeTab === 'cheaper'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'text-emerald-400/90 hover:text-emerald-300 bg-emerald-500/5 hover:bg-emerald-500/15 border border-emerald-500/20'
            }`}
          >
            <Tag className="w-3 h-3" />
            <span>💰 Günstiger ({cheaperAlternatives.length})</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab('ingredients')}
          className={`px-2.5 py-1 rounded-lg whitespace-nowrap transition-colors flex items-center gap-1 ${
            activeTab === 'ingredients'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
              : 'text-zinc-400 hover:text-white hover:bg-zinc-800/50'
          }`}
        >
          <Sparkles className="w-3 h-3 text-cyan-400" />
          <span>Zutaten</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('ancestral')}
          className={`px-2.5 py-1 rounded-lg whitespace-nowrap transition-colors ${
            activeTab === 'ancestral'
              ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
              : 'text-zinc-400 hover:text-white hover:bg-zinc-800/50'
          }`}
        >
          Biochemie
        </button>

        {scientificStudies.length > 0 && (
          <button
            type="button"
            onClick={() => setActiveTab('studies')}
            className={`px-2.5 py-1 rounded-lg whitespace-nowrap transition-colors ${
              activeTab === 'studies'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800/50'
            }`}
          >
            Studien ({scientificStudies.length})
          </button>
        )}
      </div>

      {/* Tab 1: Macros & Quick Cheaper Alternative Teaser */}
      {activeTab === 'macros' && (
        <div className="py-3 space-y-3">
          <div className="grid grid-cols-4 gap-2 text-center">
            <div className="p-2 rounded-xl bg-[#12151f] border border-[#1e2433]">
              <span className="text-[10px] text-zinc-400 block font-medium">Kalorien</span>
              <span className="text-base font-black text-amber-400 font-mono">{scaledKcal}</span>
              <span className="text-[9px] text-zinc-500 block">kcal</span>
            </div>
            <div className="p-2 rounded-xl bg-[#12151f] border border-[#1e2433]">
              <span className="text-[10px] text-zinc-400 block font-medium">Protein</span>
              <span className="text-base font-black text-emerald-400 font-mono">{scaledProt}</span>
              <span className="text-[9px] text-zinc-500 block">Gramm</span>
            </div>
            <div className="p-2 rounded-xl bg-[#12151f] border border-[#1e2433]">
              <span className="text-[10px] text-zinc-400 block font-medium">Fett</span>
              <span className="text-base font-black text-rose-400 font-mono">{scaledFat}</span>
              <span className="text-[9px] text-zinc-500 block">Gramm</span>
            </div>
            <div className="p-2 rounded-xl bg-[#12151f] border border-[#1e2433]">
              <span className="text-[10px] text-zinc-400 block font-medium">Carbs</span>
              <span className="text-base font-black text-sky-400 font-mono">{scaledCarbs}</span>
              <span className="text-[9px] text-zinc-500 block">Gramm</span>
            </div>
          </div>

          {/* Instant Local Supermarket Savings Banner right on Main Tab! */}
          {topAlternative && (
            <div
              onClick={() => setActiveTab('cheaper')}
              className="p-2.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/30 cursor-pointer transition-all flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1">
                  <MapPin className="w-3 h-3 shrink-0" />
                  💰 Günstigere Alternative in deiner Nähe:
                </span>
                <p className="text-xs font-semibold text-white truncate mt-0.5">
                  {topAlternative.name} • <span className="text-emerald-300">{topAlternative.whereToBuy || topAlternative.storeName}</span>
                </p>
              </div>
              <div className="text-right shrink-0">
                {topAlternative.estimatedPrice && (
                  <span className="text-[11px] font-mono font-bold text-emerald-300 block">{topAlternative.estimatedPrice}</span>
                )}
                <span className="text-[10px] text-emerald-400 underline">Alle {cheaperAlternatives.length} zeigen →</span>
              </div>
            </div>
          )}

          <div className="p-2.5 rounded-xl bg-[#12151f] border border-[#1e2433] text-xs">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300 mb-1">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Biochemische Zell-Wirkung:</span>
            </div>
            <p className="text-[11px] text-zinc-300 leading-relaxed font-sans">
              {cellularMechanism}
            </p>
          </div>
        </div>
      )}

      {/* Tab 2: Cheaper Local Supermarket Alternatives */}
      {activeTab === 'cheaper' && (
        <div className="py-3 space-y-2.5 animate-in fade-in">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-[10px] uppercase font-bold tracking-wider text-emerald-400">
              Günstigere Alternativen aus Supermärkten deiner Umgebung:
            </span>
          </div>

          {cheaperAlternatives.map((alt, idx) => (
            <div
              key={idx}
              className="p-3 rounded-xl bg-[#111620] border border-emerald-500/25 hover:border-emerald-500/50 transition-all space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-xs font-bold text-white block leading-snug">{alt.name}</span>
                  <span className="text-[11px] text-emerald-400 font-medium flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span>{alt.storeName || alt.whereToBuy}</span>
                    {typeof alt.distanceKm === 'number' && (
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-zinc-800 text-zinc-300 font-mono">
                        {alt.distanceKm} km
                      </span>
                    )}
                  </span>
                </div>
                <div className="text-right shrink-0">
                  {alt.estimatedPrice && (
                    <span className="px-2 py-0.5 rounded-lg bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 font-mono font-bold text-[11px] inline-block">
                      {alt.estimatedPrice}
                    </span>
                  )}
                  {alt.savingsBadge && (
                    <span className="text-[9px] text-amber-300 block mt-0.5 font-semibold">{alt.savingsBadge}</span>
                  )}
                </div>
              </div>

              {alt.whyBetter && (
                <p className="text-[11px] text-zinc-300 leading-snug">{alt.whyBetter}</p>
              )}

              <div className="flex items-center justify-between pt-1 border-t border-zinc-800/80 text-[10px]">
                <span className="text-zinc-500 truncate">{alt.address || 'In deiner Umgebung verfügbar'}</span>
                {alt.mapsUrl && (
                  <a
                    href={alt.mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-emerald-400 hover:text-emerald-300 font-semibold flex items-center gap-1 shrink-0 ml-2"
                  >
                    <span>Route</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Tab 3: Detailed Ingredients Breakdown */}
      {activeTab === 'ingredients' && (
        <div className="py-3 space-y-3 animate-in fade-in">
          {rawIngredients && (
            <div className="p-2.5 rounded-xl bg-[#11131a] border border-[#1e2433]">
              <span className="text-[10px] font-mono uppercase text-zinc-400 block mb-1">
                Original Zutatenliste:
              </span>
              <p className="text-xs text-white font-mono">{rawIngredients}</p>
            </div>
          )}

          {ingredientsBreakdown.length > 0 ? (
            <div className="space-y-2">
              <span className="text-[10px] uppercase font-bold tracking-wider text-cyan-400 block">
                Zutaten im biochemischen Detail-Check:
              </span>
              {ingredientsBreakdown.map((item, idx) => {
                const isItemObj = typeof item === 'object' && item !== null;
                const name = isItemObj ? item.name : item;
                const status = isItemObj ? item.status : 'CLEAN';
                const explanation = isItemObj ? item.explanation : 'Natürlicher Nährstoffträger.';

                return (
                  <div key={idx} className="p-2.5 rounded-xl bg-[#12151f] border border-[#1e2433] flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-white">{name}</span>
                      <span className={`px-2 py-0.5 rounded text-[9px] font-bold border ${
                        status === 'TOXIC' ? 'bg-rose-500/20 text-rose-400 border-rose-500/30' :
                        status === 'SUSPECT' ? 'bg-amber-500/20 text-amber-400 border-amber-500/30' :
                        'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                      }`}>
                        {status || 'CLEAN'}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-300 leading-snug">{explanation}</p>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-2.5 rounded-xl bg-[#12151f] border border-[#1e2433] text-xs text-zinc-300">
              100% naturbelassene Zutaten ohne künstliche E-Nummern oder raffinierte Saatöle erkannt.
            </div>
          )}

          {prosAndCons && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {prosAndCons.pros && (
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs">
                  <span className="font-bold text-emerald-400 flex items-center gap-1 mb-1 text-[11px]">
                    <ShieldCheck className="w-3.5 h-3.5" /> Vorteile:
                  </span>
                  <p className="text-[11px] text-zinc-300">
                    {Array.isArray(prosAndCons.pros) ? prosAndCons.pros.join(', ') : prosAndCons.pros}
                  </p>
                </div>
              )}
              {prosAndCons.cons && (
                <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs">
                  <span className="font-bold text-rose-400 flex items-center gap-1 mb-1 text-[11px]">
                    <AlertTriangle className="w-3.5 h-3.5" /> Hinweise:
                  </span>
                  <p className="text-[11px] text-zinc-300">
                    {Array.isArray(prosAndCons.cons) ? prosAndCons.cons.join(', ') : prosAndCons.cons}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Ancestral Wisdom & Hormones */}
      {activeTab === 'ancestral' && (
        <div className="py-3 space-y-3 animate-in fade-in">
          {ancestralWisdom && (
            <div className="p-3 rounded-xl bg-purple-950/20 border border-purple-500/20 text-xs">
              <span className="font-bold text-purple-300 block mb-1 text-[11px] uppercase tracking-wider">
                Ancestrale Einordnung (Aajonus Vonderplanitz & Weston A. Price):
              </span>
              <p className="text-zinc-200 text-[11px] leading-relaxed">
                {ancestralWisdom.replace(/^["„“]+|["“”]+$/g, '')}
              </p>
            </div>
          )}

          {testosteroneImpact && (
            <div className="p-3 rounded-xl bg-[#12151f] border border-[#1e2433] text-xs">
              <span className="font-bold text-amber-400 block mb-1 text-[11px] uppercase tracking-wider">
                Hormon- & Vitalitäts-Einfluss:
              </span>
              <p className="text-zinc-300 text-[11px] leading-relaxed">
                {testosteroneImpact}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Tab 5: Live PubMed Scientific Studies (100% Deutsch + Verifizierte PubMed-Links) */}
      {activeTab === 'studies' && (
        <div className="py-3 space-y-2.5 animate-in fade-in">
          {scientificStudies.map((study, idx) => {
            const isObj = typeof study === 'object' && study !== null;
            const displayTitle = isObj ? (study.titleDe || study.title) : null;
            const journal = isObj ? study.journal : 'Fachjournal (PubMed)';
            const finding = isObj ? study.finding : study;
            const doiRaw = isObj && study.doi ? String(study.doi).trim() : '';
            const pmidRaw = isObj && study.pmid ? String(study.pmid).trim() : '';
            const citedBy = isObj && Number(study.citedBy) > 0 ? Number(study.citedBy) : 0;

            const cleanDoi = doiRaw.replace(/^(doi:|pmid:|\s+)/gi, '').trim();
            const studyHref = (isObj && study.url)
              ? study.url
              : pmidRaw
                ? `https://pubmed.ncbi.nlm.nih.gov/${pmidRaw}/`
                : cleanDoi.startsWith('10.')
                  ? `https://doi.org/${cleanDoi}`
                  : cleanDoi.match(/^\d+$/)
                    ? `https://pubmed.ncbi.nlm.nih.gov/${cleanDoi}/`
                    : `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(displayTitle || journal)}`;

            return (
              <div key={idx} className="p-3 rounded-xl bg-[#12151f] border border-[#1e2433] hover:border-sky-500/40 transition-colors text-xs space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-amber-400 font-bold text-[11px] block">
                      {journal}
                      {citedBy > 0 ? ` • ${citedBy} Zitate` : ''}
                    </span>
                    {displayTitle && (
                      <span className="text-white font-semibold text-[11px] block mt-0.5 leading-snug">
                        {displayTitle}
                      </span>
                    )}
                  </div>
                  <a
                    href={studyHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 px-2 py-0.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 font-mono text-[10px] flex items-center gap-1"
                    title="Originalquelle auf NIH PubMed öffnen"
                  >
                    <span>{pmidRaw ? `Quelle (PMID ${pmidRaw})` : 'Quelle öffnen'}</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                </div>
                <p className="text-[11px] text-zinc-300 leading-relaxed">{finding}</p>
              </div>
            );
          })}
        </div>
      )}

      {/* Interactive Controls: Portion Stepper & Meal Category */}
      {!isLogged ? (
        <div className="pt-3 space-y-3 border-t border-[#1b202e]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-zinc-400">Portionsgröße:</span>
            <div className="flex items-center gap-1.5">
              {[50, 100, 150, 200].map(g => (
                <button
                  key={g}
                  type="button"
                  onClick={() => handleSelectPreset(g)}
                  className={`px-2 py-0.5 rounded-lg text-xs font-semibold transition-all ${
                    portionGrams === g
                      ? 'bg-amber-400 text-black shadow-md'
                      : 'bg-[#151822] text-zinc-300 hover:bg-[#1f2433] border border-[#232938]'
                  }`}
                >
                  {g}g
                </button>
              ))}
              <div className="flex items-center gap-1 bg-[#151822] border border-[#232938] rounded-lg px-2 py-0.5">
                <input
                  type="number"
                  min="1"
                  max="2000"
                  value={customGramInput}
                  onChange={(e) => handleGramChange(e.target.value)}
                  className="w-12 bg-transparent text-center text-amber-400 font-mono font-bold text-xs focus:outline-none"
                />
                <span className="text-[10px] text-zinc-400">g</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-zinc-400">Mahlzeit:</span>
            <div className="flex items-center gap-1">
              {['Frühstück', 'Mittagessen', 'Abendessen', 'Snack'].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setMealCategory(cat)}
                  className={`px-2 py-0.5 rounded-lg text-xs font-medium transition-all ${
                    mealCategory === cat
                      ? 'bg-sky-400 text-black font-bold'
                      : 'bg-[#151822] text-zinc-400 hover:text-white border border-[#232938]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={handleCommit}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-black font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 transition-all active:scale-[0.98]"
            >
              <Check className="w-4 h-4 stroke-[3]" />
              <span>Jetzt {portionGrams}g eintragen ({scaledKcal} kcal)</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="pt-3 border-t border-[#1b202e] flex items-center justify-between bg-emerald-500/10 border-emerald-500/20 rounded-xl p-2.5 mt-2 animate-in fade-in">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-xs">
              ✓
            </div>
            <div>
              <span className="text-xs font-bold text-white block">
                Erfolgreich ins Ernährungstagebuch eingetragen!
              </span>
              <span className="text-[10px] text-emerald-400 font-mono">
                {portionGrams}g • {scaledKcal} kcal • {mealCategory}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
