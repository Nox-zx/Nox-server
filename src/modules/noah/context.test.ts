import assert from "node:assert/strict";
import { test } from "node:test";
import { type ChatLine, filterContext, formatContext } from "./context.ts";

const line = (authorId: string, content: string, at = 0): ChatLine => ({
	authorId,
	authorName: authorId,
	content,
	isBot: false,
	at,
});

test("drops empty, link-only and repeated lines", () => {
	const out = filterContext([
		line("a", "   "),
		line("a", "https://example.com/x"),
		line("a", "olá"),
		line("a", "Olá"),
		line("b", "olá"),
	]);
	assert.deepEqual(
		out.map((l) => `${l.authorId}:${l.content}`),
		["a:olá", "b:olá"],
	);
});

test("keeps only the most recent window, in order", () => {
	const lines = Array.from({ length: 40 }, (_, i) => line("a", `msg ${i}`));
	const out = filterContext(lines, 15);
	assert.equal(out.length, 15);
	assert.equal(out[0]?.content, "msg 25");
	assert.equal(out.at(-1)?.content, "msg 39");
});

test("truncates very long lines and formats for the prompt", () => {
	const out = filterContext([line("a", "x".repeat(1000))]);
	assert.equal(out[0]?.content.length, 400);
	assert.equal(formatContext([{ ...line("a", "oi"), isBot: true }]), "a [bot]: oi");
});
