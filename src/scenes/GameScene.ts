import Phaser from "phaser";
import { TowerDefenseSimulation } from "../simulation/towerDefenseSimulation";
import type { EnemyEntity, Point, UnitEntity, UnitFamilyId } from "../simulation/types";

interface EraTheme {
  bg: number;
  bgAccent: number;
  tile: number;
  tileAlt: number;
  line: number;
  pathBase: number;
  pathGlow: number;
  accent: number;
}

const familyColor: Record<UnitFamilyId, number> = {
  war: 0xff6f4d,
  range: 0x5acdd6,
  arc: 0xc69bff,
};

const familyColorSoft: Record<UnitFamilyId, number> = {
  war: 0xffb29d,
  range: 0xb1ecf2,
  arc: 0xe5d3ff,
};

export class GameScene extends Phaser.Scene {
  private readonly simulation: TowerDefenseSimulation;
  private readonly onHudChange: () => void;
  private readonly tileSize = 60;
  private readonly cols = 12;
  private readonly rows = 9;
  private readonly boardWidth = this.cols * this.tileSize;
  private readonly boardHeight = this.rows * this.tileSize;
  private graphics!: Phaser.GameObjects.Graphics;
  private pauseText?: Phaser.GameObjects.Text;
  private gameOverText?: Phaser.GameObjects.Text;
  private lastHudSignature = "";
  private elapsed = 0;
  private lastEra = -1;
  // Era transition timing uses wall-clock time (Date.now) so it doesn't
  // get stretched out when the game loop is throttled (background tab,
  // headless preview, etc.).
  private eraTransitionStartedAtMs = -100000;
  private firstFrame = true;
  private hoverCol = -1;
  private hoverRow = -1;

  constructor(simulation: TowerDefenseSimulation, onHudChange: () => void) {
    super("game");
    this.simulation = simulation;
    this.onHudChange = onHudChange;
  }

  create() {
    this.graphics = this.add.graphics();
    (window as any).__gameScene = this;
    this.draw();

    // Phaser's input plugin and game loop have proven unreliable in this
    // embedded preview environment. Drive both ourselves via DOM events +
    // setInterval so the game responds correctly.
    const canvas = this.sys.game.canvas as HTMLCanvasElement;

    const cellFromEvent = (event: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      // Map screen coords → internal canvas coords (accounting for FIT scaling).
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const x = (event.clientX - rect.left) * scaleX;
      const y = (event.clientY - rect.top) * scaleY;
      return {
        col: Math.floor(x / this.tileSize),
        row: Math.floor(y / this.tileSize),
        inside: x >= 0 && y >= 0 && x < this.boardWidth && y < this.boardHeight,
      };
    };

    canvas.addEventListener("pointerdown", (event) => {
      if (this.simulation.getSnapshot().gameOver) return;
      const { col, row, inside } = cellFromEvent(event);
      if (!inside) return;
      this.simulation.interactAtCell(col, row);
      this.onHudChange();
    });

    canvas.addEventListener("pointermove", (event) => {
      const { col, row, inside } = cellFromEvent(event);
      if (inside) {
        this.hoverCol = col;
        this.hoverRow = row;
      } else {
        this.hoverCol = -1;
        this.hoverRow = -1;
      }
    });

    canvas.addEventListener("pointerleave", () => {
      this.hoverCol = -1;
      this.hoverRow = -1;
    });

    // Drive update + render ourselves. Phaser's auto game loop is throttled
    // to a few fps in this embedded environment which would leave the
    // simulation crawling. We manually:
    //  1. Run sim update with a generous delta cap (allows catch-up)
    //  2. Invoke the renderer directly so the Graphics commands hit the canvas.
    let last = performance.now();
    let errorCount = 0;
    const game = this.sys.game;
    setInterval(() => {
      const now = performance.now();
      // Generous cap (200ms) so the sim catches up when setInterval is throttled.
      const delta = Math.min(200, now - last);
      last = now;
      try {
        this.update(now, delta);
        // Force Phaser renderer to flush our Graphics to the canvas.
        const renderer = game?.renderer as Phaser.Renderer.Canvas.CanvasRenderer | undefined;
        if (renderer && this.cameras?.main) {
          renderer.preRender?.();
          renderer.render(this, (this.children as any).list ?? this.children, this.cameras.main);
          renderer.postRender?.();
        }
      } catch (err) {
        errorCount += 1;
        (window as any).__lastSceneError = err;
        if (errorCount < 5) console.error("scene tick error:", err, (err as Error)?.stack);
      }
    }, 16);
  }

  update(_: number, delta: number) {
    this.elapsed += delta / 1000;
    this.simulation.tick(delta / 1000);

    const snapshot = this.simulation.getSnapshot();
    const sig = [
      snapshot.wave, snapshot.lives, snapshot.credits,
      snapshot.enemiesOnMap, snapshot.enemiesQueued,
      snapshot.waveInProgress, snapshot.paused, snapshot.gameOver,
      snapshot.message, snapshot.selectedFamily, snapshot.selectedPlacedUnitId,
      snapshot.year, snapshot.ownedResearch.join(","),
    ].join("|");

    if (sig !== this.lastHudSignature) {
      this.lastHudSignature = sig;
      this.onHudChange();
    }
    this.draw();
  }

  private draw() {
    const snapshot = this.simulation.getSnapshot();
    const selected = this.simulation.getSelectedPlacedUnit();
    const era = this.getEraIndex(snapshot.year);
    const theme = this.getTheme(era);

    // Detect era change → trigger transition effect (only once per change,
    // only when era actually progresses upward, never on the initial frame).
    if (!this.firstFrame && era > this.lastEra) {
      this.eraTransitionStartedAtMs = Date.now();
      // Defensively destroy any leftover banner so we never accumulate.
      this.eraBannerText?.destroy();
      this.eraBannerText = undefined;
      this.eraBannerSubText?.destroy();
      this.eraBannerSubText = undefined;
    }
    this.firstFrame = false;
    this.lastEra = era;

    // Screen shake during transition — uses wall-clock seconds.
    const transitionT = (Date.now() - this.eraTransitionStartedAtMs) / 1000;
    let shakeX = 0;
    let shakeY = 0;
    if (transitionT >= 0 && transitionT < 0.6) {
      const intensity = (1 - transitionT / 0.6) * 4;
      shakeX = (Math.random() - 0.5) * intensity;
      shakeY = (Math.random() - 0.5) * intensity;
    }
    this.graphics.setPosition(shakeX, shakeY);

    this.graphics.clear();

    // Each section is wrapped so a single broken sprite/draw never blanks
    // the whole canvas — the rest of the frame still renders and the
    // simulation keeps responding to clicks.
    const safe = (label: string, fn: () => void) => {
      try { fn(); } catch (err) {
        const w = window as any;
        w.__drawErrors = w.__drawErrors ?? {};
        if (!w.__drawErrors[label]) {
          w.__drawErrors[label] = String(err);
          console.error(`draw section "${label}" error:`, err);
        }
      }
    };

    safe("atmosphere", () => this.drawEraAtmosphere(era, theme));
    safe("skyline", () => this.drawEraSkyline(era, theme));

    safe("grid", () => {
      for (let col = 0; col < this.cols; col += 1) {
        for (let row = 0; row < this.rows; row += 1) {
          if (this.simulation.isPathTile(col, row)) continue;
          this.drawEraTile(col, row, era, theme);
        }
      }
    });

    safe("hover", () => {
      if (
        this.hoverCol >= 0 && this.hoverCol < this.cols &&
        this.hoverRow >= 0 && this.hoverRow < this.rows &&
        !this.simulation.isPathTile(this.hoverCol, this.hoverRow) &&
        !selected
      ) {
        const x = this.hoverCol * this.tileSize;
        const y = this.hoverRow * this.tileSize;
        const pulse = 0.4 + Math.sin(this.elapsed * 4) * 0.15;
        this.graphics.fillStyle(theme.accent, pulse * 0.18);
        this.graphics.fillRoundedRect(x + 4, y + 4, this.tileSize - 8, this.tileSize - 8, 6);
        this.graphics.lineStyle(1.5, theme.accent, pulse);
        this.graphics.strokeRoundedRect(x + 4, y + 4, this.tileSize - 8, this.tileSize - 8, 6);
      }
    });

    safe("path", () => this.drawPath(snapshot.pathPixels, theme, era));

    safe("units", () => {
      snapshot.units.forEach((unit) => {
        try { this.drawUnit(unit, selected?.id === unit.id); }
        catch (err) {
          const w = window as any;
          w.__unitDrawErrors = (w.__unitDrawErrors ?? 0) + 1;
          if (w.__unitDrawErrors < 3) console.error(`drawUnit error (${unit.family} Q${unit.quality})`, err);
        }
      });
    });

    safe("projectiles", () => {
      snapshot.projectiles.forEach((p) => {
        const color = Phaser.Display.Color.HexStringToColor(p.color).color;
        this.graphics.fillStyle(color, 0.3);
        this.graphics.fillCircle(p.x, p.y, p.radius + 4);
        this.graphics.fillStyle(color, 1);
        this.graphics.fillCircle(p.x, p.y, p.radius);
        this.graphics.fillStyle(0xffffff, 0.9);
        this.graphics.fillCircle(p.x, p.y, Math.max(1, p.radius * 0.4));
      });
    });

    safe("enemies", () => {
      snapshot.enemies.forEach((enemy) => {
        try { this.drawEnemy(enemy, era); }
        catch (err) {
          const w = window as any;
          w.__enemyDrawErrors = (w.__enemyDrawErrors ?? 0) + 1;
          if (w.__enemyDrawErrors < 3) console.error(`drawEnemy error (${enemy.key} era=${era})`, err);
          // Fallback: at least draw a visible red circle so the player sees the enemy
          this.graphics.fillStyle(0xff5a72, 1);
          this.graphics.fillCircle(enemy.x, enemy.y, enemy.radius);
          this.graphics.lineStyle(2, 0xffffff, 1);
          this.graphics.strokeCircle(enemy.x, enemy.y, enemy.radius);
        }
      });
    });

    safe("particles", () => {
      snapshot.particles.forEach((particle) => {
        const color = Phaser.Display.Color.HexStringToColor(particle.color).color;
        this.graphics.fillStyle(color, Math.min(1, particle.life * 1.6));
        this.graphics.fillCircle(particle.x, particle.y, Math.max(1.5, particle.size));
      });
    });

    safe("eraTransition", () => this.drawEraTransition(theme));

    // 9. Pause / GameOver overlays
    if (snapshot.paused && !snapshot.gameOver) {
      this.graphics.fillStyle(0x05030f, 0.55);
      this.graphics.fillRect(0, 0, this.boardWidth, this.boardHeight);
      if (!this.pauseText) {
        this.pauseText = this.add.text(this.boardWidth / 2, this.boardHeight / 2, "PAUSE", {
          fontFamily: "'Space Grotesk', sans-serif", fontSize: "32px",
          color: "#ffd070", fontStyle: "700",
        }).setOrigin(0.5);
      }
    } else {
      this.pauseText?.destroy();
      this.pauseText = undefined;
    }

    if (snapshot.gameOver) {
      this.graphics.fillStyle(0x1a0008, 0.78);
      this.graphics.fillRect(0, 0, this.boardWidth, this.boardHeight);
      if (!this.gameOverText) {
        this.gameOverText = this.add.text(this.boardWidth / 2, this.boardHeight / 2, "DÉFAITE", {
          fontFamily: "'Space Grotesk', sans-serif", fontSize: "32px",
          color: "#ff5a72", fontStyle: "700",
        }).setOrigin(0.5);
      }
    }
  }

  private getEraIndex(year: number) {
    if (year <= -2500) return 0;
    if (year <= -500) return 1;
    if (year <= 1400) return 2;
    if (year <= 2200) return 3;
    if (year < 5000) return 4;
    return 5;
  }

  private getTheme(era: number): EraTheme {
    const themes: EraTheme[] = [
      // 0 — TRIBAL : warm earth, savanna dust, ochre sky
      { bg: 0x2a1a0e, bgAccent: 0xc8844a, tile: 0x3d2614, tileAlt: 0x4a2e18, line: 0x5e3a20, pathBase: 0x7a4a26, pathGlow: 0xd4a04a, accent: 0xc8844a },
      // 1 — BRONZE : antiquity sandstone + gilded gold
      { bg: 0x1f1808, bgAccent: 0xd4a04a, tile: 0x2a1f10, tileAlt: 0x322615, line: 0x4a3520, pathBase: 0x6e5520, pathGlow: 0xc9a961, accent: 0xd4a04a },
      // 2 — FEUDAL : deep forest, mossy cobble, dawn mist
      { bg: 0x0e1a14, bgAccent: 0x6b9270, tile: 0x152318, tileAlt: 0x1c2c22, line: 0x2c4030, pathBase: 0x4a4a3a, pathGlow: 0xa8b89a, accent: 0x8aa890 },
      // 3 — INDUSTRIAL : polluted sky, sodium-vapor street, brick
      { bg: 0x1a1814, bgAccent: 0xc0a570, tile: 0x1f1d1a, tileAlt: 0x262320, line: 0x3d362c, pathBase: 0x4a3e2a, pathGlow: 0xc0a570, accent: 0xb89060 },
      // 4 — QUANTUM : deep cyber violet, hot neon, dark glass
      { bg: 0x0a0820, bgAccent: 0xd976ff, tile: 0x14102a, tileAlt: 0x1a163a, line: 0x382580, pathBase: 0x3a2080, pathGlow: 0xc69bff, accent: 0xa87aff },
      // 5 — SINGULARITY : pure cosmos, starlight, void black
      { bg: 0x02030a, bgAccent: 0xf1ead7, tile: 0x0a0814, tileAlt: 0x100c20, line: 0x4a3d80, pathBase: 0x6e5fa0, pathGlow: 0xffffff, accent: 0xf1ead7 },
    ];
    return themes[Math.max(0, Math.min(themes.length - 1, era))];
  }

  private drawPath(path: Point[], theme: EraTheme, era = 0) {
    const drawAlong = (width: number, color: number, alpha: number) => {
      this.graphics.lineStyle(width, color, alpha);
      this.graphics.beginPath();
      this.graphics.moveTo(path[0].x, path[0].y);
      path.slice(1).forEach((p) => this.graphics.lineTo(p.x, p.y));
      this.graphics.strokePath();
    };

    // Outer glow halo (always) — kept subtle so it doesn't bleed into tiles
    drawAlong(32, theme.pathGlow, 0.04);

    // Era-specific path material
    if (era === 0) {
      // Tribal — dirt/sand with scattered pebbles
      drawAlong(28, 0x6b4a30, 1);
      drawAlong(24, 0x8a6748, 0.6);
      // pebbles
      for (let i = 0; i < path.length - 1; i += 1) {
        const a = path[i];
        const b = path[i + 1];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const dx = (b.x - a.x) / len;
        const dy = (b.y - a.y) / len;
        const count = Math.floor(len / 14);
        for (let j = 0; j < count; j += 1) {
          const t = j / count;
          const cx = a.x + dx * len * t + ((j * 13) % 7 - 3);
          const cy = a.y + dy * len * t + ((j * 7) % 5 - 2);
          this.graphics.fillStyle(0x4a3018, 0.6);
          this.graphics.fillCircle(cx, cy, 1.4);
        }
      }
    } else if (era === 1) {
      // Bronze — sandstone with thin gold accent
      drawAlong(28, 0x5a4528, 1);
      drawAlong(24, 0x8a6f3a, 0.55);
      drawAlong(2, 0xc89b4a, 0.45);
      // cobbles cross-lines (subtle)
      for (let i = 0; i < path.length - 1; i += 1) {
        const a = path[i];
        const b = path[i + 1];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const dx = (b.x - a.x) / len;
        const dy = (b.y - a.y) / len;
        const nx = -dy;
        const ny = dx;
        for (let j = 0; j < len; j += 18) {
          const cx = a.x + dx * j;
          const cy = a.y + dy * j;
          this.graphics.lineStyle(0.6, 0x2a1a08, 0.5);
          this.graphics.lineBetween(cx + nx * 12, cy + ny * 12, cx - nx * 12, cy - ny * 12);
        }
      }
    } else if (era === 2) {
      // Feudal — gray stone slabs with mortar lines
      drawAlong(28, 0x40526c, 1);
      drawAlong(24, 0x6a7b95, 0.5);
      drawAlong(24, theme.pathGlow, 0.12);
      // mortar joints
      for (let i = 0; i < path.length - 1; i += 1) {
        const a = path[i];
        const b = path[i + 1];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const dx = (b.x - a.x) / len;
        const dy = (b.y - a.y) / len;
        const nx = -dy;
        const ny = dx;
        for (let j = 18; j < len; j += 22) {
          const cx = a.x + dx * j;
          const cy = a.y + dy * j;
          this.graphics.lineStyle(1, 0x1a2030, 0.6);
          this.graphics.lineBetween(cx + nx * 13, cy + ny * 13, cx - nx * 13, cy - ny * 13);
        }
      }
    } else if (era === 3) {
      // Industrial — riveted metal plates
      drawAlong(28, 0x2e3a4a, 1);
      drawAlong(24, 0x5a7080, 0.7);
      drawAlong(24, theme.pathGlow, 0.18);
      // rivets
      for (let i = 0; i < path.length - 1; i += 1) {
        const a = path[i];
        const b = path[i + 1];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const dx = (b.x - a.x) / len;
        const dy = (b.y - a.y) / len;
        const nx = -dy;
        const ny = dx;
        for (let j = 8; j < len; j += 16) {
          const cx = a.x + dx * j;
          const cy = a.y + dy * j;
          this.graphics.fillStyle(0x9ab0c0, 0.8);
          this.graphics.fillCircle(cx + nx * 9, cy + ny * 9, 1.4);
          this.graphics.fillCircle(cx - nx * 9, cy - ny * 9, 1.4);
        }
      }
    } else if (era === 4) {
      // Quantum — neon energy ribbon
      drawAlong(34, theme.pathGlow, 0.15);
      drawAlong(28, 0x2a1a4a, 1);
      drawAlong(20, theme.pathGlow, 0.45);
      drawAlong(8, theme.pathGlow, 0.95);
      drawAlong(2, 0xffffff, 1);
      // energy sparks
      for (let i = 0; i < path.length - 1; i += 1) {
        const a = path[i];
        const b = path[i + 1];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const dx = (b.x - a.x) / len;
        const dy = (b.y - a.y) / len;
        const count = Math.floor(len / 22);
        for (let j = 0; j < count; j += 1) {
          const t = ((j + this.elapsed * 0.8) % 1);
          const cx = a.x + dx * len * t;
          const cy = a.y + dy * len * t;
          this.graphics.fillStyle(0xffffff, 0.8);
          this.graphics.fillCircle(cx, cy, 2);
        }
      }
    } else {
      // Singularity — pure plasma flow with rotating photon ring
      drawAlong(40, theme.pathGlow, 0.2);
      drawAlong(28, 0x4d4080, 1);
      drawAlong(20, 0xffffff, 0.5);
      drawAlong(10, 0xffffff, 0.95);
      // pulsing rings along
      for (let i = 0; i < path.length - 1; i += 1) {
        const a = path[i];
        const b = path[i + 1];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const dx = (b.x - a.x) / len;
        const dy = (b.y - a.y) / len;
        const count = Math.floor(len / 30);
        for (let j = 0; j < count; j += 1) {
          const t = ((j + this.elapsed * 0.6) % 1);
          const cx = a.x + dx * len * t;
          const cy = a.y + dy * len * t;
          const r = 4 + Math.sin(this.elapsed * 4 + j) * 1.5;
          this.graphics.lineStyle(1, 0xffffff, 0.9);
          this.graphics.strokeCircle(cx, cy, r);
        }
      }
    }

    // Animated chevrons (universal)
    for (let i = 0; i < path.length - 1; i += 1) {
      const a = path[i];
      const b = path[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const dx = (b.x - a.x) / len;
      const dy = (b.y - a.y) / len;
      const count = Math.floor(len / 32);
      for (let j = 0; j < count; j += 1) {
        const t = ((j + this.elapsed * 0.5) % 1) / count + (j / count);
        const cx = a.x + dx * len * (t % 1);
        const cy = a.y + dy * len * (t % 1);
        const alpha = 0.45;
        this.graphics.fillStyle(0xffffff, alpha);
        this.graphics.fillCircle(cx, cy, 1.4);
      }
    }

    // Spawn marker
    const start = path[0];
    const startPulse = 0.6 + Math.sin(this.elapsed * 2.5) * 0.4;
    this.graphics.fillStyle(0x6dd66c, 0.18 * startPulse);
    this.graphics.fillCircle(start.x, start.y, 22);
    this.graphics.fillStyle(0x6dd66c, 0.8);
    this.graphics.fillCircle(start.x, start.y, 11);
    this.graphics.fillStyle(0x05140a, 1);
    this.graphics.fillCircle(start.x, start.y, 7);
    this.graphics.fillStyle(0x6dd66c, 1);
    this.graphics.fillCircle(start.x, start.y, 4);

    // End marker
    const end = path[path.length - 1];
    this.graphics.fillStyle(0xff5a72, 0.16);
    this.graphics.fillCircle(end.x, end.y, 24);
    this.graphics.fillStyle(0x140307, 1);
    this.graphics.fillCircle(end.x, end.y, 14);
    this.graphics.lineStyle(2.5, 0xff5a72, 0.9);
    this.graphics.strokeCircle(end.x, end.y, 14);
    this.graphics.fillStyle(0xff5a72, 1);
    this.graphics.fillRect(end.x - 1.5, end.y - 7, 3, 14);
    this.graphics.fillRect(end.x - 7, end.y - 1.5, 14, 3);
  }

  private drawUnit(unit: UnitEntity, isSelected: boolean) {
    const color = familyColor[unit.family];
    const colorSoft = familyColorSoft[unit.family];
    const g = this.graphics;
    const x = unit.x;
    const y = unit.y;

    // Range circle on selection
    if (isSelected) {
      const pulse = 0.7 + Math.sin(this.elapsed * 2.4) * 0.3;
      g.fillStyle(color, 0.06);
      g.fillCircle(x, y, unit.range);
      g.lineStyle(2, color, 0.35 * pulse);
      g.strokeCircle(x, y, unit.range);
    }

    // Family-specific platform/base — distinct shape per family
    if (unit.family === "war") {
      // STONE PEDESTAL (square base for the warrior)
      g.fillStyle(color, 0.18);
      g.fillCircle(x, y + 14, 16);
      g.fillStyle(0x141014, 1);
      g.fillRect(x - 14, y + 11, 28, 8);
      g.fillStyle(0x2a2620, 1);
      g.fillRect(x - 14, y + 10, 28, 2);
      g.lineStyle(1, color, 0.85);
      g.strokeRect(x - 14, y + 11, 28, 8);
    } else if (unit.family === "range") {
      // CIRCULAR PLATFORM (low disc for the archer)
      g.fillStyle(color, 0.18);
      g.fillCircle(x, y + 13, 16);
      g.fillStyle(0x10141a, 1);
      g.fillEllipse(x, y + 14, 30, 8);
      g.lineStyle(1, color, 0.85);
      g.strokeEllipse(x, y + 14, 30, 8);
    } else {
      // FLOATING RUNIC RING (no ground for the mystic)
      const rr = 18 + Math.sin(this.elapsed * 1.4) * 1.5;
      g.lineStyle(1.5, color, 0.45);
      g.strokeCircle(x, y + 12, rr);
      g.lineStyle(1, color, 0.7);
      // 4 rune marks
      for (let i = 0; i < 4; i += 1) {
        const a = this.elapsed * 0.6 + (i * Math.PI) / 2;
        const rx = x + Math.cos(a) * rr;
        const ry = y + 12 + Math.sin(a) * rr * 0.3;
        g.fillStyle(color, 0.9);
        g.fillCircle(rx, ry, 1.6);
      }
    }

    // Family + quality specific silhouette
    if (unit.family === "war") this.drawWarByQuality(unit, color, colorSoft);
    else if (unit.family === "range") this.drawRangeByQuality(unit, color, colorSoft);
    else this.drawArcByQuality(unit, color, colorSoft);

    // Quality chevrons (sergeant stripes) above the unit
    const chevronY = y - 24 - (unit.family === "arc" ? 8 : 4);
    for (let i = 0; i < unit.quality; i += 1) {
      const cx = x - (unit.quality - 1) * 4 + i * 8;
      g.fillStyle(0x000000, 0.6);
      g.fillTriangle(cx - 3, chevronY + 2, cx + 3, chevronY + 2, cx, chevronY - 1);
      g.fillStyle(color, 1);
      g.fillTriangle(cx - 3, chevronY + 1, cx + 3, chevronY + 1, cx, chevronY - 2);
    }

    // Level pips (gilded notches at the base)
    const pipsY = y + (unit.family === "arc" ? 30 : 24);
    for (let i = 0; i < unit.level; i += 1) {
      const px = x - (unit.level - 1) * 5 + i * 10;
      g.fillStyle(0x000000, 0.7);
      g.fillCircle(px, pipsY, 3);
      g.fillStyle(0xe8c87b, 1);
      g.fillCircle(px, pipsY, 2);
      g.fillStyle(0xffffff, 0.7);
      g.fillCircle(px - 0.6, pipsY - 0.6, 0.7);
    }

    // Selection brackets (4 corners + name plate hint)
    if (isSelected) {
      const r = 22;
      const blink = (Math.floor(this.elapsed * 6) % 2) === 0 ? 1 : 0.5;
      g.lineStyle(2, 0xe8c87b, blink);
      this.drawCornerBracket(x - r - 2, y - r - 2, 7, 1, 1);
      this.drawCornerBracket(x + r + 2, y - r - 2, 7, -1, 1);
      this.drawCornerBracket(x - r - 2, y + r + 2, 7, 1, -1);
      this.drawCornerBracket(x + r + 2, y + r + 2, 7, -1, -1);
    }
  }

  private eraBannerText?: Phaser.GameObjects.Text;
  private eraBannerSubText?: Phaser.GameObjects.Text;

  private drawEraTransition(theme: EraTheme) {
    // Use wall-clock seconds so the transition has a fixed real-world duration
    // even if the game loop is being throttled.
    const t = (Date.now() - this.eraTransitionStartedAtMs) / 1000;
    if (t < 0 || t > 2.4) {
      this.eraBannerText?.destroy();
      this.eraBannerText = undefined;
      this.eraBannerSubText?.destroy();
      this.eraBannerSubText = undefined;
      return;
    }

    // No fullscreen flash — only the radial wave so we never block the board.
    if (t < 1.6) {
      const radius = (t / 1.6) * Math.max(this.boardWidth, this.boardHeight);
      const fade = Math.max(0, 1 - t / 1.6);
      this.graphics.lineStyle(6, theme.bgAccent, fade * 0.55);
      this.graphics.strokeCircle(this.boardWidth / 2, this.boardHeight / 2, radius);
      this.graphics.lineStyle(2, 0xffffff, fade * 0.85);
      this.graphics.strokeCircle(this.boardWidth / 2, this.boardHeight / 2, radius - 8);
    }

    // Always destroy any leftover text overlays (no banner anymore — only
    // the subtle radial wave above acknowledges the era change so we never
    // block the player's view of the board).
    this.eraBannerText?.destroy();
    this.eraBannerText = undefined;
    this.eraBannerSubText?.destroy();
    this.eraBannerSubText = undefined;
  }

  // Tile rendering changes radically per era so the player feels the
  // civilization grow under their fortifications.
  private drawEraTile(col: number, row: number, era: number, theme: EraTheme) {
    const x = col * this.tileSize;
    const y = row * this.tileSize;
    const checker = (col + row) % 2 === 0;
    const fill = checker ? theme.tile : theme.tileAlt;
    const inset = 4;
    const w = this.tileSize - inset * 2;
    const g = this.graphics;

    if (era === 0) {
      // Tribes — organic dirt patches with small grass tufts
      g.fillStyle(fill, 1);
      g.fillRoundedRect(x + inset, y + inset, w, w, 8);
      g.lineStyle(1, theme.line, 0.5);
      g.strokeRoundedRect(x + inset, y + inset, w, w, 8);
      // grass tufts
      const r = (col * 7 + row * 13) % 4;
      if (r === 0) {
        g.fillStyle(0x6b8a40, 0.5);
        g.fillRect(x + inset + 6, y + inset + 6, 1.5, 4);
        g.fillRect(x + inset + 9, y + inset + 5, 1.5, 5);
      }
    } else if (era === 1) {
      // Bronze — paved square stones, subtle gold trim
      g.fillStyle(fill, 1);
      g.fillRect(x + inset, y + inset, w, w);
      g.lineStyle(1, theme.line, 0.4);
      g.strokeRect(x + inset, y + inset, w, w);
      // tiny gold notch (one corner only, much subtler)
      g.fillStyle(0xc89b4a, 0.1);
      g.fillRect(x + inset, y + inset, 3, 3);
    } else if (era === 2) {
      // Feudal — cobblestone, slight diamond inner cross
      g.fillStyle(fill, 1);
      g.fillRoundedRect(x + inset, y + inset, w, w, 4);
      g.lineStyle(1, theme.line, 0.5);
      g.strokeRoundedRect(x + inset, y + inset, w, w, 4);
      // inner cross
      g.fillStyle(theme.bgAccent, 0.12);
      g.fillRect(x + this.tileSize / 2 - 0.5, y + inset + 6, 1, w - 12);
      g.fillRect(x + inset + 6, y + this.tileSize / 2 - 0.5, w - 12, 1);
    } else if (era === 3) {
      // Industrial — metallic plate with rivets
      g.fillStyle(fill, 1);
      g.fillRect(x + inset, y + inset, w, w);
      g.lineStyle(1, 0x5a7080, 0.55);
      g.strokeRect(x + inset, y + inset, w, w);
      // four rivets
      g.fillStyle(0x9ab0c0, 0.55);
      g.fillCircle(x + inset + 5, y + inset + 5, 1.4);
      g.fillCircle(x + this.tileSize - inset - 5, y + inset + 5, 1.4);
      g.fillCircle(x + inset + 5, y + this.tileSize - inset - 5, 1.4);
      g.fillCircle(x + this.tileSize - inset - 5, y + this.tileSize - inset - 5, 1.4);
    } else if (era === 4) {
      // Quantum — glowing circuit pad with center dot
      g.fillStyle(fill, 1);
      g.fillRoundedRect(x + inset, y + inset, w, w, 10);
      g.lineStyle(1, theme.bgAccent, 0.45);
      g.strokeRoundedRect(x + inset, y + inset, w, w, 10);
      // circuit lines from corners
      g.lineStyle(1, theme.bgAccent, 0.25);
      const midX = x + this.tileSize / 2;
      const midY = y + this.tileSize / 2;
      g.lineBetween(x + inset + 6, y + inset + 6, midX - 6, midY - 6);
      g.lineBetween(x + this.tileSize - inset - 6, y + inset + 6, midX + 6, midY - 6);
      // center pulsing core
      const pulse = 0.4 + Math.sin(this.elapsed * 2 + col + row) * 0.4;
      g.fillStyle(theme.bgAccent, pulse * 0.7);
      g.fillCircle(midX, midY, 2);
    } else {
      // Singularity — bright hex-ish shape with bright outline
      const cx = x + this.tileSize / 2;
      const cy = y + this.tileSize / 2;
      const s = w / 2;
      // Hexagonal-ish (octagon by clipping a rounded rect with 12 radius)
      g.fillStyle(fill, 1);
      g.fillRoundedRect(x + inset, y + inset, w, w, 12);
      g.lineStyle(1.5, 0xffffff, 0.25);
      g.strokeRoundedRect(x + inset, y + inset, w, w, 12);
      // diagonal lines (shimmer)
      const blink = (Math.floor(this.elapsed * 2 + col + row) % 4) === 0 ? 0.5 : 0.15;
      g.lineStyle(0.8, 0xffffff, blink);
      g.lineBetween(cx - s + 4, cy - s + 4, cx + s - 4, cy + s - 4);
    }
  }

  private drawCornerBracket(x: number, y: number, len: number, dx: number, dy: number) {
    this.graphics.beginPath();
    this.graphics.moveTo(x, y + dy * len);
    this.graphics.lineTo(x, y);
    this.graphics.lineTo(x + dx * len, y);
    this.graphics.strokePath();
  }

  // ─── ERA ATMOSPHERE — sky gradient + horizon + ground tone ───
  // Each age uses radically different sky colors / textures so the
  // moment you transition you feel you've moved through millennia.
  private drawEraAtmosphere(era: number, theme: EraTheme) {
    void theme;
    const g = this.graphics;
    const w = this.boardWidth;
    const h = this.boardHeight;

    if (era === 0) {
      // TRIBAL — savanna at dusk : amber sky, red dirt ground
      this.drawVerticalGradient(0, 0, w, h * 0.55, 0x4a2818, 0xb86a32, 12);
      this.drawVerticalGradient(0, h * 0.55, w, h * 0.45, 0x4a2614, 0x261208, 8);
      // sun low on horizon
      const sx = w * 0.78;
      const sy = h * 0.32;
      g.fillStyle(0xff8a3d, 0.18);
      g.fillCircle(sx, sy, 60);
      g.fillStyle(0xffb47a, 0.4);
      g.fillCircle(sx, sy, 30);
      g.fillStyle(0xffd4a0, 0.85);
      g.fillCircle(sx, sy, 16);
      // distant hills
      g.fillStyle(0x2a160a, 0.6);
      this.drawHillsRow(g, h * 0.55, [60, 28, 70, 35, 50, 30, 65]);
    } else if (era === 1) {
      // BRONZE — golden hour antiquity : ochre sky, sandstone ground
      this.drawVerticalGradient(0, 0, w, h * 0.55, 0x4d3308, 0xe8a850, 12);
      this.drawVerticalGradient(0, h * 0.55, w, h * 0.45, 0x3a2a14, 0x14100a, 8);
      // bright sun rays from top right
      const sx = w * 0.85;
      const sy = h * 0.18;
      g.fillStyle(0xffe8a0, 0.22);
      g.fillCircle(sx, sy, 80);
      g.fillStyle(0xfff0c0, 0.5);
      g.fillCircle(sx, sy, 24);
      g.fillStyle(0xffffff, 0.95);
      g.fillCircle(sx, sy, 10);
      // distant mesas
      g.fillStyle(0x2e1f0c, 0.7);
      this.drawMesasRow(g, h * 0.55, [80, 50, 90, 45, 70]);
    } else if (era === 2) {
      // FEUDAL — misty morning countryside : pale grey-blue sky, deep green
      this.drawVerticalGradient(0, 0, w, h * 0.55, 0x2a3a3a, 0x8aa8a8, 12);
      this.drawVerticalGradient(0, h * 0.55, w, h * 0.45, 0x1a2814, 0x0e1a14, 8);
      // soft sun veiled by mist
      g.fillStyle(0xc8d8d4, 0.35);
      g.fillCircle(w * 0.25, h * 0.22, 40);
      g.fillStyle(0xeae8d4, 0.7);
      g.fillCircle(w * 0.25, h * 0.22, 14);
      // misty fog band on horizon
      g.fillStyle(0xa8b8b8, 0.18);
      g.fillRect(0, h * 0.5, w, 16);
      // distant pine forest silhouettes
      g.fillStyle(0x0e1a10, 0.75);
      this.drawForestRow(g, h * 0.58);
    } else if (era === 3) {
      // INDUSTRIAL — polluted sodium dusk : muddy ochre sky, brick ground
      this.drawVerticalGradient(0, 0, w, h * 0.55, 0x2a2218, 0x9a7842, 12);
      this.drawVerticalGradient(0, h * 0.55, w, h * 0.45, 0x261f14, 0x0e0a08, 8);
      // distant smoke / smog band
      g.fillStyle(0x4a3a28, 0.45);
      g.fillRect(0, h * 0.42, w, 36);
      // sodium lights distant
      const lights = [w * 0.15, w * 0.4, w * 0.62];
      lights.forEach((lx) => {
        g.fillStyle(0xffc870, 0.18);
        g.fillCircle(lx, h * 0.5, 18);
        g.fillStyle(0xffe8a0, 0.5);
        g.fillCircle(lx, h * 0.5, 4);
      });
      // distant city silhouette
      g.fillStyle(0x14100a, 0.85);
      this.drawIndustrialSilhouette(g, h * 0.55);
    } else if (era === 4) {
      // QUANTUM — neon-cyber night : deep purple sky with magenta haze, dark glass ground
      this.drawVerticalGradient(0, 0, w, h * 0.55, 0x14082e, 0x6a1f8a, 12);
      this.drawVerticalGradient(0, h * 0.55, w, h * 0.45, 0x140828, 0x05030f, 8);
      // hot magenta haze along horizon
      g.fillStyle(0xc44ad4, 0.22);
      g.fillRect(0, h * 0.42, w, 30);
      // scattered stars
      const starSeed = 0;
      g.fillStyle(0xffffff, 0.7);
      for (let i = 0; i < 40; i += 1) {
        const x = (i * 73 + starSeed) % w;
        const y = ((i * 41 + starSeed) % (h * 0.4));
        const size = i % 5 === 0 ? 1.5 : 1;
        g.fillCircle(x, y, size);
      }
      // distant cyberpunk skyline
      g.fillStyle(0x05030f, 0.9);
      this.drawCyberSkyline(g, h * 0.6);
    } else {
      // SINGULARITY — outer space : black void with starfield + nebula
      g.fillStyle(0x02030a, 1);
      g.fillRect(0, 0, w, h);
      // soft nebula clouds
      g.fillStyle(0x4a3080, 0.18);
      g.fillEllipse(w * 0.3, h * 0.3, 280, 160);
      g.fillStyle(0x8060d0, 0.12);
      g.fillEllipse(w * 0.7, h * 0.6, 320, 180);
      g.fillStyle(0xc8a0ff, 0.06);
      g.fillEllipse(w * 0.5, h * 0.5, 500, 300);
      // dense starfield
      const starCount = 130;
      for (let i = 0; i < starCount; i += 1) {
        const x = (i * 113 + 37) % w;
        const y = (i * 71 + 17) % h;
        const size = i % 7 === 0 ? 1.8 : i % 3 === 0 ? 1.2 : 0.8;
        const alpha = i % 7 === 0 ? 0.95 : i % 3 === 0 ? 0.7 : 0.45;
        g.fillStyle(0xffffff, alpha);
        g.fillCircle(x, y, size);
      }
      // twinkling stars (animated)
      for (let i = 0; i < 8; i += 1) {
        const x = (i * 211 + 53) % w;
        const y = (i * 97 + 13) % h;
        const tw = 0.5 + Math.sin(this.elapsed * 2 + i) * 0.5;
        g.fillStyle(0xffffff, tw);
        g.fillCircle(x, y, 1.5);
      }
    }
  }

  private drawVerticalGradient(x: number, y: number, w: number, h: number, top: number, bottom: number, steps: number) {
    const g = this.graphics;
    const sliceH = h / steps;
    for (let i = 0; i < steps; i += 1) {
      const t = i / (steps - 1);
      // simple linear interpolation between two colors
      const r1 = (top >> 16) & 0xff, g1 = (top >> 8) & 0xff, b1 = top & 0xff;
      const r2 = (bottom >> 16) & 0xff, g2 = (bottom >> 8) & 0xff, b2 = bottom & 0xff;
      const r = Math.round(r1 + (r2 - r1) * t);
      const gc = Math.round(g1 + (g2 - g1) * t);
      const b = Math.round(b1 + (b2 - b1) * t);
      const color = (r << 16) | (gc << 8) | b;
      g.fillStyle(color, 1);
      g.fillRect(x, y + i * sliceH, w, Math.ceil(sliceH) + 1);
    }
  }

  private drawHillsRow(g: Phaser.GameObjects.Graphics, baseY: number, heights: number[]) {
    let cx = 0;
    const total = heights.reduce((s, h) => s + h * 2.5, 0);
    const scale = this.boardWidth / total;
    heights.forEach((peak) => {
      const w = peak * 2.5 * scale;
      g.fillTriangle(cx, baseY, cx + w, baseY, cx + w * 0.5, baseY - peak * 0.7);
      cx += w * 0.7;
    });
  }

  private drawMesasRow(g: Phaser.GameObjects.Graphics, baseY: number, widths: number[]) {
    let cx = 30;
    widths.forEach((w, i) => {
      const h = 22 + (i % 3) * 10;
      g.fillRect(cx, baseY - h, w, h);
      g.fillTriangle(cx - 4, baseY - h + 4, cx, baseY - h, cx, baseY - h + 4);
      g.fillTriangle(cx + w + 4, baseY - h + 4, cx + w, baseY - h, cx + w, baseY - h + 4);
      cx += w + 18;
    });
  }

  private drawForestRow(g: Phaser.GameObjects.Graphics, baseY: number) {
    let cx = 0;
    while (cx < this.boardWidth + 20) {
      const h = 22 + ((cx * 7) % 14);
      g.fillTriangle(cx - 8, baseY, cx + 8, baseY, cx, baseY - h);
      cx += 14 + ((cx * 3) % 8);
    }
  }

  private drawIndustrialSilhouette(g: Phaser.GameObjects.Graphics, baseY: number) {
    // long brick warehouse with chimneys + sawtooth roof
    g.fillRect(0, baseY - 20, this.boardWidth, 20);
    // chimneys
    [80, 220, 380, 540, 680].forEach((cx, i) => {
      const ch = 38 + (i % 3) * 10;
      g.fillRect(cx - 4, baseY - 20 - ch, 8, ch);
      g.fillRect(cx - 6, baseY - 20 - ch - 3, 12, 3);
    });
    // sawtooth on top
    for (let x = 0; x < this.boardWidth; x += 18) {
      g.fillTriangle(x, baseY - 20, x + 18, baseY - 20, x + 9, baseY - 28);
    }
  }

  private drawCyberSkyline(g: Phaser.GameObjects.Graphics, baseY: number) {
    // dense cyberpunk towers with neon strip windows
    const towers = [
      { x: 30, w: 38, h: 110 },
      { x: 80, w: 30, h: 80 },
      { x: 130, w: 50, h: 150 },
      { x: 200, w: 32, h: 95 },
      { x: 250, w: 45, h: 130 },
      { x: 320, w: 28, h: 70 },
      { x: 370, w: 55, h: 175 },
      { x: 440, w: 35, h: 100 },
      { x: 500, w: 42, h: 140 },
      { x: 560, w: 30, h: 85 },
      { x: 610, w: 48, h: 160 },
      { x: 680, w: 35, h: 105 },
    ];
    g.fillStyle(0x05030f, 0.95);
    towers.forEach((t) => {
      g.fillRect(t.x, baseY - t.h, t.w, t.h);
    });
    // neon windows
    towers.forEach((t, idx) => {
      const color = idx % 3 === 0 ? 0xc44ad4 : idx % 3 === 1 ? 0x6fb1ff : 0xffb547;
      g.fillStyle(color, 0.7);
      for (let y = baseY - t.h + 8; y < baseY - 4; y += 8) {
        for (let x = t.x + 4; x < t.x + t.w - 4; x += 6) {
          if ((x + y) % 13 < 6) continue;
          g.fillRect(x, y, 2, 2);
        }
      }
    });
  }

  // Era-evolving skyline silhouettes drawn behind the grid.
  // Each era has its own architecture vocabulary so the player feels the
  // civilization growing from huts to spires.
  private drawEraSkyline(era: number, theme: EraTheme) {
    const g = this.graphics;
    const baseY = 90; // skyline ~90px from top
    const w = this.boardWidth;

    // Use the era-tinted accent for a more visible silhouette
    const silhouette = theme.bgAccent;

    if (era === 0) {
      // Tribes — primitive huts (triangular roofs)
      g.fillStyle(silhouette, 0.55);
      const huts = [70, 170, 280, 420, 540, 640];
      huts.forEach((cx, i) => {
        const h = 18 + (i % 3) * 4;
        g.fillTriangle(cx - 12, baseY, cx + 12, baseY, cx, baseY - h);
        g.fillRect(cx - 9, baseY - 4, 18, 4);
      });
      // Camp fire glow
      const flicker = 0.4 + Math.sin(this.elapsed * 6) * 0.15;
      g.fillStyle(0xff8a3d, flicker * 0.5);
      g.fillCircle(360, baseY - 2, 5);
    } else if (era === 1) {
      // Bronze — Greek temple columns + pediment
      g.fillStyle(silhouette, 0.6);
      // pediment
      g.fillTriangle(330, baseY - 36, 470, baseY - 36, 400, baseY - 56);
      g.fillRect(330, baseY - 36, 140, 4);
      // columns
      const cols = [340, 370, 400, 430, 460];
      cols.forEach((cx) => {
        g.fillRect(cx - 2.5, baseY - 32, 5, 32);
      });
      // ziggurat on the side
      for (let i = 0; i < 4; i += 1) {
        g.fillRect(80 - i * 4, baseY - i * 6, 60 + i * 8, 6);
      }
      g.fillStyle(0xffb547, 0.4);
      g.fillCircle(140, baseY - 22, 2);
    } else if (era === 2) {
      // Feudal — castle silhouette with crenellations + towers
      g.fillStyle(silhouette, 0.6);
      // main wall
      g.fillRect(150, baseY - 40, 480, 40);
      // crenellations
      for (let cx = 150; cx < 630; cx += 14) {
        g.fillRect(cx, baseY - 46, 7, 6);
      }
      // tall towers
      g.fillRect(160, baseY - 58, 24, 58);
      g.fillRect(610, baseY - 60, 24, 60);
      g.fillRect(380, baseY - 64, 28, 64);
      // tower roofs (triangular)
      g.fillTriangle(160, baseY - 58, 184, baseY - 58, 172, baseY - 70);
      g.fillTriangle(610, baseY - 60, 634, baseY - 60, 622, baseY - 72);
      g.fillTriangle(380, baseY - 64, 408, baseY - 64, 394, baseY - 78);
      // banner on central tower
      g.fillStyle(0xc44a3a, 0.7);
      g.fillRect(393, baseY - 64, 2, 8);
      g.fillTriangle(395, baseY - 64, 395, baseY - 56, 401, baseY - 60);
    } else if (era === 3) {
      // Industrial — factory chimneys with smoke
      g.fillStyle(silhouette, 0.55);
      // main building
      g.fillRect(120, baseY - 32, 480, 32);
      // sawtooth roof
      for (let x = 130; x < 600; x += 16) {
        g.fillTriangle(x, baseY - 32, x + 16, baseY - 32, x + 8, baseY - 42);
      }
      // chimneys
      const chimneys = [180, 280, 380, 500];
      chimneys.forEach((cx, i) => {
        g.fillStyle(silhouette, 0.7);
        g.fillRect(cx - 6, baseY - 60 - i * 2, 12, 60 + i * 2);
        g.fillRect(cx - 10, baseY - 64 - i * 2, 20, 4);
        // smoke puffs animated
        for (let s = 0; s < 3; s += 1) {
          const sy = baseY - 70 - i * 2 - s * 12 - (this.elapsed * 8) % 36;
          g.fillStyle(0xffffff, (0.16 - s * 0.04));
          g.fillCircle(cx + Math.sin(this.elapsed + s) * 3, sy, 4 + s);
        }
      });
    } else if (era === 4) {
      // Quantum — neon spires with pulsing lights
      const pulse = 0.5 + Math.sin(this.elapsed * 2) * 0.5;
      g.fillStyle(silhouette, 0.6);
      // base platform
      g.fillRect(80, baseY - 14, 600, 14);
      // spires
      const spires = [
        { x: 130, h: 58 },
        { x: 220, h: 76 },
        { x: 320, h: 50 },
        { x: 420, h: 86 },
        { x: 520, h: 64 },
        { x: 620, h: 70 },
      ];
      spires.forEach((s) => {
        g.fillStyle(silhouette, 0.7);
        // tapered spire
        g.fillTriangle(s.x - 6, baseY - 14, s.x + 6, baseY - 14, s.x, baseY - 14 - s.h);
        // stripes (windows)
        g.fillStyle(theme.accent, 0.6);
        for (let i = 0; i < 4; i += 1) {
          g.fillRect(s.x - 3, baseY - 14 - 8 - i * 12, 6, 1.5);
        }
        // top light
        g.fillStyle(theme.accent, pulse);
        g.fillCircle(s.x, baseY - 14 - s.h - 2, 1.6);
      });
    } else {
      // Singularity — abstract floating monoliths + ringed orb
      g.fillStyle(silhouette, 0.55);
      const monos = [120, 240, 380, 520, 640];
      monos.forEach((mx, i) => {
        const offset = Math.sin(this.elapsed * 0.5 + i) * 3;
        g.fillRect(mx - 4, baseY - 50 + offset, 8, 50);
        g.fillStyle(0xffffff, 0.4);
        g.fillRect(mx - 4, baseY - 52 + offset, 8, 2);
        g.fillStyle(silhouette, 0.55);
      });
      // central giant orb
      const r = 18 + Math.sin(this.elapsed * 1.5) * 2;
      g.fillStyle(theme.accent, 0.18);
      g.fillCircle(this.boardWidth / 2, 50, r + 8);
      g.fillStyle(0xffffff, 0.9);
      g.fillCircle(this.boardWidth / 2, 50, r);
      g.fillStyle(theme.accent, 1);
      g.fillCircle(this.boardWidth / 2, 50, r - 4);
      // photon ring
      g.lineStyle(1, 0xffffff, 0.7);
      g.strokeCircle(this.boardWidth / 2, 50, r + 6);
    }
    void w;
  }

  // -------------- WAR by quality (Q1 Barbares → Q5 Titans) --------------
  private drawWarByQuality(unit: UnitEntity, color: number, colorSoft: number) {
    const x = unit.x;
    const y = unit.y;
    const g = this.graphics;
    void colorSoft;

    if (unit.quality === 1) {
      // BARBARES — squat, burly tribal warrior, broad shoulders
      // ─ legs (wide stance, fur wraps)
      g.fillStyle(0x3a2410, 1);
      g.fillRect(x - 7, y + 5, 5, 8);
      g.fillRect(x + 2, y + 5, 5, 8);
      g.fillStyle(0x4a3018, 0.7);
      g.fillRect(x - 7, y + 11, 5, 1);
      g.fillRect(x + 2, y + 11, 5, 1);
      // ─ broad torso (fur tunic, wider than tall)
      g.fillStyle(color, 1);
      g.fillRoundedRect(x - 10, y - 4, 20, 12, 3);
      g.fillStyle(0x000000, 0.4);
      g.fillRect(x - 9, y + 4, 18, 4);
      // ─ leather X cross on chest
      g.lineStyle(1.5, 0x2a1a0c, 1);
      g.lineBetween(x - 8, y - 3, x + 8, y + 5);
      g.lineBetween(x + 8, y - 3, x - 8, y + 5);
      // ─ massive arms (raised, holding club)
      g.fillStyle(color, 1);
      g.fillCircle(x - 11, y - 1, 4);
      g.fillCircle(x + 11, y - 5, 4.5);
      g.fillStyle(0xe8b890, 1);
      g.fillCircle(x - 11, y + 2, 2);
      // ─ head — big with horned helm
      g.fillStyle(0xe8b890, 1);
      g.fillCircle(x, y - 9, 5);
      // ─ horned helm
      g.fillStyle(0x2a1a0c, 1);
      g.fillRect(x - 5, y - 13, 10, 4);
      g.fillStyle(0xfff0e0, 1);
      g.fillTriangle(x - 8, y - 13, x - 6, y - 16, x - 4, y - 13);
      g.fillTriangle(x + 8, y - 13, x + 6, y - 16, x + 4, y - 13);
      // ─ war paint stripes on face
      g.fillStyle(0xc8553d, 1);
      g.fillRect(x - 3, y - 8, 1, 4);
      g.fillRect(x + 2, y - 8, 1, 4);
      // ─ eyes (angry slits)
      g.fillStyle(0x000000, 1);
      g.fillRect(x - 2, y - 9, 1.4, 1);
      g.fillRect(x + 1, y - 9, 1.4, 1);
      // ─ HUGE spiked club
      g.fillStyle(0x6e3f1f, 1);
      g.fillRect(x + 9, y - 16, 3, 14);
      g.fillStyle(0x8d6634, 1);
      g.fillCircle(x + 11, y - 18, 6);
      g.lineStyle(1, 0x2a1a0c, 1);
      g.strokeCircle(x + 11, y - 18, 6);
      // ─ club spikes
      g.fillStyle(0xfff0e0, 0.95);
      g.fillTriangle(x + 11, y - 24, x + 9, y - 22, x + 13, y - 22);
      g.fillTriangle(x + 5, y - 18, x + 7, y - 16, x + 7, y - 20);
      g.fillTriangle(x + 17, y - 18, x + 15, y - 16, x + 15, y - 20);
    } else if (unit.quality === 2) {
      // Hoplites — Greek helmet + round shield + spear
      g.fillStyle(color, 1);
      // body
      g.fillRect(x - 4, y - 2, 8, 8);
      // round shield (left)
      g.fillStyle(0xc89b4a, 1);
      g.fillCircle(x - 6, y + 2, 5);
      g.lineStyle(1.5, 0x6e3f1f, 1);
      g.strokeCircle(x - 6, y + 2, 5);
      g.fillStyle(color, 1);
      g.fillCircle(x - 6, y + 2, 1.6);
      // helmet (Corinthian style)
      g.fillStyle(color, 1);
      g.fillRect(x - 4, y - 9, 8, 5);
      g.fillRect(x - 3, y - 5, 6, 1);
      // crest
      g.fillStyle(0xc44a3a, 1);
      g.fillRect(x - 1, y - 12, 2, 4);
      g.fillRect(x - 3, y - 12, 6, 1);
      // spear
      g.lineStyle(1.5, 0xc8c8d0, 1);
      g.lineBetween(x + 4, y - 11, x + 4, y + 9);
      g.fillStyle(0xfff0e0, 1);
      g.fillTriangle(x + 4, y - 13, x + 2, y - 9, x + 6, y - 9);
    } else if (unit.quality === 3) {
      // Chevaliers — knight: helm + greatsword + cape
      // cape
      g.fillStyle(0x6a2030, 1);
      g.fillTriangle(x - 8, y + 9, x + 8, y + 9, x, y - 2);
      // body / armor
      g.fillStyle(color, 1);
      g.fillRect(x - 4, y - 3, 8, 9);
      g.lineStyle(1, 0x000000, 0.5);
      g.strokeRect(x - 4, y - 3, 8, 9);
      // helm (heaume)
      g.fillStyle(0xc8c8d0, 1);
      g.fillRect(x - 4, y - 11, 8, 8);
      g.fillStyle(0x000000, 1);
      g.fillRect(x - 3, y - 8, 6, 1.5);
      // greatsword crossing
      g.lineStyle(2.5, 0xfff0e0, 1);
      g.lineBetween(x - 9, y - 10, x + 9, y + 8);
      g.fillStyle(0xffd070, 1);
      g.fillCircle(x - 9, y - 10, 2);
    } else if (unit.quality === 4) {
      // Exo-Marines — sci-fi armored soldier with glowing visor + rifle
      g.fillStyle(color, 1);
      // chest plate
      g.fillRoundedRect(x - 5, y - 3, 10, 9, 2);
      // shoulder pads
      g.fillRoundedRect(x - 7, y - 3, 3, 4, 1);
      g.fillRoundedRect(x + 4, y - 3, 3, 4, 1);
      // helmet
      g.fillStyle(0x404a58, 1);
      g.fillRoundedRect(x - 4, y - 11, 8, 8, 2);
      // glowing visor band
      g.fillStyle(color, 1);
      g.fillRect(x - 3, y - 8, 6, 1.5);
      g.fillStyle(0xffffff, 0.8);
      g.fillRect(x - 3, y - 8, 6, 0.5);
      // rifle on side
      g.fillStyle(0x171c25, 1);
      g.fillRect(x - 11, y, 6, 2);
      g.fillStyle(color, 1);
      g.fillRect(x - 12, y + 0.5, 1.5, 1);
    } else {
      // Titans — exo-armor with plasma aura
      const pulse = 0.6 + Math.sin(this.elapsed * 2.5) * 0.4;
      // outer plasma aura
      g.fillStyle(color, 0.3 * pulse);
      g.fillCircle(x, y, 13);
      // exo body
      g.fillStyle(0xffffff, 1);
      g.fillRoundedRect(x - 6, y - 4, 12, 11, 3);
      g.fillStyle(color, 1);
      g.fillRoundedRect(x - 5, y - 3, 10, 9, 2);
      // inner energy core
      g.fillStyle(0xffffff, 1);
      g.fillCircle(x, y + 2, 2);
      // helmet halo
      g.fillStyle(0xffffff, 1);
      g.fillRoundedRect(x - 4, y - 11, 8, 7, 2);
      g.fillStyle(color, 1);
      g.fillRect(x - 3, y - 9, 6, 1.5);
      // shoulder spikes
      g.fillTriangle(x - 7, y - 3, x - 9, y, x - 7, y + 3);
      g.fillTriangle(x + 7, y - 3, x + 9, y, x + 7, y + 3);
    }
  }

  // -------------- RANGE by quality (Q1 Frondeurs → Q5 Railguns) --------------
  private drawRangeByQuality(unit: UnitEntity, color: number, colorSoft: number) {
    const x = unit.x;
    const y = unit.y;
    const g = this.graphics;
    void colorSoft;

    if (unit.quality === 1) {
      // FRONDEURS — slender, agile hunter mid-twirl
      const swing = Math.sin(this.elapsed * 3) * 2;
      // ─ legs (lean stance, one forward)
      g.fillStyle(0x4a3a22, 1);
      g.fillRect(x - 4, y + 6, 3, 8);
      g.fillRect(x + 1, y + 6, 3, 8);
      // ─ moccasins
      g.fillStyle(0x2a1a0c, 1);
      g.fillRect(x - 5, y + 13, 5, 2);
      g.fillRect(x, y + 13, 5, 2);
      // ─ slim torso (lighter tunic)
      g.fillStyle(color, 1);
      g.fillTriangle(x - 6, y + 7, x + 6, y + 7, x, y - 4);
      g.fillRoundedRect(x - 5, y - 4, 10, 11, 2);
      // ─ leather belt with pouch
      g.fillStyle(0x2a1a0c, 1);
      g.fillRect(x - 5, y + 4, 10, 2);
      g.fillStyle(0x6e3f1f, 1);
      g.fillRect(x - 1, y + 5, 3, 4);
      // ─ outstretched throwing arm
      g.fillStyle(color, 1);
      g.fillCircle(x - 6, y - 1, 2);
      // ─ extended arm (sling-side)
      g.fillStyle(color, 1);
      g.fillCircle(x + 4 + swing, y - 5, 2);
      g.lineStyle(2.5, 0xe8b890, 1);
      g.lineBetween(x + 4 + swing, y - 4, x + 8 + swing * 1.5, y - 9 + swing);
      // ─ head — small with hood
      g.fillStyle(0xe8b890, 1);
      g.fillCircle(x, y - 7, 3.5);
      // ─ pointed hood
      g.fillStyle(color, 1);
      g.fillTriangle(x - 4, y - 7, x + 4, y - 7, x - 2, y - 14);
      g.fillStyle(0x000000, 0.55);
      g.fillTriangle(x - 3, y - 8, x + 3, y - 8, x - 1, y - 13);
      // ─ keen eyes
      g.fillStyle(0x000000, 1);
      g.fillRect(x - 2, y - 7, 1.4, 1.2);
      g.fillRect(x + 1, y - 7, 1.4, 1.2);
      // ─ war stripe across one eye
      g.fillStyle(0x4a3018, 1);
      g.fillRect(x - 3, y - 8, 6, 0.7);
      // ─ SLING (long, twirling above head)
      const slingHandX = x + 8 + swing * 1.5;
      const slingHandY = y - 9 + swing;
      // sling cords (long arc)
      g.lineStyle(1, 0xb89270, 1);
      g.lineBetween(slingHandX, slingHandY, slingHandX + 4, slingHandY - 8);
      g.lineBetween(slingHandX, slingHandY, slingHandX + 9, slingHandY - 6);
      // pouch with stone
      g.fillStyle(0x6e4f2a, 1);
      g.fillEllipse(slingHandX + 7, slingHandY - 8, 5, 3);
      g.fillStyle(0x9b6f3a, 1);
      g.fillCircle(slingHandX + 7, slingHandY - 8, 1.6);
      // ─ quiver of stones on back
      g.fillStyle(0x6e4f2a, 1);
      g.fillRect(x - 8, y - 4, 3, 8);
      g.fillStyle(0x4a3018, 1);
      g.fillCircle(x - 6.5, y - 3, 1);
      g.fillCircle(x - 6.5, y, 1);
    } else if (unit.quality === 2) {
      // Archers — Greek-style longbow
      g.fillStyle(color, 1);
      g.fillCircle(x, y, 5);
      g.fillStyle(0xe8b890, 1);
      g.fillCircle(x, y - 6, 3);
      // bow
      g.lineStyle(2, 0x6e3f1f, 1);
      g.beginPath();
      g.arc(x - 5, y, 11, Math.PI * 0.55, Math.PI * 1.45, false);
      g.strokePath();
      g.lineStyle(0.8, 0xfff0e0, 0.7);
      g.lineBetween(x - 11, y - 9, x - 11, y + 9);
      // arrow
      g.lineStyle(1.5, 0xfff0e0, 1);
      g.lineBetween(x - 8, y, x + 8, y);
      g.fillStyle(color, 1);
      g.fillTriangle(x + 8, y - 2, x + 8, y + 2, x + 12, y);
    } else if (unit.quality === 3) {
      // Balistes — crossbow on a wood frame
      g.fillStyle(color, 1);
      g.fillRoundedRect(x - 5, y - 3, 10, 7, 1);
      // crossbow horizontal arms
      g.fillStyle(0x6e3f1f, 1);
      g.fillRect(x - 12, y - 1, 24, 2);
      // string + bolt
      g.lineStyle(0.8, 0xfff0e0, 0.8);
      g.lineBetween(x - 10, y, x + 10, y);
      g.fillStyle(0xc8c8d0, 1);
      g.fillRect(x, y - 0.5, 9, 1.2);
      g.fillTriangle(x + 9, y - 2, x + 9, y + 2, x + 13, y);
      // wooden cog
      g.fillStyle(0xffd070, 1);
      g.fillCircle(x + 4, y + 5, 2);
    } else if (unit.quality === 4) {
      // Canonniers — modern rifle
      g.fillStyle(color, 1);
      g.fillRoundedRect(x - 5, y - 4, 10, 9, 2);
      // helmet
      g.fillStyle(0x404a58, 1);
      g.fillRoundedRect(x - 4, y - 11, 8, 7, 2);
      // rifle long
      g.fillStyle(0x171c25, 1);
      g.fillRect(x - 14, y - 1, 18, 2.5);
      g.fillStyle(0x6e3f1f, 1);
      g.fillRect(x + 1, y + 1, 4, 2);
      // muzzle flash flicker
      const flicker = (Math.floor(this.elapsed * 8) % 4) === 0 ? 1 : 0.4;
      g.fillStyle(color, flicker);
      g.fillCircle(x - 14, y, 1.4);
    } else {
      // Railguns — energy rail with plasma ring
      const pulse = 0.5 + Math.sin(this.elapsed * 3) * 0.5;
      g.fillStyle(0xffffff, 1);
      g.fillRoundedRect(x - 5, y - 4, 10, 9, 2);
      g.fillStyle(color, 1);
      g.fillRoundedRect(x - 4, y - 3, 8, 7, 1);
      // energy rail
      g.fillStyle(color, 0.4);
      g.fillRect(x - 17, y - 1.5, 22, 3);
      g.fillStyle(0xffffff, 1);
      g.fillRect(x - 17, y - 0.5, 22, 1);
      // muzzle plasma
      g.fillStyle(color, pulse);
      g.fillCircle(x - 18, y, 3);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(x - 18, y, 1.5);
    }
  }

  // -------------- ARC by quality (Q1 Chamans → Q5 Singularity Spires) --------------
  private drawArcByQuality(unit: UnitEntity, color: number, colorSoft: number) {
    const x = unit.x;
    const y = unit.y;
    const g = this.graphics;

    if (unit.quality === 1) {
      // CHAMANS — floating hooded mystic with totem staff
      const float = Math.sin(this.elapsed * 1.4) * 1.8;
      const fy = y + float;

      // ─ NO LEGS — long flowing robe that floats above platform
      // Trailing wisps below robe
      g.fillStyle(color, 0.25);
      g.fillTriangle(x - 6, y + 12, x + 6, y + 12, x, y + 18);
      g.fillStyle(color, 0.4);
      g.fillTriangle(x - 4, y + 10, x + 4, y + 10, x, y + 14);

      // ─ ROBE (long pointed conical shape)
      g.fillStyle(color, 1);
      g.fillTriangle(x - 11, fy + 12, x + 11, fy + 12, x, fy - 8);
      // robe darker side (depth)
      g.fillStyle(0x000000, 0.45);
      g.fillTriangle(x + 1, fy + 12, x + 11, fy + 12, x + 4, fy - 5);
      // bottom edge ornament
      g.fillStyle(colorSoft, 0.7);
      g.fillRect(x - 10, fy + 10, 20, 1);
      // tribal sigil on robe
      g.fillStyle(colorSoft, 0.85);
      g.fillCircle(x, fy + 4, 2.2);
      g.lineStyle(0.8, color, 1);
      g.strokeCircle(x, fy + 4, 2.2);
      g.fillStyle(color, 1);
      g.fillRect(x - 0.4, fy + 1, 0.8, 6);
      g.fillRect(x - 3, fy + 4, 6, 0.8);

      // ─ Wide-sleeved arms (folded inside robe)
      g.fillStyle(color, 1);
      g.fillCircle(x - 6, fy + 2, 3);
      g.fillCircle(x + 6, fy + 2, 3);
      g.fillStyle(0x000000, 0.5);
      g.fillCircle(x - 5, fy + 3, 2);
      g.fillCircle(x + 5, fy + 3, 2);

      // ─ HOOD — deep, face hidden in shadow
      g.fillStyle(color, 1);
      g.fillTriangle(x - 7, fy - 4, x + 7, fy - 4, x, fy - 13);
      g.fillRoundedRect(x - 7, fy - 7, 14, 6, 3);
      // hood inner shadow
      g.fillStyle(0x000000, 0.92);
      g.fillTriangle(x - 5, fy - 4, x + 5, fy - 4, x, fy - 11);
      // glowing eyes inside hood
      g.fillStyle(colorSoft, 1);
      g.fillCircle(x - 2, fy - 6, 1.4);
      g.fillCircle(x + 2, fy - 6, 1.4);
      g.fillStyle(0xffffff, 0.9);
      g.fillCircle(x - 2, fy - 6, 0.7);
      g.fillCircle(x + 2, fy - 6, 0.7);

      // ─ TOTEM STAFF (held diagonally)
      const skullFloat = Math.sin(this.elapsed * 2 + 1) * 1.5;
      // staff
      g.lineStyle(2.5, 0x4a3018, 1);
      g.lineBetween(x + 9, fy + 10, x + 14, fy - 16);
      // bone bindings
      g.lineStyle(1, 0xe8c87b, 0.9);
      g.lineBetween(x + 10, fy - 4, x + 13, fy - 4);
      g.lineBetween(x + 11, fy + 2, x + 13.5, fy + 2);
      // feathers tied to staff
      g.fillStyle(0xc8553d, 0.9);
      g.fillTriangle(x + 11, fy - 7, x + 9, fy - 4, x + 11, fy - 4);
      g.fillStyle(0xe8c87b, 0.9);
      g.fillTriangle(x + 12, fy - 9, x + 10, fy - 6, x + 12, fy - 6);
      // mystic aura around skull
      g.fillStyle(colorSoft, 0.35);
      g.fillCircle(x + 14, fy - 18 + skullFloat, 7);
      g.fillStyle(color, 0.6);
      g.fillCircle(x + 14, fy - 18 + skullFloat, 5);
      // skull
      g.fillStyle(0xf1ead7, 1);
      g.fillCircle(x + 14, fy - 18 + skullFloat, 3.5);
      g.fillStyle(0xa89272, 0.6);
      g.fillRoundedRect(x + 11, fy - 16 + skullFloat, 6, 2, 1);
      // skull eyes (deep sockets)
      g.fillStyle(0x000000, 1);
      g.fillCircle(x + 12.7, fy - 18 + skullFloat, 1);
      g.fillCircle(x + 15.3, fy - 18 + skullFloat, 1);
      // teeth
      g.fillStyle(0x000000, 1);
      g.fillRect(x + 12.5, fy - 16 + skullFloat, 3, 0.8);

      // ─ orbiting mystical particles
      for (let i = 0; i < 3; i += 1) {
        const a = this.elapsed * 1.2 + (i * Math.PI * 2) / 3;
        const px = x + Math.cos(a) * 16;
        const py = fy - 4 + Math.sin(a) * 4;
        g.fillStyle(colorSoft, 0.85);
        g.fillCircle(px, py, 1.2);
      }
    } else if (unit.quality === 2) {
      // Alchimistes — alembic + bubbling potion
      g.fillStyle(color, 1);
      g.fillCircle(x, y, 5);
      g.fillStyle(0xe8b890, 1);
      g.fillCircle(x, y - 6, 3);
      // alembic flask
      g.fillStyle(0x6fb1ff, 0.8);
      g.fillRoundedRect(x + 4, y - 5, 6, 7, 2);
      g.lineStyle(1, 0xfff0e0, 0.7);
      g.strokeRoundedRect(x + 4, y - 5, 6, 7, 2);
      // bubbles
      const b = (Math.floor(this.elapsed * 3) % 3);
      g.fillStyle(0xffffff, 0.9);
      g.fillCircle(x + 7, y - 4 + b, 0.8);
      g.fillCircle(x + 6, y - 1 - b, 0.6);
      // neck of flask
      g.fillStyle(0x6e3f1f, 1);
      g.fillRect(x + 6, y - 8, 2, 3);
    } else if (unit.quality === 3) {
      // Tesla Mages — lightning coil
      const arc = Math.sin(this.elapsed * 6) * 2;
      // robed body
      g.fillStyle(color, 1);
      g.fillTriangle(x, y - 8, x - 8, y + 8, x + 8, y + 8);
      g.fillStyle(0x000000, 0.4);
      g.fillTriangle(x, y - 6, x - 4, y + 7, x + 4, y + 7);
      // tesla coil top
      g.fillStyle(0xc8c8d0, 1);
      g.fillCircle(x, y - 9, 3);
      g.fillStyle(color, 1);
      g.fillCircle(x, y - 9, 1.5);
      // animated lightning bolts
      g.lineStyle(1.5, 0xffffff, 1);
      g.beginPath();
      g.moveTo(x, y - 9);
      g.lineTo(x + 4, y - 14 + arc);
      g.lineTo(x + 1, y - 13);
      g.lineTo(x + 6, y - 18);
      g.strokePath();
      g.lineStyle(1.5, color, 0.8);
      g.beginPath();
      g.moveTo(x, y - 9);
      g.lineTo(x - 5, y - 13 - arc);
      g.lineTo(x - 2, y - 14);
      g.lineTo(x - 7, y - 17);
      g.strokePath();
    } else if (unit.quality === 4) {
      // Ion Cores — spinning energy ring
      const angle = this.elapsed * 2;
      // outer energy ring (rotating)
      g.lineStyle(2, color, 0.8);
      for (let i = 0; i < 8; i += 1) {
        const a = angle + (i * Math.PI) / 4;
        const x0 = x + Math.cos(a) * 9;
        const y0 = y + Math.sin(a) * 5;
        const x1 = x + Math.cos(a + 0.4) * 9;
        const y1 = y + Math.sin(a + 0.4) * 5;
        g.lineBetween(x0, y0, x1, y1);
      }
      // core sphere
      g.fillStyle(0xffffff, 1);
      g.fillCircle(x, y, 5);
      g.fillStyle(color, 1);
      g.fillCircle(x, y, 4);
      g.fillStyle(0xffffff, 0.95);
      g.fillCircle(x - 1, y - 1, 1.6);
      // electron dots
      const e = this.elapsed * 4;
      g.fillStyle(colorSoft, 1);
      g.fillCircle(x + Math.cos(e) * 11, y + Math.sin(e) * 6, 1.4);
      g.fillCircle(x + Math.cos(e + Math.PI) * 11, y + Math.sin(e + Math.PI) * 6, 1.4);
    } else {
      // Singularity Spires — black hole with bright accretion disk
      const pulse = 0.7 + Math.sin(this.elapsed * 2) * 0.3;
      // accretion disk (rotated ellipse halo)
      g.fillStyle(color, 0.18 * pulse);
      g.fillEllipse(x, y, 28, 8);
      g.fillStyle(0xffffff, 0.8);
      g.fillEllipse(x, y, 22, 5);
      g.fillStyle(color, 1);
      g.fillEllipse(x, y, 18, 3);
      // black hole core
      g.fillStyle(0x000000, 1);
      g.fillCircle(x, y, 5);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(x, y, 1.4);
      // photon ring
      g.lineStyle(1, 0xffffff, 0.8);
      g.strokeCircle(x, y, 6);
    }
  }

  private drawEnemy(enemy: EnemyEntity, era = 0) {
    (window as any).__drawEnemyCount = ((window as any).__drawEnemyCount ?? 0) + 1;
    (window as any).__lastEnemy = { key: enemy.key, x: enemy.x, y: enemy.y, era };
    const color = Phaser.Display.Color.HexStringToColor(enemy.color).color;
    const core = Phaser.Display.Color.HexStringToColor(enemy.coreColor).color;

    // Strong dark backdrop disc — guarantees the enemy is always visible
    // regardless of the era's path/tile colors. Without this, warm-tone enemies
    // (raider, rider, siege) blended into the bronze sandstone path.
    this.graphics.fillStyle(0x000000, 0.7);
    this.graphics.fillCircle(enemy.x, enemy.y, enemy.radius + 4);

    // Bright outer aura (using core color for max contrast)
    this.graphics.fillStyle(core, 0.45);
    this.graphics.fillCircle(enemy.x, enemy.y, enemy.radius + 2);

    // Shadow on the ground
    this.graphics.fillStyle(0x000000, 0.5);
    this.graphics.fillEllipse(enemy.x, enemy.y + enemy.radius + 2, enemy.radius * 1.6, 4);

    if (enemy.key === "raider") {
      // Hooded warrior silhouette : body + hood + weapon hint
      const r = enemy.radius;
      // body (rounded rectangle leaning forward)
      this.graphics.fillStyle(color, 1);
      this.graphics.fillRoundedRect(enemy.x - r * 0.7, enemy.y - r * 0.3, r * 1.4, r * 1.2, 3);
      // dark inner shadow
      this.graphics.fillStyle(0x000000, 0.35);
      this.graphics.fillRoundedRect(enemy.x - r * 0.5, enemy.y, r * 1, r * 0.7, 2);
      // hooded head (triangle peak)
      this.graphics.fillStyle(color, 1);
      this.graphics.fillTriangle(enemy.x, enemy.y - r - 2, enemy.x - r * 0.55, enemy.y - r * 0.3, enemy.x + r * 0.55, enemy.y - r * 0.3);
      // glowing eyes inside hood
      this.graphics.fillStyle(0x000000, 0.7);
      this.graphics.fillRect(enemy.x - r * 0.4, enemy.y - r * 0.6, r * 0.8, r * 0.3);
      this.graphics.fillStyle(core, 1);
      this.graphics.fillCircle(enemy.x - r * 0.22, enemy.y - r * 0.45, 1.4);
      this.graphics.fillCircle(enemy.x + r * 0.22, enemy.y - r * 0.45, 1.4);
      // outline for max contrast
      this.graphics.lineStyle(1.5, 0xffffff, 0.95);
      this.graphics.strokeRoundedRect(enemy.x - r * 0.7, enemy.y - r * 0.3, r * 1.4, r * 1.2, 3);
      this.graphics.beginPath();
      this.graphics.moveTo(enemy.x - r * 0.55, enemy.y - r * 0.3);
      this.graphics.lineTo(enemy.x, enemy.y - r - 2);
      this.graphics.lineTo(enemy.x + r * 0.55, enemy.y - r * 0.3);
      this.graphics.strokePath();
      // Era hat: tribal point → bronze helm → medieval helm → industrial helmet → cyber visor → halo
      this.drawRaiderHeadgear(enemy.x, enemy.y, enemy.radius, era, color, core);
      this.graphics.fillStyle(core, 1);
      this.graphics.fillCircle(enemy.x - 3, enemy.y - 3, 1.6);
      this.graphics.fillCircle(enemy.x + 3, enemy.y - 3, 1.6);
    } else if (enemy.key === "rider") {
      // Galloping horse silhouette : body ellipse + neck + head + legs
      const r = enemy.radius;
      // body
      this.graphics.fillStyle(color, 1);
      this.graphics.fillEllipse(enemy.x, enemy.y, r * 2.4, r * 1.2);
      this.graphics.fillStyle(0x000000, 0.3);
      this.graphics.fillEllipse(enemy.x, enemy.y + 2, r * 2.0, r * 0.7);
      // legs (4)
      this.graphics.fillStyle(color, 1);
      this.graphics.fillRect(enemy.x - r * 0.7, enemy.y + r * 0.3, 2, r * 0.6);
      this.graphics.fillRect(enemy.x - r * 0.2, enemy.y + r * 0.3, 2, r * 0.6);
      this.graphics.fillRect(enemy.x + r * 0.3, enemy.y + r * 0.3, 2, r * 0.6);
      this.graphics.fillRect(enemy.x + r * 0.7, enemy.y + r * 0.3, 2, r * 0.6);
      // neck + head (front)
      this.graphics.fillTriangle(enemy.x + r * 0.8, enemy.y - r * 0.3, enemy.x + r * 1.3, enemy.y - r * 0.6, enemy.x + r * 1.0, enemy.y);
      this.graphics.fillRect(enemy.x + r * 1.1, enemy.y - r * 0.7, r * 0.45, r * 0.5);
      // eye + nostril
      this.graphics.fillStyle(0x000000, 0.8);
      this.graphics.fillCircle(enemy.x + r * 1.3, enemy.y - r * 0.5, 0.9);
      // mane (back of neck)
      this.graphics.fillStyle(core, 0.8);
      this.graphics.fillRect(enemy.x + r * 0.5, enemy.y - r * 0.5, r * 0.5, 2);
      // outline
      this.graphics.lineStyle(1.5, 0xffffff, 0.9);
      this.graphics.strokeEllipse(enemy.x, enemy.y, r * 2.4, r * 1.2);
      this.drawRiderBanner(enemy.x, enemy.y, enemy.radius, era, color, core);
    } else if (enemy.key === "siege") {
      // Catapult / siege engine : wheels + frame + projectile
      const r = enemy.radius;
      // body frame
      this.graphics.fillStyle(color, 1);
      this.graphics.fillRoundedRect(enemy.x - r, enemy.y - r * 0.5, r * 2, r * 0.9, 3);
      this.graphics.fillStyle(0x000000, 0.35);
      this.graphics.fillRect(enemy.x - r * 0.85, enemy.y - r * 0.3, r * 1.7, r * 0.5);
      // wheels
      this.graphics.fillStyle(0x2a1a08, 1);
      this.graphics.fillCircle(enemy.x - r * 0.65, enemy.y + r * 0.5, r * 0.35);
      this.graphics.fillCircle(enemy.x + r * 0.65, enemy.y + r * 0.5, r * 0.35);
      this.graphics.fillStyle(core, 0.85);
      this.graphics.fillCircle(enemy.x - r * 0.65, enemy.y + r * 0.5, r * 0.18);
      this.graphics.fillCircle(enemy.x + r * 0.65, enemy.y + r * 0.5, r * 0.18);
      // catapult arm + projectile
      this.graphics.fillStyle(0x6e3f1f, 1);
      this.graphics.fillRect(enemy.x - 1.5, enemy.y - r * 0.95, 3, r * 0.5);
      this.graphics.fillStyle(core, 1);
      this.graphics.fillCircle(enemy.x, enemy.y - r * 1.0, 4);
      // outline
      this.graphics.lineStyle(1.5, 0xffffff, 0.9);
      this.graphics.strokeRoundedRect(enemy.x - r, enemy.y - r * 0.5, r * 2, r * 0.9, 3);
    } else if (enemy.key === "walker") {
      // Mech walker : armored body + 4 legs + scanning eye
      const r = enemy.radius;
      // 4 legs
      this.graphics.fillStyle(0x000000, 0.85);
      this.graphics.fillRect(enemy.x - r * 0.85, enemy.y + r * 0.2, 3, r * 0.7);
      this.graphics.fillRect(enemy.x - r * 0.3, enemy.y + r * 0.2, 3, r * 0.7);
      this.graphics.fillRect(enemy.x + r * 0.2, enemy.y + r * 0.2, 3, r * 0.7);
      this.graphics.fillRect(enemy.x + r * 0.75, enemy.y + r * 0.2, 3, r * 0.7);
      // body (hex-shaped)
      this.graphics.fillStyle(color, 1);
      this.graphics.fillRoundedRect(enemy.x - r * 0.95, enemy.y - r * 0.55, r * 1.9, r * 0.95, 4);
      this.graphics.fillStyle(0x000000, 0.4);
      this.graphics.fillRect(enemy.x - r * 0.85, enemy.y - r * 0.35, r * 1.7, r * 0.55);
      // armor plates on top
      this.graphics.fillStyle(color, 1);
      this.graphics.fillRect(enemy.x - r * 0.4, enemy.y - r * 0.85, r * 0.8, r * 0.35);
      // central scanning eye
      this.graphics.fillStyle(0x000000, 1);
      this.graphics.fillRect(enemy.x - r * 0.55, enemy.y - r * 0.15, r * 1.1, r * 0.3);
      const scanX = Math.sin(this.elapsed * 3) * r * 0.35;
      this.graphics.fillStyle(core, 1);
      this.graphics.fillCircle(enemy.x + scanX, enemy.y, 2.5);
      this.graphics.fillStyle(0xffffff, 1);
      this.graphics.fillCircle(enemy.x + scanX, enemy.y, 1);
      // outline
      this.graphics.lineStyle(1.5, 0xffffff, 0.95);
      this.graphics.strokeRoundedRect(enemy.x - r * 0.95, enemy.y - r * 0.55, r * 1.9, r * 0.95, 4);
    } else {
      // Void Ark : eldritch eye with pulsing tentacles
      const r = enemy.radius;
      const pulse = 0.7 + Math.sin(this.elapsed * 2.5) * 0.3;
      // outer pulsating aura
      this.graphics.fillStyle(color, 0.25 * pulse);
      this.graphics.fillCircle(enemy.x, enemy.y, r + 10);
      // tentacles (8 around)
      const tentacles = 8;
      for (let i = 0; i < tentacles; i += 1) {
        const angle = (i / tentacles) * Math.PI * 2 + this.elapsed * 0.3;
        const len = r + 6 + Math.sin(this.elapsed * 3 + i) * 3;
        const x0 = enemy.x + Math.cos(angle) * (r * 0.9);
        const y0 = enemy.y + Math.sin(angle) * (r * 0.9);
        const x1 = enemy.x + Math.cos(angle) * len;
        const y1 = enemy.y + Math.sin(angle) * len;
        this.graphics.lineStyle(2, color, 0.85);
        this.graphics.lineBetween(x0, y0, x1, y1);
      }
      // body (eye shape)
      this.graphics.fillStyle(color, 1);
      this.graphics.fillEllipse(enemy.x, enemy.y, r * 2.1, r * 1.25);
      this.graphics.lineStyle(1.5, 0xffffff, 0.9);
      this.graphics.strokeEllipse(enemy.x, enemy.y, r * 2.1, r * 1.25);
      // iris
      this.graphics.fillStyle(0x0a0510, 1);
      this.graphics.fillCircle(enemy.x, enemy.y, r * 0.55);
      // pupil with white reflection
      this.graphics.fillStyle(core, 1);
      this.graphics.fillCircle(enemy.x, enemy.y, r * 0.32);
      this.graphics.fillStyle(0xffffff, 1);
      this.graphics.fillCircle(enemy.x - r * 0.12, enemy.y - r * 0.12, r * 0.12);
    }

    // Slow tint
    if (enemy.slowFactorCurrent < 1) {
      this.graphics.fillStyle(0x5acdd6, 0.22);
      this.graphics.fillCircle(enemy.x, enemy.y, enemy.radius + 2);
    }

    // HP bar
    const ratio = Math.max(0, enemy.hp / enemy.maxHp);
    const w = enemy.radius * 2.4;
    const h = 4;
    const x = enemy.x - w / 2;
    const y = enemy.y - enemy.radius - 9;
    this.graphics.fillStyle(0x0d0b1a, 0.92);
    this.graphics.fillRoundedRect(x - 1, y - 1, w + 2, h + 2, 2);
    const hpColor = ratio > 0.5 ? 0x6dd66c : ratio > 0.25 ? 0xffd24a : 0xff5a72;
    this.graphics.fillStyle(hpColor, 1);
    this.graphics.fillRoundedRect(x, y, w * ratio, h, 2);
  }

  // ----- Era-specific enemy ornaments -----
  private drawRaiderHeadgear(ex: number, ey: number, r: number, era: number, color: number, core: number) {
    const g = this.graphics;
    if (era === 0) {
      // Tribal hood / spike
      g.fillStyle(color, 1);
      g.fillTriangle(ex, ey - r - 4, ex - 5, ey - 2, ex + 5, ey - 2);
      // small feather
      g.fillStyle(0xc44a3a, 1);
      g.fillRect(ex + 4, ey - r - 2, 1, 4);
    } else if (era === 1) {
      // Bronze helm with horns
      g.fillStyle(0xc89b4a, 1);
      g.fillRoundedRect(ex - 5, ey - r - 2, 10, 4, 1);
      g.fillTriangle(ex - 6, ey - r - 4, ex - 5, ey - r - 1, ex - 4, ey - r - 4);
      g.fillTriangle(ex + 6, ey - r - 4, ex + 5, ey - r - 1, ex + 4, ey - r - 4);
    } else if (era === 2) {
      // Medieval helm with visor + crest
      g.fillStyle(0xc8c8d0, 1);
      g.fillRoundedRect(ex - 5, ey - r - 4, 10, 8, 2);
      g.fillStyle(0x000000, 1);
      g.fillRect(ex - 4, ey - r - 1, 8, 1.5);
      g.fillStyle(0xc44a3a, 1);
      g.fillRect(ex - 1, ey - r - 6, 2, 3);
    } else if (era === 3) {
      // Industrial helmet with goggles
      g.fillStyle(0x404a58, 1);
      g.fillRoundedRect(ex - 5, ey - r - 4, 10, 7, 2);
      g.fillStyle(core, 1);
      g.fillCircle(ex - 2.5, ey - r - 1, 1.4);
      g.fillCircle(ex + 2.5, ey - r - 1, 1.4);
    } else if (era === 4) {
      // Cyberpunk visor band
      g.fillStyle(0x171c25, 1);
      g.fillRoundedRect(ex - 6, ey - r - 4, 12, 6, 2);
      g.fillStyle(color, 1);
      g.fillRect(ex - 5, ey - r - 2, 10, 1.5);
      g.fillStyle(0xffffff, 0.9);
      g.fillRect(ex - 5, ey - r - 1.5, 10, 0.5);
    } else {
      // Singularity halo
      const pulse = 0.6 + Math.sin(this.elapsed * 3) * 0.4;
      g.lineStyle(1.5, 0xffffff, pulse);
      g.strokeCircle(ex, ey - r - 4, 4);
      g.fillStyle(color, pulse * 0.6);
      g.fillCircle(ex, ey - r - 4, 4);
    }
  }

  private drawRiderBanner(ex: number, ey: number, r: number, era: number, color: number, core: number) {
    const g = this.graphics;
    void core;
    const bx = ex - r;
    const by = ey - r * 1.2;
    if (era === 0) {
      // Feather plume
      g.fillStyle(0xc44a3a, 1);
      g.fillTriangle(bx, by, bx - 2, by - 6, bx + 2, by - 6);
    } else if (era === 1) {
      // Bronze pennant
      g.fillStyle(0x6e3f1f, 1);
      g.fillRect(bx, by - 7, 1, 8);
      g.fillStyle(0xffb547, 1);
      g.fillTriangle(bx + 1, by - 7, bx + 6, by - 5, bx + 1, by - 3);
    } else if (era === 2) {
      // Medieval banner
      g.fillStyle(0x2a1a10, 1);
      g.fillRect(bx, by - 9, 1, 10);
      g.fillStyle(0xc44a3a, 1);
      g.fillRect(bx + 1, by - 9, 5, 6);
      g.fillStyle(0xffd070, 1);
      g.fillRect(bx + 3, by - 7, 1, 2);
    } else if (era === 3) {
      // Antenna with red light
      g.fillStyle(0x707078, 1);
      g.fillRect(bx, by - 9, 1, 10);
      g.fillStyle(0xff5a72, 1);
      g.fillCircle(bx + 0.5, by - 10, 1.2);
    } else if (era === 4) {
      // Drone hovering above
      const float = Math.sin(this.elapsed * 4) * 1.5;
      g.fillStyle(0x171c25, 1);
      g.fillRoundedRect(bx - 3, by - 10 + float, 7, 3, 1);
      g.fillStyle(color, 1);
      g.fillCircle(bx, by - 9 + float, 0.8);
      g.fillCircle(bx + 4, by - 9 + float, 0.8);
    } else {
      // Holographic ring
      const pulse = 0.5 + Math.sin(this.elapsed * 2.5) * 0.5;
      g.lineStyle(1.2, 0xffffff, pulse);
      g.strokeCircle(bx + 1, by - 6, 4);
    }
  }
}
