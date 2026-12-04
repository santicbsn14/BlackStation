import { ZONA_HORARIA, type Customer, type Reputacion } from '@blackstation/shared';

// Por qué un cliente está en su estado (§3.6). Lo usan Clientes (ficha y tabla) y la comanda.

type CustomerReputacion = Pick<
  Customer,
  'estado' | 'estadoManual' | 'noShowsVigentes' | 'entregadosSeguidos' | 'estadoCambiadoAt'
>;

const PARTES_FECHA = new Intl.DateTimeFormat('es-AR', {
  day: 'numeric',
  month: 'numeric',
  timeZone: ZONA_HORARIA,
});

/** `DD/MM` en la hora del local. Armado a mano: es-AR no rellena el mes ("10/9"). */
function diaMes(iso: string): string {
  const partes = PARTES_FECHA.formatToParts(new Date(iso));
  const parte = (tipo: 'day' | 'month') =>
    (partes.find((p) => p.type === tipo)?.value ?? '').padStart(2, '0');
  return `${parte('day')}/${parte('month')}`;
}

const plural = (n: number, singular: string, varios: string) =>
  `${n} ${n === 1 ? singular : varios}`;

/** "1 no-show" / "2 no-shows". */
export const noShows = (n: number) => plural(n, 'no-show', 'no-shows');

/** "1 no-show vigente" / "2 no-shows vigentes". */
export const noShowsVigentes = (n: number) => plural(n, 'no-show vigente', 'no-shows vigentes');

/**
 * Texto largo de la ficha. Sin `reglas` (settings todavía cargando) omite los umbrales; las reglas
 * en `0` también se omiten.
 */
export function porQueReputacion(customer: CustomerReputacion, reglas?: Reputacion): string {
  if (customer.estadoManual) {
    const fecha = customer.estadoCambiadoAt ? ` el ${diaMes(customer.estadoCambiadoAt)}` : '';
    return `Puesto a mano${fecha}. Las reglas no lo cambian.`;
  }

  const vigentes = customer.noShowsVigentes;
  if (customer.estado === 'normal') {
    return vigentes === 0 ? 'Sin no-shows vigentes.' : `${noShowsVigentes(vigentes)}.`;
  }

  const partes = [`${noShowsVigentes(vigentes)}.`];
  if (reglas) {
    const umbrales = [
      reglas.noShowsTransferencia > 0 && `con ${reglas.noShowsTransferencia} pide transferencia`,
      reglas.noShowsBloqueo > 0 && `con ${reglas.noShowsBloqueo} se bloquea`,
    ].filter((x) => x !== false);
    if (umbrales.length > 0) {
      const frase = umbrales.join(' y ');
      partes.push(`${frase.charAt(0).toUpperCase()}${frase.slice(1)}.`);
    }
    const limpiar = reglas.entregadosParaLimpiar;
    if (limpiar > 0) {
      partes.push(
        `Vuelve a normal con ${plural(limpiar, 'entregado seguido', 'entregados seguidos')}: lleva ${customer.entregadosSeguidos}.`,
      );
    }
  }
  return partes.join(' ');
}

/**
 * Versión corta para la comanda: "1 no-show (automático)" / "3 no-shows (a mano)". Puesto a mano
 * sin no-shows vigentes: "puesto a mano" ("0 no-shows (a mano)" no explica por qué está así).
 */
export function porQueReputacionCorto(customer: CustomerReputacion): string {
  const vigentes = customer.noShowsVigentes;
  if (!customer.estadoManual) return `${noShows(vigentes)} (automático)`;
  return vigentes === 0 ? 'puesto a mano' : `${noShows(vigentes)} (a mano)`;
}
