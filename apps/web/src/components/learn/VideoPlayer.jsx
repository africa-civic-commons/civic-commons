import React from "react";
import { toEmbedUrl } from "@/lib/civic";
import { Play } from "@/components/icons";
import { Badge } from "@/components/ui/badge";

export default function VideoPlayer({ url, title, minutes }) {
  const v = toEmbedUrl(url);
  if (!v) return null;
  return (
    <section aria-label="Lesson video" className="overflow-hidden rounded-xs border">
      <div className="flex items-center justify-between gap-3 border-b bg-accent px-4 py-3">
        <p className="flex items-center gap-2 text-sm font-medium">
          <Play className="size-4 text-brand" /> Lesson video
        </p>
        {minutes && <Badge variant="brand">{minutes} min lesson</Badge>}
      </div>
      <div className="aspect-video bg-brand">
        {v.type === "iframe" ? (
          <iframe
            src={v.src}
            title={title ? `Video: ${title}` : "Lesson video"}
            className="h-full w-full"
            allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <video src={v.src} controls preload="metadata" className="h-full w-full" />
        )}
      </div>
    </section>
  );
}
