import type { Mood } from "./emotions/model.ts";

/**
 * The "why would Noah talk now?" gate. Pure and deterministic given `rand`, so it can be tested.
 * Code decides whether the model is consulted at all: silence is the default, and the model is only
 * called when there is a concrete reason to speak.
 */

export interface GateInput {
	now: number;
	authorIsBot: boolean;
	channelAllowed: boolean;
	mentioned: boolean;
	repliedToNoah: boolean;
	/** Epoch ms of Noah's last message anywhere in the guild (0 = never). */
	lastSpokeAt: number;
	/** Epoch ms of Noah's last message in this channel (0 = never). */
	lastSpokeInChannelAt: number;
	/** How many times this user addressed Noah in the last minute. */
	userHitsLastMinute: number;
	liveliness: number;
	mood: Mood;
	/** Per-user bond, -1..1. */
	bond: number;
	/** True when the message matches something Noah can actually help with (a skill keyword). */
	hasSkillHint: boolean;
	/** Random number in [0,1). Injected for deterministic tests. */
	rand: number;
}

export type GateDecision =
	| { speak: false; reason: string }
	| { speak: true; mode: "direct" | "spontaneous"; reason: string };

const SECOND = 1000;
export const SPONTANEOUS_CHANNEL_COOLDOWN_MS = 120 * SECOND;
export const SPONTANEOUS_GLOBAL_COOLDOWN_MS = 45 * SECOND;
export const MAX_DIRECT_HITS_PER_MINUTE = 6;

export function decideToSpeak(i: GateInput): GateDecision {
	if (i.authorIsBot) return { speak: false, reason: "author is a bot" };
	if (!i.channelAllowed) return { speak: false, reason: "channel not allowed" };

	if (i.mentioned || i.repliedToNoah) {
		if (i.userHitsLastMinute >= MAX_DIRECT_HITS_PER_MINUTE) {
			return { speak: false, reason: "user is flooding Noah" };
		}
		return { speak: true, mode: "direct", reason: "someone addressed Noah" };
	}

	if (i.now - i.lastSpokeInChannelAt < SPONTANEOUS_CHANNEL_COOLDOWN_MS) {
		return { speak: false, reason: "spoke here recently" };
	}
	if (i.now - i.lastSpokeAt < SPONTANEOUS_GLOBAL_COOLDOWN_MS) {
		return { speak: false, reason: "spoke somewhere very recently" };
	}
	if (i.liveliness < 0.15 && !i.hasSkillHint) {
		return { speak: false, reason: "chat is quiet and nothing to help with" };
	}

	let p = 0.03 + 0.12 * i.liveliness;
	if (i.hasSkillHint) p += 0.15;
	if (i.bond > 0.3) p += 0.03;
	if (i.bond < -0.3) p -= 0.02;
	p *= 1 - i.mood.fatigue;
	p = Math.max(0, Math.min(0.6, p));

	if (i.rand < p) {
		return {
			speak: true,
			mode: "spontaneous",
			reason: i.hasSkillHint ? "can help with something being discussed" : "lively chat, feels like joining",
		};
	}
	return { speak: false, reason: "no good reason to speak" };
}
