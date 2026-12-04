import fs from "node:fs";
import path from "node:path";

export type PersonaId = "literal" | "skimmer" | "ime";
export const PERSONAS: readonly PersonaId[] = ["literal", "skimmer", "ime"];

export const KICKOFF_PROMPT =
  "codeship で、プログラミングの勉強を始めます。まず sim course で、学ぶ順の一覧を見てください。" +
  "一覧の順に進めて、ぜんぶ満点になって notes.md に「- おわり」と書くか、「メンターに聞く」で止まるまで、続けてください。";

/** 途中で止まった（stopped / timeout）ときに、同じ会話で続きを促す文 */
export const CONTINUE_PROMPT = "続きから進めてください。";

const PROMPT_DIR = path.join(import.meta.dirname, "prompts");

function readPrompt(name: string): string {
  return fs.readFileSync(path.join(PROMPT_DIR, name), "utf8").trimEnd();
}

/** 共通の前提 + 空行 + ペルソナごとの癖 */
export function learnerSystemPrompt(persona: PersonaId): string {
  if (!PERSONAS.includes(persona)) throw new Error(`知らないペルソナです: ${String(persona)}`);
  return `${readPrompt("learner-base.md")}\n\n${readPrompt(`persona-${persona}.md`)}`;
}

export function resumePrompt(hint: string): string {
  return `メンターからの返事です:\n${hint}\n\n続きから進めてください。`;
}
