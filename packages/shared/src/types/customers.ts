import type { EstadoCustomer } from '../enums';
import type { Id, IsoDate } from './common';

export type Customer = {
  _id: Id;
  telefono: string;
  nombre: string;
  pedidosTotal: number;
  entregados: number;
  noShows: number;
  estado: EstadoCustomer;
  estadoManual: boolean;
  /** No-shows que todavía cuentan para la reputación (§3.6). */
  noShowsVigentes: number;
  /** Entregados desde el pedido más nuevo hasta el primer `no_retiro`. */
  entregadosSeguidos: number;
  /** Último cambio de `estado`, por regla o desde el panel. */
  estadoCambiadoAt: IsoDate | null;
  ultimoPedidoAt: IsoDate | null;
  createdAt: IsoDate;
  updatedAt: IsoDate;
};

export type AdminCustomersQuery = {
  /** Solo dígitos: busca en `telefono`. Si no: en `nombre` (sin mayúsculas ni tildes). Mínimo 2 caracteres. */
  q?: string;
};

export type AdminCustomersResponse = {
  customers: Customer[];
};

export type UpdateCustomerRequest = {
  estado?: EstadoCustomer;
  estadoManual?: boolean;
};

export type UpdateCustomerResponse = Customer;
