import { useMemo, useState } from 'react';
import {
  Copy,
  Download,
  FileCode2,
  MoreVertical,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { ProjectSource, StudioProject } from '../types';
import { formatDurationCompact } from '../lib/amXmlParser';
import { formatIndonesianTimestamp } from '../lib/storage';

interface ProjectListProps {
  projects: StudioProject[];
  onOpenProject: (id: string) => void;
  onNewProject: () => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onQuickExportJson: (id: string) => void;
}

const THUMB_PALETTES = [
  'from-[#26386D] via-[#1B2A52] to-[#11172B]',
  'from-[#3B265F] via-[#281E46] to-[#121426]',
  'from-[#18444D] via-[#16313E] to-[#0E1721]',
  'from-[#472A39] via-[#2D1F36] to-[#121423]',
];

function sourceLabel(source: ProjectSource): string {
  if (source === 'link') return 'Link AM';
  if (source === 'sample') return 'Contoh XML';
  return 'File XML';
}

export function ProjectList({
  projects,
  onOpenProject,
  onNewProject,
  onDuplicateProject,
  onDeleteProject,
  onQuickExportJson,
}: ProjectListProps) {
  const [filter, setFilter] = useState<'all' | 'xml' | 'link'>('all');
  const [query, setQuery] = useState('');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((p) => {
      const matchFilter =
        filter === 'all' ||
        (filter === 'xml' && (p.source === 'xml' || p.source === 'sample')) ||
        (filter === 'link' && p.source === 'link');
      const matchQuery =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.scene.aspectRatioLabel.toLowerCase().includes(q);
      return matchFilter && matchQuery;
    });
  }, [projects, filter, query]);

  return (
    <div className="flex flex-col gap-6 pb-24">
      {/* Intro & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-5 pt-2">
        <div className="max-w-2xl">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white [text-wrap:balance]">
            Konversi Preset XML ke JSON CapCut
          </h1>
          <p className="mt-2 text-sm text-slate-400 leading-relaxed">
            Impor file XML atau link Alight Motion, ganti slot foto dan audio sesuai proyek Anda, lalu ekspor sebagai{' '}
            <span className="font-mono text-slate-200">draft_content.json</span> atau paket ZIP siap pasang di CapCut.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onNewProject}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#4F7CF7] hover:bg-[#3F6BE8] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Proyek Baru
          </button>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#1E2438]">
        <div className="flex items-center justify-between sm:justify-start gap-4">
          <div className="flex items-center gap-2 text-sm">
            <span className="font-semibold text-white">Proyek</span>
            <span className="text-slate-400 tabular-nums">{filtered.length}</span>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#131726] border border-[#232A42]">
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'xml', label: 'XML' },
                { id: 'link', label: 'Link AM' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  filter === tab.id
                    ? 'bg-[#252D47] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari proyek..."
            aria-label="Cari proyek"
            className="w-full min-h-[42px] pl-10 pr-3.5 py-2 rounded-xl bg-[#131726] border border-[#232A42] focus:border-[#4F7CF7] focus:outline-none text-sm text-white placeholder:text-slate-500"
          />
        </div>
      </div>

      {/* Project Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#131726] border border-[#232A42] px-6 py-14 flex flex-col items-center justify-center text-center">
          <div className="h-12 w-12 rounded-2xl bg-[#1D243B] text-[#93B4FF] flex items-center justify-center mb-3">
            <FileCode2 className="w-6 h-6" />
          </div>
          <h2 className="text-base font-semibold text-white">
            {projects.length === 0 ? 'Belum ada proyek' : 'Proyek tidak ditemukan'}
          </h2>
          <p className="mt-1 text-sm text-slate-400 max-w-sm">
            {projects.length === 0
              ? 'Klik Proyek Baru untuk mengimpor file .xml atau link preset Alight Motion.'
              : 'Coba ubah kata kunci pencarian atau pilih filter Semua.'}
          </p>
          <button
            type="button"
            onClick={projects.length === 0 ? onNewProject : () => { setQuery(''); setFilter('all'); }}
            className="mt-5 px-4 py-2.5 rounded-xl bg-[#4F7CF7] hover:bg-[#3F6BE8] text-white text-sm font-medium transition-colors cursor-pointer"
          >
            {projects.length === 0 ? 'Import Proyek Pertama' : 'Reset Filter'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {filtered.map((project, idx) => {
            const firstReplaced = project.scene.mediaSlots.find((s) => Boolean(s.replacementUrl));
            const isMenuOpen = openMenuId === project.id;

            return (
              <div
                key={project.id}
                className="relative group rounded-2xl bg-[#151929] hover:bg-[#191E31] border border-[#232A42] transition-colors flex items-center gap-3.5 p-3"
              >
                <button
                  type="button"
                  onClick={() => onOpenProject(project.id)}
                  className="flex-1 flex items-center gap-3.5 min-w-0 text-left cursor-pointer"
                >
                  {/* Thumbnail preview */}
                  <div className="relative h-[68px] w-[68px] rounded-xl overflow-hidden bg-[#0E111D] shrink-0 border border-[#2A324D]">
                    {firstReplaced?.replacementUrl ? (
                      firstReplaced.kind === 'video' ? (
                        <video
                          src={firstReplaced.replacementUrl}
                          className="w-full h-full object-cover"
                          muted
                        />
                      ) : (
                        <img
                          src={firstReplaced.replacementUrl}
                          alt={project.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      )
                    ) : (
                      <div
                        className={`w-full h-full bg-gradient-to-br ${THUMB_PALETTES[idx % THUMB_PALETTES.length]} flex flex-col items-center justify-center`}
                      >
                        <span className="text-xs font-mono font-semibold text-white/90 tabular-nums">
                          {project.scene.aspectRatioLabel}
                        </span>
                        <span className="text-[10px] font-mono text-slate-300/80 tabular-nums mt-0.5">
                          {formatDurationCompact(project.scene.durationMs)}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Metadata — clean unboxed typography */}
                  <div className="flex-1 min-w-0">
                    <h3 className="text-[15px] font-semibold text-white truncate">
                      {project.title}
                    </h3>
                    <div className="mt-1 flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-xs text-slate-300">
                      <span className="text-[#93B4FF] font-medium">
                        {sourceLabel(project.source)}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {project.scene.mediaSlots.length} slot media
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] font-mono text-slate-400 tabular-nums truncate">
                      {formatIndonesianTimestamp(project.updatedAt)}
                      {project.scene.totalKeyframes > 0 && (
                        <>
                          <span className="mx-1.5 text-slate-600" aria-hidden="true">·</span>
                          <span>{project.scene.totalKeyframes} keyframe</span>
                        </>
                      )}
                    </div>
                  </div>
                </button>

                {/* Context menu button */}
                <div className="relative shrink-0">
                  <button
                    type="button"
                    aria-label={`Menu proyek ${project.title}`}
                    onClick={() => setOpenMenuId(isMenuOpen ? null : project.id)}
                    className="h-10 w-10 rounded-xl text-slate-400 hover:text-white hover:bg-[#242B44] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>

                  {isMenuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => setOpenMenuId(null)}
                      />
                      <div className="absolute right-0 top-11 z-30 w-44 rounded-xl bg-[#1D2338] border border-[#313A59] shadow-xl py-1.5 overflow-hidden animate-fade-in">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            onQuickExportJson(project.id);
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-slate-100 hover:bg-[#28314D] flex items-center gap-2.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-[#93B4FF]" />
                          Ekspor Cepat JSON
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            onDuplicateProject(project.id);
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-slate-100 hover:bg-[#28314D] flex items-center gap-2.5 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5 text-slate-400" />
                          Duplikat Proyek
                        </button>
                        <div className="my-1 border-t border-[#2D3654]" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            onDeleteProject(project.id);
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-red-300 hover:bg-red-500/15 flex items-center gap-2.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus Proyek
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Simple 3-step guide strip matching the tutorial video */}
      <div className="mt-4 pt-6 border-t border-[#1E2438]">
        <h2 className="text-sm font-semibold text-white mb-4">Alur Kerja Cepat</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div>
            <div className="text-xs font-mono text-[#93B4FF] tabular-nums">01</div>
            <h3 className="mt-1 text-sm font-semibold text-white">Impor XML atau Link AM</h3>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              Unggah file preset <span className="font-mono text-slate-300">.xml</span> atau tempel tautan Alight Motion untuk membaca layer, keyframe, efek, dan urutan slot media.
            </p>
          </div>
          <div>
            <div className="text-xs font-mono text-[#93B4FF] tabular-nums">02</div>
            <h3 className="mt-1 text-sm font-semibold text-white">Ganti Foto &amp; Audio</h3>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              Klik Browse pada tiap slot media untuk mengganti dengan foto/video milik Anda dan cek hasilnya langsung lewat pratinjau timeline.
            </p>
          </div>
          <div>
            <div className="text-xs font-mono text-[#93B4FF] tabular-nums">03</div>
            <h3 className="mt-1 text-sm font-semibold text-white">Ekspor Draft JSON</h3>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              Unduh <span className="font-mono text-slate-300">draft_content.json</span> atau paket ZIP lengkap, lalu pasang ke folder proyek CapCut Anda.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
