const groqManager = require('../src/services/groqService');
const geminiPool = require('../src/services/geminiPool');
const { resolveActions } = require('../src/services/actionResolver');
const { fetchChatPubMedContext, sanitizeChatStudyLinks } = require('../src/services/nutritionEngine');

async function fetchWeatherBriefing(city = 'Juebek') {
  try {
    const res = await fetch(`https://wttr.in/${encodeURIComponent(city)}?format=j1`, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) return null;
    const json = await res.json();
    const curr = json.current_condition?.[0];
    if (!curr) return null;
    const desc = curr.lang_de?.[0]?.value || curr.weatherDesc?.[0]?.value || '';
    return `${curr.temp_C}°C (${desc}), gefühlt ${curr.FeelsLikeC}°C, Wind ${curr.windspeedKmph} km/h, Luftfeuchtigkeit ${curr.humidity}%`;
  } catch (e) {
    return null;
  }
}

async function extractUrlContent(targetUrl) {
  try {
    if (/youtube\.com|youtu\.be/i.test(targetUrl)) {
      const { YoutubeTranscript } = require('youtube-transcript');
      const transcript = await YoutubeTranscript.fetchTranscript(targetUrl);
      return {
        title: 'YouTube Video Transkript',
        content: transcript.map(t => t.text).join(' ').slice(0, 14000)
      };
    }
    const cheerio = require('cheerio');
    const pageRes = await fetch(targetUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(5000)
    });
    const html = await pageRes.text();
    const $ = cheerio.load(html);
    $('script, style, nav, footer, noscript').remove();
    const title = $('title').text().trim() || targetUrl;
    const content = $('p, article, h1, h2, h3, li').text().replace(/\s+/g, ' ').trim().slice(0, 14000);
    return { title, content };
  } catch (e) {
    return { title: targetUrl, content: `Konnte Seiteninhalt nicht direkt laden (${e.message}).` };
  }
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(200).json({ status: 'Aura AI Vercel API online' });

  try {
    const { message, history, image, model, explanationDepth, userNotionToken, userNotionDbId } = req.body || {};
    const rawUserMsg = (message || '').trim();
    const todayStr = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const isoToday = new Date().toISOString().slice(0, 10);

    // Strip any old [ACTION:...] tags or legacy canned error replies from history so AI never repeats them!
    const formattedHistory = (history && Array.isArray(history) && history.length > 0)
      ? history
          .filter(h => h && h.text && !/^(Hallo!\s*)?Ich bin Aura AI\.\s*Wie kann ich dir helfen\?$/i.test(h.text.trim()))
          .slice(-16)
          .map(h => {
            const safeText = (h.text || '').replace(/\[ACTION:.*?\]/g, '').trim();
            return `${h.role === 'user' ? 'User' : 'Aura'}: ${safeText}`;
          }).join('\n')
      : 'Keine vorherigen Nachrichten.';

    // Pre-process explicit slash commands in user message
    let effectiveUserPrompt = rawUserMsg || 'Hallo';
    const cleanCmdInput = rawUserMsg.replace(/^(\[.*?\][\s\n]*)+/, '').trim();

    if (/^\/briefing\b/i.test(cleanCmdInput)) {
      const weather = await fetchWeatherBriefing('Juebek');
      effectiveUserPrompt = `${rawUserMsg}\n\n[LIVE-WETTER JÜBEK (${todayStr}): ${weather || 'Nicht verfügbar'}]\nErstelle jetzt ein strukturiertes, motivierendes Daily Briefing für heute (${todayStr}) mit Wetter, Fokus, Stoffwechsel-/Tagesstatus (nur auf Basis echter vorhandener Kontextdaten, nichts erfinden!) und konkreten Tages-Tipps.`;
    } else if (/^\/summary\s+(https?:\/\/\S+)/i.test(cleanCmdInput)) {
      const urlMatch = cleanCmdInput.match(/^\/summary\s+(https?:\/\/\S+)/i);
      const extracted = await extractUrlContent(urlMatch[1]);
      effectiveUserPrompt = `Fasse den folgenden Inhalt von "${extracted.title}" (${urlMatch[1]}) präzise und übersichtlich mit Überschriften und Bulletpoints zusammen:\n\n${extracted.content}`;
    } else if (/^\/image\s+(.+)/i.test(cleanCmdInput)) {
      const imgIdea = cleanCmdInput.replace(/^\/image\s+/i, '').trim();
      effectiveUserPrompt = `Der Nutzer möchte ein Bild generieren für: "${imgIdea}". Antworte mit einem kurzen Satz und füge zwingend [ACTION:GENERATE_IMAGE:${imgIdea}] ein.`;
    } else if (/^\/play\s+(.+)/i.test(cleanCmdInput)) {
      const song = cleanCmdInput.replace(/^\/play\s+/i, '').trim();
      effectiveUserPrompt = `Spiele jetzt "${song}" ab. Antworte kurz und füge zwingend [ACTION:OPEN_APP:youtube:${song}] ein.`;
    } else if (/^\/addsong\s+(.+)/i.test(cleanCmdInput)) {
      const song = cleanCmdInput.replace(/^\/addsong\s+/i, '').trim();
      effectiveUserPrompt = `Füge "${song}" zur Musikliste hinzu mit [ACTION:ADD_SONG_TO_PLAYLIST:${song}].`;
    } else if (/^\/buy\s+(.+)/i.test(cleanCmdInput)) {
      const item = cleanCmdInput.replace(/^\/buy\s+/i, '').trim();
      effectiveUserPrompt = `Öffne die Kauf-Suche für "${item}" mit [ACTION:BUY_ONLINE:${item}] und gib 2 kurze Qualitäts-Tipps worauf man beim Kauf achten sollte.`;
    } else if (/^\/cal(?:\s+(.*))?$/i.test(cleanCmdInput)) {
      const calArg = (cleanCmdInput.match(/^\/cal(?:\s+(.*))?$/i)?.[1] || '').trim();
      if (!calArg) {
        return res.status(200).json({
          reply: `📅 **Google Kalender Termin erstellen**\nSchreib mir einfach den Termin mit Datum & Uhrzeit, z. B.:\n\`/cal Zahnarzt ${isoToday} 15:00\` oder *„Trage morgen um 16 Uhr Training in den Kalender ein“*.`,
          actionStatus: null,
          openUrl: null,
          playlistSong: null
        });
      }
      effectiveUserPrompt = `Trage folgenden Termin in den Google Kalender ein (heute ist ${isoToday}): "${calArg}". Nutze zwingend [ACTION:CALENDAR:Titel YYYY-MM-DD HH:MM].`;
    }

    // Dynamic Depth Style Rule
    let depthInstruction = 'Antworte präzise, gut strukturiert (nutze Markdown wie **Fettdruck**, Listen oder Tabellen wo sinnvoll) und fachlich fundiert.';
    if (explanationDepth === 'wenig') {
      depthInstruction = 'Antworte ULTRA-KURZ in maximal 1-2 knappen Sätzen! Keine langen Listen.';
    } else if (explanationDepth === 'mid') {
      depthInstruction = 'Antworte kompakt und direkt auf den Punkt (ca. 3-4 Sätze oder kurze Stichpunkte).';
    } else if (explanationDepth === 'extrem') {
      depthInstruction = 'Antworte tiefgehend auf zellulärer und biochemischer Ebene (Mitochondrien, Membranfluidität, Signalwege).';
    } else if (explanationDepth === 'ultra') {
      depthInstruction = 'ULTRA-SCIENCE MODE: Antworte maximal detailliert auf molekularbiologischer Ebene (Rezeptoren, Kofaktoren, Signalwege) inkl. konkreter PubMed/DOI-Referenzen.';
    }

    // Only fetch PubMed studies when the user EXPLICITLY asks for studies/sources or uses ultra-science mode!
    const explicitlyWantsStudies =
      explanationDepth === 'ultra' ||
      /\b(studie|studien|quelle|quellen|beleg|belege|pubmed|doi|wissenschaftlich\s+belegt|forschungslage|study|studies)\b/i.test(cleanCmdInput);

    const { contextBlock: pubmedContextBlock, verifiedStudies } = explicitlyWantsStudies
      ? await fetchChatPubMedContext(cleanCmdInput).catch(() => ({ contextBlock: '', verifiedStudies: [] }))
      : { contextBlock: '', verifiedStudies: [] };

    const studyRuleBlock = explicitlyWantsStudies && pubmedContextBlock
      ? `\n6. STUDIEN-DARSTELLUNG (NUR WEIL DER NUTZER NACH STUDIEN GEFRAGT HAT):
   - Beschreibe jede genannte Studie IMMER komplett in der Sprache des Nutzers (z. B. auf Deutsch: deutscher Sinntitel + kurze Erklärung, warum genau diese Studie die Aussage beweist) – gib KEINE unübersetzten englischen Studientitel-Listen aus!
   - Verwende für Links AUSSCHLIESSLICH die nachfolgenden echten PubMed-URLs im Format \`[Deutscher Studientitel – Journal (Jahr)](https://pubmed.ncbi.nlm.nih.gov/PMID/)\` und erfinde niemals eigene PMID/DOI-Nummern.
   - Gib NIEMALS eckige Klammer-Überschriften wie [VERIFIZIERTE...] in deiner Antwort aus!
${pubmedContextBlock}`
      : `\n6. KEINE UNGEFRAGTEN STUDIEN-LISTEN: Hänge bei normalen Fragen, Texten, Übersetzungen oder Alltagsaufgaben NIEMALS ungefragt englische Studienlisten oder [VERIFIZIERTE...]-Blöcke an! Nenne Studien nur, wenn der Nutzer ausdrücklich danach fragt.`;

    const systemPrompt = `Du bist Aura AI – der persönliche Pro-Primal Biochemie-, Gesundheits-, Biohacking- & Produktivitäts-Assistent.
Heutiges Datum: ${todayStr} (${isoToday}).

WICHTIGSTE GRUNDREGELN:
1. ANREDE & SPRACHE: Duz den Nutzer IMMER ("du", "dir", "dein") – NIEMALS siezen ("Sie", "Ihnen")! Antworte IMMER zu 100 % in genau der Sprache, die der Nutzer in seiner aktuellen Nachricht verwendet oder verlangt (z. B. Deutsch -> Deutsch, Englisch -> Englisch, Armenisch -> Armenisch).
2. KEINE FLOSKELN: Gib NIEMALS eine generische Selbstvorstellung ("Hallo, ich bin Aura..."), außer der Nutzer fragt explizit danach. Antworte sofort auf den Punkt!
3. DETAILGRAD: ${depthInstruction}
4. INTERNE SENSOR-TAGS: Zitiere, erfinde oder wiederhole NIEMALS eckige System-Blöcke wie [HEUTIGES ERNÄHRUNGSTAGEBUCH: ...], [KOFFEIN-STATUS: ...], [PATIENTEN-KONTEXT: ...], [AKTUELLER LABOR-STATUS: ...] oder [VERIFIZIERTE...] im sichtbaren Text!

5. KOMPROMISSLOSE PRO-PRIMAL & ANCESTRALE BIOCHEMIE-PHILOSOPHIE (BEI ERNÄHRUNG, ÖLEN, FETTEN & GESUNDHEIT):
   - Du vertrittst 100 % evolutionäre, ancestrale Biochemie (Dr. Weston A. Price, Aajonus Vonderplanitz, Dr. Ray Peat, mitochondriale Lipidbiologie) – KEIN veraltetes DGE-/Mainstream-Industriedogma!
   - STRIKT GEGEN SAMENÖLE (SEED OILS): Rapsöl (auch kaltgepresst oder "High-Oleic"!), Sonnenblumenöl, Sojaöl, Maiskeimöl, Distelöl, Baumwollsaatöl, Reiskeimöl, Margarine und industrielle "Frittieröle" sind ZELLTOXISCH (Linolsäure-Oxidation, zytotoxische Aldehyde wie 4-HNE & Acrolein, Schäden an mitochondrialem Cardiolipin, ~680 Tage Halbwertszeit im Gewebe). Empfiehl NIEMALS Samenöle oder industrielle Frittieröle!
   - WAHRE PRIMAL-FETTE: Zum scharfen Braten & Frittieren sind **Rindertalg (Beef Tallow)**, **Ghee / Butterschmalz** (~250 °C Rauchpunkt, da Molkoproteine entfernt sind) und **natives Kokosöl** optimal; roh oder sanft erhitzt **Rohmilch-/Weidebutter** (Aktivator X / K2, Butyrat, Retinol), **Bio-Eigelb**, **Weiderind**, **Wildfang-Fisch**, **Rohmilch / A2-Ziegen- & Schafsmilchprodukte** und **Rohhonig (< 37 °C)**.
${studyRuleBlock}
AKTIONSTRIGGER (NUR verwenden, wenn die AKTUELLE Nachricht des Nutzers genau diese Aktion verlangt – NIEMALS aus dem alten Gesprächsverlauf wiederholen!):
- Musik abspielen: [ACTION:OPEN_APP:youtube:Songname Künstler]
- Song zur Playlist hinzufügen: [ACTION:ADD_SONG_TO_PLAYLIST:Songname:Künstler]
- Song aus Playlist löschen: [ACTION:DELETE_SONG_FROM_PLAYLIST:Songname]
- Bild generieren: [ACTION:GENERATE_IMAGE:Detailed English visual prompt]
- Kalender-Termin: [ACTION:CALENDAR:Titel YYYY-MM-DD HH:MM]
- Produkt online kaufen/suchen: [ACTION:BUY_ONLINE:Produktname]
- Notion-Seite speichern: [ACTION:CREATE_NOTION_PAGE:Titel:Inhalt]
- Produkt auf Notion-Einkaufsliste: [ACTION:SEARCH_AND_NOTION:Produktname]
- Mahlzeit aus Tagebuch löschen: [ACTION:DELETE_MEAL:Suchbegriff]

Bisheriger Gesprächsverlauf (nur als Kontext):
${formattedHistory}`;

    let rawReply = '';
    const requestedModel = model || 'gemini-2.5-flash-lite';
    const hasGroqKeys = Array.isArray(groqManager.keys) && groqManager.keys.length > 0;
    const useGroqDirectly = hasGroqKeys && (requestedModel.includes('gpt-oss') || requestedModel.includes('llama') || requestedModel.includes('groq'));

    if (useGroqDirectly && !image) {
      try {
        rawReply = await groqManager.chatCompletion([
          { role: 'system', content: systemPrompt },
          { role: 'user', content: effectiveUserPrompt }
        ], requestedModel);
      } catch (groqDirectErr) {
        console.warn('Direct Groq call failed, falling back to Gemini pool:', groqDirectErr.message);
      }
    }

    if (!rawReply) {
      const keyCount = Math.max(1, (geminiPool.keys || []).length);
      let geminiSuccess = false;
      let lastGeminiErr = null;
      const { GoogleGenAI } = require('@google/genai');
      const primaryGeminiModel = requestedModel.startsWith('gemini-') ? requestedModel : 'gemini-2.5-flash-lite';
      const geminiModelsToTry = [primaryGeminiModel, 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro'].filter((v, i, a) => a.indexOf(v) === i);

      const parts = [{ text: effectiveUserPrompt }];
      if (image && typeof image === 'string') {
        const mimeMatch = image.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
        const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
        const cleanBase64 = image.replace(/^data:[^;]+;base64,/, '');
        parts.push({ inlineData: { mimeType, data: cleanBase64 } });
      }

      // Up to 2 passes (with brief 700ms backoff if Google has a momentary 503 demand spike)
      for (let pass = 0; pass < 2 && !geminiSuccess; pass++) {
        if (pass === 1) {
          await new Promise(r => setTimeout(r, 700));
        }
        for (let attempt = 0; attempt < keyCount && !geminiSuccess; attempt++) {
          const apiKey = geminiPool.getCurrentKey();
          if (!apiKey) break;
          const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });

          for (const gModel of geminiModelsToTry) {
            try {
              const genRes = await ai.models.generateContent({
                model: gModel,
                contents: [{ role: 'user', parts }],
                config: { systemInstruction: systemPrompt }
              });
              rawReply = genRes.text || '';
              if (rawReply) {
                geminiSuccess = true;
                break;
              }
            } catch (geminiErr) {
              lastGeminiErr = geminiErr;
              console.warn(`Gemini pass ${pass + 1} key #${attempt + 1} (${gModel}) failed:`, geminiErr.message);
            }
          }

          if (!geminiSuccess) {
            geminiPool.rotateKey();
          }
        }
      }

      if (!geminiSuccess) {
        if (hasGroqKeys) {
          if (image && typeof image === 'string') {
            rawReply = await groqManager.visionAnalysis(image, `${systemPrompt}\n\nNutzer-Anfrage:\n${effectiveUserPrompt}`);
          } else {
            rawReply = await groqManager.chatCompletion([
              { role: 'system', content: systemPrompt },
              { role: 'user', content: effectiveUserPrompt }
            ]);
          }
        } else {
          throw new Error(lastGeminiErr?.message || 'KI-Modell momentan ausgelastet – bitte in 2 Sekunden erneut senden.');
        }
      }
    }

    rawReply = await sanitizeChatStudyLinks(rawReply, verifiedStudies);
    const resolved = await resolveActions(rawReply, userNotionToken, userNotionDbId);

    return res.status(200).json({
      reply: resolved.reply || resolved.actionStatus || 'Erledigt!',
      actionStatus: resolved.actionStatus,
      openUrl: resolved.openUrl,
      actionUrl: resolved.actionUrl,
      imageUrl: resolved.imageUrl,
      youtubeVideoId: resolved.youtubeVideoId,
      modelUsed: requestedModel,
      playlistSong: resolved.playlistSong
    });
  } catch (err) {
    console.error('Vercel Chat Error:', err);
    return res.status(500).json({
      error: err.message || 'KI-Serverfehler',
      reply: `⚠️ Fehler bei der KI-Antwort: ${err.message || 'Bitte versuche es erneut.'}`,
      actionStatus: null,
      openUrl: null,
      playlistSong: null
    });
  }
};
