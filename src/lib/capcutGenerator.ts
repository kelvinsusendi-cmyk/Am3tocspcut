import JSZip from 'jszip';
import type {
  AMKeyframe,
  CapCutConversionResult,
  StudioProject,
  UploadedTargetDraft,
} from '../types';

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().toUpperCase();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16).toUpperCase();
  });
}

function mapCurveType(easing?: string): string {
  if (!easing) return 'Line';
  const low = easing.toLowerCase();
  if (low.includes('cubicbezier')) return 'Free';
  if (low.includes('easein') && low.includes('easeout')) return 'QuadEaseInOut';
  if (low.includes('easein')) return 'QuadEaseIn';
  if (low.includes('easeout')) return 'QuadEaseOut';
  return 'Line';
}

function buildCapCutKeyframes(propertyType: string, kfs: AMKeyframe[]): Record<string, unknown> | null {
  if (!kfs || kfs.length === 0) return null;
  return {
    id: makeUuid(),
    material_id: '',
    property_type: propertyType,
    keyframe_list: kfs.map((k) => ({
      id: makeUuid(),
      time_offset: Math.round(k.timeMs * 1000), // microseconds
      values: [Number((k.value[0] ?? 0).toFixed(4))],
      curveType: mapCurveType(k.easing),
      graphID: '',
      left_control: { x: 0, y: 0 },
      right_control: { x: 0, y: 0 },
    })),
  };
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'preset';
}

export function generateCapCutDraft(
  project: StudioProject,
  targetDraft: UploadedTargetDraft | null,
  customDraftName?: string
): CapCutConversionResult {
  const { scene } = project;
  const draftName = customDraftName?.trim() || targetDraft?.draftName || project.targetDraftName || project.title;
  const draftId = targetDraft?.draftId || makeUuid();
  const durationUs = Math.round(scene.durationMs * 1000);
  const nowSec = Math.floor(Date.now() / 1000);
  const nowUs = Date.now() * 1000;

  const materialsVideos: Record<string, unknown>[] = [];
  const materialsAudios: Record<string, unknown>[] = [];
  const materialsTexts: Record<string, unknown>[] = [];
  const materialsSpeeds: Record<string, unknown>[] = [];
  const materialsCanvases: Record<string, unknown>[] = [];
  const materialsSoundMappings: Record<string, unknown>[] = [];
  const materialsAnimations: Record<string, unknown>[] = [];
  const materialsVideoEffects: Record<string, unknown>[] = [];

  const videoSegments: Record<string, unknown>[] = [];
  const audioSegments: Record<string, unknown>[] = [];
  const textSegments: Record<string, unknown>[] = [];
  const effectSegments: Record<string, unknown>[] = [];

  let totalKeyframeCount = 0;

  // Build media materials & video segments
  for (const slot of scene.mediaSlots) {
    const materialId = makeUuid();
    const speedId = makeUuid();
    const canvasId = makeUuid();
    const mappingId = makeUuid();
    const animId = makeUuid();
    const startUs = Math.round(slot.startMs * 1000);
    const segDurUs = Math.round(Math.max(100, slot.endMs - slot.startMs) * 1000);
    const fileLabel = slot.replacementName || slot.originalUri.split('/').pop() || `${slot.label}.jpg`;
    const filePath = `##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##/Resources/${sanitizeFileName(fileLabel)}`;

    materialsVideos.push({
      id: materialId,
      type: slot.kind === 'video' ? 'video' : 'photo',
      path: filePath,
      material_name: fileLabel,
      width: slot.width || scene.width,
      height: slot.height || scene.height,
      duration: slot.kind === 'video' ? segDurUs : 10800000000,
      has_audio: false,
      category_name: 'local',
      check_flag: 63487,
      extra_type_option: 0,
      unique_id: slot.mappedHash,
    });

    materialsSpeeds.push({
      id: speedId,
      type: 'speed',
      mode: 0,
      speed: slot.speed || 1,
      curve_speed: null,
    });

    materialsCanvases.push({
      id: canvasId,
      type: 'canvas_color',
      color: scene.backgroundHex,
      blur: 0,
      image: '',
      album_image: '',
      image_id: '',
      image_name: '',
      source_platform: 0,
    });

    materialsSoundMappings.push({
      id: mappingId,
      type: '',
      audio_channel_mapping: 0,
      is_config_open: false,
    });

    materialsAnimations.push({
      id: animId,
      type: 'sticker_animation',
      animations: [],
    });

    const commonKeyframes = [
      buildCapCutKeyframes('KFTypePositionX', slot.keyframes.positionX),
      buildCapCutKeyframes('KFTypePositionY', slot.keyframes.positionY),
      buildCapCutKeyframes('KFTypeScaleX', slot.keyframes.scaleX),
      buildCapCutKeyframes('KFTypeScaleY', slot.keyframes.scaleY),
      buildCapCutKeyframes('KFTypeRotation', slot.keyframes.rotation),
      buildCapCutKeyframes('KFTypeAlpha', slot.keyframes.opacity),
    ].filter((x): x is Record<string, unknown> => x !== null);

    totalKeyframeCount +=
      slot.keyframes.positionX.length +
      slot.keyframes.positionY.length +
      slot.keyframes.scaleX.length +
      slot.keyframes.scaleY.length +
      slot.keyframes.rotation.length +
      slot.keyframes.opacity.length;

    const firstScaleX = slot.keyframes.scaleX[0]?.value[0] ?? 1;
    const firstScaleY = slot.keyframes.scaleY[0]?.value[0] ?? firstScaleX;
    const firstPosX = slot.keyframes.positionX[0]?.value[0] ?? 0;
    const firstPosY = slot.keyframes.positionY[0]?.value[0] ?? 0;
    const firstRot = slot.keyframes.rotation[0]?.value[0] ?? 0;
    const firstAlpha = slot.keyframes.opacity[0]?.value[0] ?? slot.opacity;

    const extraRefs = [speedId, canvasId, mappingId, animId];

    // Add effect track segments linked to this slot range
    for (const fx of slot.effects) {
      const fxMatId = makeUuid();
      materialsVideoEffects.push({
        id: fxMatId,
        type: 'video_effect',
        name: fx.capcutName,
        effect_id: fx.capcutResourceId,
        resource_id: fx.capcutResourceId,
        source_platform: 0,
        category_name: 'Alight Motion Import',
        adjust_params: Object.entries(fx.params).map(([k, v]) => ({
          name: k,
          value: typeof v === 'number' ? v : 0.5,
          raw_value: v,
        })),
        value: 1.0,
        version: '',
      });

      effectSegments.push({
        id: makeUuid(),
        material_id: fxMatId,
        target_timerange: { start: startUs, duration: segDurUs },
        render_index: 11000,
        visible: true,
        track_render_index: 0,
        common_keyframes: [],
      });
    }

    videoSegments.push({
      id: makeUuid(),
      material_id: materialId,
      source_timerange: {
        start: Math.round(slot.trimStartMs * 1000),
        duration: segDurUs,
      },
      target_timerange: {
        start: startUs,
        duration: segDurUs,
      },
      speed: slot.speed || 1,
      volume: 1.0,
      clip: {
        alpha: Number(firstAlpha.toFixed(4)),
        flip: { horizontal: false, vertical: false },
        rotation: Number(firstRot.toFixed(4)),
        scale: { x: Number(firstScaleX.toFixed(4)), y: Number(firstScaleY.toFixed(4)) },
        transform: { x: Number(firstPosX.toFixed(4)), y: Number(firstPosY.toFixed(4)) },
      },
      uniform_scale: { on: true, value: 1.0 },
      extra_material_refs: extraRefs,
      common_keyframes: commonKeyframes,
      visible: true,
      enable_adjust: true,
      enable_color_curves: true,
      enable_lut: true,
      render_index: 0,
    });
  }

  // Build text materials & text segments
  for (const txt of scene.textLayers) {
    const textMatId = makeUuid();
    const animId = makeUuid();
    const startUs = Math.round(txt.startMs * 1000);
    const durUs = Math.round(Math.max(100, txt.endMs - txt.startMs) * 1000);

    const contentPayload = JSON.stringify({
      text: txt.content,
      styles: [
        {
          fill: {
            alpha: 1,
            content: {
              solid: {
                alpha: 1,
                color: [1, 1, 1],
              },
            },
          },
          font: { id: '', path: '' },
          size: txt.fontSize,
          range: [0, txt.content.length],
        },
      ],
    });

    materialsTexts.push({
      id: textMatId,
      type: 'text',
      content: contentPayload,
      alignment: txt.align === 'left' ? 0 : txt.align === 'right' ? 2 : 1,
      font_size: txt.fontSize,
      text_color: txt.color,
      has_shadow: true,
      global_alpha: txt.opacity,
      check_flag: 7,
    });

    materialsAnimations.push({
      id: animId,
      type: 'sticker_animation',
      animations: [],
    });

    const textKfs = [
      buildCapCutKeyframes('KFTypeAlpha', txt.keyframes.opacity),
      buildCapCutKeyframes('KFTypeScaleX', txt.keyframes.scaleX),
    ].filter((x): x is Record<string, unknown> => x !== null);

    totalKeyframeCount += txt.keyframes.opacity.length + txt.keyframes.scaleX.length;

    textSegments.push({
      id: makeUuid(),
      material_id: textMatId,
      source_timerange: null,
      target_timerange: { start: startUs, duration: durUs },
      clip: {
        alpha: txt.opacity,
        flip: { horizontal: false, vertical: false },
        rotation: 0,
        scale: { x: 1, y: 1 },
        transform: { x: Number(txt.positionX.toFixed(4)), y: Number(txt.positionY.toFixed(4)) },
      },
      extra_material_refs: [animId],
      common_keyframes: textKfs,
      visible: true,
      render_index: 14000,
    });
  }

  // Build audio materials & audio segments
  for (const snd of scene.soundSlots) {
    const audioId = makeUuid();
    const speedId = makeUuid();
    const startUs = Math.round(snd.startMs * 1000);
    const durUs = Math.round(snd.durationMs * 1000);
    const audioName = snd.replacementName || snd.originalUri.split('/').pop() || `${snd.label}.mp3`;
    const audioPath = `##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##/Resources/${sanitizeFileName(audioName)}`;

    materialsAudios.push({
      id: audioId,
      type: 'extract_music',
      name: audioName,
      path: audioPath,
      duration: durUs,
      category_name: 'local',
      wave_points: [],
      check_flag: 1,
      local_material_id: snd.mappedHash,
    });

    materialsSpeeds.push({
      id: speedId,
      type: 'speed',
      mode: 0,
      speed: 1,
      curve_speed: null,
    });

    audioSegments.push({
      id: makeUuid(),
      material_id: audioId,
      source_timerange: { start: 0, duration: durUs },
      target_timerange: { start: startUs, duration: durUs },
      speed: 1,
      volume: snd.volume,
      extra_material_refs: [speedId],
      common_keyframes: [],
      visible: true,
    });
  }

  const tracks: Record<string, unknown>[] = [];
  if (videoSegments.length > 0) {
    tracks.push({
      id: makeUuid(),
      type: 'video',
      flag: 0,
      attribute: 0,
      segments: videoSegments,
    });
  }
  if (effectSegments.length > 0) {
    tracks.push({
      id: makeUuid(),
      type: 'effect',
      flag: 0,
      attribute: 0,
      segments: effectSegments,
    });
  }
  if (textSegments.length > 0) {
    tracks.push({
      id: makeUuid(),
      type: 'text',
      flag: 0,
      attribute: 0,
      segments: textSegments,
    });
  }
  if (audioSegments.length > 0) {
    tracks.push({
      id: makeUuid(),
      type: 'audio',
      flag: 0,
      attribute: 0,
      segments: audioSegments,
    });
  }

  // Merge cleanly into uploaded target CapCut draft JSON if supplied
  const baseDraft: Record<string, unknown> = targetDraft?.raw ? structuredClone(targetDraft.raw) : {};
  const existingMaterials =
    baseDraft.materials && typeof baseDraft.materials === 'object'
      ? (baseDraft.materials as Record<string, unknown>)
      : {};

  const draftContent: Record<string, unknown> = {
    ...baseDraft,
    id: draftId,
    name: draftName,
    fps: scene.fps,
    duration: durationUs,
    canvas_config: {
      width: scene.width,
      height: scene.height,
      ratio: scene.aspectRatioLabel === '9:16' ? 'original' : scene.aspectRatioLabel,
    },
    color_space: 0,
    version: 360000,
    new_version: (baseDraft.new_version as string) || '113.0.0',
    platform: baseDraft.platform || {
      app_id: 359289,
      app_source: 'cc',
      app_version: '12.6.0',
      os: 'android',
    },
    materials: {
      ...existingMaterials,
      videos: materialsVideos,
      audios: materialsAudios,
      texts: materialsTexts,
      speeds: materialsSpeeds,
      canvases: materialsCanvases,
      sound_channel_mappings: materialsSoundMappings,
      material_animations: materialsAnimations,
      video_effects: materialsVideoEffects,
      stickers: [],
      transitions: [],
      effects: [],
    },
    tracks,
    keyframes: {
      adjusts: [],
      audios: [],
      effects: [],
      filters: [],
      handwrites: [],
      stickers: [],
      texts: [],
      videos: [],
    },
    mutable_config: null,
    create_time: nowSec,
    update_time: nowSec,
    _am_converter_meta: {
      source: project.source,
      source_title: project.title,
      converted_at: new Date().toISOString(),
      target_draft_injected: Boolean(targetDraft),
    },
  };

  const draftMetaInfo: Record<string, unknown> = {
    draft_id: draftId,
    draft_name: draftName,
    draft_fold_path: `/storage/emulated/0/Android/data/com.lemon.lvoverseas/files/CapCut/User Data/Projects/com.lveditor.draft/${sanitizeFileName(draftName)}`,
    draft_resolution: `${scene.width}x${scene.height}`,
    tm_draft_create: nowUs,
    tm_draft_modified: nowUs,
    tm_duration: durationUs,
    draft_materials: [
      {
        type: 0,
        value: scene.mediaSlots.map((slot) => {
          const fname = slot.replacementName || slot.originalUri.split('/').pop() || `${slot.label}.jpg`;
          return {
            id: slot.mappedHash,
            metetype: slot.kind === 'video' ? 'video' : 'photo',
            extra_info: fname,
            file_Path: `./Resources/${sanitizeFileName(fname)}`,
            width: slot.width,
            height: slot.height,
            duration: Math.round((slot.endMs - slot.startMs) * 1000),
          };
        }),
      },
      {
        type: 1,
        value: scene.soundSlots.map((snd) => {
          const aname = snd.replacementName || snd.originalUri.split('/').pop() || `${snd.label}.mp3`;
          return {
            id: snd.mappedHash,
            metetype: 'music',
            extra_info: aname,
            file_Path: `./Resources/${sanitizeFileName(aname)}`,
            duration: Math.round(snd.durationMs * 1000),
          };
        }),
      },
    ],
  };

  const jsonBytes = new Blob([JSON.stringify(draftContent)]).size;
  const totalSegments = videoSegments.length + effectSegments.length + textSegments.length + audioSegments.length;
  const totalMaterials =
    materialsVideos.length + materialsAudios.length + materialsTexts.length + materialsVideoEffects.length;

  return {
    draftContent,
    draftMetaInfo,
    stats: {
      tracks: tracks.length,
      segments: totalSegments,
      materials: totalMaterials,
      keyframes: totalKeyframeCount,
      effects: materialsVideoEffects.length,
      durationSec: Number((scene.durationMs / 1000).toFixed(2)),
      jsonBytes,
    },
  };
}

export function downloadTextFile(filename: string, content: string, mime = 'application/json') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function buildCapCutDraftZip(
  project: StudioProject,
  result: CapCutConversionResult,
  replacedFiles: Map<string, File>,
  draftName: string
): Promise<Blob> {
  const zip = new JSZip();
  const folderName = sanitizeFileName(draftName || project.title);
  const root = zip.folder(folderName) || zip;

  root.file('draft_content.json', JSON.stringify(result.draftContent, null, 2));
  root.file('draft_meta_info.json', JSON.stringify(result.draftMetaInfo, null, 2));
  root.file('source_preset.xml', project.rawXml);

  const resources = root.folder('Resources');
  if (resources) {
    for (const slot of project.scene.mediaSlots) {
      const f = replacedFiles.get(slot.id);
      if (f) {
        const targetName = sanitizeFileName(slot.replacementName || f.name);
        resources.file(targetName, f);
      }
    }
    for (const snd of project.scene.soundSlots) {
      const f = replacedFiles.get(snd.id);
      if (f) {
        const targetName = sanitizeFileName(snd.replacementName || f.name);
        resources.file(targetName, f);
      }
    }
  }

  const guide = [
    'PANDUAN PEMASANGAN DRAFT CAPCUT',
    '================================',
    '',
    `Proyek     : ${draftName || project.title}`,
    `Resolusi   : ${project.scene.width}x${project.scene.height} (${project.scene.aspectRatioLabel})`,
    `FPS        : ${project.scene.fps} fps`,
    `Durasi     : ${(project.scene.durationMs / 1000).toFixed(2)} detik`,
    `Slot Media : ${project.scene.mediaSlots.length} slot`,
    `Keyframe   : ${result.stats.keyframes} keyframe`,
    `Efek       : ${result.stats.effects} efek`,
    '',
    'Langkah Memasang di CapCut:',
    '1. Buat proyek baru di CapCut dengan 1 foto sementara lalu tutup proyek.',
    '2. Ekstrak folder ZIP ini ke direktori proyek draft CapCut Anda:',
    '   - Android: Android/data/com.lemon.lvoverseas/files/CapCut/User Data/Projects/com.lveditor.draft/<nama_folder>/',
    '   - PC (Windows): AppData/Local/CapCut/User Data/Projects/com.lveditor.draft/<nama_folder>/',
    '   - macOS: Movies/CapCut/User Data/Projects/com.lveditor.draft/<nama_folder>/',
    '3. Ganti file draft_content.json dan draft_meta_info.json di folder proyek target (backup file lama dulu).',
    '4. Pastikan file foto/video/audio di folder Resources ikut disalin, atau tautkan ulang media di dalam CapCut.',
    '5. Buka kembali CapCut dan buka proyek Anda — keyframe, urutan clip, teks, dan efek siap dipakai!',
    '',
  ].join('\n');

  const installScript = `#!/system/bin/sh
# Skrip otomatis memasang draft CapCut lewat Manajer MT / Termux + Shizuku
if [ -d "/storage/emulated/0/Android/data/com.lemon.lvoverseas/files/CapCut/User Data/Projects/com.lveditor.draft" ]; then
  CAPCUT_DIR="/storage/emulated/0/Android/data/com.lemon.lvoverseas/files/CapCut/User Data/Projects/com.lveditor.draft"
elif [ -d "/sdcard/Android/data/com.lemon.lvoverseas/files/CapCut/User Data/Projects/com.lveditor.draft" ]; then
  CAPCUT_DIR="/sdcard/Android/data/com.lemon.lvoverseas/files/CapCut/User Data/Projects/com.lveditor.draft"
else
  echo "GAGAL: Folder CapCut tidak dapat diakses."
  echo "Pastikan Shizuku berstatus Running dan aktifkan izin Shell/Shizuku di Manajer MT."
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
LATEST=$(ls -1td "$CAPCUT_DIR"/*/ 2>/dev/null | grep -v '/\.' | head -n 1)

if [ -z "$LATEST" ]; then
  echo "GAGAL: Belum ada proyek CapCut."
  echo "Buka CapCut -> buat 1 proyek baru dengan 1 foto -> tutup CapCut -> jalankan lagi."
  exit 1
fi

echo "Target proyek CapCut terbaru:"
echo "$LATEST"

if [ -f "\${LATEST}draft_content.json" ]; then
  cp "\${LATEST}draft_content.json" "\${LATEST}draft_content.backup.json"
  echo "Backup lama disimpan: draft_content.backup.json"
fi

cp -f "$SCRIPT_DIR/draft_content.json" "\${LATEST}draft_content.json" || exit 1
cp -f "$SCRIPT_DIR/draft_meta_info.json" "\${LATEST}draft_meta_info.json" || exit 1

if [ -d "$SCRIPT_DIR/Resources" ]; then
  mkdir -p "\${LATEST}Resources"
  cp -f "$SCRIPT_DIR/Resources/"* "\${LATEST}Resources/" 2>/dev/null
fi

echo "----------------------------------------"
echo "BERHASIL DIPASANG KE CAPCUT!"
echo "Tutup paksa lalu buka kembali aplikasi CapCut."
`;

  root.file('pasang_ke_capcut.sh', installScript);
  root.file('CARA_PASANG_CAPCUT.txt', guide);

  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

export function buildOneTapInstallCommand(zipFileName: string): string {
  const safeZip = sanitizeFileName(zipFileName);
  const folder = safeZip.replace(/\.zip$/i, '');
  return `unzip -o "/sdcard/Download/${safeZip}" -d "/sdcard/Download/${folder}" && (command -v rish >/dev/null && rish -c 'sh "/sdcard/Download/${folder}"/*/pasang_ke_capcut.sh' || sh "/sdcard/Download/${folder}"/*/pasang_ke_capcut.sh)`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
