import React, { useId, useState } from "react";
import { toast } from "sonner";
import { api } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Plus, Trash2, Upload, Loader2 } from "@/components/icons";

// Suggestions only; authors can type any language.
const AUDIO_LANGUAGES = [
  "Asante Twi",
  "Akuapem Twi",
  "Fante",
  "Wassa",
  "Bono",
  "Nzema",
  "Ga",
  "Ewe",
  "Dagbani",
  "Hausa",
];

export default function LessonEditor({ lesson, index, onChange, onRemove }) {
  const [uploading, setUploading] = useState(null);
  const listId = useId();
  const tracks = lesson.audio_tracks || [];
  const setTracks = (audio_tracks) => onChange({ ...lesson, audio_tracks });
  const setTrack = (i, patch) => setTracks(tracks.map((t, n) => (n === i ? { ...t, ...patch } : t)));

  const upload = async (field, file, save) => {
    if (!file) return;
    setUploading(field);
    try {
      const { file_url } = await api.upload(file);
      save(file_url);
    } catch (err) {
      toast.error(`Upload failed: ${err.message}`);
    } finally {
      setUploading(null);
    }
  };

  const media = (
    field,
    placeholder,
    accept,
    value = lesson[field],
    save = (url) => onChange({ ...lesson, [field]: url }),
  ) => (
    <div className="flex items-center gap-2">
      <Input
        value={value || ""}
        onChange={(e) => save(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      <Button asChild variant="outline" className="h-10 shrink-0 cursor-pointer">
        <label>
          {uploading === field ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}{" "}
          Upload
          <input
            type="file"
            accept={accept}
            className="hidden"
            onChange={(e) => upload(field, e.target.files?.[0], save)}
          />
        </label>
      </Button>
    </div>
  );

  return (
    <div className="space-y-2 rounded-xs border bg-background p-4">
      <div className="flex items-center gap-2">
        <span className="w-7 shrink-0 text-center text-xs tabular-nums text-muted-foreground">
          {index + 1}
        </span>
        <Input
          value={lesson.title}
          onChange={(e) => onChange({ ...lesson, title: e.target.value })}
          placeholder="Lesson title"
        />
        <Button
          variant="ghost"
          size="icon"
          onClick={onRemove}
          aria-label="Remove lesson"
          className="text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
      {media("video_url", "Video link (YouTube, Vimeo) or upload a file", "video/*")}
      {media("audio_url", "Upload an audio version (MP3, M4A or OGG) for low bandwidth, optional", "audio/*")}
      {tracks.map((t, i) => (
        <div key={i} className="space-y-2 rounded-xs border bg-muted/50 p-3">
          <div className="flex items-center gap-2">
            <Input
              value={t.language}
              onChange={(e) => setTrack(i, { language: e.target.value })}
              list={listId}
              placeholder="Language or dialect, e.g. Fante"
              aria-label={`Audio language ${i + 1}`}
            />
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setTracks(tracks.filter((_, n) => n !== i))}
              aria-label={`Remove ${t.language || "audio"} recording`}
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
          {media(`track-${i}`, "Upload the recording (MP3, M4A or OGG)", "audio/*", t.url, (url) =>
            setTrack(i, { url }),
          )}
          <Input
            value={t.title || ""}
            onChange={(e) => setTrack(i, { title: e.target.value })}
            placeholder="Lesson title in this language, optional"
            aria-label={`Title in ${t.language || "this language"}`}
          />
        </div>
      ))}
      <datalist id={listId}>
        {AUDIO_LANGUAGES.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      <Button variant="ghost" size="sm" onClick={() => setTracks([...tracks, { language: "", url: "" }])}>
        <Plus className="size-4" /> Add audio in another language
      </Button>
      {media("toolkit_url", "Toolkit learners can download (PDF or link), optional", "application/pdf")}
      {lesson.toolkit_url && (
        <Input
          value={lesson.toolkit_title || ""}
          onChange={(e) => onChange({ ...lesson, toolkit_title: e.target.value })}
          placeholder="Toolkit name, e.g. District officials contact sheet"
          aria-label="Toolkit name"
        />
      )}
      <Textarea
        value={lesson.content || ""}
        onChange={(e) => onChange({ ...lesson, content: e.target.value })}
        placeholder="Reading content (supports markdown: ## headings, - lists, **bold**)"
        rows={5}
      />
    </div>
  );
}
