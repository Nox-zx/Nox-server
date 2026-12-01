import assert from "node:assert/strict";
import { test } from "node:test";
import { freshMood } from "./emotions/model.ts";
import { getSkill, hasSkillHint, resolveExecution, safeCalc } from "./skills.ts";

test("safeCalc handles precedence, parentheses and powers", () => {
	assert.equal(safeCalc("2+3*4"), 14);
	assert.equal(safeCalc("(2+3)*4"), 20);
	assert.equal(safeCalc("2^3^2"), 512);
	assert.equal(safeCalc("-5+2"), -3);
	assert.equal(safeCalc("10/4"), 2.5);
	assert.equal(safeCalc("7,5 x 2"), 15);
});

test("safeCalc rejects anything that is not plain maths", () => {
	assert.equal(safeCalc("process.exit()"), null);
	assert.equal(safeCalc("2+"), null);
	assert.equal(safeCalc("1/0"), null);
	assert.equal(safeCalc("9^9999"), null);
	assert.equal(safeCalc(""), null);
	assert.equal(safeCalc("1".repeat(200)), null);
});

test("resolveExecution: safe skills run automatically only when allowed and Noah is calm", () => {
	const calc = getSkill("calc");
	assert.ok(calc);
	const mood = freshMood(0);
	assert.equal(resolveExecution(calc, { autoExecEnabled: true, isStaff: false, mood }), "auto");
	assert.equal(resolveExecution(calc, { autoExecEnabled: false, isStaff: false, mood }), "button");
	assert.equal(
		resolveExecution(calc, { autoExecEnabled: true, isStaff: false, mood: { ...mood, irritation: 0.9 } }),
		"button",
	);
});

test("resolveExecution: staff and confirm tiers never auto-run", () => {
	const mood = freshMood(0);
	const staff = { id: "x", description: "", risk: "staff" as const, argsExample: "", keywords: [] };
	const confirm = { ...staff, risk: "confirm" as const };
	assert.equal(resolveExecution(staff, { autoExecEnabled: true, isStaff: false, mood }), "refuse");
	assert.equal(resolveExecution(staff, { autoExecEnabled: true, isStaff: true, mood }), "button");
	assert.equal(resolveExecution(confirm, { autoExecEnabled: true, isStaff: false, mood }), "button");
});

test("hasSkillHint spots things Noah can help with", () => {
	assert.equal(hasSkillHint("quanto é 12 vezes 7?"), true);
	assert.equal(hasSkillHint("bom dia pessoal"), false);
});
