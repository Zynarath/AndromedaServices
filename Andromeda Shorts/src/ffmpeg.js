// Finds and runs ffmpeg (installed separately: `pkg install ffmpeg` on Termux, or from
// https://ffmpeg.org on Windows). Set FFMPEG to its full path if it isn't on PATH.
import { spawn, spawnSync } from 'node:child_process';

export const FFMPEG = process.env.FFMPEG || 'ffmpeg';

export function hasFfmpeg() {
  try { return spawnSync(FFMPEG, ['-version'], { stdio: 'ignore' }).status === 0; } catch { return false; }
}

export function run(args, { input } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [], err = [];
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => err.push(d));
    p.on('error', reject);
    p.on('close', (code) => code === 0 ? resolve(Buffer.concat(out))
      : reject(new Error(`ffmpeg failed (${code}): ${Buffer.concat(err).toString().slice(-800)}`)));
    if (input) p.stdin.end(input); else p.stdin.end();
  });
}
