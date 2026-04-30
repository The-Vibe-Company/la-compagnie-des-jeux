export type UnitFamilyId = "war" | "range" | "arc";
export type EnemyTypeId = "raider" | "rider" | "siege" | "walker" | "void";
export type ResearchId =
  | "hunters"
  | "mystics"
  | "bronze"
  | "feudal"
  | "powder"
  | "quantum"
  | "singularity";

export interface Point {
  x: number;
  y: number;
}

export interface UnitBlueprint {
  family: UnitFamilyId;
  quality: number;
  name: string;
  cost: number;
  range: number;
  fireRate: number;
  damage: number;
  color: string;
  projectileSpeed: number;
  description: string;
  splashRadius: number;
  slowFactor: number;
  slowDuration: number;
  armorPierce: number;
}

export interface UnitEntity extends UnitBlueprint {
  id: number;
  col: number;
  row: number;
  x: number;
  y: number;
  cooldown: number;
  level: number;
  maxLevel: number;
  investedCredits: number;
}

export interface EnemyDefinition {
  key: EnemyTypeId;
  name: string;
  color: string;
  coreColor: string;
  radius: number;
  hpMultiplier: number;
  speedMultiplier: number;
  rewardMultiplier: number;
  armor: number;
  shield: number;
  leakDamage: number;
  phaseResist: number;
}

export interface EnemyEntity extends EnemyDefinition {
  id: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  speed: number;
  pathIndex: number;
  reward: number;
  slowTimer: number;
  slowFactorCurrent: number;
}

export interface ProjectileEntity {
  id: number;
  x: number;
  y: number;
  enemyId: number;
  damage: number;
  speed: number;
  color: string;
  radius: number;
  splashRadius: number;
  slowFactor: number;
  slowDuration: number;
  armorPierce: number;
  family: UnitFamilyId;
}

export interface ParticleEntity {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
  size: number;
}

export interface WavePreviewEntry {
  type: EnemyTypeId;
  count: number;
}

export interface ResearchDefinition {
  key: ResearchId;
  name: string;
  cost: number;
  year: number;
  description: string;
  requires?: ResearchId[];
  requiredWave?: number;
}

export interface SimulationSnapshot {
  wave: number;
  year: number;
  ageLabel: string;
  lives: number;
  credits: number;
  score: number;
  selectedFamily: UnitFamilyId;
  selectedPlacedUnitId: number | null;
  enemiesOnMap: number;
  enemiesQueued: number;
  waveInProgress: boolean;
  paused: boolean;
  gameOver: boolean;
  message: string;
  maxMergeQuality: number;
  currentQuality: number;
  availableFamilies: UnitFamilyId[];
  ownedResearch: ResearchId[];
  pathPixels: Point[];
  units: UnitEntity[];
  enemies: EnemyEntity[];
  projectiles: ProjectileEntity[];
  particles: ParticleEntity[];
  wavePreview: WavePreviewEntry[];
}
