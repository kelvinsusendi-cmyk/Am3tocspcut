import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  FileJson,
  FolderInput,
  Loader2,
  RefreshCw,
  Share2,
  Terminal,
  X,
} from 'lucide-react';
import type { CapCutConversionResult, StudioProject } from '../types';
import {
  buildCapCutDraftZip,
  buildOneTapInstallCommand,
  downloadTextFile,
  formatBytes,
} from '../lib/capcutGenerator';
import {
  CAPCUT_FOLDER_PATHS,
  installPresetDirectlyToCapCutFolder,
  supportsDirectFolderInstall,
  type InstallStepLog,
} from '../lib/capcutDirectInstaller';
import {
  checkShizukuStatus,
  diagnoseShizukuCapCut,
  injectDraftViaShizuku,
  isNativeShizukuApk,
  listNativeCapCutDrafts,
  openCapCutNative,
  requestShizukuPermission,
  type CapCutDraftEntry,
  type ShizukuDiagnosticReport,
  type ShizukuStatus,
} from '../lib/nativeShizukuBridge';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  project: StudioProject;
  conversion: CapCutConversionResult;
  replacedFiles: Map<string, File>;
  draftName: string;
  isInjectedTarget: boolean;
}

export function ExportModal({
  open,
  onClose,
  project,
  conversion,
  replacedFiles,
  draftName,
  isInjectedTarget,
}: ExportModalProps) {
  const [zipLoading, setZipLoading] = useState(false);
  const [preparedZip, setPreparedZip] = useState<{ file: File; blob: Blob; name: string } | null>(null);
  const [sharing, setSharing] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installLogs, setInstallLogs] = useState<InstallStepLog[]>([]);
  const [installError, setInstallError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedPath, setCopiedPath] = useState<'android' | 'windows' | 'macos' | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [shizukuStatus, setShizukuStatus] = useState<ShizukuStatus>({
    isNativeApk: false,
    available: false,
    running: false,
    granted: false,
  });
  const [nativeDrafts, setNativeDrafts] = useState<CapCutDraftEntry[]>([]);
  const [selectedNativeFolder, setSelectedNativeFolder] = useState('');
  const [injectingShizuku, setInjectingShizuku] = useState(false);
  const [loadingNativeDrafts, setLoadingNativeDrafts] = useState(false);
  const [shizukuDiag, setShizukuDiag] = useState<ShizukuDiagnosticReport | null>(null);

  const canDirectInstall = supportsDirectFolderInstall();
  const isNativeApk = isNativeShizukuApk();
  const safeFolder =
    (draftName || project.title).replace(/[^a-zA-Z0-9_-]+/g, '_') || 'capcut_draft';
  const zipFileName = `${safeFolder}_capcut_draft.zip`;

  async function refreshNativeDrafts(showError = true) {
    setLoadingNativeDrafts(true);
    try {
      const list = await listNativeCapCutDrafts();
      setNativeDrafts(list);
      if (list.length > 0) {
        setSelectedNativeFolder(list[0].fullPath || list[0].folderName);
      } else {
        setSelectedNativeFolder('');
      }
    } catch (err) {
      if (showError) {
        setInstallError(
          err instanceof Error ? err.message : 'Gagal membaca folder proyek CapCut lewat Shizuku.'
        );
      }
    } finally {
      setLoadingNativeDrafts(false);
    }
  }

  async function handleRunShizukuDiagnose() {
    setLoadingNativeDrafts(true);
    setInstallError(null);
    try {
      const report = await diagnoseShizukuCapCut();
      if (!report) {
        setInstallError('Fitur cek folder hanya tersedia di APK Shizuku versi terbaru.');
        return;
      }
      setShizukuDiag(report);
      if (report.drafts.length > 0) {
        setNativeDrafts(report.drafts);
        setSelectedNativeFolder(report.drafts[0].fullPath || report.drafts[0].folderName);
      }
    } catch (err) {
      setInstallError(
        err instanceof Error ? err.message : 'Gagal memeriksa folder Android/data CapCut.'
      );
    } finally {
      setLoadingNativeDrafts(false);
    }
  }

  // Check native Shizuku status and list real CapCut draft folders when inside compiled APK
  useEffect(() => {
    if (!open || !isNativeApk) return;
    let active = true;
    (async () => {
      const st = await checkShizukuStatus();
      if (!active) return;
      setShizukuStatus(st);
      if (st.running && st.granted) {
        setLoadingNativeDrafts(true);
        try {
          const list = await listNativeCapCutDrafts();
          if (!active) return;
          setNativeDrafts(list);
          if (list.length > 0) setSelectedNativeFolder(list[0].fullPath || list[0].folderName);
        } catch (err) {
          if (!active) return;
          setInstallError(
            err instanceof Error ? err.message : 'Gagal membaca folder proyek CapCut lewat Shizuku.'
          );
        } finally {
          if (active) setLoadingNativeDrafts(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [open, isNativeApk]);

  // Pre-build ZIP in background as soon as modal opens so navigator.share
  // runs immediately inside the user tap gesture (Android Chrome requirement)
  useEffect(() => {
    if (!open) {
      setPreparedZip(null);
      return;
    }
    let cancelled = false;
    buildCapCutDraftZip(project, conversion, replacedFiles, draftName || project.title)
      .then((blob) => {
        if (cancelled) return;
        const file = new File([blob], zipFileName, { type: 'application/zip' });
        setPreparedZip({ file, blob, name: zipFileName });
      })
      .catch(() => {
        // Fallback builds on click
      });
    return () => {
      cancelled = true;
    };
  }, [open, project, conversion, replacedFiles, draftName, zipFileName]);

  if (!open) return null;

  async function handleEnableShizuku() {
    setInstallError(null);
    setDoneMessage(null);
    try {
      const granted = await requestShizukuPermission();
      const st = await checkShizukuStatus();
      setShizukuStatus(st);
      if (granted && st.running) {
        const list = await listNativeCapCutDrafts();
        setNativeDrafts(list);
        if (list.length > 0) setSelectedNativeFolder(list[0].fullPath || list[0].folderName);
        setDoneMessage(
          list.length > 0
            ? 'Shizuku terhubung — pilih proyek CapCut lalu tekan Suntik Langsung.'
            : 'Shizuku terhubung, namun folder draft belum ditemukan. Tekan Cek Folder CapCut di bawah.'
        );
      } else {
        setInstallError('Izin Shizuku belum diberikan. Pastikan Shizuku berjalan lalu izinkan AM ke CapCut.');
      }
    } catch (err) {
      setInstallError(err instanceof Error ? err.message : 'Gagal meminta izin Shizuku.');
    }
  }

  async function handleNativeShizukuInject() {
    if (!selectedNativeFolder) {
      setInstallError('Belum ada folder proyek CapCut. Buat 1 proyek baru di CapCut terlebih dahulu.');
      return;
    }
    setInjectingShizuku(true);
    setInstallError(null);
    setDoneMessage(null);
    try {
      const mediaFiles: { fileName: string; file: File }[] = [];
      for (const slot of project.scene.mediaSlots) {
        const f = replacedFiles.get(slot.id);
        if (f) {
          const clean = (slot.replacementName || f.name).replace(/[^a-zA-Z0-9._-]+/g, '_');
          mediaFiles.push({ fileName: clean, file: f });
        }
      }
      for (const snd of project.scene.soundSlots) {
        const f = replacedFiles.get(snd.id);
        if (f) {
          const clean = (snd.replacementName || f.name).replace(/[^a-zA-Z0-9._-]+/g, '_');
          mediaFiles.push({ fileName: clean, file: f });
        }
      }

      const matched = nativeDrafts.find(
        (d) => (d.fullPath || d.folderName) === selectedNativeFolder
      );
      const res = await injectDraftViaShizuku({
        folderName: matched?.folderName || selectedNativeFolder,
        fullPath: matched?.fullPath,
        draftContentJson: JSON.stringify(conversion.draftContent, null, 2),
        draftMetaJson: JSON.stringify(conversion.draftMetaInfo, null, 2),
        mediaFiles,
      });

      setDoneMessage(
        `Berhasil disuntikkan ke CapCut (${res.targetPath}, ${res.mediaWritten} media disalin). Tekan Buka CapCut!`
      );
    } catch (err) {
      setInstallError(err instanceof Error ? err.message : 'Gagal menyuntik ke CapCut lewat Shizuku.');
    } finally {
      setInjectingShizuku(false);
    }
  }

  function upsertLog(step: InstallStepLog) {
    setInstallLogs((prev) => {
      const idx = prev.findIndex((item) => item.id === step.id);
      if (idx === -1) return [...prev, step];
      const next = [...prev];
      next[idx] = step;
      return next;
    });
  }

  async function handleDirectInstall() {
    setInstalling(true);
    setInstallError(null);
    setDoneMessage(null);
    setInstallLogs([]);
    try {
      const result = await installPresetDirectlyToCapCutFolder(
        project,
        replacedFiles,
        draftName || project.title,
        upsertLog
      );
      setDoneMessage(
        `Berhasil dipasang otomatis ke folder "${result.folderName}"` +
          (result.backupCreated ? ' (draft lama dicadangkan).' : '.')
      );
    } catch (err) {
      setInstallError(
        err instanceof Error ? err.message : 'Gagal memasang langsung ke folder CapCut.'
      );
    } finally {
      setInstalling(false);
    }
  }

  function handleDownloadContent() {
    downloadTextFile(
      'draft_content.json',
      JSON.stringify(conversion.draftContent, null, 2),
      'application/json'
    );
    setDoneMessage('draft_content.json berhasil diunduh.');
  }

  function handleDownloadMeta() {
    downloadTextFile(
      'draft_meta_info.json',
      JSON.stringify(conversion.draftMetaInfo, null, 2),
      'application/json'
    );
    setDoneMessage('draft_meta_info.json berhasil diunduh.');
  }

  async function handleDownloadZip() {
    setZipLoading(true);
    setDoneMessage(null);
    setInstallError(null);
    try {
      const blob =
        preparedZip && preparedZip.name === zipFileName
          ? preparedZip.blob
          : await buildCapCutDraftZip(
              project,
              conversion,
              replacedFiles,
              draftName || project.title
            );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = zipFileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1200);
      setDoneMessage(
        `ZIP disimpan ke Download (${replacedFiles.size} media + pasang_ke_capcut.sh).`
      );
    } finally {
      setZipLoading(false);
    }
  }

  async function handleShareZip() {
    setInstallError(null);
    setDoneMessage(null);

    const nav = navigator as Navigator & {
      canShare?: (data?: ShareData) => boolean;
    };

    // Call share synchronously while tap gesture is still active
    if (preparedZip && preparedZip.name === zipFileName && typeof nav.share === 'function') {
      const canShareFiles = !nav.canShare || nav.canShare({ files: [preparedZip.file] });
      if (canShareFiles) {
        setSharing(true);
        try {
          await nav.share({
            title: `Draft CapCut - ${draftName || project.title}`,
            text: 'Paket draft CapCut hasil konversi AM XML.',
            files: [preparedZip.file],
          });
          setDoneMessage('Menu berbagi dibuka — pilih ZArchiver atau Manajer MT.');
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') return;
          setInstallError(
            'Browser ini menolak berbagi file langsung (biasanya karena dibuka di dalam tampilan preview/WebView). Klik Unduh Paket ZIP CapCut, lalu tekan tombol Buka ZArchiver di bawah.'
          );
        } finally {
          setSharing(false);
        }
        return;
      }
    }

    // Fallback when share API for files isn't supported in this browser/WebView
    await handleDownloadZip();
    setInstallError(
      'Browser/WebView ini tidak mendukung kirim file otomatis ke ZArchiver. File ZIP sudah diunduh ke Download — tekan tombol Buka ZArchiver atau Buka Manajer MT di bawah.'
    );
  }

  async function handleCopyInstallCmd() {
    try {
      await navigator.clipboard.writeText(buildOneTapInstallCommand(zipFileName));
      setCopiedCmd(true);
      setDoneMessage('Perintah auto-pasang Shizuku/Termux disalin.');
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Clipboard blocked
    }
  }

  async function handleCopyJson() {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(conversion.draftContent, null, 2)
      );
      setCopied(true);
      setDoneMessage('JSON draft_content.json disalin ke papan klip.');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be restricted in some preview frames
    }
  }

  async function handleCopyPath(platform: 'android' | 'windows' | 'macos') {
    try {
      await navigator.clipboard.writeText(CAPCUT_FOLDER_PATHS[platform]);
      setCopiedPath(platform);
      setTimeout(() => setCopiedPath(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !zipLoading && !installing && !sharing) onClose();
      }}
    >
      <div className="w-full sm:max-w-[520px] max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#181C2E] border border-[#2A324D] shadow-2xl overflow-hidden animate-sheet-up">
        <div className="sm:hidden flex justify-center pt-3">
          <div className="w-10 h-1 rounded-full bg-slate-600/80" />
        </div>

        <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3 border-b border-[#232A42] shrink-0">
          <div>
            <h2 id="export-modal-title" className="text-lg font-semibold text-white">
              Export &amp; Pasang ke CapCut
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              {isInjectedTarget
                ? `Disuntikkan ke draft target "${draftName}"`
                : `Draft baru "${draftName || project.title}"`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={installing || sharing}
            aria-label="Tutup dialog export"
            className="h-9 w-9 rounded-xl text-slate-400 hover:text-white hover:bg-[#232A42] flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4 overflow-y-auto">
          {/* Compact conversion summary */}
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#111524] border border-[#232A42] p-3 text-center">
            <div>
              <div className="text-base font-semibold text-white tabular-nums">
                {conversion.stats.tracks}
              </div>
              <div className="text-[11px] text-slate-400">Track</div>
            </div>
            <div>
              <div className="text-base font-semibold text-white tabular-nums">
                {conversion.stats.keyframes}
              </div>
              <div className="text-[11px] text-slate-400">Keyframe</div>
            </div>
            <div>
              <div className="text-base font-semibold text-white tabular-nums">
                {formatBytes(conversion.stats.jsonBytes)}
              </div>
              <div className="text-[11px] text-slate-400">Ukuran JSON</div>
            </div>
          </div>

          {doneMessage && (
            <div className="flex items-start gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-2.5 text-xs text-emerald-200 leading-relaxed">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{doneMessage}</span>
            </div>
          )}

          {installError && (
            <div className="flex items-start gap-2 rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2.5 text-xs text-red-200 leading-relaxed">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{installError}</span>
            </div>
          )}

          {/* Native Shizuku 1-Tap Direct CapCut Inject (shown automatically inside Native APK) */}
          {isNativeApk && (
            <div className="rounded-xl bg-[#111524] border border-[#4F7CF7]/60 p-3.5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-white">
                  Suntik Langsung ke CapCut (Shizuku Native)
                </h3>
                <span className="text-[11px] font-mono text-slate-300">
                  {shizukuStatus.running && shizukuStatus.granted
                    ? 'Shizuku Aktif'
                    : shizukuStatus.running
                      ? 'Perlu Izin'
                      : 'Shizuku Mati'}
                </span>
              </div>

              {!shizukuStatus.running || !shizukuStatus.granted ? (
                <button
                  type="button"
                  onClick={handleEnableShizuku}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#4F7CF7] hover:bg-[#3F6BE8] text-white font-semibold text-sm transition-colors cursor-pointer"
                >
                  Hubungkan &amp; Izinkan Shizuku
                </button>
              ) : (
                <>
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="native-capcut-draft" className="text-[11px] text-slate-400">
                        Pilih proyek target CapCut:
                      </label>
                      <button
                        type="button"
                        onClick={() => refreshNativeDrafts(true)}
                        disabled={loadingNativeDrafts}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#93B4FF] hover:text-white disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className={`w-3 h-3 ${loadingNativeDrafts ? 'animate-spin' : ''}`} />
                        Muat ulang
                      </button>
                    </div>
                    <select
                      id="native-capcut-draft"
                      value={selectedNativeFolder}
                      onChange={(e) => setSelectedNativeFolder(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl bg-[#0D101B] border border-[#2C3554] px-3 py-2 text-xs text-white focus:border-[#4F7CF7] focus:outline-none"
                    >
                      {nativeDrafts.length === 0 ? (
                        <option value="">
                          {loadingNativeDrafts
                            ? 'Memindai folder CapCut...'
                            : 'Belum ada proyek CapCut terdeteksi'}
                        </option>
                      ) : (
                        nativeDrafts.map((d) => (
                          <option
                            key={d.fullPath || d.folderName}
                            value={d.fullPath || d.folderName}
                          >
                            {d.draftName} ({d.folderName})
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  {nativeDrafts.length === 0 && (
                    <div className="flex flex-col gap-2 rounded-lg bg-[#0D101B] border border-[#232A42] p-2.5">
                      <button
                        type="button"
                        onClick={handleRunShizukuDiagnose}
                        disabled={loadingNativeDrafts}
                        className="w-full min-h-[36px] px-3 py-1.5 rounded-lg bg-[#1D2338] hover:bg-[#272F4A] text-[11px] font-medium text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {loadingNativeDrafts && <Loader2 className="w-3 h-3 animate-spin" />}
                        Cek Folder CapCut (Diagnosa Shizuku)
                      </button>
                      {shizukuDiag && (
                        <div className="text-[10px] font-mono text-slate-300 space-y-1 leading-relaxed break-all">
                          <div>
                            UID: {shizukuDiag.uid} | Android/data:{' '}
                            {shizukuDiag.androidDataReadable ? 'bisa dibaca' : 'terkunci'} | Draft:{' '}
                            {shizukuDiag.draftCount}
                          </div>
                          {shizukuDiag.installedCapCutPackages &&
                            shizukuDiag.installedCapCutPackages.length > 0 && (
                              <div className="text-[#93B4FF]">
                                Paket: {shizukuDiag.installedCapCutPackages.join(', ')}
                              </div>
                            )}
                          {shizukuDiag.packages.map((pkg) => (
                            <div key={pkg.package} className="pt-1 border-t border-[#1E253B]">
                              <div className="text-white">{pkg.package}</div>
                              <div>
                                Folder: {pkg.exists ? 'ada' : 'tidak ada'} | files:{' '}
                                {pkg.filesReadable ? 'terbaca' : 'tidak terbaca'}
                              </div>
                              {pkg.filesEntries.length > 0 && (
                                <div className="text-slate-400">
                                  Isi: {pkg.filesEntries.slice(0, 8).join(', ')}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleNativeShizukuInject}
                      disabled={injectingShizuku || !selectedNativeFolder}
                      className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#4F7CF7] hover:bg-[#3F6BE8] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      {injectingShizuku && <Loader2 className="w-4 h-4 animate-spin" />}
                      {injectingShizuku ? 'Menyuntik...' : 'Suntik Langsung'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openCapCutNative()}
                      className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#222940] hover:bg-[#2B3350] text-slate-100 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <ExternalLink className="w-4 h-4" />
                      Buka CapCut
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Direct Auto-Install only shown on supported desktop browsers */}
          {canDirectInstall && !isNativeApk && (
            <div className="rounded-xl bg-[#111524] border border-[#2B3556] p-3.5 flex flex-col gap-2.5">
              <h3 className="text-xs font-semibold text-white">
                Otomatis Pasang ke Folder CapCut (PC)
              </h3>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Khusus CapCut PC (Windows/macOS): pilih folder proyek draft CapCut agar JSON dan media langsung dipasang otomatis.
              </p>
              <button
                type="button"
                onClick={handleDirectInstall}
                disabled={installing || zipLoading}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#4F7CF7] hover:bg-[#3F6BE8] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {installing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FolderInput className="w-4 h-4" />
                )}
                {installing
                  ? 'Memasang ke folder CapCut...'
                  : 'Pilih Folder & Pasang Otomatis'}
              </button>

              {installLogs.length > 0 && (
                <div className="mt-1 flex flex-col gap-1.5 pt-2 border-t border-[#232A42]">
                  {installLogs.map((log) => (
                    <div key={log.id} className="flex items-center gap-2 text-[11px] font-mono text-slate-300">
                      {log.status === 'active' ? (
                        <Loader2 className="w-3.5 h-3.5 text-[#93B4FF] animate-spin shrink-0" />
                      ) : log.status === 'done' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                      )}
                      <span className="truncate">{log.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Zero-manual-browsing Android workflow via ZArchiver / Manajer MT + Shizuku */}
          <div className="rounded-xl bg-[#111524] border border-[#2B3556] p-3.5 flex flex-col gap-2.5">
            <h3 className="text-xs font-semibold text-white">
              Kirim ke ZArchiver atau Manajer MT
            </h3>
            <ol className="text-[11px] text-slate-300 space-y-1 list-decimal list-inside leading-relaxed">
              <li>Tekan tombol di bawah, lalu pilih <strong>ZArchiver</strong> atau <strong>Manajer MT</strong>.</li>
              <li><strong>Manajer MT (otomatis):</strong> ekstrak ZIP, ketuk <span className="font-mono text-white">pasang_ke_capcut.sh</span> → <strong>Jalankan</strong>.</li>
              <li><strong>ZArchiver (manual):</strong> ekstrak ZIP lalu salin isinya ke folder proyek CapCut Anda.</li>
            </ol>
            <button
              type="button"
              onClick={handleShareZip}
              disabled={sharing || zipLoading || installing}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#4F7CF7] hover:bg-[#3F6BE8] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              {sharing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Share2 className="w-4 h-4" />
              )}
              {sharing ? 'Membuka menu berbagi...' : 'Kirim ZIP ke ZArchiver / MT'}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <a
                href="intent:#Intent;package=ru.zdevs.zarchiver;end"
                className="min-h-[40px] px-3 py-2 rounded-xl bg-[#1D2338] hover:bg-[#272F4A] text-xs font-medium text-slate-100 flex items-center justify-center gap-1.5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
                Buka ZArchiver
              </a>
              <a
                href="intent:#Intent;package=bin.mt.plus.canary;end"
                className="min-h-[40px] px-3 py-2 rounded-xl bg-[#1D2338] hover:bg-[#272F4A] text-xs font-medium text-slate-100 flex items-center justify-center gap-1.5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#93B4FF]" />
                Buka Manajer MT
              </a>
            </div>
          </div>

          {/* Standard ZIP + Script */}
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={zipLoading || installing || sharing}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#B8C7FF] hover:bg-[#CAD6FF] text-[#0F172A] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              {zipLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileArchive className="w-4 h-4" />
              )}
              {zipLoading ? 'Menyiapkan ZIP...' : 'Unduh Paket ZIP CapCut'}
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const scriptName = 'pasang_ke_capcut.sh';
                  const scriptText = [
                    '#!/system/bin/sh',
                    'CAPCUT_DIR="/storage/emulated/0/Android/data/com.lemon.lvoverseas/files/CapCut/User Data/Projects/com.lveditor.draft"',
                    'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"',
                    'LATEST=$(ls -1td "$CAPCUT_DIR"/*/ 2>/dev/null | grep -v "/\\." | head -n 1)',
                    'if [ -z "$LATEST" ]; then echo "Buat 1 proyek CapCut dulu"; exit 1; fi',
                    'if [ -f "${LATEST}draft_content.json" ]; then cp "${LATEST}draft_content.json" "${LATEST}draft_content.backup.json"; fi',
                    'cp -f "$SCRIPT_DIR/draft_content.json" "${LATEST}draft_content.json"',
                    'cp -f "$SCRIPT_DIR/draft_meta_info.json" "${LATEST}draft_meta_info.json"',
                    'if [ -d "$SCRIPT_DIR/Resources" ]; then mkdir -p "${LATEST}Resources"; cp -f "$SCRIPT_DIR/Resources/"* "${LATEST}Resources/" 2>/dev/null; fi',
                    'echo "BERHASIL DIPASANG KE: $LATEST"',
                  ].join('\n');
                  downloadTextFile(scriptName, scriptText, 'text/plain');
                  setDoneMessage('File pasang_ke_capcut.sh berhasil diunduh.');
                }}
                className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#222940] hover:bg-[#2B3350] text-slate-100 text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#93B4FF]" />
                Unduh pasang_ke_capcut.sh
              </button>

              <button
                type="button"
                onClick={handleCopyInstallCmd}
                className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#222940] hover:bg-[#2B3350] text-slate-100 text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {copiedCmd ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Terminal className="w-4 h-4 text-[#93B4FF]" />
                )}
                {copiedCmd ? 'Perintah Disalin' : 'Skrip Auto (Shizuku/Termux)'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleDownloadContent}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#1D2338] hover:bg-[#272F4A] text-slate-200 text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <FileJson className="w-4 h-4 text-[#93B4FF]" />
                draft_content.json
              </button>

              <button
                type="button"
                onClick={handleDownloadMeta}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#1D2338] hover:bg-[#272F4A] text-slate-200 text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#93B4FF]" />
                draft_meta_info.json
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleCopyJson}
                className="min-h-[40px] px-3 py-2 rounded-xl border border-[#2C3554] hover:bg-[#20263D] text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'JSON Tersalin' : 'Salin JSON'}
              </button>

              <a
                href="capcut://"
                className="min-h-[40px] px-3 py-2 rounded-xl border border-[#2C3554] hover:bg-[#20263D] text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Buka CapCut
              </a>
            </div>
          </div>

          {/* Copyable CapCut draft folder path helpers */}
          <div className="rounded-xl bg-[#111524] border border-[#232A42] p-3.5 flex flex-col gap-2">
            <h3 className="text-xs font-semibold text-white">Salin Lokasi Folder Draft CapCut</h3>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'android', label: 'Android' },
                  { id: 'windows', label: 'Windows' },
                  { id: 'macos', label: 'macOS' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleCopyPath(p.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D2338] hover:bg-[#272F4A] text-xs font-medium text-slate-200 transition-colors cursor-pointer"
                >
                  {copiedPath === p.id ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  {copiedPath === p.id ? `Path ${p.label} Disalin` : `Path ${p.label}`}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
