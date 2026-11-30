import { Application, Container, Graphics, NineSliceSprite, Sprite, Text, Texture } from 'pixi.js';
import type { CompiledChart, PlayNote } from '../map/compile';
import type { JudgeEvent, Judgment, JudgeStats } from '../judge/Judge';
import type { KeyRange } from '../range/keyRange';
import { displayRange, keyboardDisplayRange, layoutKeyboard, type KeyboardLayout } from './keyboardLayout';
import { POPUP_LIFE_MS, pickLevel, popupPose, type PopupPose, type PopupSlot } from './judgmentPopup';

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
}

const COLORS = {
  background: 0x0b0d14,
  laneGuide: 0x1a1f2e,
  hitLine: 0xe2e8f0,
  right: 0x38bdf8,
  left: 0xf472b6,
  noHand: 0xa78bfa,
  accompaniment: 0x4b5368,
  missed: 0x2a2f3d,
  whiteKey: 0xe8ebf3,
  blackKey: 0x161a24,
  pressedWhite: 0x7dd3fc,
  pressedBlack: 0x0ea5e9,
  hint: 0xfde68a,
  soundingWhite: 0xb8c0d4,
  soundingBlack: 0x3b4254,
  /** Keys shown for the part that the player's keyboard doesn't have. */
  offWhite: 0x454c5e,
  offBlack: 0x0f121a,
  offLane: 0xf87171,
} as const;

const JUDGMENT_STYLE: Record<Judgment, { label: string; color: number }> = {
  perfect: { label: 'PERFECT', color: 0x7dd3fc },
  great: { label: 'GREAT', color: 0x86efac },
  good: { label: 'GOOD', color: 0xfde68a },
  meh: { label: 'MEH', color: 0xfdba74 },
  miss: { label: 'MISS', color: 0xf87171 },
};

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
/** Judgment labels are rendered once at this size and scaled to fit the keys. */
const LABEL_FONT_SIZE = 24;
/** Labels beyond this many on screen at once reuse the oldest. */
const MAX_POPUPS = 24;
/** Notes stay drawn this long after their start has passed the hit line (song ms). */
const TRAIL_MS = 150;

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

/**
 * PixiJS gameplay view: notes fall onto a keyboard. When the player's MIDI
 * keyboard has been measured, the on-screen keyboard is exactly its keys (so
 * lanes line up with the physical keys); otherwise it's zoomed to the chart.
 * Imperative and allocation-free per frame (pooled sprites); React never
 * renders during play.
 */
export class Renderer {
  private readonly lanes = new Graphics();
  private readonly notesLayer = new Container();
  private readonly keysLayer = new Container();
  private readonly popupLayer = new Container();
  private readonly hud = new Container();
  private readonly hitLine = new Sprite(Texture.WHITE);
  private readonly noteTexture: Texture;
  private readonly pool: NineSliceSprite[] = [];
  private readonly keySprites = new Map<number, Sprite>();
  private readonly sounding = new Set<number>();

  private readonly labelTextures: Record<Judgment, Texture>;
  private readonly popups: Popup[] = [];
  private readonly pose: PopupPose = { rise: 0, dx: 0, alpha: 0, scale: 0, rotation: 0 };
  /** Labels are drawn at LABEL_FONT_SIZE × this, so they shrink on narrow keys. */
  private labelScale = 1;

  private readonly comboText: Text;
  private readonly scoreText: Text;
  private readonly waitText: Text;
  private lastStatsVersion = Number.NaN;

  private chart: CompiledChart | null = null;
  /** What the player's keyboard sends right now, or null if unknown. */
  private keyboard: KeyRange | null = null;
  private layout: KeyboardLayout | null = null;
  private hitY = 0;
  private keyboardHeight = 0;

  static async create(host: HTMLElement): Promise<Renderer> {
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
    const shape = new Graphics().roundRect(0, 0, 16, 16, 5).fill(0xffffff);
    this.noteTexture = app.renderer.generateTexture(shape);
    shape.destroy();

    this.labelTextures = renderLabels(app);
    this.comboText = new Text({ text: '', style: { fontFamily: FONT, fontSize: 56, fontWeight: '800', fill: 0xffffff } });
    this.scoreText = new Text({ text: '', style: { fontFamily: FONT, fontSize: 18, fontWeight: '600', fill: 0xcbd5e1, align: 'right' } });
    this.waitText = new Text({ text: 'Play the highlighted keys', style: { fontFamily: FONT, fontSize: 16, fontWeight: '600', fill: COLORS.hint } });
    for (const t of [this.comboText, this.waitText]) t.anchor.set(0.5);
    this.scoreText.anchor.set(1, 0);
    this.hud.addChild(this.comboText, this.scoreText, this.waitText);

    this.hitLine.tint = COLORS.hitLine;
    this.hitLine.alpha = 0.85;

    app.stage.addChild(this.lanes, this.notesLayer, this.keysLayer, this.hitLine, this.popupLayer, this.hud);
    app.renderer.on('resize', this.relayout);
    this.relayout();
  }

  setChart(chart: CompiledChart | null): void {
    this.chart = chart;
    this.lastStatsVersion = Number.NaN;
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
   * Throws the judgment's label up from the key it judged, so each note of a
   * chord gets its own. A label that would overlap a live one is thrown from
   * a level higher (see pickLevel).
   */
  flashJudgment(event: JudgeEvent): void {
    const key = this.layout?.keys.get(event.note);
    if (!key) return;
    const now = performance.now();
    const texture = this.labelTextures[event.judgment];
    const scale = this.labelScale;
    const halfWidth = (texture.width * scale) / 2;
    const labelHeight = texture.height * scale;
    const x = key.x + key.width / 2;
    const level = pickLevel(this.popups, now, x, halfWidth);

    const p = this.acquirePopup();
    p.active = true;
    p.bornMs = now;
    p.x = x;
    p.y = this.hitY - labelHeight / 2 - 4 - level * labelHeight * 0.9;
    p.halfWidth = halfWidth;
    p.level = level;
    p.apexPx = Math.min(90, Math.max(40, this.hitY * 0.12));
    p.drift = Math.random() * 2 - 1;
    p.miss = event.judgment === 'miss';
    p.sprite.texture = texture;
    p.sprite.visible = true;
  }

  render(frame: FrameState): void {
    let used = 0;
    this.sounding.clear();
    const { chart, layout } = this;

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
        const inset = key.black ? 1 : Math.max(1.5, key.width * 0.08);

        const sprite = this.acquire(used++);
        sprite.x = key.x + inset;
        sprite.y = yBottom - height;
        sprite.width = Math.max(4, key.width - inset * 2);
        sprite.height = height;
        this.paintNote(sprite, n, frame.judgmentOf);
      }
    }
    for (let i = used; i < this.pool.length; i++) this.pool[i]!.visible = false;

    this.paintKeys(frame);
    this.paintPopups();
    this.paintHud(frame);
  }

  destroy(): void {
    this.app.renderer.off('resize', this.relayout);
    this.app.destroy(true, { children: true });
    this.noteTexture.destroy(true);
    for (const texture of Object.values(this.labelTextures)) texture.destroy(true);
  }

  private acquire(index: number): NineSliceSprite {
    let sprite = this.pool[index];
    if (!sprite) {
      sprite = new NineSliceSprite({ texture: this.noteTexture, leftWidth: 5, rightWidth: 5, topHeight: 5, bottomHeight: 5 });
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
      sprite.rotation = pose.rotation;
      sprite.alpha = pose.alpha;
    }
  }

  private paintNote(sprite: NineSliceSprite, n: PlayNote, judgmentOf: FrameState['judgmentOf']): void {
    if (n.role === 'accompaniment') {
      sprite.tint = COLORS.accompaniment;
      sprite.alpha = 0.55;
      return;
    }
    const judgment = judgmentOf(n.playerIndex);
    if (judgment === 'miss') {
      sprite.tint = COLORS.missed;
      sprite.alpha = 0.9;
      return;
    }
    sprite.tint = n.hand === 'L' ? COLORS.left : n.hand === 'R' ? COLORS.right : COLORS.noHand;
    sprite.alpha = judgment ? 0.35 : 1; // hit notes dim once played
  }

  private paintKeys(frame: FrameState): void {
    for (const [note, sprite] of this.keySprites) {
      const black = this.layout?.keys.get(note)?.black ?? false;
      if (frame.pressed.has(note)) sprite.tint = black ? COLORS.pressedBlack : COLORS.pressedWhite;
      else if (frame.hint.has(note)) sprite.tint = COLORS.hint;
      else if (this.sounding.has(note)) sprite.tint = black ? COLORS.soundingBlack : COLORS.soundingWhite;
      else sprite.tint = this.restTint(note, black);
    }
  }

  private restTint(note: number, black: boolean): number {
    const kb = this.keyboard;
    if (kb && (note < kb.low || note > kb.high)) return black ? COLORS.offBlack : COLORS.offWhite;
    return black ? COLORS.blackKey : COLORS.whiteKey;
  }

  private paintHud(frame: FrameState): void {
    const { width } = this.app.screen;
    if (frame.statsVersion !== this.lastStatsVersion) {
      this.lastStatsVersion = frame.statsVersion;
      const stats = frame.getStats();
      this.comboText.text = stats && stats.combo >= 2 ? `${stats.combo}` : '';
      this.scoreText.text = stats
        ? `${stats.points.toLocaleString()}\n${(stats.accuracy * 100).toFixed(2)}%`
        : '';
    }
    this.comboText.alpha = 0.9;
    this.waitText.visible = frame.waiting;
    this.scoreText.position.set(width - 20, 16);
  }

  private readonly relayout = (): void => {
    const { width, height } = this.app.screen;
    this.keyboardHeight = Math.round(Math.min(150, Math.max(70, height * 0.17)));
    this.hitY = height - this.keyboardHeight;

    const margin = 12;
    const range = this.keyboard
      ? keyboardDisplayRange(this.keyboard, this.chart?.playerRange ?? null)
      : displayRange(this.chart?.range ?? { low: 48, high: 83 });
    this.layout = layoutKeyboard(range.low, range.high, width - margin * 2, margin);
    this.labelScale = Math.min(22, Math.max(11, this.layout.whiteWidth * 0.55)) / LABEL_FONT_SIZE;

    this.buildKeys(height);
    this.drawLanes(height);

    this.hitLine.position.set(0, this.hitY - 2);
    this.hitLine.width = width;
    this.hitLine.height = 3;

    this.comboText.position.set(width / 2, this.hitY * 0.32);
    this.waitText.position.set(width / 2, this.hitY - 22);
  };

  private buildKeys(height: number): void {
    for (const sprite of this.keySprites.values()) sprite.destroy();
    this.keySprites.clear();
    if (!this.layout) return;

    const sorted = [...this.layout.keys.values()].sort((a, b) => Number(a.black) - Number(b.black)); // whites first, blacks on top
    for (const key of sorted) {
      const sprite = new Sprite(Texture.WHITE);
      sprite.x = key.x + (key.black ? 0 : 0.5);
      sprite.y = this.hitY;
      sprite.width = key.black ? key.width : key.width - 1;
      sprite.height = key.black ? this.keyboardHeight * 0.62 : height - this.hitY;
      sprite.tint = this.restTint(key.note, key.black);
      this.keysLayer.addChild(sprite);
      this.keySprites.set(key.note, sprite);
    }
  }

  /**
   * Faint guide at every C so the eye can find octaves while notes fall, and a
   * tinted band over lanes the player's keyboard doesn't have.
   */
  private drawLanes(height: number): void {
    this.lanes.clear();
    const { layout, keyboard } = this;
    if (!layout) return;
    const laneHeight = height - this.keyboardHeight;
    for (const key of layout.keys.values()) {
      if (key.note % 12 !== 0) continue;
      this.lanes.rect(key.x, 0, 1, laneHeight).fill(COLORS.laneGuide);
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
 * One texture per judgment label, rendered once so popups are plain sprites
 * (no text re-rendering mid-song). A dark outline keeps them readable over notes.
 */
function renderLabels(app: Application): Record<Judgment, Texture> {
  const resolution = Math.max(2, app.renderer.resolution); // labels pop in slightly larger than 1:1
  const render = (j: Judgment): Texture => {
    const { label, color } = JUDGMENT_STYLE[j];
    const text = new Text({
      text: label,
      style: {
        fontFamily: FONT,
        fontSize: LABEL_FONT_SIZE,
        fontWeight: '800',
        fill: color,
        letterSpacing: 1,
        stroke: { color: COLORS.background, width: 5, join: 'round' },
      },
    });
    const texture = app.renderer.generateTexture({ target: text, resolution });
    text.destroy();
    return texture;
  };
  return { perfect: render('perfect'), great: render('great'), good: render('good'), meh: render('meh'), miss: render('miss') };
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
