// Furigana Converter Module for ivLyrics
// Inline reading annotations such as 切符[きりふ]: the bracketed hint is
// not sung text, so kuromoji must tokenize the base line without it.
// Only brackets attached to a preceding non-space character count.
const INLINE_READING_PAIR = /(\S+?)\[([^\[\]]+)\]/gu;
const INLINE_READING_STRIP = /(?<=\S)\[[^\[\]]*\]/gu;
const TRAILING_KANJI_RUN = /[\u4E00-\u9FAF\u3400-\u4DBF\u3005\u303B\u309D\u309E\u30FD\u30FE]+$/u;

// Parse author readings with the occurrence index of the base in the
// stripped line, so a repeated base overlays only the annotated occurrence
// (e.g. 切符と切符[きっぷ] targets occurrence 1). Standalone brackets
// such as [verse] have no attached base and are ignored.
export function parseInlineReadingPairs(text) {
	const display = String(text ?? "");
	const baseText = display.replace(INLINE_READING_STRIP, "");
	const pairs = [];
	let removedBefore = 0;
	for (const pair of display.matchAll(INLINE_READING_PAIR)) {
		const attached = String(pair[1] ?? "");
		const run = attached.match(TRAILING_KANJI_RUN)?.[0];
		const reading = pair[2];
		const bracketLength = pair[0].length - attached.length;
		if (!run || !reading) {
			removedBefore += Math.max(bracketLength, 0);
			continue;
		}
		const baseStart = (pair.index ?? 0) + (attached.length - run.length) - removedBefore;
		let occurrence = 0;
		let from = 0;
		let at;
		while ((at = baseText.indexOf(run, from)) !== -1 && at < baseStart) {
			occurrence += 1;
			from = at + run.length;
		}
		pairs.push({ base: run, reading, occurrence });
		removedBefore += Math.max(bracketLength, 0);
	}
	return pairs;
}

// Overlay author readings onto converted furigana by occurrence order.
// Whole-base ruby only: multi-kanji readings are never split here. Sites
// merged into a larger ruby group are left alone rather than split.
export function applyInlineReadingOverlays(result, pairs) {
	let output = String(result ?? "");
	for (const entry of pairs ?? []) {
		const base = entry?.base;
		const reading = entry?.reading;
		const occurrence = entry?.occurrence;
		if (!base || !reading || !Number.isInteger(occurrence) || occurrence < 0) continue;
		const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		const candidates = new RegExp(`<ruby>${escaped}<rt>[^<]*</rt></ruby>|${escaped}`, "g");
		const groupSpans = [];
		for (const group of output.matchAll(/<ruby>.*?<\/ruby>/g)) {
			const start = group.index ?? 0;
			groupSpans.push([start, start + group[0].length]);
		}
		let seen = 0;
		for (const candidate of output.matchAll(candidates)) {
			const at = candidate.index ?? 0;
			const token = candidate[0];
			if (!token.startsWith("<ruby>") && groupSpans.some(([from, to]) => at >= from && at < to)) continue;
			if (seen !== occurrence) {
				seen += 1;
				continue;
			}
			output = `${output.slice(0, at)}<ruby>${base}<rt>${reading}</rt></ruby>${output.slice(at + token.length)}`;
			break;
		}
	}
	return output;
}

export function createFuriganaConverter(browser) {
  let kuromojiInstance = null;
  let isInitializing = false;
  let initPromise = null;
  const conversionCache = new Map();

  const MAX_CONVERSION_CACHE_SIZE = 1000;
  const KUROMOJI_DICT_PATHS = [
    "https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/dict",
    "https://unpkg.com/kuromoji@0.1.2/dict",
  ];

  const normalizeKuromojiDictUrl = (url) => {
    if (typeof url !== "string" || !url.includes(".dat.gz")) {
      return url;
    }

    const fileName = url.split("/").pop();
    if (!fileName) {
      return url;
    }

    if (url.includes("kuromoji@0.1.2/dict/") && url.startsWith("https:/") && !url.startsWith("https://")) {
      return url.replace(/^https:\//, "https://");
    }

    if (url.includes("/dict/") && (!url.startsWith("http://") && !url.startsWith("https://"))) {
      return `${KUROMOJI_DICT_PATHS[0]}/${fileName}`;
    }

    if (url.includes("xpui.app.spotify.com") && url.includes("/dict/")) {
      return `${KUROMOJI_DICT_PATHS[0]}/${fileName}`;
    }

    return url;
  };

  const patchKuromojiDictionaryRequests = () => {
    if (browser.XMLHttpRequest.prototype.__ivLyricsFuriganaPatched) return;

    const originalOpen = browser.XMLHttpRequest.prototype.open;
    browser.XMLHttpRequest.prototype.open = function patchedFuriganaOpen(method, url, ...args) {
      return originalOpen.call(this, method, normalizeKuromojiDictUrl(url), ...args);
    };
    browser.XMLHttpRequest.prototype.__ivLyricsFuriganaPatched = true;
  };

  patchKuromojiDictionaryRequests();

  const buildTokenizer = (dictPath) =>
    new Promise((resolve, reject) => {
      browser.kuromoji
        .builder({
          dicPath: dictPath,
        })
        .build((err, tokenizer) => {
          if (err) {
            reject(err);
            return;
          }
          resolve(tokenizer);
        });
    });

  const init = async () => {
    if (kuromojiInstance) {
      return Promise.resolve();
    }

    if (isInitializing) {
      return initPromise;
    }

    isInitializing = true;
    initPromise = (async () => {
      if (typeof browser.kuromoji === "undefined") {
        throw new Error("Kuromoji library not loaded");
      }

      let lastError = null;
      for (const dictPath of KUROMOJI_DICT_PATHS) {
        try {
          kuromojiInstance = await buildTokenizer(dictPath);
          isInitializing = false;

          browser.dispatchEvent(new browser.CustomEvent("furigana-ready"));

          return;
        } catch (err) {
          lastError = err;
        }
      }

      isInitializing = false;
      throw lastError || new Error("Kuromoji dictionary load failed");
    })().catch((err) => {
      isInitializing = false;
      throw err;
    });

    return initPromise;
  };

  // Iteration marks ride along with the preceding kanji so a reading such as
  // ひび is attached to 日々 instead of only to 日.
  const kanjiRegex = /[\u4E00-\u9FAF\u3400-\u4DBF\u3005\u303B\u309D\u309E\u30FD\u30FE]/;
  const containsKanji = (text) => kanjiRegex.test(text);

  const katakanaToHiragana = (katakana) => (katakana || "").replace(
    /[\u30a1-\u30f6]/g,
    (char) => String.fromCharCode(char.charCodeAt(0) - 0x60),
  );

  const convertToFurigana = (text) => {
    if (!text || typeof text !== "string") {
      return text;
    }

    const cached = conversionCache.get(text);
    if (cached !== undefined) return cached;
    if (!kuromojiInstance || !containsKanji(text)) return text;

    // Prefer the author's inline reading over the dictionary guess, and
    // never let the annotation itself enter tokenization.
    const inlineReadings = parseInlineReadingPairs(text);
    const baseText = String(text).replace(INLINE_READING_STRIP, "");

    try {
      const tokens = kuromojiInstance.tokenize(baseText || text);
      let result = "";

      for (const token of tokens) {
        const surface = token.surface_form;
        const reading = token.reading || token.pronunciation; // Fallback to pronunciation

        // Only add ruby if token has kanji AND reading
        if (reading && containsKanji(surface)) {
          const hiragana = katakanaToHiragana(reading);

          // Process character by character to handle mixed kanji/kana
          let tokenResult = "";
          let readingIndex = 0;
          let i = 0;

          while (i < surface.length) {
            const char = surface[i];

            if (containsKanji(char)) {
              // Found a kanji - collect consecutive kanji
              let kanjiSequence = char;
              i++;

              while (i < surface.length && containsKanji(surface[i])) {
                kanjiSequence += surface[i];
                i++;
              }

              // Find the reading for this kanji sequence
              // Look ahead in surface to find kana that matches reading
              let nextKanaInSurface = "";
              let tempI = i;
              while (tempI < surface.length && !containsKanji(surface[tempI])) {
                nextKanaInSurface += surface[tempI];
                tempI++;
              }

              // Find where this kana appears in the remaining reading
              let kanjiReading = "";
              if (nextKanaInSurface.length > 0) {
                // Find the kana in the reading
                const remainingReading = hiragana.substring(readingIndex);
                const kanaIndex = remainingReading.indexOf(nextKanaInSurface);

                if (kanaIndex > 0) {
                  // Reading up to the kana is for the kanji
                  kanjiReading = remainingReading.substring(0, kanaIndex);
                } else if (kanaIndex === 0) {
                  // No reading for this kanji? Shouldn't happen but handle it
                  kanjiReading = "";
                } else {
                  // Kana not found - take all remaining as kanji reading
                  kanjiReading = remainingReading;
                }
              } else {
                // No more kana in surface - rest of reading is for this kanji
                kanjiReading = hiragana.substring(readingIndex);
              }

              if (kanjiReading) {
                tokenResult += `<ruby>${kanjiSequence}<rt>${kanjiReading}</rt></ruby>`;
                readingIndex += kanjiReading.length;
              } else {
                tokenResult += kanjiSequence;
              }
            } else {
              // Regular kana - just add it
              tokenResult += char;
              readingIndex++;
              i++;
            }
          }

          result += tokenResult;
        } else {
          result += surface;
        }
      }

      // The author's hint wins over the dictionary guess for the annotated
      // occurrence only. Whole-base ruby: multi-kanji readings never split.
      result = applyInlineReadingOverlays(result, inlineReadings);

      if (conversionCache.size >= MAX_CONVERSION_CACHE_SIZE) {
        const firstKey = conversionCache.keys().next().value;
        conversionCache.delete(firstKey);
      }
      conversionCache.set(text, result);

      return result;
    } catch {
      return text;
    }
  };

  const isAvailable = () => {
    return kuromojiInstance !== null;
  };

  const clearCache = () => {
    conversionCache.clear();
  };

  return {
    init,
    convertToFurigana,
    containsKanji,
    isAvailable,
    clearCache,
  };
}

// Load Kuromoji library for furigana conversion
export function loadFuriganaDictionary({ browser, document, converter }) {
  const initializeFuriganaConverter = () => converter.init().catch(() => {});
  if (typeof browser.kuromoji !== "undefined") {
    initializeFuriganaConverter();
    return;
  }

  // Pinned to kuromoji@0.1.2 and verified by subresource integrity before the
  // bytes execute in the Spicetify renderer. Both mirrors serve identical
  // content, so one hash covers the fallback: a compromised mirror that
  // substituted different bytes would fail the check and fall through to
  // onerror instead of running. Regenerate with:
  //   node -e "const c=require('crypto'),h=require('https');
  //   h.get(u,r=>{const b=[];r.on('data',d=>b.push(d));r.on('end',()=>
  //   console.log('sha384-'+c.createHash('sha384').update(Buffer.concat(b)).digest('base64')))})"
  const KUROMOJI_INTEGRITY = "sha384-LCHxvFGxgpk9Bl+0+OaV6Rf24HQamJPrNHIo6VGkXkVgGWRvl68eqUwCW5PWqfwh";
  const kuromojiScriptUrls = [
    "https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/build/kuromoji.js",
    "https://unpkg.com/kuromoji@0.1.2/build/kuromoji.js",
  ];

  const loadKuromojiScript = (index = 0) => {
    if (index >= kuromojiScriptUrls.length) return;

    const kuromojiScript = document.createElement("script");
    kuromojiScript.src = kuromojiScriptUrls[index];
    // SRI is only enforced for cross-origin scripts when the request is made
    // in CORS mode, so crossorigin is required for the hash to be checked.
    kuromojiScript.integrity = KUROMOJI_INTEGRITY;
    kuromojiScript.crossOrigin = "anonymous";
    kuromojiScript.async = false; // Load synchronously to ensure it's available
    kuromojiScript.onload = initializeFuriganaConverter;
    kuromojiScript.onerror = () => {
      kuromojiScript.remove();
      loadKuromojiScript(index + 1);
    };
    document.head.appendChild(kuromojiScript);
  };

  loadKuromojiScript();
}
