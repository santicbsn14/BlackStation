import type { PublicSettings, Reputacion, Settings } from '@blackstation/shared';
import { AppError } from '../lib/AppError';
import { now } from '../lib/clock';
import { toPublicSettings, toReputacion, toSettings, type SettingsLean } from '../mappers/settings';
import { SettingsModel } from '../models';
import type { UpdateSettingsInput } from '../validators/settings';
import { recalcularReputaciones } from './customers';

/** Sin documento `settings` la API no puede operar: 500 genérico y el motivo al log. */
function faltaSettings(): AppError {
  console.error(
    'No existe el documento `settings`: falta correr el seed (npm run seed -w @blackstation/api).',
  );
  return new AppError('INTERNAL_ERROR', 'Ocurrió un error inesperado.');
}

/** Documento `settings` plano. Sin documento: 500 genérico (ver `faltaSettings`). */
export async function findSettings(): Promise<SettingsLean> {
  const doc = await SettingsModel.findOne().lean<SettingsLean>();
  if (!doc) throw faltaSettings();
  return doc;
}

export async function getSettings(): Promise<Settings> {
  return toSettings(await findSettings());
}

export async function getPublicSettings(): Promise<PublicSettings> {
  return toPublicSettings(await findSettings());
}

const mismaReputacion = (a: Reputacion, b: Reputacion) =>
  a.noShowsTransferencia === b.noShowsTransferencia &&
  a.noShowsBloqueo === b.noShowsBloqueo &&
  a.entregadosParaLimpiar === b.entregadosParaLimpiar;

/**
 * §8.4: reemplaza los campos editables. `cupoMaxDefault` solo aplica a franjas que todavía no
 * existen como documento. Si `reputacion` cambió (contra la leída, con el default si faltaba),
 * recalcula todos los customers antes de responder (§3.6); si eso falla, al log: los ajustes ya
 * quedaron guardados.
 */
export async function updateSettings(input: UpdateSettingsInput): Promise<Settings> {
  const anterior = toReputacion(await findSettings());
  const doc = await SettingsModel.findOneAndUpdate(
    {},
    { $set: { ...input, updatedAt: now() } },
    { returnDocument: 'after', timestamps: false, runValidators: true },
  ).lean<SettingsLean>();
  if (!doc) throw faltaSettings();

  if (!mismaReputacion(anterior, input.reputacion)) {
    try {
      const cambiaron = await recalcularReputaciones(input.reputacion);
      console.log(`Reputación recalculada: ${cambiaron} clientes cambiaron de estado.`);
    } catch (err) {
      console.error('No se pudo recalcular la reputación de los clientes:', err);
    }
  }
  return toSettings(doc);
}
