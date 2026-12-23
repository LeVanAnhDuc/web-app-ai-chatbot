/** Limits of the account instructions and of skills, in code points after `cleanText`. */
export const INSTRUCTIONS_MAX = 2000;
export const SKILL_NAME = /^[a-z0-9-]{1,32}$/;
export const SKILL_DESCRIPTION_MAX = 120;
export const SKILL_INSTRUCTIONS_MAX = 4000;
export const SKILLS_MAX = 50;

/** User text as stored: U+0000 dropped (Postgres text cannot hold it), then trimmed. */
export function cleanText(raw: string): string {
  return raw.replaceAll('\u0000', '').trim();
}

/** Length as Postgres counts it: an emoji outside the BMP is one, not two. */
export function codePointLength(s: string): number {
  return Array.from(s).length;
}

/** A saved instruction the user calls with `/name`; `name` is stored without the slash. */
export interface Skill {
  id: string;
  name: string;
  description: string;
  instructions: string;
}
