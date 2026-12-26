import assert from "node:assert/strict";
import { test } from "node:test";

import { createSafeMarkdownRenderer } from "../src/core/safeMarkdown.mjs";

const { renderSafeMarkdownToHTML } = createSafeMarkdownRenderer(() => "https://base.test/");
const render = (markdown) => renderSafeMarkdownToHTML(markdown).replace(/ style="[^"]*"/g, "");

test("a quote indented under a numbered step is a quote and the numbers go on", () => {
	assert.equal(
		render("1. First\n   > A **note**\n2. Second\n3. Third"),
		'<ol><li>First</li></ol><blockquote>A <strong>note</strong></blockquote><ol start="2"><li>Second</li><li>Third</li></ol>'
	);
});

test("numbered steps with blank lines between them keep their numbers", () => {
	assert.equal(
		render("1. First\n\n2. Second"),
		'<ol><li>First</li></ol><ol start="2"><li>Second</li></ol>'
	);
});

test("a quote line without text does not show its marker", () => {
	assert.equal(render("> One\n>\n> Two"), "<blockquote>One</blockquote><blockquote>Two</blockquote>");
});

test("lists that start at one and plain quotes are unchanged", () => {
	assert.equal(render("1. First\n2. Second"), "<ol><li>First</li><li>Second</li></ol>");
	assert.equal(render("- First\n- Second"), "<ul><li>First</li><li>Second</li></ul>");
	assert.equal(render("> Note"), "<blockquote>Note</blockquote>");
	assert.equal(render("a > b"), "<p>a &gt; b</p>");
});
