import { Application, CanvasSource, Container, FillGradient, Graphics, NineSliceSprite, Sprite, Text, Texture } from 'pixi.js';
import { countBeatProgress, countNumber } from '../clock/countdown';
import type { CompiledChart, PlayNote } from '../map/compile';
import type { FreeNoteEvent, JudgeEvent, Judgment, JudgeStats } from '../judge/Judge';
import type { MapColors } from '../map/types';
import type { KeyRange } from '../range/keyRange';
import { displayRange, keyboardDisplayRange, layoutKeyboard, type KeyboardLayout } from './keyboardLayout';
import { POPUP_LIFE_MS, pickLevel, popupPose, type PopupPose, type PopupSlot } from './judgmentPopup';
import { DEFAULT_HAND_COLORS, handColors, hexNumber, rimColor, type HandColors } from './noteColors';
import { canvasTexture, verticalTexture, withAlpha } from './canvasTexture';
import { EventFx } from './EventFx';
import { ghostAlpha } from './eventVisuals';

export interface FrameState {
  nowMs: number;
  scrollMs: number;
  /** Keys the player is holding down. */
  pressed: ReadonlySet<number>;
  /** Keys of the chord wait mode is holding for. */
  hint: ReadonlySet<number>;
  judgmentOf: (playerIndex: number) => Judgment | undefined;
  /** Changes whenever the judge records something; stats are only rebuilt then. */
  statsVersion: number;
  getStats: () => JudgeStats | null;
  waiting: boolean;
  /** Survival health, 0…1; NaN hides the health bar (other modes). */
  health: number;
  /** Wall-clock ms left in the count before a paused run goes on; NaN when there's no count. */
  countdownMs: number;
}

/** What the HUD shows about the song: set when a run starts or its settings change, never per frame. */
export interface SongHud {
  title: string;
  composer?: string;
  /** Mode, hands and speed, e.g. "Practice · Right hand · 75%". */
  mods: string;
}

const COLORS = {
  background: 0x020206,
  right: 0x22e8ff,
  left: 0xff2bd6,
  noHand: 0x8b5cff,
  /** Pressed keys that didn't hit a note. */
  extraPress: 0xb9a4ff,
  whiteKey: 0x24243a,
  blackKey: 0x06060c,
  blackRim: 0x34345a,
  keyGap: 0x3a3a5c,
  hint: 0xffe27a,
  soundingWhite: 0x3a3a5a,
  soundingBlack: 0x1e1e34,
  /** Keys shown for the part that the player's keyboard doesn't have. */
  offWhite: 0x121220,
  offBlack: 0x030305,
  offLane: 0xff4d6d,
  lane: 0x8b5cff,
  gridAcross: 0xff2bd6,
  gridDepth: 0x8b5cff,
  eq: 0xff2bd6,
  progress: 0x8b5cff,
  muted: 0x7a7aa3,
  /** Survival health: plenty, getting low, nearly gone. */
  healthHigh: 0x22e8ff,
  healthMid: 0x8b5cff,
  healthLow: 0xff3d6e,
} as const;

/** How strongly the song's cover shows behind the notes (0…1): dim, so the notes stay easy to read. */
const COVER_ALPHA = 0.3;

/** Survival health bar size (px) and how fast the shown level catches up with the real one (per frame). */
const HEALTH_BAR = { width: 220, height: 4, ease: 0.18 } as const;

/** CSS colours for the textures drawn once on a canvas. */
const NOTE_LOOKS = {
  right: { fill: '#22e8ff', rim: '#b6faff', glow: 0.8 },
  left: { fill: '#ff2bd6', rim: '#ffc4f4', glow: 0.8 },
  noHand: { fill: '#8b5cff', rim: '#d6c8ff', glow: 0.8 },
  accompaniment: { fill: '#5a5a7a', rim: '#8a8aa8', glow: 0 },
  missed: { fill: '#2a2a3d', rim: '#3c3c55', glow: 0 },
} as const;
type NoteLook = keyof typeof NOTE_LOOKS;

const JUDGMENT_STYLE: Record<Judgment, { label: string; fill: string; glow: string }> = {
  perfect: { label: 'PERFECT', fill: '#eaffff', glow: '#22e8ff' },
  great: { label: 'GREAT', fill: '#ddffea', glow: '#3dff9a' },
  good: { label: 'GOOD', fill: '#fff6cc', glow: '#ffd23d' },
  meh: { label: 'MEH', fill: '#ffe2cc', glow: '#ff8a3d' },
  miss: { label: 'MISS', fill: '#ffd6de', glow: '#ff3d6e' },
};

const FONT_DISPLAY = 'Orbitron, "Segoe UI", system-ui, sans-serif';
const FONT_UI = 'Outfit, "Segoe UI", system-ui, sans-serif';
/** Judgment labels are rendered once at this size and scaled to fit the keys. */
const LABEL_FONT_SIZE = 24;
/** Labels beyond this many on screen at once reuse the oldest. */
const MAX_POPUPS = 24;
/** Notes stay drawn this long after their start has passed the hit line (song ms). */
const TRAIL_MS = 150;
/** Room around a note's body for its glow, baked into the note textures. */
const NOTE_PAD = 10;
const NOTE_RADIUS = 6;
/** How strongly Freestyle's ghost notes show (they breathe around this). */
const GHOST_ALPHA = 0.3;
/** Spotlight notes wear a gold edge and glow over their hand's colour. */
const SPOTLIGHT_RIM = '#ffd36b';
const SPOTLIGHT_GLOW = '#ffc443';

/** A judgment label thrown up from the key it judged. */
interface Popup extends PopupSlot {
  sprite: Sprite;
  /** Where it was thrown from (its centre). */
  y: number;
  apexPx: number;
  /** -1…1: sideways drift and tilt. */
  drift: number;
  miss: boolean;
}

/** The sprites of one key: the key itself, its rim (black keys), and the light it throws up the lane when pressed. */
interface KeySprites {
  key: Sprite;
  rim: Sprite | null;
  beam: Sprite;
  black: boolean;
}

/**
 * PixiJS gameplay view: notes fall onto a keyboard. When the player's MIDI
 * keyboard has been measured, the on-screen keyboard is exactly its keys (so
 * lanes line up with the physical keys); otherwise it's zoomed to the chart.
 * Imperative and allocation-free per frame (pooled sprites, textures made
 * once); React never renders during play.
 */
export class Renderer {
  private readonly backdrop = new Container();
  private readonly lanes = new Graphics();
  private readonly laneGuides = new Container();
  private readonly notesLayer = new Container();
  private readonly beamsLayer = new Container();
  private readonly keysLayer = new Container();
  private readonly popupLayer = new Container();
  private readonly hud = new Container();
  private readonly floor = new Graphics();
  private readonly glow: Sprite;
  private readonly floorFade: Sprite;
  private readonly eqBars = new Container();
  private readonly hitLine: Sprite;
  private readonly progressTrack = new Sprite(Texture.WHITE);
  private readonly progressFill = new Sprite(Texture.WHITE);
  private readonly healthTrack = new Sprite(Texture.WHITE);
  private readonly healthFill = new Sprite(Texture.WHITE);
  /** The level the health bar shows; eases towards FrameState.health. NaN while hidden. */
  private shownHealth = Number.NaN;
  /** The song's cover, dimmed behind the notes (see setCover); hidden when the song has none. */
  private readonly coverSprite = new Sprite(Texture.EMPTY);
  private coverTexture: Texture | null = null;
  private coverUrl: string | null = null;
  /** Bumped by every setCover, so a cover that finishes loading late can't replace a newer one. */
  private coverToken = 0;
  private destroyed = false;

  private readonly noteTextures: Record<NoteLook, Texture>;
  private readonly eventTextures: EventNoteTextures;
  /** Run events: arenas, warning bands, banner and tile effects. */
  private readonly fx = new EventFx();
  private readonly fadeDown: Texture;
  private readonly fadeUp: Texture;
  private readonly beamTexture: Texture;
  private readonly keyShadeTexture: Texture;
  private readonly hitLineTexture: Texture;
  private readonly glowTexture: Texture;
  private readonly pool: NineSliceSprite[] = [];
  private readonly keySprites = new Map<number, KeySprites>();
  private readonly sounding = new Set<number>();
  /** Colour of the hand whose note each held key just hit; cleared when the key is let go. */
  private readonly keyColor = new Map<number, number>();
  /** The hands' colours: the song's own (map.meta.colors) or Klavi's cyan and pink. */
  private handFills: HandColors = { ...DEFAULT_HAND_COLORS };

  private readonly labelTextures: Record<Judgment, Texture>;
  /** The label a Freestyle ghost note played as written throws up. */
  private readonly asWrittenTexture: Texture;
  private readonly popups: Popup[] = [];
  private readonly pose: PopupPose = { rise: 0, dx: 0, alpha: 0, scale: 0, rotation: 0 };
  /** Labels are drawn at LABEL_FONT_SIZE × this, so they shrink on narrow keys. */
  private labelScale = 1;

  private readonly comboText: Text;
  /** The combo in gold, faded in over comboText during a Spotlight. */
  private readonly comboGold: Text;
  private readonly comboLabel: Text;
  /** Under the combo during a Freestyle, which never breaks it. */
  private readonly comboHeld: Text;
  /** Notes played in the Freestyle running now. */
  private readonly freeCountText: Text;
  private shownFreeCount = -1;
  /** Next to the score: ×2 during a Spotlight, PAUSED during a Freestyle. */
  private readonly badgeX2: Container;
  private readonly badgePaused: Container;
  private readonly scoreText: Text;
  private readonly accuracyText: Text;
  private readonly waitText: Text;
  private readonly titleText: Text;
  private readonly composerText: Text;
  private readonly modsText: Text;
  private readonly escText: Text;
  private lastStatsVersion = Number.NaN;
  /** The count before a paused run goes on: its number, and "GET READY" under it. */
  private readonly countText: Text;
  private readonly countLabel: Text;
  /** The number countText shows (0 while hidden), so its text changes only when the number does. */
  private shownCount = 0;

  private chart: CompiledChart | null = null;
  /** What the player's keyboard sends right now, or null if unknown. */
  private keyboard: KeyRange | null = null;
  private layout: KeyboardLayout | null = null;
  private hitY = 0;
  private keyboardHeight = 0;

  static async create(host: HTMLElement): Promise<Renderer> {
    await loadFonts();
    const app = new Application();
    await app.init({
      resizeTo: host,
      background: COLORS.background,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });
    host.appendChild(app.canvas);
    return new Renderer(app);
  }

  private constructor(readonly app: Application) {
    this.noteTextures = {
      right: noteTexture(NOTE_LOOKS.right),
      left: noteTexture(NOTE_LOOKS.left),
      noHand: noteTexture(NOTE_LOOKS.noHand),
      accompaniment: noteTexture(NOTE_LOOKS.accompaniment),
      missed: noteTexture(NOTE_LOOKS.missed),
    };
    this.eventTextures = {
      goldRight: goldNote(NOTE_LOOKS.right.fill),
      goldLeft: goldNote(NOTE_LOOKS.left.fill),
      goldNoHand: goldNote(NOTE_LOOKS.noHand.fill),
      ghostRight: ghostTexture(NOTE_LOOKS.right.fill),
      ghostLeft: ghostTexture(NOTE_LOOKS.left.fill),
      ghostNoHand: ghostTexture(NOTE_LOOKS.noHand.fill),
    };
    this.fadeDown = verticalTexture([[0, 1], [1, 0]]);
    this.fadeUp = verticalTexture([[0, 0], [1, 1]]);
    this.beamTexture = verticalTexture([[0, 0], [0.45, 0.12], [1, 1]]);
    this.keyShadeTexture = canvasTexture(4, 64, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 0, 64);
      g.addColorStop(0, 'rgba(255,255,255,0.12)');
      g.addColorStop(0.08, 'rgba(255,255,255,0)');
      g.addColorStop(0.84, 'rgba(0,0,0,0)');
      g.addColorStop(0.9, 'rgba(139,92,255,0.22)');
      g.addColorStop(1, 'rgba(0,0,0,0.35)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 4, 64);
    });
    this.hitLineTexture = canvasTexture(4, 40, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 0, 40);
      g.addColorStop(0, 'rgba(255,43,214,0)');
      g.addColorStop(0.45, 'rgba(255,43,214,0.16)');
      g.addColorStop(0.62, 'rgba(34,232,255,0.55)');
      g.addColorStop(0.7, 'rgba(34,232,255,0.9)');
      g.addColorStop(0.82, 'rgba(34,232,255,0.25)');
      g.addColorStop(1, 'rgba(34,232,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 4, 40);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 27, 4, 3);
    });
    this.glowTexture = canvasTexture(128, 64, (ctx) => {
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(139,92,255,0.28)');
      g.addColorStop(1, 'rgba(139,92,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 64);
    });

    this.glow = new Sprite(this.glowTexture);
    this.floorFade = new Sprite(this.fadeDown);
    this.floorFade.tint = COLORS.background;
    // The cover goes over the floor (its fade would cut a hard edge into the picture) and under everything else.
    this.coverSprite.alpha = COVER_ALPHA;
    this.coverSprite.visible = false;
    this.backdrop.addChild(this.glow, this.floor, this.floorFade, this.coverSprite, this.eqBars, this.fx.arena);
    this.hitLine = new Sprite(this.hitLineTexture);

    this.labelTextures = renderLabels(app);
    this.asWrittenTexture = renderLabel(app, 'AS WRITTEN', '#eaffff', '#22e8ff', 0.7);
    const shadow = (color: string, blur: number, alpha: number) => ({ color, blur, alpha, distance: 0, angle: 0 });
    this.comboText = new Text({
      text: '',
      style: {
        fontFamily: FONT_DISPLAY,
        fontSize: 82,
        fontWeight: '900',
        fontStyle: 'italic',
        padding: 24,
        fill: new FillGradient({
          type: 'linear',
          start: { x: 0, y: 0 },
          end: { x: 1, y: 0 },
          colorStops: [
            { offset: 0, color: '#22e8ff' },
            { offset: 0.5, color: '#ffffff' },
            { offset: 1, color: '#ff2bd6' },
          ],
          textureSpace: 'local',
        }),
        dropShadow: shadow('#22e8ff', 18, 0.7),
      },
    });
    this.comboGold = new Text({
      text: '',
      style: {
        fontFamily: FONT_DISPLAY,
        fontSize: 82,
        fontWeight: '900',
        fontStyle: 'italic',
        padding: 24,
        fill: new FillGradient({
          type: 'linear',
          start: { x: 0, y: 0 },
          end: { x: 1, y: 0 },
          colorStops: [
            { offset: 0, color: '#ffc443' },
            { offset: 0.5, color: '#fff6d8' },
            { offset: 1, color: '#ff9f2e' },
          ],
          textureSpace: 'local',
        }),
        dropShadow: shadow('#ffb020', 18, 0.7),
      },
    });
    this.comboLabel = new Text({
      text: 'COMBO',
      style: { fontFamily: FONT_DISPLAY, fontSize: 13, fontWeight: '700', letterSpacing: 8, fill: 0xc9c9ee, padding: 8, dropShadow: shadow('#8b5cff', 8, 0.9) },
    });
    this.comboHeld = new Text({
      text: 'COMBO HELD',
      style: { fontFamily: FONT_DISPLAY, fontSize: 13, fontWeight: '700', letterSpacing: 8, fill: 0x9a9ac4, padding: 8 },
    });
    this.freeCountText = new Text({
      text: '',
      style: { fontFamily: FONT_DISPLAY, fontSize: 12, fontWeight: '600', letterSpacing: 3, fill: 0xe2a6f2, padding: 8 },
    });
    this.badgeX2 = hudBadge('×2', 0xffc443, 0x1a1204, true);
    this.badgePaused = hudBadge('PAUSED', 0xb98cff, 0xd6c8ff, false);
    this.scoreText = new Text({
      text: '',
      style: { fontFamily: FONT_DISPLAY, fontSize: 26, fontWeight: '700', fill: 0xffffff, padding: 12, dropShadow: shadow('#22e8ff', 10, 0.6) },
    });
    this.accuracyText = new Text({ text: '', style: { fontFamily: FONT_DISPLAY, fontSize: 14, fontWeight: '600', letterSpacing: 1, fill: COLORS.right } });
    this.waitText = new Text({ text: 'Play the highlighted keys', style: { fontFamily: FONT_UI, fontSize: 16, fontWeight: '600', fill: COLORS.hint } });
    this.titleText = new Text({ text: '', style: { fontFamily: FONT_UI, fontSize: 17, fontWeight: '600', fill: 0xffffff } });
    this.composerText = new Text({ text: '', style: { fontFamily: FONT_UI, fontSize: 13, fontWeight: '400', fill: COLORS.muted } });
    this.modsText = new Text({ text: '', style: { fontFamily: FONT_UI, fontSize: 11, fontWeight: '600', letterSpacing: 2, fill: COLORS.progress } });
    this.escText = new Text({ text: 'ESC  PAUSE', style: { fontFamily: FONT_UI, fontSize: 11, fontWeight: '600', letterSpacing: 2, fill: COLORS.muted } });
    this.countText = new Text({
      text: '',
      style: { fontFamily: FONT_DISPLAY, fontSize: 160, fontWeight: '900', fill: 0xffffff, padding: 32, dropShadow: shadow('#22e8ff', 28, 0.85) },
    });
    this.countLabel = new Text({
      text: 'GET READY',
      style: { fontFamily: FONT_DISPLAY, fontSize: 13, fontWeight: '700', letterSpacing: 8, fill: 0xc9c9ee, padding: 8, dropShadow: shadow('#8b5cff', 8, 0.9) },
    });
    this.countText.visible = false;
    this.countLabel.visible = false;
    for (const t of [this.comboText, this.comboGold, this.comboLabel, this.comboHeld, this.freeCountText, this.waitText, this.countText, this.countLabel]) {
      t.anchor.set(0.5);
    }
    for (const t of [this.scoreText, this.accuracyText, this.escText]) t.anchor.set(1, 0);
    this.progressTrack.alpha = 0.06;
    this.progressFill.tint = COLORS.progress;
    this.healthTrack.alpha = 0.1;
    this.healthTrack.height = HEALTH_BAR.height;
    this.healthTrack.width = HEALTH_BAR.width;
    this.healthFill.height = HEALTH_BAR.height;
    this.healthTrack.visible = false;
    this.healthFill.visible = false;
    this.hud.addChild(
      this.comboText,
      this.comboGold,
      this.comboLabel,
      this.comboHeld,
      this.freeCountText,
      this.badgeX2,
      this.badgePaused,
      this.scoreText,
      this.accuracyText,
      this.waitText,
      this.titleText,
      this.composerText,
      this.modsText,
      this.escText,
      this.progressTrack,
      this.progressFill,
      this.healthTrack,
      this.healthFill,
      this.fx.hud,
      this.countText, // the count goes over everything else
      this.countLabel,
    );

    app.stage.addChild(
      this.backdrop,
      this.lanes,
      this.laneGuides,
      this.fx.bands,
      this.notesLayer,
      this.fx.noteFx,
      this.beamsLayer,
      this.keysLayer,
      this.hitLine,
      this.fx.lines,
      this.fx.particles,
      this.popupLayer,
      this.hud,
    );
    app.renderer.on('resize', this.relayout);
    this.relayout();
  }

  setChart(chart: CompiledChart | null): void {
    this.chart = chart;
    this.fx.setChart(chart);
    this.shownFreeCount = -1;
    this.lastStatsVersion = Number.NaN;
    this.keyColor.clear();
    for (const p of this.popups) this.retire(p);
    this.relayout();
  }

  /** Show the player's keyboard (null = unknown: zoom to the chart instead). Relayouts only on change. */
  setKeyboard(range: KeyRange | null): void {
    const current = this.keyboard;
    if (current === range || (current && range && current.low === range.low && current.high === range.high)) return;
    this.keyboard = range;
    this.relayout();
  }

  /**
   * Colour the hands' falling notes (and the keys they light) in the song's
   * colours, map.meta.colors: the first for the right hand, the second for
   * the left; null for cyan and pink. The two note textures are baked again
   * only when the colours change.
   */
  setNoteColors(colors: MapColors | null): void {
    const fills = handColors(colors);
    if (fills.right === this.handFills.right && fills.left === this.handFills.left) return;
    this.handFills = fills;
    const ev = this.eventTextures;
    const old = [this.noteTextures.right, this.noteTextures.left, ev.goldRight, ev.goldLeft, ev.ghostRight, ev.ghostLeft];
    this.noteTextures.right = noteTexture({ fill: fills.right, rim: rimColor(fills.right), glow: 0.8 });
    this.noteTextures.left = noteTexture({ fill: fills.left, rim: rimColor(fills.left), glow: 0.8 });
    ev.goldRight = goldNote(fills.right);
    ev.goldLeft = goldNote(fills.left);
    ev.ghostRight = ghostTexture(fills.right);
    ev.ghostLeft = ghostTexture(fills.left);
    // Pooled sprites still pointing at the old textures move off them before they go.
    for (const sprite of this.pool) if (old.includes(sprite.texture)) sprite.texture = this.noteTextures.right;
    for (const texture of old) texture.destroy(true);
    this.keyColor.clear();
  }

  private handColor(note: PlayNote | undefined): number {
    if (note?.hand === 'L') return hexNumber(this.handFills.left);
    if (note?.hand === 'R') return hexNumber(this.handFills.right);
    return COLORS.noHand;
  }

  /**
   * Show the song's cover (map.meta.cover, a data URL) dimmed behind the
   * notes, or nothing with null. The picture is decoded and baked once; the
   * same cover again is a no-op.
   */
  async setCover(url: string | null): Promise<void> {
    if (url === this.coverUrl) return;
    this.coverUrl = url;
    const token = ++this.coverToken;
    if (!url) {
      this.showCover(null);
      return;
    }
    let texture: Texture;
    try {
      texture = await bakeCover(url);
    } catch {
      if (token === this.coverToken) this.showCover(null); // not a readable image: plain backdrop
      return;
    }
    if (token !== this.coverToken || this.destroyed) {
      texture.destroy(true);
      return;
    }
    this.showCover(texture);
  }

  private showCover(texture: Texture | null): void {
    this.coverTexture?.destroy(true);
    this.coverTexture = texture;
    this.coverSprite.texture = texture ?? Texture.EMPTY;
    this.coverSprite.visible = texture !== null;
    this.layoutCover();
  }

  /** The cover fills the playfield above the keyboard, cropped to keep its shape (like CSS background-size: cover). */
  private layoutCover(): void {
    const texture = this.coverTexture;
    if (!texture) return;
    const width = this.app.screen.width;
    const height = this.hitY;
    const scale = Math.max(width / texture.width, height / texture.height);
    this.coverSprite.width = texture.width * scale;
    this.coverSprite.height = texture.height * scale;
    this.coverSprite.position.set((width - this.coverSprite.width) / 2, (height - this.coverSprite.height) / 2);
  }

  /** The song line at the top left. Rebuilds text, so call it when a run starts or its settings change. */
  setSongHud(info: SongHud | null): void {
    this.titleText.text = info?.title ?? '';
    this.composerText.text = info?.composer ?? '';
    this.modsText.text = info?.mods.toUpperCase() ?? '';
    this.layoutSongHud();
  }

  /**
   * Throws the judgment's label up from the key it judged, so each note of a
   * chord gets its own. A label that would overlap a live one is thrown from
   * a level higher (see pickLevel). A hit also colours the key in its hand's colour.
   */
  flashJudgment(event: JudgeEvent): void {
    const key = this.layout?.keys.get(event.note);
    if (!key) return;
    if (event.judgment !== 'miss') this.keyColor.set(event.note, this.handColor(this.chart?.player[event.playerIndex]));
    this.throwLabel(key.x + key.width / 2, this.labelTextures[event.judgment], event.judgment === 'miss');

    if (this.chart?.player[event.playerIndex]?.event === 'spotlight') {
      if (event.judgment === 'miss') this.fx.spotlightMiss(key);
      else this.fx.spotlightHit(event.judgment, key);
    }
  }

  /** A Freestyle ghost note played as written: it fills in and turns to dust, with a label like a judgment's. */
  flashAsWritten(event: FreeNoteEvent): void {
    const key = this.layout?.keys.get(event.note);
    if (!key) return;
    const color = this.handColor(this.chart?.player[event.playerIndex]);
    this.keyColor.set(event.note, color);
    this.fx.asWritten(event.playerIndex, key, color);
    this.throwLabel(key.x + key.width / 2, this.asWrittenTexture, false);
  }

  /** The player's own note during a Freestyle: a ripple along the line and a ribbon of light up its lane. */
  flashFreestyle(note: number): void {
    const key = this.layout?.keys.get(note);
    if (key) this.fx.freestylePress(note, key);
  }

  /** Throws a label up from x on the hit line, a level higher if it would overlap a live one (see pickLevel). */
  private throwLabel(x: number, texture: Texture, miss: boolean): void {
    const now = performance.now();
    const scale = this.labelScale;
    const halfWidth = (texture.width * scale) / 2;
    const labelHeight = texture.height * scale;
    const level = pickLevel(this.popups, now, x, halfWidth);

    const p = this.acquirePopup();
    p.active = true;
    p.bornMs = now;
    p.x = x;
    p.y = this.hitY - labelHeight / 2 - 4 - level * labelHeight * 0.8;
    p.halfWidth = halfWidth;
    p.level = level;
    p.apexPx = Math.min(90, Math.max(40, this.hitY * 0.12));
    p.drift = Math.random() * 2 - 1;
    p.miss = miss;
    p.sprite.texture = texture;
    p.sprite.visible = true;
  }

  render(frame: FrameState): void {
    let used = 0;
    this.sounding.clear();
    const { chart, layout, fx } = this;
    fx.frame(frame.nowMs, frame.scrollMs, frame.pressed);
    this.paintEventMix();

    if (chart && layout) {
      const pxPerMs = this.hitY / frame.scrollMs;
      const windowStart = frame.nowMs - TRAIL_MS;
      const windowEnd = frame.nowMs + frame.scrollMs;
      const notes = chart.notes;

      for (let i = firstPossiblyVisible(notes, windowStart - chart.maxNoteMs); i < notes.length; i++) {
        const n = notes[i]!;
        if (n.timeMs > windowEnd) break;
        if (n.role === 'accompaniment' && n.timeMs <= frame.nowMs && frame.nowMs < n.endMs) this.sounding.add(n.note);
        if (n.endMs < windowStart) continue;
        const key = layout.keys.get(n.note);
        if (!key) continue;

        const yBottom = this.hitY - (n.timeMs - frame.nowMs) * pxPerMs;
        const yTop = this.hitY - (n.endMs - frame.nowMs) * pxPerMs;
        const height = Math.max(8, yBottom - yTop - 2);
        const inset = key.black ? 1 : Math.max(1.5, key.width * 0.1);

        // The sprite is bigger than the note by NOTE_PAD on every side: that margin holds the glow.
        const sprite = this.acquire(used++);
        const noteWidth = Math.max(4, key.width - inset * 2);
        sprite.x = key.x + inset - NOTE_PAD;
        sprite.y = yBottom - height - NOTE_PAD;
        sprite.width = noteWidth + NOTE_PAD * 2;
        sprite.height = height + NOTE_PAD * 2;
        const judgment = n.role === 'player' ? frame.judgmentOf(n.playerIndex) : undefined;
        const spotlight = n.event === 'spotlight' && n.role === 'player';
        // A hit Spotlight note whose key is still down burns down at the line instead of dimming.
        const held = spotlight && judgment !== undefined && judgment !== 'miss' && frame.nowMs < n.endMs && frame.pressed.has(n.note);
        this.paintNote(sprite, n, judgment, held);
        if (spotlight && (judgment === undefined || held)) fx.spotlightNote(n.playerIndex, key.x + inset, yBottom - height, noteWidth, height, judgment === undefined, held);
      }
    }
    for (let i = used; i < this.pool.length; i++) this.pool[i]!.visible = false;
    fx.endNotes();

    this.paintKeys(frame);
    this.paintPopups();
    this.paintHud(frame);
  }

  destroy(): void {
    this.destroyed = true;
    this.coverToken++;
    this.app.renderer.off('resize', this.relayout);
    this.app.destroy(true, { children: true });
    this.coverTexture?.destroy(true);
    this.coverTexture = null;
    this.fx.destroy();
    const textures = [
      ...Object.values(this.noteTextures),
      ...Object.values(this.eventTextures),
      ...Object.values(this.labelTextures),
      this.asWrittenTexture,
      this.fadeDown,
      this.fadeUp,
      this.beamTexture,
      this.keyShadeTexture,
      this.hitLineTexture,
      this.glowTexture,
    ];
    for (const texture of textures) texture.destroy(true);
  }

  private acquire(index: number): NineSliceSprite {
    let sprite = this.pool[index];
    if (!sprite) {
      const slice = NOTE_PAD + NOTE_RADIUS;
      sprite = new NineSliceSprite({ texture: this.noteTextures.right, leftWidth: slice, rightWidth: slice, topHeight: slice, bottomHeight: slice });
      this.pool.push(sprite);
      this.notesLayer.addChild(sprite);
    }
    sprite.visible = true;
    return sprite;
  }

  /** A free popup, or the oldest one when all are in use. */
  private acquirePopup(): Popup {
    let oldest: Popup | undefined;
    for (const p of this.popups) {
      if (!p.active) return p;
      if (!oldest || p.bornMs < oldest.bornMs) oldest = p;
    }
    if (oldest && this.popups.length >= MAX_POPUPS) return oldest;
    const sprite = new Sprite();
    sprite.anchor.set(0.5);
    sprite.visible = false;
    this.popupLayer.addChild(sprite);
    const p: Popup = { sprite, active: false, bornMs: 0, x: 0, y: 0, halfWidth: 0, level: 0, apexPx: 0, drift: 0, miss: false };
    this.popups.push(p);
    return p;
  }

  private retire(p: Popup): void {
    p.active = false;
    p.sprite.visible = false;
  }

  private paintPopups(): void {
    const now = performance.now();
    const pose = this.pose;
    for (const p of this.popups) {
      if (!p.active) continue;
      const age = now - p.bornMs;
      if (age >= POPUP_LIFE_MS) {
        this.retire(p);
        continue;
      }
      popupPose(age, p.apexPx, p.drift, p.miss, pose);
      const { sprite } = p;
      sprite.position.set(p.x + pose.dx, p.y - pose.rise);
      sprite.scale.set(this.labelScale * pose.scale);
      sprite.rotation = pose.rotation - 0.07; // a slight forward lean, like the combo
      sprite.alpha = pose.alpha;
    }
  }

  private paintNote(sprite: NineSliceSprite, n: PlayNote, judgment: Judgment | undefined, held: boolean): void {
    if (n.role === 'accompaniment') {
      sprite.texture = this.noteTextures.accompaniment;
      sprite.alpha = 0.45;
      return;
    }
    const ev = this.eventTextures;
    const hand = n.hand;
    if (n.event === 'freestyle') {
      // A ghost, breathing; once played as written it fills in with its hand's colour and fades back.
      const playedAt = this.fx.freePlayedAt(n.playerIndex);
      if (Number.isNaN(playedAt)) {
        sprite.texture = hand === 'L' ? ev.ghostLeft : hand === 'R' ? ev.ghostRight : ev.ghostNoHand;
        sprite.alpha = ghostAlpha(GHOST_ALPHA, this.fx.now, n.id * 0.37);
      } else {
        sprite.texture = hand === 'L' ? this.noteTextures.left : hand === 'R' ? this.noteTextures.right : this.noteTextures.noHand;
        sprite.alpha = Math.max(0.22, 1 - (this.fx.now - playedAt) / 700);
      }
      return;
    }
    if (judgment === 'miss') {
      sprite.texture = this.noteTextures.missed;
      sprite.alpha = 0.9;
      return;
    }
    if (n.event === 'spotlight') sprite.texture = hand === 'L' ? ev.goldLeft : hand === 'R' ? ev.goldRight : ev.goldNoHand;
    else sprite.texture = hand === 'L' ? this.noteTextures.left : hand === 'R' ? this.noteTextures.right : this.noteTextures.noHand;
    sprite.alpha = judgment && !held ? 0.22 : 1; // hit notes dim once played
  }

  /**
   * Fades the backdrop, hit line and HUD between their usual look and the
   * running event's (EventFx eases the mixes). Alphas only: nothing is rebuilt.
   */
  private paintEventMix(): void {
    const spot = this.fx.spotMix;
    const free = this.fx.freeMix;
    this.glow.alpha = 1 - spot;
    this.floor.alpha = (1 - spot) * (1 - 0.7 * free);
    this.eqBars.alpha = (1 - spot) * (1 - 0.4 * free);
    this.hitLine.alpha = 1 - Math.max(spot, free);
    const comboDim = 1 - 0.68 * free;
    this.comboText.alpha = (1 - spot) * comboDim;
    this.comboGold.alpha = spot * comboDim;
    this.comboLabel.alpha = 1 - free;
    this.comboHeld.alpha = free;
    this.comboHeld.visible = this.comboLabel.visible && free > 0;
    this.scoreText.alpha = 1 - 0.45 * free;
    this.accuracyText.alpha = 1 - 0.45 * free;
    this.badgeX2.visible = spot > 0;
    this.badgeX2.alpha = spot;
    this.badgePaused.visible = free > 0;
    this.badgePaused.alpha = free;
    const count = this.fx.freeCount;
    if (count !== this.shownFreeCount) {
      this.shownFreeCount = count;
      this.freeCountText.text = count === 1 ? '1 NOTE PLAYED' : `${count} NOTES PLAYED`;
    }
    this.freeCountText.visible = free > 0 && count > 0;
    this.freeCountText.alpha = free;
  }

  /** The ×2 and PAUSED badges sit just left of the score. */
  private layoutBadges(): void {
    const right = this.app.screen.width - 30 - this.scoreText.width - 10;
    for (const badge of [this.badgeX2, this.badgePaused]) badge.position.set(Math.round(right - badge.width), 23);
  }

  private paintKeys(frame: FrameState): void {
    for (const [note, sprites] of this.keySprites) {
      const { key, beam, black } = sprites;
      if (frame.pressed.has(note)) {
        const color = this.keyColor.get(note) ?? COLORS.extraPress;
        key.tint = color;
        beam.tint = color;
        beam.visible = true;
        continue;
      }
      if (this.keyColor.has(note)) this.keyColor.delete(note);
      beam.visible = false;
      if (frame.hint.has(note)) key.tint = COLORS.hint;
      else if (this.sounding.has(note)) key.tint = black ? COLORS.soundingBlack : COLORS.soundingWhite;
      else key.tint = this.restTint(note, black);
    }
  }

  private restTint(note: number, black: boolean): number {
    const kb = this.keyboard;
    if (kb && (note < kb.low || note > kb.high)) return black ? COLORS.offBlack : COLORS.offWhite;
    return black ? COLORS.blackKey : COLORS.whiteKey;
  }

  private paintHud(frame: FrameState): void {
    if (frame.statsVersion !== this.lastStatsVersion) {
      this.lastStatsVersion = frame.statsVersion;
      const stats = frame.getStats();
      const combo = stats && stats.combo >= 2 ? stats.combo : 0;
      this.comboText.text = combo ? `${combo}` : '';
      this.comboGold.text = this.comboText.text;
      this.comboLabel.visible = combo > 0;
      this.scoreText.text = stats ? stats.score.toLocaleString() : '';
      this.accuracyText.text = stats ? `${(stats.accuracy * 100).toFixed(2)}%` : '';
      this.layoutBadges();
    }
    this.waitText.visible = frame.waiting;
    const duration = this.chart?.durationMs ?? 0;
    const progress = duration > 0 ? Math.min(1, Math.max(0, frame.nowMs / duration)) : 0;
    this.progressFill.width = this.app.screen.width * progress;
    this.paintHealth(frame.health);
    this.paintCount(frame.countdownMs);
  }

  /** The count before a paused run goes on: each number punches in on its tick and fades as the next one nears. */
  private paintCount(leftMs: number): void {
    const number = countNumber(leftMs);
    const visible = number > 0;
    this.countText.visible = visible;
    this.countLabel.visible = visible;
    if (!visible) {
      this.shownCount = 0;
      return;
    }
    if (number !== this.shownCount) {
      this.shownCount = number;
      this.countText.text = `${number}`;
    }
    const p = countBeatProgress(leftMs);
    const pop = Math.min(1, p / 0.2);
    this.countText.scale.set(1 + 0.4 * (1 - pop) ** 3);
    this.countText.alpha = Math.min(1, p / 0.06) * (p > 0.7 ? 1 - ((p - 0.7) / 0.3) * 0.8 : 1);
  }

  /** The survival health bar under the song line. Its colour warns as it runs low. */
  private paintHealth(health: number): void {
    const visible = !Number.isNaN(health);
    this.healthTrack.visible = visible;
    this.healthFill.visible = visible;
    if (!visible) {
      this.shownHealth = Number.NaN;
      return;
    }
    const shown = Number.isNaN(this.shownHealth) ? health : this.shownHealth + (health - this.shownHealth) * HEALTH_BAR.ease;
    this.shownHealth = Math.abs(shown - health) < 0.001 ? health : shown;
    this.healthFill.width = HEALTH_BAR.width * this.shownHealth;
    this.healthFill.tint = health > 0.5 ? COLORS.healthHigh : health > 0.25 ? COLORS.healthMid : COLORS.healthLow;
  }

  private readonly relayout = (): void => {
    const { width, height } = this.app.screen;
    this.keyboardHeight = Math.round(Math.min(150, Math.max(80, height * 0.19)));
    this.hitY = height - this.keyboardHeight;

    const range = this.keyboard
      ? keyboardDisplayRange(this.keyboard, this.chart?.playerRange ?? null)
      : displayRange(this.chart?.range ?? { low: 48, high: 83 });
    this.layout = layoutKeyboard(range.low, range.high, width, 0);
    this.labelScale = Math.min(22, Math.max(11, this.layout.whiteWidth * 0.6)) / LABEL_FONT_SIZE;

    this.drawBackdrop(width);
    this.layoutCover();
    this.buildKeys(height);
    this.drawLanes();

    const lineHeight = this.hitLineTexture.height;
    this.hitLine.position.set(0, this.hitY - 28.5);
    this.hitLine.width = width;
    this.hitLine.height = lineHeight;

    const comboSize = Math.round(Math.min(86, Math.max(44, this.hitY * 0.17)));
    if (this.comboText.style.fontSize !== comboSize) this.comboText.style.fontSize = comboSize;
    if (this.comboGold.style.fontSize !== comboSize) this.comboGold.style.fontSize = comboSize;
    this.comboText.position.set(width / 2, this.hitY * 0.27);
    this.comboGold.position.set(width / 2, this.hitY * 0.27);
    this.comboLabel.position.set(width / 2, this.hitY * 0.27 + comboSize * 0.62);
    this.comboHeld.position.set(width / 2, this.hitY * 0.27 + comboSize * 0.62);
    this.freeCountText.position.set(width / 2, this.hitY * 0.27 + comboSize * 0.62 + 26);
    this.fx.layout(width, this.hitY);
    this.waitText.position.set(width / 2, this.hitY - 40);
    const countSize = Math.round(Math.min(180, Math.max(88, this.hitY * 0.3)));
    if (this.countText.style.fontSize !== countSize) this.countText.style.fontSize = countSize;
    this.countText.position.set(width / 2, this.hitY * 0.56);
    this.countLabel.position.set(width / 2, this.hitY * 0.56 + countSize * 0.62);
    this.scoreText.position.set(width - 30, 18);
    this.accuracyText.position.set(width - 30, 54);
    this.escText.position.set(width - 30, 80);
    this.progressTrack.position.set(0, 0);
    this.progressTrack.width = width;
    this.progressTrack.height = 3;
    this.progressFill.position.set(0, 0);
    this.progressFill.height = 3;
    this.layoutSongHud();
    this.layoutBadges();
  };

  private layoutSongHud(): void {
    this.titleText.position.set(30, 22);
    this.composerText.position.set(30, 46);
    const modsY = this.composerText.text ? 72 : 50;
    this.modsText.position.set(30, modsY);
    this.healthTrack.position.set(30, modsY + 26);
    this.healthFill.position.set(30, modsY + 26);
  }

  /** The glow behind the keyboard, the grid floor running into the distance and the faint bars along the top. */
  private drawBackdrop(width: number): void {
    const hitY = this.hitY;
    this.glow.width = width * 1.3;
    this.glow.height = hitY * 0.75;
    this.glow.position.set(-width * 0.15, hitY - this.glow.height);

    // Perspective floor: lines across get closer together towards the horizon, lines in depth meet at the vanishing point.
    const floor = this.floor;
    floor.clear();
    const horizon = hitY * 0.28;
    const depth = hitY - horizon;
    for (let k = 0; k < 18; k++) {
      const t = 1 / (1 + k * 0.28);
      const y = horizon + depth * t;
      floor.moveTo(0, y).lineTo(width, y).stroke({ width: 1, color: COLORS.gridAcross, alpha: 0.2 });
    }
    const vanishX = width / 2;
    const spacing = Math.max(36, width / 26);
    for (let i = -40; i <= 40; i++) {
      const xBottom = vanishX + i * spacing;
      floor
        .moveTo(xBottom, hitY)
        .lineTo(xBottom + (vanishX - xBottom) * 0.8, hitY - depth * 0.8)
        .stroke({ width: 1, color: COLORS.gridDepth, alpha: 0.18 });
    }
    // Fade the far end of the floor into the background.
    this.floorFade.position.set(0, horizon - 2);
    this.floorFade.width = width;
    this.floorFade.height = depth * 0.72;

    for (const child of this.eqBars.removeChildren()) child.destroy();
    const bars = Math.max(24, Math.round(width / 18));
    const barWidth = (width - 28) / bars;
    const scale = Math.min(1.2, Math.max(0.5, hitY / 500));
    for (let i = 0; i < bars; i++) {
      const bar = new Sprite(this.fadeDown);
      bar.tint = COLORS.eq;
      bar.alpha = 0.14;
      bar.position.set(14 + i * barWidth, 0);
      bar.width = Math.max(1, barWidth - 3);
      bar.height = (20 + Math.abs(Math.sin(i * 1.7) * 70 + Math.cos(i * 0.6) * 30)) * scale;
      this.eqBars.addChild(bar);
    }
  }

  private buildKeys(height: number): void {
    for (const child of this.keysLayer.removeChildren()) child.destroy();
    for (const child of this.beamsLayer.removeChildren()) child.destroy();
    this.keySprites.clear();
    const layout = this.layout;
    if (!layout) return;

    const top = this.hitY;
    const keysHeight = height - top;
    const backplate = new Sprite(Texture.WHITE);
    backplate.tint = COLORS.keyGap;
    backplate.position.set(0, top);
    backplate.width = this.app.screen.width;
    backplate.height = keysHeight;
    this.keysLayer.addChild(backplate);

    const keys = [...layout.keys.values()];
    const beamHeight = Math.min(220, this.hitY * 0.38);
    const addBeam = (x: number, w: number): Sprite => {
      const beam = new Sprite(this.beamTexture);
      beam.blendMode = 'add';
      beam.alpha = 0.5;
      beam.position.set(x, top - beamHeight);
      beam.width = w;
      beam.height = beamHeight;
      beam.visible = false;
      this.beamsLayer.addChild(beam);
      return beam;
    };

    for (const k of keys) {
      if (k.black) continue;
      const key = new Sprite(Texture.WHITE);
      key.position.set(k.x + 0.5, top);
      key.width = k.width - 1;
      key.height = keysHeight;
      key.tint = this.restTint(k.note, false);
      this.keysLayer.addChild(key);
      this.keySprites.set(k.note, { key, rim: null, beam: addBeam(k.x, k.width), black: false });
    }
    // One shading pass over all the white keys: a lit top edge and a darker lip at the front.
    const shade = new Sprite(this.keyShadeTexture);
    shade.position.set(0, top);
    shade.width = this.app.screen.width;
    shade.height = keysHeight;
    this.keysLayer.addChild(shade);

    const blackHeight = this.keyboardHeight * 0.62;
    for (const k of keys) {
      if (!k.black) continue;
      const rim = new Sprite(Texture.WHITE);
      rim.tint = COLORS.blackRim;
      rim.position.set(k.x, top);
      rim.width = k.width;
      rim.height = blackHeight;
      const key = new Sprite(Texture.WHITE);
      key.position.set(k.x + 1, top);
      key.width = Math.max(1, k.width - 2);
      key.height = blackHeight - 1;
      key.tint = this.restTint(k.note, true);
      this.keysLayer.addChild(rim, key);
      this.keySprites.set(k.note, { key, rim, beam: addBeam(k.x, k.width), black: true });
    }
  }

  /**
   * Faint guide at every C so the eye can find octaves while notes fall, and a
   * tinted band over lanes the player's keyboard doesn't have.
   */
  private drawLanes(): void {
    this.lanes.clear();
    for (const child of this.laneGuides.removeChildren()) child.destroy();
    const { layout, keyboard } = this;
    if (!layout) return;
    const laneHeight = this.hitY;
    for (const key of layout.keys.values()) {
      if (key.note % 12 !== 0) continue;
      const guide = new Sprite(this.fadeUp);
      guide.tint = COLORS.lane;
      guide.alpha = 0.4;
      guide.position.set(key.x, 0);
      guide.width = 1;
      guide.height = laneHeight;
      this.laneGuides.addChild(guide);
    }
    if (!keyboard) return;

    const first = layout.keys.get(layout.low)!;
    const last = layout.keys.get(layout.high)!;
    const lowEdge = layout.keys.get(keyboard.low);
    const highEdge = layout.keys.get(keyboard.high);
    if (lowEdge && keyboard.low > layout.low) this.offBand(first.x, lowEdge.x, lowEdge.x, laneHeight);
    if (highEdge && keyboard.high < layout.high) {
      const edge = highEdge.x + highEdge.width;
      this.offBand(edge, last.x + last.width, edge, laneHeight);
    }
  }

  /** Tinted lanes from x0 to x1, with a line where the player's keyboard ends (edgeX). */
  private offBand(x0: number, x1: number, edgeX: number, laneHeight: number): void {
    this.lanes.rect(x0, 0, x1 - x0, laneHeight).fill({ color: COLORS.offLane, alpha: 0.06 });
    this.lanes.rect(edgeX - 0.5, 0, 1, laneHeight).fill({ color: COLORS.offLane, alpha: 0.45 });
  }
}


/**
 * Waits (briefly) for the fonts the canvas text uses. Text drawn before its
 * font has loaded stays in the fallback font, so this runs before any is made.
 */
async function loadFonts(): Promise<void> {
  const fonts = globalThis.document?.fonts;
  if (!fonts) return;
  const wanted = ['italic 900 80px Orbitron', '700 26px Orbitron', '600 14px Orbitron', '600 17px Outfit', '400 13px Outfit'];
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, 2500));
  await Promise.race([Promise.all(wanted.map((f) => fonts.load(f))).then(() => undefined), timeout]).catch(() => undefined);
}

/**
 * The song's cover, baked once for the backdrop: blurred a little (it's shown
 * much bigger than it's stored, so this hides the upscaling) and darkened
 * towards the top, where the HUD text sits.
 */
async function bakeCover(url: string): Promise<Texture> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx || width === 0 || height === 0) throw new Error('unreadable cover');
  const blur = Math.max(1, Math.round(Math.max(width, height) / 400));
  ctx.filter = `blur(${blur}px)`;
  ctx.drawImage(image, -blur * 2, -blur * 2, width + blur * 4, height + blur * 4); // drawn past the edges so they stay sharp-cornered
  ctx.filter = 'none';
  const shade = ctx.createLinearGradient(0, 0, 0, height);
  shade.addColorStop(0, 'rgba(2, 2, 6, 0.6)');
  shade.addColorStop(0.35, 'rgba(2, 2, 6, 0)');
  shade.addColorStop(1, 'rgba(2, 2, 6, 0.15)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);
  return new Texture({ source: new CanvasSource({ resource: canvas }) });
}

/**
 * A falling note: a body that brightens towards its bottom edge, a light rim
 * and a glow around it, drawn into the NOTE_PAD margin. Used as a nine-slice,
 * so the rim and glow keep their size whatever the note's length.
 */
function noteTexture(look: { fill: string; rim: string; glow: number; glowColor?: string }): Texture {
  const slice = NOTE_PAD + NOTE_RADIUS;
  const width = slice * 2 + 8;
  const height = slice * 2 + 24;
  return canvasTexture(width, height, (ctx) => {
    const x = NOTE_PAD;
    const y = NOTE_PAD;
    const w = width - NOTE_PAD * 2;
    const h = height - NOTE_PAD * 2;
    if (look.glow > 0) {
      // Glow outside the note only (like a CSS box-shadow): draw it, then cut the note's shape out of it.
      ctx.save();
      ctx.shadowColor = withAlpha(look.glowColor ?? look.fill, look.glow);
      ctx.fillStyle = look.fill;
      for (const blur of [NOTE_PAD * 0.6, NOTE_PAD * 1.4]) {
        ctx.shadowBlur = blur;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, NOTE_RADIUS);
        ctx.fill();
      }
      ctx.restore();
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, NOTE_RADIUS);
      ctx.fill();
      ctx.restore();
    }
    const body = ctx.createLinearGradient(0, y, 0, y + h);
    body.addColorStop(0, withAlpha(look.fill, 0.35));
    body.addColorStop(1, withAlpha(look.fill, 0.85));
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, NOTE_RADIUS);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x + 2.5, y + 2.5, w - 5, h - 5, NOTE_RADIUS - 2);
    ctx.stroke();
    ctx.strokeStyle = look.rim;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5, NOTE_RADIUS - 0.75);
    ctx.stroke();
  });
}

/** A Freestyle ghost note: only its outline, in its hand's colour, and a hint of a body. */
function ghostTexture(fill: string): Texture {
  const slice = NOTE_PAD + NOTE_RADIUS;
  const width = slice * 2 + 8;
  const height = slice * 2 + 24;
  return canvasTexture(width, height, (ctx) => {
    const x = NOTE_PAD;
    const y = NOTE_PAD;
    const w = width - NOTE_PAD * 2;
    const h = height - NOTE_PAD * 2;
    ctx.fillStyle = withAlpha(fill, 0.08);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, NOTE_RADIUS);
    ctx.fill();
    ctx.strokeStyle = fill;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, w - 2, h - 2, NOTE_RADIUS - 1);
    ctx.stroke();
  });
}

/** The textures notes wear in run events: Spotlight's gold-edged ones and Freestyle's ghosts, for each hand. */
interface EventNoteTextures {
  goldRight: Texture;
  goldLeft: Texture;
  goldNoHand: Texture;
  ghostRight: Texture;
  ghostLeft: Texture;
  ghostNoHand: Texture;
}

const goldNote = (fill: string): Texture => noteTexture({ fill, rim: SPOTLIGHT_RIM, glow: 0.85, glowColor: SPOTLIGHT_GLOW });

/**
 * One texture per judgment label, rendered once so popups are plain sprites
 * (no text re-rendering mid-song). A dark outline keeps them readable over
 * notes; the glow is the judgment's colour.
 */
function renderLabels(app: Application): Record<Judgment, Texture> {
  const render = (j: Judgment): Texture => renderLabel(app, JUDGMENT_STYLE[j].label, JUDGMENT_STYLE[j].fill, JUDGMENT_STYLE[j].glow);
  return { perfect: render('perfect'), great: render('great'), good: render('good'), meh: render('meh'), miss: render('miss') };
}

/** One label texture, in the judgments' style; `size` scales it from a judgment's. */
function renderLabel(app: Application, label: string, fill: string, glow: string, size = 1): Texture {
  const resolution = Math.max(2, app.renderer.resolution); // labels pop in slightly larger than 1:1
  const text = new Text({
    text: label,
    style: {
      fontFamily: FONT_DISPLAY,
      fontSize: LABEL_FONT_SIZE * size,
      fontWeight: '900',
      fontStyle: 'italic',
      fill,
      letterSpacing: 2,
      padding: 14,
      stroke: { color: COLORS.background, width: 4, join: 'round' },
      dropShadow: { color: glow, blur: 12, alpha: 0.95, distance: 0, angle: 0 },
    },
  });
  const texture = app.renderer.generateTexture({ target: text, resolution });
  text.destroy();
  return texture;
}

/** A small badge beside the score: filled (×2) or outlined (PAUSED). */
function hudBadge(label: string, color: number, textColor: number, filled: boolean): Container {
  const badge = new Container();
  const text = new Text({ text: label, style: { fontFamily: filled ? FONT_DISPLAY : FONT_UI, fontSize: filled ? 13 : 11, fontWeight: filled ? '900' : '600', letterSpacing: filled ? 0 : 2, fill: textColor } });
  const w = Math.ceil(text.width) + 16;
  const h = 22;
  const bg = new Graphics().roundRect(0, 0, w, h, 6);
  if (filled) bg.fill({ color });
  else bg.fill({ color: 0x0c0618, alpha: 0.7 }).stroke({ width: 1, color, alpha: 0.6 });
  text.position.set(8, Math.round((h - text.height) / 2));
  badge.addChild(bg, text);
  badge.visible = false;
  return badge;
}

/** First index whose note could still be on screen, given notes sorted by start time. */
function firstPossiblyVisible(notes: readonly PlayNote[], fromMs: number): number {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (notes[mid]!.timeMs < fromMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
