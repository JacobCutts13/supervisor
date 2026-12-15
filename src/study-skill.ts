import { readFile } from "node:fs/promises";
import { skillEntry } from "@modelcontextprotocol/server/ext/skills";

const name = "study";
export const studySkillUri = `skill://${name}/SKILL.md`;

export async function loadStudySkill() {
  const bytes = await readFile(`skills/${name}/SKILL.md`);
  const skill = await skillEntry(name, { "SKILL.md": bytes });
  const resource = {
    uri: studySkillUri,
    name,
    description: skill.frontmatter.description,
    mimeType: "text/markdown",
  };
  return { skill, resource, text: bytes.toString("utf8") };
}
