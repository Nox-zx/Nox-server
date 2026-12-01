import assert from "node:assert/strict";
import { test } from "node:test";
import {
	applyAppraisal,
	BASELINE,
	banterLevel,
	decay,
	decayBond,
	describeMood,
	dominantEmotion,
	freshMood,
	liveliness,
	noteSpoke,
	updateBond,
} from "./model.ts";

test("insults raise irritation and an hour of quiet cools it down", () => {
	const m0 = freshMood(0);
	const angry = applyAppraisal(m0, "insult", 1);
	assert.ok(angry.irritation > 0.4);
	assert.equal(dominantEmotion(angry).emotion, "irritation");
	const later = decay(angry, 3 * 60 * 60_000);
	assert.ok(later.irritation < 0.1, `irritation was ${later.irritation}`);
	assert.ok(Math.abs(later.irritation - BASELINE.irritation) < 0.05);
});

test("a joke in a lively chat loosens Noah up more than in a dead chat", () => {
	const m = applyAppraisal(freshMood(0), "joke", 1);
	assert.ok(banterLevel(m, 0.9) > banterLevel(m, 0));
	assert.ok(banterLevel(m, 0.9) > banterLevel(freshMood(0), 0.9));
});

test("sad messages kill the mood for jokes", () => {
	const base = freshMood(0);
	const sad = applyAppraisal(base, "sad", 1);
	assert.ok(sad.amusement < base.amusement);
});

test("talking makes Noah tired", () => {
	let m = freshMood(0);
	for (let i = 0; i < 10; i++) m = noteSpoke(m);
	assert.ok(m.fatigue > 0.4);
});

test("liveliness grows with message rate and distinct authors", () => {
	const now = 10 * 60_000;
	const quiet = [{ at: now - 60_000, authorId: "a" }];
	const busy = Array.from({ length: 25 }, (_, i) => ({ at: now - i * 5000, authorId: `u${i % 4}` }));
	assert.equal(liveliness([], now), 0);
	assert.ok(liveliness(busy, now) > liveliness(quiet, now));
	assert.ok(liveliness(busy, now) <= 1);
	assert.equal(liveliness([{ at: 0, authorId: "a" }], now), 0); // outside the window
});

test("values always stay within 0..1", () => {
	let m = freshMood(0);
	for (let i = 0; i < 20; i++) m = applyAppraisal(m, "insult", 1);
	for (const v of [m.joy, m.irritation, m.amusement, m.boredom, m.curiosity, m.fatigue]) {
		assert.ok(v >= 0 && v <= 1);
	}
});

test("bond moves by appraisal, stays in range and fades slowly", () => {
	let b = 0;
	for (let i = 0; i < 30; i++) b = updateBond(b, "insult", 1);
	assert.equal(b, -1);
	assert.ok(updateBond(0, "praise", 1) > 0);
	assert.ok(Math.abs(decayBond(0.8, 30 * 86_400_000) - 0.4) < 1e-9);
});

test("describeMood is Portuguese and mentions the dominant feeling", () => {
	assert.match(describeMood(applyAppraisal(freshMood(0), "insult", 1)), /irritado/);
	assert.match(describeMood(freshMood(0)), /neutro/);
});
