import assert from "node:assert/strict";
import { test } from "node:test";

import { createKaraokeLineTiming } from "../src/lyrics/karaokeLineTiming.mjs";
import { createLocalLyricsStore, LOCAL_LYRICS_STORAGE_KEY } from "../src/lyrics/localLyricsStore.mjs";
import { parseLocalLyrics } from "../src/lyrics/lyricFileFormats.mjs";

const TRACK_DURATION = 60000;
const parse = (text, duration = TRACK_DURATION) => parseLocalLyrics(text, () => duration);
const { buildKaraokeTimedChars } = createKaraokeLineTiming({
	splitKaraokeGraphemes: text => [...text],
	coalesceKaraokeTimedGraphemes: chars => chars,
	getLocale: () => "en",
});
const renderedText = line => buildKaraokeTimedChars(line).map(({ char }) => char).join("");
const units = line => line.syllables.map(({ text, startTime, endTime }) => [text, startTime, endTime]);

test("word-timed files give the karaoke renderer text and timing for every word", () => {
	const before = parse("[00:12.00]<00:12.00>Hello <00:12.50>big <00:13.00>world<00:14.00>");
	const after = parse("[00:12.00] Hello <00:12.50>big <00:13.00>world<00:14.00>");
	for (const { karaoke, synced } of [before, after]) {
		assert.equal(renderedText(karaoke[0]), "Hello big world");
		assert.deepEqual(units(karaoke[0]), [["Hello ", 12000, 12500], ["big ", 12500, 13000], ["world", 13000, 14000]]);
		assert.deepEqual([karaoke[0].startTime, karaoke[0].endTime], [12000, 14000]);
		assert.equal(synced[0].text, "Hello big world");
	}
});

test("words without spaces and phrases with several words keep their text", () => {
	const { karaoke } = parse("[00:12.00]君<00:12.50>が<00:13.00>好き<00:14.00>\n[00:15.00]Hello there<00:16.00> friend");
	assert.deepEqual(units(karaoke[0]), [["君", 12000, 12500], ["が", 12500, 13000], ["好き", 13000, 14000]]);
	assert.deepEqual(units(karaoke[1]), [["Hello there ", 15000, 16000], ["friend", 16000, TRACK_DURATION]]);
});

test("an untagged last word ends when the next line starts", () => {
	const { karaoke } = parse("[00:01.00]<00:01.00>One <00:02.00>two\n[00:04.00]<00:04.00>three<00:05.00>");
	assert.deepEqual(units(karaoke[0]).at(-1), ["two", 2000, 4000]);
});

test("an unknown track length still gives the last word a finite end", () => {
	const { karaoke } = parse("[00:01.00]<00:01.00>One <00:02.00>two", Number.NaN);
	assert.ok(karaoke[0].endTime > 2000 && Number.isFinite(karaoke[0].endTime));
});

test("word timing survives intro notes, line-timed rows and untimed rows", () => {
	const { karaoke, synced, unsynced } = parse(
		"Song title\n[00:00.50]♪\n[00:01.00]<00:01.00>One <00:02.00>two<00:03.00>\n(clap)\n[00:04.00]Whole line",
	);
	assert.deepEqual(karaoke.map(renderedText), ["♪", "One two", "Whole line"]);
	assert.deepEqual(units(karaoke[2]), [["Whole line", 4000, TRACK_DURATION]]);
	assert.deepEqual(synced.map(({ startTime }) => startTime), [500, 1000, 4000]);
	assert.deepEqual(unsynced.map(({ text }) => text), ["Song title", "♪", "One two", "(clap)", "Whole line"]);
});

test("a line with several timestamps is shown at each of them", () => {
	const { karaoke, synced, unsynced } = parse("[00:10.00][00:30.00]Chorus\n[00:20.00]Verse");
	assert.deepEqual(synced, [
		{ text: "Chorus", startTime: 10000 },
		{ text: "Verse", startTime: 20000 },
		{ text: "Chorus", startTime: 30000 },
	]);
	assert.deepEqual(unsynced.map(({ text }) => text), ["Chorus", "Verse", "Chorus"]);
	assert.equal(karaoke, null);
});

test("a repeated word-timed line moves its words with it", () => {
	const { karaoke } = parse("[00:10.00][00:30.00]<00:10.00>La <00:11.00>la<00:12.00>");
	assert.deepEqual(units(karaoke[1]), [["La ", 30000, 31000], ["la", 31000, 32000]]);
});

test("the offset tag shifts lines and words, and a positive value shows them earlier", () => {
	const { karaoke, synced } = parse("[ar:Artist]\n[offset:+500]\n[00:10.00]<00:10.00>Hi<00:11.00>\n[00:00.20]Start");
	assert.deepEqual(synced.map(({ startTime }) => startTime), [0, 9500]);
	assert.deepEqual(units(karaoke[1]), [["Hi", 9500, 10500]]);
	assert.equal(parse("[offset:-500]\n[00:10.00]Hi").synced[0].startTime, 10500);
});

test("empty timestamps stay marked after the rows are put in time order", () => {
	const { synced, unsynced, localLrcTimestampOnly } = parse("Title\n[00:05.00]\n[00:01.00]One\n[00:09.00]♪");
	assert.deepEqual(synced.map(({ text }) => text), ["One", "♪", "♪"]);
	assert.deepEqual(unsynced.map(({ text }) => text), ["Title", "One", "♪", "♪"]);
	assert.deepEqual(localLrcTimestampOnly, { synced: [1], unsynced: [2] });
});

test("plain text files stay unsynced", () => {
	const { synced, karaoke, unsynced } = parse("First line\r\n\r\nMeet me at [12:30]\r\n");
	assert.equal(synced, null);
	assert.equal(karaoke, null);
	assert.deepEqual(unsynced, [{ text: "First line" }, { text: "Meet me at [12:30]" }]);
});

test("word-timed lyrics saved by earlier versions become visible when they are read", () => {
	const saved = {
		"spotify:local:old": {
			karaoke: [
				{ text: [{ word: "Hello ", time: 500 }, { word: "<00:10.50>big ", time: 1500 }], startTime: 10000 },
				{ text: [], startTime: 13000 },
			],
			synced: [{ text: "Hello big", startTime: 10000 }],
		},
		"spotify:local:new": { karaoke: parse("[00:01.00]Hi<00:02.00>").karaoke },
	};
	const store = createLocalLyricsStore({
		readStorage: () => ({ getItem: key => key === LOCAL_LYRICS_STORAGE_KEY ? JSON.stringify(saved) : null }),
	});
	const { karaoke, synced } = store.get("spotify:local:old");
	assert.deepEqual(karaoke.map(renderedText), ["Hello big", "♪"]);
	assert.deepEqual(units(karaoke[0]), [["Hello ", 10000, 10500], ["big", 10500, 12000]]);
	assert.equal(karaoke[0].karaokeGranularity, "word");
	assert.deepEqual(synced, saved["spotify:local:old"].synced);
	assert.deepEqual(store.get("spotify:local:new"), saved["spotify:local:new"]);
});
