import { randomBytes } from "node:crypto";
import { ButtonStyle, type Message, PermissionFlagsBits } from "discord.js";
import type { BotClient } from "@/client/BotClient.ts";
import { defineEvent } from "@/client/defineEvent.ts";
import { t } from "@/i18n/index.ts";
import { cacheGet, cacheSet } from "@/services/cache.ts";
import { isFeatureLive, registerFeature } from "@/services/featureFlags.ts";
import { getLogger } from "@/services/logger.ts";
import { getSetting, getTenant, tenantFeature } from "@/services/tenant.ts";
import type { BotModule, ComponentHandler } from "@/types/module.ts";
import { Accent, actionRow, button, buildResponse, container, reply, text } from "@/ui";
import { brainConfigured, think } from "./brain.ts";
import { type ChatLine, filterContext, formatContext } from "./context.ts";
import {
	type ActivitySample,
	applyAppraisal,
	banterLevel,
	liveliness,
	noteSpoke,
	updateBond,
} from "./emotions/model.ts";
import { decideToSpeak } from "./gate.ts";
import { buildSystemPrompt } from "./persona.ts";
import { runSkill } from "./runners.ts";
import { getSkill, hasSkillHint, resolveExecution } from "./skills.ts";
import { addMemory, getBond, getMood, relevantMemories, saveBond, saveMood } from "./store.ts";

const log = getLogger("noah");

// Global kill switch, flippable live with `/owner feature set noah off`.
registerFeature("noah", true);

/**
 * Per-guild toggles live in the tenant feature map (the same place the setup wizard writes), so the
 * server panel can switch Noah's parts on and off. Unset means "on" (only an explicit false blocks).
 *   noah             master switch for everything Noah does
 *   noah_spontaneous may join conversations without being called
 *   noah_autoexec    may run harmless skills by himself
 *   noah_ideas       may note ideas people mention
 */
async function featureOn(guildId: string, feature: string): Promise<boolean> {
	const tenant = await getTenant(guildId);
	return tenantFeature(tenant, feature) !== false;
}

// ── In-memory activity (per process; losing it on restart is harmless) ───────

const MAX_SAMPLES = 60;
const samples = new Map<string, ActivitySample[]>(); // channelId -> recent messages
const lastSpokeGuild = new Map<string, number>();
const lastSpokeChannel = new Map<string, number>();
const userHits = new Map<string, number[]>(); // `${guildId}:${userId}` -> timestamps

function record(channelId: string, sample: ActivitySample): ActivitySample[] {
	const list = samples.get(channelId) ?? [];
	list.push(sample);
	if (list.length > MAX_SAMPLES) list.shift();
	samples.set(channelId, list);
	return list;
}

function hitsLastMinute(key: string, now: number, addHit: boolean): number {
	const list = (userHits.get(key) ?? []).filter((at) => now - at < 60_000);
	if (addHit) list.push(now);
	userHits.set(key, list);
	return list.length;
}

function commandsOverview(client: BotClient): string {
	const lines: string[] = [];
	for (const cmd of client.commands.values()) {
		if (cmd.ownerOnly) continue;
		const json = cmd.data.toJSON();
		lines.push(`/${json.name} - ${json.description}`);
		if (lines.length >= 40) break;
	}
	return lines.join("\n");
}

// ── Message handling ─────────────────────────────────────────────────────────

async function recentLines(message: Message): Promise<ChatLine[]> {
	const fetched = await message.channel.messages.fetch({ limit: 20 }).catch(() => null);
	if (!fetched) return [];
	return [...fetched.values()]
		.sort((a, b) => a.createdTimestamp - b.createdTimestamp)
		.map((m) => ({
			authorId: m.author.id,
			authorName: m.member?.displayName ?? m.author.username,
			content: m.content,
			isBot: m.author.bot,
			at: m.createdTimestamp,
		}));
}

async function handleMessage(client: BotClient, message: Message): Promise<void> {
	if (!message.inGuild() || message.author.bot || !client.user) return;
	if (!isFeatureLive("noah") || !brainConfigured()) return;

	const guildId = message.guild.id;
	const channelId = message.channelId;
	const now = Date.now();
	const tenant = await getTenant(guildId);
	if (tenantFeature(tenant, "noah") === false) return;

	const list = record(channelId, { at: now, authorId: message.author.id });
	const mentioned = message.mentions.users.has(client.user.id);
	const repliedToNoah =
		message.reference?.messageId !== undefined &&
		(await message.fetchReference().catch(() => null))?.author.id === client.user.id;

	const allowedChannels = getSetting<string[]>(tenant, "noahChannels");
	const channelAllowed = !allowedChannels || allowedChannels.includes(channelId);
	const spontaneousAllowed = tenantFeature(tenant, "noah_spontaneous") !== false;

	const mood = await getMood(guildId, now);
	const decision = decideToSpeak({
		now,
		authorIsBot: message.author.bot,
		channelAllowed,
		mentioned,
		repliedToNoah,
		lastSpokeAt: lastSpokeGuild.get(guildId) ?? 0,
		lastSpokeInChannelAt: lastSpokeChannel.get(channelId) ?? 0,
		userHitsLastMinute: hitsLastMinute(
			`${guildId}:${message.author.id}`,
			now,
			mentioned || repliedToNoah,
		),
		liveliness: liveliness(list, now),
		mood,
		bond: 0,
		hasSkillHint: hasSkillHint(message.content),
		rand: Math.random(),
	});
	if (!decision.speak) return;
	if (decision.mode === "spontaneous" && !spontaneousAllowed) return;
	log.debug({ reason: decision.reason, mode: decision.mode }, "noah decided to speak");

	await message.channel.sendTyping().catch(() => undefined);

	const [lines, bond, memories] = await Promise.all([
		recentLines(message),
		getBond(guildId, message.author.id, now),
		relevantMemories(guildId, message.author.id),
	]);
	const context = formatContext(filterContext(lines));
	const live = liveliness(list, now);

	const system = buildSystemPrompt({
		mood,
		banter: banterLevel(mood, live),
		bond,
		memories,
		commandsOverview: commandsOverview(client),
		mode: decision.mode,
		channelName: "name" in message.channel ? String(message.channel.name) : "chat",
	});
	const user = `Conversa recente:\n${context}\n\nÚltima mensagem, de ${message.member?.displayName ?? message.author.username}: ${message.content}`;

	const brain = await think(system, user);
	if (!brain) {
		if (decision.mode === "direct") await message.reply({ content: t("noah:error"), allowedMentions: { parse: [] } }).catch(() => undefined);
		return;
	}

	// Feelings: how Noah read the last message moves his mood and his bond with the person.
	let next = applyAppraisal(mood, brain.tone, brain.intensity);
	await saveBond(guildId, message.author.id, updateBond(bond, brain.tone, brain.intensity));

	// Ideas: only noted when the server allows it and the model judged it worth keeping.
	if (brain.idea && brain.idea.importance >= 3 && (await featureOn(guildId, "noah_ideas"))) {
		await addMemory({
			guildId,
			kind: "idea",
			content: brain.idea.title,
			importance: brain.idea.importance,
			userId: message.author.id,
		});
	}

	let say = brain.say?.trim() || null;

	// Skills: the model proposes, the policy in skills.ts decides.
	let buttonRow: ReturnType<typeof actionRow> | null = null;
	const proposed = brain.skill ? getSkill(brain.skill.id) : undefined;
	if (proposed && brain.skill) {
		const isStaff = message.member?.permissions.has(PermissionFlagsBits.ManageGuild) ?? false;
		const execution = resolveExecution(proposed, {
			autoExecEnabled: await featureOn(guildId, "noah_autoexec"),
			isStaff,
			mood: next,
		});
		if (execution === "auto") {
			const out = await runSkill(proposed.id, brain.skill.args, { guildId, userId: message.author.id });
			if (out) say = say ? `${say}\n${out}` : out;
		} else if (execution === "button") {
			const token = randomBytes(6).toString("hex");
			await cacheSet(
				`noah:pending:${token}`,
				{ skill: proposed.id, args: brain.skill.args, userId: message.author.id, guildId },
				10 * 60_000,
			);
			buttonRow = actionRow(
				button({ id: `noah:run:${token}`, label: t("noah:run"), style: ButtonStyle.Primary }),
			);
		}
	}

	if (!say && !buttonRow) {
		// Staying quiet is a valid answer, but the mood update above still counts.
		await saveMood(guildId, next);
		return;
	}

	next = noteSpoke(next);
	await saveMood(guildId, next);
	lastSpokeGuild.set(guildId, now);
	lastSpokeChannel.set(channelId, now);

	try {
		if (buttonRow) {
			const body = container(Accent.info, [text(say ?? t("noah:offer")), buttonRow]);
			await message.reply({ ...buildResponse([body]), allowedMentions: { parse: [] } });
		} else if (say) {
			await message.reply({ content: say.slice(0, 1900), allowedMentions: { parse: [], repliedUser: false } });
		}
	} catch (err) {
		log.error({ err }, "failed to send noah reply");
	}
}

const noahEvents = [
	defineEvent("messageCreate", {
		execute: (client, message) => handleMessage(client, message),
	}),
];

// ── "Run it" button ──────────────────────────────────────────────────────────

interface Pending {
	skill: string;
	args: unknown;
	userId: string;
	guildId: string;
}

const noahComponents: ComponentHandler = {
	prefix: "noah",
	async execute(interaction, args) {
		const [action, token] = args;
		if (action !== "run" || !token) return;
		const pending = await cacheGet<Pending>(`noah:pending:${token}`);
		if (!pending) return void reply.error(interaction, t("noah:expired"));
		if (pending.userId !== interaction.user.id) {
			return void reply.error(interaction, t("noah:notYours"));
		}
		const out = await runSkill(pending.skill, pending.args, {
			guildId: pending.guildId,
			userId: pending.userId,
		});
		await reply.components(interaction, [container(Accent.success, [text(out ?? t("noah:done"))])]);
	},
};

const noah: BotModule = {
	name: "noah",
	events: noahEvents,
	components: [noahComponents],
	i18n: {
		error: "Deu merda aqui do meu lado, tenta outra vez daqui a pouco.",
		run: "Executar",
		offer: "Posso tratar disso, é só clicar.",
		expired: "Isto já expirou, pede de novo.",
		notYours: "Isto não foi pedido por ti.",
		done: "Feito.",
	},
};

export default noah;
