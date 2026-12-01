/**
 * Context window builder. Python-style rule from the design doc: never send the whole channel to the
 * model. Take the last ~15-20 messages, drop noise, and hand over only what is left.
 */

export interface ChatLine {
	authorId: string;
	authorName: string;
	content: string;
	isBot: boolean;
	at: number;
}

export const DEFAULT_WINDOW = 18;
export const MAX_LINE_CHARS = 400;

const URL_ONLY = /^(?:https?:\/\/\S+\s*)+$/i;

/** Drop empty, link-only, repeated and spammy lines, cap the size, keep chronological order. */
export function filterContext(lines: ChatLine[], windowSize = DEFAULT_WINDOW): ChatLine[] {
	const kept: ChatLine[] = [];
	const seen = new Map<string, number>();
	for (const line of lines) {
		const content = line.content.replace(/\s+/g, " ").trim();
		if (!content) continue;
		if (URL_ONLY.test(content)) continue;
		const key = `${line.authorId}:${content.toLowerCase()}`;
		const count = (seen.get(key) ?? 0) + 1;
		seen.set(key, count);
		if (count > 1) continue; // identical repeat from the same person
		kept.push({
			...line,
			content: content.length > MAX_LINE_CHARS ? `${content.slice(0, MAX_LINE_CHARS - 3)}...` : content,
		});
	}
	return kept.slice(-Math.max(1, windowSize));
}

export function formatContext(lines: ChatLine[]): string {
	return lines.map((l) => `${l.authorName}${l.isBot ? " [bot]" : ""}: ${l.content}`).join("\n");
}
