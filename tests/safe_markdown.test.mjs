import assert from "node:assert/strict";
import { test } from "node:test";

import { createSafeMarkdownRenderer } from "../src/core/safeMarkdown.mjs";

const { renderSafeMarkdownToHTML } = createSafeMarkdownRenderer(() => "https://base.test/");
const render = (markdown, options) => renderSafeMarkdownToHTML(markdown, options);
const link = (url, html) => `<p><a href="${url}" target="_blank" rel="noopener noreferrer">${html}</a></p>`;

test("a linked badge shows its image inside the link", () => {
	const html = render("[![Build](https://img.test/b.svg)](https://ci.test/)");
	assert.match(html, /^<p><a href="https:\/\/ci\.test\/"[^>]*><img src="https:\/\/img\.test\/b\.svg" alt="Build"[^>]*><\/a><\/p>$/);
	assert.doesNotMatch(html, /[\uE000\uE001]/);
});

test("link labels keep their code and emphasis", () => {
	assert.equal(render("[`npm test`](https://a.test/)"), link("https://a.test/", "<code>npm test</code>"));
	assert.equal(render("[**bold** text](https://a.test/)"), link("https://a.test/", "<strong>bold</strong> text"));
	assert.equal(render("**[bold](https://a.test/)**").startsWith("<p><strong><a "), true);
});

test("links accept parentheses in the address and a title after it", () => {
	assert.equal(render("[Song](https://a.test/Song_(2020))"), link("https://a.test/Song_(2020)", "Song"));
	assert.equal(render('[Song](https://a.test/song "The song")'), link("https://a.test/song", "Song"));
	assert.match(render('![Cover](https://a.test/c.png "Cover art")'), /src="https:\/\/a\.test\/c\.png"/);
});

test("Markdown inside a code span stays as written", () => {
	assert.equal(render("`[a](https://a.test/)`"), "<p><code>[a](https://a.test/)</code></p>");
	assert.equal(render("`![a](https://a.test/a.png)`"), "<p><code>![a](https://a.test/a.png)</code></p>");
});

test("an empty table cell keeps the cells after it in their columns", () => {
	const html = render("| Name | Note | Size |\n| --- | --- | --- |\n| A | | 1 |", { allowTables: true });
	assert.match(html, /<tr><td>A<\/td><td><\/td><td>1<\/td><\/tr>/);
	assert.match(html, /<tr><th>Name<\/th><th>Note<\/th><th>Size<\/th><\/tr>/);
});

test("labels, image text and placeholder characters cannot add HTML", () => {
	assert.equal(render("[<b>x</b>](https://a.test/)"), link("https://a.test/", "&lt;b&gt;x&lt;/b&gt;"));
	assert.equal(render("[x](javascript:alert)"), "<p>x</p>");
	const image = render('![`" onerror="x`](https://a.test/a.png)');
	assert.match(image, /alt="`&quot; onerror=&quot;x`"/);
	assert.equal(render('![\uE0000\uE001](https://a.test/a.png) `" onerror="x`').includes('alt="0"'), true);
});
