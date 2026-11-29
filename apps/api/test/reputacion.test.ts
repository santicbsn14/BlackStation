import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, inject, vi } from 'vitest';
import { createApp } from '../src/app';
import { setClock } from '../src/lib/clock';
import { CustomerModel, OrderModel } from '../src/models';
import { recalcularReputaciones } from '../src/services/customers';
import { useTestDb } from './db';
import { authAdmin, avanzarReloj, nuevoTelefono, pedido, postOrder, prepararBase } from './pedidos';

// Reglas de reputación (§3.6) con los defaults de §3.7: 1 no-show → transferencia, 3 → bloqueado,
// 5 entregados seguidos perdonan.

useTestDb();

const app = createApp();

beforeEach(prepararBase);

afterEach(() => {
  setClock(null);
  vi.restoreAllMocks();
});

const cambiarEstado = (id: string, body: object) =>
  request(app).patch(`/api/admin/orders/${id}/estado`).set('Authorization', authAdmin).send(body);
const editarCliente = (telefono: string, body: object) =>
  request(app).patch(`/api/admin/customers/${telefono}`).set('Authorization', authAdmin).send(body);
const customer = (telefono: string) => CustomerModel.findOne({ telefono }).lean();

// Con el reloj en 21:00 y 30 min de anticipación, desde las 22:00 hay franjas de sobra aunque el
// reloj avance un poco en cada pedido.
const HORAS = ['22:00', '22:15', '22:30', '22:45', '23:00', '23:15', '23:30', '23:45', '00:00'];
let hora = 0;

/**
 * Crea y confirma un pedido del teléfono; devuelve su `_id`. Con transferencia, así lo acepta
 * también cuando el cliente ya quedó en `requiereTransferencia`.
 */
async function confirmado(telefono: string): Promise<string> {
  const res = await postOrder(
    app,
    pedido({
      cliente: { nombre: 'Ana', telefono },
      hora: HORAS[hora++ % HORAS.length],
      metodoPago: 'transferencia',
    }),
  );
  expect(res.status).toBe(201);
  const order = await OrderModel.findOne({ codigo: res.body.codigo }).lean();
  const id = order!._id.toString();
  expect((await cambiarEstado(id, { estado: 'confirmado' })).status).toBe(200);
  return id;
}

/** Finaliza pedidos en orden: `E` entregado, `N` no_retiro. Avanza el reloj 1 s entre cada uno. */
async function historial(telefono: string, secuencia: string): Promise<void> {
  for (const c of secuencia) {
    const id = await confirmado(telefono);
    avanzarReloj(1000);
    const body =
      c === 'N' ? { estado: 'cancelado', motivoCancelacion: 'no_retiro' } : { estado: 'entregado' };
    expect((await cambiarEstado(id, body)).status).toBe(200);
  }
}

describe('transiciones', () => {
  it('no_retiro → requiereTransferencia y estadoCambiadoAt', async () => {
    const telefono = nuevoTelefono();
    await historial(telefono, 'N');
    const c = await customer(telefono);
    expect(c).toMatchObject({
      estado: 'requiereTransferencia',
      noShowsVigentes: 1,
      entregadosSeguidos: 0,
      noShows: 1,
    });
    const cancelado = await OrderModel.findOne({ 'cliente.telefono': telefono }).lean();
    expect(c?.estadoCambiadoAt).toEqual(cancelado?.canceladoAt);
  });

  it('el tercer no_retiro → bloqueado', async () => {
    const telefono = nuevoTelefono();
    await historial(telefono, 'NN');
    expect((await customer(telefono))?.estado).toBe('requiereTransferencia');
    await historial(telefono, 'N');
    expect(await customer(telefono)).toMatchObject({ estado: 'bloqueado', noShowsVigentes: 3 });
  });

  it('5 entregados seguidos después → vuelve a normal', async () => {
    const telefono = nuevoTelefono();
    await historial(telefono, 'NEEEE');
    expect(await customer(telefono)).toMatchObject({
      estado: 'requiereTransferencia',
      noShowsVigentes: 1,
      entregadosSeguidos: 4,
    });
    const antes = (await customer(telefono))?.estadoCambiadoAt;
    await historial(telefono, 'E');
    const c = await customer(telefono);
    expect(c).toMatchObject({ estado: 'normal', noShowsVigentes: 0, entregadosSeguidos: 5 });
    expect(c?.estadoCambiadoAt?.getTime()).toBeGreaterThan(antes!.getTime());
  });

  it('entregar sin cambio de estado → no toca estadoCambiadoAt', async () => {
    const telefono = nuevoTelefono();
    await historial(telefono, 'EE');
    expect(await customer(telefono)).toMatchObject({
      estado: 'normal',
      entregadosSeguidos: 2,
    });
    expect((await customer(telefono))?.estadoCambiadoAt ?? null).toBeNull();
  });

  it('con estadoManual: true el estado no cambia, pero los contadores sí', async () => {
    const telefono = nuevoTelefono();
    await historial(telefono, 'E');
    await CustomerModel.updateOne({ telefono }, { $set: { estadoManual: true } });
    await historial(telefono, 'NNN');
    expect(await customer(telefono)).toMatchObject({
      estado: 'normal',
      estadoManual: true,
      noShowsVigentes: 3,
      entregadosSeguidos: 0,
    });
    expect((await customer(telefono))?.estadoCambiadoAt ?? null).toBeNull();
  });

  it('customer inexistente → no se crea', async () => {
    const telefono = nuevoTelefono();
    const id = await confirmado(telefono);
    await CustomerModel.deleteOne({ telefono });
    const res = await cambiarEstado(id, { estado: 'cancelado', motivoCancelacion: 'no_retiro' });
    expect(res.status).toBe(200);
    expect(await customer(telefono)).toBeNull();
  });

  it('cancelar manual no evalúa (no es no-show)', async () => {
    const telefono = nuevoTelefono();
    const id = await confirmado(telefono);
    await CustomerModel.updateOne({ telefono }, { $set: { estado: 'bloqueado' } });
    const res = await cambiarEstado(id, { estado: 'cancelado', motivoCancelacion: 'manual' });
    expect(res.status).toBe(200);
    expect((await customer(telefono))?.estado).toBe('bloqueado');
  });

  it('si la evaluación falla → la transición da 200 y queda el log', async () => {
    const telefono = nuevoTelefono();
    const id = await confirmado(telefono);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(CustomerModel, 'findOne').mockImplementationOnce(() => {
      throw new Error('falla forzada');
    });
    const res = await cambiarEstado(id, { estado: 'cancelado', motivoCancelacion: 'no_retiro' });
    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('cancelado');
    expect(log).toHaveBeenCalledWith(expect.stringContaining('reputación'), expect.any(Error));
    // El contador sí se sumó; la reputación queda para el próximo pedido.
    expect(await customer(telefono)).toMatchObject({ noShows: 1, estado: 'normal' });
  });

  it('POST /api/orders rechaza según el estado guardado, sin evaluar', async () => {
    const telefono = nuevoTelefono();
    await historial(telefono, 'E');
    // Bloqueado a mano en la base, sin historial que lo justifique: crear no recalcula.
    await CustomerModel.updateOne({ telefono }, { $set: { estado: 'bloqueado' } });
    const res = await postOrder(app, pedido({ cliente: { nombre: 'Ana', telefono } }));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CUSTOMER_BLOCKED');
  });
});

describe('PATCH /api/admin/customers/:telefono', () => {
  it('apagar el modo manual recalcula y devuelve el estado automático', async () => {
    const telefono = nuevoTelefono();
    await historial(telefono, 'E');
    await editarCliente(telefono, { estado: 'normal' }); // manual
    await historial(telefono, 'N');
    expect((await customer(telefono))?.estado).toBe('normal');

    const res = await editarCliente(telefono, { estadoManual: false });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      estado: 'requiereTransferencia',
      estadoManual: false,
      noShowsVigentes: 1,
      entregadosSeguidos: 0,
    });
    expect(res.body.estadoCambiadoAt).toEqual(expect.any(String));
  });

  it('estado + estadoManual: false → gana el recalculado', async () => {
    const telefono = nuevoTelefono();
    await historial(telefono, 'E');
    const res = await editarCliente(telefono, { estado: 'bloqueado', estadoManual: false });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      estado: 'normal',
      estadoManual: false,
      estadoCambiadoAt: null,
    });
  });

  it('cambio manual → estadoCambiadoAt actualizado; mismo estado → no lo toca', async () => {
    const telefono = nuevoTelefono();
    await historial(telefono, 'E');
    const res = await editarCliente(telefono, { estado: 'bloqueado' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ estado: 'bloqueado', estadoManual: true });
    expect(res.body.estadoCambiadoAt).toBe(res.body.updatedAt);

    avanzarReloj(1000);
    const otra = await editarCliente(telefono, { estado: 'bloqueado' });
    expect(otra.body.estadoCambiadoAt).toBe(res.body.estadoCambiadoAt);
    expect(otra.body.updatedAt).not.toBe(res.body.updatedAt);
  });

  it('expone los campos nuevos en el GET', async () => {
    const telefono = nuevoTelefono();
    await historial(telefono, 'EN');
    const res = await request(app)
      .get('/api/admin/customers')
      .query({ q: telefono })
      .set('Authorization', authAdmin);
    expect(res.body.customers[0]).toMatchObject({
      noShowsVigentes: 1,
      entregadosSeguidos: 0,
      estadoCambiadoAt: expect.any(String),
    });
  });
});

// Recálculo masivo: pedidos insertados directo en la colección (solo los campos que lee).

const T = {
  aTransferencia: '5493367000001',
  manual: '5493367000002',
  bloqueadoSinHistorial: '5493367000003',
  normalConEntregados: '5493367000004',
  soloCanceladosManual: '5493367000005',
};

async function prepararRecalculo(): Promise<void> {
  await CustomerModel.deleteMany({});
  const base = { nombre: 'X', nombreBusqueda: 'x' };
  await CustomerModel.insertMany([
    { ...base, telefono: T.aTransferencia },
    { ...base, telefono: T.manual, estadoManual: true },
    { ...base, telefono: T.bloqueadoSinHistorial, estado: 'bloqueado' },
    { ...base, telefono: T.normalConEntregados },
    { ...base, telefono: T.soloCanceladosManual },
  ]);
  // Uno de antes de la Etapa 06, sin los campos nuevos.
  await CustomerModel.collection.updateOne(
    { telefono: T.normalConEntregados },
    { $unset: { noShowsVigentes: '', entregadosSeguidos: '', estadoCambiadoAt: '' } },
  );

  let dia = 1;
  const fecha = () => new Date(Date.UTC(2026, 9, dia++));
  const entregado = (telefono: string) => ({
    cliente: { telefono },
    estado: 'entregado',
    entregadoAt: fecha(),
  });
  const cancelado = (telefono: string, motivoCancelacion: string) => ({
    cliente: { telefono },
    estado: 'cancelado',
    motivoCancelacion,
    canceladoAt: fecha(),
  });
  const pedidos: object[] = [
    entregado(T.aTransferencia),
    cancelado(T.aTransferencia, 'no_retiro'),
    cancelado(T.manual, 'no_retiro'),
    cancelado(T.manual, 'no_retiro'),
    cancelado(T.manual, 'no_retiro'),
    entregado(T.normalConEntregados),
    entregado(T.normalConEntregados),
    cancelado(T.soloCanceladosManual, 'manual'),
    cancelado(T.soloCanceladosManual, 'vencido'),
    cancelado(T.soloCanceladosManual, 'cliente'),
    { cliente: { telefono: T.soloCanceladosManual }, estado: 'pendiente' },
  ];
  // `codigo` y `(fecha, numero)` son únicos: cada uno con el suyo.
  await OrderModel.collection.insertMany(
    pedidos.map((p, i) => ({ ...p, codigo: `TEST${i}`, fecha: '2026-10-01', numero: i + 1 })),
  );
}

async function esperadoDespuesDelRecalculo(): Promise<void> {
  const porTelefono = async (telefono: string) => {
    const c = await customer(telefono);
    return [c?.estado, c?.noShowsVigentes, c?.entregadosSeguidos];
  };
  expect(await porTelefono(T.aTransferencia)).toEqual(['requiereTransferencia', 1, 0]);
  expect(await porTelefono(T.manual)).toEqual(['normal', 3, 0]);
  expect(await porTelefono(T.bloqueadoSinHistorial)).toEqual(['normal', 0, 0]);
  expect(await porTelefono(T.normalConEntregados)).toEqual(['normal', 0, 2]);
  expect(await porTelefono(T.soloCanceladosManual)).toEqual(['normal', 0, 0]);
  expect((await customer(T.manual))?.estadoCambiadoAt).toBeNull();
  expect((await customer(T.aTransferencia))?.estadoCambiadoAt).toEqual(expect.any(Date));
}

describe('recalcularReputaciones', () => {
  it('cambia solo lo que corresponde, no toca el estado de los manuales y cuenta bien', async () => {
    await prepararRecalculo();
    const sinCambios = await customer(T.soloCanceladosManual);

    expect(await recalcularReputaciones()).toBe(2);
    await esperadoDespuesDelRecalculo();
    // Sin nada que cambiar: ni se escribe.
    expect((await customer(T.soloCanceladosManual))?.updatedAt).toEqual(sinCambios?.updatedAt);

    // Segunda corrida: ya está todo al día.
    expect(await recalcularReputaciones()).toBe(0);
  });

  it('con reglas dadas usa esas y no las guardadas', async () => {
    await prepararRecalculo();
    const reglas = { noShowsTransferencia: 0, noShowsBloqueo: 1, entregadosParaLimpiar: 5 };
    expect(await recalcularReputaciones(reglas)).toBe(2);
    expect((await customer(T.aTransferencia))?.estado).toBe('bloqueado');
  });
});

describe('script reputacion:recalcular', () => {
  it('corre contra la base, recalcula y loguea la cantidad', async () => {
    await prepararRecalculo();
    const apiRoot = fileURLToPath(new URL('..', import.meta.url));
    const res = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'src/scripts/recalcularReputaciones.ts'],
      {
        cwd: apiRoot,
        env: {
          PATH: process.env.PATH ?? '',
          SystemRoot: process.env.SystemRoot ?? '',
          MONGODB_URI: `${inject('mongoUri')}${mongoose.connection.name}`,
        },
        encoding: 'utf8',
        timeout: 30_000,
      },
    );
    expect(res.stderr).toBe('');
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('Reputación recalculada: 2 clientes cambiaron de estado.');
    await esperadoDespuesDelRecalculo();
  });

  it('sin MONGODB_URI → sale con error y dice qué falta', () => {
    const apiRoot = fileURLToPath(new URL('..', import.meta.url));
    const res = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'src/scripts/recalcularReputaciones.ts'],
      {
        cwd: apiRoot,
        env: { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '' },
        encoding: 'utf8',
        timeout: 30_000,
      },
    );
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('MONGODB_URI');
  });
});
