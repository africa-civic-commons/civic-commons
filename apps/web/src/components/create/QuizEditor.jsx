import React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Plus, Trash2 } from "@/components/icons";

export const blankQuestion = () => ({
  type: "multiple_choice",
  question: "",
  options: ["", "", "", ""],
  correct_index: 0,
  answer: "",
  explanation: "",
});

// Older questions may lack an options list.
export const optionsOf = (q) => (Array.isArray(q.options) ? q.options : blankQuestion().options);

const isAnswerable = (q) =>
  q.type === "open_ended"
    ? !!q.answer?.trim()
    : optionsOf(q).filter((o) => o?.trim()).length >= 2 && !!optionsOf(q)[q.correct_index]?.trim();

/** The questions to save, or an error that names the first unfinished one. Rows without a question are skipped. */
export function finishedQuestions(questions) {
  const bad = questions.findIndex((q) => q.question.trim() && !isAnswerable(q));
  if (bad >= 0)
    throw new Error(
      `Question ${bad + 1} needs ${
        questions[bad].type === "open_ended"
          ? "a model answer."
          : "at least two options, with a filled-in one marked correct."
      }`,
    );
  return questions.filter((q) => q.question.trim());
}

export default function QuizEditor({ questions, onChange }) {
  const set = (i, q) => onChange(questions.map((x, xi) => (xi === i ? q : x)));

  const explanation = (q, i) => (
    <Textarea
      value={q.explanation}
      onChange={(e) => set(i, { ...q, explanation: e.target.value })}
      placeholder="Explanation shown after answering (optional)"
      rows={2}
    />
  );

  return (
    <div className="space-y-4">
      {questions.map((q, i) => (
        <div key={i} className="space-y-2 rounded-xs border bg-background p-4">
          <div className="flex items-center gap-2">
            <Input
              value={q.question}
              onChange={(e) => set(i, { ...q, question: e.target.value })}
              placeholder={`Question ${i + 1}`}
            />
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onChange(questions.filter((_, xi) => xi !== i))}
              aria-label="Remove question"
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
          <ToggleGroup
            type="single"
            variant="outline"
            value={q.type === "open_ended" ? "open_ended" : "multiple_choice"}
            onValueChange={(v) => v && set(i, { ...q, type: v })}
            className="justify-start"
          >
            <ToggleGroupItem value="multiple_choice">Multiple choice</ToggleGroupItem>
            <ToggleGroupItem value="open_ended">Open-ended</ToggleGroupItem>
          </ToggleGroup>
          {q.type === "open_ended" ? (
            <div className="space-y-2">
              <Textarea
                value={q.answer}
                onChange={(e) => set(i, { ...q, answer: e.target.value })}
                placeholder="Model answer (used to auto-grade learner responses with AI)"
                rows={2}
              />
              {explanation(q, i)}
            </div>
          ) : (
            <>
              <RadioGroup
                className="gap-2"
                value={String(q.correct_index)}
                onValueChange={(v) => set(i, { ...q, correct_index: Number(v) })}
                aria-label="Correct answer"
              >
                {optionsOf(q).map((o, oi) => (
                  <div key={oi} className="flex items-center gap-2">
                    <RadioGroupItem value={String(oi)} aria-label={`Option ${oi + 1} is correct`} />
                    <Input
                      value={o}
                      onChange={(e) =>
                        set(i, {
                          ...q,
                          options: optionsOf(q).map((x, xi) => (xi === oi ? e.target.value : x)),
                        })
                      }
                      placeholder={`Option ${oi + 1}`}
                    />
                  </div>
                ))}
              </RadioGroup>
              {explanation(q, i)}
            </>
          )}
        </div>
      ))}
      <Button variant="outline" size="sm" onClick={() => onChange([...questions, blankQuestion()])}>
        <Plus className="size-4" /> Add question
      </Button>
    </div>
  );
}
