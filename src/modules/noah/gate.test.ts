import assert from "node:assert/strict";
import { test } from "node:test";
import { freshMood } from "./emotions/model.ts";
import { decideToSpeak, type GateInput } from "./gate.ts";

const base: GateInput = {
	now: 1_000_000,
	authorIsBot: false,
	channelAllowed: true,
	mentioned: false,
	repliedToNoah: false,
	lastSpokeAt: 0,
	lastSpokeInChannelAt: 0,
	userHitsLastMinute: 0,
	liveliness: 0.5,
	mood: freshMood(0),
	bond: 0,
	hasSkillHint: false,
	rand: 0,
};

test("never answers bots or disallowed channels", () => {
	assert.equal(decideToSpeak({ ...base, authorIsBot: true, mentioned: true }).speak, false);
	assert.equal(decideToSpeak({ ...base, channelAllowed: false, mentioned: true }).speak, false);
});

test("always answers when addressed, unless the user is flooding", () => {
	const d = decideToSpeak({ ...base, mentioned: true, rand: 0.99 });
	assert.deepEqual([d.speak, d.speak && d.mode], [true, "direct"]);
	assert.equal(decideToSpeak({ ...base, repliedToNoah: true }).speak, true);
	assert.equal(decideToSpeak({ ...base, mentioned: true, userHitsLastMinute: 6 }).speak, false);
});

test("stays quiet in a dead chat with nothing to help with", () => {
	assert.equal(decideToSpeak({ ...base, liveliness: 0.05, rand: 0 }).speak, false);
});

test("spontaneous speech respects cooldowns", () => {
	assert.equal(decideToSpeak({ ...base, lastSpokeInChannelAt: base.now - 10_000 }).speak, false);
	assert.equal(decideToSpeak({ ...base, lastSpokeAt: base.now - 10_000 }).speak, false);
});

test("spontaneous speech is rare and needs luck, but a skill hint raises the odds", () => {
	assert.equal(decideToSpeak({ ...base, rand: 0.9 }).speak, false);
	assert.equal(decideToSpeak({ ...base, rand: 0.05 }).speak, true);
	assert.equal(decideToSpeak({ ...base, hasSkillHint: true, liveliness: 0.05, rand: 0.1 }).speak, true);
});

test("a tired Noah talks less", () => {
	const tired = { ...base.mood, fatigue: 1 };
	assert.equal(decideToSpeak({ ...base, mood: tired, rand: 0 }).speak, false);
});
