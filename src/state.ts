import { createHash } from "node:crypto";
import { z } from "zod";
import { type Pair } from "../src/sample.js";
const question = z
  .object({
    skill: z.string().min(1).max(200),
    stem: z.string().min(1).max(1500),
    options: z.array(z.string().min(1).max(500)).min(2).max(6),
    correct: z.number().int().nonnegative(),
    why: z.string().min(1).max(1500),
    quote: z.string().min(1).max(2000),
  })
  .refine((q) => q.correct < q.options.length);
export const chapterInput = {
  title: z.string().min(1).max(200),
  source: z.string().min(1).max(90000),
  pairs: z
    .array(z.object({ first: question, retry: question }))
    .min(1)
    .max(10),
};
export type Session = { title: string; deck: Pair[]; answers: number[]; modules?: import("./modules.js").ModuleLibrary };
export function initial(): Session {
  return { title: "", deck: [], answers: [] };
}
export function view(s: Session) {
  let index = 0,
    retry = false,
    score = 0,
    feedback = "";
  for (const choice of s.answers) {
    const q = s.deck[index][retry ? "retry" : "first"];
    const right = choice === q.correct;
    feedback =
      (right ? "Correct. " : "Answer: " + q.options[q.correct] + " ") +
      q.why +
      " Source: " +
      q.quote;
    if (right && !retry) score++;
    if (!right && !retry) retry = true;
    else {
      index++;
      retry = false;
    }
  }
  const q = s.deck[index]?.[retry ? "retry" : "first"];
  const sessionId = createHash("sha256")
    .update(JSON.stringify([s.title, s.deck]))
    .digest("hex");
  return {
    sessionId,
    title: s.title,
    step: s.answers.length,
    retry,
    score,
    total: s.deck.length,
    feedback,
    stem: q?.stem ?? "",
    options: q?.options ?? [],
    complete: !q,
  };
}
