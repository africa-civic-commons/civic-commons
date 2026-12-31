import React, { useRef, useState } from "react";
import { toEmbedUrl } from "@/lib/civic";
import { ArrowUpRight, Download, Headphones, Pause, Play } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const SPEEDS = [1, 1.25, 1.5, 0.75];
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const onDark = "text-brand-foreground hover:bg-brand-foreground/10";

/** The lesson spoken in other languages: pick one, and the shared player switches to it. */
export default function AudioLanguages({ tracks }) {
  const audio = useRef(null);
  const [current, setCurrent] = useState(0);
  const [picked, setPicked] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  if (!tracks?.length) return null;
  const track = tracks[current];
  const file = toEmbedUrl(track.url).type === "file";

  // A rejected play() is either interrupted by a language switch or reported by onError.
  const play = () => audio.current?.play().catch(() => {});
  const pick = (i) => {
    if (i === current) return play();
    setCurrent(i);
    setPicked(true);
    setPlaying(false);
    setFailed(false);
    setTime(0);
    setDuration(0);
  };
  const seek = (e) => {
    audio.current.currentTime = e.target.value;
    setTime(Number(e.target.value));
  };
  const changeSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    audio.current.playbackRate = next;
    setSpeed(next);
  };

  return (
    <section aria-label="Listen in your language" className="overflow-hidden rounded-xs border">
      <h2 className="flex items-center gap-2 border-b bg-accent px-4 py-3 text-sm font-medium">
        <Headphones className="size-4 text-brand" /> Listen in your language
      </h2>
      <div className="space-y-6 bg-brand px-4 py-5 text-brand-foreground">
        {tracks.length > 1 && (
          <div role="group" aria-label="Language" className="flex flex-wrap gap-2">
            {tracks.map((t, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={i === current}
                onClick={() => pick(i)}
                className={cn(
                  "h-8 rounded-full border px-3.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-brand",
                  i === current
                    ? "border-brand-foreground bg-brand-foreground text-brand"
                    : "border-brand-foreground/30 hover:bg-brand-foreground/10",
                )}
              >
                {t.language}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-4">
          {file && (
            <button
              type="button"
              aria-label={`${playing ? "Pause" : "Play"} ${track.language}`}
              onClick={() => (playing ? audio.current.pause() : play())}
              className="grid size-14 shrink-0 place-items-center rounded-full bg-brand-foreground text-brand outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-brand-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-brand motion-reduce:transition-none"
            >
              {playing ? (
                <Pause className="size-6 fill-current" />
              ) : (
                <Play className="size-6 translate-x-px fill-current" />
              )}
            </button>
          )}
          <div className="min-w-0 flex-1">
            <p className="type-heading">{track.language}</p>
            <p className="text-sm text-brand-foreground/70" role="status">
              {failed ? "This recording couldn't be played." : track.title}
            </p>
          </div>
          {file ? (
            <div className="flex shrink-0 items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                className={cn(onDark, "min-w-12 tabular-nums")}
                aria-label={`Playback speed ${speed}x`}
                onClick={changeSpeed}
              >
                {speed}x
              </Button>
              <Button asChild variant="ghost" size="icon-sm" className={onDark}>
                <a
                  href={track.url}
                  download
                  aria-label={`Download the ${track.language} audio`}
                  title="Download"
                >
                  <Download />
                </a>
              </Button>
            </div>
          ) : (
            <Button asChild variant="outline" size="sm" className="shrink-0 text-brand">
              <a href={track.url} target="_blank" rel="noreferrer">
                Open recording <ArrowUpRight />
              </a>
            </Button>
          )}
        </div>
        {file && (
          <div className="flex items-center gap-3 text-xs tabular-nums text-brand-foreground/70">
            <span>{clock(time)}</span>
            <input
              type="range"
              min={0}
              max={duration || 1}
              step="any"
              value={time}
              disabled={!duration}
              onChange={seek}
              aria-label="Position"
              aria-valuetext={`${clock(time)} of ${clock(duration)}`}
              className="audio-range flex-1"
              style={{ "--played": `${duration ? (time / duration) * 100 : 0}%` }}
            />
            <span>{duration ? clock(duration) : "-:--"}</span>
            <audio
              key={current}
              ref={audio}
              src={track.url}
              preload="metadata"
              autoPlay={picked}
              onLoadedMetadata={(e) => {
                e.target.playbackRate = speed;
                // Streams and some recorded files report no length, so they can't be scrubbed.
                if (Number.isFinite(e.target.duration)) setDuration(e.target.duration);
              }}
              onTimeUpdate={(e) => setTime(e.target.currentTime)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onError={() => {
                setPlaying(false);
                setFailed(true);
              }}
            />
          </div>
        )}
      </div>
    </section>
  );
}
