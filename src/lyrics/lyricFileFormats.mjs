const CLEAN_HTML_RT_REGEX = /<rt[^>]*>.*?<\/rt>/gi;
const CLEAN_HTML_RUBY_REGEX = /<\/?ruby[^>]*>/gi;
const CLEAN_HTML_TAG_REGEX = /<[^>]+>/g;

export function formatTime(timestamp) {
  if (Number.isNaN(timestamp)) return timestamp.toString();
  let minutes = Math.trunc(timestamp / 60000);
  let seconds = ((timestamp - minutes * 60000) / 1000).toFixed(2);

  if (minutes < 10) minutes = `0${minutes}`;
  if (seconds < 10) seconds = `0${seconds}`;

  return `${minutes}:${seconds}`;
}
export function formatTextWithTimestamps(text, startTime = 0) {
  if (text.props?.children) {
    return text.props.children
      .map((child) => {
        if (typeof child === "string") {
          return child;
        }
        if (child.props?.children) {
          return child.props?.children[0];
        }
      })
      .join("");
  }
  if (Array.isArray(text)) {
    let wordTime = startTime;
    return text
      .map((word) => {
        wordTime += word.time;
        return `${word.word}<${formatTime(wordTime)}>`;
      })
      .join("");
  }
  return text;
}

/**
 * 해당 줄의 활성화된 항목들만 복사하기 위한 텍스트 생성
 * @param {string|object} mainText - 메인 텍스트 (후리가나 HTML 포함 가능, 또는 객체)
 * @param {string} subText - 발음 (로마지 등)
 * @param {string} subText2 - 번역
 * @param {string} originalText - 원문 가사 (원본)
 * @returns {string} 복사할 텍스트
 */
export function formatLyricLineToCopy(mainText, subText, subText2, originalText) {
  const lines = [];

  // HTML 태그 제거 헬퍼
  const cleanHtml = (text) => {
    if (!text || typeof text !== "string") return "";
    if (!text.includes("<")) return text.trim();
    return text
      .replace(CLEAN_HTML_RT_REGEX, "") // rt 태그 제거
      .replace(CLEAN_HTML_RUBY_REGEX, "") // ruby 태그 제거
      .replace(CLEAN_HTML_TAG_REGEX, "") // 기타 HTML 태그 제거
      .trim();
  };

  // 원문 처리 - originalText가 있으면 우선 사용, 없으면 mainText 사용
  let originalClean = "";
  if (originalText && typeof originalText === "string") {
    originalClean = cleanHtml(originalText);
  } else if (mainText && typeof mainText === "string") {
    originalClean = cleanHtml(mainText);
  } else if (mainText && typeof mainText === "object" && mainText.text) {
    // 카라오케 모드에서 line 객체인 경우
    originalClean = cleanHtml(mainText.text);
  }

  if (originalClean) {
    lines.push(originalClean);
  }

  // subText 처리 (발음)
  const subClean = cleanHtml(subText);
  if (subClean) {
    lines.push(subClean);
  }

  // subText2 처리 (번역)
  const sub2Clean = cleanHtml(subText2);
  if (sub2Clean) {
    lines.push(sub2Clean);
  }

  return lines.join("\n");
}

export function convertParsedToLRC(lyrics, isBelow) {
  let original = "";
  let conver = "";

  if (isBelow) {
    for (const line of lyrics) {
      if (line) {
        const startTime = line.startTime || 0;
        original += `[${formatTime(
          startTime
        )}]${formatTextWithTimestamps(
          line.originalText || "",
          startTime
        )}\n`;
        conver += `[${formatTime(
          startTime
        )}]${formatTextWithTimestamps(line.text || "", startTime)}\n`;
      }
    }
  } else {
    for (const line of lyrics) {
      if (line) {
        const startTime = line.startTime || 0;
        original += `[${formatTime(
          startTime
        )}]${formatTextWithTimestamps(line.text || "", startTime)}\n`;
      }
    }
  }

  return {
    original,
    conver,
  };
}
export function convertParsedToUnsynced(lyrics, isBelow) {
  let original = "";
  let conver = "";

  if (isBelow) {
    for (const line of lyrics) {
      if (typeof line.originalText === "object") {
        original += `${line.originalText?.props?.children?.[0]}\n`;
      } else {
        original += `${line.originalText}\n`;
      }

      if (typeof line.text === "object") {
        conver += `${line.text?.props?.children?.[0]}\n`;
      } else {
        conver += `${line.text}\n`;
      }
    }
  } else {
    for (const line of lyrics) {
      if (typeof line.text === "object") {
        original += `${line.text?.props?.children?.[0]}\n`;
      } else {
        original += `${line.text}\n`;
      }
    }
  }

  return {
    original,
    conver,
  };
}
const LRC_LINE_START = /^(?:\s*\[\d+:\d{1,2}(?:[.:,]\d+)?\])+/;
const LRC_WORD_TIME = /<(\d+:\d{1,2}(?:[.:,]\d+)?)>/;
const LRC_OPEN_END_FALLBACK_MS = 5000;

function parseLrcTime(timestamp) {
  const [minutes, seconds, fraction = "0"] = timestamp.split(/[.:,]/);
  return Math.round(Number(minutes) * 60000 + (Number(seconds) + Number(`0.${fraction}`)) * 1000);
}

function readLrcOffset(lyrics) {
  return Number(lyrics.match(/^\s*\[offset:\s*([+-]?\d+)\s*\]/im)?.[1]) || 0;
}

// Word times can sit before each word or after it. In both layouts, the text
// between two times is sung between them. The last text can have no end time.
function readLrcWords(content, lineStart) {
  const words = [];
  let start = lineStart;
  content.split(LRC_WORD_TIME).forEach((part, index) => {
    if (index % 2) {
      const time = Math.max(start, parseLrcTime(part));
      const last = words.at(-1);
      if (last && last.endTime === null) last.endTime = time;
      start = time;
      return;
    }
    const last = words.at(-1);
    const text = part.trimStart();
    if (last) last.text += part.slice(0, part.length - text.length);
    if (text) words.push({ text, startTime: start, endTime: null });
  });
  if (words.length) words.at(-1).text = words.at(-1).text.trimEnd();
  return words;
}

function readLrcRows(line, offset) {
  const lineStart = line.match(LRC_LINE_START)?.[0] || "";
  const content = line.slice(lineStart.length).trim();
  const text = content.split(LRC_WORD_TIME).filter((_part, index) => index % 2 === 0).join("").trim();
  const row = { text: text || "♪", timestampOnly: !content };
  const times = lineStart.match(/[\d.:,]+/g)?.map(parseLrcTime);
  if (!times) return [{ ...row, startTime: null }];

  const words = LRC_WORD_TIME.test(content) ? readLrcWords(content, times[0]) : [];
  // One line can carry several timestamps when it is repeated in the song.
  return times.map((time) => {
    const shift = (value) => value === null ? null : Math.max(0, value + time - times[0] - offset);
    return {
      ...row,
      startTime: shift(times[0]),
      words: words.map((word) => ({ ...word, startTime: shift(word.startTime), endTime: shift(word.endTime) })),
    };
  });
}

function sortLrcRows(rows) {
  let position = -1;
  return rows
    .map((row) => {
      // Text without a timestamp stays below the line it follows in the file.
      if (row.startTime !== null) position = row.startTime;
      return { row, position };
    })
    .sort((left, right) => left.position - right.position)
    .map(({ row }) => row);
}

function createKaraokeRow({ text, startTime, words }, nextStart, trackDuration) {
  const syllables = words.length ? words : [{ text, startTime, endTime: null }];
  const last = syllables.at(-1);
  const openEnd = [nextStart, trackDuration].find((time) => time > last.startTime)
    ?? last.startTime + LRC_OPEN_END_FALLBACK_MS;
  const timed = syllables.map((syllable) => ({ ...syllable, endTime: syllable.endTime ?? openEnd }));
  return { text, startTime, endTime: timed.at(-1).endTime, syllables: timed };
}

export function parseLocalLyrics(lyrics, readTrackDurationMs) {
  const offset = readLrcOffset(lyrics);
  // Preprocess lyrics by removing [tags] and empty lines
  const rows = sortLrcRows(lyrics
    .replace(/^\uFEFF/, "")
    .replaceAll(/\[[a-zA-Z]+:.+\]/g, "")
    .split("\n")
    .filter((line) => line.trim())
    .flatMap((line) => readLrcRows(line, offset)));

  const unsynced = rows.map(({ text }) => ({ text }));
  const timed = rows.filter((row) => row.startTime !== null);
  if (!timed.length) return { synced: null, unsynced, karaoke: null };

  const timestampOnlyIndexes = (items) => items.flatMap((row, index) => row.timestampOnly ? [index] : []);
  const isKaraoke = timed.some(({ words }) => words.length);
  const trackDuration = isKaraoke ? readTrackDurationMs() : null;
  return {
    synced: timed.map(({ text, startTime }) => ({ text, startTime })),
    unsynced,
    karaoke: isKaraoke
      ? timed.map((row, index) => createKaraokeRow(row, timed[index + 1]?.startTime, trackDuration))
      : null,
    // Keep provenance separate from the displayed note. A literal ♪ and a
    // timestamp with no lyric look identical once the LRC has been parsed.
    localLrcTimestampOnly: { synced: timestampOnlyIndexes(timed), unsynced: timestampOnlyIndexes(rows) },
  };
}
