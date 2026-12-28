import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { AMKeyframe, AMMediaSlot, ParsedAMScene } from '../types';
import { formatTimeSec } from '../lib/amXmlParser';

interface TimelinePreviewProps {
  scene: ParsedAMScene;
}

function interpolateKeyframes(kfs: AMKeyframe[], localMs: number, fallback: number): number {
  if (!kfs || kfs.length === 0) return fallback;
  if (localMs <= kfs[0].timeMs) return kfs[0].value[0] ?? fallback;
  const last = kfs[kfs.length - 1];
  if (localMs >= last.timeMs) return last.value[0] ?? fallback;

  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (localMs >= a.timeMs && localMs <= b.timeMs) {
      const span = Math.max(1, b.timeMs - a.timeMs);
      const t = (localMs - a.timeMs) / span;
      // Smooth ease curve approximation when AM uses cubicBezier
      const eased = a.easing?.toLowerCase().includes('cubic')
        ? t < 0.5
          ? 2 * t * t
          : 1 - Math.pow(-2 * t + 2, 2) / 2
        : t;
      const va = a.value[0] ?? fallback;
      const vb = b.value[0] ?? va;
      return va + (vb - va) * eased;
    }
  }
  return fallback;
}

const SLOT_GRADIENTS = [
  'from-[#1E2B58] via-[#1B3A5C] to-[#11192E]',
  'from-[#2D1F4F] via-[#3A2352] to-[#141428]',
  'from-[#14363E] via-[#1A3F4A] to-[#0E1922]',
  'from-[#3A252E] via-[#2B1F3A] to-[#111322]',
];

export function TimelinePreview({ scene }: TimelinePreviewProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);
  const [muted, setMuted] = useState(false);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const primaryAudio = scene.soundSlots.find((s) => Boolean(s.replacementUrl));
  const totalMs = Math.max(1000, scene.durationMs);

  useEffect(() => {
    setCurrentMs(0);
    setIsPlaying(false);
  }, [scene.title, scene.durationMs]);

  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      lastTickRef.current = null;
      audioRef.current?.pause();
      return;
    }

    if (audioRef.current && primaryAudio?.replacementUrl) {
      audioRef.current.currentTime = Math.min(currentMs / 1000, audioRef.current.duration || currentMs / 1000);
      audioRef.current.muted = muted;
      audioRef.current.play().catch(() => {});
    }

    const tick = (now: number) => {
      if (lastTickRef.current === null) {
        lastTickRef.current = now;
      }
      const delta = now - lastTickRef.current;
      lastTickRef.current = now;

      setCurrentMs((prev) => {
        const next = prev + delta;
        if (next >= totalMs) {
          setIsPlaying(false);
          return totalMs;
        }
        return next;
      });

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, totalMs, primaryAudio?.replacementUrl, muted]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = muted;
    }
  }, [muted]);

  const activeSlot: AMMediaSlot | undefined = useMemo(() => {
    const exact = scene.mediaSlots.find((s) => currentMs >= s.startMs && currentMs < s.endMs);
    if (exact) return exact;
    if (currentMs >= totalMs && scene.mediaSlots.length > 0) {
      return scene.mediaSlots[scene.mediaSlots.length - 1];
    }
    return scene.mediaSlots[0];
  }, [scene.mediaSlots, currentMs, totalMs]);

  const slotTransform = useMemo(() => {
    if (!activeSlot) {
      return { x: 0, y: 0, scaleX: 1, scaleY: 1, rot: 0, opacity: 1 };
    }
    const localMs = Math.max(0, currentMs - activeSlot.startMs);
    return {
      x: interpolateKeyframes(activeSlot.keyframes.positionX, localMs, 0) * 60,
      y: interpolateKeyframes(activeSlot.keyframes.positionY, localMs, 0) * 60,
      scaleX: interpolateKeyframes(activeSlot.keyframes.scaleX, localMs, 1),
      scaleY: interpolateKeyframes(activeSlot.keyframes.scaleY, localMs, 1),
      rot: interpolateKeyframes(activeSlot.keyframes.rotation, localMs, 0),
      opacity: interpolateKeyframes(activeSlot.keyframes.opacity, localMs, activeSlot.opacity),
    };
  }, [activeSlot, currentMs]);

  const activeTexts = useMemo(() => {
    return scene.textLayers
      .filter((t) => currentMs >= t.startMs && currentMs <= t.endMs)
      .map((t) => {
        const localMs = Math.max(0, currentMs - t.startMs);
        return {
          ...t,
          liveOpacity: interpolateKeyframes(t.keyframes.opacity, localMs, t.opacity),
          liveScale: interpolateKeyframes(t.keyframes.scaleX, localMs, 1),
        };
      });
  }, [scene.textLayers, currentMs]);

  function handleScrub(valueMs: number) {
    setCurrentMs(valueMs);
    if (audioRef.current && primaryAudio?.replacementUrl) {
      audioRef.current.currentTime = valueMs / 1000;
    }
  }

  function handleTogglePlay() {
    if (currentMs >= totalMs) {
      setCurrentMs(0);
    }
    setIsPlaying((p) => !p);
  }

  const aspectClass =
    scene.aspectRatioLabel === '16:9'
      ? 'aspect-video max-w-[420px]'
      : scene.aspectRatioLabel === '1:1'
        ? 'aspect-square max-w-[290px]'
        : 'aspect-[9/16] max-w-[240px]';

  const progressPct = Math.min(100, (currentMs / totalMs) * 100);
  const activeEffectLabels = activeSlot?.effects.map((e) => e.capcutName).join(' · ') || 'Tanpa efek';

  return (
    <div className="flex flex-col gap-4 rounded-2xl bg-[#131726] border border-[#232A42] p-4">
      {primaryAudio?.replacementUrl && (
        <audio ref={audioRef} src={primaryAudio.replacementUrl} preload="metadata" />
      )}

      {/* Canvas frame */}
      <div className="flex flex-col items-center justify-center rounded-xl bg-[#0A0D16] py-5 px-4 border border-[#1E2438]">
        <div
          className={`relative w-full ${aspectClass} rounded-xl overflow-hidden bg-[#0D101B] border border-[#2B3350] shadow-lg`}
        >
          {activeSlot ? (
            <div
              className="absolute inset-0 will-change-transform"
              style={{
                transform: `translate3d(${slotTransform.x}px, ${slotTransform.y}px, 0) scale(${slotTransform.scaleX}, ${slotTransform.scaleY}) rotate(${slotTransform.rot}deg)`,
                opacity: slotTransform.opacity,
              }}
            >
              {activeSlot.replacementUrl ? (
                activeSlot.kind === 'video' ? (
                  <video
                    src={activeSlot.replacementUrl}
                    className="w-full h-full object-cover"
                    muted
                    playsInline
                  />
                ) : (
                  <img
                    src={activeSlot.replacementUrl}
                    alt={activeSlot.label}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                )
              ) : (
                <div
                  className={`w-full h-full bg-gradient-to-br ${SLOT_GRADIENTS[(activeSlot.index - 1) % SLOT_GRADIENTS.length]} flex flex-col items-center justify-center p-4 text-center`}
                >
                  <span className="text-2xl font-semibold text-white/90 tabular-nums">
                    {String(activeSlot.index).padStart(2, '0')}
                  </span>
                  <span className="mt-1 text-xs font-medium text-white/80">
                    {activeSlot.label}
                  </span>
                  <span className="mt-1 text-[11px] font-mono text-slate-300/75 tabular-nums">
                    {formatTimeSec(activeSlot.startMs)} - {formatTimeSec(activeSlot.endMs)}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-slate-400 px-4 text-center">
              Tidak ada layer media pada XML ini.
            </div>
          )}

          {/* Overlay text layers */}
          {activeTexts.map((txt) => (
            <div
              key={txt.id}
              className="pointer-events-none absolute inset-x-3 flex justify-center"
              style={{
                top: `${Math.max(12, Math.min(82, 50 + txt.positionY * 42))}%`,
                opacity: txt.liveOpacity,
                transform: `translateY(-50%) scale(${txt.liveScale})`,
              }}
            >
              <span
                className="text-sm font-semibold text-center drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)] leading-snug"
                style={{ color: txt.color }}
              >
                {txt.content}
              </span>
            </div>
          ))}

          {/* Bottom scrim readout */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/80 via-black/35 to-transparent flex items-end justify-between px-3 pb-2">
            <span className="text-[11px] font-mono text-white/90 tabular-nums">
              {scene.aspectRatioLabel}
            </span>
            <span className="text-[11px] font-mono text-white/90 tabular-nums">
              {scene.fps} fps
            </span>
          </div>
        </div>

        <div className="mt-3 text-xs text-slate-400 text-center">
          <span className="text-slate-200 font-medium">{activeSlot?.label || '—'}</span>
          <span className="mx-1.5" aria-hidden="true">·</span>
          <span>{activeEffectLabels}</span>
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleTogglePlay}
          aria-label={isPlaying ? 'Jeda pratinjau' : 'Putar pratinjau'}
          className="h-10 w-10 rounded-xl bg-[#4F7CF7] hover:bg-[#3F6BE8] text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
        </button>

        <button
          type="button"
          onClick={() => {
            setIsPlaying(false);
            handleScrub(0);
          }}
          aria-label="Ulangi dari awal"
          className="h-10 w-10 rounded-xl bg-[#1D2338] hover:bg-[#272F4A] text-slate-200 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        <div className="flex-1 flex flex-col gap-1 min-w-0">
          <input
            type="range"
            min={0}
            max={totalMs}
            step={20}
            value={Math.min(currentMs, totalMs)}
            onChange={(e) => handleScrub(Number(e.target.value))}
            aria-label="Posisi timeline"
            className="w-full accent-[#4F7CF7] h-1.5 cursor-pointer"
          />
          <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
            <span>{formatTimeSec(currentMs)}</span>
            <span>{formatTimeSec(totalMs)}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setMuted((m) => !m)}
          disabled={!primaryAudio?.replacementUrl}
          aria-label={muted ? 'Nyalakan suara' : 'Bisukan suara'}
          className="h-10 w-10 rounded-xl bg-[#1D2338] hover:bg-[#272F4A] disabled:opacity-40 text-slate-200 flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
      </div>

      {/* Multi-track timeline bars */}
      <div className="flex flex-col gap-2 pt-2 border-t border-[#232A42]">
        <div className="relative flex flex-col gap-1.5">
          {/* Playhead line */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 w-px bg-white/90 z-10"
            style={{ left: `${progressPct}%` }}
          />

          {/* Video/Foto track */}
          <div className="relative h-7 rounded-lg bg-[#0D101B] overflow-hidden">
            {scene.mediaSlots.map((slot) => {
              const left = (slot.startMs / totalMs) * 100;
              const width = Math.max(2, ((slot.endMs - slot.startMs) / totalMs) * 100);
              return (
                <button
                  key={slot.id}
                  type="button"
                  onClick={() => handleScrub(slot.startMs)}
                  title={`${slot.label} (${formatTimeSec(slot.startMs)} - ${formatTimeSec(slot.endMs)})`}
                  style={{ left: `${left}%`, width: `${width}%` }}
                  className={`absolute top-0.5 bottom-0.5 rounded-md border text-[10px] font-medium px-1.5 truncate text-left transition-colors cursor-pointer ${
                    activeSlot?.id === slot.id
                      ? 'bg-[#4F7CF7]/35 border-[#7DA2FF] text-white'
                      : 'bg-[#212A46] border-[#2E3A5E] text-slate-200 hover:bg-[#2B375C]'
                  }`}
                >
                  {slot.label}
                </button>
              );
            })}
          </div>

          {/* Effect track */}
          {scene.totalEffects > 0 && (
            <div className="relative h-5 rounded-md bg-[#0D101B] overflow-hidden">
              {scene.mediaSlots
                .filter((s) => s.effects.length > 0)
                .map((slot) => {
                  const left = (slot.startMs / totalMs) * 100;
                  const width = Math.max(2, ((slot.endMs - slot.startMs) / totalMs) * 100);
                  return (
                    <div
                      key={`fx-${slot.id}`}
                      style={{ left: `${left}%`, width: `${width}%` }}
                      className="absolute top-0.5 bottom-0.5 rounded bg-violet-500/30 border border-violet-400/40 text-[10px] text-violet-100 px-1.5 truncate leading-4"
                    >
                      {slot.effects.map((e) => e.capcutName).join(', ')}
                    </div>
                  );
                })}
            </div>
          )}

          {/* Audio track */}
          {scene.soundSlots.length > 0 && (
            <div className="relative h-5 rounded-md bg-[#0D101B] overflow-hidden">
              {scene.soundSlots.map((snd) => {
                const left = (snd.startMs / totalMs) * 100;
                const width = Math.max(4, (snd.durationMs / totalMs) * 100);
                return (
                  <div
                    key={snd.id}
                    style={{ left: `${left}%`, width: `${Math.min(100 - left, width)}%` }}
                    className="absolute top-0.5 bottom-0.5 rounded bg-teal-500/25 border border-teal-400/35 text-[10px] text-teal-100 px-1.5 truncate leading-4"
                  >
                    {snd.replacementName || snd.label}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
