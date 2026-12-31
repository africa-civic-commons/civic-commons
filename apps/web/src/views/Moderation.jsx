"use client";
import React, { useState } from "react";
import Link from "next/link";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/client";
import { timeAgo } from "@/lib/utils";
import { EmptyState, Page, Pager, PageTitle } from "@/components/app/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowRight, Eye, EyeOff, Loader2 } from "@/components/icons";

// Every open report on the courses this person moderates (all courses for stewards).
export default function Moderation() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(null);
  const [page, setPage] = useState(0);
  const { data, isLoading } = useQuery({
    queryKey: ["openReports", page],
    queryFn: () => api.discussion.openReports({ page }),
    placeholderData: keepPreviousData,
  });
  const reports = data?.items ?? [];
  const total = data?.total ?? 0;

  const act = async (r, hidden) => {
    setBusy(r.post_id);
    try {
      await api.discussion.setHidden(r.post_id, hidden, r);
      toast.success(hidden === r.hidden ? "Reports dismissed" : hidden ? "Post hidden" : "Post restored");
    } catch (e) {
      toast.error(e.message || "Couldn't update the post");
    } finally {
      setBusy(null);
      // After an error too: the usual one is that the author edited the post in the meantime.
      qc.invalidateQueries({ queryKey: ["openReports"] });
      qc.invalidateQueries({ queryKey: ["discussion", r.course_id] });
    }
  };

  return (
    <Page crumbs={[{ label: "Steward" }, { label: "Reported posts" }]} width="narrow">
      <div className="space-y-8">
        <PageTitle
          title="Reported posts"
          description="Posts learners have flagged in course discussions. Hide a post to remove it for learners, or dismiss the reports if it’s fine."
          meta={
            !isLoading && (
              <span className="tabular-nums">
                {total} reported {total === 1 ? "post" : "posts"}
              </span>
            )
          }
        />
        {isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : total === 0 ? (
          <EmptyState title="Nothing to review">No open reports. New ones also arrive by email.</EmptyState>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xs border">
            {reports.map((r) => (
              <li key={r.post_id} className="space-y-3 px-4 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
                  <Link
                    href={`/courses/${r.course_id}/discussion`}
                    className="inline-flex items-center gap-2 font-medium hover:underline"
                  >
                    {r.course_title} <ArrowRight className="size-4" />
                  </Link>
                  <span className="text-muted-foreground">
                    {r.count} {r.count === 1 ? "report" : "reports"} · {timeAgo(r.reported_date)}
                  </span>
                </div>
                <blockquote className="border-l-2 pl-3 text-sm">
                  <p className="flex flex-wrap items-center gap-2 text-muted-foreground">
                    {r.author_name || "Learner"} wrote:
                    {r.hidden && (
                      <Badge variant="soft">
                        <EyeOff /> Hidden
                      </Badge>
                    )}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap break-words leading-relaxed">{r.body}</p>
                </blockquote>
                {r.reported_bodies
                  .filter((body) => body !== r.body)
                  .map((body) => (
                    <blockquote key={body} className="border-l-2 border-destructive pl-3 text-sm">
                      <p className="text-muted-foreground">When reported, before an edit, it said:</p>
                      <p className="mt-1 whitespace-pre-wrap break-words leading-relaxed">{body}</p>
                    </blockquote>
                  ))}
                {r.reasons.length > 0 && (
                  <ul className="space-y-1 text-sm text-muted-foreground">
                    {r.reasons.map((reason, i) => (
                      <li key={i} className="break-words">
                        “{reason}”
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant={r.hidden ? "outline" : "destructive"}
                    onClick={() => act(r, !r.hidden)}
                    disabled={busy === r.post_id}
                  >
                    {busy === r.post_id ? (
                      <Loader2 className="animate-spin" />
                    ) : r.hidden ? (
                      <Eye />
                    ) : (
                      <EyeOff />
                    )}{" "}
                    {r.hidden ? "Restore post" : "Hide post"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => act(r, r.hidden)}
                    disabled={busy === r.post_id}
                  >
                    Dismiss reports
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pager page={page} total={total} onPage={setPage} />
      </div>
    </Page>
  );
}
