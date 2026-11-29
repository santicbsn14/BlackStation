import type { EstadoCustomer } from '../enums';
import type { IsoDate } from '../types/common';
import type { Reputacion } from '../types/settings';

/**
 * Un pedido del historial de reputación (§3.6): `entregado`, o `cancelado` con `no_retiro`.
 * `fecha` es `entregadoAt` / `canceladoAt`.
 */
export type EventoReputacion = {
  tipo: 'entregado' | 'no_retiro';
  fecha: Date | IsoDate;
};

export type ResultadoReputacion = {
  estado: EstadoCustomer;
  noShowsVigentes: number;
  entregadosSeguidos: number;
};

const ms = (fecha: Date | IsoDate) => new Date(fecha).getTime();

/**
 * Reglas de reputación (§3.6). Recorre el historial del más nuevo al más viejo contando los
 * `no_retiro` hasta encontrar `entregadosParaLimpiar` entregados seguidos (lo anterior está
 * perdonado; con `0` no se corta nunca). Ordena adentro: no confía en el orden que recibe.
 */
export function evaluarReputacion(
  historial: readonly EventoReputacion[],
  reglas: Reputacion,
): ResultadoReputacion {
  const ordenado = [...historial].sort((a, b) => ms(b.fecha) - ms(a.fecha));

  const primerNoShow = ordenado.findIndex((e) => e.tipo === 'no_retiro');
  const entregadosSeguidos = primerNoShow === -1 ? ordenado.length : primerNoShow;

  let noShowsVigentes = 0;
  let seguidos = 0;
  for (const evento of ordenado) {
    if (evento.tipo === 'no_retiro') {
      noShowsVigentes++;
      seguidos = 0;
    } else if (++seguidos === reglas.entregadosParaLimpiar) {
      break;
    }
  }

  const { noShowsBloqueo, noShowsTransferencia } = reglas;
  const estado: EstadoCustomer =
    noShowsBloqueo > 0 && noShowsVigentes >= noShowsBloqueo
      ? 'bloqueado'
      : noShowsTransferencia > 0 && noShowsVigentes >= noShowsTransferencia
        ? 'requiereTransferencia'
        : 'normal';

  return { estado, noShowsVigentes, entregadosSeguidos };
}
