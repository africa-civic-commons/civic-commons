import React from "react";
import { FileText, Headphones, Video } from "@/components/icons";
import { cn } from "@/lib/utils";

export const FORMATS = {
  video: { label: "Video", Icon: Video },
  audio: { label: "Audio", Icon: Headphones },
  text: { label: "Text", Icon: FileText },
};

export const lessonFormats = (l) =>
  [
    l.video_url && "video",
    (l.audio_url || l.audio_tracks?.length > 0) && "audio",
    l.content && "text",
  ].filter(Boolean);

export const courseFormats = (lessons) => {
  const found = new Set(lessons.flatMap(lessonFormats));
  return Object.keys(FORMATS).filter((f) => found.has(f));
};

/** Icons for the ways a lesson or course can be taken; the names are in tooltips and for screen readers. */
export default function Formats({ formats = [], className }) {
  if (!formats.length) return null;
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5", className)}>
      {formats.map((f) => {
        const { label, Icon } = FORMATS[f];
        return (
          <span key={f} title={label} className="inline-flex">
            <Icon className="size-4" aria-hidden="true" />
            <span className="sr-only">{label}</span>
          </span>
        );
      })}
    </span>
  );
}
