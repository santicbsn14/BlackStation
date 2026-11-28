import { SerialPort } from 'serialport';
import {
  ErrorImpresion,
  type EstadoImpresora,
  type Impresora,
  type MotivoFueraDeLinea,
} from './types';

const DLE_EOT_1 = Buffer.from([0x10, 0x04, 0x01]); // estado de la impresora
const DLE_EOT_2 = Buffer.from([0x10, 0x04, 0x02]); // motivo de fuera de línea
const GS_R_1 = Buffer.from([0x1d, 0x72, 0x01]); // estado del papel: contesta después de procesar lo anterior

const TIMEOUT_ESTADO_MS = 2_000;
const TIMEOUT_IMPRESION_MS = 15_000;
/** Con el puerto serie virtual (USB) la velocidad no se usa; con serie real es la de fábrica. */
const BAUD_RATE = 38_400;

type Puerto = {
  /** Escribe y resuelve con el callback de `write`. */
  escribir(bytes: Buffer): Promise<void>;
  /** Siguiente byte recibido, o `null` si no llega en `ms`. */
  leerByte(ms: number): Promise<number | null>;
  /** Descarta lo recibido y no leído. */
  vaciarEntrada(): Promise<void>;
};

function promesa(fn: (cb: (error?: Error | null) => void) => void): Promise<void> {
  return new Promise((resolve, reject) => fn((error) => (error ? reject(error) : resolve())));
}

/** Abre el puerto, corre `fn` y lo cierra siempre. */
async function conPuerto<T>(path: string, fn: (puerto: Puerto) => Promise<T>): Promise<T> {
  const port = new SerialPort({ path, baudRate: BAUD_RATE, autoOpen: false });
  const recibidos: number[] = [];
  let esperando: ((byte: number) => void) | null = null;

  port.on('data', (chunk: Buffer) => {
    for (const byte of chunk) {
      if (esperando) {
        const resolver = esperando;
        esperando = null;
        resolver(byte);
      } else {
        recibidos.push(byte);
      }
    }
  });
  // Sin listener, un 'error' del puerto tiraría el proceso. Los errores llegan por los callbacks.
  port.on('error', () => {});

  const puerto: Puerto = {
    async escribir(bytes) {
      // Sin `drain`: el COM virtual del TM Virtual Port Driver no soporta FlushFileBuffers
      // ("Unknown error code 50"). La confirmación real es la respuesta de la impresora
      // (DLE EOT en `estado()`, GS r 1 en `imprimir()`).
      await promesa((cb) => port.write(bytes, (error) => cb(error)));
    },
    leerByte(ms) {
      const byte = recibidos.shift();
      if (byte !== undefined) return Promise.resolve(byte);
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          esperando = null;
          resolve(null);
        }, ms);
        esperando = (b) => {
          clearTimeout(timer);
          resolve(b);
        };
      });
    },
    async vaciarEntrada() {
      await promesa((cb) => port.flush(cb));
      recibidos.length = 0;
    },
  };

  await promesa((cb) => port.open(cb));
  try {
    return await fn(puerto);
  } finally {
    if (port.isOpen) await promesa((cb) => port.close(cb)).catch(() => {});
  }
}

const bit = (byte: number, n: number) => (byte & (1 << n)) !== 0;

async function leerEstado(puerto: Puerto): Promise<EstadoImpresora> {
  await puerto.vaciarEntrada();
  await puerto.escribir(DLE_EOT_1);
  const estado = await puerto.leerByte(TIMEOUT_ESTADO_MS);
  if (estado === null) return { tipo: 'sin_conexion', motivo: 'no respondió al estado' };
  // En línea responde 0x16; el bit 3 en 1 es fuera de línea.
  if (!bit(estado, 3)) return { tipo: 'lista' };

  await puerto.escribir(DLE_EOT_2);
  const motivo = await puerto.leerByte(TIMEOUT_ESTADO_MS);
  const motivos: MotivoFueraDeLinea[] = [];
  if (motivo !== null) {
    if (bit(motivo, 2)) motivos.push('tapa_abierta');
    if (bit(motivo, 5)) motivos.push('sin_papel');
    if (bit(motivo, 6)) motivos.push('error');
  }
  return { tipo: 'fuera_de_linea', motivos };
}

/** Impresora ESC/POS en un puerto serie (COM virtual). Abre y cierra el puerto en cada uso. */
export function createSerialPrinter(path: string): Impresora {
  return {
    async estado() {
      try {
        return await conPuerto(path, leerEstado);
      } catch (error) {
        // No se pudo abrir o usar el puerto: USB desenchufado, COM inexistente u ocupado.
        return {
          tipo: 'sin_conexion',
          motivo: error instanceof Error ? error.message : String(error),
        };
      }
    },
    async imprimir(bytes) {
      try {
        await conPuerto(path, async (puerto) => {
          await puerto.vaciarEntrada();
          await puerto.escribir(bytes);
          await puerto.escribir(GS_R_1);
          const respuesta = await puerto.leerByte(TIMEOUT_IMPRESION_MS);
          if (respuesta === null) throw new ErrorImpresion('la impresora no confirmó la impresión');
        });
      } catch (error) {
        if (error instanceof ErrorImpresion) throw error;
        throw new ErrorImpresion('no se pudo escribir en el puerto', { cause: error });
      }
    },
  };
}
