import { z } from 'zod';
import { formatEnvIssues } from '../config/env';
import { connectDb, disconnectDb } from '../db/connect';
import { recalcularReputaciones } from '../services/customers';

// Activación de las reglas de reputación (§3.6): recalcula todos los customers con los umbrales
// guardados. Como el seed, solo necesita la base: valida `MONGODB_URI` y no el env completo.
const envSchema = z.object({
  MONGODB_URI: z.string().min(1, 'no puede estar vacía'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error(`Variables de entorno inválidas:\n${formatEnvIssues(parsed.error, process.env)}`);
  process.exit(1);
}

try {
  await connectDb(parsed.data.MONGODB_URI);
  const cambiaron = await recalcularReputaciones();
  console.log(`Reputación recalculada: ${cambiaron} clientes cambiaron de estado.`);
} catch (err) {
  console.error('El recálculo falló:', err);
  process.exitCode = 1;
} finally {
  await disconnectDb();
}
