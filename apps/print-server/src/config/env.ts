import { z } from 'zod';

const envSchema = z.object({
  API_URL: z
    .url({ protocol: /^https?$/, error: 'tiene que ser una URL http(s)' })
    .refine((url) => !url.endsWith('/'), 'sin barra final'),
  PRINT_KEY: z.string().min(32, 'mínimo 32 caracteres'),
  PRINTER_PORT: z.string().trim().min(1, 'no puede estar vacía'),
  POLL_MS: z
    .string()
    .regex(/^\d+$/, 'tiene que ser un entero ≥ 1000')
    .default('3000')
    .transform(Number)
    .pipe(z.number().min(1000, 'tiene que ser un entero ≥ 1000')),
});

export type Env = z.output<typeof envSchema>;

type RawEnv = Record<string, string | undefined>;

export class EnvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EnvError';
  }
}

/** Valida un `process.env`. Tira `EnvError` con una línea por variable con problemas. */
export function parseEnv(source: RawEnv): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const detalle = result.error.issues
      .map((issue) => {
        const key = String(issue.path[0] ?? '');
        return `  - ${key}: ${source[key] === undefined ? 'falta' : issue.message}`;
      })
      .join('\n');
    throw new EnvError(`Variables de entorno inválidas:\n${detalle}`);
  }
  return result.data;
}
