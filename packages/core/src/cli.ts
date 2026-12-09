/**
 * Headless CLI bot (step 14).
 *
 * Usage:
 *   npm run sim -- --seed 42 --ticks 3000
 *   npm run sim -- --seed 42 --ticks 3000 --daily
 *
 * Plays a seeded run with the pull-policy autoplayer and prints a summary:
 * seed, score, best combo, distance, ticks, and survival status. The bot is
 * the same deterministic policy used by the level-fairness regression test,
 * so a passing CLI run and a passing test agree by construction.
 */

import {
  createGame,
  createMemoryStorage,
  dailySeedForDate,
  runBot,
} from './index.js';
import type { BotRunResult } from './index.js';

interface CliOptions {
  seed: number;
  ticks: number;
  daily: boolean;
}

function printUsage(): void {
  console.log(`MagnetRunner headless sim bot

Usage:
  npm run sim -- --seed <N> --ticks <N> [--daily]

Options:
  --seed <N>   World seed (uint32). Default: 1
  --ticks <N>  Fixed ticks to simulate. Default: 3000
  --daily      Use today's daily seed (UTC) instead of --seed
  --help       Show this help
`);
}

function parseArgs(argv: readonly string[]): CliOptions | null {
  let seed = 1;
  let ticks = 3000;
  let daily = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      printUsage();
      return null;
    }
    if (arg === '--daily') {
      daily = true;
      continue;
    }
    if (arg === '--seed' || arg === '--ticks') {
      const value = argv[i + 1];
      if (value === undefined) {
        console.error(`error: ${arg} requires a value`);
        return null;
      }
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed <= 0) {
        console.error(`error: ${arg} requires a positive integer, got "${value}"`);
        return null;
      }
      if (arg === '--seed') seed = parsed >>> 0;
      else ticks = parsed;
      i += 1;
      continue;
    }
    console.error(`error: unknown argument "${arg}"`);
    printUsage();
    return null;
  }

  return { seed, ticks, daily };
}

function main(): number {
  const argv = process.argv.slice(2);
  const options = parseArgs(argv);
  if (options === null) return argv.includes('--help') || argv.includes('-h') ? 0 : 1;

  const seed = options.daily ? dailySeedForDate(new Date()) : options.seed;
  const storage = createMemoryStorage();
  const game = createGame({ seed, storage });

  const started = Date.now();
  const result: BotRunResult = runBot(game, options.ticks);
  const elapsedMs = Date.now() - started;

  console.log(`MagnetRunner sim bot (seed ${result.seed})`);
  console.log(`  ticks:     ${result.ticks} (budget ${options.ticks})`);
  console.log(`  score:     ${result.score}`);
  console.log(`  bestCombo: ${result.bestCombo}`);
  console.log(`  distance:  ${result.distance.toFixed(1)} world units`);
  console.log(`  status:    ${result.survived ? 'survived' : 'died'}`);
  console.log(`  bestScore: ${game.state.bestScore}`);
  console.log(`  elapsed:   ${elapsedMs}ms (${(elapsedMs / Math.max(1, result.ticks)).toFixed(3)}ms/tick)`);

  // Sanity: the sim ran the requested budget (or died earlier) and the
  // score is a finite non-negative integer.
  if (
    !Number.isFinite(result.score) ||
    result.score < 0 ||
    result.ticks > options.ticks
  ) {
    console.error('error: sim produced an invalid result');
    return 1;
  }
  return 0;
}

process.exit(main());