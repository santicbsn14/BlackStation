import type { Order, PrintAckResponse } from '@blackstation/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiHttpError, ApiNetworkError, type PrintApi } from '../src/api/client';
import type { Logger } from '../src/lib/log';
import { createPrintLoop, ESPERA_CLAVE_INVALIDA_MS } from '../src/loop';
import { ErrorImpresion, type EstadoImpresora, type Impresora } from '../src/printer/types';

const POLL_MS = 3000;

function pedido(id: string, numero: number): Order {
  return {
    _id: id,
    codigo: 'ABCD2345',
    numero,
    fecha: '2026-11-27',
    cliente: { nombre: 'Juan Pérez', telefono: '5493364123456' },
    items: [
      {
        productoId: 'p1',
        nombre: 'Lomo',
        precioUnitario: 9000,
        cantidad: 1,
        quitados: [],
        extras: [],
        subtotal: 9000,
      },
    ],
    aclaracion: null,
    slotId: 's1',
    horaRetiro: '21:30',
    metodoPago: 'retiro',
    estado: 'confirmado',
    expiresAt: null,
    total: 9000,
    confirmadoAt: '2026-11-27T23:00:00.000Z',
    entregadoAt: null,
    canceladoAt: null,
    motivoCancelacion: null,
    impresoAt: null,
    createdAt: '2026-11-27T22:59:00.000Z',
    updatedAt: '2026-11-27T23:00:00.000Z',
  };
}

const red = () => new ApiNetworkError('sin red');
const http = (status: number, code: ConstructorParameters<typeof ApiHttpError>[1]) =>
  new ApiHttpError(status, code, 'x');

/** API fake: la cola es mutable y `ack` la saca de la cola (como la real). */
function fakeApi() {
  const eventos: string[] = [];
  const state = {
    cola: [] as Order[],
    errorQueue: [] as Error[],
    errorAck: new Map<string, Error[]>(),
  };
  const api: PrintApi = {
    getQueue: vi.fn(async () => {
      eventos.push('queue');
      const error = state.errorQueue.shift();
      if (error) throw error;
      return [...state.cola];
    }),
    ack: vi.fn(async (id: string): Promise<PrintAckResponse> => {
      eventos.push(`ack:${id}`);
      const error = state.errorAck.get(id)?.shift();
      if (error) throw error;
      state.cola = state.cola.filter((o) => o._id !== id);
      return { ok: true, impresoAt: '2026-11-27T23:00:05.000Z' };
    }),
  };
  return { api, state, eventos };
}

function fakeImpresora(eventos: string[]) {
  const state = {
    estado: { tipo: 'lista' } as EstadoImpresora,
    fallarImpresion: 0,
  };
  const impresora: Impresora = {
    estado: vi.fn(async () => {
      eventos.push(`estado:${state.estado.tipo}`);
      return state.estado;
    }),
    imprimir: vi.fn(async (bytes: Buffer) => {
      eventos.push(`imprimir:${bytes.toString()}`);
      if (state.fallarImpresion > 0) {
        state.fallarImpresion -= 1;
        throw new ErrorImpresion('la impresora no confirmó la impresión');
      }
    }),
  };
  return { impresora, state };
}

function fakeLog() {
  const lineas: string[] = [];
  const log: Logger = {
    info: (m) => lineas.push(m),
    error: (m) => lineas.push(`ERROR ${m}`),
  };
  return { log, lineas };
}

function setup() {
  const { api, state: apiState, eventos } = fakeApi();
  const { impresora, state: impState } = fakeImpresora(eventos);
  const { log, lineas } = fakeLog();
  // Bytes = id del pedido, así los eventos dicen qué se imprimió.
  const loop = createPrintLoop({
    api,
    impresora,
    pollMs: POLL_MS,
    log,
    armarBytes: (o) => Buffer.from(o._id),
  });
  return { loop, api, impresora, apiState, impState, eventos, lineas };
}

describe('runCycle', () => {
  it('camino feliz: de a uno y en el orden de la cola', async () => {
    const t = setup();
    t.apiState.cola = [pedido('a', 1), pedido('b', 2)];

    expect(await t.loop.runCycle()).toBe(POLL_MS);
    expect(t.eventos).toEqual([
      'queue',
      'estado:lista',
      'imprimir:a',
      'ack:a',
      'estado:lista',
      'imprimir:b',
      'ack:b',
    ]);
    expect(t.lineas).toEqual(['impresora lista', '#1 (a) impreso', '#2 (b) impreso']);
  });

  it('cola vacía: no consulta la impresora ni loguea', async () => {
    const t = setup();
    expect(await t.loop.runCycle()).toBe(POLL_MS);
    expect(t.eventos).toEqual(['queue']);
    expect(t.lineas).toEqual([]);
  });

  it('los logs no tienen nombre ni teléfono del cliente', async () => {
    const t = setup();
    t.apiState.cola = [pedido('a', 1)];
    await t.loop.runCycle();
    expect(t.lineas.join('\n')).not.toMatch(/Juan|Pérez|549/);
  });

  it('impresora sin conexión: no imprime ni manda ack, y loguea solo el cambio', async () => {
    const t = setup();
    t.apiState.cola = [pedido('a', 1)];
    t.impState.estado = { tipo: 'sin_conexion' };

    expect(await t.loop.runCycle()).toBe(POLL_MS);
    expect(await t.loop.runCycle()).toBe(POLL_MS);
    expect(t.impresora.imprimir).not.toHaveBeenCalled();
    expect(t.api.ack).not.toHaveBeenCalled();
    expect(t.lineas).toEqual(['ERROR impresora sin conexión']);

    t.impState.estado = { tipo: 'lista' };
    await t.loop.runCycle();
    expect(t.lineas).toEqual(['ERROR impresora sin conexión', 'impresora lista', '#1 (a) impreso']);
  });

  it('impresora sin conexión con motivo: lo loguea, y de nuevo solo si cambia', async () => {
    const t = setup();
    t.apiState.cola = [pedido('a', 1)];
    t.impState.estado = { tipo: 'sin_conexion', motivo: 'Opening COM7: Access denied' };
    await t.loop.runCycle();
    await t.loop.runCycle();
    t.impState.estado = { tipo: 'sin_conexion', motivo: 'no respondió al estado' };
    await t.loop.runCycle();
    expect(t.lineas).toEqual([
      'ERROR impresora sin conexión: Opening COM7: Access denied',
      'ERROR impresora sin conexión: no respondió al estado',
    ]);
    expect(t.impresora.imprimir).not.toHaveBeenCalled();
  });

  it('impresora fuera de línea: loguea el motivo y no imprime ni manda ack', async () => {
    const t = setup();
    t.apiState.cola = [pedido('a', 1), pedido('b', 2)];
    t.impState.estado = { tipo: 'fuera_de_linea', motivos: ['tapa_abierta'] };

    await t.loop.runCycle();
    expect(t.eventos).toEqual(['queue', 'estado:fuera_de_linea']);
    expect(t.lineas).toEqual(['ERROR impresora fuera de línea: tapa abierta']);

    t.impState.estado = { tipo: 'fuera_de_linea', motivos: ['sin_papel', 'error'] };
    await t.loop.runCycle();
    t.impState.estado = { tipo: 'fuera_de_linea', motivos: [] };
    await t.loop.runCycle();
    expect(t.lineas.slice(1)).toEqual([
      'ERROR impresora fuera de línea: sin papel, error',
      'ERROR impresora fuera de línea: motivo desconocido',
    ]);
    expect(t.api.ack).not.toHaveBeenCalled();
  });

  it('error de GS r 1: sin ack, corta el ciclo y reintenta en el próximo', async () => {
    const t = setup();
    t.apiState.cola = [pedido('a', 1), pedido('b', 2)];
    t.impState.fallarImpresion = 1;

    expect(await t.loop.runCycle()).toBe(POLL_MS);
    expect(t.eventos).toEqual(['queue', 'estado:lista', 'imprimir:a']);
    expect(t.api.ack).not.toHaveBeenCalled();
    expect(t.lineas.at(-1)).toBe(
      'ERROR error de impresión en #1: la impresora no confirmó la impresión',
    );

    t.eventos.length = 0;
    await t.loop.runCycle();
    expect(t.eventos).toEqual([
      'queue',
      'estado:lista',
      'imprimir:a',
      'ack:a',
      'estado:lista',
      'imprimir:b',
      'ack:b',
    ]);
  });

  it('ack con error de red: el próximo ciclo solo manda ack, sin reimprimir', async () => {
    const t = setup();
    t.apiState.cola = [pedido('a', 1), pedido('b', 2)];
    t.apiState.errorAck.set('a', [red()]);

    expect(await t.loop.runCycle()).toBe(3000);
    expect(t.eventos).toEqual(['queue', 'estado:lista', 'imprimir:a', 'ack:a']);

    t.eventos.length = 0;
    expect(await t.loop.runCycle()).toBe(POLL_MS);
    // `a` solo ack (ni estado ni imprimir); `b` normal.
    expect(t.eventos).toEqual(['queue', 'ack:a', 'estado:lista', 'imprimir:b', 'ack:b']);
    expect(t.lineas.filter((l) => l.includes('(a) impreso'))).toHaveLength(1);
  });

  it('pendientesAck se limpia si el pedido ya no está en la cola', async () => {
    const t = setup();
    t.apiState.cola = [pedido('a', 1)];
    t.apiState.errorAck.set('a', [red()]);
    await t.loop.runCycle();

    // Se canceló (sale de la cola) y después se reimprime desde el panel (vuelve a la cola).
    t.apiState.cola = [];
    await t.loop.runCycle();
    t.apiState.cola = [pedido('a', 1)];
    t.eventos.length = 0;
    await t.loop.runCycle();
    // Ya no estaba en el set: se imprime de nuevo.
    expect(t.eventos).toEqual(['queue', 'estado:lista', 'imprimir:a', 'ack:a']);
  });

  it.each([
    ['409 NOT_CONFIRMED', http(409, 'NOT_CONFIRMED')],
    ['404 ORDER_NOT_FOUND', http(404, 'ORDER_NOT_FOUND')],
  ])('ack con %s: log, sale del set y sigue con el próximo', async (_, error) => {
    const t = setup();
    t.apiState.cola = [pedido('a', 1), pedido('b', 2)];
    t.apiState.errorAck.set('a', [error]);

    expect(await t.loop.runCycle()).toBe(POLL_MS);
    expect(t.eventos).toEqual([
      'queue',
      'estado:lista',
      'imprimir:a',
      'ack:a',
      'estado:lista',
      'imprimir:b',
      'ack:b',
    ]);
    expect(t.lineas).toContain(`#1 (a) ack rechazado: HTTP ${error.status} ${error.code}`);

    // `a` sigue en la cola de la fake (el ack falló), pero no está en el set: no queda "solo ack".
    t.eventos.length = 0;
    await t.loop.runCycle();
    expect(t.eventos).toEqual(['queue', 'estado:lista', 'imprimir:a', 'ack:a']);
  });

  it('401: log visible de PRINT_KEY y 60 s; lo loguea una sola vez', async () => {
    const t = setup();
    t.apiState.errorQueue = [http(401, 'UNAUTHORIZED'), http(401, 'UNAUTHORIZED')];

    expect(await t.loop.runCycle()).toBe(ESPERA_CLAVE_INVALIDA_MS);
    expect(await t.loop.runCycle()).toBe(ESPERA_CLAVE_INVALIDA_MS);
    expect(t.lineas).toEqual([
      'ERROR PRINT_KEY inválida (401): revisar PRINT_KEY del print server y de la API',
    ]);

    expect(await t.loop.runCycle()).toBe(POLL_MS);
    expect(t.lineas.at(-1)).toBe('conexión recuperada');
  });

  it('401 en el ack: queda pendiente y 60 s', async () => {
    const t = setup();
    t.apiState.cola = [pedido('a', 1)];
    t.apiState.errorAck.set('a', [http(401, 'UNAUTHORIZED')]);
    expect(await t.loop.runCycle()).toBe(ESPERA_CLAVE_INVALIDA_MS);
    t.eventos.length = 0;
    await t.loop.runCycle();
    expect(t.eventos).toEqual(['queue', 'ack:a']);
  });

  it('espera progresiva 3/6/12/30 s con errores de red o de la API, y vuelve a POLL_MS', async () => {
    const t = setup();
    t.apiState.errorQueue = [red(), red(), http(503, null), red(), red()];

    const esperas = [];
    for (let i = 0; i < 6; i++) esperas.push(await t.loop.runCycle());
    expect(esperas).toEqual([3000, 6000, 12000, 30000, 30000, POLL_MS]);
    expect(t.lineas).toEqual(['ERROR sin conexión con la API (sin red)', 'conexión recuperada']);

    // Arranca de nuevo desde 3 s.
    t.apiState.errorQueue = [red()];
    expect(await t.loop.runCycle()).toBe(3000);
  });
});

describe('ciclo con timers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('encadena ciclos cada POLL_MS', async () => {
    const t = setup();
    t.loop.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.api.getQueue).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(POLL_MS - 1);
    expect(t.api.getQueue).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.api.getQueue).toHaveBeenCalledTimes(2);
    await t.loop.stop();
  });

  it('los ciclos no se superponen aunque uno tarde más que POLL_MS', async () => {
    const t = setup();
    t.apiState.cola = [pedido('a', 1)];
    let terminar = () => {};
    vi.mocked(t.impresora.imprimir).mockImplementationOnce(
      () => new Promise<void>((resolve) => (terminar = resolve)),
    );

    t.loop.start();
    await vi.advanceTimersByTimeAsync(POLL_MS * 10);
    expect(t.api.getQueue).toHaveBeenCalledTimes(1);

    terminar();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.api.ack).toHaveBeenCalledWith('a');
    expect(t.api.getQueue).toHaveBeenCalledTimes(1);
    // El próximo, POLL_MS después de que terminó este.
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(t.api.getQueue).toHaveBeenCalledTimes(2);
    await t.loop.stop();
  });

  it('usa la espera progresiva entre ciclos', async () => {
    const t = setup();
    t.apiState.errorQueue = [red(), red()];
    t.loop.start();
    await vi.advanceTimersByTimeAsync(0); // 1er ciclo: falla → 3 s
    await vi.advanceTimersByTimeAsync(2999);
    expect(t.api.getQueue).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); // 2do: falla → 6 s
    expect(t.api.getQueue).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5999);
    expect(t.api.getQueue).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1); // 3ro: ok → POLL_MS
    expect(t.api.getQueue).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(t.api.getQueue).toHaveBeenCalledTimes(4);
    await t.loop.stop();
  });

  it('stop: termina el ticket en curso, no arranca otro ni programa más ciclos', async () => {
    const t = setup();
    t.apiState.cola = [pedido('a', 1), pedido('b', 2)];
    let terminar = () => {};
    vi.mocked(t.impresora.imprimir).mockImplementationOnce((bytes) => {
      t.eventos.push(`imprimir:${bytes.toString()}`);
      return new Promise<void>((resolve) => (terminar = resolve));
    });

    t.loop.start();
    await vi.advanceTimersByTimeAsync(0);
    let parado = false;
    const stop = t.loop.stop().then(() => (parado = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(parado).toBe(false);

    terminar();
    await stop;
    expect(t.eventos).toEqual(['queue', 'estado:lista', 'imprimir:a', 'ack:a']);
    await vi.advanceTimersByTimeAsync(POLL_MS * 5);
    expect(t.api.getQueue).toHaveBeenCalledTimes(1);
  });
});
