import { model, Schema, type InferSchemaType } from 'mongoose';

// §3.7. Documento único, creado por seed (que trae `horarios` y `mensajes` por defecto).
const horarioSchema = new Schema(
  {
    dia: { type: Number, required: true, min: 0, max: 6 },
    activo: { type: Boolean, required: true },
    abre: { type: String, required: true },
    cierra: { type: String, required: true },
  },
  { _id: false },
);

const mensajesSchema = new Schema(
  {
    confirmacion: { type: String, required: true },
    pedirTransferencia: { type: String, required: true },
    recordatorio: { type: String, required: true },
  },
  { _id: false },
);

const reputacionSchema = new Schema(
  {
    noShowsTransferencia: { type: Number, required: true },
    noShowsBloqueo: { type: Number, required: true },
    entregadosParaLimpiar: { type: Number, required: true },
  },
  { _id: false },
);

const settingsSchema = new Schema(
  {
    horarios: { type: [horarioSchema], required: true },
    intervaloMin: { type: Number, required: true, default: 15 },
    cupoMaxDefault: { type: Number, required: true, default: 6 },
    anticipacionMinMin: { type: Number, required: true, default: 30 },
    pedidosHabilitados: { type: Boolean, required: true, default: true },
    minutosTransferencia: { type: Number, required: true, default: 15 },
    alias: { type: String, required: true },
    cbu: { type: String, required: true },
    titular: { type: String, required: true },
    telefonoLocal: { type: String, required: true },
    mensajes: { type: mensajesSchema, required: true },
    reputacion: { type: reputacionSchema, required: true },
  },
  {
    collection: 'settings',
    timestamps: { createdAt: false, updatedAt: true },
    versionKey: false,
  },
);

// Un documento de antes de la Etapa 06 puede no tener `reputacion`: el mapper completa el default.
export type SettingsDoc = Omit<InferSchemaType<typeof settingsSchema>, 'reputacion'> &
  Partial<Pick<InferSchemaType<typeof settingsSchema>, 'reputacion'>>;
export const SettingsModel = model('Settings', settingsSchema);
