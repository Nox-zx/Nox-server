import { getPrisma } from "@/services/database.ts";
import { getLogger } from "@/services/logger.ts";
import { BASELINE, decay, decayBond, EMOTIONS, freshMood, type Mood } from "./emotions/model.ts";

const log = getLogger("noah:store");

// ── Mood (one per guild, cached in memory, persisted on change) ──────────────

const moodCache = new Map<string, Mood>();

function parseMood(data: unknown, now: number): Mood {
	const raw = (data ?? {}) as Record<string, unknown>;
	const mood = freshMood(now);
	for (const e of EMOTIONS) {
		const v = raw[e];
		mood[e] = typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : BASELINE[e];
	}
	mood.at = typeof raw.at === "number" ? raw.at : now;
	return mood;
}

/** Current mood for a guild, already decayed to `now`. */
export async function getMood(guildId: string, now = Date.now()): Promise<Mood> {
	let mood = moodCache.get(guildId);
	if (!mood) {
		try {
			const row = await getPrisma().noahMood.findUnique({ where: { guildId } });
			mood = row ? parseMood(row.data, now) : freshMood(now);
		} catch (err) {
			log.error({ err }, "failed to load mood");
			mood = freshMood(now);
		}
	}
	const current = decay(mood, now);
	moodCache.set(guildId, current);
	return current;
}

export async function saveMood(guildId: string, mood: Mood): Promise<void> {
	moodCache.set(guildId, mood);
	try {
		await getPrisma().noahMood.upsert({
			where: { guildId },
			create: { guildId, data: { ...mood } },
			update: { data: { ...mood } },
		});
	} catch (err) {
		log.error({ err }, "failed to save mood");
	}
}

// ── Bonds ────────────────────────────────────────────────────────────────────

export async function getBond(guildId: string, userId: string, now = Date.now()): Promise<number> {
	try {
		const row = await getPrisma().noahBond.findUnique({
			where: { guildId_userId: { guildId, userId } },
		});
		return row ? decayBond(row.affinity, now - row.updatedAt.getTime()) : 0;
	} catch (err) {
		log.error({ err }, "failed to load bond");
		return 0;
	}
}

export async function saveBond(guildId: string, userId: string, affinity: number): Promise<void> {
	try {
		await getPrisma().noahBond.upsert({
			where: { guildId_userId: { guildId, userId } },
			create: { guildId, userId, affinity, interactions: 1 },
			update: { affinity, interactions: { increment: 1 } },
		});
	} catch (err) {
		log.error({ err }, "failed to save bond");
	}
}

// ── Memories ─────────────────────────────────────────────────────────────────

export type MemoryKind = "idea" | "fact" | "episode" | "social";

export async function addMemory(input: {
	guildId: string;
	kind: MemoryKind;
	content: string;
	importance: number;
	userId?: string;
	expiresAt?: Date;
}): Promise<void> {
	try {
		await getPrisma().noahMemory.create({
			data: {
				guildId: input.guildId,
				kind: input.kind,
				content: input.content.slice(0, 500),
				importance: Math.min(5, Math.max(1, Math.round(input.importance))),
				userId: input.userId ?? null,
				expiresAt: input.expiresAt ?? null,
			},
		});
	} catch (err) {
		log.error({ err }, "failed to add memory");
	}
}

/** The few memories worth putting in front of the model: about this person or the server. */
export async function relevantMemories(guildId: string, userId: string, limit = 6): Promise<string[]> {
	try {
		const now = new Date();
		const rows = await getPrisma().noahMemory.findMany({
			where: {
				guildId,
				OR: [{ userId: null }, { userId }],
				AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }],
			},
			orderBy: [{ importance: "desc" }, { createdAt: "desc" }],
			take: limit,
		});
		return rows.map((r) => `[${r.kind}] ${r.content}`);
	} catch (err) {
		log.error({ err }, "failed to load memories");
		return [];
	}
}
