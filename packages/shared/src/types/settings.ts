import type { Hora, Id, IsoDate } from './common';

export type Horario = {
  /** 0 = domingo … 6 = sábado. */
  dia: number;
  activo: boolean;
  abre: Hora;
  /** Si `cierra < abre`, la jornada cruza la medianoche. */
  cierra: Hora;
};

export type MensajesSettings = {
  confirmacion: string;
  pedirTransferencia: string;
  recordatorio: string;
};

/** Umbrales de las reglas de reputación (§3.6). Enteros 0–99; `0` apaga esa regla. */
export type Reputacion = {
  /** No-shows vigentes para `requiereTransferencia`. */
  noShowsTransferencia: number;
  /** No-shows vigentes para `bloqueado`. Con las dos reglas prendidas, mayor que `noShowsTransferencia`. */
  noShowsBloqueo: number;
  /** Entregados seguidos que perdonan los no-shows anteriores. `0` = no se perdonan nunca. */
  entregadosParaLimpiar: number;
};

export type Settings = {
  _id: Id;
  horarios: Horario[];
  intervaloMin: number;
  cupoMaxDefault: number;
  anticipacionMinMin: number;
  pedidosHabilitados: boolean;
  minutosTransferencia: number;
  alias: string;
  cbu: string;
  titular: string;
  telefonoLocal: string;
  mensajes: MensajesSettings;
  reputacion: Reputacion;
  updatedAt: IsoDate;
};

// GET /api/public-settings

export type PublicSettings = {
  pedidosHabilitados: boolean;
  horarios: Horario[];
  anticipacionMinMin: number;
  minutosTransferencia: number;
  alias: string;
  cbu: string;
  titular: string;
  telefonoLocal: string;
};

// Admin

export type AdminSettingsResponse = Settings;

export type UpdateSettingsRequest = Omit<Settings, '_id' | 'updatedAt'>;

export type UpdateSettingsResponse = Settings;
