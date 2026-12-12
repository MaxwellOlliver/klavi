import { CanvasSource, Texture } from 'pixi.js';

/** Canvas textures are drawn at twice their size so they stay sharp on high-density screens. */
export const TEXTURE_RESOLUTION = 2;

/** A texture drawn once on a canvas (at TEXTURE_RESOLUTION), sized in CSS pixels. */
export function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = width * TEXTURE_RESOLUTION;
  canvas.height = height * TEXTURE_RESOLUTION;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(TEXTURE_RESOLUTION, TEXTURE_RESOLUTION);
    draw(ctx);
  }
  return new Texture({ source: new CanvasSource({ resource: canvas, resolution: TEXTURE_RESOLUTION }) });
}

/** A white strip whose opacity follows `stops` ([offset, alpha]) from top to bottom; tinted where it's used. */
export function verticalTexture(stops: ReadonlyArray<readonly [number, number]>): Texture {
  return canvasTexture(4, 64, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    for (const [offset, alpha] of stops) g.addColorStop(offset, `rgba(255,255,255,${alpha})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 64);
  });
}

/** A hit line: a vertical gradient with a bright core 27 px down its 40 px, stretched across the playfield. */
export function hitLineTexture(stops: ReadonlyArray<readonly [number, string]>, core: string): Texture {
  return canvasTexture(4, 40, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 40);
    for (const [offset, color] of stops) g.addColorStop(offset, color);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 40);
    ctx.fillStyle = core;
    ctx.fillRect(0, 27, 4, 3);
  });
}

/** A soft round glow, white in the middle fading out at the edge; tinted where it's used. */
export function radialTexture(size: number, innerAlpha = 1): Texture {
  return canvasTexture(size, size, (ctx) => {
    const r = size / 2;
    const g = ctx.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, `rgba(255,255,255,${innerAlpha})`);
    g.addColorStop(0.4, `rgba(255,255,255,${innerAlpha * 0.45})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  });
}

export function withAlpha(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
