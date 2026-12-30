export type StylePresetId = 'guide_3_canonical' | 'cyberpunk_iso' | 'twinstick_shooter';
export type SizeTierOverride = 'auto' | '64x64' | '96x96' | '112x112' | '64x44';
export type AssetMode = 'world_asset' | 'hero' | 'creature';
export type ProjectileStyle = 'fireball' | 'bullet' | 'energy_bolt' | 'arrow' | 'acid_orb' | 'shard';

export interface ProjectileSpec {
  name: string;
  display_name: string;
  style: ProjectileStyle;
  size: number;
  fps: number;
  launch_z: number;
  colors: [string, string, string, string]; // [core, highlight, main, outer/trail]
}
export type AssetCategory =
  | 'character'
  | 'flying_creature'
  | 'quadruped'
  | 'tree'
  | 'rock'
  | 'water'
  | 'tile'
  | 'house'
  | 'gate'
  | 'building'
  | 'weapon'
  | 'item'
  | 'prop';
export type LocomotionKind =
  | 'biped_walk'
  | 'wingbeat'
  | 'quadruped_trot'
  | 'hover_bob'
  | 'sway'
  | 'shimmer'
  | 'gate_open'
  | 'static';

export interface PaletteRampDef {
  name: string;
  colors: [string, string, string, string]; // [light, mid, shade, dark]
  emissive?: boolean;
}

export interface DesignBrief {
  asset_name: string;
  display_name: string;
  category: AssetCategory;
  role_read: string;
  silhouette_notes: string;
  frame_size: [number, number];
  anchor_pixels: [number, number];
  size_exception?: string;
  projection_note: string;
  palettes: PaletteRampDef[];
  emissive_accents: { name: string; hex: string }[];
  parts: string[];
  states: string[];
  recommended_fps: number;
  asset_mode?: AssetMode;
  projectile?: ProjectileSpec | null;
  missing_critical_question?: string;
}

export type RigMotionTag =
  | 'fixed'
  | 'bob'
  | 'leg_l'
  | 'leg_r'
  | 'arm_l'
  | 'arm_r'
  | 'weapon_r'
  | 'weapon_l'
  | 'wing_l'
  | 'wing_r'
  | 'tail'
  | 'head'
  | 'hover_fx'
  | 'sway'
  | 'shimmer'
  | 'gate_door_l'
  | 'gate_door_r';

export interface RigPrimitive {
  id: string;
  kind: 'ellipsoid' | 'capsule' | 'box' | 'cone' | 'diamond_tile' | 'membrane' | 'glow';
  ramp: string; // matches PaletteRampDef.name or hex
  emissive?: boolean;
  group: number;
  motion?: RigMotionTag;
  // Local 3D coordinates: +Y = forward (facing), +X = left, +Z = up from ground
  center?: [number, number, number];
  radii?: [number, number, number];
  size?: [number, number, number];
  p0?: [number, number, number];
  p1?: [number, number, number];
  r0?: number;
  r1?: number;
  root?: [number, number, number];
  tipA?: [number, number, number];
  tipB?: [number, number, number];
  scallop?: number;
  pitch?: number;
  roll?: number;
  stripeColor?: string;
}

export interface ProceduralRig {
  locomotion: LocomotionKind;
  has_attack: boolean;
  hover_z: number;
  shadow_rx: number;
  shadow_ry: number;
  depth_y: number;
  height_z: number;
  outline_hex: string;
  palettes: PaletteRampDef[];
  primitives: RigPrimitive[];
  projectile?: ProjectileSpec | null;
  notes?: string[];
}

export interface SpriteColorVariant {
  id: string;
  name: string;
  slug: string;
  palettes: PaletteRampDef[];
}

export interface SpriteVariantsPack {
  count: number;
  createdAt: string;
  pythonFilename: string;
  pythonCode: string;
  variants: SpriteColorVariant[];
}

export interface GeneratedAssetRecord {
  id: string;
  createdAt: string;
  prompt: string;
  assetMode?: AssetMode;
  stylePreset: StylePresetId;
  sizeTier: SizeTierOverride;
  brief: DesignBrief;
  pythonFilename: string;
  pythonCode: string;
  rig: ProceduralRig;
  variantsPack?: SpriteVariantsPack;
}

export interface VisionQACheck {
  criterion: string;
  status: 'pass' | 'warn' | 'fail';
  note: string;
}

export interface VisionQAResult {
  overall: 'pass' | 'warn' | 'fail';
  summary: string;
  checks: VisionQACheck[];
  repair_hint?: string;
}
