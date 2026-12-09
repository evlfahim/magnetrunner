/**
 * Canvas2D renderer for MagnetRunner (step 11).
 *
 * Read-only adapter: this module consumes a `RunState` snapshot and draws it.
 * It never imports simulation mutators (`createGame`, `tick`, `input`,
 * `restart`, `resolveTileInteraction`, `applyTileInteraction`, …) and never
 * writes to the state it is given — the step 11 test asserts both properties
 * (static import scan + a stubbed render pass leaving state unchanged).
 *
 * The renderer is deliberately dependency-light: it only needs the Canvas2D
 * context type, which the test supplies as a recording stub.
 */

import type { GameConfig, Player, RunState, Tile } from '@magnetrunner/core';

/** Minimal structural view of a Canvas2D context (stub-friendly). */
export interface RenderContext {
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  globalAlpha: number;
  font: string;
  textAlign: 'left' | 'center' | 'right';
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  arc(x: number, y: number, r: number, start: number, end: number): void;
  fill(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  stroke(): void;
  fillText(text: string, x: number, y: number): void;
}

/** Camera + palette knobs for the renderer. */
export interface RendererOptions {
  /** Canvas width in pixels. */
  width: number;
  /** Canvas height in pixels. */
  height: number;
  /** World units per pixel (1 = native). */
  scale?: number;
  /** Horizontal screen position of the player (camera keeps them here). */
  playerScreenX?: number;
  /** Vertical screen position of the ground line. */
  groundScreenY?: number;
}

export interface ResolvedRendererOptions {
  width: number;
  height: number;
  scale: number;
  playerScreenX: number;
  groundScreenY: number;
}

export function resolveRendererOptions(options: RendererOptions): ResolvedRendererOptions {
  return {
    width: options.width,
    height: options.height,
    scale: options.scale ?? 1,
    playerScreenX: options.playerScreenX ?? options.width * 0.3,
    groundScreenY: options.groundScreenY ?? options.height * 0.78,
  };
}

/** Polarity tint: north = cyan, south = magenta. */
export function polarityColor(polarity: 1 | -1): string {
  return polarity === 1 ? '#38e1ff' : '#ff5ad1';
}

/** Tile palette by kind. */
export function tileColor(tile: Tile): string {
  switch (tile.kind) {
    case 'steel':
      return '#9fb4c8';
    case 'magnet':
      return '#ffb84d';
    case 'gate':
      return tile.charge === 1 ? '#38e1ff' : '#ff5ad1';
  }
}

/**
 * Draws one frame of `state` onto `ctx`. Pure with respect to the game:
 * every read is a property access on the snapshot; nothing is written back.
 */
export function renderFrame(
  ctx: RenderContext,
  state: RunState,
  config: GameConfig,
  options: RendererOptions,
): void {
  const view = resolveRendererOptions(options);
  const { player, world, score, combo, bestScore, status } = state;

  // Camera: world x maps to screen x with the player pinned at playerScreenX.
  const camX = player.pos.x - view.playerScreenX / view.scale;
  const toScreenX = (wx: number) => (wx - camX) * view.scale;
  // World y grows downward; ground line sits at groundScreenY.
  const toScreenY = (wy: number) =>
    view.groundScreenY + (wy - config.groundY) * view.scale;

  // Background.
  ctx.fillStyle = '#0b0e14';
  ctx.fillRect(0, 0, view.width, view.height);

  // Ground line.
  ctx.strokeStyle = '#2a3142';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, view.groundScreenY);
  ctx.lineTo(view.width, view.groundScreenY);
  ctx.stroke();

  // Tiles.
  for (const tile of world.tiles) {
    const x = toScreenX(tile.pos.x - tile.size.x / 2);
    const y = toScreenY(tile.pos.y - tile.size.y / 2);
    const w = tile.size.x * view.scale;
    const h = tile.size.y * view.scale;
    if (x + w < 0 || x > view.width) continue;
    ctx.fillStyle = tileColor(tile);
    ctx.globalAlpha = tile.kind === 'gate' ? 0.85 : 1;
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 1;
    if (tile.kind === 'gate') {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, w, h);
    }
  }

  // Player: polarity-tinted disc with a flux charge ring.
  const px = toScreenX(player.pos.x);
  const py = toScreenY(player.pos.y);
  const radius = 12 * view.scale;
  ctx.fillStyle = polarityColor(player.polarity);
  ctx.beginPath();
  ctx.arc(px, py, radius, 0, Math.PI * 2);
  ctx.fill();

  // Flux meter arc around the player (0..1 charge).
  if (player.flux > 0) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(px, py, radius + 4, -Math.PI / 2, -Math.PI / 2 + player.flux * Math.PI * 2);
    ctx.stroke();
  }

  // HUD.
  ctx.fillStyle = '#cfd8e3';
  ctx.font = '16px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`score ${score}  combo x${combo}  best ${bestScore}`, 12, 24);
  ctx.fillText(`health ${player.health}`, 12, 46);
  ctx.textAlign = 'right';
  ctx.fillText(`seed ${world.seed}  dist ${Math.floor(world.distance)}`, view.width - 12, 24);

  if (status === 'dead') {
    ctx.fillStyle = '#ff5a5a';
    ctx.font = '28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('RUN OVER — press R to restart', view.width / 2, view.height / 2);
  }
}

/** Convenience: draws the player's polarity trail from recent positions. */
export function renderTrail(
  ctx: RenderContext,
  trail: readonly { x: number; y: number; polarity?: 1 | -1 }[],
  config: GameConfig,
  options: RendererOptions,
): void {
  if (trail.length < 2) return;
  const view = resolveRendererOptions(options);
  const camX = trail[0]!.x - view.playerScreenX / view.scale;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.4;
  // Polarity-tinted segments: each segment is drawn in the polarity that was
  // active when its point was recorded (step 12 juice layer).
  for (let i = 1; i < trail.length; i++) {
    const prev = trail[i - 1]!;
    const cur = trail[i]!;
    ctx.strokeStyle = polarityColor(cur.polarity ?? 1);
    ctx.beginPath();
    ctx.moveTo((prev.x - camX) * view.scale, view.groundScreenY + (prev.y - config.groundY) * view.scale);
    ctx.lineTo((cur.x - camX) * view.scale, view.groundScreenY + (cur.y - config.groundY) * view.scale);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** Type re-export so adapters can annotate player snapshots. */
export type { Player };