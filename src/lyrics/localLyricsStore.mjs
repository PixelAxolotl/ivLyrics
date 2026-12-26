import { applyKaraokeGranularity } from "../providers/lyrics/lyricsProviderTypes.mjs";

export const LOCAL_LYRICS_STORAGE_KEY = "ivLyrics:local-lyrics";
export const LOCAL_LYRICS_UPDATED_EVENT = "ivLyrics:local-lyrics-updated";

// Earlier versions saved imported word timing as { word, time } parts, which
// the karaoke renderer cannot draw. Word times were relative to the word before.
function upgradeKaraokeRow(row) {
  if (!Array.isArray(row?.text)) return row;
  let time = row.startTime;
  const syllables = row.text.map(({ word, time: duration }) => {
    const startTime = time;
    time = Math.max(startTime, startTime + duration);
    return { text: String(word).replace(/<[\d:.]+>/g, ""), startTime, endTime: time };
  });
  if (syllables.length) syllables.at(-1).text = syllables.at(-1).text.trimEnd();
  const text = syllables.map((syllable) => syllable.text).join("").trim() || "♪";
  return { ...row, text, endTime: time, syllables };
}

function upgradeSavedLyrics(lyrics) {
  if (!Array.isArray(lyrics?.karaoke) || !lyrics.karaoke.some((row) => Array.isArray(row?.text))) return lyrics;
  return applyKaraokeGranularity({
    ...lyrics, karaoke: lyrics.karaoke.map(upgradeKaraokeRow), karaokeGranularity: null,
  });
}

export function createLocalLyricsStore({ readStorage, onReadError }) {
  function readAll() {
    try {
      const store = JSON.parse(readStorage().getItem(LOCAL_LYRICS_STORAGE_KEY) || "{}");
      return store && typeof store === "object" ? store : {};
    } catch (error) {
      onReadError?.(error);
      return {};
    }
  }

  function get(uri) {
    return uri ? upgradeSavedLyrics(readAll()[uri]) || null : null;
  }

  function write(uri, lyrics) {
    const store = readAll();
    store[uri] = lyrics;
    readStorage().setItem(LOCAL_LYRICS_STORAGE_KEY, JSON.stringify(store));
  }

  function remove(uri) {
    const store = readAll();
    delete store[uri];
    readStorage().setItem(LOCAL_LYRICS_STORAGE_KEY, JSON.stringify(store));
  }

  return { readAll, get, has: (uri) => !!get(uri), write, remove };
}
