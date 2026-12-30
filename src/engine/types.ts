export type Direction = 'S' | 'SW' | 'W' | 'NW' | 'N' | 'NE' | 'E' | 'SE';

export const DIRECTIONS: Direction[] = ['S', 'SW', 'W', 'NW', 'N', 'NE', 'E', 'SE'];

export type RGBA = readonly [number, number, number, number];
export type RGB = readonly [number, number, number];

export type GeneratorId = 'skeletal_horse' | 'soco' | 'jemma';

export interface ManifestAsset {
  name: string;
  direction: Direction;
  animation: string;
  frame_index: number;
  file: string;
  size: [number, number];
  anchor_pixels: [number, number];
  sheet?: string;
  sheet_rect: [number, number, number, number];
}

export interface SpriteSheetMeta {
  id: string;
  label: string;
  file: string;
  cols: number;
  colLabels: string[];
  defaultFps: number;
  animations: {
    id: string;
    label: string;
    colIndices: number[];
    defaultFps: number;
  }[];
  width: number;
  height: number;
  frameWidth?: number;
  frameHeight?: number;
  canvas: HTMLCanvasElement;
  frames: Map<string, HTMLCanvasElement>;
}

export interface QAAudit {
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  clippedFrames: { direction: Direction; frameIndex: number; sheet: string; bbox: [number, number, number, number] }[];
  totalFrames: number;
  hasStrayEdgePixels: boolean;
}

export interface SpriteManifest {
  character: string;
  asset: string;
  version: string;
  style?: string;
  style_guide?: string;
  projection?: string;
  size_exception?: string;
  sheet?: string;
  sheet_size?: [number, number];
  sheets?: Record<string, { file: string; size: [number, number]; frames_per_direction: number }>;
  frame_size: [number, number];
  anchor_pixels: [number, number];
  directions: Direction[];
  frames_per_direction?: number;
  walk_fps?: number;
  attack_fps?: number;
  fly_fps?: number;
  palette?: Record<string, string>;
  notes?: string[];
  assets: ManifestAsset[];
}

export interface SpritePack {
  id: string;
  name: string;
  subtitle: string;
  styleTag: string;
  frameWidth: number;
  frameHeight: number;
  anchorX: number;
  anchorY: number;
  sheets: SpriteSheetMeta[];
  manifest: SpriteManifest;
  audit: QAAudit;
  renderTimeMs: number;
  paletteSwatches: { name: string; hex: string }[];
  sourceNote: string;
  buildContactSheet: (sheetId: string, scale: 1 | 2) => HTMLCanvasElement;
  buildTurntable: (scale: number) => HTMLCanvasElement;
}
