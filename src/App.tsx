import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Plus, WifiOff } from 'lucide-react';
import type {
  ProjectSource,
  StudioProject,
  UploadedTargetDraft,
} from './types';
import { parseAlightMotionXml } from './lib/amXmlParser';
import { downloadTextFile, generateCapCutDraft } from './lib/capcutGenerator';
import { loadProjects, saveProjects } from './lib/storage';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { ProjectList } from './components/ProjectList';
import { ProjectDetail } from './components/ProjectDetail';
import { ImportModal } from './components/ImportModal';
import { AppInstallModal } from './components/AppInstallModal';

export default function App() {
  const [projects, setProjects] = useState<StudioProject[]>(() => loadProjects());
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [targetDrafts, setTargetDrafts] = useState<Record<string, UploadedTargetDraft | null>>({});
  const isOnline = useOnlineStatus();

  // Keep user-replaced local File objects in memory for ZIP bundling
  const replacedFilesRef = useRef<Map<string, Map<string, File>>>(new Map());

  useEffect(() => {
    saveProjects(projects);
  }, [projects]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;

  function showToast(msg: string) {
    setToast(msg);
  }

  function handleImportXml(params: {
    xml: string;
    title: string;
    source: ProjectSource;
    sourceUrl?: string;
  }) {
    const parsedScene = parseAlightMotionXml(params.xml, params.title);
    const now = new Date().toISOString();
    const id = `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const newProject: StudioProject = {
      id,
      title: parsedScene.title || params.title,
      source: params.source,
      sourceUrl: params.sourceUrl,
      createdAt: now,
      updatedAt: now,
      rawXml: params.xml,
      scene: parsedScene,
      targetDraftName: parsedScene.title.slice(0, 18) || 'draft_capcut',
      targetDraftCode: Math.random().toString(36).slice(2, 6).toUpperCase(),
      thumbnailAccent: '#4F7CF7',
    };

    setProjects((prev) => [newProject, ...prev]);
    setActiveProjectId(id);
    showToast(`Proyek "${newProject.title}" berhasil diimpor (${parsedScene.mediaSlots.length} slot).`);
  }

  function handleDuplicateProject(id: string) {
    const source = projects.find((p) => p.id === id);
    if (!source) return;
    const now = new Date().toISOString();
    const copy: StudioProject = {
      ...structuredClone(source),
      id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: `${source.title} (Salinan)`,
      createdAt: now,
      updatedAt: now,
    };
    setProjects((prev) => [copy, ...prev]);
    showToast('Proyek diduplikat.');
  }

  function handleDeleteProject(id: string) {
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (activeProjectId === id) {
      setActiveProjectId(null);
    }
    replacedFilesRef.current.delete(id);
    showToast('Proyek dihapus.');
  }

  function handleQuickExportJson(id: string) {
    const proj = projects.find((p) => p.id === id);
    if (!proj) return;
    const target = targetDrafts[id] || null;
    const result = generateCapCutDraft(proj, target, proj.targetDraftName);
    const safeName = proj.title.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'draft';
    downloadTextFile(
      `${safeName}_draft_content.json`,
      JSON.stringify(result.draftContent, null, 2),
      'application/json'
    );
    showToast(`JSON "${proj.title}" diunduh.`);
  }

  function getProjectFileMap(projectId: string): Map<string, File> {
    let map = replacedFilesRef.current.get(projectId);
    if (!map) {
      map = new Map<string, File>();
      replacedFilesRef.current.set(projectId, map);
    }
    return map;
  }

  function handleReplaceMedia(projectId: string, slotId: string, file: File) {
    const objectUrl = URL.createObjectURL(file);
    const fileMap = getProjectFileMap(projectId);
    fileMap.set(slotId, file);

    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        return {
          ...p,
          updatedAt: new Date().toISOString(),
          scene: {
            ...p.scene,
            mediaSlots: p.scene.mediaSlots.map((slot) => {
              if (slot.id !== slotId) return slot;
              if (slot.replacementUrl) URL.revokeObjectURL(slot.replacementUrl);
              return {
                ...slot,
                replacementName: file.name,
                replacementUrl: objectUrl,
                replacementMime: file.type,
                replacementSize: file.size,
              };
            }),
          },
        };
      })
    );
    showToast(`Slot diperbarui dengan "${file.name}".`);
  }

  function handleClearMedia(projectId: string, slotId: string) {
    replacedFilesRef.current.get(projectId)?.delete(slotId);
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        return {
          ...p,
          scene: {
            ...p.scene,
            mediaSlots: p.scene.mediaSlots.map((slot) => {
              if (slot.id !== slotId) return slot;
              if (slot.replacementUrl) URL.revokeObjectURL(slot.replacementUrl);
              return {
                ...slot,
                replacementName: undefined,
                replacementUrl: undefined,
                replacementMime: undefined,
                replacementSize: undefined,
              };
            }),
          },
        };
      })
    );
  }

  function handleReplaceSound(projectId: string, soundId: string, file: File) {
    const objectUrl = URL.createObjectURL(file);
    const fileMap = getProjectFileMap(projectId);
    fileMap.set(soundId, file);

    // Read actual audio duration if browser supports it
    const tempAudio = document.createElement('audio');
    tempAudio.src = objectUrl;
    const applyUpdate = (durationMs?: number) => {
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== projectId) return p;
          return {
            ...p,
            updatedAt: new Date().toISOString(),
            scene: {
              ...p.scene,
              soundSlots: p.scene.soundSlots.map((snd) => {
                if (snd.id !== soundId) return snd;
                if (snd.replacementUrl && snd.replacementUrl !== objectUrl) {
                  URL.revokeObjectURL(snd.replacementUrl);
                }
                return {
                  ...snd,
                  replacementName: file.name,
                  replacementUrl: objectUrl,
                  replacementMime: file.type,
                  replacementSize: file.size,
                  durationMs:
                    durationMs && Number.isFinite(durationMs) && durationMs > 0
                      ? Math.round(durationMs)
                      : snd.durationMs,
                };
              }),
            },
          };
        })
      );
    };

    applyUpdate();
    tempAudio.onloadedmetadata = () => {
      if (Number.isFinite(tempAudio.duration) && tempAudio.duration > 0) {
        applyUpdate(tempAudio.duration * 1000);
      }
    };
    showToast(`Audio diganti dengan "${file.name}".`);
  }

  function handleClearSound(projectId: string, soundId: string) {
    replacedFilesRef.current.get(projectId)?.delete(soundId);
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        return {
          ...p,
          scene: {
            ...p.scene,
            soundSlots: p.scene.soundSlots.map((snd) => {
              if (snd.id !== soundId) return snd;
              if (snd.replacementUrl) URL.revokeObjectURL(snd.replacementUrl);
              return {
                ...snd,
                replacementName: undefined,
                replacementUrl: undefined,
                replacementMime: undefined,
                replacementSize: undefined,
              };
            }),
          },
        };
      })
    );
  }

  function handleTargetDraftNameChange(projectId: string, name: string) {
    setProjects((prev) =>
      prev.map((p) => (p.id === projectId ? { ...p, targetDraftName: name } : p))
    );
  }

  return (
    <div className="min-h-screen bg-[#0D101B] text-[#EEF2F8] flex flex-col">
      {/* Clean 3-zone top bar */}
      <header className="sticky top-0 z-20 bg-[#0D101B]/90 backdrop-blur-md border-b border-[#1D2337]">
        <div className="max-w-7xl mx-auto h-14 px-4 sm:px-6 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveProjectId(null)}
            className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            AM ke CapCut Studio
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
            <button
              type="button"
              onClick={() => setActiveProjectId(null)}
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                !activeProject ? 'text-white' : ''
              }`}
            >
              Proyek
            </button>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Import XML
            </button>
            <button
              type="button"
              onClick={() => {
                if (projects[0]) setActiveProjectId(projects[0].id);
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Editor
            </button>
            <button
              type="button"
              onClick={() => setInstallOpen(true)}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Pasang APK
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setInstallOpen(true)}
              className="md:hidden px-3 py-2 text-xs font-medium text-slate-200 bg-[#1A2034] hover:bg-[#232B45] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              APK
            </button>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="px-4 py-2 text-xs font-semibold text-[#0F172A] bg-[#B8C7FF] hover:bg-[#CAD6FF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Import
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-5 sm:py-6">
        {activeProject ? (
          <ProjectDetail
            project={activeProject}
            replacedFiles={getProjectFileMap(activeProject.id)}
            targetDraft={targetDrafts[activeProject.id] || null}
            onBack={() => setActiveProjectId(null)}
            onReplaceMedia={(slotId, file) => handleReplaceMedia(activeProject.id, slotId, file)}
            onClearMedia={(slotId) => handleClearMedia(activeProject.id, slotId)}
            onReplaceSound={(soundId, file) => handleReplaceSound(activeProject.id, soundId, file)}
            onClearSound={(soundId) => handleClearSound(activeProject.id, soundId)}
            onTargetDraftNameChange={(name) => handleTargetDraftNameChange(activeProject.id, name)}
            onUploadTargetDraft={(draft) =>
              setTargetDrafts((prev) => ({ ...prev, [activeProject.id]: draft }))
            }
          />
        ) : (
          <ProjectList
            projects={projects}
            onOpenProject={(id) => setActiveProjectId(id)}
            onNewProject={() => setImportOpen(true)}
            onDuplicateProject={handleDuplicateProject}
            onDeleteProject={handleDeleteProject}
            onQuickExportJson={handleQuickExportJson}
          />
        )}
      </main>

      {/* Floating + FAB button on project list (mirrors video) */}
      {!activeProject && (
        <button
          type="button"
          onClick={() => setImportOpen(true)}
          aria-label="Buat proyek baru"
          className="fixed right-5 bottom-5 z-30 h-14 w-14 rounded-2xl bg-[#B8C7FF] hover:bg-[#CAD6FF] text-[#0F172A] shadow-xl shadow-black/40 flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
        >
          <Plus className="w-6 h-6" />
        </button>
      )}

      {/* Import modal */}
      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImportXml={handleImportXml}
      />

      {/* PWA & Android APK build kit modal */}
      <AppInstallModal
        open={installOpen}
        onClose={() => setInstallOpen(false)}
      />

      {/* Offline indicator */}
      {!isOnline && (
        <div
          role="status"
          className="fixed left-4 bottom-20 sm:bottom-5 z-40 px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-400/40 text-xs font-medium text-amber-100 backdrop-blur-md flex items-center gap-2"
        >
          <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span>Mode Offline — konversi XML tetap berjalan</span>
        </div>
      )}

      {/* Toast notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 -translate-x-1/2 bottom-20 sm:bottom-6 z-50 max-w-[92vw] px-4 py-2.5 rounded-xl bg-[#1E253B] border border-[#323C5C] text-xs font-medium text-white shadow-2xl flex items-center gap-2 animate-fade-in"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="truncate">{toast}</span>
        </div>
      )}
    </div>
  );
}
