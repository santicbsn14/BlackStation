// Arma el release del print server para instalar en la notebook del local (ver README.md):
// release/print-server/ (dist + package.json mínimo + ecosystem + .env.example + script + README)
// y release/bs-print-server-<YYYY-MM-DD>.zip. Uso: `npm run pack:print` desde la raíz.
import { execFileSync, execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(app, '../..');
const release = path.join(app, 'release');
const destino = path.join(release, 'print-server');

/** Versión exacta de `serialport` instalada (en el workspace o hoisteada en la raíz). */
function versionSerialport() {
  for (const base of [app, repo]) {
    const pkg = path.join(base, 'node_modules', 'serialport', 'package.json');
    if (existsSync(pkg)) return JSON.parse(readFileSync(pkg, 'utf8')).version;
  }
  throw new Error('serialport no está instalado: correr npm install en la raíz.');
}

function fechaLocal() {
  const d = new Date();
  const dos = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}

execSync('npm run build:print', { cwd: repo, stdio: 'inherit' });

rmSync(destino, { recursive: true, force: true });
mkdirSync(path.join(destino, 'scripts'), { recursive: true });

cpSync(path.join(app, 'dist'), path.join(destino, 'dist'), { recursive: true });
for (const archivo of [
  'ecosystem.config.cjs',
  '.env.example',
  'README.md',
  'scripts/instalar-tarea.ps1',
]) {
  cpSync(path.join(app, archivo), path.join(destino, archivo));
}

const pkg = {
  name: 'bs-print-server',
  private: true,
  type: 'module',
  dependencies: { serialport: versionSerialport() },
};
writeFileSync(path.join(destino, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);

const zip = path.join(release, `bs-print-server-${fechaLocal()}.zip`);
const comillas = (p) => `'${p.replaceAll("'", "''")}'`;
execFileSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    `Compress-Archive -Path ${comillas(path.join(destino, '*'))} -DestinationPath ${comillas(zip)} -Force`,
  ],
  { stdio: 'inherit' },
);

console.log(`\nRelease listo:\n  ${destino}\n  ${zip}`);
