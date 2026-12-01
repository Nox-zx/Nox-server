/**
 * Noah emotion engine. Pure logic, no I/O, so it is fully unit-testable.
 *
 * Six emotions live on a 0..1 scale and each one drifts back to a personal baseline over time
 * (exponential decay with its own half-life). Events ("appraisals") push them around. On top of the
 * mood there is a per-user bond (-1..1) that moves slowly. Everything the model says is shaped by
 * these numbers: how much banter is allowed, how patient Noah is, how long the replies are.
 */

export const EMOTIONS = [
	"joy",
	"irritation",
	"amusement",
	"boredom",
	"curiosity",
	"fatigue",
] as const;
export type Emotion = (typeof EMOTIONS)[number];

export interface Mood extends Record<Emotion, number> {
	/** Epoch ms of the last update (used for decay). */
	at: number;
}

export const BASELINE: Readonly<Record<Emotion, number>> = {
	joy: 0.35,
	irritation: 0.05,
	amusement: 0.2,
	boredom: 0.25,
	curiosity: 0.3,
	fatigue: 0.1,
};

const MIN = 60_000;
const HALF_LIFE_MS: Readonly<Record<Emotion, number>> = {
	joy: 20 * MIN,
	irritation: 40 * MIN,
	amusement: 10 * MIN,
	boredom: 30 * MIN,
	curiosity: 15 * MIN,
	fatigue: 25 * MIN,
};

export const APPRAISALS = [
	"praise",
	"thanks",
	"joke",
	"insult",
	"spam",
	"sad",
	"question",
	"neutral",
] as const;
export type Appraisal = (typeof APPRAISALS)[number];

const EFFECTS: Readonly<Record<Appraisal, Partial<Record<Emotion, number>>>> = {
	praise: { joy: 0.25, irritation: -0.05 },
	thanks: { joy: 0.12 },
	joke: { amusement: 0.3, joy: 0.1, boredom: -0.15 },
	insult: { irritation: 0.4, joy: -0.15, amusement: -0.1 },
	spam: { irritation: 0.2, boredom: 0.1, fatigue: 0.1 },
	sad: { curiosity: 0.1, amusement: -0.3, joy: -0.1 },
	question: { curiosity: 0.15, boredom: -0.1 },
	neutral: { boredom: 0.02 },
};

const BOND_EFFECTS: Readonly<Record<Appraisal, number>> = {
	praise: 0.06,
	thanks: 0.04,
	joke: 0.03,
	insult: -0.12,
	spam: -0.05,
	sad: 0.02,
	question: 0.01,
	neutral: 0,
};

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const clamp01 = (v: number): number => clamp(v, 0, 1);

export function freshMood(now: number): Mood {
	return { ...BASELINE, at: now };
}

/** Drift every emotion toward its baseline for the time elapsed since `mood.at`. */
export function decay(mood: Mood, now: number): Mood {
	const dt = Math.max(0, now - mood.at);
	const out: Mood = { ...mood, at: now };
	for (const e of EMOTIONS) {
		const base = BASELINE[e];
		out[e] = clamp01(base + (mood[e] - base) * 0.5 ** (dt / HALF_LIFE_MS[e]));
	}
	return out;
}

/** Apply one appraised event. `intensity` is 0..1 and scales every effect. */
export function applyAppraisal(mood: Mood, appraisal: Appraisal, intensity: number): Mood {
	const k = clamp01(intensity);
	const out: Mood = { ...mood };
	for (const [emotion, delta] of Object.entries(EFFECTS[appraisal]) as [Emotion, number][]) {
		out[emotion] = clamp01(out[emotion] + delta * k);
	}
	return out;
}

/** Talking costs energy: each message Noah sends makes him a bit more tired and less bored. */
export function noteSpoke(mood: Mood): Mood {
	return {
		...mood,
		fatigue: clamp01(mood.fatigue + 0.04),
		boredom: clamp01(mood.boredom - 0.05),
	};
}

export interface ActivitySample {
	at: number;
	authorId: string;
}

/** How alive the chat is right now, 0..1, from message rate and number of distinct people. */
export function liveliness(samples: ActivitySample[], now: number, windowMs = 5 * MIN): number {
	const recent = samples.filter((s) => now - s.at <= windowMs);
	if (recent.length === 0) return 0;
	const authors = new Set(recent.map((s) => s.authorId)).size;
	return clamp01(0.7 * Math.min(1, recent.length / 20) + 0.3 * Math.min(1, (authors - 1) / 3));
}

/** How much joking Noah allows himself: a lively chat and a good mood loosen him up. */
export function banterLevel(mood: Mood, live: number): number {
	return clamp01(0.45 * live + 0.3 * mood.amusement + 0.15 * mood.joy - 0.2 * mood.fatigue);
}

export interface Dominant {
	emotion: Emotion | "neutral";
	level: number;
}

/** The emotion that deviates most from its baseline (or "neutral" when nothing stands out). */
export function dominantEmotion(mood: Mood): Dominant {
	let best: Dominant = { emotion: "neutral", level: 0 };
	let bestDev = 0.15;
	for (const e of EMOTIONS) {
		const dev = mood[e] - BASELINE[e];
		if (dev > bestDev) {
			bestDev = dev;
			best = { emotion: e, level: mood[e] };
		}
	}
	return best;
}

const LABELS: Readonly<Record<Emotion, string>> = {
	joy: "contente",
	irritation: "irritado",
	amusement: "bem-disposto e com vontade de brincar",
	boredom: "aborrecido",
	curiosity: "curioso",
	fatigue: "cansado de falar",
};

function strength(level: number): string {
	if (level >= 0.75) return "muito";
	if (level >= 0.5) return "bastante";
	return "um pouco";
}

/** Portuguese description of the current mood, ready to drop into the system prompt. */
export function describeMood(mood: Mood): string {
	const dom = dominantEmotion(mood);
	if (dom.emotion === "neutral") return "Estás num estado neutro, normal.";
	const parts = [`Estás ${strength(dom.level)} ${LABELS[dom.emotion]}.`];
	for (const e of EMOTIONS) {
		if (e === dom.emotion) continue;
		if (mood[e] - BASELINE[e] > 0.25) parts.push(`Também estás ${LABELS[e]}.`);
	}
	return parts.join(" ");
}

export function describeBond(affinity: number): string {
	if (affinity >= 0.5) return "Gostas bastante desta pessoa e tens à vontade com ela.";
	if (affinity >= 0.2) return "Esta pessoa cai-te bem.";
	if (affinity <= -0.5) return "Esta pessoa já te chateou várias vezes, não tens paciência.";
	if (affinity <= -0.2) return "Esta pessoa já te irritou antes, ficas com o pé atrás.";
	return "Não tens opinião formada sobre esta pessoa.";
}

/** Move a user's bond after an appraised interaction. */
export function updateBond(affinity: number, appraisal: Appraisal, intensity: number): number {
	return clamp(affinity + BOND_EFFECTS[appraisal] * clamp01(intensity), -1, 1);
}

/** Bonds fade very slowly toward neutral (half-life 30 days). */
export function decayBond(affinity: number, elapsedMs: number): number {
	const days = Math.max(0, elapsedMs) / 86_400_000;
	return affinity * 0.5 ** (days / 30);
}
