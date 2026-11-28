import { armarTicket, type Order } from '@blackstation/shared';
import { ApiHttpError, type PrintApi } from './api/client';
import type { Logger } from './lib/log';
import { ticketABytes } from './printer/escpos';
import type { EstadoImpresora, Impresora, MotivoFueraDeLinea } from './printer/types';

/** Espera después de errores de red o de la API seguidos. */
export const ESPERAS_ERROR_MS = [3_000, 6_000, 12_000, 30_000] as const;
/** Espera después de un 401 (PRINT_KEY inválida). */
export const ESPERA_CLAVE_INVALIDA_MS = 60_000;

export type PrintLoopOptions = {
  api: PrintApi;
  impresora: Impresora;
  pollMs: number;
  log: Logger;
  /** Default: `ticketABytes(armarTicket(order))`. */
  armarBytes?: (order: Order) => Buffer;
};

export type PrintLoop = {
  /** Corre el primer ciclo ya y encadena los siguientes. */
  start(): void;
  /** No arranca más ciclos; espera que termine el que está en curso. */
  stop(): Promise<void>;
  /** Un ciclo; devuelve cuántos ms esperar hasta el próximo. */
  runCycle(): Promise<number>;
};

type EstadoApi = 'desconocido' | 'ok' | 'sin_conexion' | 'clave_invalida';

const MOTIVO_TEXTO: Record<MotivoFueraDeLinea, string> = {
  tapa_abierta: 'tapa abierta',
  sin_papel: 'sin papel',
  error: 'error',
};

function describirImpresora(estado: EstadoImpresora): string {
  if (estado.tipo === 'lista') return 'impresora lista';
  if (estado.tipo === 'sin_conexion') {
    return estado.motivo ? `impresora sin conexión: ${estado.motivo}` : 'impresora sin conexión';
  }
  const motivo = estado.motivos.map((m) => MOTIVO_TEXTO[m]).join(', ') || 'motivo desconocido';
  return `impresora fuera de línea: ${motivo}`;
}

function describirErrorApi(error: unknown): string {
  if (error instanceof ApiHttpError) {
    return `HTTP ${error.status}${error.code ? ` ${error.code}` : ''}`;
  }
  return error instanceof Error ? error.message : String(error);
}

const defaultArmarBytes = (order: Order) => ticketABytes(armarTicket(order));

export function createPrintLoop({
  api,
  impresora,
  pollMs,
  log,
  armarBytes = defaultArmarBytes,
}: PrintLoopOptions): PrintLoop {
  /** Impresos con `ack` fallido: en el próximo ciclo solo se manda el `ack`. */
  const pendientesAck = new Set<string>();
  let erroresSeguidos = 0;
  let estadoApi: EstadoApi = 'desconocido';
  let ultimoEstadoImpresora = '';
  let detenido = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let enCurso: Promise<unknown> | null = null;

  function registrarImpresora(descripcion: string, error = false): void {
    if (descripcion === ultimoEstadoImpresora) return;
    ultimoEstadoImpresora = descripcion;
    if (error) log.error(descripcion);
    else log.info(descripcion);
  }

  function apiOk(): void {
    if (estadoApi === 'sin_conexion' || estadoApi === 'clave_invalida') {
      log.info('conexión recuperada');
    }
    estadoApi = 'ok';
    erroresSeguidos = 0;
  }

  function falloApi(error: unknown): number {
    if (error instanceof ApiHttpError && error.status === 401) {
      if (estadoApi !== 'clave_invalida') {
        log.error('PRINT_KEY inválida (401): revisar PRINT_KEY del print server y de la API');
      }
      estadoApi = 'clave_invalida';
      erroresSeguidos = 0;
      return ESPERA_CLAVE_INVALIDA_MS;
    }
    if (estadoApi !== 'sin_conexion') {
      log.error(`sin conexión con la API (${describirErrorApi(error)})`);
    }
    estadoApi = 'sin_conexion';
    const espera = ESPERAS_ERROR_MS[Math.min(erroresSeguidos, ESPERAS_ERROR_MS.length - 1)];
    erroresSeguidos += 1;
    return espera ?? pollMs;
  }

  /** `true` si se puede seguir con el próximo pedido; si no, la espera hasta el próximo ciclo. */
  async function ack(order: Order): Promise<true | number> {
    try {
      await api.ack(order._id);
      pendientesAck.delete(order._id);
      return true;
    } catch (error) {
      const yaNoVa =
        error instanceof ApiHttpError &&
        (error.status === 404 || (error.status === 409 && error.code === 'NOT_CONFIRMED'));
      if (yaNoVa) {
        apiOk();
        log.info(`#${order.numero} (${order._id}) ack rechazado: ${describirErrorApi(error)}`);
        pendientesAck.delete(order._id);
        return true;
      }
      return falloApi(error);
    }
  }

  async function runCycle(): Promise<number> {
    let orders: Order[];
    try {
      orders = await api.getQueue();
    } catch (error) {
      return falloApi(error);
    }
    apiOk();

    const enCola = new Set(orders.map((o) => o._id));
    for (const id of pendientesAck) {
      if (!enCola.has(id)) pendientesAck.delete(id);
    }

    for (const order of orders) {
      // Al cerrar: termina el ticket en curso, pero no arranca otro.
      if (detenido) break;

      if (!pendientesAck.has(order._id)) {
        const estado = await impresora.estado();
        registrarImpresora(describirImpresora(estado), estado.tipo !== 'lista');
        if (estado.tipo !== 'lista') return pollMs;

        try {
          await impresora.imprimir(armarBytes(order));
        } catch (error) {
          const detalle = error instanceof Error ? error.message : String(error);
          registrarImpresora(`error de impresión en #${order.numero}: ${detalle}`, true);
          return pollMs;
        }
        log.info(`#${order.numero} (${order._id}) impreso`);
        pendientesAck.add(order._id);
      }

      const resultado = await ack(order);
      if (resultado !== true) return resultado;
    }

    return pollMs;
  }

  async function cicloSeguro(): Promise<number> {
    try {
      return await runCycle();
    } catch (error) {
      // No debería pasar (todo se atrapa adentro); el proceso no termina por esto.
      log.error(`error inesperado: ${error instanceof Error ? error.message : String(error)}`);
      return ESPERAS_ERROR_MS[ESPERAS_ERROR_MS.length - 1] ?? pollMs;
    }
  }

  function programar(ms: number): void {
    timer = setTimeout(() => {
      timer = null;
      const ciclo = cicloSeguro();
      enCurso = ciclo;
      void ciclo.then((espera) => {
        enCurso = null;
        if (!detenido) programar(espera);
      });
    }, ms);
  }

  return {
    start() {
      if (timer || enCurso || detenido) return;
      programar(0);
    },
    async stop() {
      detenido = true;
      if (timer) clearTimeout(timer);
      timer = null;
      await enCurso;
    },
    runCycle,
  };
}
