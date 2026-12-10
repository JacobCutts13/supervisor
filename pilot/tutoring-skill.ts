import { readFile } from "node:fs/promises";
import { skillEntry } from "@modelcontextprotocol/server/ext/skills";

const name = "tutoring";
export const tutoringSkillUri = `skill://${name}/SKILL.md`;

export async function loadTutoringSkill() {
  const bytes = await readFile(`skills/${name}/SKILL.md`);
  const skill = await skillEntry(name, { "SKILL.md": bytes });
  return { skill, text: bytes.toString("utf8") };
}
