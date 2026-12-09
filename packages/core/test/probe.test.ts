import { it } from 'vitest';
import { createGame, FIXED_DT } from '../src/index.js';

it('probe', () => {
  const game = createGame({ seed: 7 });
  let lastScore = game.state.score, lastCombo = game.state.combo;
  for (let i = 0; i < 1200; i++) {
    if (i % 30 === 0) game.input('flip', true);
    if (i % 30 === 20) game.input('flip', false);
    game.tick(FIXED_DT);
    const { score, combo, world } = game.state;
    if (score !== lastScore || combo !== lastCombo) {
      const cur = game.events.filter(e => e.tick === world.tick - 1);
      const types = cur.map(e => e.type).join(',');
      console.log('i', i, 'score', lastScore, '->', score, 'combo', lastCombo, '->', combo, 'world.tick', world.tick, 'curEvents', types);
      if (i > 300) break;
    }
    lastScore = score; lastCombo = combo;
    if (game.state.status === 'dead') { console.log('died at', i); break; }
  }
});
