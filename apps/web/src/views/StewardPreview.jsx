"use client";
import React, { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/client";
import { useAuth } from "@/lib/AuthContext";
import { courseImage } from "@/lib/civic";
import AudioLanguages from "@/components/learn/AudioLanguages";
import RichContent from "@/components/learn/RichContent";
import Toolkit from "@/components/learn/Toolkit";
import VideoPlayer from "@/components/learn/VideoPlayer";
import { AdminsOnly } from "@/views/StewardReview";
import { optionsOf } from "@/components/create/QuizEditor";
import { Notice, Page, PillarTag, Properties, Section } from "@/components/app/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Check, Loader2 } from "@/components/icons";

function Lesson({ lesson: l, number, total }) {
  return (
    <li className="space-y-5 border-t pt-6">
      <div className="space-y-1">
        <p className="text-xs tabular-nums text-muted-foreground">
          Lesson {number} of {total}
        </p>
        <h3 className="type-heading">{l.title}</h3>
      </div>
      {l.video_url && <VideoPlayer url={l.video_url} title={l.title} />}
      {l.audio_url && <audio controls preload="none" src={l.audio_url} className="w-full" />}
      <AudioLanguages tracks={l.audio_tracks} />
      <RichContent markdown={l.content} />
      <Toolkit lesson={l} />
    </li>
  );
}

function Question({ q }) {
  return (
    <li className="space-y-2 py-4 text-sm">
      <p className="font-medium">{q.question}</p>
      {q.type === "open_ended" ? (
        <p>
          <span className="text-muted-foreground">Model answer:</span> {q.answer}
        </p>
      ) : (
        <ul className="space-y-1">
          {optionsOf(q).map((o, i) => (
            <li key={i} className="flex items-center gap-2">
              {o}
              {i === q.correct_index && (
                <Badge variant="success">
                  <Check /> Correct
                </Badge>
              )}
            </li>
          ))}
        </ul>
      )}
      {q.explanation && <p className="text-muted-foreground">Explanation: {q.explanation}</p>}
    </li>
  );
}

// Everything a learner would get if this version were published, quiz and answers included.
export default function StewardPreview() {
  const { id } = useParams();
  const { user } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const isAdmin = user?.role === "admin";
  const { data, error, refetch } = useQuery({
    // Not shared with the editor: publishing must refer to exactly what is on this page.
    queryKey: ["coursePreview", id],
    enabled: isAdmin,
    queryFn: () => api.adminCourses.get(id),
  });
  const course = data?.course;

  const crumbs = [
    { label: "Steward" },
    { label: "Review queue", href: "/steward" },
    { label: course?.title || "Preview" },
  ];
  if (!isAdmin)
    return (
      <Page crumbs={crumbs}>
        <AdminsOnly />
      </Page>
    );
  if (!data)
    return (
      <Page crumbs={crumbs} width="narrow">
        {error ? (
          <Notice title="The course couldn't load">{error.message}</Notice>
        ) : (
          <Skeleton className="h-64 w-full" />
        )}
      </Page>
    );

  const { modules, questions, quiz_title } = data;
  const lessons = modules.flatMap((m) => m.lessons);
  const publish = async () => {
    setBusy(true);
    try {
      await api.entities.Course.update(id, {
        status: "published",
        revision: course.revision,
        review_feedback: "",
      });
      toast.success("Course published");
      for (const key of ["pendingCourses", "courses", "adminCourses", "coursePreview"])
        qc.invalidateQueries({ queryKey: [key] });
      router.push("/steward");
    } catch (e) {
      toast.error(e.message || "Couldn't publish the course");
      if (e.status === 409) refetch();
      setBusy(false);
    }
  };

  const mark = course.pass_mark;
  const warnings = [
    !lessons.length && "It has no lessons.",
    !questions.length && "It has no quiz, so learners can't earn a certificate.",
    (mark < 50 || mark > 90) && `Its pass mark is unusual: ${mark}%.`,
  ].filter(Boolean);

  return (
    <Page
      crumbs={crumbs}
      width="narrow"
      actions={
        course.status !== "published" && (
          <Button size="sm" onClick={publish} disabled={busy || !lessons.length}>
            {busy ? <Loader2 className="animate-spin" /> : <Check />} Publish this version
          </Button>
        )
      }
    >
      <div className="space-y-10">
        <header className="space-y-4">
          <div className="space-y-1">
            <p className="text-xs tabular-nums text-muted-foreground">
              Preview · {lessons.length} {lessons.length === 1 ? "lesson" : "lessons"} · {questions.length}{" "}
              quiz {questions.length === 1 ? "question" : "questions"}
            </p>
            <h1 className="type-title">{course.title}</h1>
            {course.summary && (
              <p className="text-base leading-relaxed text-muted-foreground">{course.summary}</p>
            )}
          </div>
          {warnings.length > 0 && (
            <ul className="space-y-1 rounded-xs border border-destructive px-4 py-3 text-sm">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          <img
            src={courseImage(course)}
            alt="Course cover"
            className="aspect-video w-full rounded-xs bg-muted object-cover"
          />
          <Properties
            items={[
              ["Author", course.created_by],
              ["Objective", course.objective || "—"],
              ["Pillar", <PillarTag key="p" pillar={course.pillar} long />],
              ["Code", course.code || "—"],
              ["Language", course.language],
              ["For", course.scope === "country_specific" ? `Learners in ${course.country}` : "Everyone"],
              ["Pass mark", `${mark}%`],
            ]}
          />
        </header>
        {modules.map((m, i) => (
          <Section key={m.id} title={`${i + 1}. ${m.title}`} className="space-y-6">
            {m.description && <p className="text-sm text-muted-foreground">{m.description}</p>}
            <ol className="space-y-12">
              {m.lessons.map((l) => (
                <Lesson key={l.id} lesson={l} number={lessons.indexOf(l) + 1} total={lessons.length} />
              ))}
            </ol>
          </Section>
        ))}
        {questions.length > 0 && (
          <Section title={quiz_title || "Final quiz"} count={questions.length}>
            <ol className="divide-y border-t">
              {questions.map((q, i) => (
                <Question key={i} q={q} />
              ))}
            </ol>
          </Section>
        )}
      </div>
    </Page>
  );
}
