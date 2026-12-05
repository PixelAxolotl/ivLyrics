import assert from "node:assert/strict";
import test from "node:test";
import { splitUnits, deriveSyllableParts, VERSION, readRecordLines } from "../src/lyrics/pronunciationSlotFormat.mjs";
import { parseFuriganaMapping } from "../src/lyrics/lyricTextMarkup.mjs";
import { repairCharacterPronunciationSlots } from "../src/providers/ai/characterPronunciationResult.mjs";
import { parseInlineReadingPairs, applyInlineReadingOverlays } from "../src/lyrics/furigana.mjs";
import { createSyncCreatorDraftRecords } from "../src/features/sync/syncCreatorDraftRecords.mjs";

test("bracket readings do not become sung units", () => {
	const units = splitUnits("切符[きりふ]の雨");
	assert.deepEqual(units.map((u) => u.text), ["切", "符", "の", "雨"]);
});

test("multi-kanji ruby is not evenly split per kanji", () => {
	const map = parseFuriganaMapping("<ruby>切符<rt>きりふ</rt></ruby>");
	assert.equal(map.get(0), "きりふ");
	assert.ok(map.get(1) === "" || map.get(1) === undefined, "second kanji must not carry a fabricated split");
});

test("base-only response for annotated text is retryable", () => {
	const text = "切符[きりふ]の雨";
	// Base sung chars: 切符の雨 (4). The visible reading kana need their
	// own slots, so a 4-slot answer cannot align and must retry.
	const repair = repairCharacterPronunciationSlots(text, ["a", "b", "c", "d"]);
	assert.ok(repair.needsRetry, "base-count answer omits visible kana slots");
});

test("full-length responses keep bracketed kana and clear only delimiters", () => {
	const text = "切符[きりふ]の雨";
	// 切符[きりふ]の雨 is 9 display chars; delimiters sit at indexes 2 and 6.
	const repair = repairCharacterPronunciationSlots(text, ["a", "b", "X", "Y", "Z", "W", "c", "の", "あめ"]);
	assert.equal(repair.needsRetry, undefined);
	assert.equal(repair.strategy, "clear-inline-delimiters");
	assert.deepEqual(repair.slots, ["a", "b", "", "Y", "Z", "W", "", "の", "あめ"]);
});

test("splitUnits offsets slice the original line", () => {
	const text = "切符[きりふ]の雨";
	for (const unit of splitUnits(text)) {
		assert.equal(text.slice(unit.start, unit.end), unit.text);
	}
});

test("timed syllables map to base text after strip", () => {
	const parts = deriveSyllableParts(["切符[きりふ]", "の雨"], ["き", "り", "の", "あめ"], () => {
		throw new Error("must not distribute single-syllable units");
	});
	assert.deepEqual(parts, ["きり", "のあめ"]);
});

test("unit-split change bumps the slot cache version", () => {
	assert.equal(VERSION, 2);
	assert.deepEqual(readRecordLines("ab", { slots: { v: 1, lines: [["a", "b"]] } }), [null]);
});

test("single-kanji annotation and standalone brackets", () => {
	assert.deepEqual(splitUnits("現[みらい]").map((u) => u.text), ["現"]);
	assert.equal(splitUnits("[verse]").map((u) => u.text).join(""), "[verse]");
});

test("inline readings parse with occurrence positions", () => {
	assert.deepEqual(parseInlineReadingPairs("切符と切符[きっぷ]"), [{ base: "切符", reading: "きっぷ", occurrence: 1 }]);
	assert.deepEqual(parseInlineReadingPairs("現[みらい]"), [{ base: "現", reading: "みらい", occurrence: 0 }]);
	assert.deepEqual(parseInlineReadingPairs("a [verse] b"), []);
});

test("author reading applies only to the annotated occurrence", () => {
	const kuromoji = "<ruby>切符<rt>きっぷ</rt></ruby>と<ruby>切符<rt>きっぷ</rt></ruby>";
	assert.equal(
		applyInlineReadingOverlays(kuromoji, [{ base: "切符", reading: "きりふ", occurrence: 1 }]),
		"<ruby>切符<rt>きっぷ</rt></ruby>と<ruby>切符<rt>きりふ</rt></ruby>",
	);
	assert.equal(
		applyInlineReadingOverlays("切符と切符", [{ base: "切符", reading: "きりふ", occurrence: 1 }]),
		"切符と<ruby>切符<rt>きりふ</rt></ruby>",
	);
});

test("annotation does not leak into adjacent word-unit text", () => {
	const text = "word[note]s rest";
	const units = splitUnits(text);
	assert.deepEqual(units.map((unit) => unit.text), ["word", "s", "rest"]);
	for (const unit of units) {
		assert.ok(!unit.text.includes("["), "no bracket text inside a unit");
		assert.equal(text.slice(unit.start, unit.end), unit.text);
	}
});

test("old character-pronunciation cache records are rejected", () => {
	const records = createSyncCreatorDraftRecords({ getStructuredClone: () => undefined, getCodec: () => undefined });
	assert.equal(records.CHARACTER_PRONUNCIATION_CACHE_VERSION, 5);
	const fields = { trackKey: "track", lyricsFingerprint: "fp", sourceLang: "ja", targetLang: "en" };
	const current = records.normalizeCharacterPronunciationRecord({
		...fields,
		cacheVersion: 5,
		cacheKey: records.createCharacterPronunciationCacheKey(fields),
		createdAt: 1,
		updatedAt: 2,
		result: { lines: [{ chars: [{ reading: "き" }] }] },
	});
	assert.ok(current, "current-version record stays valid");
	assert.equal(records.normalizeCharacterPronunciationRecord({ ...current, cacheVersion: 4 }), null);
});

test("bracketed kana keep pronunciation; only delimiters are cleared", () => {
	const text = "現[みらい]に";
	const chars = Array.from(text);
	assert.equal(chars[6], "に");
	const repair = repairCharacterPronunciationSlots(text, ["GEN", "X", "MI", "RA", "I", "Y", "NI"]);
	assert.equal(repair.needsRetry, undefined);
	assert.deepEqual(repair.slots, ["GEN", "", "MI", "RA", "I", "", "NI"]);
	assert.equal(repair.slots[6], "NI");
});

test("multi-kana annotation keeps each kana slot and preserves trailing char", () => {
	const text = "切符[きりふ]が";
	const chars = Array.from(text);
	assert.equal(chars[7], "が");
	const repair = repairCharacterPronunciationSlots(text, ["a", "b", "X", "KI", "RI", "FU", "Y", "ga"]);
	assert.equal(repair.needsRetry, undefined);
	assert.deepEqual(repair.slots, ["a", "b", "", "KI", "RI", "FU", "", "ga"]);
});

test("base-only response for an annotated line is retryable", () => {
	const repair = repairCharacterPronunciationSlots("現[みらい]に", ["a", "b"]);
	assert.ok(repair.needsRetry, "no slots for visible annotation kana must retry");
	const repair2 = repairCharacterPronunciationSlots("切符[きりふ]が", ["a", "b", "c"]);
	assert.ok(repair2.needsRetry, "base-count answer omits visible kana slots");
});

test("unannotated text and standalone brackets keep existing behavior", () => {
	const plain = repairCharacterPronunciationSlots("あいう", ["a", "i", "u"]);
	assert.equal(plain.needsRetry, undefined);
	assert.deepEqual(plain.slots, ["a", "i", "u"]);
	const verse = "[verse]";
	const standalone = repairCharacterPronunciationSlots(verse, Array.from(verse).map((_, i) => `s${i}`));
	assert.equal(standalone.needsRetry, undefined);
	assert.deepEqual(standalone.slots, Array.from(verse).map((_, i) => `s${i}`));
});
