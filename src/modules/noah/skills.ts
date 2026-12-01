import type { Mood } from "./emotions/model.ts";

/**
 * Noah's skills: the things he knows he can do. Pure metadata plus the execution policy.
 * The model may only PROPOSE a skill. Whether it runs on its own, needs a button click, or is refused
 * is decided here, in code, from the skill's risk tier.
 *
 *  - safe:    read-only or harmless (maths, noting an idea). May run automatically.
 *  - confirm: changes something. Always needs a click from the person who asked.
 *  - staff:   administrative. Only offered as a button, and only to people with the permission.
 */

export type Risk = "safe" | "confirm" | "staff";

export interface SkillDef {
	id: string;
	/** What it does, in Portuguese, as Noah would describe it. */
	description: string;
	risk: Risk;
	/** Example of the arguments, shown to the model. */
	argsExample: string;
	/** Words that hint this skill could help (used by the gate, no model call needed). */
	keywords: string[];
}

export const SKILLS: readonly SkillDef[] = [
	{
		id: "calc",
		description: "faz contas (soma, subtração, multiplicação, divisão, potências, parênteses)",
		risk: "safe",
		argsExample: '{"expr":"(2+3)*4"}',
		keywords: ["quanto é", "soma", "calcula", "vezes", "dividido", "multiplica"],
	},
	{
		id: "save_idea",
		description: "guarda uma ideia ou sugestão para o servidor na lista de ideias da equipa",
		risk: "safe",
		argsExample: '{"title":"Torneio de xadrez"}',
		keywords: ["podíamos", "seria fixe", "devíamos", "que tal fazer", "sugestão"],
	},
];

export function getSkill(id: string): SkillDef | undefined {
	return SKILLS.find((s) => s.id === id);
}

export type Execution = "auto" | "button" | "refuse";

export interface PolicyContext {
	autoExecEnabled: boolean;
	isStaff: boolean;
	mood: Mood;
}

/** Decide how a proposed skill is executed. The model never gets to override this. */
export function resolveExecution(skill: SkillDef, ctx: PolicyContext): Execution {
	if (skill.risk === "staff") return ctx.isStaff ? "button" : "refuse";
	if (skill.risk === "confirm") return "button";
	// safe: runs by itself, unless auto-exec is off or Noah is too irritated to bother (then it
	// becomes a button so the person can still use it).
	if (!ctx.autoExecEnabled || ctx.mood.irritation > 0.7) return "button";
	return "auto";
}

/** True when the text mentions something one of the skills can help with. */
export function hasSkillHint(content: string): boolean {
	const lower = content.toLowerCase();
	return SKILLS.some((s) => s.keywords.some((k) => lower.includes(k)));
}

/** Self-knowledge block for the system prompt: what Noah can do and how to offer it. */
export function describeSkills(): string {
	return SKILLS.map((s) => `- ${s.id}: ${s.description}. args: ${s.argsExample}`).join("\n");
}

// ── Safe calculator (no eval) ────────────────────────────────────────────────

const MAX_EXPR = 120;

/** Evaluate + - * / % ^ and parentheses. Returns null for anything invalid or non-finite. */
export function safeCalc(expr: string): number | null {
	if (expr.length === 0 || expr.length > MAX_EXPR) return null;
	const src = expr.replace(/,/g, ".").replace(/[x×]/gi, "*").replace(/÷/g, "/").replace(/\s+/g, "");
	if (!/^[0-9.+\-*/%^()]+$/.test(src)) return null;
	let pos = 0;
	let steps = 0;

	const peek = (): string | undefined => src[pos];
	const guard = (): void => {
		if (++steps > 500) throw new Error("too complex");
	};

	function parseNumber(): number {
		guard();
		const start = pos;
		while (pos < src.length && /[0-9.]/.test(src[pos] as string)) pos++;
		const n = Number(src.slice(start, pos));
		if (start === pos || Number.isNaN(n)) throw new Error("bad number");
		return n;
	}
	function parseAtom(): number {
		guard();
		if (peek() === "(") {
			pos++;
			const v = parseSum();
			if (peek() !== ")") throw new Error("missing )");
			pos++;
			return v;
		}
		if (peek() === "-") {
			pos++;
			return -parseAtom();
		}
		if (peek() === "+") {
			pos++;
			return parseAtom();
		}
		return parseNumber();
	}
	function parsePower(): number {
		const base = parseAtom();
		if (peek() === "^") {
			pos++;
			const exp = parsePower(); // right associative
			if (Math.abs(exp) > 1000) throw new Error("exponent too large");
			return base ** exp;
		}
		return base;
	}
	function parseProduct(): number {
		let v = parsePower();
		for (;;) {
			const op = peek();
			if (op === "*") {
				pos++;
				v *= parsePower();
			} else if (op === "/") {
				pos++;
				v /= parsePower();
			} else if (op === "%") {
				pos++;
				v %= parsePower();
			} else return v;
		}
	}
	function parseSum(): number {
		let v = parseProduct();
		for (;;) {
			const op = peek();
			if (op === "+") {
				pos++;
				v += parseProduct();
			} else if (op === "-") {
				pos++;
				v -= parseProduct();
			} else return v;
		}
	}

	try {
		const result = parseSum();
		if (pos !== src.length || !Number.isFinite(result)) return null;
		return result;
	} catch {
		return null;
	}
}
