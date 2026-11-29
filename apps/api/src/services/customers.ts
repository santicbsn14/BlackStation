import {
  evaluarReputacion,
  type AdminCustomersResponse,
  type Customer,
  type EstadoCustomer,
  type EventoReputacion,
  type Reputacion,
  type ResultadoReputacion,
} from '@blackstation/shared';
import type { AnyBulkWriteOperation, Types } from 'mongoose';
import { AppError } from '../lib/AppError';
import { now } from '../lib/clock';
import { escaparRegex, normalizarBusqueda } from '../lib/texto';
import { toCustomer, type CustomerLean } from '../mappers/customers';
import { toReputacion } from '../mappers/settings';
import { CustomerModel, OrderModel } from '../models';
import type { UpdateCustomerInput } from '../validators/customers';
import { findSettings } from './settings';

// §3.6 y §8.5. Mismas reglas y mensajes que `getCustomers`, `updateCustomer` y `sumarAlCustomer`
// de los mocks del front.

const MAX_CLIENTES = 50;

/**
 * §3.6: `entregados++` al entregar, `noShows++` al cancelar con `no_retiro`. Si el customer no
 * existe, no hace nada (no se crea).
 */
export async function sumarAlCustomer(
  telefono: string,
  contador: 'entregados' | 'noShows',
): Promise<void> {
  await CustomerModel.updateOne(
    { telefono },
    { $inc: { [contador]: 1 }, $set: { updatedAt: now() } },
    { timestamps: false },
  );
}

// Reglas de reputación (§3.6)

/** Historial de reputación: entregados y cancelados con `no_retiro`. */
const FILTRO_HISTORIAL = {
  $or: [
    { estado: 'entregado' as const },
    { estado: 'cancelado' as const, motivoCancelacion: 'no_retiro' as const },
  ],
};
const PROYECCION_HISTORIAL = {
  _id: 0,
  'cliente.telefono': 1,
  estado: 1,
  entregadoAt: 1,
  canceladoAt: 1,
} as const;

type PedidoHistorial = {
  cliente: { telefono: string };
  estado: string;
  entregadoAt?: Date | null;
  canceladoAt?: Date | null;
};

// El filtro ya deja solo entregados y `no_retiro`: lo que no es `entregado` es un no-show.
const toEvento = (o: PedidoHistorial): EventoReputacion =>
  o.estado === 'entregado'
    ? { tipo: 'entregado', fecha: o.entregadoAt ?? new Date(0) }
    : { tipo: 'no_retiro', fecha: o.canceladoAt ?? new Date(0) };

async function historialDe(telefono: string): Promise<EventoReputacion[]> {
  const pedidos = await OrderModel.find(
    { 'cliente.telefono': telefono, ...FILTRO_HISTORIAL },
    PROYECCION_HISTORIAL,
  ).lean<PedidoHistorial[]>();
  return pedidos.map(toEvento);
}

async function reglasReputacion(): Promise<Reputacion> {
  return toReputacion(await findSettings());
}

type CustomerReputacion = Pick<
  CustomerLean,
  'telefono' | 'estado' | 'estadoManual' | 'noShowsVigentes' | 'entregadosSeguidos'
> & { _id: Types.ObjectId };

const PROYECCION_REPUTACION = {
  telefono: 1,
  estado: 1,
  estadoManual: 1,
  noShowsVigentes: 1,
  entregadosSeguidos: 1,
} as const;

/**
 * Escrituras de una evaluación: los contadores siempre que cambien (también con `estadoManual`);
 * `estado` y `estadoCambiadoAt` solo si cambia y con la condición `estadoManual: false` (si el
 * panel lo pasó a manual en el medio, gana el panel). Sin cambios: ninguna escritura.
 */
function escriturasReputacion(
  customer: CustomerReputacion,
  r: ResultadoReputacion,
  ahora: Date,
): AnyBulkWriteOperation[] {
  const ops: AnyBulkWriteOperation[] = [];
  if (
    customer.noShowsVigentes !== r.noShowsVigentes ||
    customer.entregadosSeguidos !== r.entregadosSeguidos
  ) {
    ops.push({
      updateOne: {
        filter: { _id: customer._id },
        update: {
          $set: {
            noShowsVigentes: r.noShowsVigentes,
            entregadosSeguidos: r.entregadosSeguidos,
            updatedAt: ahora,
          },
        },
        timestamps: false,
      },
    });
  }
  if (!customer.estadoManual && customer.estado !== r.estado) {
    ops.push({
      updateOne: {
        filter: { _id: customer._id, estadoManual: false },
        update: { $set: { estado: r.estado, estadoCambiadoAt: ahora, updatedAt: ahora } },
        timestamps: false,
      },
    });
  }
  return ops;
}

/**
 * Evaluación de un cliente (§3.6), después de `entregados++` / `noShows++`. Si el customer no
 * existe, no hace nada. Si falla, quien la llama loguea y sigue (la transición responde 200).
 */
export async function evaluarCustomer(telefono: string): Promise<void> {
  const customer = await CustomerModel.findOne(
    { telefono },
    PROYECCION_REPUTACION,
  ).lean<CustomerReputacion | null>();
  if (!customer) return;
  const r = evaluarReputacion(await historialDe(telefono), await reglasReputacion());
  const ops = escriturasReputacion(customer, r, now());
  if (ops.length > 0) await CustomerModel.bulkWrite(ops);
}

/**
 * Recálculo masivo (§3.6): una sola query de historial agrupada por teléfono y un `bulkWrite` de
 * los customers que cambian. Sin `reglas`, usa las guardadas. Devuelve cuántos cambiaron de
 * `estado`.
 */
export async function recalcularReputaciones(reglas?: Reputacion): Promise<number> {
  const reglasUsadas = reglas ?? (await reglasReputacion());
  const pedidos = await OrderModel.find(FILTRO_HISTORIAL, PROYECCION_HISTORIAL).lean<
    PedidoHistorial[]
  >();
  const porTelefono = new Map<string, EventoReputacion[]>();
  for (const pedido of pedidos) {
    const lista = porTelefono.get(pedido.cliente.telefono) ?? [];
    lista.push(toEvento(pedido));
    porTelefono.set(pedido.cliente.telefono, lista);
  }

  const customers = await CustomerModel.find({}, PROYECCION_REPUTACION).lean<
    CustomerReputacion[]
  >();
  const ahora = now();
  const ops: AnyBulkWriteOperation[] = [];
  let cambiaron = 0;
  for (const customer of customers) {
    const r = evaluarReputacion(porTelefono.get(customer.telefono) ?? [], reglasUsadas);
    if (!customer.estadoManual && customer.estado !== r.estado) cambiaron++;
    ops.push(...escriturasReputacion(customer, r, ahora));
  }
  if (ops.length > 0) await CustomerModel.bulkWrite(ops, { ordered: false });
  return cambiaron;
}

// Panel (§8.5)

/**
 * `GET /api/admin/customers` (§8.5). `q` solo dígitos busca en el teléfono; si no, en
 * `nombreBusqueda` (sin mayúsculas ni tildes, como texto literal).
 */
export async function getCustomers(q = ''): Promise<AdminCustomersResponse> {
  const filtro = !q
    ? {}
    : /^\d+$/.test(q)
      ? { telefono: { $regex: q } }
      : { nombreBusqueda: { $regex: escaparRegex(normalizarBusqueda(q)) } };
  // Descendente: los `null` quedan al final.
  const docs = await CustomerModel.find(filtro)
    .sort({ ultimoPedidoAt: -1, _id: 1 })
    .limit(MAX_CLIENTES)
    .lean<CustomerLean[]>();
  return { customers: docs.map(toCustomer) };
}

/**
 * `PATCH /api/admin/customers/:telefono` (§8.5). Cambiar `estado` lo marca manual, salvo
 * `estadoManual: false` explícito. Si queda `estadoManual = false`, el `estado` sale de recalcular
 * en ese momento (el que vino se ignora). Si `estado` cambia, `estadoCambiadoAt = now`.
 */
export async function updateCustomer(
  telefono: string,
  input: UpdateCustomerInput,
): Promise<Customer> {
  const actual = await CustomerModel.findOne({ telefono }, { estado: 1 }).lean<{
    estado: EstadoCustomer;
  } | null>();
  if (!actual) throw new AppError('CUSTOMER_NOT_FOUND', 'No encontramos ese cliente.');

  const estadoManual = input.estadoManual ?? (input.estado !== undefined || undefined);
  let estado = input.estado;
  let contadores = {};
  if (estadoManual === false) {
    const r = evaluarReputacion(await historialDe(telefono), await reglasReputacion());
    estado = r.estado;
    contadores = { noShowsVigentes: r.noShowsVigentes, entregadosSeguidos: r.entregadosSeguidos };
  }

  const ahora = now();
  const doc = await CustomerModel.findOneAndUpdate(
    { telefono },
    {
      $set: {
        ...(estadoManual !== undefined && { estadoManual }),
        ...(estado !== undefined && { estado }),
        ...(estado !== undefined && estado !== actual.estado && { estadoCambiadoAt: ahora }),
        ...contadores,
        updatedAt: ahora,
      },
    },
    { returnDocument: 'after', timestamps: false },
  ).lean<CustomerLean>();
  if (!doc) throw new AppError('CUSTOMER_NOT_FOUND', 'No encontramos ese cliente.');
  return toCustomer(doc);
}
