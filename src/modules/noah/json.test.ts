import assert from "node:assert/strict";
import { test } from "node:test";
import { extractJson } from "./json.ts";

test("extractJson tolerates code fences and surrounding text", () => {
	assert.deepEqual(extractJson('```json\n{"say":"oi"}\n```'), { say: "oi" });
	assert.deepEqual(extractJson('claro: {"say":null} pronto'), { say: null });
	assert.equal(extractJson("sem json"), null);
	assert.equal(extractJson("{partido"), null);
});
