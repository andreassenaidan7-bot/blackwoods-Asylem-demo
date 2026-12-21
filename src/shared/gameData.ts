export type ShopCategory = 'flashlight' | 'outfit' | 'perk';

export interface ShopItem {
  id: string;
  name: string;
  category: ShopCategory;
  priceCredits: number;
  premiumIncluded?: boolean;
  description: string;
  statsLabel: string;
  colorHex: string;
  accentHex?: string;
  flashlightConfig?: {
    intensity: number;
    angle: number;
    penumbra: number;
    distance: number;
    drainRate: number;
    stealthFactor: number;
    uvReveal: boolean;
  };
}

export const PREMIUM_PRICE_USD = 0;
export const PREMIUM_BONUS_CREDITS = 1000;

export const SHOP_ITEMS: ShopItem[] = [
  {
    id: 'halogen_standard',
    name: 'Halogen Field Torch',
    category: 'flashlight',
    priceCredits: 0,
    description: 'Standard issue asylum guard torch with warm tungsten beam.',
    statsLabel: '1.0x Battery · Standard Beam',
    colorHex: '#ffe3b3',
    flashlightConfig: {
      intensity: 44,
      angle: Math.PI / 5.4,
      penumbra: 0.65,
      distance: 28,
      drainRate: 1.0,
      stealthFactor: 1.0,
      uvReveal: false,
    },
  },
  {
    id: 'xenon_x9',
    name: 'Tactical Xenon X9',
    category: 'flashlight',
    priceCredits: 300,
    description: 'Wide-throw cold xenon arc lamp built for flooded corridors.',
    statsLabel: '+35% Battery · Wide Cone',
    colorHex: '#e2f1ff',
    flashlightConfig: {
      intensity: 58,
      angle: Math.PI / 4.2,
      penumbra: 0.55,
      distance: 34,
      drainRate: 0.72,
      stealthFactor: 1.05,
      uvReveal: false,
    },
  },
  {
    id: 'uv_bloodhound',
    name: 'UV Bloodhound Lamp',
    category: 'flashlight',
    priceCredits: 550,
    description: 'Ultraviolet beam that illuminates hidden fuses and cursed relics through fog.',
    statsLabel: 'Reveals Relics · -15% Drain',
    colorHex: '#b47cff',
    flashlightConfig: {
      intensity: 54,
      angle: Math.PI / 4.7,
      penumbra: 0.58,
      distance: 32,
      drainRate: 0.85,
      stealthFactor: 0.95,
      uvReveal: true,
    },
  },
  {
    id: 'crimson_ops',
    name: 'Crimson Night-Ops',
    category: 'flashlight',
    priceCredits: 800,
    description: 'Low-signature red spectrum emitter that reduces Stalker light detection.',
    statsLabel: '-35% Stalker Aggro · +25% Battery',
    colorHex: '#ff4d4d',
    flashlightConfig: {
      intensity: 50,
      angle: Math.PI / 4.9,
      penumbra: 0.55,
      distance: 30,
      drainRate: 0.78,
      stealthFactor: 0.65,
      uvReveal: false,
    },
  },
  {
    id: 'solaris_gold',
    name: 'Solaris Gold Sanctifier',
    category: 'flashlight',
    priceCredits: 2000,
    premiumIncluded: true,
    description: 'High-output amber searchlight included free with the Warden Pass Free Trial.',
    statsLabel: 'Max Lumens · UV + 45% Longer Battery',
    colorHex: '#fde08d',
    flashlightConfig: {
      intensity: 68,
      angle: Math.PI / 3.9,
      penumbra: 0.5,
      distance: 38,
      drainRate: 0.55,
      stealthFactor: 0.85,
      uvReveal: true,
    },
  },
  {
    id: 'orderly_gray',
    name: 'Asylum Orderly',
    category: 'outfit',
    priceCredits: 0,
    description: 'Weathered canvas scrubs from Ward B intake.',
    statsLabel: 'Standard Survivor Rig',
    colorHex: '#52525b',
    accentHex: '#a1a1aa',
  },
  {
    id: 'hazmat_yellow',
    name: 'Bio-Containment Suit',
    category: 'outfit',
    priceCredits: 500,
    description: 'Heavy yellow isolation gear visible to squadmates through dense fog.',
    statsLabel: 'High-Visibility Squad Suit',
    colorHex: '#ca8a04',
    accentHex: '#18181b',
  },
  {
    id: 'spec_ops',
    name: 'Night-Ops Tactical',
    category: 'outfit',
    priceCredits: 900,
    description: 'Slate Kevlar harness with cyan IR shoulder strobe for multiplayer squads.',
    statsLabel: 'Tactical Squad Rig',
    colorHex: '#1e293b',
    accentHex: '#38bdf8',
  },
  {
    id: 'gilded_phantom',
    name: 'Gilded Phantom Coat',
    category: 'outfit',
    priceCredits: 2500,
    premiumIncluded: true,
    description: 'Obsidian trench coat trimmed in gold. Included with Warden Pass.',
    statsLabel: 'Warden Pass Exclusive Rig',
    colorHex: '#1c1917',
    accentHex: '#fbbf24',
  },
  {
    id: 'lithium_cell',
    name: 'Spare Lithium Cell',
    category: 'perk',
    priceCredits: 150,
    description: 'Passive upgrade: start every match with 135% overcharged flashlight capacity.',
    statsLabel: '+35% Starting Charge',
    colorHex: '#34d399',
  },
  {
    id: 'adrenaline_shot',
    name: 'Adrenaline Injector',
    category: 'perk',
    priceCredits: 220,
    description: 'Passive upgrade: +25% sprint stamina pool and faster heart-rate recovery.',
    statsLabel: '+25% Sprint Endurance',
    colorHex: '#f87171',
  },
  {
    id: 'walkie_radio',
    name: 'Long-Range Walkie-Talkie',
    category: 'perk',
    priceCredits: 450,
    premiumIncluded: true,
    description: 'Bypass proximity voice falloff so squadmates hear your voice anywhere in the asylum.',
    statsLabel: 'Global Squad Voice Channel',
    colorHex: '#60a5fa',
  },
];

export const CELL_SIZE = 4.0;
export const WALL_HEIGHT = 4.2;

// 25x25 interconnected horror asylum layout
// '#' = solid wall, '.' = floor, 'D' = doorway arch, 'L' = hiding locker alcove, 'G' = exit gate
export const ASYLUM_GRID: string[] = [
  '#########################',
  '#.....#.....#.....#.....#',
  '#..#..D..#..D..#..D..#..#',
  '#..#..#.....#.....#..#..#',
  '#.....#..####..####.....#',
  '###D###.....#.....###D###',
  '#.....#..#..D..#..#.....#',
  '#..L.....#.....#.....L..#',
  '#.....#..#.....#..#.....#',
  '###D#####D#####D#####D###',
  '#...........#...........#',
  '#..####..#..D..#..####..#',
  '#..#.....#.....#.....#..#',
  '#..D..L..D.....D..L..D..#',
  '#..#.....#.....#.....#..#',
  '#..####..#..D..#..####..#',
  '#...........#...........#',
  '###D#####D#####D#####D###',
  '#.....#.....#.....#.....#',
  '#..L..D.....#.....D..L..#',
  '#.....#..#..D..#..#.....#',
  '###D###..#.....#..###D###',
  '#.....#..####..#..#.....#',
  '#...........G...........#',
  '#########################',
];

export const MAP_ROWS = ASYLUM_GRID.length;
export const MAP_COLS = ASYLUM_GRID[0].length;

export function gridToWorld(col: number, row: number): { x: number; z: number } {
  const halfW = (MAP_COLS * CELL_SIZE) / 2;
  const halfH = (MAP_ROWS * CELL_SIZE) / 2;
  return {
    x: col * CELL_SIZE - halfW + CELL_SIZE * 0.5,
    z: row * CELL_SIZE - halfH + CELL_SIZE * 0.5,
  };
}

export function worldToGrid(x: number, z: number): { col: number; row: number } {
  const halfW = (MAP_COLS * CELL_SIZE) / 2;
  const halfH = (MAP_ROWS * CELL_SIZE) / 2;
  return {
    col: Math.floor((x + halfW) / CELL_SIZE),
    row: Math.floor((z + halfH) / CELL_SIZE),
  };
}

export function isWallCell(col: number, row: number): boolean {
  if (row < 0 || row >= MAP_ROWS || col < 0 || col >= MAP_COLS) return true;
  return ASYLUM_GRID[row][col] === '#';
}

export interface WorldItemDef {
  id: string;
  kind: 'fuse' | 'coin' | 'battery' | 'syringe';
  col: number;
  row: number;
  label: string;
}

export const WORLD_ITEMS: WorldItemDef[] = [
  // 5 Power Fuses across the wings
  { id: 'fuse_morgue', kind: 'fuse', col: 1, row: 1, label: 'Morgue Fuse' },
  { id: 'fuse_archive', kind: 'fuse', col: 23, row: 1, label: 'Archive Fuse' },
  { id: 'fuse_surgical', kind: 'fuse', col: 1, row: 18, label: 'Surgical Fuse' },
  { id: 'fuse_cellblock', kind: 'fuse', col: 23, row: 18, label: 'Cellblock Fuse' },
  { id: 'fuse_boiler', kind: 'fuse', col: 12, row: 7, label: 'Boiler Fuse' },

  // 10 Dread Credit Relics (+25 CR each)
  { id: 'coin_1', kind: 'coin', col: 4, row: 4, label: 'Dread Relic' },
  { id: 'coin_2', kind: 'coin', col: 9, row: 1, label: 'Dread Relic' },
  { id: 'coin_3', kind: 'coin', col: 15, row: 1, label: 'Dread Relic' },
  { id: 'coin_4', kind: 'coin', col: 20, row: 4, label: 'Dread Relic' },
  { id: 'coin_5', kind: 'coin', col: 4, row: 12, label: 'Dread Relic' },
  { id: 'coin_6', kind: 'coin', col: 20, row: 12, label: 'Dread Relic' },
  { id: 'coin_7', kind: 'coin', col: 7, row: 20, label: 'Dread Relic' },
  { id: 'coin_8', kind: 'coin', col: 17, row: 20, label: 'Dread Relic' },
  { id: 'coin_9', kind: 'coin', col: 1, row: 22, label: 'Dread Relic' },
  { id: 'coin_10', kind: 'coin', col: 23, row: 22, label: 'Dread Relic' },

  // Batteries & Syringes
  { id: 'bat_1', kind: 'battery', col: 8, row: 7, label: 'Lithium Cell' },
  { id: 'bat_2', kind: 'battery', col: 16, row: 7, label: 'Lithium Cell' },
  { id: 'bat_3', kind: 'battery', col: 6, row: 16, label: 'Lithium Cell' },
  { id: 'bat_4', kind: 'battery', col: 18, row: 16, label: 'Lithium Cell' },
  { id: 'syr_1', kind: 'syringe', col: 11, row: 13, label: 'Adrenaline Shot' },
  { id: 'syr_2', kind: 'syringe', col: 13, row: 13, label: 'Adrenaline Shot' },
  { id: 'syr_3', kind: 'syringe', col: 12, row: 19, label: 'Adrenaline Shot' },
];

export const BREAKER_CELL = { col: 12, row: 3 };
export const EXIT_GATE_CELL = { col: 12, row: 23 };
export const PLAYER_SPAWN_CELL = { col: 12, row: 21 };

export const LOCKER_CELLS: Array<{ id: string; col: number; row: number; facingYaw: number }> = [
  { id: 'locker_nw', col: 3, row: 7, facingYaw: 0 },
  { id: 'locker_ne', col: 21, row: 7, facingYaw: 0 },
  { id: 'locker_cw', col: 6, row: 13, facingYaw: Math.PI / 2 },
  { id: 'locker_ce', col: 18, row: 13, facingYaw: -Math.PI / 2 },
  { id: 'locker_sw', col: 3, row: 19, facingYaw: 0 },
  { id: 'locker_se', col: 21, row: 19, facingYaw: 0 },
];

export const STALKER_PATROL_CELLS: Array<{ col: number; row: number }> = [
  { col: 12, row: 12 },
  { col: 5, row: 10 },
  { col: 5, row: 4 },
  { col: 12, row: 5 },
  { col: 19, row: 4 },
  { col: 19, row: 10 },
  { col: 19, row: 16 },
  { col: 12, row: 16 },
  { col: 5, row: 16 },
  { col: 12, row: 1 },
];

export interface SecurityMonitorDef {
  id: string;
  col: number;
  row: number;
  offsetX: number;
  offsetZ: number;
  facingYaw: number;
  label: string;
  defaultCamIdx: number;
}

export const SECURITY_MONITORS: SecurityMonitorDef[] = [
  {
    id: 'mon_intake',
    col: 14,
    row: 21,
    offsetX: 1.32,
    offsetZ: 0,
    facingYaw: -Math.PI / 2,
    label: 'Intake Hallway Monitor',
    defaultCamIdx: 0,
  },
  {
    id: 'mon_west',
    col: 7,
    row: 10,
    offsetX: 0,
    offsetZ: -1.32,
    facingYaw: 0,
    label: 'West Hallway Monitor',
    defaultCamIdx: 1,
  },
  {
    id: 'mon_north',
    col: 11,
    row: 8,
    offsetX: 0,
    offsetZ: 1.32,
    facingYaw: Math.PI,
    label: 'North Atrium Monitor',
    defaultCamIdx: 2,
  },
  {
    id: 'mon_east',
    col: 17,
    row: 16,
    offsetX: 0,
    offsetZ: 1.32,
    facingYaw: Math.PI,
    label: 'East Hallway Monitor',
    defaultCamIdx: 3,
  },
];

export interface CctvCameraDef {
  id: string;
  code: string;
  name: string;
  col: number;
  row: number;
  lookYaw: number;
}

export const CCTV_CAMERAS: CctvCameraDef[] = [
  {
    id: 'cam_atrium',
    code: 'CAM-01',
    name: 'Central Atrium',
    col: 12,
    row: 14,
    lookYaw: 0,
  },
  {
    id: 'cam_west',
    code: 'CAM-02',
    name: 'West Patrol Corridor',
    col: 2,
    row: 10,
    lookYaw: -Math.PI / 2,
  },
  {
    id: 'cam_nw',
    code: 'CAM-03',
    name: 'North-West Wing',
    col: 2,
    row: 4,
    lookYaw: -Math.PI / 2,
  },
  {
    id: 'cam_east',
    code: 'CAM-04',
    name: 'East Patrol Corridor',
    col: 22,
    row: 10,
    lookYaw: Math.PI / 2,
  },
  {
    id: 'cam_south',
    code: 'CAM-05',
    name: 'South Patrol Corridor',
    col: 2,
    row: 16,
    lookYaw: -Math.PI / 2,
  },
];

export interface HumanCharacterDef {
  id: string;
  name: string;
  role: string;
  bio: string;
  skinHex: string;
  hairHex: string;
  jacketHex: string;
  shirtHex: string;
  pantsHex: string;
  bootHex: string;
  accentHex: string;
  hairStyle: 'ponytail' | 'fade' | 'bob' | 'beanie';
  coatLength: 'jacket' | 'labcoat' | 'parka' | 'tactical';
  buildScale: { shoulder: number; waist: number; height: number };
}

export const PLAYABLE_CHARACTERS: HumanCharacterDef[] = [
  {
    id: 'elena',
    name: 'Elena Vance',
    role: 'Investigator',
    bio: 'Paranormal archivist carrying field-worn canvas gear.',
    skinHex: '#e2b89b',
    hairHex: '#5a2b1d',
    jacketHex: '#6b252b',
    shirtHex: '#d6cfc7',
    pantsHex: '#252b36',
    bootHex: '#2c1e16',
    accentHex: '#c28340',
    hairStyle: 'ponytail',
    coatLength: 'jacket',
    buildScale: { shoulder: 0.92, waist: 0.86, height: 0.97 },
  },
  {
    id: 'marcus',
    name: 'Marcus Cole',
    role: 'Night Security',
    bio: 'Former Blackwood night-shift guard in navy patrol uniform.',
    skinHex: '#73452e',
    hairHex: '#181515',
    jacketHex: '#1d2d44',
    shirtHex: '#334155',
    pantsHex: '#171b21',
    bootHex: '#141416',
    accentHex: '#94a3b8',
    hairStyle: 'fade',
    coatLength: 'tactical',
    buildScale: { shoulder: 1.08, waist: 1.02, height: 1.03 },
  },
  {
    id: 'hana',
    name: 'Dr. Hana Sato',
    role: 'Psychiatrist',
    bio: 'Ward B clinician wearing her tailored lab coat.',
    skinHex: '#e8c7a9',
    hairHex: '#16181f',
    jacketHex: '#d8d4cd',
    shirtHex: '#1f4a4c',
    pantsHex: '#21252b',
    bootHex: '#1c1917',
    accentHex: '#4f8a8b',
    hairStyle: 'bob',
    coatLength: 'labcoat',
    buildScale: { shoulder: 0.9, waist: 0.84, height: 0.96 },
  },
  {
    id: 'devon',
    name: 'Devon Mercer',
    role: 'Urban Explorer',
    bio: 'Trespasser outfitted with an olive storm parka and knit cap.',
    skinHex: '#ba845d',
    hairHex: '#3b2d22',
    jacketHex: '#3f4d36',
    shirtHex: '#292524',
    pantsHex: '#2c415c',
    bootHex: '#3b281c',
    accentHex: '#9b3d28',
    hairStyle: 'beanie',
    coatLength: 'parka',
    buildScale: { shoulder: 1.0, waist: 0.95, height: 1.0 },
  },
];

export interface RemotePlayerState {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouching: boolean;
  flashlightOn: boolean;
  hiding: boolean;
  alive: boolean;
  downed: boolean;
  escaped: boolean;
  speaking: boolean;
  flashlightId: string;
  outfitId: string;
  characterId?: string;
  isPremium: boolean;
}

export interface StalkerSyncState {
  x: number;
  z: number;
  yaw: number;
  mode: 'patrol' | 'investigate' | 'chase' | 'lunge';
  targetPlayerId: string | null;
}

export interface RoomSummary {
  code: string;
  playerCount: number;
  maxPlayers: number;
  fusesCollected: number;
  powerRestored: boolean;
}
