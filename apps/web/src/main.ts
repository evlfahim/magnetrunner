import { createGame } from '@magnetrunner/core';

/**
 * Step 1 shell: proves the web app can import and instantiate the core
 * package. Later steps replace this with the Canvas2D renderer + input
 * adapter reading core state.
 */
const game = createGame();
const status = document.getElementById('status');
const canvas = document.getElementById('game') as HTMLCanvasElement | null;
const ctx = canvas?.getContext('2d') ?? null;

if (ctx && canvas) {
  ctx.fillStyle = '#11151f';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#7fd1ff';
  ctx.font = '24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${game.name} v${game.version}`, canvas.width / 2, canvas.height / 2);
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillStyle = '#cfd8e3';
  ctx.fillText(`fixed timestep: ${game.fixedDt.toFixed(4)}s`, canvas.width / 2, canvas.height / 2 + 28);
}

if (status) {
  status.textContent = `${game.name} core loaded (v${game.version}) — renderer arrives in step 9`;
}