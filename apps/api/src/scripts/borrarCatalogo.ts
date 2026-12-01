import mongoose from 'mongoose';
import { z } from 'zod';
import { formatEnvIssues } from '../config/env';
import { connectDb, disconnectDb } from '../db/connect';
import { destroyImage } from '../lib/cloudinary';
import {
  borrarCatalogo,
  FaltanCredencialesError,
  inventarioCatalogo,
  nadaParaBorrar,
  type BorrarFoto,
  type InventarioCatalogo,
} from '../services/borrarCatalogo';

// Borra el catálogo de prueba antes de cargar el real (Etapa 08, DEPLOY.md §5.5). Sin
// `--confirmar` solo lista. Como el seed, valida `MONGODB_URI` y no el env completo; las variables
// de Cloudinary son opcionales (hacen falta solo si hay fotos).
const envSchema = z.object({
  MONGODB_URI: z.string().min(1, 'no puede estar vacía'),
});

const cloudinarySchema = z.object({
  CLOUDINARY_CLOUD_NAME: z.string().min(1),
  CLOUDINARY_API_KEY: z.string().min(1),
  CLOUDINARY_API_SECRET: z.string().min(1),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error(`Variables de entorno inválidas:\n${formatEnvIssues(parsed.error, process.env)}`);
  process.exit(1);
}

const confirmar = process.argv.includes('--confirmar');
const credenciales = cloudinarySchema.safeParse(process.env);
const borrarFoto: BorrarFoto | null = credenciales.success
  ? (publicId) => destroyImage(publicId, credenciales.data)
  : null;

function lista(titulo: string, items: string[]): void {
  console.log(`${titulo} (${items.length})${items.length > 0 ? ':' : ''}`);
  for (const item of items) console.log(`  - ${item}`);
}

function mostrar(inv: InventarioCatalogo): void {
  lista('Categorías', inv.categorias);
  lista('Productos', inv.productos);
  lista('Extras', inv.extras);
  console.log(`Fotos de Cloudinary a borrar: ${inv.fotos.length}`);
  if (inv.fotos.length > 0 && !borrarFoto) {
    console.log('  Faltan las variables de Cloudinary: con --confirmar no se borraría nada.');
  }
  console.log(`Clientes de prueba en la base: ${inv.clientesPrueba.length} de 2`);
  for (const c of inv.clientesPrueba) {
    console.log(
      `  - ${c.nombre} (${c.telefono})${c.conPedidos ? ': tiene pedidos, no se borra' : ''}`,
    );
  }
}

try {
  await connectDb(parsed.data.MONGODB_URI);
  console.log(`Conectado a ${mongoose.connection.host} / ${mongoose.connection.name}`);

  const inv = await inventarioCatalogo();
  if (nadaParaBorrar(inv)) {
    console.log('Nada para borrar.');
  } else if (!confirmar) {
    mostrar(inv);
    console.log('Nada borrado. Para borrar, correr con --confirmar.');
  } else {
    const r = await borrarCatalogo(borrarFoto);
    const fallidas = r.fotosFallidas.length > 0 ? ` (${r.fotosFallidas.length} fallaron)` : '';
    console.log(`Fotos borradas: ${r.fotos}${fallidas}.`);
    console.log(
      `Borrado: ${r.categorias} categorías, ${r.productos} productos, ${r.extras} extras, ` +
        `${r.clientes} clientes de prueba.`,
    );
  }
} catch (err) {
  if (err instanceof FaltanCredencialesError) console.error(err.message);
  else console.error('El borrado falló:', err);
  process.exitCode = 1;
} finally {
  await disconnectDb();
}
