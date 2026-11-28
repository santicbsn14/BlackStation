import * as serialport from 'serialport';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSerialPrinter } from '../src/printer/serial';

type Cb = (error?: Error | null) => void;

type Fake = {
  errorOpen: Error | null;
  /** Byte que contesta cada comando (clave: sus 2 primeros bytes en hex); sin clave no contesta. */
  respuestas: Map<string, number>;
  escritos: Buffer[];
  drain: number;
};

/** Como el COM virtual de Epson: open, flush y write andan; drain falla. */
vi.mock('serialport', async () => {
  const { EventEmitter } = await import('node:events');
  const fake: Fake = { errorOpen: null, respuestas: new Map(), escritos: [], drain: 0 };

  class SerialPort extends EventEmitter {
    isOpen = false;
    open(cb: Cb) {
      if (fake.errorOpen) return cb(fake.errorOpen);
      this.isOpen = true;
      cb(null);
    }
    close(cb: Cb) {
      this.isOpen = false;
      cb(null);
    }
    flush(cb: Cb) {
      cb(null);
    }
    drain(cb: Cb) {
      fake.drain += 1;
      cb(new Error('Unknown error code 50'));
    }
    write(bytes: Buffer, cb: Cb) {
      fake.escritos.push(bytes);
      const respuesta = fake.respuestas.get(bytes.subarray(0, 2).toString('hex'));
      cb(null);
      if (respuesta !== undefined) setImmediate(() => this.emit('data', Buffer.from([respuesta])));
      return true;
    }
  }
  return { SerialPort, fake };
});

const fake = (serialport as unknown as { fake: Fake }).fake;

beforeEach(() => {
  fake.errorOpen = null;
  fake.respuestas = new Map([
    ['1004', 0x16], // DLE EOT: en línea
    ['1d72', 0x00], // GS r 1: papel ok
  ]);
  fake.escritos = [];
  fake.drain = 0;
});

describe('createSerialPrinter', () => {
  it('estado(): lista sin usar drain', async () => {
    expect(await createSerialPrinter('COM7').estado()).toEqual({ tipo: 'lista' });
    expect(fake.drain).toBe(0);
  });

  it('imprimir(): escribe el ticket y GS r 1, y resuelve con la respuesta sin usar drain', async () => {
    await createSerialPrinter('COM7').imprimir(Buffer.from('ticket'));
    expect(fake.escritos.map((b) => b.toString('hex'))).toEqual([
      Buffer.from('ticket').toString('hex'),
      '1d7201',
    ]);
    expect(fake.drain).toBe(0);
  });

  it('estado(): si no abre el puerto, sin conexión con el error', async () => {
    fake.errorOpen = new Error('Opening COM7: Access denied');
    expect(await createSerialPrinter('COM7').estado()).toEqual({
      tipo: 'sin_conexion',
      motivo: 'Opening COM7: Access denied',
    });
  });

  it('estado(): si no contesta, sin conexión porque no respondió', async () => {
    fake.respuestas.clear();
    vi.useFakeTimers();
    try {
      const estado = createSerialPrinter('COM7').estado();
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await estado).toEqual({ tipo: 'sin_conexion', motivo: 'no respondió al estado' });
    } finally {
      vi.useRealTimers();
    }
  });
});
