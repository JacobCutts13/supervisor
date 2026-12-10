import { readFile } from "node:fs/promises";
import { skillEntry } from "@modelcontextprotocol/server/ext/skills";

const name = "study";
export const studySkillUri = `skill://${name}/SKILL.md`;

export async function loadStudySkill() {
  const bytes = await readFile(`skills/${name}/SKILL.md`);
  const skill = await skillEntry(name, { "SKILL.md": bytes });
  return { skill, text: bytes.toString("utf8") };
}
