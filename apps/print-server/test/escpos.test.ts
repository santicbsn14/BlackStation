import { armarTicket, type OrderTicket, type TicketLinea } from '@blackstation/shared';
import { describe, expect, it } from 'vitest';
import { textoCP850, ticketABytes } from '../src/printer/escpos';

const INICIO = [0x1b, 0x40, 0x1b, 0x74, 0x02];
const FINAL = [0x1d, 0x21, 0x00, 0x1b, 0x45, 0x00, 0x1b, 0x61, 0x00, 0x1d, 0x56, 0x42, 0x03];

const ALINEACION = { izquierda: 0, centro: 1, derecha: 2 } as const;
const TAMANO = { normal: 0x00, alto: 0x01, grande: 0x11, gigante: 0x33 } as const;

function linea(opciones: Partial<TicketLinea> = {}): TicketLinea {
  return { texto: 'x', tamano: 'normal', negrita: false, alineacion: 'izquierda', ...opciones };
}

/** Bytes esperados de una línea: `ESC a n`, `ESC E n`, `GS ! n`, texto (ASCII o bytes), `LF`. */
function bytesLinea(l: Omit<TicketLinea, 'texto'>, texto: string | number[]): number[] {
  const t = typeof texto === 'string' ? [...Buffer.from(texto, 'ascii')] : texto;
  return [
    0x1b,
    0x61,
    ALINEACION[l.alineacion],
    0x1b,
    0x45,
    l.negrita ? 1 : 0,
    0x1d,
    0x21,
    TAMANO[l.tamano],
    ...t,
    0x0a,
  ];
}

const bytes = (lineas: TicketLinea[]) => [...ticketABytes(lineas)];
/** Bytes del texto de una sola línea (sin inicio, comandos de la línea, LF ni final). */
const textoEnBytes = (texto: string) =>
  bytes([linea({ texto })]).slice(INICIO.length + 9, -FINAL.length - 1);

describe('ticketABytes', () => {
  it('inicio y final exactos', () => {
    expect(bytes([])).toEqual([...INICIO, ...FINAL]);
    const b = bytes([linea({ texto: 'hola' })]);
    expect(b.slice(0, INICIO.length)).toEqual(INICIO);
    expect(b.slice(-FINAL.length)).toEqual(FINAL);
  });

  it.each(['normal', 'alto', 'grande', 'gigante'] as const)('tamaño %s', (tamano) => {
    const l = linea({ tamano, texto: 'A' });
    expect(bytes([l])).toEqual([...INICIO, ...bytesLinea(l, 'A'), ...FINAL]);
  });

  it.each(['izquierda', 'centro', 'derecha'] as const)('alineación %s', (alineacion) => {
    const l = linea({ alineacion, texto: 'A' });
    expect(bytes([l])).toEqual([...INICIO, ...bytesLinea(l, 'A'), ...FINAL]);
  });

  it.each([true, false])('negrita %s', (negrita) => {
    const l = linea({ negrita, texto: 'A' });
    expect(bytes([l])).toEqual([...INICIO, ...bytesLinea(l, 'A'), ...FINAL]);
  });

  it('no corta líneas largas (las corta la impresora)', () => {
    const texto = 'palabra '.repeat(10).trim();
    expect(textoEnBytes(texto)).toEqual([...Buffer.from(texto, 'ascii')]);
  });

  it('á Ó ñ × ¿ ° en CP850', () => {
    expect(textoEnBytes('á Ó ñ × ¿ °')).toEqual([
      0xa0, 0x20, 0xe0, 0x20, 0xa4, 0x20, 0x9e, 0x20, 0xa8, 0x20, 0xf8,
    ]);
    expect(textoEnBytes('ü¡É')).toEqual([0x81, 0xad, 0x90]);
  });

  it('reemplazos: comillas, guiones, puntos suspensivos, espacio duro y emoji', () => {
    expect(textoEnBytes('“a” ‘b’ c–d—e … f g 😀')).toEqual([
      ...Buffer.from('"a" \'b\' c-d-e ... f g ?', 'ascii'),
    ]);
  });

  it('caracteres de control pasan a espacio (no se cuelan comandos)', () => {
    expect(textoCP850('a\nb\x1b@c')).toBe('a b @c');
  });

  it('un ticket completo de armarTicket', () => {
    const order: OrderTicket = {
      numero: 7,
      horaRetiro: '21:30',
      cliente: { nombre: 'Ana', telefono: '5493364123456' },
      items: [
        {
          productoId: 'p1',
          nombre: 'Lomo',
          precioUnitario: 9000,
          cantidad: 2,
          quitados: ['cebolla'],
          extras: [{ extraId: 'e1', nombre: 'Huevo', precio: 500, cantidad: 2 }],
          subtotal: 20000,
        },
      ],
      aclaracion: 'Sin sal',
      metodoPago: 'retiro',
      total: 20000,
    };
    const sep = '-'.repeat(48);
    const n = { tamano: 'normal', negrita: false, alineacion: 'izquierda' } as const;
    const alto = { ...n, tamano: 'alto' } as const;

    const esperado = [
      ...INICIO,
      ...bytesLinea({ tamano: 'gigante', negrita: true, alineacion: 'centro' }, '21:30'),
      ...bytesLinea({ tamano: 'grande', negrita: true, alineacion: 'centro' }, '#7'),
      ...bytesLinea({ ...n, negrita: true, alineacion: 'centro' }, 'Ana'),
      ...bytesLinea(n, sep),
      ...bytesLinea({ ...alto, negrita: true }, [0x32, 0x9e, ...Buffer.from(' Lomo')]), // 2× Lomo
      ...bytesLinea(alto, '   SIN cebolla'),
      ...bytesLinea(alto, [...Buffer.from('   + Huevo '), 0x9e, 0x32]), // + Huevo ×2
      ...bytesLinea(n, sep),
      ...bytesLinea({ ...n, negrita: true }, [...Buffer.from('ACLARACI'), 0xe0, 0x4e]), // ACLARACIÓN
      ...bytesLinea(n, 'Sin sal'),
      ...bytesLinea(n, sep),
      ...bytesLinea({ ...n, alineacion: 'derecha' }, 'TOTAL $ 20.000'),
      ...bytesLinea({ tamano: 'grande', negrita: true, alineacion: 'centro' }, 'COBRAR $ 20.000'),
      ...FINAL,
    ];

    expect(bytes(armarTicket(order))).toEqual(esperado);
  });
});
