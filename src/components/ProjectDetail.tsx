import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Code2,
  FileJson,
  FolderOpen,
  Music,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { StudioProject, UploadedTargetDraft } from '../types';
import { formatDurationCompact, formatTimeSec } from '../lib/amXmlParser';
import { generateCapCutDraft } from '../lib/capcutGenerator';
import { TimelinePreview } from './TimelinePreview';
import { JsonViewer } from './JsonViewer';
import { ExportModal } from './ExportModal';

interface ProjectDetailProps {
  project: StudioProject;
  replacedFiles: Map<string, File>;
  targetDraft: UploadedTargetDraft | null;
  onBack: () => void;
  onReplaceMedia: (slotId: string, file: File) => void;
  onClearMedia: (slotId: string) => void;
  onReplaceSound: (soundId: string, file: File) => void;
  onClearSound: (soundId: string) => void;
  onTargetDraftNameChange: (name: string) => void;
  onUploadTargetDraft: (draft: UploadedTargetDraft | null) => void;
}

const SLOT_COLORS = [
  'from-[#26386D] to-[#13192C]',
  'from-[#3B265F] to-[#17152B]',
  'from-[#18444D] to-[#111C26]',
  'from-[#472A39] to-[#171524]',
];

export function ProjectDetail({
  project,
  replacedFiles,
  targetDraft,
  onBack,
  onReplaceMedia,
  onClearMedia,
  onReplaceSound,
  onClearSound,
  onTargetDraftNameChange,
  onUploadTargetDraft,
}: ProjectDetailProps) {
  const [rightTab, setRightTab] = useState<'preview' | 'json'>('preview');
  const [exportOpen, setExportOpen] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const targetDraftInputRef = useRef<HTMLInputElement | null>(null);
  const slotInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const soundInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const conversion = useMemo(
    () => generateCapCutDraft(project, targetDraft, project.targetDraftName),
    [project, targetDraft]
  );

  const replacedCount = project.scene.mediaSlots.filter((s) => Boolean(s.replacementName)).length;
  const totalSlots = project.scene.mediaSlots.length;

  function handleTargetDraftUpload(file: File) {
    setDraftError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const parsed = JSON.parse(text) as Record<string, unknown>;
        if (!parsed || typeof parsed !== 'object') {
          throw new Error('Isi file bukan objek JSON yang valid.');
        }
        const draftId = typeof parsed.id === 'string' ? parsed.id : '';
        const draftName =
          typeof parsed.name === 'string' && parsed.name.trim()
            ? parsed.name.trim()
            : file.name.replace(/\.json$/i, '');
        const canvas = parsed.canvas_config as { width?: number; height?: number } | undefined;
        const platform = parsed.platform as { app_version?: string } | undefined;

        onUploadTargetDraft({
          fileName: file.name,
          draftName,
          draftId,
          raw: parsed,
          canvasWidth: canvas?.width,
          canvasHeight: canvas?.height,
          appVersion: platform?.app_version,
        });
        onTargetDraftNameChange(draftName);
      } catch {
        setDraftError('File draft_content.json tidak valid. Pastikan Anda memilih file JSON dari folder proyek CapCut.');
      }
    };
    reader.readAsText(file);
  }

  return (
    <div className="flex flex-col gap-5 pb-28">
      {/* Header matching video back bar */}
      <div className="flex items-center justify-between gap-4 pb-3 border-b border-[#1E2438]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Kembali ke daftar proyek"
            className="h-10 w-10 rounded-xl bg-[#161B2D] hover:bg-[#1F2640] text-slate-200 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-semibold text-white truncate">
              {project.title}
            </h1>
            <p className="text-xs text-slate-400 tabular-nums">
              {project.scene.width}x{project.scene.height} ({project.scene.aspectRatioLabel})
              <span className="mx-1.5" aria-hidden="true">·</span>
              {project.scene.fps} fps
              <span className="mx-1.5" aria-hidden="true">·</span>
              {formatDurationCompact(project.scene.durationMs)}
              <span className="mx-1.5" aria-hidden="true">·</span>
              {project.scene.totalKeyframes} keyframe
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExportOpen(true)}
          className="hidden sm:inline-flex items-center justify-center min-h-[42px] px-5 py-2 rounded-xl bg-[#B8C7FF] hover:bg-[#CAD6FF] text-[#0F172A] text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Export
        </button>
      </div>

      {/* Warnings if non-AM generic XML */}
      {project.scene.warnings.map((w, i) => (
        <div
          key={i}
          className="flex items-start gap-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 text-xs text-amber-100 leading-relaxed"
        >
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>{w}</span>
        </div>
      ))}

      {/* Main 2-column responsive workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left column: Target Draft + Media yang Dipakai + Sound (matches video) */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          {/* TARGET DRAFT CAPCUT */}
          <section className="rounded-2xl bg-[#151929] border border-[#232A42] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-300 tracking-wide">
                Target Draft CapCut
              </h2>
              {targetDraft && (
                <button
                  type="button"
                  onClick={() => onUploadTargetDraft(null)}
                  className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              )}
            </div>

            <div className="flex flex-col gap-2.5">
              <input
                type="text"
                value={project.targetDraftName}
                onChange={(e) => onTargetDraftNameChange(e.target.value)}
                aria-label="Nama target draft CapCut"
                placeholder="Contoh: 1205-02"
                className="w-full min-h-[44px] rounded-xl bg-[#0D101B] border border-[#2C3554] focus:border-[#4F7CF7] focus:outline-none px-3.5 py-2.5 text-sm font-medium text-white"
              />

              <input
                ref={targetDraftInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleTargetDraftUpload(file);
                  e.target.value = '';
                }}
              />

              <button
                type="button"
                onClick={() => targetDraftInputRef.current?.click()}
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#1D2338] hover:bg-[#272F4A] text-xs font-medium text-slate-200 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <FileJson className="w-4 h-4 text-[#93B4FF]" />
                {targetDraft
                  ? `Draft terhubung: ${targetDraft.fileName}`
                  : 'Pilih draft_content.json CapCut (opsional)'}
              </button>

              {draftError && (
                <p className="text-xs text-red-300">{draftError}</p>
              )}
            </div>
          </section>

          {/* MEDIA YANG DIPAKAI */}
          <section className="rounded-2xl bg-[#151929] border border-[#232A42] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-300 tracking-wide">
                Media yang Dipakai
              </h2>
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                {totalSlots} slot
              </span>
            </div>

            {totalSlots === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                Tidak ditemukan slot foto/video dalam file XML ini.
              </p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {project.scene.mediaSlots.map((slot, i) => (
                  <div
                    key={slot.id}
                    className="flex items-center gap-3 p-2.5 rounded-xl bg-[#0F1320] border border-[#222940]"
                  >
                    <input
                      ref={(el) => {
                        slotInputRefs.current[slot.id] = el;
                      }}
                      type="file"
                      accept={slot.kind === 'video' ? 'video/*,image/*' : 'image/*,video/*'}
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) onReplaceMedia(slot.id, file);
                        e.target.value = '';
                      }}
                    />

                    {/* Slot thumbnail */}
                    <div className="h-12 w-12 rounded-lg overflow-hidden bg-[#181E33] shrink-0 border border-[#2B3350]">
                      {slot.replacementUrl ? (
                        slot.kind === 'video' ? (
                          <video
                            src={slot.replacementUrl}
                            className="w-full h-full object-cover"
                            muted
                          />
                        ) : (
                          <img
                            src={slot.replacementUrl}
                            alt={slot.label}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        )
                      ) : (
                        <div
                          className={`w-full h-full bg-gradient-to-br ${SLOT_COLORS[i % SLOT_COLORS.length]} flex items-center justify-center`}
                        >
                          <span className="text-xs font-mono font-semibold text-white/90 tabular-nums">
                            {String(slot.index).padStart(2, '0')}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Slot info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-medium text-white truncate">
                        <span>{slot.label}</span>
                        <span className="text-xs font-mono text-slate-400 tabular-nums">
                          [{formatTimeSec(slot.startMs)} - {formatTimeSec(slot.endMs)}]
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] font-mono text-slate-400 truncate">
                        {slot.replacementName ? (
                          <span className="text-emerald-300">Diganti: {slot.replacementName}</span>
                        ) : (
                          <span>Mapped: {slot.mappedHash.slice(0, 14)}</span>
                        )}
                      </div>
                    </div>

                    {/* Browse / Clear controls */}
                    <div className="flex items-center gap-1 shrink-0">
                      {slot.replacementName && (
                        <button
                          type="button"
                          aria-label={`Hapus pengganti ${slot.label}`}
                          onClick={() => onClearMedia(slot.id)}
                          className="h-9 w-9 rounded-lg text-slate-400 hover:text-red-300 hover:bg-red-500/10 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => slotInputRefs.current[slot.id]?.click()}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#202740] hover:bg-[#2A3354] text-xs font-medium text-slate-100 whitespace-nowrap transition-colors cursor-pointer"
                      >
                        Browse
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 flex items-center gap-2 text-xs text-slate-400">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="tabular-nums">
                {replacedCount > 0
                  ? `${replacedCount}/${totalSlots} slot diganti dengan media lokal`
                  : `${totalSlots} slot siap dipetakan ke draft CapCut`}
              </span>
            </div>
          </section>

          {/* SOUND */}
          <section className="rounded-2xl bg-[#151929] border border-[#232A42] p-4 flex flex-col gap-3">
            <h2 className="text-xs font-semibold text-slate-300 tracking-wide">
              Sound
            </h2>

            {project.scene.soundSlots.length === 0 ? (
              <p className="text-xs text-slate-400">
                Tidak ada track audio di dalam XML ini.
              </p>
            ) : (
              project.scene.soundSlots.map((snd) => (
                <div
                  key={snd.id}
                  className="flex items-center gap-3 p-3 rounded-xl bg-[#0F1320] border border-[#222940]"
                >
                  <input
                    ref={(el) => {
                      soundInputRefs.current[snd.id] = el;
                    }}
                    type="file"
                    accept="audio/*,.mp3,.wav,.m4a"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) onReplaceSound(snd.id, file);
                      e.target.value = '';
                    }}
                  />
                  <div className="h-10 w-10 rounded-lg bg-teal-500/15 text-teal-300 flex items-center justify-center shrink-0">
                    <Music className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-white truncate">
                      {snd.replacementName || snd.label}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 tabular-nums mt-0.5">
                      Durasi {formatDurationCompact(snd.durationMs)}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      Posisi {formatDurationCompact(snd.startMs)} - {formatDurationCompact(snd.startMs + snd.durationMs)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {snd.replacementName && (
                      <button
                        type="button"
                        aria-label="Hapus audio lokal"
                        onClick={() => onClearSound(snd.id)}
                        className="h-9 w-9 rounded-lg text-slate-400 hover:text-red-300 hover:bg-red-500/10 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => soundInputRefs.current[snd.id]?.click()}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#202740] hover:bg-[#2A3354] text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Browse
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>
        </div>

        {/* Right column: Pratinjau Timeline & JSON Inspector */}
        <div className="lg:col-span-7 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#131726] border border-[#232A42]">
              <button
                type="button"
                onClick={() => setRightTab('preview')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  rightTab === 'preview'
                    ? 'bg-[#252D47] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Play className="w-3.5 h-3.5" />
                Pratinjau Timeline
              </button>
              <button
                type="button"
                onClick={() => setRightTab('json')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  rightTab === 'json'
                    ? 'bg-[#252D47] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                JSON Inspector
              </button>
            </div>

            <div className="hidden sm:flex items-center gap-2 text-xs font-mono text-slate-400 tabular-nums">
              <span>{conversion.stats.tracks} track</span>
              <span aria-hidden="true">·</span>
              <span>{conversion.stats.effects} efek</span>
            </div>
          </div>

          {rightTab === 'preview' ? (
            <TimelinePreview scene={project.scene} />
          ) : (
            <JsonViewer
              draftContent={conversion.draftContent}
              draftMetaInfo={conversion.draftMetaInfo}
              rawXml={project.rawXml}
              projectTitle={project.title}
            />
          )}
        </div>
      </div>

      {/* Bottom sticky action bar (matching video Kembali + Export buttons) */}
      <div className="fixed bottom-0 inset-x-0 z-30 bg-[#0D101B]/95 backdrop-blur-md border-t border-[#1E2438] sm:static sm:bg-transparent sm:border-t-0 sm:p-0 px-4 py-3">
        <div className="max-w-7xl mx-auto flex items-center gap-3 sm:justify-end">
          <button
            type="button"
            onClick={onBack}
            className="flex-1 sm:flex-none min-h-[46px] px-6 py-2.5 rounded-2xl border border-[#2C3554] hover:bg-[#1B2135] text-sm font-medium text-slate-100 transition-colors cursor-pointer"
          >
            Kembali
          </button>
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="flex-1 sm:flex-none min-h-[46px] px-8 py-2.5 rounded-2xl bg-[#B8C7FF] hover:bg-[#CAD6FF] text-sm font-semibold text-[#0F172A] transition-colors cursor-pointer"
          >
            Export
          </button>
        </div>
      </div>

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        project={project}
        conversion={conversion}
        replacedFiles={replacedFiles}
        draftName={project.targetDraftName || project.title}
        isInjectedTarget={Boolean(targetDraft)}
      />
    </div>
  );
}
