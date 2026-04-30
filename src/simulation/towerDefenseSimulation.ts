import type {
  EnemyDefinition,
  EnemyEntity,
  EnemyTypeId,
  ParticleEntity,
  Point,
  ProjectileEntity,
  ResearchDefinition,
  ResearchId,
  SimulationSnapshot,
  UnitBlueprint,
  UnitEntity,
  UnitFamilyId,
  WavePreviewEntry,
} from "./types";

const tileSize = 60;
const cols = 12;
const rows = 9;
const maxUnitLevel = 3;
const pathTiles: Point[] = [
  { x: -1, y: 3 },
  { x: 2, y: 3 },
  { x: 2, y: 1 },
  { x: 5, y: 1 },
  { x: 5, y: 6 },
  { x: 8, y: 6 },
  { x: 8, y: 2 },
  { x: 11, y: 2 },
  { x: 11, y: 5 },
  { x: 12, y: 5 },
];

const familyNames: Record<UnitFamilyId, string[]> = {
  war: ["Barbares", "Hoplites", "Chevaliers", "Exo-Marines", "Titans"],
  range: ["Frondeurs", "Archers", "Balistes", "Canonniers", "Railguns"],
  arc: ["Chamans", "Alchimistes", "Tesla Mages", "Ion Cores", "Singularity Spires"],
};

const familyColors: Record<UnitFamilyId, string[]> = {
  war: ["#f1c27d", "#f2d78c", "#ffd36e", "#ff9f7d", "#fff0c2"],
  range: ["#76f7ff", "#6fd8ff", "#65b8ff", "#9bffcf", "#d5fbff"],
  arc: ["#a590ff", "#c4a1ff", "#ff8bff", "#8ff5ff", "#ffffff"],
};

const familyDescriptions: Record<UnitFamilyId, string[]> = {
  war: [
    "Corps a corps brutal et bon marche.",
    "Mur de lances fiable et plus dense.",
    "Charge lourde qui perce mieux l'armure.",
    "Infanterie futuriste tres resistante.",
    "Colosse de fin de timeline.",
  ],
  range: [
    "Harcele a distance des le neolithique.",
    "Tir stable et soutenu.",
    "Siege anti-masses a longue portee.",
    "Explosifs de zone et cadence moderne.",
    "Artillerie orbitale ultra precise.",
  ],
  arc: [
    "Debuffs primitifs et magie lente.",
    "Science ancienne et ralentissements propres.",
    "Electricite de champ et controle.",
    "Lances d'ions et blindage spectral.",
    "Anomalie gravitationnelle decisive.",
  ],
};

const enemyCatalog: Record<EnemyTypeId, EnemyDefinition> = {
  raider: {
    key: "raider",
    name: "Raiders",
    color: "#f1c27d",
    coreColor: "#fff2d8",
    radius: 12,
    hpMultiplier: 0.8,
    speedMultiplier: 1.12,
    rewardMultiplier: 0.9,
    armor: 0,
    shield: 0,
    leakDamage: 1,
    phaseResist: 0,
  },
  rider: {
    key: "rider",
    name: "Riders",
    color: "#76f7ff",
    coreColor: "#eefaff",
    radius: 11,
    hpMultiplier: 0.66,
    speedMultiplier: 1.42,
    rewardMultiplier: 0.8,
    armor: 1,
    shield: 0,
    leakDamage: 1,
    phaseResist: 0,
  },
  siege: {
    key: "siege",
    name: "Siege Carts",
    color: "#ffd36e",
    coreColor: "#fff7d6",
    radius: 18,
    hpMultiplier: 2.35,
    speedMultiplier: 0.72,
    rewardMultiplier: 1.9,
    armor: 10,
    shield: 0,
    leakDamage: 2,
    phaseResist: 0,
  },
  walker: {
    key: "walker",
    name: "Walkers",
    color: "#9bffcf",
    coreColor: "#effff7",
    radius: 16,
    hpMultiplier: 1.45,
    speedMultiplier: 1.04,
    rewardMultiplier: 1.5,
    armor: 5,
    shield: 10,
    leakDamage: 2,
    phaseResist: 0.22,
  },
  void: {
    key: "void",
    name: "Void Arks",
    color: "#ff5f87",
    coreColor: "#fff1f5",
    radius: 23,
    hpMultiplier: 4.8,
    speedMultiplier: 0.82,
    rewardMultiplier: 3.4,
    armor: 8,
    shield: 24,
    leakDamage: 3,
    phaseResist: 0.32,
  },
};

export const researchCatalog: ResearchDefinition[] = [
  {
    key: "hunters",
    name: "Chasse Organisée",
    cost: 220,
    year: -2800,
    description: "Débloque la lignée Distance (Frondeurs).",
    requiredWave: 2,
  },
  {
    key: "mystics",
    name: "Rites Mystiques",
    cost: 320,
    year: -1800,
    description: "Débloque la lignée Savoir (Chamans).",
    requiredWave: 3,
  },
  {
    key: "bronze",
    name: "Bronze & Cité",
    cost: 750,
    year: -800,
    description: "Âge du Bronze. Débloque la fusion vers Q2 (Hoplites · Archers · Alchimistes).",
    requires: ["hunters"],
    requiredWave: 5,
  },
  {
    key: "feudal",
    name: "Féodalité",
    cost: 1800,
    year: 900,
    description: "Âge Féodal. Débloque la fusion vers Q3 (Chevaliers · Balistes · Tesla Mages).",
    requires: ["bronze", "mystics"],
    requiredWave: 9,
  },
  {
    key: "powder",
    name: "Révolution Industrielle",
    cost: 4200,
    year: 1850,
    description: "Âge Industriel. Débloque la fusion vers Q4 (Exo-Marines · Canonniers · Ion Cores).",
    requires: ["feudal"],
    requiredWave: 14,
  },
  {
    key: "quantum",
    name: "Forge Quantique",
    cost: 9500,
    year: 2600,
    description: "Âge Quantique. Débloque la fusion vers Q5 (Titans · Railguns · Singularity Spires).",
    requires: ["powder"],
    requiredWave: 20,
  },
  {
    key: "singularity",
    name: "Charte de Singularité",
    cost: 22000,
    year: 5000,
    description: "Boucle temporelle finale. Bonus économie et puissance.",
    requires: ["quantum"],
    requiredWave: 28,
  },
];

interface SpawnInstruction {
  type: EnemyTypeId;
  delay: number;
}

const familyUnlockResearch: Partial<Record<UnitFamilyId, ResearchId>> = {
  range: "hunters",
  arc: "mystics",
};

function getAgeLabel(year: number) {
  if (year <= -2500) return "Age des Tribes";
  if (year <= -500) return "Age du Bronze";
  if (year <= 1400) return "Age Feodal";
  if (year <= 2200) return "Age Industriel";
  if (year < 5000) return "Age Quantique";
  return "Age Singularity";
}

export function getBaseUnitBlueprint(family: UnitFamilyId, quality: number): UnitBlueprint {
  const index = quality - 1;
  const palette = familyColors[family][index];
  const name = familyNames[family][index];
  const description = familyDescriptions[family][index];

  const base = {
    family,
    quality,
    name,
    color: palette,
    projectileSpeed: family === "war" ? 320 + quality * 14 : family === "range" ? 420 + quality * 18 : 360 + quality * 20,
    description,
  };

  // Rebalanced for fusion-driven progression :
  //  - Q1 is expensive (you only ever directly buy Q1 — the map fills slowly)
  //  - Q1→Q5 scaling is huge (fusion is worth it)
  //  - Damage/range scale steeply with quality so a fused unit replaces multiple Q1
  if (family === "war") {
    return {
      ...base,
      cost: 130 + quality * 90,
      range: 80 + quality * 22,
      fireRate: Math.max(0.3, 0.82 - quality * 0.08),
      damage: 28 + quality * 36,
      splashRadius: quality >= 4 ? 18 + quality * 6 : 0,
      slowFactor: 1,
      slowDuration: 0,
      armorPierce: 4 + quality * 8,
    };
  }

  if (family === "range") {
    return {
      ...base,
      cost: 160 + quality * 110,
      range: 130 + quality * 28,
      fireRate: Math.max(0.24, 0.62 - quality * 0.05),
      damage: 22 + quality * 30,
      splashRadius: quality >= 3 ? 22 + quality * 10 : 0,
      slowFactor: 1,
      slowDuration: 0,
      armorPierce: 2 + quality * 6,
    };
  }

  return {
    ...base,
    cost: 200 + quality * 130,
    range: 110 + quality * 24,
    fireRate: Math.max(0.28, 0.92 - quality * 0.06),
    damage: 20 + quality * 28,
    splashRadius: quality >= 4 ? 28 + quality * 12 : 0,
    slowFactor: Math.max(0.34, 0.72 - quality * 0.07),
    slowDuration: 1.0 + quality * 0.2,
    armorPierce: 3 + quality * 7,
  };
}

export class TowerDefenseSimulation {
  private credits = 480;
  private lives = 20;
  private wave = 0;
  private score = 0;
  private year = -4000;
  private selectedFamily: UnitFamilyId = "war";
  private selectedPlacedUnitId: number | null = null;
  private units: UnitEntity[] = [];
  private enemies: EnemyEntity[] = [];
  private projectiles: ProjectileEntity[] = [];
  private particles: ParticleEntity[] = [];
  private ownedResearch = new Set<ResearchId>();
  private pathPixels = pathTiles.map((point) => ({
    x: point.x * tileSize + tileSize / 2,
    y: point.y * tileSize + tileSize / 2,
  }));
  private waveInProgress = false;
  private intermission = true;
  private paused = false;
  private spawnQueue: SpawnInstruction[] = [];
  private spawnTimer = 0;
  private gameOver = false;
  private message = "-4000. Quelques barbares et beaucoup de boue.";
  private wavePreview: WavePreviewEntry[] = this.composeWave(1);
  private nextId = 1;

  getSnapshot(): SimulationSnapshot {
    return {
      wave: this.wave,
      year: this.year,
      ageLabel: getAgeLabel(this.year),
      lives: this.lives,
      credits: this.credits,
      score: this.score,
      selectedFamily: this.selectedFamily,
      selectedPlacedUnitId: this.selectedPlacedUnitId,
      enemiesOnMap: this.enemies.length,
      enemiesQueued: this.spawnQueue.length,
      waveInProgress: this.waveInProgress,
      paused: this.paused,
      gameOver: this.gameOver,
      message: this.message,
      maxMergeQuality: this.getMaxMergeQuality(),
      currentQuality: this.getMaxMergeQuality(),
      availableFamilies: this.getAvailableFamilies(),
      ownedResearch: [...this.ownedResearch],
      pathPixels: this.pathPixels,
      units: this.units,
      enemies: this.enemies,
      projectiles: this.projectiles,
      particles: this.particles,
      wavePreview: this.wavePreview,
    };
  }

  getAvailableResearch() {
    return researchCatalog.filter((research) => this.canResearch(research.key));
  }

  canResearchNow() {
    return this.intermission && !this.gameOver;
  }

  getSelectedPlacedUnit() {
    return this.units.find((unit) => unit.id === this.selectedPlacedUnitId) ?? null;
  }

  selectFamily(family: UnitFamilyId) {
    if (!this.getAvailableFamilies().includes(family)) return;
    this.selectedFamily = family;
    this.selectedPlacedUnitId = null;
    this.message = `${getBaseUnitBlueprint(family, 1).name} prets a etre deployes.`;
  }

  getUpgradeCost(unit: UnitEntity) {
    if (unit.level >= unit.maxLevel) return null;
    return Math.round(unit.cost * (0.9 + unit.level * 0.85 + unit.quality * 0.22));
  }

  getSellValue(unit: UnitEntity) {
    return Math.round(unit.investedCredits * 0.72);
  }

  canMergeSelectedUnit() {
    const unit = this.getSelectedPlacedUnit();
    if (!unit) return false;
    if (unit.level < unit.maxLevel) return false;
    if (unit.quality >= this.getMaxMergeQuality()) return false;
    return this.units.some(
      (candidate) =>
        candidate.id !== unit.id &&
        candidate.family === unit.family &&
        candidate.quality === unit.quality &&
        candidate.level === candidate.maxLevel,
    );
  }

  sellSelectedUnit() {
    const unit = this.getSelectedPlacedUnit();
    if (!unit) {
      this.message = "Selectionne une unite a vendre.";
      return;
    }
    const refund = this.getSellValue(unit);
    this.credits += refund;
    this.units = this.units.filter((entry) => entry.id !== unit.id);
    this.selectedPlacedUnitId = null;
    this.message = `${unit.name} demobilises. +${refund} credits.`;
  }

  mergeSelectedUnit() {
    const unit = this.getSelectedPlacedUnit();
    if (!unit) {
      this.message = "Choisis une unite a fusionner.";
      return;
    }
    if (unit.level < unit.maxLevel) {
      this.message = "Il faut deux unites niveau max pour fusionner.";
      return;
    }
    if (unit.quality >= this.getMaxMergeQuality()) {
      this.message = "Fusion impossible a cet age. Recherche requise.";
      return;
    }

    const donor = this.units.find(
      (candidate) =>
        candidate.id !== unit.id &&
        candidate.family === unit.family &&
        candidate.quality === unit.quality &&
        candidate.level === candidate.maxLevel,
    );

    if (!donor) {
      this.message = "Il faut une seconde unite identique au niveau max.";
      return;
    }

    const mergedBlueprint = getBaseUnitBlueprint(unit.family, unit.quality + 1);
    unit.quality = mergedBlueprint.quality;
    unit.name = mergedBlueprint.name;
    unit.cost = mergedBlueprint.cost;
    unit.range = mergedBlueprint.range;
    unit.fireRate = mergedBlueprint.fireRate;
    unit.damage = mergedBlueprint.damage;
    unit.color = mergedBlueprint.color;
    unit.projectileSpeed = mergedBlueprint.projectileSpeed;
    unit.description = mergedBlueprint.description;
    unit.splashRadius = mergedBlueprint.splashRadius;
    unit.slowFactor = mergedBlueprint.slowFactor;
    unit.slowDuration = mergedBlueprint.slowDuration;
    unit.armorPierce = mergedBlueprint.armorPierce;
    unit.level = 1;
    unit.cooldown = 0.2;
    unit.investedCredits += donor.investedCredits;
    this.units = this.units.filter((entry) => entry.id !== donor.id);
    this.message = `Fusion reussie: ${unit.name} rejoint l'armee.`;
  }

  research(researchId: ResearchId) {
    const research = researchCatalog.find((entry) => entry.key === researchId);
    if (!research) return;
    if (!this.canResearchNow()) {
      this.message = "La recherche se lance entre deux vagues.";
      return;
    }
    if (!this.canResearch(researchId)) {
      this.message = "Recherche verrouillee.";
      return;
    }
    if (this.credits < research.cost) {
      this.message = "Credits insuffisants pour cette recherche.";
      return;
    }

    this.credits -= research.cost;
    this.ownedResearch.add(researchId);
    this.year = research.year;
    this.message = `${research.name} achevee. Nous sommes en ${research.year}.`;
    this.wavePreview = this.composeWave(this.wave + 1);
  }

  togglePause() {
    if (this.gameOver) return;
    this.paused = !this.paused;
  }

  isPathTile(col: number, row: number) {
    for (let index = 0; index < pathTiles.length - 1; index += 1) {
      const current = pathTiles[index];
      const next = pathTiles[index + 1];
      if (current.x === next.x) {
        const minY = Math.min(current.y, next.y);
        const maxY = Math.max(current.y, next.y);
        if (col === current.x && row >= minY && row <= maxY) return true;
      } else {
        const minX = Math.min(current.x, next.x);
        const maxX = Math.max(current.x, next.x);
        if (row === current.y && col >= minX && col <= maxX) return true;
      }
    }
    return false;
  }

  interactAtCell(col: number, row: number) {
    const existing = this.units.find((unit) => unit.col === col && unit.row === row);
    if (existing) {
      this.selectedPlacedUnitId = existing.id;
      this.message = `${existing.name} niv.${existing.level}. Vente, upgrade ou fusion disponibles.`;
      return;
    }

    this.selectedPlacedUnitId = null;
    this.placeUnit(col, row);
  }

  upgradeSelectedUnit() {
    const unit = this.getSelectedPlacedUnit();
    if (!unit) {
      this.message = "Selectionne une unite a ameliorer.";
      return;
    }
    const cost = this.getUpgradeCost(unit);
    if (cost === null) {
      this.message = `${unit.name} a deja atteint son niveau max.`;
      return;
    }
    if (this.credits < cost) {
      this.message = "Pas assez de credits pour monter ce niveau.";
      return;
    }

    this.credits -= cost;
    unit.level += 1;
    unit.investedCredits += cost;
    this.applyUnitLevel(unit);
    this.message = `${unit.name} passe niveau ${unit.level}.`;
  }

  startWave() {
    if (this.waveInProgress || this.gameOver) return;
    this.wave += 1;
    this.waveInProgress = true;
    this.intermission = false;
    this.wavePreview = this.composeWave(this.wave);
    this.spawnQueue = this.expandWave(this.wavePreview);
    this.spawnTimer = 0;
    this.message = `Vague ${this.wave}. ${getAgeLabel(this.year)} contre ${this.describeEnemyEra()}.`;
  }

  tick(delta: number) {
    if (this.paused || this.gameOver) return;
    this.updateSpawns(delta);
    this.updateEnemies(delta);
    this.updateUnits(delta);
    this.updateProjectiles(delta);
    this.updateParticles(delta);
  }

  private getAvailableFamilies() {
    return (["war", "range", "arc"] as UnitFamilyId[]).filter((family) => {
      const required = familyUnlockResearch[family];
      return !required || this.ownedResearch.has(required);
    });
  }

  private getMaxMergeQuality() {
    if (this.ownedResearch.has("quantum")) return 5;
    if (this.ownedResearch.has("powder")) return 4;
    if (this.ownedResearch.has("feudal")) return 3;
    if (this.ownedResearch.has("bronze")) return 2;
    return 1;
  }

  private canResearch(researchId: ResearchId) {
    const research = researchCatalog.find((entry) => entry.key === researchId);
    if (!research || this.ownedResearch.has(researchId)) return false;
    if ((research.requiredWave ?? 0) > this.wave) return false;
    return (research.requires ?? []).every((requirement) => this.ownedResearch.has(requirement));
  }

  private placeUnit(col: number, row: number) {
    // Direct purchase ALWAYS gives a Q1 unit (Barbares / Frondeurs / Chamans).
    // The only way to get higher quality units (Hoplites, Chevaliers, etc.) is
    // to fuse two max-level Q1 units once the matching age research is owned.
    const blueprint = getBaseUnitBlueprint(this.selectedFamily, 1);
    if (!this.canBuild(col, row)) {
      this.message = "Terrain verrouille pour cette unite.";
      return;
    }
    if (this.credits < blueprint.cost) {
      this.message = `Crédits insuffisants pour déployer ${blueprint.name} (${blueprint.cost} or).`;
      return;
    }

    const unit: UnitEntity = {
      ...blueprint,
      id: this.takeId(),
      col,
      row,
      x: col * tileSize + tileSize / 2,
      y: row * tileSize + tileSize / 2,
      cooldown: Math.random() * 0.2,
      level: 1,
      maxLevel: maxUnitLevel,
      investedCredits: blueprint.cost,
    };

    this.applyUnitLevel(unit);
    this.credits -= blueprint.cost;
    this.units.push(unit);
    this.selectedPlacedUnitId = unit.id;
    this.message = `${unit.name} déployés en ${this.year}.`;
  }

  private canBuild(col: number, row: number) {
    if (col < 0 || row < 0 || col >= cols || row >= rows) return false;
    if (this.isPathTile(col, row)) return false;
    return !this.units.some((unit) => unit.col === col && unit.row === row);
  }

  private applyUnitLevel(unit: UnitEntity) {
    const bonus = unit.level - 1;
    unit.range += bonus * (unit.family === "war" ? 6 : 10);
    unit.fireRate = Math.max(0.22, unit.fireRate * (1 - bonus * 0.12));
    unit.damage = Math.round(unit.damage * (1 + bonus * 0.44));
    if (unit.splashRadius > 0) unit.splashRadius += bonus * 6;
    if (unit.slowDuration > 0) unit.slowDuration += bonus * 0.12;
    unit.armorPierce += bonus * 2;
  }

  private composeWave(wave: number): WavePreviewEntry[] {
    const entries: WavePreviewEntry[] = [{ type: "raider", count: 5 + wave * 2 }];

    if (wave >= 2) entries.push({ type: "rider", count: 3 + Math.floor(wave * 1.3) });
    if (wave >= 4) entries.push({ type: "siege", count: 2 + Math.floor(wave / 2) });
    if (wave >= 6) entries.push({ type: "walker", count: 1 + Math.floor((wave - 2) / 2) });
    if (wave >= 9) entries.push({ type: "void", count: 1 + Math.floor(wave / 5) });

    return entries;
  }

  private expandWave(preview: WavePreviewEntry[]) {
    const queue: SpawnInstruction[] = [];
    preview.forEach((entry, index) => {
      for (let count = 0; count < entry.count; count += 1) {
        queue.push({
          type: entry.type,
          delay: Math.max(0.16, 0.76 - this.wave * 0.025 - index * 0.04),
        });
      }
    });
    return queue;
  }

  private createEnemy(type: EnemyTypeId): EnemyEntity {
    const definition = enemyCatalog[type];
    const hpBase = 40 + this.wave * 19 + Math.max(0, this.getMaxMergeQuality() - 1) * 14;
    const speedBase = 58 + this.wave * 4;
    const hp = Math.round(hpBase * definition.hpMultiplier);

    return {
      ...definition,
      id: this.takeId(),
      x: this.pathPixels[0].x,
      y: this.pathPixels[0].y,
      hp,
      maxHp: hp,
      speed: speedBase * definition.speedMultiplier,
      pathIndex: 1,
      reward: Math.round((10 + this.wave * 3.2) * definition.rewardMultiplier),
      slowTimer: 0,
      slowFactorCurrent: 1,
    };
  }

  private describeEnemyEra() {
    if (this.wave < 3) return "des pillards";
    if (this.wave < 6) return "des seigneurs de guerre";
    if (this.wave < 9) return "des machines de siege";
    return "des flottes du vide";
  }

  private updateSpawns(delta: number) {
    if (!this.waveInProgress) return;
    this.spawnTimer -= delta;

    if (this.spawnQueue.length > 0 && this.spawnTimer <= 0) {
      const nextSpawn = this.spawnQueue.shift();
      if (nextSpawn) {
        this.enemies.push(this.createEnemy(nextSpawn.type));
        this.spawnTimer = nextSpawn.delay;
      }
    }

    if (this.spawnQueue.length === 0 && this.enemies.length === 0) {
      this.waveInProgress = false;
      this.intermission = true;
      const bonus = 52 + this.wave * 16;
      const waveScore = 200 + this.wave * 100;
      this.credits += bonus;
      this.score += waveScore;
      this.message = `Vague nettoyée. +${bonus} or · +${waveScore} pts.`;
      this.wavePreview = this.composeWave(this.wave + 1);
    }
  }

  private updateEnemies(delta: number) {
    for (let index = this.enemies.length - 1; index >= 0; index -= 1) {
      const enemy = this.enemies[index];
      const target = this.pathPixels[enemy.pathIndex];

      if (enemy.slowTimer > 0) {
        enemy.slowTimer -= delta;
        if (enemy.slowTimer <= 0) enemy.slowFactorCurrent = 1;
      }

      if (!target) {
        this.enemies.splice(index, 1);
        this.lives -= enemy.leakDamage;
        this.message = `${enemy.name} percent les defenses. -${enemy.leakDamage} integrite.`;
        if (this.lives <= 0) {
          this.gameOver = true;
          this.waveInProgress = false;
          this.intermission = false;
          this.message = "La civilisation s'effondre avant +5000.";
        }
        continue;
      }

      const dx = target.x - enemy.x;
      const dy = target.y - enemy.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 2) {
        enemy.pathIndex += 1;
        continue;
      }

      const speed = enemy.speed * enemy.slowFactorCurrent;
      enemy.x += (dx / distance) * speed * delta;
      enemy.y += (dy / distance) * speed * delta;
    }
  }

  private updateUnits(delta: number) {
    this.units.forEach((unit) => {
      unit.cooldown -= delta;
      if (unit.cooldown > 0) return;
      const target = this.pickTarget(unit);
      if (!target) return;

      this.projectiles.push({
        id: this.takeId(),
        x: unit.x,
        y: unit.y,
        enemyId: target.id,
        damage: unit.damage,
        speed: unit.projectileSpeed,
        color: unit.color,
        radius: unit.family === "war" ? 5 : unit.family === "range" ? 4 : 6,
        splashRadius: unit.splashRadius,
        slowFactor: unit.slowFactor,
        slowDuration: unit.slowDuration,
        armorPierce: unit.armorPierce,
        family: unit.family,
      });

      unit.cooldown = unit.fireRate;
    });
  }

  private pickTarget(unit: UnitEntity) {
    const candidates = this.enemies.filter(
      (enemy) => Math.hypot(enemy.x - unit.x, enemy.y - unit.y) <= unit.range,
    );
    if (candidates.length === 0) return null;

    return candidates.sort((left, right) => {
      if (unit.family === "war") {
        const leftThreat = left.armor + left.leakDamage;
        const rightThreat = right.armor + right.leakDamage;
        if (leftThreat !== rightThreat) return rightThreat - leftThreat;
      }
      if (unit.family === "range") {
        if (left.pathIndex !== right.pathIndex) return right.pathIndex - left.pathIndex;
      }
      if (unit.family === "arc") {
        const leftFast = left.speedMultiplier > 1.1 ? 1 : 0;
        const rightFast = right.speedMultiplier > 1.1 ? 1 : 0;
        if (leftFast !== rightFast) return rightFast - leftFast;
      }
      return right.pathIndex - left.pathIndex;
    })[0];
  }

  private updateProjectiles(delta: number) {
    for (let index = this.projectiles.length - 1; index >= 0; index -= 1) {
      const projectile = this.projectiles[index];
      const enemy = this.enemies.find((entry) => entry.id === projectile.enemyId);
      if (!enemy) {
        this.projectiles.splice(index, 1);
        continue;
      }

      const dx = enemy.x - projectile.x;
      const dy = enemy.y - projectile.y;
      const distance = Math.hypot(dx, dy);
      if (distance < enemy.radius + projectile.radius + 2) {
        this.resolveImpact(projectile, enemy);
        this.projectiles.splice(index, 1);
        continue;
      }

      projectile.x += (dx / distance) * projectile.speed * delta;
      projectile.y += (dy / distance) * projectile.speed * delta;
    }
  }

  private resolveImpact(projectile: ProjectileEntity, primaryEnemy: EnemyEntity) {
    this.burst(projectile.x, projectile.y, projectile.color, 7);

    const victims =
      projectile.splashRadius > 0
        ? this.enemies.filter(
            (enemy) =>
              Math.hypot(enemy.x - primaryEnemy.x, enemy.y - primaryEnemy.y) <= projectile.splashRadius,
          )
        : [primaryEnemy];

    victims.forEach((enemy) => {
      const directHit = enemy.id === primaryEnemy.id;
      const dealtDamage = this.computeDamage(projectile, enemy, directHit);
      enemy.hp -= dealtDamage;
      if (projectile.slowDuration > 0) {
        enemy.slowTimer = Math.max(enemy.slowTimer, projectile.slowDuration);
        enemy.slowFactorCurrent = Math.min(enemy.slowFactorCurrent, projectile.slowFactor);
      }
    });

    for (let index = this.enemies.length - 1; index >= 0; index -= 1) {
      const enemy = this.enemies[index];
      if (enemy.hp > 0) continue;
      const scoreGain = Math.round(enemy.reward * 5);
      this.credits += enemy.reward;
      this.score += scoreGain;
      this.message = `${enemy.name} éliminés. +${enemy.reward} or · +${scoreGain} pts.`;
      this.burst(enemy.x, enemy.y, enemy.color, 10);
      this.enemies.splice(index, 1);
    }
  }

  private computeDamage(projectile: ProjectileEntity, enemy: EnemyEntity, directHit: boolean) {
    let damage = projectile.damage * (directHit ? 1 : 0.64);

    if (projectile.family === "war" && (enemy.key === "siege" || enemy.key === "void")) damage *= 1.2;
    if (projectile.family === "range" && enemy.key === "rider") damage *= 1.25;
    if (projectile.family === "arc" && (enemy.key === "walker" || enemy.key === "void")) damage *= 1.22;

    damage -= enemy.shield * (projectile.family === "arc" ? 0.4 : 1);
    damage -= Math.max(0, enemy.armor - projectile.armorPierce);
    if (enemy.phaseResist > 0 && projectile.family !== "arc") damage *= 1 - enemy.phaseResist;

    return Math.max(4, Math.round(damage));
  }

  private updateParticles(delta: number) {
    for (let index = this.particles.length - 1; index >= 0; index -= 1) {
      const particle = this.particles[index];
      particle.life -= delta;
      particle.x += particle.vx * delta;
      particle.y += particle.vy * delta;
      if (particle.life <= 0) this.particles.splice(index, 1);
    }
  }

  private burst(x: number, y: number, color: string, size: number) {
    for (let index = 0; index < 8; index += 1) {
      this.particles.push({
        id: this.takeId(),
        x,
        y,
        vx: (Math.random() - 0.5) * 150,
        vy: (Math.random() - 0.5) * 150,
        life: 0.35 + Math.random() * 0.22,
        color,
        size: Math.max(2, size - Math.random() * 3),
      });
    }
  }

  private takeId() {
    const id = this.nextId;
    this.nextId += 1;
    return id;
  }
}
