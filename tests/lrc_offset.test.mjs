import assert from "node:assert/strict";
import { test } from "node:test";

import { parseLrcLyrics } from "../src/providers/lyrics/lyricsTextParsers.mjs";

const startTimes = (offset) => parseLrcLyrics(`[offset:${offset}]\n[00:00.20]First\n[00:10.00]Second`)
	.synced.map(({ startTime }) => startTime);

test("a positive LRC offset shows lyrics earlier and a negative one shows them later", () => {
	assert.deepEqual(startTimes("+500"), [0, 9500]);
	assert.deepEqual(startTimes("500"), [0, 9500]);
	assert.deepEqual(startTimes("-500"), [700, 10500]);
	assert.deepEqual(startTimes("0"), [200, 10000]);
});
