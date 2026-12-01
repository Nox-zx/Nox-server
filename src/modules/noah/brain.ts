import { z } from "zod";
import { config } from "@/config.ts";
import { getLogger } from "@/services/logger.ts";
import { APPRAISALS } from "./emotions/model.ts";
import { extractJson } from "./json.ts";

const log = getLogger("noah:brain");

/**
 * What the model returns for one turn. The model only interprets and proposes; code decides what is
 * allowed to happen (see skills.ts and index.ts).
 */
const replySchema = z.object({
	say: z.string().nullable().optional(),
	tone: z.enum(APPRAISALS).default("neutral"),
	intensity: z.number().min(0).max(1).default(0.5),
	idea: z
		.object({ title: z.string().min(1).max(200), importance: z.number().int().min(1).max(5).default(3) })
		.nullable()
		.optional(),
	skill: z.object({ id: z.string(), args: z.record(z.string(), z.unknown()).default({}) }).nullable().optional(),
	suggest_skill: z.string().nullable().optional(),
});

export type BrainReply = z.infer<typeof replySchema>;

interface ChatResponse {
	choices?: { message?: { content?: string } }[];
}

export function parseBrainReply(raw: string): BrainReply | null {
	const json = extractJson(raw);
	if (json === null) return null;
	const parsed = replySchema.safeParse(json);
	return parsed.success ? parsed.data : null;
}

export function brainConfigured(): boolean {
	return Boolean(config.ai.apiKey && config.ai.baseUrl);
}

/** One turn with the configured backend (chat-completions compatible). Null on any failure. */
export async function think(system: string, user: string): Promise<BrainReply | null> {
	if (!brainConfigured()) return null;
	try {
		const res = await fetch(`${(config.ai.baseUrl ?? "").replace(/\/$/, "")}/chat/completions`, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				authorization: `Bearer ${config.ai.apiKey}`,
			},
			body: JSON.stringify({
				model: config.ai.model ?? "default",
				messages: [
					{ role: "system", content: system },
					{ role: "user", content: user },
				],
				response_format: { type: "json_object" },
				max_tokens: 500,
				temperature: 0.9,
			}),
			signal: AbortSignal.timeout(20_000),
		});
		if (!res.ok) {
			log.error({ status: res.status }, "brain request failed");
			return null;
		}
		const data = (await res.json()) as ChatResponse;
		const content = data.choices?.[0]?.message?.content ?? "";
		const reply = parseBrainReply(content);
		if (!reply) log.warn("brain returned an unparseable reply");
		return reply;
	} catch (err) {
		log.error({ err }, "brain request threw");
		return null;
	}
}
