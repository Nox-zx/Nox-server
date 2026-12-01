import { z } from "zod";
import { addMemory } from "./store.ts";
import { safeCalc } from "./skills.ts";

export interface RunContext {
	guildId: string;
	userId: string;
}

const calcArgs = z.object({ expr: z.string().min(1).max(120) });
const ideaArgs = z.object({ title: z.string().min(1).max(200) });

/**
 * Executes a skill. Returns the text to append to Noah's message, or null when the skill is unknown
 * or the arguments are invalid. Only skills registered in skills.ts can ever get here.
 */
export async function runSkill(id: string, args: unknown, ctx: RunContext): Promise<string | null> {
	if (id === "calc") {
		const parsed = calcArgs.safeParse(args);
		if (!parsed.success) return null;
		const result = safeCalc(parsed.data.expr);
		if (result === null) return null;
		const rounded = Math.round(result * 1e9) / 1e9;
		return `${parsed.data.expr} = **${rounded}**`;
	}
	if (id === "save_idea") {
		const parsed = ideaArgs.safeParse(args);
		if (!parsed.success) return null;
		await addMemory({
			guildId: ctx.guildId,
			kind: "idea",
			content: parsed.data.title,
			importance: 3,
			userId: ctx.userId,
		});
		return null;
	}
	return null;
}
