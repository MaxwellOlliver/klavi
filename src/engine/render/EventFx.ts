import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { Judgment } from '../judge/Judge';
import type { CompiledChart } from '../map/compile';
import { eventIndexAt, type EventMs } from '../map/events';
import type { MapEventKind } from '../map/types';
import { canvasTexture, hitLineTexture, radialTexture, verticalTexture } from './canvasTexture';
import { burstFor, easeMix, glintAmount, pulse, ribbonFade, ribbonHeight, ribbonRise, sheenPhase, sparkAngle, timeLeft, yOfTime } from './eventVisuals';
import type { KeyRect } from './keyboardLayout';

const FONT_DISPLAY = 'Orbitron, "Segoe UI", system-ui, sans-serif';
const FONT_UI = 'Outfit, "Segoe UI", system-ui, sans-serif';

/** Each event's colours: the arena's, a lighter one for its text and edges, the subtitle's and the banner's panel. */
const LOOK: Readonly<Record<MapEventKind, { main: number; light: number; sub: number; panel: number }>> = {
  spotlight: { main: 0xffc443, light: 0xffd36b, sub: 0xe9cf96, panel: 0x140d02 },
  freestyle: { main: 0xb98cff, light: 0xd6c8ff, sub: 0xc9b8f0, panel: 0x0c0618 },
};
const BACKGROUND = 0x020206;
/** The colours a Freestyle press's ribbon and ripple cycle through. */
const FREE_COLORS = [0x8b5cff, 0x22e8ff, 0xff2bd6, 0xb98cff] as const;

const MAX_PARTICLES = 360;
const MAX_BANDS = 3;
const MAX_RIBBONS = 24;
const MAX_SHEENS = 64;
const MAX_GLINTS = 24;
const MAX_CRACKLES = 16;
const SPARKLES = 18;
const STARS = 44;
const BANNER_MAX_WIDTH = 440;
/** Held Spotlight notes shed this many embers a second. */
const EMBERS_PER_SECOND = 12;

// Particle kinds.
const FREE = 0;
const SPARK = 1;
const DOT = 2;
const RING = 3;
const FLARE = 4;
const FLAKE = 5;

interface BandSlot {
  root: Container;
  region: Sprite;
  glow: Sprite;
  line: Sprite;
  end: Sprite;
  pills: Record<MapEventKind, Container>;
}

interface Banner {
  root: Container;
  bg: Graphics;
  icon: Graphics;
  name: Text;
  extra: Text | null;
  sub: Text;
  track: Sprite;
  fill: Sprite;
}

/**
 * What run events look like (see map/events.ts): each event's arena
 * (Spotlight's gold stage with sweeping lights, Freestyle's aurora), the band
 * that falls with the notes to warn one is coming, its banner while it runs,
 * and the effects on the tiles (Spotlight sheens, glints, hit bursts, held
 * crackle; Freestyle ripples, ribbons and the dust of a ghost played as
 * written).
 *
 * The Renderer puts its containers in the stage and calls it once a frame.
 * Like the Renderer it allocates nothing per frame: every sprite is made up
 * front (or on relayout) and reused, particles live in typed arrays.
 */
export class EventFx {
  /** Behind everything else on the playfield, over the backdrop: the arenas. */
  readonly arena = new Container();
  /** Under the notes: the warning bands. */
  readonly bands = new Container();
  /** Over the notes, under the keys: sheens, glints, crackle and ribbons. */
  readonly noteFx = new Container();
  /** Next to the hit line: each event's own. */
  readonly lines = new Container();
  /** Over the hit line, under the labels: sparks, rings, flares, embers, dust. */
  readonly particles = new Container();
  /** With the HUD: the banner. */
  readonly hud = new Container();

  /** How far each arena has faded in, 0…1. */
  spotMix = 0;
  freeMix = 0;
  /** Notes played in the Freestyle running now (or the last one), the player's own and ghosts played as written. */
  freeCount = 0;

  private events: readonly EventMs[] = [];
  /** Wall-clock ms of this frame, and since the last one. */
  private perf = 0;
  private dt = 0;
  private lastPerf = Number.NaN;
  private activeIndex = -1;
  /** The event the banner shows (the running one, or the last while it fades out). */
  private shownIndex = -1;
  private hitY = 0;

  private readonly spotArena = new Container();
  private readonly freeArena = new Container();
  private readonly goldGlow: Sprite;
  private readonly goldFloor = new Graphics();
  private readonly goldEq = new Container();
  private readonly cones: Sprite[] = [];
  private readonly sparkles: Sprite[] = [];
  private readonly sparkleBase = new Float32Array(SPARKLES * 2);
  private readonly freeGlow: Sprite;
  private readonly aurora: Sprite[] = [];
  private readonly auroraBase = new Float32Array(3 * 4);
  private readonly stars: Sprite[] = [];
  private readonly goldLine: Sprite;
  private readonly freeLine: Sprite;
  private readonly bandSlots: BandSlot[] = [];
  private readonly banners: Record<MapEventKind, Banner>;

  private readonly sheens: Sprite[] = [];
  private readonly glints: Sprite[] = [];
  private readonly crackles: Sprite[] = [];
  private sheenUsed = 0;
  private glintUsed = 0;
  private crackleUsed = 0;

  private readonly ribbons: Sprite[] = [];
  private readonly ribbonNote = new Int16Array(MAX_RIBBONS).fill(-1);
  private readonly ribbonBorn = new Float64Array(MAX_RIBBONS);
  private readonly ribbonReleased = new Float64Array(MAX_RIBBONS);
  private readonly ribbonHeightAtRelease = new Float32Array(MAX_RIBBONS);
  private colorCursor = 0;
  /** Wall-clock ms each Freestyle note was played as written (NaN if not), by player index. */
  private freePlayed = new Float64Array(0);

  private readonly pSprites: Sprite[] = [];
  private readonly pKind = new Uint8Array(MAX_PARTICLES);
  private readonly pX = new Float32Array(MAX_PARTICLES);
  private readonly pY = new Float32Array(MAX_PARTICLES);
  private readonly pVx = new Float32Array(MAX_PARTICLES);
  private readonly pVy = new Float32Array(MAX_PARTICLES);
  private readonly pAge = new Float32Array(MAX_PARTICLES);
  private readonly pLife = new Float32Array(MAX_PARTICLES);
  private readonly pGravity = new Float32Array(MAX_PARTICLES);
  private readonly pScale = new Float32Array(MAX_PARTICLES);
  private readonly pSpin = new Float32Array(MAX_PARTICLES);
  private pNext = 0;

  private readonly tex: {
    goldGlow: Texture;
    freeGlow: Texture;
    fadeDown: Texture;
    cone: Texture;
    soft: Texture;
    streak: Texture;
    ring: Texture;
    sheen: Texture;
    glint: Texture;
    crackle: Texture;
    ribbon: Texture;
    looseRibbon: Texture;
    bandGlow: Texture;
    bandRegion: Texture;
    goldLine: Texture;
    freeLine: Texture;
  };

  constructor() {
    this.tex = {
      goldGlow: halfGlowTexture('rgba(255,170,40,0.34)'),
      freeGlow: halfGlowTexture('rgba(139,92,255,0.36)'),
      fadeDown: verticalTexture([
        [0, 1],
        [1, 0],
      ]),
      cone: coneTexture(),
      soft: radialTexture(64),
      streak: verticalTexture([
        [0, 1],
        [1, 0],
      ]),
      ring: ringTexture(),
      sheen: verticalTexture([
        [0, 0],
        [0.5, 0.85],
        [1, 0],
      ]),
      glint: glintTexture(),
      crackle: crackleTexture(),
      ribbon: ribbonTexture(),
      looseRibbon: verticalTexture([
        [0, 0],
        [0.7, 0.85],
        [1, 0],
      ]),
      bandGlow: verticalTexture([
        [0, 0],
        [0.5, 0.3],
        [1, 0],
      ]),
      bandRegion: verticalTexture([
        [0, 0.02],
        [1, 0.13],
      ]),
      goldLine: hitLineTexture(
        [
          [0, 'rgba(255,196,64,0)'],
          [0.45, 'rgba(255,196,64,0.18)'],
          [0.62, 'rgba(255,214,120,0.6)'],
          [0.7, 'rgba(255,232,160,0.95)'],
          [0.82, 'rgba(255,196,64,0.3)'],
          [1, 'rgba(255,196,64,0)'],
        ],
        '#fff6d8',
      ),
      freeLine: hitLineTexture(
        [
          [0, 'rgba(139,92,255,0)'],
          [0.45, 'rgba(255,43,214,0.14)'],
          [0.62, 'rgba(185,140,255,0.5)'],
          [0.7, 'rgba(214,190,255,0.8)'],
          [0.82, 'rgba(139,92,255,0.25)'],
          [1, 'rgba(139,92,255,0)'],
        ],
        'rgba(239,232,255,0.7)',
      ),
    };
    const t = this.tex;

    // Spotlight's arena: a gold glow and floor, gold bars along the top, three lights sweeping from above and sparks rising.
    this.goldGlow = new Sprite(t.goldGlow);
    for (let i = 0; i < 3; i++) {
      const cone = new Sprite(t.cone);
      cone.anchor.set(0.5, 0);
      cone.blendMode = 'add';
      cone.alpha = i === 1 ? 0.6 : 0.75;
      this.cones.push(cone);
    }
    for (let i = 0; i < SPARKLES; i++) {
      const s = new Sprite(t.soft);
      s.anchor.set(0.5);
      s.tint = 0xffe39a;
      s.blendMode = 'add';
      s.scale.set((2 + (i % 3)) / 24);
      this.sparkles.push(s);
    }
    this.spotArena.addChild(this.goldGlow, this.goldFloor, this.goldEq, ...this.cones, ...this.sparkles);

    // Freestyle's arena: a stronger violet glow, slow aurora and twinkling stars (the grid floor fades back).
    this.freeGlow = new Sprite(t.freeGlow);
    const auroraTints = [0x8b5cff, 0xff2bd6, 0x22e8ff];
    for (let i = 0; i < 3; i++) {
      const blob = new Sprite(t.soft);
      blob.anchor.set(0.5);
      blob.tint = auroraTints[i]!;
      blob.blendMode = 'add';
      blob.alpha = [0.3, 0.22, 0.12][i]!;
      this.aurora.push(blob);
    }
    for (let i = 0; i < STARS; i++) {
      const s = new Sprite(t.soft);
      s.anchor.set(0.5);
      s.tint = 0xe6dcff;
      s.scale.set((1.6 + (i % 2)) / 24);
      this.stars.push(s);
    }
    this.freeArena.addChild(this.freeGlow, ...this.aurora, ...this.stars);
    this.spotArena.visible = false;
    this.freeArena.visible = false;
    this.arena.addChild(this.spotArena, this.freeArena);

    this.goldLine = new Sprite(t.goldLine);
    this.freeLine = new Sprite(t.freeLine);
    this.goldLine.alpha = 0;
    this.freeLine.alpha = 0;
    this.lines.addChild(this.goldLine, this.freeLine);

    for (let i = 0; i < MAX_BANDS; i++) this.bandSlots.push(this.makeBand());
    this.banners = { spotlight: this.makeBanner('spotlight'), freestyle: this.makeBanner('freestyle') };

    for (let i = 0; i < MAX_SHEENS; i++) {
      const s = new Sprite(t.sheen);
      s.blendMode = 'add';
      s.tint = 0xfffae1;
      s.visible = false;
      this.sheens.push(s);
    }
    for (let i = 0; i < MAX_CRACKLES; i++) {
      const c = new Sprite(t.crackle);
      c.visible = false;
      this.crackles.push(c);
    }
    for (let i = 0; i < MAX_GLINTS; i++) {
      const g = new Sprite(t.glint);
      g.anchor.set(0.5);
      g.visible = false;
      this.glints.push(g);
    }
    for (let i = 0; i < MAX_RIBBONS; i++) {
      const r = new Sprite(t.ribbon);
      r.blendMode = 'add';
      r.visible = false;
      this.ribbons.push(r);
    }
    this.noteFx.addChild(...this.ribbons, ...this.sheens, ...this.crackles, ...this.glints);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = new Sprite(t.soft);
      p.visible = false;
      this.pSprites.push(p);
    }
    this.particles.addChild(...this.pSprites);
  }

  setChart(chart: CompiledChart | null): void {
    this.events = chart?.events ?? [];
    this.freePlayed = new Float64Array(chart?.player.length ?? 0).fill(Number.NaN);
    this.activeIndex = -1;
    this.shownIndex = -1;
    this.spotMix = 0;
    this.freeMix = 0;
    this.freeCount = 0;
    this.ribbonNote.fill(-1);
    for (const r of this.ribbons) r.visible = false;
    this.pKind.fill(FREE);
    for (const p of this.pSprites) p.visible = false;
  }

  layout(width: number, hitY: number): void {
    this.hitY = hitY;

    // The arenas' glows and floors match the backdrop's, in their own colours.
    for (const glow of [this.goldGlow, this.freeGlow]) {
      glow.width = width * 1.3;
      glow.height = hitY * 0.75;
      glow.position.set(-width * 0.15, hitY - glow.height);
    }
    drawFloor(this.goldFloor, width, hitY, 0xffc440, 0.28, 0xff8c28, 0.22);
    for (const child of this.goldEq.removeChildren()) child.destroy();
    const bars = Math.max(24, Math.round(width / 18));
    const barWidth = (width - 28) / bars;
    const scale = Math.min(1.2, Math.max(0.5, hitY / 500));
    for (let i = 0; i < bars; i++) {
      const bar = new Sprite(this.tex.fadeDown);
      bar.tint = 0xffc440;
      bar.alpha = 0.2;
      bar.position.set(14 + i * barWidth, 0);
      bar.width = Math.max(1, barWidth - 3);
      bar.height = (20 + Math.abs(Math.sin(i * 1.7) * 70 + Math.cos(i * 0.6) * 30)) * scale;
      this.goldEq.addChild(bar);
    }

    const coneWidth = Math.min(520, Math.max(220, width * 0.36));
    this.cones.forEach((cone, i) => {
      cone.position.set(width * (0.2 + 0.3 * i), -30);
      cone.width = coneWidth;
      cone.height = hitY * 1.1;
    });
    for (let i = 0; i < SPARKLES; i++) {
      this.sparkleBase[i * 2] = (((i * 397) % 1000) / 1000) * width;
      this.sparkleBase[i * 2 + 1] = hitY * 0.55 + (((i * 131) % 230) / 230) * hitY * 0.42;
    }
    const blobs = [
      [0.2, 0.25, 0.75, 0.5],
      [0.75, 0.2, 0.7, 0.45],
      [0.55, 0.55, 0.8, 0.42],
    ] as const;
    blobs.forEach(([x, y, w, h], i) => {
      this.auroraBase.set([x * width, y * hitY, (w * width) / 64, (h * hitY) / 64], i * 4);
    });
    this.stars.forEach((s, i) => s.position.set((((i * 331) % 1270) / 1270) * width, 14 + (((i * 97) % 300) / 300) * hitY * 0.6));

    for (const line of [this.goldLine, this.freeLine]) {
      line.position.set(0, hitY - 28.5);
      line.width = width;
      line.height = 40;
    }
    for (const slot of this.bandSlots) {
      slot.region.width = width;
      slot.glow.width = width;
      slot.line.width = width;
      slot.end.width = width;
    }
    this.layoutBanner(this.banners.spotlight, width);
    this.layoutBanner(this.banners.freestyle, width);
  }

  /** Once a frame, before the notes: arenas, bands, banner, ribbons and particles. Starts a fresh set of note effects. */
  frame(nowMs: number, scrollMs: number, pressed: ReadonlySet<number>): void {
    const perf = performance.now();
    this.dt = Number.isNaN(this.lastPerf) ? 0 : Math.min(100, Math.max(0, perf - this.lastPerf));
    this.lastPerf = perf;
    this.perf = perf;

    const events = this.events;
    const active = events.length ? eventIndexAt(events, nowMs) : -1;
    if (active !== this.activeIndex) {
      this.activeIndex = active;
      if (active !== -1) {
        this.shownIndex = active;
        if (events[active]!.kind === 'freestyle') this.freeCount = 0;
      }
    }
    const kind = active === -1 ? null : events[active]!.kind;
    this.spotMix = easeMix(this.spotMix, kind === 'spotlight' ? 1 : 0, this.dt);
    this.freeMix = easeMix(this.freeMix, kind === 'freestyle' ? 1 : 0, this.dt);

    this.paintArenas(perf);
    this.goldLine.alpha = this.spotMix;
    this.freeLine.alpha = this.freeMix;
    this.paintBands(nowMs, scrollMs);
    this.paintBanners(nowMs);
    this.paintRibbons(perf, pressed);
    this.paintParticles();
    this.sheenUsed = 0;
    this.glintUsed = 0;
    this.crackleUsed = 0;
  }

  /**
   * A Spotlight note on screen (its body: x, top, width, height). `fresh` while
   * not yet hit; `held` while its key is held after a hit. Seed staggers its
   * sheen and decides which notes glint.
   */
  spotlightNote(seed: number, x: number, top: number, w: number, h: number, fresh: boolean, held: boolean): void {
    const perf = this.perf;
    if (h >= 14 && this.sheenUsed < MAX_SHEENS) {
      const s = this.sheens[this.sheenUsed++]!;
      const band = Math.min(16, h * 0.45);
      s.visible = true;
      s.position.set(x + 1, top + sheenPhase(perf, seed) * (h - band));
      s.width = Math.max(2, w - 2);
      s.height = band;
      s.alpha = held ? 0.75 : 0.5;
    }
    if (fresh && seed % 4 === 0 && this.glintUsed < MAX_GLINTS) {
      const amount = glintAmount(perf, seed);
      if (amount > 0.02) {
        const g = this.glints[this.glintUsed++]!;
        g.visible = true;
        g.position.set(x + w - 2, top + 2);
        g.scale.set((0.3 + 0.7 * amount) * 0.9);
        g.rotation = (amount * Math.PI) / 4;
        g.alpha = amount;
      }
    }
    if (!held) return;
    const from = Math.max(0, top);
    const height = this.hitY - from;
    if (height < 6) return;
    for (let side = 0; side < 2 && this.crackleUsed < MAX_CRACKLES; side++) {
      const c = this.crackles[this.crackleUsed++]!;
      c.visible = true;
      c.position.set(side === 0 ? x - 6 : x + w - 6, from);
      c.width = 12;
      c.height = height;
      c.alpha = 0.25 + 0.75 * Math.random(); // flicker
    }
    if (Math.random() < (this.dt / 1000) * EMBERS_PER_SECOND) {
      const left = Math.random() < 0.5;
      this.spawn(DOT, this.tex.soft, left ? x : x + w, from + Math.random() * height, (left ? -1 : 1) * (18 + Math.random() * 22), -40 - Math.random() * 30, 1100, 0xffe39a, 0.13, 0, 0, 0, 0);
    }
  }

  /** After the notes: hides the note effects this frame didn't use. */
  endNotes(): void {
    for (let i = this.sheenUsed; i < MAX_SHEENS; i++) this.sheens[i]!.visible = false;
    for (let i = this.glintUsed; i < MAX_GLINTS; i++) this.glints[i]!.visible = false;
    for (let i = this.crackleUsed; i < MAX_CRACKLES; i++) this.crackles[i]!.visible = false;
  }

  /** A Spotlight note was hit: gold sparks and a ring (and a flash on Perfect and Great), none on Meh. */
  spotlightHit(judgment: Judgment, key: KeyRect): void {
    const burst = burstFor(judgment);
    if (burst.sparks === 0) return;
    const cx = key.x + key.width / 2;
    const y = this.hitY - 2;
    const ringScale = ringScaleFor(key) * burst.ring;
    if (burst.flare) this.spawn(FLARE, this.tex.soft, cx, y, 0, 0, 420, 0xfff0c0, 2.8 * ringScale, 0, 0, 0, 0);
    this.spawn(RING, this.tex.ring, cx, y, 0, 0, 900, 0xffd678, ringScale, 0, 0, 0, 0);
    for (let i = 0; i < burst.sparks; i++) {
      const angle = sparkAngle(i, burst.sparks) + (Math.random() - 0.5) * 0.16;
      const speed = 260 + Math.random() * 180;
      this.spawn(SPARK, this.tex.streak, cx, y, Math.sin(angle) * speed, -Math.cos(angle) * speed, 550 + Math.random() * 300, i % 3 ? 0xffd36b : 0xfffbe8, 1, 380, 0, angle, 0);
    }
  }

  /** A Spotlight note was missed: gold flakes fall off it. */
  spotlightMiss(key: KeyRect): void {
    const cx = key.x + key.width / 2;
    for (let i = 0; i < 6; i++) {
      const x = cx + (Math.random() - 0.5) * key.width;
      const y = this.hitY - 6 - Math.random() * 20;
      this.spawn(FLAKE, Texture.WHITE, x, y, (Math.random() - 0.5) * 60, -10 - Math.random() * 30, 1100, 0xffc443, 5, 420, 0, Math.random() * 3, (Math.random() - 0.5) * 12);
    }
  }

  /** A Freestyle ghost note was played as written: it fills in (see freePlayedAt) and turns to dust. */
  asWritten(playerIndex: number, key: KeyRect, color: number): void {
    if (playerIndex < this.freePlayed.length) this.freePlayed[playerIndex] = this.perf;
    this.freeCount++;
    const cx = key.x + key.width / 2;
    for (let i = 0; i < 12; i++) {
      const x = key.x + Math.random() * key.width;
      const y = this.hitY - 8 - Math.random() * 22;
      this.spawn(DOT, this.tex.soft, x, y, (Math.random() - 0.5) * 30, -70 - Math.random() * 60, 1300 + Math.random() * 400, i % 2 ? 0xb6faff : color, 0.11, 0, 0, 0, 0);
    }
    this.spawn(RING, this.tex.ring, cx, this.hitY - 2, 0, 0, 1000, color, ringScaleFor(key), 0, 0, 0, 0);
  }

  /** The player played their own note during a Freestyle: a ripple along the line, and a ribbon up its lane while it's held. */
  freestylePress(note: number, key: KeyRect): void {
    this.freeCount++;
    const color = FREE_COLORS[this.colorCursor++ % FREE_COLORS.length]!;
    const cx = key.x + key.width / 2;
    const scale = ringScaleFor(key);
    this.spawn(RING, this.tex.ring, cx, this.hitY - 2, 0, 0, 1300, color, scale, 0, 0, 0, 0);
    this.spawn(RING, this.tex.ring, cx, this.hitY - 2, 0, 0, 1300, color, scale, 0, 450, 0, 0);

    // A press of a key whose ribbon is still growing lets that one go first.
    let slot = -1;
    let oldest = 0;
    for (let i = 0; i < MAX_RIBBONS; i++) {
      if (this.ribbonNote[i] === note && Number.isNaN(this.ribbonReleased[i]!)) this.releaseRibbon(i);
      if (this.ribbonNote[i] === -1) {
        if (slot === -1) slot = i;
      } else if (this.ribbonBorn[i]! < this.ribbonBorn[oldest]!) oldest = i;
    }
    if (slot === -1) slot = oldest;
    const inset = key.black ? 1 : Math.max(2, key.width * 0.14);
    const r = this.ribbons[slot]!;
    r.x = key.x + inset;
    r.width = Math.max(3, key.width - inset * 2);
    r.tint = color;
    r.texture = this.tex.ribbon;
    this.ribbonNote[slot] = note;
    this.ribbonBorn[slot] = this.perf;
    this.ribbonReleased[slot] = Number.NaN;
  }

  /** Wall-clock ms the Freestyle note was played as written, or NaN. */
  freePlayedAt(playerIndex: number): number {
    return this.freePlayed[playerIndex] ?? Number.NaN;
  }

  /** The wall-clock ms of this frame, for effects drawn by the Renderer (ghost breathing). */
  get now(): number {
    return this.perf;
  }

  destroy(): void {
    for (const texture of Object.values(this.tex)) texture.destroy(true);
  }

  // ── Arenas ───────────────────────────────────────────────────────

  private paintArenas(perf: number): void {
    const spot = this.spotMix;
    this.spotArena.visible = spot > 0;
    if (spot > 0) {
      this.spotArena.alpha = spot;
      for (let i = 0; i < 3; i++) this.cones[i]!.rotation = Math.sin((perf / 5000) * Math.PI * 2 + i * 2.1) * 0.28;
      const rise = this.hitY * 0.38;
      for (let i = 0; i < SPARKLES; i++) {
        const u = (perf / 3000 + i * 0.37) % 1;
        const s = this.sparkles[i]!;
        s.position.set(this.sparkleBase[i * 2]!, this.sparkleBase[i * 2 + 1]! - u * rise);
        s.alpha = u < 0.2 ? u / 0.2 : 1 - (u - 0.2) / 0.8;
      }
    }
    const free = this.freeMix;
    this.freeArena.visible = free > 0;
    if (free > 0) {
      this.freeArena.alpha = free;
      for (let i = 0; i < 3; i++) {
        const blob = this.aurora[i]!;
        const b = i * 4;
        const t = (perf / (14000 + i * 3000)) * Math.PI * 2 + i;
        blob.position.set(this.auroraBase[b]! + Math.sin(t) * 70, this.auroraBase[b + 1]! + Math.cos(t) * 20);
        const breathe = 1 + 0.08 * Math.sin(t * 1.3);
        blob.scale.set(this.auroraBase[b + 2]! * breathe, this.auroraBase[b + 3]! * breathe);
      }
      for (let i = 0; i < STARS; i++) this.stars[i]!.alpha = 0.15 + 0.75 * pulse(perf, 1400 + (i % 5) * 500, i * 1.7);
    }
  }

  // ── Warning bands ────────────────────────────────────────────────

  /** A band falls with the notes where each coming event starts (its region tinted above it), and a line where it ends. */
  private paintBands(nowMs: number, scrollMs: number): void {
    const events = this.events;
    let used = 0;
    if (events.length && this.hitY > 0 && scrollMs > 0) {
      const pxPerMs = this.hitY / scrollMs;
      const horizonMs = nowMs + scrollMs;
      for (let i = 0; i < events.length && used < MAX_BANDS; i++) {
        const e = events[i]!;
        if (e.endMs <= nowMs) continue;
        if (e.startMs > horizonMs) break;
        const slot = this.bandSlots[used++]!;
        const tint = LOOK[e.kind].main;
        const startY = yOfTime(e.startMs, nowMs, this.hitY, pxPerMs);
        const endY = yOfTime(e.endMs, nowMs, this.hitY, pxPerMs);
        const upcoming = startY < this.hitY;
        const regionTop = Math.max(0, endY);
        slot.root.visible = true;
        slot.region.visible = upcoming && startY > regionTop;
        slot.region.tint = tint;
        slot.region.y = regionTop;
        slot.region.height = Math.max(0, startY - regionTop);
        slot.glow.visible = upcoming;
        slot.glow.tint = tint;
        slot.glow.y = startY - 14;
        slot.line.visible = upcoming;
        slot.line.tint = tint;
        slot.line.y = startY - 1;
        slot.end.visible = endY > 0 && endY < this.hitY;
        slot.end.tint = tint;
        slot.end.y = endY;
        slot.pills.spotlight.visible = upcoming && e.kind === 'spotlight';
        slot.pills.freestyle.visible = upcoming && e.kind === 'freestyle';
        slot.pills[e.kind].position.set(30, startY - 17);
      }
    }
    for (let i = used; i < MAX_BANDS; i++) this.bandSlots[i]!.root.visible = false;
  }

  private makeBand(): BandSlot {
    const root = new Container();
    const region = new Sprite(this.tex.bandRegion);
    const glow = new Sprite(this.tex.bandGlow);
    glow.height = 28;
    const line = new Sprite(Texture.WHITE);
    line.height = 2;
    const end = new Sprite(Texture.WHITE);
    end.height = 1;
    end.alpha = 0.55;
    const pills = { spotlight: makePill('spotlight'), freestyle: makePill('freestyle') };
    root.addChild(region, glow, line, end, pills.spotlight, pills.freestyle);
    root.visible = false;
    this.bands.addChild(root);
    return { root, region, glow, line, end, pills };
  }

  // ── Banner ───────────────────────────────────────────────────────

  private paintBanners(nowMs: number): void {
    const shown = this.shownIndex === -1 ? null : this.events[this.shownIndex]!;
    this.paintBanner(this.banners.spotlight, this.spotMix, shown?.kind === 'spotlight' ? shown : null, nowMs);
    this.paintBanner(this.banners.freestyle, this.freeMix, shown?.kind === 'freestyle' ? shown : null, nowMs);
  }

  /** Fades a banner with its arena; its bar shows the time left in `shown`, the event it's for (kept while it fades out). */
  private paintBanner(banner: Banner, mix: number, shown: EventMs | null, nowMs: number): void {
    banner.root.visible = mix > 0;
    if (mix <= 0) return;
    banner.root.alpha = mix;
    if (shown) banner.fill.width = banner.track.width * timeLeft(shown.startMs, shown.endMs, nowMs);
  }

  private makeBanner(kind: MapEventKind): Banner {
    const look = LOOK[kind];
    const root = new Container();
    const bg = new Graphics();
    const icon = new Graphics();
    drawIcon(icon, kind, 9, look.light);
    const name = new Text({
      text: kind === 'spotlight' ? 'SPOTLIGHT' : 'FREESTYLE',
      style: { fontFamily: FONT_DISPLAY, fontSize: 15, fontWeight: '700', letterSpacing: 4, fill: look.light },
    });
    const extra = kind === 'spotlight' ? new Text({ text: '×2', style: { fontFamily: FONT_DISPLAY, fontSize: 15, fontWeight: '900', fill: 0xffffff } }) : null;
    const sub = new Text({
      text: kind === 'spotlight' ? 'Every point counts double' : 'Play anything · the notes are a guide',
      style: { fontFamily: FONT_UI, fontSize: 12, fontWeight: '600', fill: look.sub },
    });
    sub.anchor.set(1, 0);
    const track = new Sprite(Texture.WHITE);
    track.alpha = 0.1;
    track.height = 3;
    const fill = new Sprite(Texture.WHITE);
    fill.tint = look.main;
    fill.height = 3;
    root.addChild(bg, icon, name, sub, track, fill);
    if (extra) root.addChild(extra);
    root.visible = false;
    this.hud.addChild(root);
    return { root, bg, icon, name, extra, sub, track, fill };
  }

  /** Centred at the top, as wide as fits between the song line and the score. The subtitle shows when there's room. */
  private layoutBanner(banner: Banner, width: number): void {
    const kind: MapEventKind = banner.extra ? 'spotlight' : 'freestyle';
    const look = LOOK[kind];
    const w = Math.round(Math.min(BANNER_MAX_WIDTH, Math.max(250, width - 720)));
    const h = 52;
    banner.root.position.set(Math.round((width - w) / 2), 16);
    banner.bg.clear().roundRect(0, 0, w, h, 10).fill({ color: look.panel, alpha: 0.82 }).stroke({ width: 1, color: look.main, alpha: 0.6 });
    banner.icon.position.set(25, 21);
    banner.name.position.set(42, 12);
    banner.extra?.position.set(42 + banner.name.width + 8, 12);
    banner.sub.position.set(w - 16, 14);
    banner.sub.visible = w >= 400;
    banner.track.position.set(16, 38);
    banner.track.width = w - 32;
    banner.fill.position.set(16, 38);
    banner.fill.width = w - 32;
  }

  // ── Freestyle ribbons ────────────────────────────────────────────

  private paintRibbons(perf: number, pressed: ReadonlySet<number>): void {
    const maxHeight = Math.min(180, this.hitY * 0.35);
    for (let i = 0; i < MAX_RIBBONS; i++) {
      const note = this.ribbonNote[i]!;
      const r = this.ribbons[i]!;
      if (note === -1) {
        r.visible = false;
        continue;
      }
      if (Number.isNaN(this.ribbonReleased[i]!) && !pressed.has(note)) this.releaseRibbon(i, maxHeight);
      const released = this.ribbonReleased[i]!;
      let height: number;
      let bottom = this.hitY;
      if (Number.isNaN(released)) {
        height = ribbonHeight(perf - this.ribbonBorn[i]!, maxHeight);
        r.alpha = 0.85;
      } else {
        const fade = ribbonFade(perf - released);
        if (fade <= 0) {
          this.ribbonNote[i] = -1;
          r.visible = false;
          continue;
        }
        height = this.ribbonHeightAtRelease[i]!;
        bottom -= ribbonRise(perf - released);
        r.alpha = 0.85 * fade;
      }
      r.visible = true;
      r.y = bottom - height;
      r.height = height;
    }
  }

  /** The ribbon leaves its key: it keeps its height and floats off, soft at both ends now. */
  private releaseRibbon(i: number, maxHeight = Math.min(180, this.hitY * 0.35)): void {
    this.ribbons[i]!.texture = this.tex.looseRibbon;
    this.ribbonReleased[i] = this.perf;
    this.ribbonHeightAtRelease[i] = ribbonHeight(this.perf - this.ribbonBorn[i]!, maxHeight);
  }

  // ── Particles ────────────────────────────────────────────────────

  /**
   * One particle, overwriting the oldest when all are in use. Velocities in
   * px/s, gravity in px/s², `delayMs` before it shows, `rotation` and `spin`
   * (rad/s) for sparks and flakes.
   */
  private spawn(
    kind: number,
    texture: Texture,
    x: number,
    y: number,
    vx: number,
    vy: number,
    lifeMs: number,
    tint: number,
    scale: number,
    gravity: number,
    delayMs: number,
    rotation: number,
    spin: number,
  ): void {
    const i = this.pNext;
    this.pNext = (i + 1) % MAX_PARTICLES;
    const p = this.pSprites[i]!;
    p.texture = texture;
    p.tint = tint;
    p.rotation = rotation;
    p.blendMode = kind === FLAKE ? 'normal' : 'add';
    if (kind === SPARK) p.anchor.set(0.5, 0);
    else p.anchor.set(0.5);
    p.visible = false;
    this.pKind[i] = kind;
    this.pX[i] = x;
    this.pY[i] = y;
    this.pVx[i] = vx;
    this.pVy[i] = vy;
    this.pAge[i] = -delayMs;
    this.pLife[i] = lifeMs;
    this.pGravity[i] = gravity;
    this.pScale[i] = scale;
    this.pSpin[i] = spin;
  }

  private paintParticles(): void {
    const dt = this.dt;
    const s = dt / 1000;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const kind = this.pKind[i]!;
      if (kind === FREE) continue;
      const p = this.pSprites[i]!;
      const age = (this.pAge[i] = this.pAge[i]! + dt);
      if (age < 0) continue;
      const life = this.pLife[i]!;
      if (age >= life) {
        this.pKind[i] = FREE;
        p.visible = false;
        continue;
      }
      const u = age / life;
      this.pVy[i] = this.pVy[i]! + this.pGravity[i]! * s;
      this.pX[i] = this.pX[i]! + this.pVx[i]! * s;
      this.pY[i] = this.pY[i]! + this.pVy[i]! * s;
      p.visible = true;
      p.position.set(this.pX[i]!, this.pY[i]!);
      const scale = this.pScale[i]!;
      switch (kind) {
        case SPARK:
          p.alpha = 1 - u;
          p.scale.set(scale * 0.7, scale * (0.55 - 0.3 * u));
          break;
        case DOT:
          p.alpha = u < 0.15 ? u / 0.15 : 1 - (u - 0.15) / 0.85;
          p.scale.set(scale);
          break;
        case RING:
          p.alpha = 1 - u;
          p.scale.set(scale * (0.3 + 1.6 * u));
          break;
        case FLARE:
          p.alpha = 1 - u * u;
          p.scale.set(scale * (0.85 + 0.3 * Math.sin(u * Math.PI)));
          break;
        case FLAKE:
          p.alpha = 1 - u;
          p.rotation += this.pSpin[i]! * s;
          p.scale.set(scale);
          break;
      }
    }
  }
}

/** Rings start small and spread to about twice their key's width. */
function ringScaleFor(key: KeyRect): number {
  return Math.min(0.9, Math.max(0.3, (key.width * 1.1) / 128));
}

/**
 * The perspective grid floor, in an event's colours, fading out towards the
 * horizon by itself (the backdrop's floor has a sprite over it for that, which
 * would also darken the cover if the arenas used one).
 */
function drawFloor(g: Graphics, width: number, hitY: number, across: number, acrossAlpha: number, depthColor: number, depthAlpha: number): void {
  g.clear();
  const horizon = hitY * 0.28;
  const depth = hitY - horizon;
  const fadeTo = horizon + depth * 0.72;
  const visible = (y: number) => Math.min(1, Math.max(0, (y - horizon) / (fadeTo - horizon)));
  for (let k = 0; k < 18; k++) {
    const y = horizon + depth / (1 + k * 0.28);
    const a = visible(y);
    if (a > 0.01) g.moveTo(0, y).lineTo(width, y).stroke({ width: 1, color: across, alpha: acrossAlpha * a });
  }
  const vanishX = width / 2;
  const spacing = Math.max(36, width / 26);
  const segments = 6;
  for (let i = -40; i <= 40; i++) {
    const xBottom = vanishX + i * spacing;
    for (let k = 0; k < segments; k++) {
      const t0 = (k / segments) * 0.8;
      const t1 = ((k + 1) / segments) * 0.8;
      const y0 = hitY - depth * t0;
      const y1 = hitY - depth * t1;
      const a = visible((y0 + y1) / 2);
      if (a <= 0.01) continue;
      g.moveTo(xBottom + (vanishX - xBottom) * t0, y0)
        .lineTo(xBottom + (vanishX - xBottom) * t1, y1)
        .stroke({ width: 1, color: depthColor, alpha: depthAlpha * a });
    }
  }
}

/** Spotlight's star, or Freestyle's sparkle, `r` px from its centre. */
function drawIcon(g: Graphics, kind: MapEventKind, r: number, color: number): void {
  g.clear();
  if (kind === 'spotlight') {
    const points: number[] = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const radius = i % 2 ? r * 0.45 : r;
      points.push(Math.cos(a) * radius, Math.sin(a) * radius);
    }
    g.poly(points).stroke({ width: 1.8, color, join: 'round' });
  } else {
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const inner = r * 0.35;
      g.moveTo(Math.cos(a) * inner, Math.sin(a) * inner).lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.stroke({ width: 1.8, color, cap: 'round' });
  }
}

/** The label that rides on a warning band: the event's icon and name on a dark pill. */
function makePill(kind: MapEventKind): Container {
  const look = LOOK[kind];
  const pill = new Container();
  const text = new Text({
    text: kind === 'spotlight' ? 'SPOTLIGHT ×2' : 'FREESTYLE',
    style: { fontFamily: FONT_DISPLAY, fontSize: 12, fontWeight: '700', letterSpacing: 3, fill: look.light },
  });
  const icon = new Graphics();
  drawIcon(icon, kind, 7, look.light);
  const w = Math.ceil(text.width) + 50;
  const bg = new Graphics().roundRect(0, 0, w, 32, 16).fill({ color: BACKGROUND, alpha: 0.88 }).stroke({ width: 1, color: look.main });
  icon.position.set(20, 16);
  text.position.set(34, 8);
  pill.addChild(bg, icon, text);
  pill.visible = false;
  return pill;
}

/** The glow behind the keyboard, as the backdrop has it, in another colour. */
function halfGlowTexture(color: string): Texture {
  return canvasTexture(128, 64, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, color);
    g.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 64);
  });
}

/** A light shining down from a point: narrow at the top, wide and faint at the bottom. */
function coneTexture(): Texture {
  return canvasTexture(128, 256, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, 'rgba(255,232,180,0.34)');
    g.addColorStop(0.8, 'rgba(255,232,180,0.04)');
    g.addColorStop(1, 'rgba(255,232,180,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(58, 0);
    ctx.lineTo(70, 0);
    ctx.lineTo(128, 256);
    ctx.lineTo(0, 256);
    ctx.closePath();
    ctx.fill();
  });
}

/** An ellipse outline, for the rings hits and presses send along the hit line. */
function ringTexture(): Texture {
  return canvasTexture(128, 40, (ctx) => {
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(64, 20, 60, 17, 0, 0, Math.PI * 2);
    ctx.stroke();
  });
}

/** A four-pointed star with a soft glow, for the glints on Spotlight notes. */
function glintTexture(): Texture {
  return canvasTexture(20, 20, (ctx) => {
    ctx.shadowColor = 'rgba(255,214,120,0.9)';
    ctx.shadowBlur = 4;
    ctx.fillStyle = '#fff6d8';
    ctx.beginPath();
    ctx.moveTo(10, 1);
    ctx.lineTo(11.6, 8.4);
    ctx.lineTo(19, 10);
    ctx.lineTo(11.6, 11.6);
    ctx.lineTo(10, 19);
    ctx.lineTo(8.4, 11.6);
    ctx.lineTo(1, 10);
    ctx.lineTo(8.4, 8.4);
    ctx.closePath();
    ctx.fill();
  });
}

/** Gold lightning along the edge of a held Spotlight note, stretched to its length. */
function crackleTexture(): Texture {
  return canvasTexture(12, 80, (ctx) => {
    ctx.shadowColor = 'rgba(255,196,67,0.95)';
    ctx.shadowBlur = 4;
    ctx.strokeStyle = '#fff6d8';
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const points = [6, 0, 2, 8, 9, 16, 3, 25, 10, 33, 4, 42, 9, 51, 2, 59, 8, 68, 5, 80];
    ctx.moveTo(points[0]!, points[1]!);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i]!, points[i + 1]!);
    ctx.stroke();
  });
}

/** A Freestyle ribbon: clear at the top, bright where it leaves the key; tinted where it's used. */
function ribbonTexture(): Texture {
  return canvasTexture(16, 64, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(255,255,255,0.9)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(0, 0, 16, 64, [6, 6, 0, 0]);
    ctx.fill();
  });
}
