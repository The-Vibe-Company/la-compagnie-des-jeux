import Phaser from "phaser";
import { GameScene } from "./scenes/GameScene";
import {
  TowerDefenseSimulation,
  getBaseUnitBlueprint,
  researchCatalog,
} from "./simulation/towerDefenseSimulation";
import type { EnemyTypeId, ResearchDefinition, ResearchId, UnitFamilyId } from "./simulation/types";

const simulation = new TowerDefenseSimulation();
let intermissionOpen = true;
let wasIntermission = simulation.canResearchNow();
// Expose for debugging in dev
(window as any).__sim = simulation;

const hud = {
  year: document.getElementById("yearValue") as HTMLSpanElement,
  sealYear: document.getElementById("sealYear") as HTMLSpanElement | null,
  sealAge: document.getElementById("sealAge") as HTMLSpanElement | null,
  age: document.getElementById("ageValue") as HTMLSpanElement,
  wave: document.getElementById("waveValue") as HTMLSpanElement,
  lives: document.getElementById("livesValue") as HTMLSpanElement,
  credits: document.getElementById("creditsValue") as HTMLSpanElement,
  enemies: document.getElementById("enemiesValue") as HTMLSpanElement | null,
  score: document.getElementById("scoreValue") as HTMLSpanElement | null,
  message: document.getElementById("messageBox") as HTMLParagraphElement,
  unitButtons: document.getElementById("unitButtons") as HTMLDivElement,
  unitName: document.getElementById("selectedUnitName") as HTMLHeadingElement,
  unitMeta: document.getElementById("selectedUnitMeta") as HTMLParagraphElement,
  unitStats: document.getElementById("selectedUnitStats") as HTMLParagraphElement,
  upgradeButton: document.getElementById("upgradeButton") as HTMLButtonElement,
  sellButton: document.getElementById("sellButton") as HTMLButtonElement,
  mergeButton: document.getElementById("mergeButton") as HTMLButtonElement,
  preview: document.getElementById("wavePreview") as HTMLDivElement,
  timelineFill: document.getElementById("timelineFill") as HTMLDivElement,
  councilCredits: document.getElementById("councilCredits") as HTMLElement | null,
  overlay: document.getElementById("intermissionOverlay") as HTMLElement,
  overlaySummary: document.getElementById("intermissionSummary") as HTMLDivElement,
  overlayMetrics: document.getElementById("intermissionMetrics") as HTMLDivElement,
  overlayResearch: document.getElementById("intermissionResearchList") as HTMLDivElement,
  overlayUnits: document.getElementById("intermissionUnitList") as HTMLDivElement,
  overlayHint: document.getElementById("intermissionHint") as HTMLDivElement | null,
  overlayCycle: document.getElementById("intermissionCycle") as HTMLSpanElement,
  researchState: document.getElementById("researchState") as HTMLSpanElement,
};

const startWaveButton = document.getElementById("startWaveButton") as HTMLButtonElement;
const pauseButton = document.getElementById("pauseButton") as HTMLButtonElement;
const intermissionOpenButton = document.getElementById("intermissionOpenButton") as HTMLButtonElement;
const intermissionCloseButton = document.getElementById("intermissionCloseButton") as HTMLButtonElement;
const intermissionOpenMapButton = document.getElementById("intermissionOpenMapButton") as HTMLButtonElement;
const intermissionStartButton = document.getElementById("intermissionStartButton") as HTMLButtonElement;

const enemyLabels: Record<EnemyTypeId, string> = {
  raider: "Raiders",
  rider: "Cavaliers",
  siege: "Trébuchets",
  walker: "Walkers",
  void: "Arches du Vide",
};

const enemyIcons: Record<EnemyTypeId, string> = {
  raider: "game-icons:axe-sword",
  rider: "game-icons:cavalry",
  siege: "game-icons:catapult",
  walker: "game-icons:mech-mask",
  void: "game-icons:alien-stare",
};

const familyIcons: Record<UnitFamilyId, string> = {
  war: "game-icons:battle-axe",
  range: "game-icons:high-shot",
  arc: "game-icons:crystal-ball",
};

function iconTag(icon: string, cls = "") {
  return `<iconify-icon icon="${icon}"${cls ? ` class="${cls}"` : ""}></iconify-icon>`;
}


const researchImpact: Record<ResearchId, string> = {
  hunters: "Ouvre la lignee distance.",
  mystics: "Ouvre la lignee savoir.",
  bronze: "Fusion qualite 2.",
  feudal: "Fusion qualite 3.",
  powder: "Fusion qualite 4.",
  quantum: "Fusion qualite 5.",
  singularity: "Pic de puissance final.",
};

function formatYear(year: number) {
  return year > 0 ? `+${year}` : String(year);
}

type StatTone = "or" | "dmg" | "range" | "count" | "resell" | "default";
interface StatChip { icon: string; value: string | number; tone?: StatTone; title?: string; }

const statIcons = {
  or: "game-icons:two-coins",
  dmg: "game-icons:lightning-bow",
  range: "game-icons:archery-target",
  count: "game-icons:rank-3",
  resell: "game-icons:price-tag",
  level: "game-icons:upgrade",
  quality: "game-icons:diamonds",
};

const statTitles: Record<StatTone, string> = {
  or: "Coût en or",
  dmg: "Dégâts par tir",
  range: "Portée",
  count: "Unités déployées",
  resell: "Valeur de revente",
  default: "",
};

function statChip(chip: StatChip): string {
  const tone = chip.tone ?? "default";
  const title = chip.title ?? statTitles[tone] ?? "";
  return `<span class="stat-pill stat-pill-${tone}"${title ? ` title="${title}"` : ""}><iconify-icon icon="${chip.icon}"></iconify-icon><span>${chip.value}</span></span>`;
}

function statRow(chips: StatChip[]): string {
  return `<span class="stats-inline">${chips.map(statChip).join("")}</span>`;
}

// Backward-compat: legacy callers pass an array of StatChip directly.
function pillMarkup(items: StatChip[]): string {
  return statRow(items);
}

// Avoid rewriting innerHTML if nothing actually changed — preserves the
// already-rendered iconify-icon SVGs and prevents flicker.
const lastHtmlCache = new WeakMap<HTMLElement, string>();
function setHtml(el: HTMLElement | null, html: string) {
  if (!el) return;
  const cached = lastHtmlCache.get(el);
  if (cached === html) return;
  el.innerHTML = html;
  lastHtmlCache.set(el, html);
}

function setText(el: HTMLElement | null, text: string) {
  if (!el) return;
  if (el.textContent !== text) el.textContent = text;
}

function familyLabel(family: UnitFamilyId) {
  if (family === "war") return "Lignee Guerre";
  if (family === "range") return "Lignee Distance";
  return "Lignee Savoir";
}

function getEraIndex(year: number) {
  if (year <= -2500) return 0;
  if (year <= -500) return 1;
  if (year <= 1400) return 2;
  if (year <= 2200) return 3;
  if (year < 5000) return 4;
  return 5;
}

function getThreatRating(snapshot: ReturnType<typeof simulation.getSnapshot>) {
  return snapshot.wavePreview.reduce((total, entry) => {
    const weight = entry.type === "void" ? 5 : entry.type === "walker" ? 4 : entry.type === "siege" ? 3 : entry.type === "rider" ? 2 : 1;
    return total + entry.count * weight;
  }, 0);
}

function getThreatLabel(snapshot: ReturnType<typeof simulation.getSnapshot>) {
  const rating = getThreatRating(snapshot);
  if (rating < 16) return "Raid tribal";
  if (rating < 32) return "Pression soutenue";
  if (rating < 54) return "Rupture probable";
  return "Extinction possible";
}

function getVisibleResearch(snapshot: ReturnType<typeof simulation.getSnapshot>) {
  const availableResearch = simulation.getAvailableResearch();
  const visibleResearch = researchCatalog.filter(
    (research) => snapshot.ownedResearch.includes(research.key) || availableResearch.some((entry) => entry.key === research.key),
  );

  return { visibleResearch, availableResearch };
}

function describeResearchState(research: ResearchDefinition, snapshot: ReturnType<typeof simulation.getSnapshot>, availableResearch: ResearchDefinition[]) {
  const owned = snapshot.ownedResearch.includes(research.key);
  const available = availableResearch.some((entry) => entry.key === research.key);
  const affordable = snapshot.credits >= research.cost;
  const waveLocked = (research.requiredWave ?? 0) > snapshot.wave;
  const prereqs = (research.requires ?? []).filter((r) => !snapshot.ownedResearch.includes(r));

  if (owned) return "Acquise";
  if (waveLocked) return `Vague ${research.requiredWave} req.`;
  if (prereqs.length > 0) return "Prérequis";
  if (!available) return "Verrouillée";
  if (!simulation.canResearchNow()) return "En combat";
  if (!affordable) return "Manque or";
  return "Acheter";
}

const ALL_FAMILIES: UnitFamilyId[] = ["war", "range", "arc"];

const familyLockReason: Record<UnitFamilyId, string> = {
  war: "",
  range: "Recherche \"Chasse Organisée\" requise.",
  arc: "Recherche \"Rites Mystiques\" requise.",
};

// Stable cache of unit-buttons per family — created once, then updated in place
// to avoid the iconify-icon flicker that comes with rebuilding innerHTML.
const unitButtonCache = new Map<UnitFamilyId, HTMLButtonElement>();

function buildUnitButton(family: UnitFamilyId): HTMLButtonElement {
  const button = document.createElement("button");
  button.className = "unit-button";
  button.dataset.family = family;
  button.innerHTML = `
    ${iconTag(familyIcons[family], "unit-emoji")}
    <span class="unit-body">
      <strong class="unit-name"></strong>
      <span class="unit-tag"></span>
      <span class="unit-stat-row"></span>
    </span>
    <iconify-icon class="unit-lock" icon="game-icons:padlock"></iconify-icon>
  `;
  button.addEventListener("click", () => {
    if (button.classList.contains("locked")) return;
    simulation.selectFamily(family);
    renderHud();
  });
  return button;
}

function renderUnitButtons() {
  const snapshot = simulation.getSnapshot();
  const available = new Set(snapshot.availableFamilies);

  // Ensure all 3 family buttons are present in fixed order
  const present = Array.from(hud.unitButtons.children) as HTMLButtonElement[];
  const presentFamilies = present.map((el) => el.dataset.family as UnitFamilyId);
  if (presentFamilies.join(",") !== ALL_FAMILIES.join(",")) {
    hud.unitButtons.innerHTML = "";
    ALL_FAMILIES.forEach((family) => {
      let btn = unitButtonCache.get(family);
      if (!btn) {
        btn = buildUnitButton(family);
        unitButtonCache.set(family, btn);
      }
      hud.unitButtons.appendChild(btn);
    });
  }

  ALL_FAMILIES.forEach((family) => {
    const btn = unitButtonCache.get(family);
    if (!btn) return;
    const isUnlocked = available.has(family);
    // Direct purchase always yields Q1 — higher tiers come from fusion.
    const base = getBaseUnitBlueprint(family, 1);
    const count = snapshot.units.filter((unit) => unit.family === family).length;
    const isActive = isUnlocked && snapshot.selectedFamily === family;

    btn.classList.toggle("active", isActive);
    btn.classList.toggle("locked", !isUnlocked);
    btn.disabled = !isUnlocked || (!isActive && snapshot.credits < base.cost);

    if (!isUnlocked) {
      btn.setAttribute("title", familyLockReason[family]);
    } else {
      btn.removeAttribute("title");
    }

    const nameEl = btn.querySelector(".unit-name") as HTMLElement | null;
    const tagEl = btn.querySelector(".unit-tag") as HTMLElement | null;
    if (nameEl) {
      const displayedName = isUnlocked ? base.name : familyLabel(family);
      if (nameEl.textContent !== displayedName) nameEl.textContent = displayedName;
    }
    if (tagEl) {
      const tagText = isUnlocked ? familyLabel(family) : "Verrouillée";
      if (tagEl.textContent !== tagText) tagEl.textContent = tagText;
    }

    const statsEl = btn.querySelector(".unit-stat-row") as HTMLElement | null;
    if (statsEl) {
      const html = isUnlocked
        ? [
            statChip({ icon: statIcons.or, value: base.cost, tone: "or" }),
            statChip({ icon: statIcons.range, value: Math.round(base.range), tone: "range" }),
            statChip({ icon: statIcons.count, value: count, tone: "count" }),
          ].join("")
        : "";
      if (statsEl.innerHTML !== html) statsEl.innerHTML = html;
    }
  });
}

function setBtnLabel(btn: HTMLButtonElement, icon: string, label: string, tooltip = "") {
  // Update without tearing down children (iconify-icon SVG load is async; rebuilding flickers).
  let iconEl = btn.querySelector("iconify-icon");
  let labelEl = btn.querySelector(".btn-label");
  if (!iconEl || !labelEl) {
    btn.innerHTML = `<iconify-icon icon="${icon}"></iconify-icon><span class="btn-label">${label}</span>`;
  } else {
    if (iconEl.getAttribute("icon") !== icon) iconEl.setAttribute("icon", icon);
    if (labelEl.textContent !== label) labelEl.textContent = label;
  }
  if (tooltip) {
    if (btn.getAttribute("title") !== tooltip) btn.setAttribute("title", tooltip);
  } else if (btn.hasAttribute("title")) {
    btn.removeAttribute("title");
  }
}

function describeMergeBlock(): string {
  const snapshot = simulation.getSnapshot();
  const unit = simulation.getSelectedPlacedUnit();
  if (!unit) return "Sélectionne une unité posée pour la fusionner.";
  if (unit.quality >= snapshot.maxMergeQuality) {
    return `Fusion verrouillée à l'âge actuel — recherche supérieure requise pour passer en qualité ${unit.quality + 1}.`;
  }
  if (unit.level < unit.maxLevel) {
    return `Améliore d'abord l'unité jusqu'au niveau ${unit.maxLevel} (actuel : ${unit.level}).`;
  }
  const sameTypeMax = snapshot.units.some(
    (u) => u.id !== unit.id && u.family === unit.family && u.quality === unit.quality && u.level === u.maxLevel,
  );
  if (!sameTypeMax) {
    return `Il faut une seconde unité ${unit.name} au niveau max pour fusionner.`;
  }
  return "";
}

function describeUpgradeBlock(): string {
  const snapshot = simulation.getSnapshot();
  const unit = simulation.getSelectedPlacedUnit();
  if (!unit) return "Sélectionne une unité posée pour l'améliorer.";
  const cost = simulation.getUpgradeCost(unit);
  if (cost === null) return `Niveau maximum atteint (${unit.maxLevel}). Fusionne pour passer en qualité supérieure.`;
  if (snapshot.credits < cost) return `Il manque ${cost - snapshot.credits} or pour cette amélioration.`;
  return "";
}

function renderSelectionPanel() {
  const selected = simulation.getSelectedPlacedUnit();
  const snapshot = simulation.getSnapshot();
  const deselectBtn = document.getElementById("deselectButton") as HTMLButtonElement | null;

  if (!selected) {
    const base = getBaseUnitBlueprint(snapshot.selectedFamily, 1);
    setText(hud.unitName, "Aucune unité sélectionnée");
    setText(hud.unitMeta, "Clique une défense pour voir ses actions.");
    setHtml(hud.unitStats, pillMarkup([
      { icon: statIcons.or, value: `${base.cost}`, tone: "or" },
      { icon: statIcons.dmg, value: `${base.damage}`, tone: "dmg" },
      { icon: statIcons.range, value: `${Math.round(base.range)}`, tone: "range" },
    ]));
    hud.upgradeButton.disabled = true;
    hud.sellButton.disabled = true;
    hud.mergeButton.disabled = true;
    if (deselectBtn) deselectBtn.disabled = true;
    setBtnLabel(hud.upgradeButton, "game-icons:upgrade", "Améliorer", "Sélectionne une unité posée pour l'améliorer.");
    setBtnLabel(hud.sellButton, "game-icons:price-tag", "Vendre", "Sélectionne une unité posée pour la vendre.");
    setBtnLabel(hud.mergeButton, "game-icons:atom-core", "Fusionner", "Sélectionne une unité posée pour la fusionner.");
    if (deselectBtn) setBtnLabel(deselectBtn, "game-icons:cancel", "Désélect.", "Aucune unité sélectionnée.");
    return;
  }

  const upgradeCost = simulation.getUpgradeCost(selected);
  setText(hud.unitName, `${selected.name} · niv. ${selected.level}`);
  setText(hud.unitMeta, `${familyLabel(selected.family)} · qualité ${selected.quality}/${snapshot.maxMergeQuality}`);
  setHtml(hud.unitStats, pillMarkup([
    { icon: statIcons.dmg, value: `${selected.damage}`, tone: "dmg" },
    { icon: statIcons.range, value: `${Math.round(selected.range)}`, tone: "range" },
    { icon: statIcons.resell, value: `${simulation.getSellValue(selected)}`, tone: "resell" },
  ]));
  const upgradeBlocked = upgradeCost === null || snapshot.credits < upgradeCost;
  const mergeBlocked = !simulation.canMergeSelectedUnit();
  hud.upgradeButton.disabled = upgradeBlocked;
  hud.sellButton.disabled = false;
  hud.mergeButton.disabled = mergeBlocked;
  if (deselectBtn) deselectBtn.disabled = false;
  setBtnLabel(
    hud.upgradeButton,
    "game-icons:upgrade",
    upgradeCost === null ? "Niveau max" : `Améliorer · ${upgradeCost}`,
    upgradeBlocked ? describeUpgradeBlock() : `Améliore ${selected.name} au niveau ${selected.level + 1} pour ${upgradeCost} or.`,
  );
  setBtnLabel(
    hud.sellButton,
    "game-icons:price-tag",
    `Vendre · ${simulation.getSellValue(selected)}`,
    `Vends ${selected.name} pour ${simulation.getSellValue(selected)} or.`,
  );
  setBtnLabel(
    hud.mergeButton,
    "game-icons:atom-core",
    "Fusionner",
    mergeBlocked ? describeMergeBlock() : `Combine deux ${selected.name} max pour passer en qualité ${selected.quality + 1}.`,
  );
  if (deselectBtn) setBtnLabel(deselectBtn, "game-icons:cancel", "Désélect.", "Désélectionne l'unité.");
}

function renderDoctrinePanel() {
  // Doctrine panel removed — info redundant with the active button in the Lignées list.
}

function appendResearchCard(
  container: HTMLElement,
  research: ResearchDefinition,
  snapshot: ReturnType<typeof simulation.getSnapshot>,
  availableResearch: ResearchDefinition[],
) {
  const owned = snapshot.ownedResearch.includes(research.key);
  const available = availableResearch.some((entry) => entry.key === research.key);
  const affordable = snapshot.credits >= research.cost;
  const clickable = !owned && available && simulation.canResearchNow() && affordable;
  const prereqs = (research.requires ?? []).map((key) => researchCatalog.find((entry) => entry.key === key)?.name ?? key);
  const footerText = prereqs.length > 0 ? `Prerequis: ${prereqs.join(" · ")}` : "Depart";
  const button = document.createElement("button");
  button.className = [
    "research-button",
    owned ? "owned" : "",
    available && !owned ? "available" : "",
    affordable && available && !owned ? "affordable" : "",
  ]
    .filter(Boolean)
    .join(" " );

  button.innerHTML = `
    <span class="research-topline">
      <span class="research-era">${formatYear(research.year)}</span>
      <span class="research-badge">${describeResearchState(research, snapshot, availableResearch)}</span>
    </span>
    <strong>${research.name}</strong>
    <span class="research-copy">${research.description}</span>
    <span class="research-copy research-copy-soft">${researchImpact[research.key]}</span>
    <span class="research-footer">
      <span>${footerText}</span>
      <em>${research.cost}c</em>
    </span>
  `;
  button.disabled = !clickable;
  button.addEventListener("click", () => {
    simulation.research(research.key as ResearchId);
    renderHud();
  });
  container.appendChild(button);
}

function renderIntermission() {
  const snapshot = simulation.getSnapshot();
  const { visibleResearch, availableResearch } = getVisibleResearch(snapshot);
  const isIntermission = simulation.canResearchNow();

  hud.overlay.hidden = !isIntermission || !intermissionOpen;
  setText(hud.researchState, isIntermission ? "Science ouverte" : "En combat");
  setText(hud.overlayCycle, `Cycle ${String(snapshot.wave + 1).padStart(2, "0")}`);
  intermissionOpenButton.disabled = !isIntermission;
  intermissionStartButton.disabled = !isIntermission || snapshot.gameOver;

  setHtml(hud.overlaySummary, `
    <p class="intermission-lead">Vague ${String(snapshot.wave).padStart(2, "0")} nettoyée. Prochaine menace : <strong>${getThreatLabel(snapshot)}</strong>.</p>
  `);

  setHtml(hud.overlayMetrics, `
    <div class="meta-card"><span>Année</span><strong>${formatYear(snapshot.year)}</strong></div>
    <div class="meta-card"><span>Âge</span><strong>${snapshot.ageLabel}</strong></div>
    <div class="meta-card"><span>Menace</span><strong>${getThreatLabel(snapshot)}</strong></div>
  `);

  hud.overlayResearch.innerHTML = "";
  if (visibleResearch.length === 0) {
    const empty = document.createElement("p");
    empty.className = "research-empty";
    empty.textContent = "Aucune recherche ouverte pour l'instant. Gagne une vague ou termine des prerequis.";
    hud.overlayResearch.appendChild(empty);
  } else {
    visibleResearch.forEach((research) => appendResearchCard(hud.overlayResearch, research, snapshot, availableResearch));
  }

  hud.overlayUnits.innerHTML = "";
  snapshot.availableFamilies.forEach((family) => {
    const base = getBaseUnitBlueprint(family, 1);
    const count = snapshot.units.filter((unit) => unit.family === family).length;
    const card = document.createElement("button");
    card.className = `intermission-unit-card${snapshot.selectedFamily === family ? " active" : ""}`;
    card.dataset.family = family;
    card.innerHTML = `
      <span class="unit-card-top">
        ${iconTag(familyIcons[family], "unit-emoji")}
        <strong>${base.name}</strong>
        <span class="unit-card-tag">${familyLabel(family)}</span>
      </span>
      <span class="unit-card-copy">${base.description}</span>
      ${statRow([
        { icon: statIcons.or, value: base.cost, tone: "or" },
        { icon: statIcons.dmg, value: base.damage, tone: "dmg" },
        { icon: statIcons.range, value: Math.round(base.range), tone: "range" },
        { icon: statIcons.count, value: count, tone: "count" },
      ])}
    `;
    card.addEventListener("click", () => {
      simulation.selectFamily(family);
      renderHud();
    });
    hud.overlayUnits.appendChild(card);
  });

  if (hud.overlayHint) hud.overlayHint.textContent = "";
}

function renderWavePreview() {
  const snapshot = simulation.getSnapshot();
  const html = snapshot.wavePreview
    .map(
      (entry) => `
      <span class="preview-chip preview-${entry.type}">
        <span class="chip-left">
          ${iconTag(enemyIcons[entry.type], "chip-emoji")}
          <strong>${enemyLabels[entry.type]}</strong>
        </span>
        <span class="chip-count">×${entry.count}</span>
      </span>`,
    )
    .join("");
  setHtml(hud.preview, html);
}

function renderHud() {
  const snapshot = simulation.getSnapshot();
  const eraIndex = getEraIndex(snapshot.year);
  const isIntermission = simulation.canResearchNow();

  if (isIntermission && !wasIntermission) {
    intermissionOpen = true;
  }
  if (!isIntermission) {
    intermissionOpen = false;
  }
  wasIntermission = isIntermission;

  setText(hud.year, formatYear(snapshot.year));
  if (hud.sealYear) hud.sealYear.textContent = formatYear(snapshot.year);
  if (hud.sealAge) hud.sealAge.textContent = snapshot.ageLabel;
  setText(hud.age, snapshot.ageLabel);
  setText(hud.wave, String(snapshot.wave).padStart(2, "0"));
  setText(hud.lives, String(snapshot.lives));
  setText(hud.credits, String(snapshot.credits));
  if (hud.enemies) setText(hud.enemies, String(snapshot.enemiesOnMap + snapshot.enemiesQueued));
  if (hud.score) setText(hud.score, snapshot.score.toLocaleString("fr-FR"));
  hud.message.textContent = snapshot.message;
  // Era rail update
  const rail = document.getElementById("eraRail");
  if (rail) {
    rail.querySelectorAll("li").forEach((li, idx) => {
      li.classList.remove("is-past", "is-current");
      if (idx < eraIndex) li.classList.add("is-past");
      else if (idx === eraIndex) li.classList.add("is-current");
    });
  }
  if (hud.timelineFill) hud.timelineFill.style.width = `${12 + eraIndex * 17.6}%`;
  if (hud.councilCredits) hud.councilCredits.textContent = String(snapshot.credits);

  document.body.dataset.era = String(eraIndex);
  document.body.dataset.intermission = isIntermission ? "true" : "false";
  document.body.dataset.council = isIntermission && intermissionOpen ? "true" : "false";

  startWaveButton.disabled = snapshot.waveInProgress || snapshot.gameOver;
  startWaveButton.textContent = snapshot.waveInProgress ? "Vague en cours" : "Lancer la vague";
  pauseButton.disabled = snapshot.gameOver;
  pauseButton.textContent = snapshot.paused ? "Reprendre" : "Pause";
  intermissionOpenButton.textContent = !isIntermission ? "Conseil verrouille" : intermissionOpen ? "Conseil ouvert" : "Ouvrir le conseil";

  renderUnitButtons();
  renderSelectionPanel();
  renderDoctrinePanel();
  renderWavePreview();
  renderIntermission();
}

const gameScene = new GameScene(simulation, renderHud);

new Phaser.Game({
  type: Phaser.CANVAS,
  parent: "game-root",
  width: 720,
  height: 540,
  backgroundColor: "#0a0915",
  pixelArt: false,
  antialias: true,
  scene: [gameScene],
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  render: {
    pixelArt: false,
    antialias: true,
  },
});

function startWaveAndRefresh() {
  simulation.startWave();
  renderHud();
}

startWaveButton.addEventListener("click", startWaveAndRefresh);
intermissionStartButton.addEventListener("click", startWaveAndRefresh);

pauseButton.addEventListener("click", () => {
  simulation.togglePause();
  renderHud();
});

intermissionOpenButton.addEventListener("click", () => {
  if (!simulation.canResearchNow()) return;
  intermissionOpen = true;
  renderHud();
});

intermissionCloseButton.addEventListener("click", () => {
  intermissionOpen = false;
  renderHud();
});

intermissionOpenMapButton.addEventListener("click", () => {
  intermissionOpen = false;
  renderHud();
});

hud.upgradeButton.addEventListener("click", () => {
  simulation.upgradeSelectedUnit();
  renderHud();
});

hud.sellButton.addEventListener("click", () => {
  simulation.sellSelectedUnit();
  renderHud();
});

hud.mergeButton.addEventListener("click", () => {
  simulation.mergeSelectedUnit();
  renderHud();
});

const deselectBtn = document.getElementById("deselectButton") as HTMLButtonElement | null;
deselectBtn?.addEventListener("click", () => {
  // Re-clicking the same family clears placed-unit selection
  simulation.selectFamily(simulation.getSnapshot().selectedFamily);
  renderHud();
});

// Update timeline era highlighting (past / current)
function updateEraRail(eraIndex: number) {
  const rail = document.getElementById("eraRail");
  if (!rail) return;
  rail.querySelectorAll("li").forEach((li, idx) => {
    li.classList.remove("is-past", "is-current");
    if (idx < eraIndex) li.classList.add("is-past");
    else if (idx === eraIndex) li.classList.add("is-current");
  });
}
(window as any).__updateEraRail = updateEraRail;

renderHud();
