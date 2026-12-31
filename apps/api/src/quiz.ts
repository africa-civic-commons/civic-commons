import { BadRequestException } from '@nestjs/common';
import { z } from 'zod/v4';

const text = (max: number) =>
  z
    .string()
    .max(max)
    .nullish()
    .transform((v) => v ?? '');

const Question = z
  .object({
    type: z.enum(['multiple_choice', 'open_ended']).default('multiple_choice'),
    question: z.string().trim().min(1).max(2000),
    options: z.array(z.string().max(1000)).max(10).default([]),
    correct_index: z.number().int().min(0).default(0),
    answer: text(4000),
    explanation: text(4000),
  })
  .refine((q) =>
    q.type === 'open_ended'
      ? q.answer.trim()
      : q.options.filter((o) => o.trim()).length >= 2 && q.options[q.correct_index]?.trim(),
  );

export type Question = z.infer<typeof Question>;

/** Checks the questions of a quiz before they are stored. */
export function parseQuestions(raw: unknown): Question[] {
  const parsed = z.array(Question).max(200).safeParse(raw);
  if (parsed.success) return parsed.data;
  const n = parsed.error.issues[0].path[0];
  throw new BadRequestException(
    typeof n === 'number'
      ? `Question ${n + 1} is incomplete. Multiple choice needs two or more options with a correct one marked, and open-ended needs a model answer.`
      : 'A quiz is a list of up to 200 questions',
  );
}
