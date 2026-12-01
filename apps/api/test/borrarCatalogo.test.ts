import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, inject, vi } from 'vitest';
import {
  CategoryModel,
  CustomerModel,
  ExtraModel,
  OrderModel,
  ProductModel,
  SettingsModel,
  UserModel,
} from '../src/models';
import { runSeed } from '../src/seed/runSeed';
import {
  borrarCatalogo,
  FaltanCredencialesError,
  inventarioCatalogo,
} from '../src/services/borrarCatalogo';
import { clearDb, useTestDb } from './db';

// Borrado del catálogo de prueba (DEPLOY.md §5.5). `borrarFoto` va siempre mockeado y el script en
// proceso aparte corre sin fotos y sin variables de Cloudinary: ningún test sale a la red.

useTestDb();

const CLIENTE_BLOQUEADO = '5493361111111'; // de seed/data/customers.json
const CLIENTE_TRANSFERENCIA = '5493362222222';
const OTRO_CLIENTE = '5493369999999';

/** Base con el seed `--demo`, otro cliente y un pedido suyo. */
async function prepararBase(): Promise<void> {
  await clearDb();
  await runSeed({
    demo: true,
    admin: { usuario: 'admin', password: 'clave-de-prueba', nombre: 'Black Station' },
  });
  await CustomerModel.create({ telefono: OTRO_CLIENTE, nombre: 'Otra', nombreBusqueda: 'otra' });
  await pedidoDe(OTRO_CLIENTE, 'TEST1', 1);
}

async function pedidoDe(telefono: string, codigo: string, numero: number): Promise<void> {
  await OrderModel.collection.insertOne({
    cliente: { telefono, nombre: 'X' },
    estado: 'entregado',
    codigo,
    fecha: '2026-10-01',
    numero,
  });
}

async function conFotos(publicIds: string[]): Promise<void> {
  const productos = await ProductModel.find({}, { _id: 1 }).limit(publicIds.length).lean();
  await Promise.all(
    productos.map((p, i) =>
      ProductModel.updateOne(
        { _id: p._id },
        { $set: { fotoPublicId: publicIds[i], fotoUrl: 'https://res.cloudinary.com/x/y.jpg' } },
      ),
    ),
  );
}

/** Lo que el borrado no puede tocar. */
async function intocables() {
  return {
    orders: await OrderModel.find().lean(),
    settings: await SettingsModel.find().lean(),
    users: await UserModel.find().lean(),
    otro: await CustomerModel.findOne({ telefono: OTRO_CLIENTE }).lean(),
  };
}

const contar = async () => ({
  categorias: await CategoryModel.countDocuments(),
  productos: await ProductModel.countDocuments(),
  extras: await ExtraModel.countDocuments(),
  clientesPrueba: await CustomerModel.countDocuments({
    telefono: { $in: [CLIENTE_BLOQUEADO, CLIENTE_TRANSFERENCIA] },
  }),
});

beforeEach(prepararBase);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('borrarCatalogo', () => {
  it('borra las fotos, deja vacías las tres colecciones y los clientes de prueba', async () => {
    await conFotos(['blackstation/products/a', 'blackstation/products/b']);
    const antes = await intocables();
    const borrarFoto = vi.fn().mockResolvedValue('ok');

    const r = await borrarCatalogo(borrarFoto);

    expect(borrarFoto.mock.calls.map((c) => c[0]).sort()).toEqual([
      'blackstation/products/a',
      'blackstation/products/b',
    ]);
    expect(r).toMatchObject({ fotos: 2, fotosFallidas: [], clientes: 2 });
    expect(r.categorias).toBeGreaterThan(0);
    expect(r.productos).toBeGreaterThan(0);
    expect(r.extras).toBeGreaterThan(0);
    expect(await contar()).toEqual({ categorias: 0, productos: 0, extras: 0, clientesPrueba: 0 });
    expect(await intocables()).toEqual(antes);
  });

  it('una foto que falla va al log y sigue', async () => {
    await conFotos(['blackstation/products/a', 'blackstation/products/b']);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const borrarFoto = vi.fn((id: string) =>
      id.endsWith('/a') ? Promise.reject(new Error('500')) : Promise.resolve('ok'),
    );

    const r = await borrarCatalogo(borrarFoto);

    expect(r).toMatchObject({ fotos: 1, fotosFallidas: ['blackstation/products/a'] });
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('blackstation/products/a'),
      expect.any(Error),
    );
    expect((await contar()).productos).toBe(0);
  });

  it('con fotos y sin credenciales no borra nada', async () => {
    await conFotos(['blackstation/products/a']);
    const antes = await contar();
    await expect(borrarCatalogo(null)).rejects.toBeInstanceOf(FaltanCredencialesError);
    expect(await contar()).toEqual(antes);
  });

  it('un cliente de prueba con un pedido no se borra', async () => {
    await pedidoDe(CLIENTE_BLOQUEADO, 'TEST2', 2);
    const inv = await inventarioCatalogo();
    expect(inv.clientesPrueba.find((c) => c.telefono === CLIENTE_BLOQUEADO)?.conPedidos).toBe(true);

    const r = await borrarCatalogo(vi.fn());

    expect(r.clientes).toBe(1);
    expect(await CustomerModel.exists({ telefono: CLIENTE_BLOQUEADO })).not.toBeNull();
    expect(await CustomerModel.exists({ telefono: CLIENTE_TRANSFERENCIA })).toBeNull();
  });
});

describe('script catalogo:borrar', () => {
  const apiRoot = fileURLToPath(new URL('..', import.meta.url));
  const correr = (...args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'src/scripts/borrarCatalogo.ts', ...args], {
      cwd: apiRoot,
      // Sin variables de Cloudinary: si hubiera fotos, no saldría a la red.
      env: {
        PATH: process.env.PATH ?? '',
        SystemRoot: process.env.SystemRoot ?? '',
        MONGODB_URI: `${inject('mongoUri')}${mongoose.connection.name}`,
      },
      encoding: 'utf8',
      timeout: 30_000,
    });

  it('sin --confirmar lista el catálogo y no cambia nada', async () => {
    const antes = { ...(await contar()), ...(await intocables()) };
    const res = correr();
    expect(res.stderr).toBe('');
    expect(res.status).toBe(0);
    expect(res.stdout).toContain(`/ ${mongoose.connection.name}`);
    expect(res.stdout).toMatch(/Categorías \(\d+\):/);
    expect(res.stdout).toContain('Fotos de Cloudinary a borrar: 0');
    expect(res.stdout).toContain('Clientes de prueba en la base: 2 de 2');
    expect(res.stdout).toContain('Nada borrado. Para borrar, correr con --confirmar.');
    expect({ ...(await contar()), ...(await intocables()) }).toEqual(antes);
  });

  it('con --confirmar borra todo; la segunda corrida dice "Nada para borrar."', async () => {
    const antes = await intocables();

    const primera = correr('--confirmar');
    expect(primera.stderr).toBe('');
    expect(primera.status).toBe(0);
    expect(primera.stdout).toContain('Fotos borradas: 0.');
    expect(primera.stdout).toMatch(
      /Borrado: \d+ categorías, \d+ productos, \d+ extras, 2 clientes/,
    );
    expect(await contar()).toEqual({ categorias: 0, productos: 0, extras: 0, clientesPrueba: 0 });
    expect(await intocables()).toEqual(antes);

    const segunda = correr('--confirmar');
    expect(segunda.stderr).toBe('');
    expect(segunda.status).toBe(0);
    expect(segunda.stdout).toContain('Nada para borrar.');
  });

  it('con fotos y sin variables de Cloudinary → sale con error y no borra nada', async () => {
    await conFotos(['blackstation/products/a']);
    const antes = await contar();
    const res = correr('--confirmar');
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('CLOUDINARY_CLOUD_NAME');
    expect(await contar()).toEqual(antes);
  });
});
