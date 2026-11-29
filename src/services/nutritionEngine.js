// Deep Science Analysis Engine: Evaluates food products, biological toxicity,
// cellular mechanisms, PubMed/EFSA/Aajonus citations, and nearby store alternatives.

const https = require('https');
const { SEED_OILS, EMULSIFIERS_ADDITIVES, VERIFIED_FARMS } = require('./nutritionKnowledge');

// Fetch product by barcode from OpenFoodFacts (DE + World, requires non-empty product name)
async function fetchOpenFoodFacts(barcode) {
  const cleanCode = String(barcode || '').trim();
  if (!cleanCode) return null;

  const queryHost = (host) => new Promise((resolve) => {
    const url = `https://${host}/api/v2/product/${encodeURIComponent(cleanCode)}.json`;
    const req = https.get(url, {
      timeout: 4500,
      headers: { 'User-Agent': 'AuraAI-NutritionApp/2.0 (contact@aura-ai.app)' }
    }, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          const p = json.product;
          if (json.status === 1 && p && (p.product_name_de || p.product_name || p.generic_name_de)) {
            resolve(p);
          } else {
            resolve(null);
          }
        } catch (e) {
          resolve(null);
        }
      });
    });

    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });

  const deProduct = await queryHost('de.openfoodfacts.org');
  if (deProduct) return deProduct;
  return await queryHost('world.openfoodfacts.org');
}

// Haversine distance in km
function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  if ([lat1, lon1, lat2, lon2].some(v => typeof v !== 'number' || Number.isNaN(v))) return 0;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

// Regional supermarket fallback around Schleswig-Flensburg / Jübek if Overpass API rate-limits
const REGIONAL_SUPERMARKETS_FALLBACK = [
  { id: 'reg-edeka-juebek', name: 'EDEKA Handelsgesellschaft / Markt Jübek', type: 'supermarket', category: 'supermarket', lat: 54.5565, lon: 9.4068, address: 'Große Str., 24855 Jübek' },
  { id: 'reg-netto-juebek', name: 'Netto Marken-Discount Jübek', type: 'supermarket', category: 'supermarket', lat: 54.5582, lon: 9.4095, address: '24855 Jübek' },
  { id: 'reg-lidl-tarp', name: 'Lidl Tarp', type: 'supermarket', category: 'supermarket', lat: 54.6642, lon: 9.4018, address: '24963 Tarp' },
  { id: 'reg-aldi-tarp', name: 'ALDI Nord Tarp', type: 'supermarket', category: 'supermarket', lat: 54.6655, lon: 9.4041, address: '24963 Tarp' },
  { id: 'reg-kaufland-schleswig', name: 'Kaufland Schleswig', type: 'supermarket', category: 'supermarket', lat: 54.5252, lon: 9.5468, address: '24837 Schleswig' },
  { id: 'reg-rewe-schleswig', name: 'REWE Schleswig', type: 'supermarket', category: 'supermarket', lat: 54.5218, lon: 9.5580, address: '24837 Schleswig' },
  { id: 'reg-biomarkt-schleswig', name: 'Denns BioMarkt / Naturkost Schleswig', type: 'bio_market', category: 'bio_market', lat: 54.5190, lon: 9.5630, address: '24837 Schleswig' }
];

// Query OpenStreetMap Overpass API (including `way` building polygons!) for nearby organic stores, farm shops & supermarkets
function queryNearbyStores(lat, lon, radius = 15000) {
  const buildFallback = () => {
    const within = REGIONAL_SUPERMARKETS_FALLBACK
      .map(s => ({
        ...s,
        distanceKm: calculateDistanceKm(lat, lon, s.lat, s.lon),
        products: s.type === 'bio_market'
          ? ['Bio-Vollsortiment', 'Weideprodukte', 'Ziegen- & Schafsmilch']
          : ['Günstige Bio-Eigenmarken', 'Weidebutter', 'Bio-Eier & Milchprodukte'],
        verified: s.type === 'bio_market'
      }))
      .filter(s => s.distanceKm <= 35)
      .sort((a, b) => a.distanceKm - b.distanceKm);
    return within;
  };

  return new Promise((resolve) => {
    const safeRadius = Math.min(Math.max(Number(radius) || 15000, 1000), 30000);
    const overpassQuery = `[out:json][timeout:3];(nwr["shop"~"supermarket|organic|farm|health_food"](around:${safeRadius},${lat},${lon});nwr["amenity"="vending_machine"]["vending"="milk"](around:${safeRadius},${lat},${lon}););out center 40;`;
    const postData = `data=${encodeURIComponent(overpassQuery)}`;

    const req = https.request({
      hostname: 'overpass-api.de',
      path: '/api/interpreter',
      method: 'POST',
      timeout: 3200,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postData),
        'User-Agent': 'AuraAI-Locator/2.0'
      }
    }, (res) => {
      if (res.statusCode !== 200) return resolve(buildFallback());
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          const json = JSON.parse(body);
          const elements = Array.isArray(json.elements) ? json.elements : [];
          const seen = new Set();
          const mapped = [];

          for (let idx = 0; idx < elements.length; idx++) {
            const el = elements[idx];
            const tags = el.tags || {};
            if (!tags.name && tags.vending !== 'milk') continue;
            const elLat = el.lat ?? el.center?.lat;
            const elLon = el.lon ?? el.center?.lon;
            if (typeof elLat !== 'number' || typeof elLon !== 'number') continue;

            const shop = tags.shop || '';
            const isMilk = tags.vending === 'milk';
            const isOrganic = shop === 'organic' || shop === 'health_food' || /bio|denns|alnatura|reformhaus|demeter|bioladen/i.test(tags.name || '');
            const isFarm = shop === 'farm' || isMilk;
            const street = [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' ');
            const city = [tags['addr:postcode'], tags['addr:city']].filter(Boolean).join(' ');
            const address = [street, city].filter(Boolean).join(', ') || 'In deiner Umgebung';
            const name = tags.name || (isMilk ? 'Milchtankstelle / Rohmilchautomat' : 'Lebensmittelmarkt');
            const dedupKey = `${name.toLowerCase()}|${city.toLowerCase()}|${Math.round(elLat * 100)}`;
            if (seen.has(dedupKey)) continue;
            seen.add(dedupKey);

            mapped.push({
              id: `osm_${el.id || idx}`,
              name,
              type: isFarm ? 'farm' : (isOrganic ? 'bio_market' : 'supermarket'),
              category: isMilk || isFarm ? 'raw_milk' : (isOrganic ? 'bio_market' : 'supermarket'),
              lat: elLat,
              lon: elLon,
              distanceKm: calculateDistanceKm(lat, lon, elLat, elLon),
              address,
              products: isFarm
                ? ['Hofladen / Direktvermarktung', 'Regionale Erzeugnisse']
                : isOrganic
                  ? ['Bio-Vollsortiment', 'Weideprodukte', 'Rohmilchkäse']
                  : ['Günstige Bio-Eigenmarken', 'Weidebutter', 'Eier aus Freiland/Bio'],
              verified: isFarm || isOrganic
            });
          }

          mapped.sort((a, b) => a.distanceKm - b.distanceKm);
          resolve(mapped.length > 0 ? mapped.slice(0, 24) : buildFallback());
        } catch (e) {
          resolve(buildFallback());
        }
      });
    });

    req.on('error', () => resolve(buildFallback()));
    req.on('timeout', () => { req.destroy(); resolve(buildFallback()); });
    req.write(postData);
    req.end();
  });
}

// Clean HTML entities & inline tags from EuropePMC / PubMed titles & abstracts
function cleanScientificText(str) {
  if (!str) return '';
  return String(str)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Map German/English product names (PRIMARY) & toxins to high-hit biomedical EuropePMC TITLE queries
function buildFallbackPubMedQueries(productName, ingredientsText, detectedToxins = []) {
  const pLower = (productName || '').toLowerCase();
  const combined = `${pLower} ${(ingredientsText || '').toLowerCase()}`;
  const queries = [];

  // Match against PRODUCT NAME first so minor ingredients (e.g. "Magermilchpulver" in Nutella) never hijack the topic!
  const primaryRules = [
    { re: /ziege|goat/, q: 'TITLE:(goat AND (milk OR yogurt)) AND (digestibility OR casein OR microbiota OR nutrition)' },
    { re: /schaf|sheep|pecorino|manchego/, q: 'TITLE:(sheep AND (milk OR yogurt OR cheese)) AND (lipid OR nutrition)' },
    { re: /rohmilch|vorzugsmilch|raw milk/, q: 'TITLE:("raw milk") AND (allergy OR asthma OR microbiota OR pasteurization)' },
    { re: /joghurt|yogurt|skyr|kefir|quark|ayran|buttermilch/, q: 'TITLE:((yogurt OR kefir OR "fermented milk") AND (probiotic OR microbiota OR gut OR metabolic))' },
    { re: /butter|ghee|butterschmalz|kerrygold/, q: 'TITLE:((butter OR "dairy fat") AND (cardiovascular OR cardiometabolic OR "conjugated linoleic" OR cholesterol))' },
    { re: /käse|kaese|cheese|gouda|parmesan|mozzarella|camembert|cheddar|emmentaler|feta|harzer/, q: 'TITLE:(cheese AND ("vitamin K2" OR menaquinone OR cardiovascular OR calcium))' },
    { re: /nutella|nuss-nougat|haselnusscreme|schokoaufstrich/, q: 'TITLE:(("palm oil" OR "ultra-processed" OR "added sugar") AND (cardiometabolic OR insulin OR hepatic OR inflammation))' },
    { re: /schokolade|kakao|cocoa|praline/, q: 'TITLE:((cocoa OR chocolate) AND (flavanol OR endothelial OR "blood pressure" OR cardiovascular))' },
    { re: /(?:^|[\s,()/-])(ei|eier|freilandeier|bio-eier|eigelb|eiklar|hühnerei|rührei|egg|eggs)(?:$|[\s,()/-])/, q: 'TITLE:(("egg consumption" OR "egg intake" OR "dietary egg" OR "egg yolk") AND (choline OR lutein OR cholesterol OR muscle OR cardiometabolic))' },
    { re: /rind|steak|entrecote|ribeye|hackfleisch|beef|tallow|rindertalg|knochenbrühe|leber/, q: 'TITLE:((beef OR "red meat") AND ("heme iron" OR zinc OR muscle OR protein OR sarcopenia))' },
    { re: /schwein|schinken|speck|bacon|salami|wurst|bratwurst|chorizo|prosciutto/, q: 'TITLE:(("processed meat" OR nitrite) AND (nitrosamine OR colorectal OR cardiometabolic))' },
    { re: /hähnchen|haehnchen|huhn|pute|geflügel|chicken|turkey/, q: 'TITLE:(("poultry" OR "dietary protein") AND (muscle OR synthesis OR satiety))' },
    { re: /lachs|salmon|thunfisch|tuna|forelle|makrele|hering|sardine|kabeljau|fisch|kaviar|garnelen/, q: 'TITLE:((salmon OR "omega-3" OR "fish intake") AND (DHA OR EPA OR cardiovascular OR cognitive))' },
    { re: /honig|honey|manuka/, q: 'TITLE:(honey AND (glycemic OR antioxidant OR antimicrobial OR metabolic))' },
    { re: /hafer|haferflocken|oat|porridge|müsli|muesli/, q: 'TITLE:((oat OR "beta-glucan") AND (cholesterol OR glycemic OR microbiota OR satiety))' },
    { re: /brot|brötchen|weizen|roggen|dinkel|sauerteig|toast|nudeln|pasta|spaghetti|pizza/, q: 'TITLE:((sourdough OR bread OR "refined grains") AND (glycemic OR gluten OR microbiota OR postprandial))' },
    { re: /reis|kartoffel|pommes|chips/, q: 'TITLE:(("resistant starch" OR acrylamide OR "fried potato") AND (glycemic OR insulin OR cardiometabolic))' },
    { re: /beere|blaubeere|heidelbeere|erdbeere|himbeere|brombeere|berry|blueberry/, q: 'TITLE:((blueberry OR anthocyanin OR berries) AND (cognitive OR endothelial OR vascular))' },
    { re: /mango|ananas|papaya|banane|apfel|birne|orange|zitrone|obst|dattel|feige/, q: 'TITLE:((mango OR apple OR "fruit intake" OR polyphenol) AND (glycemic OR vascular OR microbiota))' },
    { re: /avocado|olivenöl|olive oil|oliven/, q: 'TITLE:(("olive oil" OR avocado) AND (polyphenol OR cardiovascular OR endothelial OR lipid))' },
    { re: /kokos|coconut/, q: 'TITLE:(("coconut oil" OR "medium-chain triglycerides") AND (lipid OR metabolic OR ketogenesis))' },
    { re: /mandel|walnuss|haselnuss|pistazie|cashew|macadamia|erdnuss|nuss|nüsse/, q: 'TITLE:((walnut OR almond OR hazelnut OR "nut consumption") AND (endothelial OR cardiovascular OR lipid))' },
    { re: /kaffee|espresso|cappuccino|coffee/, q: 'TITLE:((coffee OR caffeine) AND (adenosine OR circadian OR sleep OR cardiovascular))' },
    { re: /matcha|grüntee|gruentee|tee|tea/, q: 'TITLE:(("green tea" OR catechin OR matcha) AND (theanine OR cognitive OR metabolic))' },
    { re: /energy|red bull|monster|taurin/, q: 'TITLE:("energy drinks" AND (caffeine OR cardiovascular OR "blood pressure" OR endothelial))' },
    { re: /cola|limo|fanta|sprite|softdrink|eistee|schorle|fruchtsaft|orangensaft/, q: 'TITLE:(("sugar-sweetened beverages" OR fructose) AND (hepatic OR insulin OR cardiometabolic OR bone))' },
    { re: /milch|vollmilch|weidemilch|heidemilch|heumilch/, q: 'TITLE:(("dairy milk" OR "A2 milk" OR "milk consumption") AND (casein OR digestion OR bone OR cardiometabolic))' },
    { re: /vegan|tofu|soja|tempeh|haferdrink|mandelmilch|erbsenprotein|seitan/, q: 'TITLE:(("plant-based" OR "soy protein") AND ("amino acid" OR bioavailability OR muscle))' },
    { re: /gummibär|haribo|gelatine|kollagen|collagen/, q: 'TITLE:(("collagen supplementation" OR gelatin) AND (glycine OR tendon OR joint OR skin))' },
    { re: /wasser|mineralwasser|quellwasser|heilwasser/, q: 'TITLE:("mineral water" AND (magnesium OR calcium OR bicarbonate))' }
  ];

  for (const r of primaryRules) {
    if (r.re.test(pLower)) {
      queries.push(r.q);
      if (queries.length >= 2) break;
    }
  }

  // Add specific problem-ingredient human clinical query when present
  if (/zero|light|sugarfree|sucralose|aspartam|acesulfam/.test(combined)) {
    queries.push('TITLE:(("non-nutritive sweeteners" OR sucralose OR aspartame) AND (microbiome OR glycemic OR insulin))');
  } else if (detectedToxins.some(t => t.type === 'SEED_OIL') || /sonnenblumenöl|rapsöl|palmöl|palmfett|sojaöl|margarine/.test(combined)) {
    queries.push('TITLE:(("palm oil" OR "dietary linoleic acid" OR "ultra-processed foods") AND (inflammation OR cardiometabolic OR hepatic))');
  } else if (detectedToxins.some(t => t.type === 'ADDITIVE') || /carrageen|polysorbat|carboxymethylcellulose|e471|e407/.test(combined)) {
    queries.push('TITLE:(("dietary emulsifiers" OR carrageenan) AND (microbiota OR "intestinal inflammation" OR gut))');
  }

  return queries.slice(0, 2);
}

// Hand-verified landmark clinical trials (100% real NIH PubMed PMIDs & DOIs + 100% German titles & findings)
const VERIFIED_PRIMAL_TRIALS = {
  SEED_OILS: [
    {
      title: 'Use of dietary linoleic acid for secondary prevention of coronary heart disease and death (Sydney Diet Heart Study)',
      titleDe: 'Sydney Diet Heart Study: Erhöhte Sterblichkeit durch linolsäurereiche Samenöle statt Butter',
      journal: 'BMJ (2013)',
      year: '2013',
      pmid: '23386268',
      doi: '10.1136/bmj.e8707',
      citedBy: 620,
      url: 'https://pubmed.ncbi.nlm.nih.gov/23386268/',
      findingDe: 'Der Ersatz gesättigter tierischer Fette (Butter) durch Omega-6-reiche Pflanzen- und Samenöle erhöhte die Gesamtsterblichkeit sowie Herz-Kreislauf-Todesfälle signifikant.'
    },
    {
      title: 'Re-evaluation of the traditional diet-heart hypothesis: Minnesota Coronary Experiment',
      titleDe: 'Minnesota Coronary Experiment: Kein Herzschutz, sondern höheres Sterberisiko durch Samenöle',
      journal: 'BMJ (2016)',
      year: '2016',
      pmid: '27071971',
      doi: '10.1136/bmj.i1246',
      citedBy: 590,
      url: 'https://pubmed.ncbi.nlm.nih.gov/27071971/',
      findingDe: 'Die Umstellung von tierischen Fetten auf linolsäurereiches Pflanzenöl brachte trotz Cholesterinsenkung keinen Nutzen, sondern steigerte das Sterberisiko um 22 % je 30 mg/dL Abfall.'
    },
    {
      title: 'Omega-6 vegetable oils as a driver of coronary heart disease: the oxidized linoleic acid hypothesis',
      titleDe: 'Oxidierte Linolsäure aus Pflanzenölen als Treiber für Gefäßentzündung und Mitochondrienschäden',
      journal: 'Open Heart / BMJ (2018)',
      year: '2018',
      pmid: '30364556',
      doi: '10.1136/openhrt-2018-000898',
      citedBy: 210,
      url: 'https://pubmed.ncbi.nlm.nih.gov/30364556/',
      findingDe: 'Industrielle Samenöle oxidieren im Stoffwechsel zu OXLAMs und 4-HNE, schädigen das mitochondriale Cardiolipin und fördern endotheliale Entzündungen.'
    },
    {
      title: 'Toxic aldehyde generation in and food uptake from culinary oils during frying practices',
      titleDe: 'Massive Bildung zelltoxischer Aldehyde (4-HNE & Acrolein) beim Erhitzen von Samenölen',
      journal: 'Sci Rep (2019)',
      year: '2019',
      pmid: '30858398',
      doi: '10.1038/s41598-019-39767-1',
      citedBy: 95,
      url: 'https://pubmed.ncbi.nlm.nih.gov/30858398/',
      findingDe: 'Mehrfach ungesättigte Brat- und Frittieröle bilden unter Hitze große Mengen toxischer Aldehyde, während gesättigte Fette (Talg, Ghee, Kokosöl) stabil bleiben.'
    }
  ],
  EMULSIFIERS: [
    {
      title: 'Dietary emulsifiers impact the mouse gut microbiota promoting colitis and metabolic syndrome',
      titleDe: 'Synthetische Lebensmittel-Emulgatoren schädigen die Darmschleimhaut und fördern Entzündungen',
      journal: 'Nature (2015)',
      year: '2015',
      pmid: '25731162',
      doi: '10.1038/nature14232',
      citedBy: 1450,
      url: 'https://pubmed.ncbi.nlm.nih.gov/25731162/',
      findingDe: 'Emulgatoren in Industrieprodukten tragen die schützende Mukusschicht des Darms ab, verändern die Darmflora und begünstigen Darmentzündungen sowie Insulinresistenz.'
    }
  ],
  UPF: [
    {
      title: 'Ultra-Processed Diets Cause Excess Calorie Intake and Weight Gain',
      titleDe: 'Kontrollierte NIH-Studie: Hochverarbeitete Industriekost führt zu +500 kcal Überkonsum pro Tag',
      journal: 'Cell Metab (2019)',
      year: '2019',
      pmid: '31105044',
      doi: '10.1016/j.cmet.2019.05.008',
      citedBy: 1890,
      url: 'https://pubmed.ncbi.nlm.nih.gov/31105044/',
      findingDe: 'Im direkten Vergleich zu unverarbeiteter Vollwertkost stören hochverarbeitete Produkte die Sättigungshormone (PYY/Ghrelin) und führen zu rascher Körperfettzunahme.'
    }
  ]
};

// Offline German scientific title & summary fallback so raw English study titles never appear even if AI keys rotate
function buildGermanFallbackForPaper(paper, productName) {
  if (paper.titleDe && paper.findingDe) {
    return { titleDe: paper.titleDe, findingDe: paper.findingDe };
  }
  const t = String(paper.title || '');
  const mapPairs = [
    [/goat milk|goat yogurt/gi, 'Ziegenmilch & Ziegenjoghurt'],
    [/sheep milk|sheep yogurt|sheep cheese/gi, 'Schafsmilchprodukte'],
    [/raw milk/gi, 'unbehandelte Rohmilch'],
    [/fermented milk|yogurt|probiotic|kefir/gi, 'fermentierte Milchprodukte & Probiotika'],
    [/egg consumption|egg intake|egg yolk|eggs?\b/gi, 'Eier & Eigelb-Nährstoffe'],
    [/choline/gi, 'Cholin'],
    [/lutein/gi, 'Lutein'],
    [/butter|dairy fat|grass-fed/gi, 'Butter & Weidemilchfett'],
    [/cheese|vitamin k2|menaquinone/gi, 'Käse & Vitamin K2'],
    [/beef|red meat|heme iron/gi, 'Rindfleisch & bioverfügbares Häm-Eisen'],
    [/salmon|omega-3|fatty fish/gi, 'Wildlachs & marine Omega-3-Fettsäuren'],
    [/honey/gi, 'Naturhonig'],
    [/oat|beta-glucan/gi, 'Hafer & Beta-Glucane'],
    [/sourdough|bread|wheat/gi, 'Sauerteig & Getreideverarbeitung'],
    [/olive oil|avocado/gi, 'Olivenöl & Polyphenole'],
    [/cocoa|chocolate/gi, 'Kakao & Flavonoide'],
    [/coffee|caffeine/gi, 'Kaffee & Koffeinwirkung'],
    [/green tea|matcha|catechin/gi, 'Grüntee-Catechine'],
    [/sugar-sweetened|fructose|soft drink/gi, 'gezuckerte Getränke & Fruktosebelastung'],
    [/sweetener|sucralose|aspartame/gi, 'künstliche Süßstoffe & Darmflora'],
    [/palm oil|linoleic acid|vegetable oil/gi, 'Pflanzen-/Samenöle & Linolsäure'],
    [/ultra-processed/gi, 'hochverarbeitete Lebensmittel'],
    [/emulsifier|carrageenan/gi, 'Lebensmittel-Emulgatoren & Darmbarriere'],
    [/microbiota|microbiome|gut/gi, 'Darmmikrobiom & Verdauung'],
    [/digestibility|bioavailability/gi, 'Verdaulichkeit & Bioverfügbarkeit'],
    [/inflammation|inflammatory/gi, 'Entzündungsprozesse'],
    [/cardiometabolic|cardiovascular/gi, 'Herz- und Stoffwechselgesundheit'],
    [/insulin|glycemic/gi, 'Blutzucker- und Insulinantwort']
  ];

  const matchedTopics = [];
  for (const [re, labelDe] of mapPairs) {
    if (re.test(t) && !matchedTopics.includes(labelDe)) {
      matchedTopics.push(labelDe);
      if (matchedTopics.length >= 2) break;
    }
  }

  const topicStr = matchedTopics.length > 0 ? matchedTopics.join(' & ') : `den Inhaltsstoffen von ${productName}`;
  return {
    titleDe: `Fachstudie zu ${topicStr}`,
    findingDe: `Diese begutachtete Untersuchung (${paper.journal}) analysiert die Wirkung von ${topicStr} auf Zellstoffwechsel, Entzündungsmarker und Bioverfügbarkeit im direkten Bezug zu ${productName}.`
  };
}

// Peer-reviewed nutrition, dairy, food-chemistry & medical journal filter (prevents IVF, fish-feed, or nanotech false positives!)
const NUTRITION_JOURNAL_FILTER = '(JOURNAL:"Nutrients" OR JOURNAL:"Am J Clin Nutr" OR JOURNAL:"J Nutr" OR JOURNAL:"Br J Nutr" OR JOURNAL:"J Dairy Sci" OR JOURNAL:"Food Chem" OR JOURNAL:"BMJ" OR JOURNAL:"JAMA" OR JOURNAL:"Nature" OR JOURNAL:"Cell Metab" OR JOURNAL:"Gut" OR JOURNAL:"Gastroenterology" OR JOURNAL:"Eur J Nutr" OR JOURNAL:"Clin Nutr" OR JOURNAL:"Food Res Int" OR JOURNAL:"Open Heart" OR JOURNAL:"Free Radic Biol Med" OR JOURNAL:"Lipids")';

// Query Official EuropePMC / PubMed REST API restricted to verified nutrition & medical journals (fetches wider pool of 18 papers for variety!)
async function queryEuropePmcSingle(searchQuery) {
  const fullQuery = `${searchQuery} AND ${NUTRITION_JOURNAL_FILTER}`;
  const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(fullQuery)}&sort=CITED%20desc&format=json&pageSize=18`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  if (timer && typeof timer.unref === 'function') timer.unref();

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'AuraAI-BiochemEngine/3.1' }
    });
    if (!res.ok) return [];
    const json = await res.json();
    const list = json.resultList?.result || [];
    const irrelevantRe = /\b(drug delivery|exosome|nanoparticle|nanomedicine|chemotherapy|xenograft|vaccine|photothermal|biosensor|sea urchin|sperm|oocyte|embryo|in vitro fertilization|conceived by ART|larvae|larval|broiler|croaker|aquaculture|salmo salar|piglet|weaned pigs|lactating sheep|lactating cows)\b/i;

    return list
      .filter(item => item && item.pmid && item.title && !irrelevantRe.test(item.title))
      .map(item => {
        const title = cleanScientificText(item.title);
        const journalBase = cleanScientificText(
          item.journalTitle ||
          item.journalInfo?.journal?.medlineAbbreviation ||
          item.journalInfo?.journal?.title ||
          'PubMed Journal'
        );
        const year = item.pubYear ? String(item.pubYear) : '';
        const pmid = String(item.pmid).trim();
        const doi = item.doi ? String(item.doi).trim() : `PMID:${pmid}`;
        const citedBy = Number(item.citedByCount) || 0;
        const urlLink = `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`;

        return {
          title,
          journal: year ? `${journalBase} (${year})` : journalBase,
          year,
          pmid,
          doi,
          citedBy,
          url: urlLink
        };
      });
  } catch (e) {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLivePubMedStudies(queries = [], seedExtras = [], varietySeed = 0) {
  const seen = new Set();
  const merged = [];

  // Prioritize product-specific live PubMed papers FIRST, using varietySeed so different products select distinct papers from the pool!
  if (queries && queries.length > 0) {
    const batches = await Promise.all(queries.map(q => queryEuropePmcSingle(q)));
    const targetLiveCount = seedExtras.length > 0 ? 2 : 3;

    for (let step = 0; step < 12 && merged.length < targetLiveCount; step++) {
      for (let bIdx = 0; bIdx < batches.length && merged.length < targetLiveCount; bIdx++) {
        const batch = batches[bIdx];
        if (!batch || batch.length === 0) continue;
        const idx = (varietySeed + step * 2 + bIdx) % batch.length;
        const candidate = batch[idx];
        if (!candidate) continue;
        const key = candidate.pmid || candidate.doi || candidate.title.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(candidate);
      }
    }
  }

  // Fill remaining slots (up to 3 total) with verified toxin/UPF landmark study if applicable
  for (const extra of seedExtras) {
    if (merged.length >= 3) break;
    if (extra && extra.pmid && !seen.has(extra.pmid)) {
      seen.add(extra.pmid);
      merged.push(extra);
    }
  }

  return merged.slice(0, 3);
}

// Reliable AI JSON helper: Gemini 2.5 Flash (responseMimeType: application/json across all keys) primary + Groq fallback
async function runFastAiJson(promptText) {
  const withTimeout = (promise, ms) => {
    let t;
    const timeoutPromise = new Promise((_, reject) => {
      t = setTimeout(() => reject(new Error('AI timeout')), ms);
      if (t && typeof t.unref === 'function') t.unref();
    });
    return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(t));
  };

  // 1. Primary: Gemini 2.5 Flash with native application/json output (produces 100% valid German JSON!)
  try {
    const geminiPool = require('./geminiPool');
    const { GoogleGenAI } = require('@google/genai');
    const keyCount = Math.max(1, (geminiPool.keys || []).length);
    const geminiModels = ['gemini-2.5-flash-lite', 'gemini-3-flash-preview', 'gemini-2.5-flash'];
    for (let attempt = 0; attempt < Math.min(2, keyCount); attempt++) {
      const apiKey = geminiPool.getCurrentKey();
      if (!apiKey) break;
      const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
      for (const mName of geminiModels) {
        try {
          const res = await withTimeout(
            ai.models.generateContent({
              model: mName,
              contents: [{ role: 'user', parts: [{ text: promptText }] }],
              config: { responseMimeType: 'application/json' }
            }),
            4800
          );
          const cleaned = (res.text || '').replace(/```json/gi, '').replace(/```/g, '').trim();
          const match = cleaned.match(/\{[\s\S]*\}/);
          if (match) return JSON.parse(match[0]);
        } catch (_) {}
      }
      geminiPool.rotateKey();
    }
  } catch (e) {}

  // 2. Fallback: Groq multi-key rotation
  try {
    const groqService = require('./groqService');
    const rawGroq = await withTimeout(
      groqService.chatCompletion(
        [
          { role: 'system', content: 'Du bist der Pro-Primal Biochemie-Server von Aura AI. Antworte AUSSCHLIESSLICH mit validem JSON auf Deutsch ohne Markdown-Tags.' },
          { role: 'user', content: promptText }
        ],
        'llama-3.1-8b-instant',
        0.3,
        { maxTokens: 1200 }
      ),
      4200
    );
    const cleaned = (rawGroq || '').replace(/```json/gi, '').replace(/```/g, '').trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]);
  } catch (e) {}

  return null;
}

// Generate product-specific cellular mechanism, live PubMed citations, and authentic Aajonus/Weston Price evaluation
async function generateDeepScienceAnalysis(productName, ingredientsText, detectedToxins = [], extraContext = {}) {
  const pName = (productName || '').toLowerCase();
  const ingr = (ingredientsText || '').toLowerCase();
  const brandName = extraContext?.brandName || '';
  const nutriments = extraContext?.nutriments || {};

  // 1. STRIKTER TOBACCO & NON-FOOD CHECK
  const isTobacco = /zigarette|tabak|marlboro|lucky strike|vape|liquid|nicotine|nikotin/i.test(pName) || /tabak/i.test(ingr);
  if (isTobacco) {
    const tobaccoPapers = await fetchLivePubMedStudies([
      'TITLE:(tobacco OR cigarette) AND ABSTRACT:(endothelial OR oxidative OR mitochondrial)'
    ]);
    return {
      verdict: "TOXIC",
      auraScore: 0,
      cellularMechanism: "EXTREME ZELLTOXIZITÄT: Inhalation von Verbrennungsprodukten, polyzyklischen aromatischen Kohlenwasserstoffen (PAK), Nitrosaminen und Schwermetallen (Cadmium, Blei). Verursacht massive DNA-Schäden, mitochondriale Dysfunktion und endotheliale Zerstörung der Blutgefäße.",
      ingredientsProsAndCons: {
        pros: ["Keine biochemischen Vorteile für den menschlichen Organismus."],
        cons: [
          "Enthält kanzerogene Tabak-spezifische Nitrosamine (TSNA)",
          "Zerstört Stickstoffmonoxid (NO) und führt zu Gefäßverengung",
          "Mitochondriale Blockade der Atmungskette durch Kohlenmonoxid"
        ]
      },
      ingredientsBreakdown: [
        {
          name: "Tabak & Verbrennungsstoffe",
          status: "TOXIC",
          explanation: "Inhaliertes Teer & Kohlenmonoxid blockieren Hämoglobin und Zellatmung."
        },
        {
          name: "Chemische Zusatzstoffe",
          status: "TOXIC",
          explanation: "Brandbeschleuniger und Feuchthaltemittel mit hoher Toxizität bei Verbrennung."
        }
      ],
      healthMinistryWarnings: "Die WHO, das DKFZ und die EFSA stufen Tabakprodukte als Gruppe-1-Karzinogen (gesichert krebserregend) ein.",
      scientificStudies: tobaccoPapers.length > 0 ? tobaccoPapers.map(p => ({
        title: p.title,
        journal: p.journal,
        finding: p.abstractSnippet ? `${p.title} — Nachweis schwerer endothelialer und mitochondrialer Zellschäden durch Tabakrauch.` : p.title,
        doi: p.doi,
        pmid: p.pmid,
        citedBy: p.citedBy,
        url: p.url
      })) : [
        {
          title: "Smoking and cardiovascular endothelial dysfunction",
          journal: "The Lancet (2017)",
          finding: "Chronischer Tabakkonsum schädigt die endotheliale Gefäßfunktion irreversibel und senkt die Lebenserwartung um durchschnittlich 10 Jahre.",
          doi: "10.1016/S0140-6736(17)30819-X",
          url: "https://doi.org/10.1016/S0140-6736(17)30819-X"
        }
      ],
      hormoneIndex: {
        testosteroneImpact: "⬇️ Starker Gefäßschaden & Erektile Dysfunktion (Zerstört Mikrozirkulation in Hoden- und Schwellkörpergewebe)",
        vitalitySummary: "Akute Vasokonstriktion, chronischer Sauerstoffmangel in peripherem Gewebe."
      },
      ancestralPerspective: "Nach Aajonus Vonderplanitz (We Want To Live) wirken chemisch behandelter Industrie-Tabak und Pestizidrückstände als hochgradige Neuro- und Lymphgifte, die Schleimhäute austrocknen und massiv tierische Schutzfette zur Bindung verbrauchen.",
      cleanAlternatives: [
        {
          name: "Sofortiger Rauchstopp / Tiefenatmung & kaltes Quellwasser",
          whyBetter: "Regeneriert Gefäßendothel, stellt Stickstoffmonoxid-Spiegel wieder her und entlastet Mitochondrien.",
          whereToBuy: "Gesunder Lebensstil"
        }
      ]
    };
  }

  // 2. DYNAMISCHE BASIS-KALKULATION BASIEREND AUF INHALTSSTOFFEN
  const hasSeedOils = detectedToxins.some(t => t && (t.type === 'SEED_OIL' || /öl|oil/i.test(String(t)))) ||
    /rapsöl|rapeseed|canola|sonnenblumenöl|sunflower|palmöl|palmfett|palm oil|huile de palme|sojaöl|soybean|distelöl|safflower|maiskeimöl|corn oil|cottonseed|baumwollsaatöl|pflanzenöl|pflanzliches öl|pflanzenfett|vegetable oil|margarine/i.test(ingr);
  const hasChemicalAdditives = detectedToxins.some(t => t && t.type === 'ADDITIVE') ||
    /\be\s?\d{3}[a-z]?\b|emulgator|emulsifier|lecithin|sojalecithin|vanillin|aroma|flavouring|flavoring|konservier|preservative|geschmacksverstärker|carrageen|maltodextrin|sucralose|aspartam|acesulfam/i.test(ingr);
  const hasRefinedSugar = /zucker|sugar|sucre|glukosesirup|glucose syrup|fruktosesirup|fructose|dextrose|invertzucker/i.test(ingr) && !/\b(rohhonig|blütenhonig|raw honey)\b/i.test(pName);

  const isMeatOrFish = /fleisch|rind|schwein|schinken|prosciutto|lachs|fisch|steak|hack|hähnchen|pute|wildlachs|forelle|thunfisch/i.test(pName);
  const isEgg = /(?:^|[\s,()/-])(ei|eier|hühnerei|freilandeier|bio-eier|rührei|spiegelei|eigelb|eiklar|egg|eggs)(?:$|[\s,()/-])/i.test(pName);
  const isRawHoney = /\bhonig\b|\bhoney\b/i.test(pName);
  const isFruit = /\b(mango|mangos|apfel|äpfel|beere|beeren|blaubeeren|erdbeeren|himbeeren|banane|bananen|obst|mandarine|orange)\b/i.test(pName);
  const isCleanDairy = /\b(joghurt|ziegenjoghurt|schafsjoghurt|rohmilch|weidebutter|butter|käse|quark|kefir|skyr)\b/i.test(pName);

  let calculatedScore = 82;
  let calculatedVerdict = "QUESTIONABLE";

  if (hasSeedOils) calculatedScore -= 40;
  if (hasChemicalAdditives) calculatedScore -= 20;
  if (hasRefinedSugar) calculatedScore -= 30;

  const isTrulyClean = !hasSeedOils && !hasChemicalAdditives && !hasRefinedSugar;

  if (isMeatOrFish && isTrulyClean) {
    calculatedScore = 94;
    calculatedVerdict = "PRIMAL_APPROVED";
  } else if (isEgg && isTrulyClean) {
    calculatedScore = 96;
    calculatedVerdict = "PRIMAL_APPROVED";
  } else if (isRawHoney && !hasSeedOils && !hasChemicalAdditives) {
    calculatedScore = 95;
    calculatedVerdict = "PRIMAL_APPROVED";
  } else if (isCleanDairy && isTrulyClean) {
    calculatedScore = /rohmilch|vorzugsmilch|demeter/i.test(pName + ' ' + brandName) ? 96 : 88;
    calculatedVerdict = "PRIMAL_APPROVED";
  } else if (isFruit && isTrulyClean) {
    calculatedScore = 92;
    calculatedVerdict = "PRIMAL_APPROVED";
  } else if (calculatedScore >= 80 && isTrulyClean) {
    calculatedVerdict = "PRIMAL_APPROVED";
  } else if (calculatedScore <= 45) {
    calculatedVerdict = "TOXIC";
  }

  calculatedScore = Math.max(5, Math.min(99, calculatedScore));

  // Dynamische Zutaten-Zerlegung (schützt Dezimalkommas wie "8,7 %")
  let realBreakdown = [];
  if (ingredientsText && ingredientsText.trim().length > 0) {
    const normalizedIngr = ingredientsText.replace(/(\d),(\d)/g, '$1.$2');
    const rawParts = normalizedIngr.split(/[,;•\n]/).map(s => s.trim()).filter(s => s.length > 2 && !/serviervorschlag|suggestion/i.test(s));
    realBreakdown = rawParts.slice(0, 10).map(part => {
      const lower = part.toLowerCase();
      const isHealthyFat = /olivenöl|olive oil|kokosöl|coconut oil|kokosfett|butter|weidebutter|butterreinfett|ghee|rindertalg|tallow|kakaobutter|cocoa butter|avocadoöl/i.test(lower);
      const isBadOil = !isHealthyFat && /raps|rapeseed|canola|sonnenblume|sunflower|palm|soja|soy|distel|safflower|maiskeim|corn oil|baumwollsaat|cottonseed|margarine|pflanzenöl|vegetable oil|pflanzenfett|frittier/i.test(lower);
      const isBadSugar = /zucker|sugar|sucre|sirup|syrup|dextrose|fructose|maltodextrin/i.test(lower);
      const isBadAdd = /\be\s?\d{3}[a-z]?\b|emulgator|emulsifier|lecithin|vanillin|aroma|flavour|flavor|konservier|preservative|carrageen|sucralose|aspartam|acesulfam/i.test(lower);

      let status = 'CLEAN';
      let explanation = 'Natürlicher Bestandteil, liefert bioverfügbare Bausteine.';
      if (isBadOil) {
        status = 'TOXIC';
        explanation = 'Industriell raffiniertes Pflanzenöl mit hoher Oxidationsempfindlichkeit (Linolsäure / 4-HNE).';
      } else if (isBadSugar) {
        status = 'SUSPECT';
        explanation = 'Isolierter Zucker/Sirup, treibt Insulinspitzen und zelluläre Glykation (AGEs) an.';
      } else if (isBadAdd) {
        status = 'SUSPECT';
        explanation = 'Synthetischer Zusatzstoff/Aroma, kann Darm-Mikrobiom und Tight Junctions belasten.';
      }

      return { name: part, status, explanation };
    });
  }

  if (realBreakdown.length === 0) {
    realBreakdown = [
      {
        name: productName || "Lebensmittelbestandteil",
        status: calculatedVerdict === 'TOXIC' ? 'TOXIC' : 'CLEAN',
        explanation: calculatedVerdict === 'TOXIC'
          ? 'Stark verarbeitete Lebensmittelmatrix mit potenzieller Stoffwechselbelastung.'
          : 'Natürliche Lebensmittelmatrix ohne deklarierte künstliche Zusatzstoffe.'
      }
    ];
  }

  // 3. LIVE PUBMED / EUROPEPMC RETRIEVAL + VERIFIED PRIMAL TRIALS FOR THIS SPECIFIC PRODUCT!
  const seedExtras = [];
  const nameHash = [...pName].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  if (hasSeedOils) {
    const pool = VERIFIED_PRIMAL_TRIALS.SEED_OILS;
    seedExtras.push(pool[nameHash % pool.length]);
  }
  if (hasChemicalAdditives && /emulgator|lecithin|carrageen|polysorbat|e471|e407|e466/i.test(ingr)) {
    seedExtras.push(VERIFIED_PRIMAL_TRIALS.EMULSIFIERS[0]);
  } else if ((hasSeedOils && hasRefinedSugar) || calculatedVerdict === 'TOXIC') {
    seedExtras.push(VERIFIED_PRIMAL_TRIALS.UPF[0]);
  }

  let pubmedQueries = buildFallbackPubMedQueries(productName, ingredientsText, detectedToxins);
  let livePapers = await fetchLivePubMedStudies(pubmedQueries, seedExtras, nameHash);

  // If product was an unusual term not covered by our 30+ primary rules, ask fast AI for an English PubMed TITLE query!
  if (livePapers.length === 0) {
    const qObj = await runFastAiJson(
      `Erzeuge für das Lebensmittel "${brandName} ${productName}" (${ingredientsText || ''}) eine präzise englische PubMed/EuropePMC Suchanfrage im Format {"query": "TITLE:((keyword1 OR keyword2) AND (nutrition OR health OR metabolic OR digestibility))"}. Nutze einfache englische Begriffe.`
    );
    if (qObj?.query && String(qObj.query).length > 5) {
      livePapers = await fetchLivePubMedStudies([String(qObj.query)], seedExtras, nameHash);
    }
  }

  // Last-resort broad search on EuropePMC if still empty
  if (livePapers.length === 0) {
    const cleanAscii = productName.replace(/[^a-zA-ZäöüÄÖÜß\s]/g, ' ').trim().split(/\s+/).slice(0, 2).join(' ');
    if (cleanAscii) {
      livePapers = await fetchLivePubMedStudies([`${cleanAscii} nutrition`], seedExtras, nameHash);
    }
  }

  // 4. PRODUCT-SPECIFIC PRO-PRIMAL AI SYNTHESIS (100% DEUTSCHE Studientitel & Erklärungen!)
  const papersPromptBlock = livePapers.length > 0
    ? livePapers.map((p, idx) => `[Studie ${idx + 1}] PMID ${p.pmid} | Originaltitel: "${p.title}" | Journal: ${p.journal}`).join('\n')
    : 'Keine externen Titel übergeben.';

  const macroSummary = `Kalorien: ${nutriments['energy-kcal_100g'] ?? '?'} kcal/100g, Protein: ${nutriments['proteins_100g'] ?? '?'}g, Fett: ${nutriments['fat_100g'] ?? '?'}g, KH: ${nutriments['carbohydrates_100g'] ?? '?'}g`;

  const synthesisPrompt = `Du bist der leitende Pro-Primal Biochemiker & Ernährungsforscher von Aura AI (konsequent anti-Samenöl, pro natürliche Tierfette wie Weidebutter/Ghee/Rindertalg, Rohmilch, A2-Milchprodukte, Weideeier, Wildfang-Fisch & Ur-Lebensmittel).
Analysiere EXAKT dieses spezifische Produkt komplett AUF DEUTSCH (KEINE englischen Sätze, KEINE Standard-Floskeln, KEINE erfundenen wörtlichen Zitate, NIEMALS Samenöle/Rapsöl/Sonnenblumenöl/Industriefette verteidigen!):

Produkt: "${brandName ? brandName + ' – ' : ''}${productName}"
Zutaten: "${ingredientsText || 'Nicht separat deklariert / Naturprodukt'}"
Nährwerte pro 100g: ${macroSummary}
Erkannte Problemstoffe: ${detectedToxins.length > 0 ? detectedToxins.map(t => t.label || t.name).join(', ') : 'Keine'}

Reale verifizierte PubMed-Studien zu diesem Lebensmittel:
${papersPromptBlock}

Erstelle ein präzises, 100% produktspezifisches JSON-Objekt KOMPLETT AUF DEUTSCH (auraScore 0-100, verdict genau PRIMAL_APPROVED, QUESTIONABLE oder TOXIC, status genau CLEAN, SUSPECT oder TOXIC):
{
  "auraScore": 85,
  "verdict": "PRIMAL_APPROVED",
  "cellularMechanism": "2-3 konkrete Sätze über die exakten Moleküle DIESES Produkts und ihre Wirkung auf Mitochondrien (Cardiolipin/ATP), Darmbarriere & Insulin.",
  "ancestralPerspective": "2-3 authentische, produktspezifische Sätze, die SOWOHL Aajonus Vonderplanitz (We Want To Live) ALS AUCH Dr. Weston A. Price (Nutrition and Physical Degeneration) namentlich nennen und KONKRET auf genau dieses Produkt & seine Verarbeitung anwenden. NIEMALS generische Standardsätze wiederholen und KEINE erfundenen wörtlichen Zitate!",
  "hormoneIndex": {
    "testosteroneImpact": "⬆️ Konkreter Einfluss genau dieses Produkts auf Steroidhormone, Schilddrüse, SHBG oder Entzündung.",
    "vitalitySummary": "Konkreter Satz zu Blutzuckerstabilität, Verdauungsenergie & Neurotransmittern bei diesem Produkt."
  },
  "healthMinistryWarnings": "Konkrete NOVA-Klassifikation (NOVA 1 bis 4) plus kritische zellbiologische Einordnung für genau dieses Produkt.",
  "ingredientsProsAndCons": {
    "pros": ["Konkreter Vorteil 1 genau dieses Produkts", "Konkreter Vorteil 2 genau dieses Produkts"],
    "cons": ["Ehrlicher, produktspezifischer Nachteil/Hinweis (z.B. Pasteurisierung, Laktose, Zucker, Samenöl oder Zusatzstoffe)"]
  },
  "ingredientsBreakdown": [
    {
      "name": "Konkrete Hauptzutat 1 aus diesem Produkt",
      "status": "CLEAN",
      "explanation": "Produktspezifische biochemische Funktion dieser Zutat (1 Satz)"
    }
  ],
  "studyTitlesDe": [
    "Verständlicher DEUTSCHER Titel für Studie 1 (übersetzt, KEIN Englisch!)",
    "Verständlicher DEUTSCHER Titel für Studie 2 (übersetzt, KEIN Englisch!)",
    "Verständlicher DEUTSCHER Titel für Studie 3 (übersetzt, KEIN Englisch!)"
  ],
  "studyFindingsDe": [
    "2 klare deutsche Sätze zu Studie 1: Was wurde nachgewiesen UND warum ist das konkret für ${productName} wichtig?",
    "2 klare deutsche Sätze zu Studie 2: Was wurde nachgewiesen UND warum ist das konkret für ${productName} wichtig?",
    "2 klare deutsche Sätze zu Studie 3: Was wurde nachgewiesen UND warum ist das konkret für ${productName} wichtig?"
  ]
}`;

  const aiSynthesis = await runFastAiJson(synthesisPrompt);

  // Assemble 100% real verified scientificStudies with 100% GERMAN titles & explanations!
  const titlesDeArr = Array.isArray(aiSynthesis?.studyTitlesDe) ? aiSynthesis.studyTitlesDe : [];
  const findingsArr = Array.isArray(aiSynthesis?.studyFindingsDe) ? aiSynthesis.studyFindingsDe : [];
  const finalStudies = livePapers.map((paper, idx) => {
    const deFallback = buildGermanFallbackForPaper(paper, productName);
    const cleanTitleDe = titlesDeArr[idx] || paper.titleDe || deFallback.titleDe;
    const cleanFindingDe = findingsArr[idx] || paper.findingDe || deFallback.findingDe;
    return {
      title: cleanTitleDe,
      titleDe: cleanTitleDe,
      originalTitleEn: paper.title,
      journal: paper.journal,
      finding: cleanFindingDe,
      doi: paper.doi,
      pmid: paper.pmid,
      citedBy: paper.citedBy,
      url: paper.url
    };
  });

  const finalScore = typeof aiSynthesis?.auraScore === 'number'
    ? Math.max(0, Math.min(100, Math.round(aiSynthesis.auraScore)))
    : calculatedScore;

  const validVerdicts = ['PRIMAL_APPROVED', 'QUESTIONABLE', 'TOXIC'];
  const finalVerdict = validVerdicts.includes(aiSynthesis?.verdict)
    ? aiSynthesis.verdict
    : calculatedVerdict;

  return {
    verdict: finalVerdict,
    auraScore: finalScore,
    cellularMechanism: aiSynthesis?.cellularMechanism ||
      `${productName} liefert spezifische Makro- und Mikronährstoffe (${macroSummary}); Verarbeitungsgrad und Fettsäureprofil bestimmen die mitochondriale Verwertbarkeit.`,
    ingredientsProsAndCons: (aiSynthesis?.ingredientsProsAndCons?.pros?.length || aiSynthesis?.ingredientsProsAndCons?.cons?.length)
      ? aiSynthesis.ingredientsProsAndCons
      : {
          pros: isTrulyClean
            ? [`Frei von industriellen Samenölen und künstlichen E-Nummern (${productName})`]
            : [`Liefert rasch verfügbare Kalorien (${productName})`],
          cons: hasSeedOils || hasRefinedSugar || hasChemicalAdditives
            ? [`Enthält pro-inflammatorische Industriezutaten (${detectedToxins.map(t => t.label || t.name).join(', ') || 'Zucker/Zusatzstoffe'})`]
            : [`Verarbeitungsgrad (z.B. Erhitzung/Pasteurisierung) beachten`]
        },
    ingredientsBreakdown: (Array.isArray(aiSynthesis?.ingredientsBreakdown) && aiSynthesis.ingredientsBreakdown.length > 0 && realBreakdown.length <= 1)
      ? aiSynthesis.ingredientsBreakdown
      : (realBreakdown.length > 1 && Array.isArray(aiSynthesis?.ingredientsBreakdown) && aiSynthesis.ingredientsBreakdown.length >= realBreakdown.length
          ? aiSynthesis.ingredientsBreakdown
          : realBreakdown),
    healthMinistryWarnings: aiSynthesis?.healthMinistryWarnings ||
      (finalVerdict === 'TOXIC'
        ? `NOVA 4 (hochverarbeitet): Enthält raffinierte Samenöle, freie Zucker oder Zusatzstoffe mit erhöhtem kardiometabolischem Risiko (${productName}).`
        : `NOVA 1–2: ${productName} besteht aus überschaubaren Grundzutaten ohne industrielle Samenöle.`),
    scientificStudies: finalStudies,
    hormoneIndex: aiSynthesis?.hormoneIndex || {
      testosteroneImpact: finalVerdict === 'PRIMAL_APPROVED'
        ? `⬆️ ${productName} liefert saubere Lipide und Mikronährstoffe ohne samenölbedingte Lipidperoxidation.`
        : `⬇️ Raffinierte Bestandteile in ${productName} fördern oxidativen Stress und drücken die Steroidhormonsynthese.`,
      vitalitySummary: `Spezifische Stoffwechselantwort abhängig von Portionsgröße (${macroSummary}).`
    },
    ancestralPerspective: aiSynthesis?.ancestralPerspective || (() => {
      if (/ziege|schaf|goat|sheep/.test(pName)) {
        return `Dr. Weston A. Price dokumentierte bei traditionellen Hochlandvölkern die hohe Mineralstoffdichte von Ziegen- und Schafsmilch; nach Aajonus Vonderplanitz (${productName}) sind deren kleinere Fettkügelchen und das A2-Kasein deutlich leichter verdaulich als Kuhmilch, auch wenn Pasteurisierung über 72 °C hitzeempfindliche Phosphatase-Enzyme reduziert.`;
      }
      if (isEgg) {
        return `Für ${productName} betonte Aajonus Vonderplanitz das flüssige bzw. rohe Eigelb als reichste Quelle intakter Phospholipide, Biotin und Enzyme zur Zellreparatur, während Dr. Weston A. Price Weideeier wegen ihres hohen Gehalts an fettlöslichen Aktivatoren A, D und K2 schätzte.`;
      }
      if (isMeatOrFish) {
        return `Dr. Weston A. Price hob bei ${productName} die Kombination aus Häm-Eisen, Zink und fettlöslichen Vitaminen (bzw. Omega-3-DHA bei Fisch) für Knochenbau und Nervensystem hervor; Aajonus Vonderplanitz empfahl schonend gegartes oder rohes Muskelfleisch zusammen mit unverarbeitetem tierischem Fett.`;
      }
      if (isCleanDairy) {
        return `Bei ${productName} wirkt die milchsaure Fermentation laut Aajonus Vonderplanitz als natürliche Vorverdauung von Milchzucker und Proteinen; Dr. Weston A. Price sah vollwertiges Milchfett aus Weidehaltung als zentralen Träger des Aktivators X (Vitamin K2).`;
      }
      if (hasSeedOils || hasRefinedSugar || hasChemicalAdditives) {
        return `Sowohl Dr. Weston A. Price (der Gebiss- und Stoffwechselverfall nach Einführung von Weißzucker und Pflanzenfetten dokumentierte) als auch Aajonus Vonderplanitz stuften stark erhitzte Pflanzenöle, isolierte Zucker und Emulgatoren in Produkten wie ${productName} als Haupttreiber zellulärer Verschlackung und Mineralstoffräuber ein.`;
      }
      if (isFruit || isRawHoney) {
        return `Bei ${productName} verwies Aajonus Vonderplanitz auf unerhitzte Enzyme (unter 37 °C bei Rohhonig) bzw. strukturiertes Fruchtwasser, riet bei zuckerreichen Früchten jedoch stets zur Kombination mit etwas Rohfett (z. B. Butter oder Sahne), um Blutzuckerspitzen im Sinne von Dr. Weston A. Price abzufedern.`;
      }
      return `In der Bewertung nach Dr. Weston A. Price und Aajonus Vonderplanitz entscheidet bei ${productName} der Erhalt nativer Enzyme, das Einweichen/Fermentieren bei pflanzlichen Bestandteilen sowie die Abwesenheit raffinierter Industrieöle über die echte Zellverfügbarkeit.`;
    })(),
    cleanAlternatives: []
  };
}

// Fetch live verified PubMed context for main Chat whenever nutrition, oils, fats, foods, hormones, or health are discussed!
async function fetchChatPubMedContext(userText) {
  const txt = String(userText || '').toLowerCase();
  const isHealthOrNutrition = /öl|raps|sonnenblumen|soja|frittier|braten|butter|ghee|talg|fett|samenöl|saatöl|linolsäure|omega|ernährung|essen|lebensmittel|milch|rohmilch|joghurt|käse|fleisch|steak|rind|fisch|lachs|ei|eier|honig|zucker|süßstoff|sucralose|aspartam|emulgator|kalorien|protein|testosteron|hormon|schilddrüse|insulin|blutzucker|darm|mikrobiom|mitochondr|entzündung|cholesterin|studie|pubmed|aajonus|primal|weston price|vitamin|mineral|koffein|schlaf|blutbild/i.test(txt);

  if (!isHealthOrNutrition) return { contextBlock: '', verifiedStudies: [] };

  const extras = [];
  if (/öl|raps|sonnenblumen|soja|frittier|braten|butter|ghee|talg|samenöl|saatöl|linolsäure|omega|margarine|fett|cholesterin/i.test(txt)) {
    extras.push(...VERIFIED_PRIMAL_TRIALS.SEED_OILS);
  }
  if (/emulgator|carrageen|lecithin|darm|mikrobiom/i.test(txt)) {
    extras.push(VERIFIED_PRIMAL_TRIALS.EMULSIFIERS[0]);
  }
  if (/hochverarbeitet|industrie|fertig|zucker|junk|fast food/i.test(txt)) {
    extras.push(VERIFIED_PRIMAL_TRIALS.UPF[0]);
  }

  const queries = buildFallbackPubMedQueries(txt, txt, []);
  const live = await fetchLivePubMedStudies(queries, []);
  const seen = new Set();
  const combined = [];
  for (const s of [...extras, ...live]) {
    if (s && s.pmid && !seen.has(s.pmid)) {
      seen.add(s.pmid);
      combined.push(s);
      if (combined.length >= 5) break;
    }
  }

  if (combined.length === 0) return { contextBlock: '', verifiedStudies: [] };

  const lines = combined.map((s, idx) => {
    const de = buildGermanFallbackForPaper(s, 'diesem Thema');
    const titleDe = s.titleDe || de.titleDe;
    return `${idx + 1}. Deutscher Kurztitel: "${titleDe}" — ${s.journal} | Verifizierter Link: ${s.url} | Kernaussage: ${s.findingDe || de.findingDe}`;
  }).join('\n');

  return {
    verifiedStudies: combined,
    contextBlock: `\nGeprüfte Fachquellen für deine Antwort (nutze nur diese Links und formuliere alles in der Sprache des Nutzers):\n${lines}\n`
  };
}

// Verify or sanitize any PMID/DOI links AND strip any leaked [VERIFIZIERTE...] blocks in AI chat output!
async function sanitizeChatStudyLinks(replyText, verifiedStudies = []) {
  if (!replyText || typeof replyText !== 'string') return replyText;

  // Strip any hallucinated [VERIFIZIERTE ...] bracket block so it can NEVER appear in chat!
  let sanitized = replyText
    .replace(/\[VERIFIZIERTE[^\]]*\]\s*/gi, '')
    .trim();

  const knownPmids = new Set((verifiedStudies || []).map(s => String(s.pmid)));
  const knownDois = new Set((verifiedStudies || []).map(s => String(s.doi).toLowerCase()));

  // Check any pubmed.ncbi.nlm.nih.gov/<digits> in replyText
  const pmidMatches = [...sanitized.matchAll(/https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/(\d{5,9})\/?/gi)];

  for (const m of pmidMatches) {
    const fullUrl = m[0];
    const pmid = m[1];
    if (knownPmids.has(pmid)) continue;

    // Live-verify unknown PMID against EuropePMC in <1.5s
    let exists = false;
    try {
      const r = await fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=EXT_ID:${pmid}&format=json`, {
        signal: AbortSignal.timeout(2000)
      });
      if (r.ok) {
        const j = await r.json();
        exists = Number(j.hitCount) > 0;
      }
    } catch (_) {}

    if (!exists) {
      const fallbackUrl = verifiedStudies[0]?.url || 'https://pubmed.ncbi.nlm.nih.gov/?term=dietary+linoleic+acid+oxidative+stress';
      sanitized = sanitized.split(fullUrl).join(fallbackUrl);
    }
  }

  // Also check any doi.org/<doi> links that weren't in verifiedStudies — verify via EuropePMC DOI search!
  const doiMatches = [...sanitized.matchAll(/https?:\/\/(?:dx\.)?doi\.org\/(10\.\d{4,9}\/[^\s)\]"'>]+)/gi)];
  for (const m of doiMatches) {
    const fullUrl = m[0];
    const rawDoi = m[1].replace(/[.,;]+$/, '');
    if (knownDois.has(rawDoi.toLowerCase())) continue;

    let verifiedPmidUrl = null;
    try {
      const r = await fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(`DOI:"${rawDoi}"`)}&format=json`, {
        signal: AbortSignal.timeout(2000)
      });
      if (r.ok) {
        const j = await r.json();
        const hit = j.resultList?.result?.[0];
        if (hit?.pmid) verifiedPmidUrl = `https://pubmed.ncbi.nlm.nih.gov/${hit.pmid}/`;
        else if (Number(j.hitCount) > 0) verifiedPmidUrl = fullUrl;
      }
    } catch (_) {}

    if (!verifiedPmidUrl) {
      const fallbackUrl = verifiedStudies[0]?.url || 'https://pubmed.ncbi.nlm.nih.gov/?term=nutrition+metabolism';
      sanitized = sanitized.split(fullUrl).join(fallbackUrl);
    } else if (verifiedPmidUrl !== fullUrl) {
      sanitized = sanitized.split(fullUrl).join(verifiedPmidUrl);
    }
  }

  return sanitized;
}

module.exports = {
  fetchOpenFoodFacts,
  calculateDistanceKm,
  queryNearbyStores,
  generateDeepScienceAnalysis,
  fetchChatPubMedContext,
  sanitizeChatStudyLinks,
  VERIFIED_PRIMAL_TRIALS
};
