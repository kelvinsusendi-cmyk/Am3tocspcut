import type { StudioProject, UploadedTargetDraft } from '../types';
import { generateCapCutDraft } from './capcutGenerator';

export interface InstallStepLog {
  id: string;
  label: string;
  status: 'active' | 'done' | 'error';
}

export interface DirectInstallResult {
  folderName: string;
  backupCreated: boolean;
  mergedExistingDraft: boolean;
  mediaCopied: number;
  draftName: string;
}

interface FileSystemWritable {
  write: (data: string | Blob | ArrayBuffer | Uint8Array) => Promise<void>;
  close: () => Promise<void>;
}

interface FileSystemFileHandleLike {
  getFile: () => Promise<File>;
  createWritable: () => Promise<FileSystemWritable>;
}

interface FileSystemDirectoryHandleLike {
  name: string;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<FileSystemFileHandleLike>;
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<FileSystemDirectoryHandleLike>;
  requestPermission?: (options: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

type DirectoryPickerFn = (options?: {
  mode?: 'read' | 'readwrite';
  id?: string;
}) => Promise<FileSystemDirectoryHandleLike>;

function getDirectoryPicker(): DirectoryPickerFn | null {
  if (typeof window === 'undefined') return null;
  const fn = (window as unknown as { showDirectoryPicker?: DirectoryPickerFn }).showDirectoryPicker;
  return typeof fn === 'function' ? fn : null;
}

export function supportsDirectFolderInstall(): boolean {
  return getDirectoryPicker() !== null;
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'asset';
}

export const CAPCUT_FOLDER_PATHS = {
  android:
    'Android/data/com.lemon.lvoverseas/files/CapCut/User Data/Projects/com.lveditor.draft/',
  windows:
    '%LOCALAPPDATA%\\CapCut\\User Data\\Projects\\com.lveditor.draft\\',
  macos:
    '~/Movies/CapCut/User Data/Projects/com.lveditor.draft/',
};

export async function installPresetDirectlyToCapCutFolder(
  project: StudioProject,
  replacedFiles: Map<string, File>,
  preferredDraftName: string,
  onLog: (step: InstallStepLog) => void
): Promise<DirectInstallResult> {
  const picker = getDirectoryPicker();
  if (!picker) {
    throw new Error(
      'Browser ini belum mendukung penulisan langsung ke folder perangkat. Gunakan Unduh Paket ZIP CapCut atau pasang aplikasi di Chrome / Android APK.'
    );
  }

  let dirHandle: FileSystemDirectoryHandleLike;
  try {
    dirHandle = await picker({ mode: 'readwrite', id: 'capcut-draft-target' });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Pemilihan folder dibatalkan.');
    }
    throw new Error('Tidak dapat membuka pemilih folder di browser ini.');
  }

  if (typeof dirHandle.requestPermission === 'function') {
    const perm = await dirHandle.requestPermission({ mode: 'readwrite' });
    if (perm !== 'granted') {
      throw new Error('Izin tulis ke folder CapCut ditolak. Izinkan akses tulis agar proyek dapat dipasang otomatis.');
    }
  }

  onLog({ id: 'inspect', label: `Memeriksa folder "${dirHandle.name}"...`, status: 'active' });

  let existingTarget: UploadedTargetDraft | null = null;
  let backupCreated = false;

  try {
    const existingHandle = await dirHandle.getFileHandle('draft_content.json', { create: false });
    const existingFile = await existingHandle.getFile();
    const existingText = await existingFile.text();
    const parsed = JSON.parse(existingText) as Record<string, unknown>;

    if (parsed && typeof parsed === 'object') {
      // Save safety backup before modifying
      const backupHandle = await dirHandle.getFileHandle('draft_content.backup.json', { create: true });
      const backupWriter = await backupHandle.createWritable();
      await backupWriter.write(existingText);
      await backupWriter.close();
      backupCreated = true;

      const draftId = typeof parsed.id === 'string' ? parsed.id : '';
      const draftName =
        typeof parsed.name === 'string' && parsed.name.trim()
          ? parsed.name.trim()
          : preferredDraftName || dirHandle.name;
      const canvas = parsed.canvas_config as { width?: number; height?: number } | undefined;
      const platform = parsed.platform as { app_version?: string } | undefined;

      existingTarget = {
        fileName: 'draft_content.json',
        draftName,
        draftId,
        raw: parsed,
        canvasWidth: canvas?.width,
        canvasHeight: canvas?.height,
        appVersion: platform?.app_version,
      };
    }
  } catch {
    // Folder does not yet contain a valid draft_content.json — we will create a fresh one
  }

  onLog({
    id: 'inspect',
    label: backupCreated
      ? `Draft CapCut terdeteksi & dicadangkan (draft_content.backup.json)`
      : `Folder siap dibuatkan file draft CapCut baru`,
    status: 'done',
  });

  onLog({ id: 'write_json', label: 'Menulis draft_content.json & draft_meta_info.json...', status: 'active' });

  const finalDraftName = existingTarget?.draftName || preferredDraftName || dirHandle.name;
  const conversion = generateCapCutDraft(project, existingTarget, finalDraftName);

  const contentHandle = await dirHandle.getFileHandle('draft_content.json', { create: true });
  const contentWriter = await contentHandle.createWritable();
  await contentWriter.write(JSON.stringify(conversion.draftContent, null, 2));
  await contentWriter.close();

  const metaHandle = await dirHandle.getFileHandle('draft_meta_info.json', { create: true });
  const metaWriter = await metaHandle.createWritable();
  await metaWriter.write(JSON.stringify(conversion.draftMetaInfo, null, 2));
  await metaWriter.close();

  onLog({ id: 'write_json', label: 'File JSON draft berhasil ditulis ke folder proyek', status: 'done' });

  let mediaCopied = 0;
  if (replacedFiles.size > 0) {
    onLog({ id: 'copy_media', label: `Menyalin ${replacedFiles.size} file media ke Resources/...`, status: 'active' });
    const resourcesDir = await dirHandle.getDirectoryHandle('Resources', { create: true });

    for (const slot of project.scene.mediaSlots) {
      const f = replacedFiles.get(slot.id);
      if (!f) continue;
      const targetName = sanitizeFileName(slot.replacementName || f.name);
      const fh = await resourcesDir.getFileHandle(targetName, { create: true });
      const w = await fh.createWritable();
      await w.write(f);
      await w.close();
      mediaCopied += 1;
    }

    for (const snd of project.scene.soundSlots) {
      const f = replacedFiles.get(snd.id);
      if (!f) continue;
      const targetName = sanitizeFileName(snd.replacementName || f.name);
      const fh = await resourcesDir.getFileHandle(targetName, { create: true });
      const w = await fh.createWritable();
      await w.write(f);
      await w.close();
      mediaCopied += 1;
    }

    onLog({ id: 'copy_media', label: `${mediaCopied} file media disalin ke Resources/`, status: 'done' });
  }

  return {
    folderName: dirHandle.name,
    backupCreated,
    mergedExistingDraft: Boolean(existingTarget),
    mediaCopied,
    draftName: finalDraftName,
  };
}
