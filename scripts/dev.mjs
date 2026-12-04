#!/usr/bin/env node
/**
 * Lancement de GESTOCK IT en développement avec UNE seule commande (`npm run dev` à la racine) :
 * démarre l'API (port 4000) et l'interface (port 5173) ensemble, avec des journaux préfixés,
 * puis ouvre le navigateur. Ctrl+C arrête les deux ; si l'un s'arrête, l'autre est arrêté aussi.
 *
 * Options : --no-open (ne pas ouvrir le navigateur).
 */
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const URL_APP = 'http://localhost:5173';

const services = [
  { name: 'api', color: '\x1b[36m', dir: 'backend' },
  { name: 'web', color: '\x1b[35m', dir: 'frontend' },
];

const children = [];
let stopping = false;

function prefixLines(name, color, stream, out) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) out.write(`${color}[${name}]\x1b[0m ${line}\n`);
  });
}

function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    if (c.exitCode !== null) continue;
    // Sous Windows, npm lance un sous-processus : on arrête tout l'arbre
    if (isWin) spawn('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
    else c.kill('SIGINT');
  }
  setTimeout(() => process.exit(code), 1500).unref();
}

for (const s of services) {
  const child = spawn('npm', ['run', 'dev'], { cwd: path.join(root, s.dir), shell: isWin, env: { ...process.env, FORCE_COLOR: '1' } });
  children.push(child);
  prefixLines(s.name, s.color, child.stdout, process.stdout);
  prefixLines(s.name, s.color, child.stderr, process.stderr);
  child.on('exit', (code) => {
    if (!stopping) {
      console.error(`\n[${s.name}] s'est arrêté (code ${code}) : arrêt de l'autre serveur.`);
      stopAll(code ?? 1);
    }
  });
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

/** Attend que l'API réponde, puis ouvre l'interface dans le navigateur. */
function waitForApi(tries = 60) {
  const req = request('http://localhost:4000/api/health', { timeout: 1000 }, (res) => {
    res.resume();
    if (res.statusCode === 200) {
      console.log(`\n\x1b[32m✔ GESTOCK IT est prêt : ${URL_APP}\x1b[0m  (Ctrl+C pour arrêter)\n`);
      if (!process.argv.includes('--no-open')) {
        const opener = isWin ? ['cmd', ['/c', 'start', '', URL_APP]] : process.platform === 'darwin' ? ['open', [URL_APP]] : ['xdg-open', [URL_APP]];
        spawn(opener[0], opener[1], { stdio: 'ignore', detached: true }).unref();
      }
    } else retry();
  });
  const retry = () => { if (!stopping && tries > 0) setTimeout(() => waitForApi(tries - 1), 1000); };
  req.on('error', retry);
  req.on('timeout', () => req.destroy());
  req.end();
}
waitForApi();
