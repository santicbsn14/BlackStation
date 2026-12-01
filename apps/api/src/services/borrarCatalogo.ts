import customersPrueba from '../seed/data/customers.json' with { type: 'json' };
import { CategoryModel, CustomerModel, ExtraModel, OrderModel, ProductModel } from '../models';

// Borrado del catálogo de prueba (Etapa 08, una sola vez en producción): categorías, productos,
// extras, sus fotos de Cloudinary y los clientes de prueba del seed `--demo`. No toca pedidos,
// franjas, settings, counters, usuarios ni otros clientes.

/** `_id` de los clientes que carga el seed `--demo`. */
const IDS_CLIENTES_PRUEBA = customersPrueba.map((c) => c._id);

export type ClientePrueba = {
  nombre: string;
  telefono: string;
  /** Con pedidos no se borra. */
  conPedidos: boolean;
};

export type InventarioCatalogo = {
  categorias: string[];
  productos: string[];
  extras: string[];
  /** `fotoPublicId` de los productos que tienen foto. */
  fotos: string[];
  /** Los clientes de prueba que están en la base. */
  clientesPrueba: ClientePrueba[];
};

export type ResultadoBorrado = {
  categorias: number;
  productos: number;
  extras: number;
  clientes: number;
  fotos: number;
  /** `publicId` de las fotos que Cloudinary no borró (van al log). */
  fotosFallidas: string[];
};

export type BorrarFoto = (publicId: string) => Promise<unknown>;

export class FaltanCredencialesError extends Error {
  constructor(fotos: number) {
    super(
      `Hay ${fotos} foto(s) de Cloudinary para borrar y faltan CLOUDINARY_CLOUD_NAME, ` +
        'CLOUDINARY_API_KEY o CLOUDINARY_API_SECRET. No se borró nada.',
    );
    this.name = 'FaltanCredencialesError';
  }
}

const nombres = (docs: { nombre: string }[]): string[] => docs.map((d) => d.nombre);

/** Lo que hay para borrar, sin escribir nada. */
export async function inventarioCatalogo(): Promise<InventarioCatalogo> {
  const [categorias, productos, extras, clientes] = await Promise.all([
    CategoryModel.find({}, { nombre: 1 }).sort({ orden: 1 }).lean(),
    ProductModel.find({}, { nombre: 1, fotoPublicId: 1 }).sort({ orden: 1 }).lean(),
    ExtraModel.find({}, { nombre: 1 }).sort({ nombre: 1 }).lean(),
    CustomerModel.find({ _id: { $in: IDS_CLIENTES_PRUEBA } }, { nombre: 1, telefono: 1 }).lean(),
  ]);
  const clientesPrueba = await Promise.all(
    clientes.map(async (c) => ({
      nombre: c.nombre,
      telefono: c.telefono,
      conPedidos: (await OrderModel.exists({ 'cliente.telefono': c.telefono })) !== null,
    })),
  );
  return {
    categorias: nombres(categorias),
    productos: nombres(productos),
    extras: nombres(extras),
    fotos: productos.flatMap((p) => (p.fotoPublicId ? [p.fotoPublicId] : [])),
    clientesPrueba,
  };
}

export function nadaParaBorrar(inv: InventarioCatalogo): boolean {
  return (
    inv.categorias.length === 0 &&
    inv.productos.length === 0 &&
    inv.extras.length === 0 &&
    inv.clientesPrueba.every((c) => c.conPedidos)
  );
}

/**
 * Borra fotos, catálogo y clientes de prueba sin pedidos. Una foto que falla va al log y sigue. Sin
 * `borrarFoto` (faltan las credenciales) y con fotos para borrar, tira `FaltanCredencialesError`
 * antes de escribir nada.
 */
export async function borrarCatalogo(borrarFoto: BorrarFoto | null): Promise<ResultadoBorrado> {
  const inv = await inventarioCatalogo();
  if (inv.fotos.length > 0 && !borrarFoto) throw new FaltanCredencialesError(inv.fotos.length);

  let fotos = 0;
  const fotosFallidas: string[] = [];
  for (const publicId of inv.fotos) {
    try {
      await borrarFoto?.(publicId);
      fotos++;
    } catch (err) {
      console.error(`No se pudo borrar la foto "${publicId}":`, err);
      fotosFallidas.push(publicId);
    }
  }

  const [productos, categorias, extras] = await Promise.all([
    ProductModel.deleteMany({}),
    CategoryModel.deleteMany({}),
    ExtraModel.deleteMany({}),
  ]);

  const telefonos = inv.clientesPrueba.filter((c) => !c.conPedidos).map((c) => c.telefono);
  const clientes =
    telefonos.length > 0
      ? await CustomerModel.deleteMany({
          _id: { $in: IDS_CLIENTES_PRUEBA },
          telefono: { $in: telefonos },
        })
      : { deletedCount: 0 };

  return {
    categorias: categorias.deletedCount,
    productos: productos.deletedCount,
    extras: extras.deletedCount,
    clientes: clientes.deletedCount,
    fotos,
    fotosFallidas,
  };
}
