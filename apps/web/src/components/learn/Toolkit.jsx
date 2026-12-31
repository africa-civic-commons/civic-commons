import React from "react";
import { Download, FileText } from "@/components/icons";

export const toolkitName = (lesson) => lesson.toolkit_title || "Lesson toolkit";

export function ToolkitLink({ lesson, ...props }) {
  // The browser only honours a file name for our own uploads; other links open in the new tab.
  const pdf = /\.pdf$/i.test(lesson.toolkit_url);
  return (
    <a
      href={lesson.toolkit_url}
      download={pdf ? `${toolkitName(lesson)}.pdf` : undefined}
      target="_blank"
      rel="noreferrer"
      {...props}
    />
  );
}

export default function Toolkit({ lesson }) {
  if (!lesson.toolkit_url) return null;
  return (
    <ToolkitLink
      lesson={lesson}
      className="flex items-center gap-4 rounded-xs border border-dashed bg-muted p-4 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xs bg-border text-brand">
        <FileText className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">Practical toolkit</span>
        <span className="block truncate text-sm text-muted-foreground">{toolkitName(lesson)}</span>
      </span>
      <Download className="size-5 shrink-0 text-brand" role="img" aria-label="Download" />
    </ToolkitLink>
  );
}
