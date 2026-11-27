import { createPrintApi } from './api/client';
import { EnvError, parseEnv, type Env } from './config/env';
import { consoleLogger as log } from './lib/log';
import { createPrintLoop } from './loop';
import { createSerialPrinter } from './printer/serial';

let env: Env;
try {
  env = parseEnv(process.env);
} catch (error) {
  if (error instanceof EnvError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}

const loop = createPrintLoop({
  api: createPrintApi({ apiUrl: env.API_URL, printKey: env.PRINT_KEY }),
  impresora: createSerialPrinter(env.PRINTER_PORT),
  pollMs: env.POLL_MS,
  log,
});

log.info(
  `print server iniciado: API ${env.API_URL}, impresora en ${env.PRINTER_PORT}, cola cada ${env.POLL_MS} ms`,
);
loop.start();

let cerrando = false;
async function cerrar(motivo: string): Promise<void> {
  if (cerrando) return;
  cerrando = true;
  log.info(`${motivo}: terminando el ticket en curso y cerrando`);
  await loop.stop();
  process.exit(0);
}

process.on('SIGINT', (signal) => void cerrar(signal));
process.on('SIGTERM', (signal) => void cerrar(signal));
// PM2 en Windows (`shutdown_with_message`): no hay señales, avisa por IPC.
process.on('message', (mensaje) => {
  if (mensaje === 'shutdown') void cerrar('shutdown');
});
