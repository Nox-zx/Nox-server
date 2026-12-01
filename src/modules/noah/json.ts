/** Pull the first JSON object out of a model reply, tolerating code fences and stray text. */
export function extractJson(raw: string): unknown {
	const start = raw.indexOf("{");
	const end = raw.lastIndexOf("}");
	if (start === -1 || end <= start) return null;
	try {
		return JSON.parse(raw.slice(start, end + 1));
	} catch {
		return null;
	}
}
