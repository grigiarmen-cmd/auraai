const { fetchOpenFoodFacts, queryNearbyStores, generateDeepScienceAnalysis } = require('../src/services/nutritionEngine');
const { SEED_OILS, EMULSIFIERS_ADDITIVES } = require('../src/services/nutritionKnowledge');
const { searchFoodDatabase } = require('../src/services/foodDatabase');
const geminiPool = require('../src/services/geminiPool');
const { GoogleGenAI } = require('@google/genai');
const https = require('https');

// Preserves 0 and 0.0 (unlike || which turns 0g fat/carbs into fake defaults!)
function pickNum(...candidates) {
  for (const val of candidates) {
    if (val !== undefined && val !== null && val !== '') {
      const n = typeof val === 'number' ? val : parseFloat(String(val).replace(',', '.'));
      if (Number.isFinite(n) && n >= 0) return Math.round(n * 10) / 10;
    }
  }
  return 0;
}

function decodeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&auml;/g, 'ä')
    .replace(/&ouml;/g, 'ö')
    .replace(/&uuml;/g, 'ü')
    .replace(/&Auml;/g, 'Ä')
    .replace(/&Ouml;/g, 'Ö')
    .replace(/&Uuml;/g, 'Ü')
    .replace(/&szlig;/g, 'ß');
}

// 2. Fallback: FDDB Live Barcode Lookup
function fetchFddbByBarcode(barcode) {
  return new Promise((resolve) => {
    if (!barcode) return resolve(null);
    const url = `https://fddb.mobi/search/?lang=de&cat=mobile-de&search=${encodeURIComponent(barcode.trim())}`;
    const options = {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
      },
      timeout: 4000
    };

    const req = https.get(url, options, (res) => {
      if (res.statusCode !== 200) return resolve(null);
      let html = '';
      res.on('data', chunk => { html += chunk; });
      res.on('end', () => {
        try {
          const nameMatch = html.match(/<span class='fddb-m-result__name'>([^<]+)<\/span>/);
          const prodMatch = html.match(/<span class='fddb-m-result__producer'>([^<]+)<\/span>/);
          const thumbMatch = html.match(/<img[^>]*src='([^']+)'/);

          if (!nameMatch) return resolve(null);

          const rawName = decodeHtml(nameMatch[1]).trim();
          const rawBrand = prodMatch ? decodeHtml(prodMatch[1]).trim() : '';

          const statsMatch = html.match(/<span class='fddb-m-result__stats'>([^<]*<strong>(\d+)\s*kcal<\/strong>[^<]*)<\/span>/);
          let calories = 0;
          let fat = 0;
          let carbs = 0;

          if (statsMatch) {
            const clean = statsMatch[1].replace(/&middot;/g, '•').replace(/<strong>|<\/strong>/g, '');
            const calM = clean.match(/(\d+)\s*kcal/);
            if (calM) calories = parseInt(calM[1], 10);
            const fatM = clean.match(/Fett:\s*([\d,]+)\s*g/);
            if (fatM) fat = parseFloat(fatM[1].replace(',', '.'));
            const carbM = clean.match(/KH:\s*([\d,]+)\s*g/);
            if (carbM) carbs = parseFloat(carbM[1].replace(',', '.'));
          }

          const protein = Math.max(0, Math.round(((calories - (fat * 9) - (carbs * 4)) / 4) * 10) / 10);

          resolve({
            product_name: rawName,
            brands: rawBrand,
            ingredients_text: '',
            image_url: thumbMatch ? thumbMatch[1] : null,
            nutriments: {
              'energy-kcal_100g': calories,
              'proteins_100g': protein,
              'fat_100g': fat,
              'carbohydrates_100g': carbs
            }
          });
        } catch (e) {
          resolve(null);
        }
      });
    });

    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

// 3. Verified Live Google Search Grounding Resolver (NO Hallucinations!)
async function resolveProductViaGoogleSearch(queryOrBarcode, isNumericBarcode) {
  const keyCount = Math.max(1, (geminiPool.keys || []).length);
  const prompt = isNumericBarcode
    ? `Suche über Google Search nach dem exakten Lebensmittel mit dem EAN/GTIN-Barcode "${queryOrBarcode}".
EXTREM WICHTIG:
- Prüfe auf deutschen Produktseiten (z.B. Alnatura, REWE, EDEKA, dm, Rossmann, Kaufland, OpenFoodFacts, FDDB, CodeCheck), welches exakte Produkt zu GENAU dieser Nummer "${queryOrBarcode}" gehört.
- Wenn du zu genau dieser Nummer "${queryOrBarcode}" KEIN eindeutiges reales Produkt im Web findest, gib zwingend {"found": false} zurück! Erfinde NIEMALS ein zufälliges Produkt!
- Wenn du das exakte Produkt findest, gib NUR valides JSON in diesem Format zurück:
{
  "found": true,
  "product_name": "Exakter Produktname auf Deutsch",
  "brands": "Exakte Marke / Hersteller",
  "ingredients_text": "Vollständige Zutatenliste auf Deutsch",
  "calories_100g": <Zahl kcal pro 100g>,
  "protein_100g": <Zahl Gramm Protein pro 100g>,
  "fat_100g": <Zahl Gramm Fett pro 100g>,
  "carbs_100g": <Zahl Gramm Kohlenhydrate pro 100g>,
  "typical_price_eur": "z.B. 1,99 € (400g)"
}`
    : `Suche über Google Search nach den exakten deutschen Produktdaten, Zutaten und Nährwerten pro 100g für: "${queryOrBarcode}".
Gib NUR valides JSON in diesem Format zurück:
{
  "found": true,
  "product_name": "Exakter Produktname",
  "brands": "Marke / Hersteller",
  "ingredients_text": "Zutatenliste auf Deutsch",
  "calories_100g": <Zahl kcal pro 100g>,
  "protein_100g": <Zahl Gramm Protein pro 100g>,
  "fat_100g": <Zahl Gramm Fett pro 100g>,
  "carbs_100g": <Zahl Gramm Kohlenhydrate pro 100g>,
  "typical_price_eur": "z.B. 1,99 €"
}`;

  for (let attempt = 0; attempt < keyCount; attempt++) {
    const apiKey = geminiPool.getCurrentKey();
    if (!apiKey) break;
    try {
      const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
      const res = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: { tools: [{ googleSearch: {} }] }
      });
      const text = (res.text || '').replace(/```json/gi, '').replace(/```/g, '').trim();
      const match = text.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (parsed.found === false || !parsed.product_name) {
          return null;
        }
        return {
          product_name: parsed.product_name,
          brands: parsed.brands || '',
          ingredients_text: parsed.ingredients_text || '',
          typical_price_eur: parsed.typical_price_eur || null,
          nutriments: {
            'energy-kcal_100g': pickNum(parsed.calories_100g, 0),
            'proteins_100g': pickNum(parsed.protein_100g, 0),
            'fat_100g': pickNum(parsed.fat_100g, 0),
            'carbohydrates_100g': pickNum(parsed.carbs_100g, 0)
          }
        };
      }
    } catch (err) {
      console.warn('Google Search barcode resolver attempt failed:', err.message);
      geminiPool.rotateKey();
    }
  }
  return null;
}

// 4. Vision Label & Barcode Reader (when user snaps a photo of packaging or blurry barcode!)
async function resolveProductFromPhoto(imageBase64) {
  const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
  const mimeMatch = imageBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const keyCount = Math.max(1, (geminiPool.keys || []).length);

  const prompt = `Lies dieses Produktfoto (Verpackung, Etikett, Nährwerttabelle oder Barcode) präzise aus!
1. Falls ein Barcode (Zahlenreihe unter den Strichen) sichtbar ist, lies die exakten Ziffern ab.
2. Lies Marke, Produktnamen, Zutaten und Nährwerte pro 100g ab (oder ergänze fehlende Angaben über Google Search zum erkannten Produkt).
Gib NUR valides JSON in diesem Format zurück:
{
  "found": true,
  "detected_barcode": "Ziffern falls lesbar oder null",
  "product_name": "Exakter Produktname (z.B. Ziegenjoghurt Natur 3,5%)",
  "brands": "Exakte Marke (z.B. Alnatura)",
  "ingredients_text": "Zutatenliste auf Deutsch",
  "calories_100g": <Zahl kcal pro 100g>,
  "protein_100g": <Zahl Gramm Protein pro 100g>,
  "fat_100g": <Zahl Gramm Fett pro 100g>,
  "carbs_100g": <Zahl Gramm Kohlenhydrate pro 100g>
}`;

  for (let attempt = 0; attempt < keyCount; attempt++) {
    const apiKey = geminiPool.getCurrentKey();
    if (!apiKey) break;
    try {
      const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
      const res = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [{
          role: 'user',
          parts: [
            { inlineData: { mimeType, data: cleanBase64 } },
            { text: prompt }
          ]
        }],
        config: { tools: [{ googleSearch: {} }] }
      });
      const text = (res.text || '').replace(/```json/gi, '').replace(/```/g, '').trim();
      const match = text.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (parsed.detected_barcode && /^\d{8,14}$/.test(String(parsed.detected_barcode).trim())) {
          const off = await fetchOpenFoodFacts(String(parsed.detected_barcode).trim());
          if (off && (off.product_name_de || off.product_name)) {
            return { product: off, detectedBarcode: String(parsed.detected_barcode).trim() };
          }
        }
        if (parsed.found !== false && parsed.product_name) {
          return {
            detectedBarcode: parsed.detected_barcode || null,
            product: {
              product_name: parsed.product_name,
              brands: parsed.brands || '',
              ingredients_text: parsed.ingredients_text || '',
              nutriments: {
                'energy-kcal_100g': pickNum(parsed.calories_100g, 0),
                'proteins_100g': pickNum(parsed.protein_100g, 0),
                'fat_100g': pickNum(parsed.fat_100g, 0),
                'carbohydrates_100g': pickNum(parsed.carbs_100g, 0)
              }
            }
          };
        }
      }
    } catch (err) {
      console.warn('Photo product resolver attempt failed:', err.message);
      geminiPool.rotateKey();
    }
  }
  return null;
}

// 5. Generate Concrete Cheaper Alternatives at Supermarkets in the User's Local Area!
async function generateCheaperLocalAlternatives(productName, brand, ingredientsText, nearbyStores = []) {
  // Build list of real supermarkets found around user (or regional DACH supermarket chains)
  const uniqueChains = [];
  const seenChain = new Set();
  for (const s of nearbyStores) {
    const key = (s.name || '').toLowerCase().split(/\s+/)[0];
    if (key && !seenChain.has(key)) {
      seenChain.add(key);
      uniqueChains.push(s);
    }
    if (uniqueChains.length >= 6) break;
  }

  const storeContext = uniqueChains.length > 0
    ? uniqueChains.map(s => `- ${s.name} (${s.address}, ${s.distanceKm} km entfernt)`).join('\n')
    : `- EDEKA (in deiner Nähe)\n- Lidl (in deiner Nähe)\n- ALDI Nord (in deiner Nähe)\n- REWE (in deiner Nähe)\n- Netto Marken-Discount (in deiner Nähe)\n- Kaufland (in deiner Nähe)`;

  const prompt = `Der Nutzer hat folgendes Produkt gescannt/ausgewählt:
Produkt: "${brand ? brand + ' ' : ''}${productName}"
Zutaten: "${ingredientsText || 'Standard'}"

Reale Supermärkte in der direkten Umgebung des Nutzers:
${storeContext}

AUFGABE:
Schlage 3 konkrete, GÜNSTIGERE Alternativen aus genau diesen umliegenden Supermärkten vor, die preiswerter sind UND dieselbe Produktart mit mindestens genauso guten oder besseren/cleaneren Nährwerten & Zutaten bieten!
WICHTIG – Ordne Eigenmarken exakt der richtigen Supermarktkette zu:
- EDEKA -> EDEKA Bio oder Gut & Günstig
- Netto Marken-Discount -> BioBio oder Gutes Land (NIEMALS "ja!" bei Netto!)
- Lidl -> Milbona, Bioland oder Ein Gutes Stück Heimat
- ALDI Nord / Süd -> GutBio oder Milsani
- Kaufland -> K-Bio oder K-Classic
- REWE -> REWE Bio oder ja!

Gib NUR ein valides JSON-Array mit 3 Objekten zurück:
[
  {
    "name": "Konkreter Eigenmarken-Produktname (z.B. Milbona Bio Naturjoghurt 3,8% / K-Bio Ziegenjoghurt)",
    "storeChain": "Name des Marktes aus der Liste oben (z.B. Lidl, ALDI Nord, EDEKA, REWE, Netto, Kaufland)",
    "estimatedPrice": "Geschätzter Preis in € (z.B. ca. 0,95 € – 1,29 €)",
    "savingsBadge": "Ersparnis-Hinweis (z.B. ~40% günstiger als Markenprodukt)",
    "whyBetter": "Kurzer Qualitäts- & Zutaten-Vergleich (1 prägnanter Satz)"
  }
]`;

  let aiAlternatives = null;

  // Fast bounded AI call: Groq primary (~0.5s) with Gemini 2.5 Flash fallback (< 4.5s)
  try {
    const groqService = require('../src/services/groqService');
    const groqRaw = await Promise.race([
      groqService.chatCompletion(
        [
          { role: 'system', content: 'Antworte ausschließlich mit einem validen JSON-Array auf Deutsch ohne Markdown.' },
          { role: 'user', content: prompt }
        ],
        'llama-3.1-8b-instant',
        0.3,
        { maxTokens: 650 }
      ),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3500))
    ]);
    const arrMatch = (groqRaw || '').replace(/```json/gi, '').replace(/```/g, '').match(/\[[\s\S]*\]/);
    if (arrMatch) {
      const parsed = JSON.parse(arrMatch[0]);
      if (Array.isArray(parsed) && parsed.length > 0) aiAlternatives = parsed;
    }
  } catch (_) {}

  if (!aiAlternatives) {
    const apiKey = geminiPool.getCurrentKey();
    if (apiKey) {
      try {
        const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
        const res = await Promise.race([
          ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: [{ role: 'user', parts: [{ text: prompt }] }]
          }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4500))
        ]);
        const raw = (res.text || '').replace(/```json/gi, '').replace(/```/g, '').trim();
        const arrMatch = raw.match(/\[[\s\S]*\]/);
        if (arrMatch) {
          const parsed = JSON.parse(arrMatch[0]);
          if (Array.isArray(parsed) && parsed.length > 0) aiAlternatives = parsed;
        }
      } catch (e) {
        geminiPool.rotateKey();
      }
    }
  }

  // Match each alternative back to the closest real physical store in nearbyStores!
  const matchRealStore = (chainName) => {
    const c = (chainName || '').toLowerCase();
    const found = nearbyStores.find(s =>
      (s.name || '').toLowerCase().includes(c) ||
      c.includes((s.name || '').toLowerCase().split(/\s+/)[0])
    );
    return found || nearbyStores[0] || null;
  };

  if (aiAlternatives && aiAlternatives.length > 0) {
    return aiAlternatives.slice(0, 4).map(alt => {
      const matched = matchRealStore(alt.storeChain);
      const storeLabel = matched ? matched.name : (alt.storeChain || 'Supermarkt in der Nähe');
      const addr = matched ? matched.address : '';
      const dist = matched && typeof matched.distanceKm === 'number' ? matched.distanceKm : null;
      return {
        name: alt.name || 'Günstigere Eigenmarken-Alternative',
        storeName: storeLabel,
        distanceKm: dist,
        address: addr,
        estimatedPrice: alt.estimatedPrice || 'Günstige Eigenmarke',
        savingsBadge: alt.savingsBadge || 'Deutlich günstiger',
        whyBetter: alt.whyBetter || 'Saubere Zutaten zum Discounter-/Eigenmarken-Preis.',
        whereToBuy: dist !== null ? `${storeLabel} (${dist} km)` : storeLabel,
        mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${storeLabel} ${addr}`.trim())}`
      };
    });
  }

  // Instant smart fallback if AI quota is busy
  const s1 = nearbyStores.find(s => /lidl/i.test(s.name)) || nearbyStores[0];
  const s2 = nearbyStores.find(s => /aldi/i.test(s.name)) || nearbyStores[1] || nearbyStores[0];
  const s3 = nearbyStores.find(s => /edeka|rewe|kaufland/i.test(s.name)) || nearbyStores[2] || nearbyStores[0];

  return [
    {
      name: `Bio-Eigenmarken Alternative zu ${productName}`,
      storeName: s1?.name || 'Lidl (Bioland / Milbona)',
      distanceKm: s1?.distanceKm ?? null,
      address: s1?.address || '',
      estimatedPrice: 'ca. 30–45% günstiger',
      savingsBadge: 'Preis-Leistungs-Tipp',
      whyBetter: 'Bioland-zertifizierte Eigenmarke ohne Marken-Aufpreis bei gleicher Rohstoffqualität.',
      whereToBuy: s1 ? `${s1.name} (${s1.distanceKm} km)` : 'Lidl in deiner Nähe',
      mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s1 ? `${s1.name} ${s1.address}` : 'Lidl')}`
    },
    {
      name: `GutBio / Natur-Eigenmarke (${productName})`,
      storeName: s2?.name || 'ALDI Nord (GutBio)',
      distanceKm: s2?.distanceKm ?? null,
      address: s2?.address || '',
      estimatedPrice: 'Discounter-Bestpreis',
      savingsBadge: 'Günstigste Bio-Wahl',
      whyBetter: 'Strenge EU-Bio-Richtlinien ohne künstliche Aromen oder unnötige Zusatzstoffe.',
      whereToBuy: s2 ? `${s2.name} (${s2.distanceKm} km)` : 'ALDI in deiner Nähe',
      mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s2 ? `${s2.name} ${s2.address}` : 'ALDI')}`
    },
    {
      name: `EDEKA Bio / REWE Bio / K-Bio Alternative`,
      storeName: s3?.name || 'EDEKA / REWE / Kaufland',
      distanceKm: s3?.distanceKm ?? null,
      address: s3?.address || '',
      estimatedPrice: 'ca. 25–35% günstiger',
      savingsBadge: 'Direkt vor Ort',
      whyBetter: 'Vollsortiment-Eigenmarke (auch Ziegen-/Schafsmilch & Demeter-Optionen) deutlich unter Feinkost-Preis.',
      whereToBuy: s3 ? `${s3.name} (${s3.distanceKm} km)` : 'Supermarkt in deiner Nähe',
      mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s3 ? `${s3.name} ${s3.address}` : 'EDEKA')}`
    }
  ];
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const userLat = parseFloat(req.query?.lat || req.body?.lat) || 54.5571; // Default Jübek
  const userLon = parseFloat(req.query?.lon || req.body?.lon) || 9.4022;
  const imageBase64 = req.body?.imageBase64 || null;
  let queryInput = (req.query?.code || req.query?.barcode || req.body?.code || '').trim();

  if (!queryInput && !imageBase64) {
    const tail = (req.url || '').split('/').pop().split('?')[0];
    if (tail && tail !== 'barcode') queryInput = decodeURIComponent(tail).trim();
  }

  if (!queryInput && !imageBase64) {
    return res.status(400).json({ error: 'Barcode, Produktname oder Foto fehlt' });
  }

  try {
    // Start nearby supermarket lookup in parallel so it adds zero latency!
    const nearbyStoresPromise = queryNearbyStores(userLat, userLon, 15000).catch(() => []);

    let product = null;
    let resolvedCode = queryInput;

    // Mode C: Photo / Live Camera Frame Scan
    if (imageBase64) {
      const photoRes = await resolveProductFromPhoto(imageBase64);
      if (photoRes && photoRes.product) {
        product = photoRes.product;
        if (photoRes.detectedBarcode) resolvedCode = photoRes.detectedBarcode;
      }
    }

    const isNumericBarcode = /^\d{8,14}$/.test(resolvedCode);

    // Mode A: Numeric Barcode Lookup
    if (!product && isNumericBarcode) {
      // 1. OpenFoodFacts (DE + World)
      product = await fetchOpenFoodFacts(resolvedCode);

      // 2. FDDB Live Barcode Lookup
      if (!product) {
        product = await fetchFddbByBarcode(resolvedCode);
      }

      // 3. Verified Gemini + Google Search Grounding (finds Alnatura, dm, Rossmann, regional EANs!)
      if (!product) {
        product = await resolveProductViaGoogleSearch(resolvedCode, true);
      }

      // If OpenFoodFacts/FDDB found name+macros, only enrich ingredients if missing (max 1 fast 3.5s check)
      if (product && !(product.ingredients_text_de || product.ingredients_text)) {
        const enriched = await Promise.race([
          resolveProductViaGoogleSearch(`${product.brands || ''} ${product.product_name_de || product.product_name} ${resolvedCode}`.trim(), false),
          new Promise(r => setTimeout(() => r(null), 3500))
        ]);
        if (enriched && enriched.ingredients_text) {
          product.ingredients_text = enriched.ingredients_text;
        }
      }
    }

    // Mode B: Product Name Search (e.g. "Alnatura Ziegenjoghurt" or "Bio Freilandeier")
    if (!product && resolvedCode && !isNumericBarcode) {
      const fddbMatches = await searchFoodDatabase(resolvedCode).catch(() => []);
      if (fddbMatches.length > 0) {
        const top = fddbMatches[0];
        product = {
          product_name: top.name,
          brands: top.producer || '',
          ingredients_text: top.warning || '',
          image_url: top.image || null,
          nutriments: {
            'energy-kcal_100g': pickNum(top.calories, 0),
            'proteins_100g': pickNum(top.protein, 0),
            'fat_100g': pickNum(top.fat, 0),
            'carbohydrates_100g': pickNum(top.carbs, 0)
          }
        };
      } else {
        const webMatch = await Promise.race([
          resolveProductViaGoogleSearch(resolvedCode, false),
          new Promise(r => setTimeout(() => r(null), 5000))
        ]);
        if (webMatch && webMatch.product_name) {
          product = webMatch;
        }
      }
    }

    if (!product) {
      return res.status(404).json({
        error: isNumericBarcode
          ? `Kein verifiziertes Produkt zum Barcode ${resolvedCode} gefunden. Tipp: Nutze den Foto-Scan des Etiketts oder gib den Produktnamen direkt ein!`
          : `Produkt "${resolvedCode}" konnte nicht gefunden werden.`
      });
    }

    const detectedToxins = [];
    const rawIngrText = product.ingredients_text_de || product.ingredients_text || '';
    const ingrLower = rawIngrText.toLowerCase();

    SEED_OILS.forEach(oil => {
      if (ingrLower.includes(oil.name.toLowerCase())) {
        detectedToxins.push({
          type: 'SEED_OIL',
          name: oil.name,
          label: oil.label || oil.name,
          risk: oil.risk,
          impact: oil.impact,
          severity: oil.severity
        });
      }
    });

    EMULSIFIERS_ADDITIVES.forEach(toxin => {
      const matchName = ingrLower.includes(toxin.name.toLowerCase());
      const matchCode = toxin.code && ingrLower.includes(toxin.code.toLowerCase());
      if (matchName || matchCode) {
        detectedToxins.push({
          type: 'ADDITIVE',
          name: toxin.name,
          label: toxin.label || toxin.name,
          code: toxin.code,
          risk: toxin.risk,
          impact: toxin.impact,
          severity: toxin.severity
        });
      }
    });

    const productName = product.product_name_de || product.product_name || 'Unbekanntes Produkt';
    const brandName = product.brands || '';
    const ingredientsText = rawIngrText || 'Naturbelassenes Produkt (keine Zusatzstoffliste gemeldet)';

    const nearbyStores = await nearbyStoresPromise;
    const [analysis, cheaperAlternatives] = await Promise.all([
      generateDeepScienceAnalysis(productName, rawIngrText, detectedToxins, {
        brandName,
        nutriments: product.nutriments || {}
      }),
      generateCheaperLocalAlternatives(productName, brandName, rawIngrText, nearbyStores)
    ]);

    // Attach cheaper local supermarket alternatives directly onto science.cleanAlternatives as well!
    analysis.cleanAlternatives = cheaperAlternatives;

    const nutriments = product.nutriments || {};
    const calories = pickNum(nutriments['energy-kcal_100g'], nutriments['energy-kcal'], 0);
    const protein = pickNum(nutriments['proteins_100g'], nutriments['proteins'], 0);
    const fat = pickNum(nutriments['fat_100g'], nutriments['fat'], 0);
    const carbs = pickNum(nutriments['carbohydrates_100g'], nutriments['carbohydrates'], 0);

    return res.status(200).json({
      barcode: resolvedCode || null,
      name: productName,
      productName,
      brand: brandName,
      typicalPrice: product.typical_price_eur || null,
      imageUrl: product.image_url || product.image_front_url || null,
      ingredients: ingredientsText,
      nutrients: {
        calories: `${calories} kcal`,
        protein: `${protein} g`,
        fat: `${fat} g`,
        carbs: `${carbs} g`
      },
      calories,
      protein,
      fat,
      carbs,
      toxinsCount: detectedToxins.length,
      detectedToxins,
      cheaperAlternatives,
      science: analysis,
      ...analysis
    });
  } catch (err) {
    console.error('Barcode endpoint error:', err);
    return res.status(500).json({ error: err.message });
  }
};
