import type {
  AMEffect,
  AMKeyframe,
  AMMediaSlot,
  AMSoundSlot,
  AMTextLayer,
  ParsedAMScene,
  StudioProject,
} from '../types';

const EFFECT_MAP: Record<string, { label: string; capcutName: string; resourceId: string }> = {
  'com.alightcreative.effects.motionblur': {
    label: 'Motion Blur',
    capcutName: 'Blur Gerak',
    resourceId: 'cc_motion_blur_01',
  },
  'com.alightcreative.effects.gaussianblur': {
    label: 'Gaussian Blur',
    capcutName: 'Kabur',
    resourceId: 'cc_gaussian_blur_01',
  },
  'com.alightcreative.effects.tile': {
    label: 'Tiles (Mirror)',
    capcutName: 'Ubin Cermin',
    resourceId: 'cc_tiles_mirror_01',
  },
  'com.alightcreative.effects.oscillate': {
    label: 'Oscillate / Shake',
    capcutName: 'Guncangan Kamera',
    resourceId: 'cc_shake_osc_01',
  },
  'com.alightcreative.effects.swing': {
    label: 'Swing',
    capcutName: 'Ayunan',
    resourceId: 'cc_swing_01',
  },
  'com.alightcreative.effects.exposure': {
    label: 'Exposure / Gamma',
    capcutName: 'Kilat Eksposur',
    resourceId: 'cc_exposure_flash_01',
  },
  'com.alightcreative.effects.vignette': {
    label: 'Vignette',
    capcutName: 'Vinyet',
    resourceId: 'cc_vignette_01',
  },
  'com.alightcreative.effects.chromaticaberration': {
    label: 'RGB Split',
    capcutName: 'Aberasi Kromatik',
    resourceId: 'cc_rgb_split_01',
  },
  'com.alightcreative.effects.hueshift': {
    label: 'Hue Shift',
    capcutName: 'Pergeseran Warna',
    resourceId: 'cc_hue_shift_01',
  },
  'com.alightcreative.effects.glow': {
    label: 'Glow',
    capcutName: 'Cahaya Lembut',
    resourceId: 'cc_glow_01',
  },
  'com.alightcreative.effects.wavewarp': {
    label: 'Wave Warp',
    capcutName: 'Gelombang',
    resourceId: 'cc_wave_warp_01',
  },
};

function deterministicHash(seed: string): string {
  let h1 = 0xdeadbeef ^ seed.length;
  let h2 = 0x41c6ce57 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const partA = (h2 >>> 0).toString(16).padStart(8, '0');
  const partB = (h1 >>> 0).toString(16).padStart(8, '0');
  const partC = ((h1 ^ h2) >>> 0).toString(16).padStart(8, '0');
  return `${partA}${partB}${partC}`.toUpperCase();
}

function parseColor(raw: string | null | undefined, fallback = '#0D101B'): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-fA-F]{8}$/.test(trimmed)) {
    // Alight Motion stores ARGB (#ffrrggbb)
    return `#${trimmed.slice(3)}`;
  }
  return fallback;
}

function parseNumbers(raw: string | null | undefined): number[] {
  if (!raw) return [];
  return raw
    .split(/[,\s]+/)
    .map((v) => Number.parseFloat(v))
    .filter((n) => Number.isFinite(n));
}

function parseTimeMs(raw: string | null | undefined, fallback = 0): number {
  if (!raw) return fallback;
  const num = Number.parseFloat(raw);
  return Number.isFinite(num) ? Math.max(0, Math.round(num)) : fallback;
}

export function detectAspectRatioLabel(width: number, height: number): string {
  if (width <= 0 || height <= 0) return '9:16';
  const ratio = width / height;
  if (Math.abs(ratio - 9 / 16) < 0.08) return '9:16';
  if (Math.abs(ratio - 16 / 9) < 0.08) return '16:9';
  if (Math.abs(ratio - 1) < 0.08) return '1:1';
  if (Math.abs(ratio - 4 / 5) < 0.08) return '4:5';
  if (Math.abs(ratio - 3 / 4) < 0.08) return '3:4';
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const d = gcd(Math.round(width), Math.round(height));
  return `${Math.round(width / d)}:${Math.round(height / d)}`;
}

function parseKeyframesFromEl(el: Element | null, durationMs: number): AMKeyframe[] {
  if (!el) return [];
  const kfs = Array.from(el.getElementsByTagName('kf'));
  const parsed: AMKeyframe[] = [];

  for (const kf of kfs) {
    const tAttr = kf.getAttribute('t');
    const vAttr = kf.getAttribute('v');
    const easing = kf.getAttribute('e') || kf.getAttribute('easing') || undefined;
    if (vAttr == null) continue;
    const vals = parseNumbers(vAttr);
    if (vals.length === 0) continue;

    // Alight Motion stores kf t="0.0".."1.0" as normalized progress of the layer duration
    let timeMs = 0;
    if (tAttr != null) {
      const tVal = Number.parseFloat(tAttr);
      if (Number.isFinite(tVal)) {
        timeMs = tVal <= 1.001 ? Math.round(Math.max(0, Math.min(1, tVal)) * durationMs) : Math.round(tVal);
      }
    }
    parsed.push({ timeMs, value: vals, easing });
  }

  return parsed.sort((a, b) => a.timeMs - b.timeMs);
}

function extractEffectsFromElement(layerEl: Element, seedPrefix: string): AMEffect[] {
  const effectEls = Array.from(layerEl.getElementsByTagName('effect'));
  const results: AMEffect[] = [];

  effectEls.forEach((ef, idx) => {
    const amType = ef.getAttribute('id') || ef.getAttribute('type') || 'com.alightcreative.effects.custom';
    const mapped = EFFECT_MAP[amType.toLowerCase()];
    const rawLabel =
      ef.getAttribute('label') ||
      mapped?.label ||
      amType.split('.').pop() ||
      `Efek ${idx + 1}`;
    const params: Record<string, number | string> = {};
    const props = Array.from(ef.getElementsByTagName('property'));
    props.forEach((p) => {
      const name = p.getAttribute('name');
      const val = p.getAttribute('value');
      if (!name) return;
      if (val != null) {
        const parsedNum = Number.parseFloat(val);
        params[name] = Number.isFinite(parsedNum) ? parsedNum : val;
      } else {
        const firstKf = p.getElementsByTagName('kf')[0];
        if (firstKf?.getAttribute('v')) {
          params[name] = firstKf.getAttribute('v') || '';
        }
      }
    });

    results.push({
      id: `${seedPrefix}_fx_${idx}`,
      amType,
      label: rawLabel,
      capcutName: mapped?.capcutName || rawLabel,
      capcutResourceId: mapped?.resourceId || `cc_custom_${idx}`,
      params,
    });
  });

  return results;
}

export function formatTimeSec(ms: number): string {
  const sec = Math.max(0, ms) / 1000;
  return `${sec.toFixed(2)}s`;
}

export function formatDurationCompact(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function parseAlightMotionXml(xmlText: string, fallbackTitle = 'Preset Alight Motion'): ParsedAMScene {
  const cleaned = xmlText.trim();
  if (!cleaned) {
    throw new Error('Isi XML kosong. Pilih file .xml atau tempel kode XML terlebih dahulu.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(cleaned, 'application/xml');
  const parseError = doc.getElementsByTagName('parsererror')[0];
  if (parseError) {
    throw new Error('Format XML tidak valid. Periksa kembali tag pembuka dan penutup pada file XML.');
  }

  const sceneEl = doc.getElementsByTagName('scene')[0];
  const rootEl = doc.documentElement;
  const warnings: string[] = [];

  const isAM = Boolean(
    sceneEl ||
      doc.getElementsByTagName('media').length > 0 ||
      doc.getElementsByTagName('shape').length > 0 ||
      doc.getElementsByTagName('transform').length > 0 ||
      rootEl.getAttribute('amver') != null
  );

  const width = Number.parseInt(sceneEl?.getAttribute('width') || rootEl.getAttribute('width') || '1080', 10) || 1080;
  const height = Number.parseInt(sceneEl?.getAttribute('height') || rootEl.getAttribute('height') || '1920', 10) || 1920;
  const fps = Number.parseInt(sceneEl?.getAttribute('fps') || rootEl.getAttribute('fps') || '30', 10) || 30;
  const declaredDuration = parseTimeMs(
    sceneEl?.getAttribute('totalTime') || rootEl.getAttribute('totalTime') || rootEl.getAttribute('duration'),
    0
  );
  const title = sceneEl?.getAttribute('title') || rootEl.getAttribute('title') || fallbackTitle;
  const backgroundHex = parseColor(sceneEl?.getAttribute('bgcolor'), '#0D101B');

  const mediaSlots: AMMediaSlot[] = [];
  const soundSlots: AMSoundSlot[] = [];
  const textLayers: AMTextLayer[] = [];

  // Map URI lookup from <media> elements
  const mediaElMap = new Map<string, { uri: string; type: string; width: number; height: number }>();
  Array.from(doc.getElementsByTagName('media')).forEach((m, idx) => {
    const uri = m.getAttribute('uri') || `media_${idx}`;
    const type = (m.getAttribute('type') || 'image/jpeg').toLowerCase();
    const mw = Number.parseInt(m.getAttribute('width') || String(width), 10) || width;
    const mh = Number.parseInt(m.getAttribute('height') || String(height), 10) || height;
    const key = m.getAttribute('id') || uri;
    mediaElMap.set(key, { uri, type, width: mw, height: mh });
  });

  // Collect layers inside <scene> or root
  const container = sceneEl || rootEl;
  const allLayers = Array.from(container.children).filter((el) =>
    ['shape', 'image', 'video', 'audio', 'text', 'embedScene', 'nullobj'].includes(el.tagName)
  );

  let mediaCounter = 0;
  let soundCounter = 0;
  let textCounter = 0;
  let maxEndMs = declaredDuration;
  let totalKeyframes = 0;
  let totalEffects = 0;

  for (const el of allLayers) {
    const tag = el.tagName;
    const startMs = parseTimeMs(el.getAttribute('startTime'), 0);
    const endMs = Math.max(startMs + 250, parseTimeMs(el.getAttribute('endTime'), startMs + 3000));
    const durationMs = Math.max(250, endMs - startMs);
    if (endMs > maxEndMs) maxEndMs = endMs;

    const label = el.getAttribute('label') || '';
    const speedRaw = Number.parseFloat(el.getAttribute('speed') || '1');
    const speed = Number.isFinite(speedRaw) && speedRaw > 0 ? speedRaw : 1;

    // Audio layers
    if (tag === 'audio') {
      soundCounter += 1;
      const uri = el.getAttribute('src') || el.getAttribute('uri') || `audio_track_${soundCounter}.mp3`;
      const baseName = uri.split('/').pop() || `sound_${soundCounter}.mp3`;
      const volAttr = Number.parseFloat(el.getAttribute('volume') || '1');
      soundSlots.push({
        id: `sound_${soundCounter}`,
        label: label || baseName,
        originalUri: uri,
        mappedHash: deterministicHash(`${title}_audio_${uri}_${soundCounter}`).slice(0, 18),
        startMs,
        durationMs,
        volume: Number.isFinite(volAttr) ? Math.max(0, Math.min(2, volAttr)) : 1,
      });
      continue;
    }

    // Text layers
    if (tag === 'text') {
      textCounter += 1;
      const contentEl = el.getElementsByTagName('content')[0];
      const textContent = (contentEl?.textContent || el.getAttribute('text') || label || `Teks ${textCounter}`).trim();
      const sizeRaw = Number.parseFloat(el.getAttribute('size') || el.getAttribute('fontSize') || '28');
      const fontSize = Number.isFinite(sizeRaw) ? Math.max(12, Math.min(96, sizeRaw)) : 28;
      const alignAttr = (el.getAttribute('align') || 'center').toLowerCase();
      const align: 'left' | 'center' | 'right' =
        alignAttr === 'left' || alignAttr === 'right' ? alignAttr : 'center';
      const fillEl = el.getElementsByTagName('fillColor')[0];
      const color = parseColor(fillEl?.getAttribute('value') || el.getAttribute('color'), '#FFFFFF');

      const transformEl = el.getElementsByTagName('transform')[0];
      const locEl = transformEl?.getElementsByTagName('location')[0] || null;
      const scaleEl = transformEl?.getElementsByTagName('scale')[0] || null;
      const opacityEl = transformEl?.getElementsByTagName('opacity')[0] || null;

      const locStatic = parseNumbers(locEl?.getAttribute('value'));
      const opacityStatic = Number.parseFloat(opacityEl?.getAttribute('value') || '1');

      const kfOpacity = parseKeyframesFromEl(opacityEl, durationMs);
      const kfScale = parseKeyframesFromEl(scaleEl, durationMs);
      const kfLoc = parseKeyframesFromEl(locEl, durationMs);
      const kfPosY = kfLoc.map((k) => ({
        timeMs: k.timeMs,
        value: [k.value[1] ?? k.value[0] ?? height / 2],
        easing: k.easing,
      }));
      totalKeyframes += kfOpacity.length + kfScale.length + kfPosY.length;

      textLayers.push({
        id: `text_${textCounter}`,
        content: textContent,
        startMs,
        endMs,
        fontSize,
        color,
        align,
        positionX: locStatic.length >= 1 ? (locStatic[0] - width / 2) / (width / 2) : 0,
        positionY: locStatic.length >= 2 ? (locStatic[1] - height / 2) / (height / 2) : 0,
        opacity: Number.isFinite(opacityStatic) ? Math.max(0, Math.min(1, opacityStatic)) : 1,
        keyframes: {
          opacity: kfOpacity,
          positionY: kfPosY,
          scaleX: kfScale,
        },
      });
      continue;
    }

    // Visual media layers: shape with fillImage, image, video
    const fillImageEl = el.getElementsByTagName('fillImage')[0];
    const hasMediaUri =
      tag === 'image' ||
      tag === 'video' ||
      Boolean(fillImageEl?.getAttribute('uri')) ||
      Boolean(el.getAttribute('src')) ||
      Boolean(el.getAttribute('uri')) ||
      Boolean(el.getAttribute('fillType') === 'media');

    if (hasMediaUri) {
      mediaCounter += 1;
      const rawUri =
        el.getAttribute('src') ||
        el.getAttribute('uri') ||
        fillImageEl?.getAttribute('uri') ||
        `media_slot_${mediaCounter}.jpg`;
      const meta = mediaElMap.get(rawUri);
      const isVideo =
        tag === 'video' ||
        meta?.type.startsWith('video') ||
        /\.(mp4|mov|webm|mkv)$/i.test(rawUri);

      const transformEl = el.getElementsByTagName('transform')[0];
      const locEl = transformEl?.getElementsByTagName('location')[0] || null;
      const scaleEl = transformEl?.getElementsByTagName('scale')[0] || null;
      const rotEl = transformEl?.getElementsByTagName('rotation')[0] || null;
      const opEl = transformEl?.getElementsByTagName('opacity')[0] || null;

      const rawLocKfs = parseKeyframesFromEl(locEl, durationMs);
      const rawScaleKfs = parseKeyframesFromEl(scaleEl, durationMs);
      const rawRotKfs = parseKeyframesFromEl(rotEl, durationMs);
      const rawOpKfs = parseKeyframesFromEl(opEl, durationMs);

      const positionX: AMKeyframe[] = rawLocKfs.map((k) => ({
        timeMs: k.timeMs,
        value: [((k.value[0] ?? width / 2) - width / 2) / (width / 2)],
        easing: k.easing,
      }));
      const positionY: AMKeyframe[] = rawLocKfs.map((k) => ({
        timeMs: k.timeMs,
        value: [((k.value[1] ?? height / 2) - height / 2) / (height / 2)],
        easing: k.easing,
      }));
      const scaleX: AMKeyframe[] = rawScaleKfs.map((k) => ({
        timeMs: k.timeMs,
        value: [k.value[0] ?? 1],
        easing: k.easing,
      }));
      const scaleY: AMKeyframe[] = rawScaleKfs.map((k) => ({
        timeMs: k.timeMs,
        value: [k.value[1] ?? k.value[0] ?? 1],
        easing: k.easing,
      }));

      // If no keyframes on scale, check static scale value
      if (scaleX.length === 0 && scaleEl?.getAttribute('value')) {
        const sNums = parseNumbers(scaleEl.getAttribute('value'));
        if (sNums.length >= 1) {
          scaleX.push({ timeMs: 0, value: [sNums[0]] });
          scaleY.push({ timeMs: 0, value: [sNums[1] ?? sNums[0]] });
        }
      }

      const effects = extractEffectsFromElement(el, `slot_${mediaCounter}`);
      totalKeyframes += positionX.length + positionY.length + scaleX.length + scaleY.length + rawRotKfs.length + rawOpKfs.length;
      totalEffects += effects.length;

      const opVal = Number.parseFloat(opEl?.getAttribute('value') || '1');

      mediaSlots.push({
        id: `slot_${mediaCounter}`,
        index: mediaCounter,
        label: isVideo ? `Video ${mediaCounter}` : `Foto ${mediaCounter}`,
        kind: isVideo ? 'video' : 'image',
        originalUri: rawUri,
        mappedHash: deterministicHash(`${title}_${rawUri}_${mediaCounter}`),
        startMs,
        endMs,
        trimStartMs: parseTimeMs(el.getAttribute('inTime'), 0),
        trimEndMs: parseTimeMs(el.getAttribute('outTime'), durationMs),
        width: meta?.width || width,
        height: meta?.height || height,
        speed,
        opacity: Number.isFinite(opVal) ? Math.max(0, Math.min(1, opVal)) : 1,
        layerLabel: label || (isVideo ? `Clip Video ${mediaCounter}` : `Layer Foto ${mediaCounter}`),
        keyframes: {
          positionX,
          positionY,
          scaleX,
          scaleY,
          rotation: rawRotKfs,
          opacity: rawOpKfs,
        },
        effects,
      });
    }
  }

  // Fallback for generic/non-AM XML files so the user still gets a working slot preview & JSON conversion
  if (!isAM && mediaSlots.length === 0) {
    warnings.push(
      'File ini terdeteksi sebagai XML umum (bukan struktur preset Alight Motion). Anda tetap dapat mengonversi dan mengunduh hasil JSON penuh di tab JSON Inspector.'
    );
  } else if (isAM && mediaSlots.length === 0) {
    // Check if there are plain <media> tags declared without <shape> layers
    Array.from(doc.getElementsByTagName('media')).forEach((m, idx) => {
      const uri = m.getAttribute('uri') || `media_${idx + 1}.jpg`;
      const isVid = (m.getAttribute('type') || '').toLowerCase().includes('video') || /\.(mp4|mov|webm)$/i.test(uri);
      const startMs = idx * 3000;
      const endMs = startMs + 3000;
      if (endMs > maxEndMs) maxEndMs = endMs;
      mediaSlots.push({
        id: `slot_${idx + 1}`,
        index: idx + 1,
        label: isVid ? `Video ${idx + 1}` : `Foto ${idx + 1}`,
        kind: isVid ? 'video' : 'image',
        originalUri: uri,
        mappedHash: deterministicHash(`${title}_${uri}_${idx + 1}`),
        startMs,
        endMs,
        trimStartMs: 0,
        trimEndMs: 3000,
        width,
        height,
        speed: 1,
        opacity: 1,
        layerLabel: uri.split('/').pop() || `Media ${idx + 1}`,
        keyframes: { positionX: [], positionY: [], scaleX: [], scaleY: [], rotation: [], opacity: [] },
        effects: [],
      });
    });
  }

  // If XML had <audio> inside <media> list rather than direct layer
  if (soundSlots.length === 0) {
    const audioMedias = Array.from(doc.getElementsByTagName('media')).filter((m) =>
      (m.getAttribute('type') || '').toLowerCase().includes('audio')
    );
    audioMedias.forEach((m, idx) => {
      const uri = m.getAttribute('uri') || `audio_${idx + 1}.mp3`;
      soundSlots.push({
        id: `sound_${idx + 1}`,
        label: uri.split('/').pop() || `Sound ${idx + 1}`,
        originalUri: uri,
        mappedHash: deterministicHash(`${title}_aud_${uri}_${idx}`).slice(0, 18),
        startMs: 0,
        durationMs: maxEndMs || 14000,
        volume: 1,
      });
    });
  }

  return {
    title,
    width,
    height,
    fps,
    durationMs: maxEndMs || 14000,
    aspectRatioLabel: detectAspectRatioLabel(width, height),
    backgroundHex,
    mediaSlots,
    soundSlots,
    textLayers,
    totalKeyframes,
    totalEffects,
    isAlightMotionXml: isAM,
    warnings,
  };
}

/**
 * Generic lossless XML -> JSON converter for inspecting raw XML structure
 * as JSON (or converting non-AM XML files).
 */
export function convertGenericXmlToJson(xmlText: string): Record<string, unknown> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText.trim(), 'application/xml');
  const parseError = doc.getElementsByTagName('parsererror')[0];
  if (parseError) {
    throw new Error('XML tidak valid untuk dikonversi ke JSON.');
  }

  function nodeToValue(node: Element): unknown {
    const obj: Record<string, unknown> = {};
    if (node.attributes.length > 0) {
      const attrs: Record<string, string> = {};
      for (const attr of Array.from(node.attributes)) {
        attrs[attr.name] = attr.value;
      }
      obj['@attributes'] = attrs;
    }

    const childElements = Array.from(node.children);
    if (childElements.length === 0) {
      const text = (node.textContent || '').trim();
      if (Object.keys(obj).length === 0) {
        return text || '';
      }
      if (text) {
        obj['#text'] = text;
      }
      return obj;
    }

    for (const child of childElements) {
      const val = nodeToValue(child);
      if (obj[child.tagName] === undefined) {
        obj[child.tagName] = val;
      } else if (Array.isArray(obj[child.tagName])) {
        (obj[child.tagName] as unknown[]).push(val);
      } else {
        obj[child.tagName] = [obj[child.tagName], val];
      }
    }
    return obj;
  }

  return {
    [doc.documentElement.tagName]: nodeToValue(doc.documentElement),
  };
}

/**
 * Genuine built-in starter Alight Motion XML preset so users can immediately
 * test slot replacement, live timeline keyframe playback, CapCut JSON generation,
 * and ZIP download before uploading their own XML file.
 */
export const SAMPLE_AM_XML = `<?xml version="1.0" encoding="utf-8"?>
<scene title="Contoh Preset Velocity 9:16" width="1080" height="1920" fps="30" totalTime="14060" bgcolor="#0D101B" amver="50012">
  <media uri="slot_01_intro.jpg" type="image/jpeg" width="1080" height="1920" />
  <media uri="slot_02_drop.jpg" type="image/jpeg" width="1080" height="1920" />
  <media uri="slot_03_zoom.jpg" type="image/jpeg" width="1080" height="1920" />
  <media uri="slot_04_outro.jpg" type="image/jpeg" width="1080" height="1920" />
  <media uri="beat_velocity_sample.mp3" type="audio/mpeg" />

  <shape id="101" label="Foto Intro" startTime="0" endTime="3400" fillType="media">
    <fillImage uri="slot_01_intro.jpg" />
    <transform>
      <location value="540.0,960.0,0.0">
        <kf t="0.00" v="540.0,960.0,0.0" e="cubicBezier 0.25 0.1 0.25 1.0" />
        <kf t="0.72" v="540.0,930.0,0.0" e="cubicBezier 0.42 0.0 0.58 1.0" />
        <kf t="1.00" v="540.0,960.0,0.0" />
      </location>
      <scale value="1.0,1.0">
        <kf t="0.00" v="1.05,1.05" e="cubicBezier 0.16 1.0 0.3 1.0" />
        <kf t="0.65" v="1.18,1.18" e="cubicBezier 0.7 0.0 0.84 0.0" />
        <kf t="1.00" v="1.42,1.42" />
      </scale>
      <rotation value="0.0">
        <kf t="0.00" v="0.0" />
        <kf t="0.80" v="-2.5" />
        <kf t="1.00" v="4.0" />
      </rotation>
      <opacity value="1.0">
        <kf t="0.00" v="0.0" />
        <kf t="0.14" v="1.0" />
        <kf t="1.00" v="1.0" />
      </opacity>
    </transform>
    <effect id="com.alightcreative.effects.motionblur" label="Motion Blur">
      <property name="tune" value="1.2" />
    </effect>
    <effect id="com.alightcreative.effects.vignette" label="Vignette">
      <property name="size" value="0.85" />
      <property name="strength" value="0.35" />
    </effect>
  </shape>

  <shape id="102" label="Foto Beat Drop" startTime="3400" endTime="7730" fillType="media">
    <fillImage uri="slot_02_drop.jpg" />
    <transform>
      <location value="540.0,960.0,0.0">
        <kf t="0.00" v="510.0,960.0,0.0" e="cubicBezier 0.16 1.0 0.3 1.0" />
        <kf t="0.22" v="570.0,945.0,0.0" />
        <kf t="0.45" v="540.0,960.0,0.0" />
        <kf t="1.00" v="540.0,985.0,0.0" />
      </location>
      <scale value="1.0,1.0">
        <kf t="0.00" v="1.52,1.52" e="cubicBezier 0.16 1.0 0.3 1.0" />
        <kf t="0.25" v="1.04,1.04" />
        <kf t="0.72" v="1.16,1.16" />
        <kf t="1.00" v="1.38,1.38" />
      </scale>
      <rotation value="0.0">
        <kf t="0.00" v="-5.5" e="cubicBezier 0.16 1.0 0.3 1.0" />
        <kf t="0.28" v="2.0" />
        <kf t="0.65" v="0.0" />
        <kf t="1.00" v="-3.0" />
      </rotation>
      <opacity value="1.0">
        <kf t="0.00" v="0.82" />
        <kf t="0.12" v="1.0" />
        <kf t="1.00" v="1.0" />
      </opacity>
    </transform>
    <effect id="com.alightcreative.effects.tile" label="Tiles (Mirror)">
      <property name="crop" value="1.0" />
      <property name="mirror" value="1" />
    </effect>
    <effect id="com.alightcreative.effects.oscillate" label="Oscillate / Shake">
      <property name="angle" value="45" />
      <property name="freq" value="3.8" />
      <property name="mag" value="18" />
    </effect>
    <effect id="com.alightcreative.effects.exposure" label="Exposure / Gamma">
      <property name="exposure" value="0.65" />
    </effect>
  </shape>

  <shape id="103" label="Foto Zoom Transisi" startTime="7730" endTime="12230" fillType="media">
    <fillImage uri="slot_03_zoom.jpg" />
    <transform>
      <location value="540.0,960.0,0.0">
        <kf t="0.00" v="540.0,900.0,0.0" e="cubicBezier 0.16 1.0 0.3 1.0" />
        <kf t="0.30" v="540.0,960.0,0.0" />
        <kf t="1.00" v="540.0,940.0,0.0" />
      </location>
      <scale value="1.0,1.0">
        <kf t="0.00" v="1.44,1.44" e="cubicBezier 0.16 1.0 0.3 1.0" />
        <kf t="0.35" v="1.02,1.02" />
        <kf t="0.80" v="1.15,1.15" />
        <kf t="1.00" v="1.28,1.28" />
      </scale>
      <rotation value="0.0">
        <kf t="0.00" v="4.5" />
        <kf t="0.32" v="0.0" />
        <kf t="1.00" v="-2.0" />
      </rotation>
      <opacity value="1.0">
        <kf t="0.00" v="1.0" />
        <kf t="1.00" v="1.0" />
      </opacity>
    </transform>
    <effect id="com.alightcreative.effects.chromaticaberration" label="RGB Split">
      <property name="strength" value="0.28" />
    </effect>
    <effect id="com.alightcreative.effects.swing" label="Swing">
      <property name="freq" value="1.4" />
      <property name="angle" value="3.0" />
    </effect>
  </shape>

  <shape id="104" label="Foto Outro" startTime="12230" endTime="14060" fillType="media">
    <fillImage uri="slot_04_outro.jpg" />
    <transform>
      <location value="540.0,960.0,0.0">
        <kf t="0.00" v="540.0,960.0,0.0" />
        <kf t="1.00" v="540.0,960.0,0.0" />
      </location>
      <scale value="1.0,1.0">
        <kf t="0.00" v="1.25,1.25" e="cubicBezier 0.16 1.0 0.3 1.0" />
        <kf t="1.00" v="1.0,1.0" />
      </scale>
      <rotation value="0.0" />
      <opacity value="1.0">
        <kf t="0.00" v="1.0" />
        <kf t="0.65" v="1.0" />
        <kf t="1.00" v="0.0" />
      </opacity>
    </transform>
    <effect id="com.alightcreative.effects.gaussianblur" label="Gaussian Blur">
      <property name="strength" value="0.18" />
    </effect>
  </shape>

  <text id="201" label="Watermark Teks" startTime="0" endTime="14060" size="30" align="center">
    <content>Foto Anda 9:16</content>
    <fillColor value="#FFFFFF" />
    <transform>
      <location value="540.0,1040.0,0.0" />
      <scale value="1.0,1.0">
        <kf t="0.00" v="0.92,0.92" />
        <kf t="0.10" v="1.0,1.0" />
        <kf t="0.90" v="1.0,1.0" />
        <kf t="1.00" v="0.95,0.95" />
      </scale>
      <opacity value="0.88">
        <kf t="0.00" v="0.0" />
        <kf t="0.12" v="0.88" />
        <kf t="0.88" v="0.88" />
        <kf t="1.00" v="0.0" />
      </opacity>
    </transform>
  </text>

  <audio id="301" label="beat_velocity_sample.mp3" src="beat_velocity_sample.mp3" startTime="0" endTime="14060" volume="1.0" />
</scene>`;

export function createStarterSampleProject(): StudioProject {
  const scene = parseAlightMotionXml(SAMPLE_AM_XML, 'Contoh Preset Velocity 9:16');
  const now = new Date().toISOString();
  return {
    id: 'sample_velocity_916',
    title: 'Contoh Preset Velocity 9:16',
    source: 'sample',
    createdAt: now,
    updatedAt: now,
    rawXml: SAMPLE_AM_XML,
    scene,
    targetDraftName: '1205-02',
    targetDraftCode: '5P23',
    thumbnailAccent: '#4F7CF7',
  };
}
