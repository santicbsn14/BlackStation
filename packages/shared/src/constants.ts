import type { Reputacion } from './types/settings';

/** Zona horaria de negocio: toda lógica de jornada, franjas y horarios se calcula acá. */
export const ZONA_HORARIA = 'America/Argentina/Buenos_Aires';

/** Largo máximo de `orders.aclaracion`. */
export const ACLARACION_MAX = 140;

/** Formato de `cliente.telefono` normalizado: `549` + 10 dígitos. */
export const TELEFONO_REGEX = /^549\d{10}$/;

/** Tope de cada umbral de `settings.reputacion` (§3.7). */
export const REPUTACION_MAX = 99;

/** Defaults de `settings.reputacion` (§3.7). También completan un documento guardado sin `reputacion`. */
export const REPUTACION_DEFAULT = {
  noShowsTransferencia: 1,
  noShowsBloqueo: 3,
  entregadosParaLimpiar: 5,
} as const satisfies Reputacion;
