"use client";
import { timeAgo } from "@/lib/utils";
import React, { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { api } from "@/api/client";
import { useAuth } from "@/lib/AuthContext";
import { EmptyState, Notice, Page, PageTitle, Pager, PillarTag } from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Check, Eye, Loader2 } from "@/components/icons";
import { toast } from "sonner";

function ReviewRow({ course, onDone }) {
  const [feedback, setFeedback] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const decide = async (status) => {
    if (status === "rejected" && !feedback.trim()) {
      toast.error("Add feedback so the author knows what to change.");
      return;
    }
    setBusy(status);
    try {
      await api.entities.Course.update(course.id, {
        status,
        // Publishes the version in this list; the server refuses if the author has changed it since.
        revision: course.revision,
        review_feedback: status === "rejected" ? feedback : "",
      });
      toast.success(status === "published" ? "Course published" : "Changes requested");
      onDone();
    } catch (e) {
      toast.error(e.message || "Couldn't save the decision. Try again.");
      setBusy(null);
      if (e.status === 409) onDone();
    }
  };
  return (
    <li className="space-y-3 px-4 py-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 max-w-2xl space-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <PillarTag pillar={course.pillar} />
            <span className="text-xs text-muted-foreground">
              {course.created_by}
              {course.created_date && <> · {timeAgo(course.created_date)}</>}
            </span>
          </div>
          <h2 className="type-subhead leading-snug">{course.title}</h2>
          {course.summary && (
            <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{course.summary}</p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href={`/steward/preview/${course.id}`}>
              <Eye /> Preview
            </Link>
          </Button>
          <Button
            size="sm"
            variant={open ? "secondary" : "outline"}
            onClick={() => setOpen(!open)}
            aria-expanded={open}
          >
            Request changes
          </Button>
          <Button size="sm" onClick={() => decide("published")} disabled={!!busy}>
            {busy === "published" ? <Loader2 className="animate-spin" /> : <Check />} Publish
          </Button>
        </div>
      </div>
      {open && (
        <div className="animate-rise space-y-2 border-l-2 pl-3">
          <Label htmlFor={`fb-${course.id}`} className="text-sm">
            Feedback for the author
          </Label>
          <Textarea
            id={`fb-${course.id}`}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="What should change before this can be published?"
            rows={3}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" size="sm" onClick={() => decide("rejected")} disabled={!!busy}>
              {busy === "rejected" && <Loader2 className="animate-spin" />} Send feedback
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

export default function StewardReview() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [page, setPage] = useState(0);
  const { data, isLoading } = useQuery({
    queryKey: ["pendingCourses", "list", page],
    placeholderData: keepPreviousData,
    enabled: user?.role === "admin",
    // Longest wait first, so new submissions can't push older ones out of sight.
    queryFn: async () => {
      const waiting = { status: "pending_review" };
      const [{ items }, total] = await Promise.all([
        api.entities.Course.filter(waiting, { sort: "created_date", limit: 50, page }),
        api.entities.Course.count(waiting),
      ]);
      return { items, total };
    },
  });
  const pending = data?.items ?? [];
  const total = data?.total ?? 0;

  const crumbs = [{ label: "Steward" }, { label: "Review queue" }];
  if (user?.role !== "admin")
    return (
      <Page crumbs={crumbs}>
        <AdminsOnly />
      </Page>
    );

  return (
    <Page crumbs={crumbs}>
      <div className="space-y-8">
        <PageTitle
          title="Review queue"
          description="Community-submitted courses wait here. Nothing goes live until you publish it."
          meta={!isLoading && <span className="tabular-nums">{total} waiting</span>}
        />
        {isLoading ? (
          <Skeleton className="h-32 w-full" />
        ) : total === 0 ? (
          <EmptyState title="You're all caught up">New submissions will appear here for review.</EmptyState>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xs border">
            {pending.map((c) => (
              <ReviewRow
                key={c.id}
                course={c}
                onDone={() => {
                  qc.invalidateQueries({ queryKey: ["pendingCourses"] });
                  qc.invalidateQueries({ queryKey: ["courses"] });
                }}
              />
            ))}
          </ul>
        )}
        <Pager page={page} total={total} onPage={setPage} />
      </div>
    </Page>
  );
}

export function AdminsOnly({ children = "This area is for stewards. Ask an admin if you need access." }) {
  return <Notice title="Stewards only">{children}</Notice>;
}
