import {
  REPUTACION_DEFAULT,
  type Horario,
  type PublicSettings,
  type Reputacion,
  type Settings,
} from '@blackstation/shared';
import type { Types } from 'mongoose';
import type { SettingsDoc } from '../models';

/** `settings` leído con `lean()`. */
export type SettingsLean = SettingsDoc & { _id: Types.ObjectId; updatedAt: Date };

const toHorarios = (doc: SettingsLean): Horario[] =>
  doc.horarios.map(({ dia, activo, abre, cierra }) => ({ dia, activo, abre, cierra }));

/** §3.7: un documento de antes de la Etapa 06 no tiene `reputacion` y se lee con el default. */
export function toReputacion(doc: Pick<SettingsLean, 'reputacion'>): Reputacion {
  const r = doc.reputacion ?? REPUTACION_DEFAULT;
  return {
    noShowsTransferencia: r.noShowsTransferencia,
    noShowsBloqueo: r.noShowsBloqueo,
    entregadosParaLimpiar: r.entregadosParaLimpiar,
  };
}

export function toSettings(doc: SettingsLean): Settings {
  return {
    _id: doc._id.toString(),
    horarios: toHorarios(doc),
    intervaloMin: doc.intervaloMin,
    cupoMaxDefault: doc.cupoMaxDefault,
    anticipacionMinMin: doc.anticipacionMinMin,
    pedidosHabilitados: doc.pedidosHabilitados,
    minutosTransferencia: doc.minutosTransferencia,
    alias: doc.alias,
    cbu: doc.cbu,
    titular: doc.titular,
    telefonoLocal: doc.telefonoLocal,
    mensajes: {
      confirmacion: doc.mensajes.confirmacion,
      pedirTransferencia: doc.mensajes.pedirTransferencia,
      recordatorio: doc.mensajes.recordatorio,
    },
    reputacion: toReputacion(doc),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

/** Recorte explícito para `GET /api/public-settings` (§6). */
export function toPublicSettings(doc: SettingsLean): PublicSettings {
  return {
    pedidosHabilitados: doc.pedidosHabilitados,
    horarios: toHorarios(doc),
    anticipacionMinMin: doc.anticipacionMinMin,
    minutosTransferencia: doc.minutosTransferencia,
    alias: doc.alias,
    cbu: doc.cbu,
    titular: doc.titular,
    telefonoLocal: doc.telefonoLocal,
  };
}
