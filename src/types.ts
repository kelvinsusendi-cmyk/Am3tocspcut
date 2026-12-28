export type ProjectSource = 'xml' | 'link' | 'sample';

export type MediaKind = 'image' | 'video';

export interface AMKeyframe {
  /** Normalized progress 0..1 within the layer duration, or time in ms relative to layer start */
  timeMs: number;
  value: number[];
  easing?: string;
}

export interface AMEffect {
  id: string;
  amType: string;
  label: string;
  capcutName: string;
  capcutResourceId: string;
  params: Record<string, number | string>;
}

export interface AMMediaSlot {
  id: string;
  index: number;
  label: string;
  kind: MediaKind;
  originalUri: string;
  mappedHash: string;
  startMs: number;
  endMs: number;
  trimStartMs: number;
  trimEndMs: number;
  width: number;
  height: number;
  speed: number;
  opacity: number;
  layerLabel: string;
  keyframes: {
    positionX: AMKeyframe[];
    positionY: AMKeyframe[];
    scaleX: AMKeyframe[];
    scaleY: AMKeyframe[];
    rotation: AMKeyframe[];
    opacity: AMKeyframe[];
  };
  effects: AMEffect[];
  /** Client-side replacement info (in-memory URL & optional file blob for ZIP) */
  replacementName?: string;
  replacementUrl?: string;
  replacementMime?: string;
  replacementSize?: number;
}

export interface AMSoundSlot {
  id: string;
  label: string;
  originalUri: string;
  mappedHash: string;
  startMs: number;
  durationMs: number;
  volume: number;
  replacementName?: string;
  replacementUrl?: string;
  replacementMime?: string;
  replacementSize?: number;
}

export interface AMTextLayer {
  id: string;
  content: string;
  startMs: number;
  endMs: number;
  fontSize: number;
  color: string;
  align: 'left' | 'center' | 'right';
  positionX: number;
  positionY: number;
  opacity: number;
  keyframes: {
    opacity: AMKeyframe[];
    positionY: AMKeyframe[];
    scaleX: AMKeyframe[];
  };
}

export interface ParsedAMScene {
  title: string;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  aspectRatioLabel: string;
  backgroundHex: string;
  mediaSlots: AMMediaSlot[];
  soundSlots: AMSoundSlot[];
  textLayers: AMTextLayer[];
  totalKeyframes: number;
  totalEffects: number;
  isAlightMotionXml: boolean;
  warnings: string[];
}

export interface StudioProject {
  id: string;
  title: string;
  source: ProjectSource;
  sourceUrl?: string;
  createdAt: string;
  updatedAt: string;
  rawXml: string;
  scene: ParsedAMScene;
  targetDraftName: string;
  targetDraftCode: string;
  thumbnailAccent: string;
}

export interface UploadedTargetDraft {
  fileName: string;
  draftName: string;
  draftId: string;
  raw: Record<string, unknown>;
  canvasWidth?: number;
  canvasHeight?: number;
  appVersion?: string;
}

export interface ExportStats {
  tracks: number;
  segments: number;
  materials: number;
  keyframes: number;
  effects: number;
  durationSec: number;
  jsonBytes: number;
}

export interface CapCutConversionResult {
  draftContent: Record<string, unknown>;
  draftMetaInfo: Record<string, unknown>;
  stats: ExportStats;
}
