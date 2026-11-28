export const MOTIVOS_FUERA_DE_LINEA = ['tapa_abierta', 'sin_papel', 'error'] as const;
export type MotivoFueraDeLinea = (typeof MOTIVOS_FUERA_DE_LINEA)[number];

export type EstadoImpresora =
  | { tipo: 'lista' }
  /** `motivo`: por qué, si se sabe (error del puerto, sin respuesta). */
  | { tipo: 'sin_conexion'; motivo?: string }
  /** `motivos` vacío: está fuera de línea pero no contestó el motivo. */
  | { tipo: 'fuera_de_linea'; motivos: MotivoFueraDeLinea[] };

/** La impresora térmica. La implementa `serial.ts`; en los tests se reemplaza por un fake. */
export interface Impresora {
  /** Nunca tira: si no hay respuesta devuelve `sin_conexion`. */
  estado(): Promise<EstadoImpresora>;
  /** Resuelve cuando la impresora confirmó que procesó todo. Si no confirma, tira `ErrorImpresion`. */
  imprimir(bytes: Buffer): Promise<void>;
}

export class ErrorImpresion extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ErrorImpresion';
  }
}
