import React from "react";
import Link from "next/link";
import { Award, ChevronDown } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** "Your progress" in the lesson header: an award inside a ring that fills up, with the count in a menu. */
export default function CourseProgress({ courseId, done, total, certificateId }) {
  const count = `${done} of ${total} lessons complete`;
  const finished = total > 0 && done >= total;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="px-1.5" aria-label={`Your progress: ${count}`}>
          <span className="relative flex size-7 items-center justify-center">
            <svg
              viewBox="0 0 28 28"
              fill="none"
              strokeWidth="2"
              className="absolute inset-0 !size-full -rotate-90"
            >
              <circle cx="14" cy="14" r="13" className="stroke-border" />
              {done > 0 && (
                <circle
                  cx="14"
                  cy="14"
                  r="13"
                  pathLength="100"
                  strokeDasharray={`${Math.min(done / total, 1) * 100} 100`}
                  className="stroke-brand transition-[stroke-dasharray] duration-500"
                />
              )}
            </svg>
            <Award className={finished ? "size-4 text-brand" : "size-4 text-muted-foreground"} />
          </span>
          <span className="hidden sm:inline">Your progress</span>
          <ChevronDown className="hidden sm:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <div className="px-2 py-1.5 text-sm">
          <p className="font-bold tabular-nums">{count}</p>
          {!certificateId && (
            <p className="mt-1 text-muted-foreground">
              {finished
                ? "Pass the final quiz to get your certificate."
                : "Finish every lesson and pass the final quiz to get your certificate."}
            </p>
          )}
        </div>
        {(certificateId || finished) && (
          <DropdownMenuItem asChild>
            <Link href={certificateId ? `/certificates/${certificateId}` : `/courses/${courseId}/quiz`}>
              {certificateId ? "View certificate" : "Take the final quiz"}
            </Link>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
