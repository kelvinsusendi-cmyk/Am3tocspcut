import type { StudioProject } from '../types';
import { createStarterSampleProject } from './amXmlParser';

const STORAGE_KEY = 'am_capcut_studio_projects_v1';

/** Strip volatile in-memory object URLs before saving to localStorage */
function serializeProjects(projects: StudioProject[]): StudioProject[] {
  return projects.map((p) => ({
    ...p,
    scene: {
      ...p.scene,
      mediaSlots: p.scene.mediaSlots.map((slot) => ({
        ...slot,
        replacementUrl: undefined,
      })),
      soundSlots: p.scene.soundSlots.map((snd) => ({
        ...snd,
        replacementUrl: undefined,
      })),
    },
  }));
}

export function loadProjects(): StudioProject[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [createStarterSampleProject()];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [createStarterSampleProject()];
    }
    return parsed as StudioProject[];
  } catch {
    return [createStarterSampleProject()];
  }
}

export function saveProjects(projects: StudioProject[]): boolean {
  try {
    const clean = serializeProjects(projects);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

export function formatIndonesianTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return iso;
  }
}
