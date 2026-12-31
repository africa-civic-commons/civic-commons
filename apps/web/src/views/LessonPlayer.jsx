"use client";
import React from "react";
import Link from "next/link";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import RichContent from "@/components/learn/RichContent";
import { toast } from "sonner";
import { api } from "@/api/client";
import { useAuth } from "@/lib/AuthContext";
import AudioLanguages from "@/components/learn/AudioLanguages";
import CourseProgress from "@/components/learn/CourseProgress";
import Formats, { lessonFormats } from "@/components/learn/Formats";
import Toolkit, { ToolkitLink, toolkitName } from "@/components/learn/Toolkit";
import VideoPlayer from "@/components/learn/VideoPlayer";
import { Button } from "@/components/ui/button";
import { Notice, Page } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Headphones,
  Lock,
  X,
} from "@/components/icons";

const minutes = (n) => (n < 60 ? `${n}min` : `${Math.floor(n / 60)}hr${n % 60 ? ` ${n % 60}min` : ""}`);

export default function LessonPlayer() {
  const { id } = useParams();
  const params = useSearchParams();
  const { user } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  // undefined until the learner closes or reopens the panel, so focus only moves after a click.
  const [panel, setPanel] = React.useState();
  const panelOpen = panel !== false;

  const { data: course } = useQuery({ queryKey: ["course", id], queryFn: () => api.entities.Course.get(id) });
  const { data: modules = [] } = useQuery({
    queryKey: ["modules", id],
    queryFn: async () =>
      (await api.entities.Module.filter({ course_id: id }, { sort: "order", limit: 50 })).items,
  });
  const { data: lessons = [], isLoading } = useQuery({
    queryKey: ["lessons", id],
    queryFn: async () =>
      (await api.entities.Lesson.filter({ course_id: id }, { sort: "order", limit: 200 })).items,
  });
  const { data: enrollment, isLoading: enrLoading } = useQuery({
    queryKey: ["enrollment", id, user?.id],
    enabled: !!user,
    queryFn: async () =>
      (await api.entities.Enrollment.filter({ course_id: id, created_by_id: user.id }, { limit: 1 }))
        .items[0] || null,
  });
  const { data: cert } = useQuery({
    queryKey: ["cert", id, user?.id],
    enabled: !!user,
    queryFn: async () =>
      (await api.entities.Certificate.filter({ course_id: id, created_by_id: user.id }, { limit: 1 }))
        .items[0] || null,
  });

  const base = [
    { label: "Courses", href: "/courses" },
    { label: course?.title || "Course", href: `/courses/${id}` },
  ];
  const gate = (title, text, cta) => (
    <Page crumbs={base} width="narrow">
      <Notice
        title={title}
        action={
          <Button asChild>
            <Link href={`/courses/${id}`}>{cta}</Link>
          </Button>
        }
      >
        {text}
      </Notice>
    </Page>
  );

  if (isLoading || enrLoading) {
    return (
      <Page crumbs={base} width="narrow">
        <div className="space-y-4">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="aspect-video w-full" />
        </div>
      </Page>
    );
  }
  if (!enrollment)
    return gate(
      "Enroll to start learning",
      "Enrolling is free and saves your progress after every lesson.",
      "Go to course",
    );

  const idx = Math.max(
    0,
    lessons.findIndex((l) => l.id === params.get("lesson")),
  );
  const lesson = lessons[idx];
  if (!lesson)
    return gate(
      "Lesson not found",
      "This lesson may have moved. Pick it again from the syllabus.",
      "Back to course",
    );
  const done = new Set(enrollment.completed_lesson_ids || []);
  const unlocked = idx === 0 || done.has(lessons[idx - 1].id) || done.has(lesson.id);
  if (!unlocked)
    return gate(
      "This lesson is locked",
      "Lessons open in order. Finish the previous one to unlock this one.",
      "Back to course",
    );

  const prev = lessons[idx - 1];
  const next = lessons[idx + 1];
  const nextOpen = next && (done.has(lesson.id) || done.has(next.id));
  const complete = async () => {
    try {
      await api.completeLesson(lesson.id);
    } catch (e) {
      return toast.error(e.message);
    }
    qc.invalidateQueries({ queryKey: ["enrollment", id] });
    qc.invalidateQueries({ queryKey: ["enrollments"] });
    qc.invalidateQueries({ queryKey: ["nextLesson"] });
    qc.invalidateQueries({ queryKey: ["me"] }); // streak
    if (next) router.push(`/courses/${id}/learn?lesson=${next.id}`);
    else router.push(`/courses/${id}/quiz`);
  };
  const step = (l, label, Icon) => (
    <Button asChild={!!l} variant="ghost" size="icon-sm" disabled={!l} aria-label={label} title={label}>
      {l ? (
        <Link href={`/courses/${id}/learn?lesson=${l.id}`}>
          <Icon />
        </Link>
      ) : (
        <Icon />
      )}
    </Button>
  );

  const isOpen = (i) => i === 0 || done.has(lessons[i - 1].id) || done.has(lessons[i].id);
  const toolkits = lessons.filter((l, i) => l.toolkit_url && isOpen(i));
  const groups = modules.length
    ? modules.map((m) => ({ id: m.id, title: m.title, items: lessons.filter((l) => l.module_id === m.id) }))
    : [{ id: "all", title: "Lessons", items: lessons }];

  return (
    <Page
      crumbs={[...base, { label: `Lesson ${idx + 1}` }]}
      width="wide"
      actions={
        <>
          <CourseProgress
            courseId={id}
            done={lessons.filter((l) => done.has(l.id)).length}
            total={lessons.length}
            certificateId={cert?.id}
          />
          <div className="flex items-center gap-2 lg:hidden">
            <span className="mr-1 text-xs tabular-nums text-muted-foreground">
              {idx + 1} / {lessons.length}
            </span>
            {step(prev, "Previous lesson", ChevronLeft)}
            {step(nextOpen ? next : null, "Next lesson", ChevronRight)}
          </div>
        </>
      }
      bodyClassName="flex p-0 md:p-0"
    >
      <div className={cn("flex min-w-0 flex-1 flex-col", panelOpen && "lg:border-r")}>
        <article className="mx-auto w-full max-w-3xl flex-1 space-y-8 px-4 py-6 md:px-10 md:py-10">
          <header className="animate-rise space-y-3">
            <p className="text-xs tabular-nums text-muted-foreground">
              Lesson {idx + 1} of {lessons.length}
              {lesson.duration_minutes ? ` · ${lesson.duration_minutes} min` : ""}
            </p>
            <h1 className="type-title">{lesson.title}</h1>
          </header>
          {lesson.video_url && (
            <VideoPlayer
              key={lesson.id}
              url={lesson.video_url}
              title={lesson.title}
              minutes={lesson.duration_minutes}
            />
          )}
          {lesson.audio_url && (
            <div className="space-y-2 rounded-xs border p-4">
              <p className="flex items-center gap-2 text-sm font-medium">
                <Headphones className="size-4 text-brand" /> Listen to this lesson
              </p>
              {/* preload="none" so low-bandwidth learners only download the audio if they press play. */}
              <audio controls preload="none" src={lesson.audio_url} className="w-full">
                <a href={lesson.audio_url}>Download the audio</a>
              </audio>
            </div>
          )}
          <AudioLanguages key={`audio-${lesson.id}`} tracks={lesson.audio_tracks} />
          <RichContent markdown={lesson.content} />
          <Toolkit lesson={lesson} />
        </article>

        <div className="sticky bottom-0 z-10 flex items-center justify-between gap-3 border-t bg-background/95 px-4 py-3 backdrop-blur md:px-8">
          {prev ? (
            <Button asChild variant="ghost">
              <Link href={`/courses/${id}/learn?lesson=${prev.id}`}>
                <ArrowLeft /> <span className="hidden sm:inline">Previous</span>
              </Link>
            </Button>
          ) : (
            <span />
          )}
          <Button onClick={complete}>
            <Check /> {next ? "Complete and continue" : "Complete and take the quiz"}{" "}
            <ArrowRight className="hidden sm:block" />
          </Button>
        </div>
      </div>

      {panelOpen ? (
        <aside
          aria-label="Course content"
          className="sticky top-16 hidden max-h-[calc(100svh-4rem)] w-80 shrink-0 self-start overflow-y-auto lg:block"
        >
          <div className="sticky top-0 z-10 flex h-12 items-center justify-between border-b bg-background pl-4 pr-2">
            <h2 className="text-sm font-bold">Course content</h2>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Close course content"
              autoFocus={panel === true}
              onClick={() => setPanel(false)}
            >
              <X />
            </Button>
          </div>
          <nav aria-label="Lessons">
            {groups.map((g, n) => (
              <details key={g.id} open={g.items.includes(lesson)} className="group border-b">
                <summary className="flex cursor-pointer list-none items-start gap-3 bg-muted px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold leading-snug">
                      Section {n + 1}: {g.title}
                    </span>
                    <span className="mt-1 block text-xs tabular-nums text-muted-foreground">
                      {g.items.filter((l) => done.has(l.id)).length} / {g.items.length} |{" "}
                      {minutes(g.items.reduce((sum, l) => sum + (l.duration_minutes || 8), 0))}
                    </span>
                  </span>
                  <ChevronDown className="mt-0.5 size-4 shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                {g.items.map((l) => {
                  const i = lessons.indexOf(l);
                  const open = isOpen(i);
                  const current = l.id === lesson.id;
                  const complete = done.has(l.id);
                  const row = (
                    <>
                      {open ? (
                        <span
                          role="img"
                          aria-label={complete ? "Done" : "Not done"}
                          className={cn(
                            "mt-0.5 flex size-4 shrink-0 items-center justify-center border-2 border-foreground",
                            complete && "bg-foreground text-background",
                          )}
                        >
                          {complete && <Check className="size-3" strokeWidth={3} />}
                        </span>
                      ) : (
                        <Lock className="mt-0.5 size-4 shrink-0" role="img" aria-label="Locked" />
                      )}
                      <span className="min-w-0 flex-1">
                        {i + 1}. {l.title}
                        <span className="mt-1 flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
                          <Formats formats={lessonFormats(l)} /> {minutes(l.duration_minutes || 8)}
                        </span>
                      </span>
                    </>
                  );
                  const cls = cn(
                    "flex gap-3 px-4 py-2.5 text-sm leading-snug outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    current ? "bg-border" : open ? "hover:bg-accent" : "text-muted-foreground",
                  );
                  return open && !current ? (
                    <Link key={l.id} href={`/courses/${id}/learn?lesson=${l.id}`} className={cls}>
                      {row}
                    </Link>
                  ) : (
                    <div key={l.id} className={cls} aria-current={current ? "page" : undefined}>
                      {row}
                    </div>
                  );
                })}
              </details>
            ))}
          </nav>
          {toolkits.length > 0 && (
            <section aria-labelledby="toolkits" className="border-b">
              <h3 id="toolkits" className="bg-muted px-4 py-3 text-sm font-bold">
                Toolkits
              </h3>
              {toolkits.map((l) => (
                <ToolkitLink
                  key={l.id}
                  lesson={l}
                  className="flex gap-3 px-4 py-2.5 text-sm leading-snug outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <Download className="mt-0.5 size-4 shrink-0" role="img" aria-label="Download" />
                  <span className="min-w-0 flex-1">
                    {toolkitName(l)}
                    <span className="mt-1 block text-xs text-muted-foreground">
                      Lesson {lessons.indexOf(l) + 1}
                    </span>
                  </span>
                </ToolkitLink>
              ))}
            </section>
          )}
        </aside>
      ) : (
        <div className="sticky top-20 z-10 hidden size-0 self-start lg:block">
          <Button
            autoFocus
            aria-label="Open course content"
            className="group absolute right-0 top-4 rounded-r-none px-2"
            onClick={() => setPanel(true)}
          >
            <ChevronLeft />
            <span className="hidden group-hover:inline group-focus-visible:inline">Course content</span>
          </Button>
        </div>
      )}
    </Page>
  );
}
