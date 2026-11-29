// Deep Nutrition & Biochemical Synthesizer Engine
// Provides full 3-column nutrition (Energy, Vitamins, Minerals) & Bio-Audit
// for ANY food item (Barcode scan, FDDB search, or primal catalog).

export function getBiochemicalProfile(item) {
  const name = (item.name || '').toLowerCase();
  const brand = (item.brand || item.producer || '').toLowerCase();
  const rawKcal = Number(item.calories) || Number(item.nutrients?.calories?.match(/\d+/)?.[0]) || 150;
  const rawProt = Number(item.protein) || Number(item.nutrients?.protein?.match(/[\d.]+/)?.[0]) || 5;
  const rawFat = Number(item.fat) || Number(item.nutrients?.fat?.match(/[\d.]+/)?.[0]) || 5;
  const rawCarbs = Number(item.carbs) || Number(item.nutrients?.carbs?.match(/[\d.]+/)?.[0]) || 15;

  // Normalize serving-based catalog entries (e.g. "1 Steak (250g)" = 620 kcal) to true per-100g values!
  let servingGrams = 100;
  if (item.serving && typeof item.serving === 'string') {
    const matches = [...item.serving.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:g|ml)\b/gi)];
    if (matches.length > 0) {
      const sumGrams = matches.reduce((sum, m) => sum + (parseFloat(m[1].replace(',', '.')) || 0), 0);
      if (sumGrams > 5 && sumGrams !== 100) {
        servingGrams = sumGrams;
      }
    }
  }

  const normFactor = 100 / servingGrams;
  const baseKcal = Math.round(rawKcal * normFactor);
  const baseProt = Math.round(rawProt * normFactor * 10) / 10;
  const baseFat = Math.round(rawFat * normFactor * 10) / 10;
  const baseCarbs = Math.round(rawCarbs * normFactor * 10) / 10;

  // Derive kJ from kcal
  const kj = Math.round(baseKcal * 4.184);

  // Default deep science values per 100g
  let saturatedFat = Math.round((baseFat * 0.35) * 10) / 10;
  let sugar = Math.round((baseCarbs * 0.4) * 10) / 10;
  let cholesterol = 0;
  let waterContent = 65;

  // Vitamins
  let vitA = 0; // mcg (Retinol / Carotin)
  let vitD = 0; // mcg
  let vitE = 0.5; // mg
  let vitC = 0; // mg
  let vitB1 = 0.08; // mg
  let vitB2 = 0.12; // mg
  let vitB6 = 0.15; // mg
  let vitB12 = 0; // mcg
  let folat = 15; // mcg
  let cholin = 20; // mg

  // Minerals & Trace Elements
  let magnesium = 20; // mg
  let zink = 1.0; // mg
  let eisen = 1.2; // mg
  let isHemeIron = false;
  let kalium = 220; // mg
  let kalzium = 45; // mg
  let phosphor = 90; // mg
  let chlorid = 80; // mg
  let schwefel = 70; // mg
  let selen = 8; // mcg
  let kupfer = 0.1; // mg

  // Bio-Audit & Cell-Impact
  let cellPower = 'Liefert saubere Grundenergie und Bausteine für den Zellstoffwechsel.';
  let antiNutrients = null;
  let bioScore = 75;

  const isEggItem = /(?:^|[\s,()/-])(ei|eier|hühnerei|freilandeier|bio-eier|rührei|spiegelei|eigelb|eiklar|egg|eggs)(?:$|[\s,()/-])/i.test(name);

  // 1. Innereien / Leber (Nährstoff-Königsklasse)
  if (/leber|rinderleber|kalbsleber|hühnerleber|leberwurst|organ|herz|niere/i.test(name)) {
    cholesterol = 350;
    saturatedFat = Math.round((baseFat * 0.4) * 10) / 10;
    sugar = 0;
    waterContent = 68;
    vitA = 5400;
    vitD = 1.8;
    vitB2 = 2.8;
    vitB6 = 0.95;
    vitB12 = 65.0;
    folat = 260;
    cholin = 330;
    zink = 5.2;
    eisen = 6.5;
    isHemeIron = true;
    kupfer = 9.8;
    selen = 39;
    kalium = 310;
    phosphor = 385;
    cellPower = 'Höchste natürliche Retinol-, B12-, Cholin- & Kupferdichte für Mitochondrien-Atmungskette und Blutbildung.';
    bioScore = 99;
  }
  // 2. Eier
  else if (isEggItem) {
    cholesterol = 370;
    saturatedFat = Math.round((baseFat * 0.3) * 10) / 10;
    sugar = 0.5;
    waterContent = 75;
    vitA = 270;
    vitD = 2.9;
    vitE = 2.0;
    vitB12 = 2.1;
    vitB2 = 0.42;
    folat = 47;
    cholin = 250;
    zink = 1.4;
    eisen = 1.8;
    isHemeIron = true;
    magnesium = 12;
    kalzium = 56;
    phosphor = 210;
    selen = 31;
    cellPower = 'Maximale biologische Wertigkeit (100). Reich an Cholin für Fokus, Membranfluidität & Neurotransmitter.';
    bioScore = 96;
  }
  // 3. Rindfleisch, Lamm, Wild, Steaks, Hackfleisch
  else if (/steak|rind|beef|hack|entrecote|ribeye|tatar|lamm|hirsch|reh|wild/i.test(name)) {
    cholesterol = 75;
    saturatedFat = Math.round((baseFat * 0.45) * 10) / 10;
    sugar = 0;
    waterContent = 62;
    vitA = 12;
    vitD = 0.5;
    vitB1 = 0.09;
    vitB2 = 0.22;
    vitB6 = 0.45;
    vitB12 = 5.2;
    cholin = 110;
    zink = 7.5;
    eisen = 3.6;
    isHemeIron = true;
    magnesium = 25;
    kalium = 340;
    phosphor = 220;
    selen = 26;
    kupfer = 0.14;
    cellPower = 'Hoch bioverfügbares Häm-Eisen + Zink für Testosteron, Hämoglobin-Synthese und Muskelprotein-Aufbau.';
    bioScore = 94;
  }
  // 4. Geflügel (Hähnchen, Pute, Ente)
  else if (/hähnchen|haehnchen|huhn|hühnchen|pute|putenbrust|geflügel|chicken|turkey|ente/i.test(name)) {
    cholesterol = 78;
    saturatedFat = Math.round((baseFat * 0.3) * 10) / 10;
    sugar = 0;
    waterContent = 69;
    vitB1 = 0.08;
    vitB2 = 0.16;
    vitB6 = 0.62;
    vitB12 = 0.45;
    cholin = 85;
    magnesium = 29;
    zink = 1.6;
    eisen = 1.0;
    isHemeIron = true;
    kalium = 330;
    phosphor = 225;
    selen = 24;
    cellPower = 'Hoher Anteil an L-Carnosin, Vitamin B6 und Selen für Muskelstoffwechsel und Schilddrüsenkonversion.';
    bioScore = 90;
  }
  // 5. Schwein, Schinken, Speck
  else if (/schwein|schinken|prosciutto|speck|bacon|kassler/i.test(name)) {
    cholesterol = 72;
    saturatedFat = Math.round((baseFat * 0.38) * 10) / 10;
    sugar = 0;
    waterContent = 60;
    vitB1 = 0.75; // Schwein ist extrem reich an Thiamin (B1)!
    vitB2 = 0.24;
    vitB6 = 0.42;
    vitB12 = 0.9;
    cholin = 95;
    zink = 2.8;
    eisen = 1.4;
    isHemeIron = true;
    kalium = 350;
    phosphor = 215;
    selen = 32;
    chlorid = 650;
    cellPower = 'Herausragende Vitamin-B1-(Thiamin)-Quelle für den mitochondrialen Pyruvat-Dehydrogenase-Komplex.';
    bioScore = 82;
  }
  // 6. Fisch & Meeresfrüchte (Lachs, Thunfisch, Forelle, Garnelen, Kabeljau)
  else if (/lachs|salmon|fisch|thunfisch|forelle|makrele|hering|sardine|kabeljau|seelachs|garnelen|shrimp|kaviar/i.test(name)) {
    cholesterol = 65;
    saturatedFat = Math.round((baseFat * 0.2) * 10) / 10;
    sugar = 0;
    waterContent = 68;
    vitA = 50;
    vitD = /lachs|makrele|hering|sardine|forelle/i.test(name) ? 16.0 : 4.5;
    vitB6 = 0.65;
    vitB12 = 4.5;
    vitE = 2.5;
    cholin = 95;
    kalium = 420;
    magnesium = 34;
    zink = 1.2;
    eisen = 1.1;
    isHemeIron = true;
    phosphor = 250;
    selen = 44;
    kupfer = 0.12;
    cellPower = 'Essentielle marine Omega-3-Fettsäuren (EPA & DHA) + Selen & Vitamin D3 für Zellmembranen und Entzündungshemmung.';
    bioScore = 95;
  }
  // 7. Zitrusfrüchte, Beeren, Mango, Kiwi & Säfte
  else if (/mango|apfel|birne|beere|blaubeere|erdbeere|himbeere|banane|obst|frucht|orange|zitrone|mandarine|kiwi|ananas|melone|traube|dattel|feige|orangensaft/i.test(name)) {
    cholesterol = 0;
    saturatedFat = 0.1;
    sugar = Math.round(baseCarbs * 0.78 * 10) / 10;
    waterContent = /dattel|feige|rosine/i.test(name) ? 22 : 85;
    vitC = /kiwi/i.test(name) ? 90 : (/orange|zitrone|mandarine|beere|erdbeere/i.test(name) ? 52 : (/mango|ananas/i.test(name) ? 36 : 12));
    vitA = /mango|aprikose/i.test(name) ? 180 : 12;
    vitE = 0.9;
    vitB6 = /banane/i.test(name) ? 0.37 : 0.08;
    folat = /orange|beere|mango/i.test(name) ? 34 : 14;
    kalium = /banane|dattel/i.test(name) ? 380 : 210;
    magnesium = /banane|dattel/i.test(name) ? 30 : 14;
    kalzium = 22;
    zink = 0.2;
    eisen = /dattel/i.test(name) ? 1.0 : 0.3;
    kupfer = 0.09;
    cellPower = 'Zelluläres Strukturwasser, Kalium & Vitamin C zum Schutz der Mitochondrien vor oxidativem Stress.';
    bioScore = 90;
  }
  // 8. Gemüse, Grüngemüse, Avocado & Olivenöl
  else if (/brokkoli|spinat|salat|gurke|tomate|paprika|karotte|möhre|gemüse|zucchini|pilz|champignon|zwiebel|knoblauch|avocado|oliven/i.test(name)) {
    cholesterol = 0;
    saturatedFat = Math.round((baseFat * 0.15) * 10) / 10;
    sugar = Math.round(baseCarbs * 0.35 * 10) / 10;
    waterContent = /avocado/i.test(name) ? 73 : 90;
    vitA = /karotte|möhre|spinat/i.test(name) ? 750 : 65;
    vitC = /paprika|brokkoli/i.test(name) ? 110 : (/spinat|tomate/i.test(name) ? 28 : 15);
    vitE = /avocado|oliven|spinat/i.test(name) ? 2.4 : 0.6;
    folat = /spinat|brokkoli|avocado/i.test(name) ? 110 : 35;
    vitB6 = /avocado/i.test(name) ? 0.26 : 0.14;
    kalium = /avocado|spinat|brokkoli|tomate/i.test(name) ? 480 : 260;
    magnesium = /spinat|avocado/i.test(name) ? 58 : 22;
    kalzium = /brokkoli|spinat/i.test(name) ? 75 : 28;
    eisen = /spinat/i.test(name) ? 2.7 : 0.8;
    zink = 0.6;
    kupfer = /avocado|pilz/i.test(name) ? 0.22 : 0.08;
    cellPower = 'Reich an Kalium, Magnesium, Folat und sekundären Pflanzenstoffen für Gefäßendothel und Säure-Basen-Balance.';
    bioScore = 89;
  }
  // 9. Milch & Weideprodukte (Butter, Ghee, Rohmilch, Käse, Quark, Joghurt, Ziegenjoghurt)
  else if (/milch|butter|ghee|käse|kaese|gouda|parmesan|mozzarella|feta|quark|joghurt|skyr|kefir|sahne/i.test(name)) {
    const isButterOrGhee = /butter|ghee|butterschmalz/i.test(name);
    const isHardCheese = /käse|kaese|gouda|parmesan|emmentaler|cheddar|pecorino|feta/i.test(name);
    const isGoatOrSheep = /ziege|schaf|goat|sheep/i.test(name);
    cholesterol = isButterOrGhee ? 240 : (isHardCheese ? 95 : 18);
    saturatedFat = Math.round((baseFat * 0.65) * 10) / 10;
    sugar = isHardCheese || isButterOrGhee ? Math.min(baseCarbs, 0.8) : baseCarbs;
    waterContent = isButterOrGhee ? 16 : (isHardCheese ? 38 : 85);
    vitA = isButterOrGhee ? 680 : (isHardCheese ? 290 : (isGoatOrSheep ? 68 : 45));
    vitD = isButterOrGhee ? 1.8 : 0.8;
    vitE = isButterOrGhee ? 2.3 : 0.2;
    vitB2 = isHardCheese ? 0.42 : 0.24;
    vitB12 = isHardCheese ? 1.8 : 0.7;
    cholin = isHardCheese ? 28 : 16;
    kalzium = isHardCheese ? 780 : (isButterOrGhee ? 24 : (isGoatOrSheep ? 145 : 125));
    phosphor = isHardCheese ? 510 : (isGoatOrSheep ? 115 : 95);
    magnesium = isHardCheese ? 28 : (isGoatOrSheep ? 16 : 12);
    kalium = isGoatOrSheep ? 205 : 155;
    zink = isHardCheese ? 3.6 : 0.8;
    selen = isHardCheese ? 16 : 4;
    eisen = 0.2;
    cellPower = isGoatOrSheep
      ? 'Leicht verdauliches A2-Kasein, mittelkettige Fettsäuren (C8/C10) und hoch bioverfügbares Kalzium & Phosphor.'
      : 'Perfekt resorbierbares Kalzium, Vitamin A/K2 und Milchfett-Kofaktoren für Knochenstoffwechsel und Zellmembranen.';
    bioScore = 91;
  }
  // 10. Nüsse, Kerne, Kakao & Dunkle Schokolade
  else if (/mandel|walnuss|haselnuss|pistazie|cashew|macadamia|erdnuss|nuss|nüsse|kakao|zartbitter|kokos/i.test(name)) {
    cholesterol = 0;
    saturatedFat = /kokos|kakao|zartbitter/i.test(name) ? Math.round(baseFat * 0.65 * 10) / 10 : Math.round(baseFat * 0.12 * 10) / 10;
    sugar = Math.round(baseCarbs * 0.3 * 10) / 10;
    waterContent = 6;
    vitE = /mandel|haselnuss/i.test(name) ? 24.0 : 4.5;
    vitB1 = 0.35;
    vitB6 = 0.4;
    folat = 65;
    magnesium = /kakao|cashew|mandel/i.test(name) ? 270 : 165;
    zink = 3.2;
    eisen = 3.8;
    kalium = 680;
    kalzium = /mandel/i.test(name) ? 260 : 95;
    phosphor = 440;
    kupfer = 1.1;
    selen = 12;
    cellPower = 'Hohe Magnesium-, Kupfer- und Vitamin-E-Dichte (Hinweis: Phytinsäure in ungekeimten Nüssen beachten).';
    bioScore = 80;
  }
  // 11. Haferflocken, Kartoffeln, Reis & Beilagen
  else if (/hafer|haferflocken|porridge|müsli|reis|kartoffel|süßkartoffel|buchweizen|quinoa/i.test(name)) {
    const isPotato = /kartoffel/i.test(name);
    cholesterol = 0;
    saturatedFat = Math.round(baseFat * 0.18 * 10) / 10;
    sugar = Math.round(baseCarbs * 0.05 * 10) / 10;
    waterContent = isPotato ? 78 : 12;
    vitA = /süßkartoffel/i.test(name) ? 960 : 0;
    vitC = isPotato ? 17 : 0;
    vitB1 = isPotato ? 0.11 : 0.55;
    vitB6 = isPotato ? 0.3 : 0.16;
    folat = 42;
    magnesium = isPotato ? 23 : 135;
    zink = isPotato ? 0.35 : 3.6;
    eisen = isPotato ? 0.8 : 4.2;
    kalium = isPotato ? 420 : 360;
    phosphor = isPotato ? 55 : 410;
    kupfer = 0.35;
    selen = 9;
    cellPower = isPotato
      ? 'Kaliumreiche Stärkequelle ohne Gluten für Muskelglykogen.'
      : 'Komplexe Kohlenhydrate mit Magnesium & B1 (Einweichen/Fermentieren reduziert Phytinsäure).';
    bioScore = isPotato ? 84 : 76;
  }
  // 12. Honig & Ahornsirup
  else if (/honig|honey|manuka|ahornsirup/i.test(name)) {
    cholesterol = 0;
    saturatedFat = 0;
    sugar = Math.round(baseCarbs * 0.96 * 10) / 10;
    waterContent = 17;
    vitC = 0.5;
    vitB2 = 0.04;
    vitB6 = 0.03;
    kalium = 52;
    kalzium = 6;
    magnesium = 3;
    zink = 0.25;
    eisen = 0.4;
    kupfer = 0.04;
    cellPower = 'Schnelle Leberglykogen-Energie mit aktiven Enzymen (Diastase, Glucose-Oxidase) bei Rohhonig unter 37 °C.';
    bioScore = 95;
  }
  // 13. Getreide, Backwaren, Süßwaren & Fast Food / Industriell
  else if (/pizza|döner|burger|toast|brot|brötchen|nudeln|pasta|chips|nutella|schokolade|keks|kuchen|pommes|cola|limo|energy/i.test(name)) {
    cholesterol = /pizza|burger|döner/i.test(name) ? 35 : 5;
    saturatedFat = Math.round((baseFat * 0.4) * 10) / 10;
    sugar = /nutella|schokolade|keks|kuchen|cola|limo|energy/i.test(name)
      ? Math.round(baseCarbs * 0.85 * 10) / 10
      : Math.round((baseCarbs * 0.12) * 10) / 10;
    waterContent = /cola|limo|energy/i.test(name) ? 89 : 35;
    vitB1 = 0.12;
    kalium = 140;
    magnesium = 18;
    eisen = 1.2;
    zink = 0.8;
    phosphor = 120;
    chlorid = 580;
    antiNutrients = 'Hoher Anteil an isolierten Zuckern, raffiniertem Mehl oder industriellen Pflanzen-/Samenölen.';
    cellPower = 'Schnelle Glukosespitze mit erhöhter Insulinlast und geringer Mikronährstoffdichte.';
    bioScore = 35;
  }
  // 14. Dynamische Makro-basierte Schätzung für alle sonstigen Lebensmittel (damit jedes Essen realistische Mikros hat!)
  else {
    saturatedFat = Math.round((baseFat * 0.35) * 10) / 10;
    sugar = Math.round((baseCarbs * 0.25) * 10) / 10;
    vitB1 = Math.round((0.04 + baseCarbs * 0.004 + baseProt * 0.005) * 100) / 100;
    vitB2 = Math.round((0.05 + baseProt * 0.008) * 100) / 100;
    vitB6 = Math.round((0.06 + baseProt * 0.012) * 100) / 100;
    vitB12 = baseProt >= 10 ? Math.round(baseProt * 0.08 * 10) / 10 : 0;
    vitE = Math.round((0.3 + baseFat * 0.08) * 10) / 10;
    cholin = Math.round(12 + baseProt * 2.5 + baseFat * 1.2);
    magnesium = Math.round(14 + baseCarbs * 0.6 + baseProt * 0.8);
    zink = Math.round((0.4 + baseProt * 0.12) * 10) / 10;
    eisen = Math.round((0.5 + baseProt * 0.08) * 10) / 10;
    kalium = Math.round(150 + baseProt * 8 + baseCarbs * 3);
    kalzium = Math.round(30 + baseProt * 2.2);
    phosphor = Math.round(60 + baseProt * 7.5);
    selen = Math.round(4 + baseProt * 0.7);
    kupfer = Math.round((0.06 + baseCarbs * 0.004) * 100) / 100;
  }

  // Smart Portions available for this item
  const smartPortions = [];
  if (isEggItem) {
    smartPortions.push({ label: '1 Stück (48g)', grams: 48 });
    smartPortions.push({ label: '1 Großes (63g)', grams: 63 });
    smartPortions.push({ label: '1 Stück XL (73g)', grams: 73 });
    smartPortions.push({ label: '100g Standard', grams: 100 });
  } else if (name.includes('mango') || name.includes('chunks')) {
    smartPortions.push({ label: '1 Portion Chunks (160g)', grams: 160 });
    smartPortions.push({ label: '1 halbe Mango (100g)', grams: 100 });
    smartPortions.push({ label: '1 ganze Frucht (250g)', grams: 250 });
  } else if (name.includes('apfel') || name.includes('birne') || name.includes('orange')) {
    smartPortions.push({ label: '1 kleines Stück (120g)', grams: 120 });
    smartPortions.push({ label: '1 normales Stück (160g)', grams: 160 });
    smartPortions.push({ label: '100g Standard', grams: 100 });
  } else if (name.includes('steak') || name.includes('fleisch') || name.includes('filet')) {
    smartPortions.push({ label: '1 kleines Steak (180g)', grams: 180 });
    smartPortions.push({ label: '1 normales Steak (250g)', grams: 250 });
    smartPortions.push({ label: '1 Männer-Portion (350g)', grams: 350 });
    smartPortions.push({ label: '100g Basis', grams: 100 });
  } else {
    smartPortions.push({ label: '1 Portion (150g)', grams: 150 });
    smartPortions.push({ label: '100g Standard', grams: 100 });
    smartPortions.push({ label: '1 Packung (250g)', grams: 250 });
  }

  return {
    per100g: {
      brennwertKj: kj,
      calories: baseKcal,
      protein: baseProt,
      fat: baseFat,
      saturatedFat,
      carbs: baseCarbs,
      sugar,
      cholesterol,
      waterContent,
      vitamins: {
        vitA,
        vitD,
        vitE,
        vitC,
        vitB1,
        vitB2,
        vitB6,
        vitB12,
        folat,
        cholin
      },
      minerals: {
        magnesium,
        zink,
        eisen,
        isHemeIron,
        kalium,
        kalzium,
        phosphor,
        chlorid,
        schwefel,
        selen,
        kupfer
      }
    },
    smartPortions,
    bioScore,
    cellPower,
    antiNutrients
  };
}

// Dynamically scale all biochemical values to any given grams
export function scaleBiochemicalValues(profile, grams = 100) {
  const factor = (parseFloat(grams) || 100) / 100;
  const p = profile.per100g;

  return {
    grams,
    brennwertKj: Math.round(p.brennwertKj * factor),
    calories: Math.round(p.calories * factor),
    protein: Math.round(p.protein * factor * 10) / 10,
    fat: Math.round(p.fat * factor * 10) / 10,
    saturatedFat: Math.round(p.saturatedFat * factor * 10) / 10,
    carbs: Math.round(p.carbs * factor * 10) / 10,
    sugar: Math.round(p.sugar * factor * 10) / 10,
    cholesterol: Math.round(p.cholesterol * factor),
    waterContent: p.waterContent,
    vitamins: {
      vitA: Math.round(p.vitamins.vitA * factor * 10) / 10,
      vitD: Math.round(p.vitamins.vitD * factor * 100) / 100,
      vitE: Math.round(p.vitamins.vitE * factor * 10) / 10,
      vitC: Math.round(p.vitamins.vitC * factor * 10) / 10,
      vitB1: Math.round(p.vitamins.vitB1 * factor * 100) / 100,
      vitB2: Math.round(p.vitamins.vitB2 * factor * 100) / 100,
      vitB6: Math.round(p.vitamins.vitB6 * factor * 100) / 100,
      vitB12: Math.round(p.vitamins.vitB12 * factor * 10) / 10,
      folat: Math.round(p.vitamins.folat * factor),
      cholin: Math.round(p.vitamins.cholin * factor)
    },
    minerals: {
      magnesium: Math.round(p.minerals.magnesium * factor * 10) / 10,
      zink: Math.round(p.minerals.zink * factor * 10) / 10,
      eisen: Math.round(p.minerals.eisen * factor * 10) / 10,
      isHemeIron: p.minerals.isHemeIron,
      kalium: Math.round(p.minerals.kalium * factor),
      kalzium: Math.round(p.minerals.kalzium * factor),
      phosphor: Math.round(p.minerals.phosphor * factor),
      chlorid: Math.round(p.minerals.chlorid * factor),
      schwefel: Math.round(p.minerals.schwefel * factor),
      selen: Math.round(p.minerals.selen * factor),
      kupfer: Math.round(p.minerals.kupfer * factor * 100) / 100
    },
    smartPortions: profile.smartPortions,
    bioScore: profile.bioScore,
    cellPower: profile.cellPower,
    antiNutrients: profile.antiNutrients
  };
}
