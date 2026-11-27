import type { TicketAlineacion, TicketLinea, TicketTamano } from '@blackstation/shared';
import { BreakLine, CharacterSet, PrinterTypes, ThermalPrinter } from 'node-thermal-printer';

/** `GS ! n`: nibble alto = ancho - 1, bajo = alto - 1. `setTextSize(a, b)` de la librería arma `0xab`. */
const TAMANO: Record<TicketTamano, readonly [number, number]> = {
  normal: [0, 0], // 00
  alto: [0, 1], // 01: doble alto, ancho normal
  grande: [1, 1], // 11: doble ancho y alto
  gigante: [3, 3], // 33: cuádruple
};

/** Inicializa la impresora (borra el buffer y vuelve los modos al default). */
const ESC_ARROBA = Buffer.from([0x1b, 0x40]);

/**
 * Corte parcial con avance: `GS V 66 3`. El `partialCut()` de la librería no sirve: manda
 * `ESC d 4` ×2, `GS V 1` y `ESC @`.
 */
const CORTE_PARCIAL = Buffer.from([0x1d, 0x56, 0x42, 0x03]);

/** Caracteres de 0x80 a 0xFF de CP850 (Multilingual Latin I), en orden. */
const CP850_ALTOS =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐' +
  '└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´­±‗¾¶§÷¸°¨·¹³²■ ';
const EN_CP850 = new Set(CP850_ALTOS);

const REEMPLAZOS: Record<string, string> = {
  '‘': "'", // ‘
  '’': "'", // ’
  '‚': "'", // ‚
  '‛': "'", // ‛
  '′': "'", // ′
  '“': '"', // “
  '”': '"', // ”
  '„': '"', // „
  '‟': '"', // ‟
  '″': '"', // ″
  '‒': '-', // ‒
  '–': '-', // –
  '—': '-', // —
  '―': '-', // ―
  '−': '-', // −
  '…': '...', // …
  ' ': ' ', // espacio duro
  ' ': ' ',
  ' ': ' ',
};

/**
 * Deja el texto listo para CP850: tipográficos a ASCII y lo que no existe en CP850 → `?`. Así la
 * librería nunca cambia de codepage por su cuenta. Los caracteres de control (salto de línea, tab,
 * `ESC`…) pasan a espacio: en el texto serían comandos para la impresora.
 */
export function textoCP850(texto: string): string {
  let salida = '';
  for (const char of texto.normalize('NFC')) {
    const reemplazo = REEMPLAZOS[char];
    if (reemplazo !== undefined) {
      salida += reemplazo;
      continue;
    }
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) salida += ' ';
    else if (code < 0x80 || EN_CP850.has(char)) salida += char;
    else salida += '?';
  }
  return salida;
}

function alinear(printer: ThermalPrinter, alineacion: TicketAlineacion): void {
  if (alineacion === 'centro') printer.alignCenter();
  else if (alineacion === 'derecha') printer.alignRight();
  else printer.alignLeft();
}

/**
 * Ticket → bytes ESC/POS para la TM-T20IV-L:
 * `ESC @`, `ESC t 2` (PC850); por línea `ESC a n`, `ESC E n`, `GS ! n`, texto y `LF`;
 * al final `GS ! 0`, `ESC E 0`, `ESC a 0` y corte parcial.
 */
export function ticketABytes(lineas: TicketLinea[]): Buffer {
  const printer = new ThermalPrinter({
    type: PrinterTypes.EPSON,
    interface: '', // sin interfaz: solo arma el buffer
    breakLine: BreakLine.NONE, // las líneas largas las corta la impresora
  });
  // `initHardware()` hace esto pero no está en los tipos de la librería.
  printer.add(ESC_ARROBA);
  // Después de `ESC @`, que vuelve el codepage al default.
  printer.setCharacterSet(CharacterSet.PC850_MULTILINGUAL);

  for (const linea of lineas) {
    alinear(printer, linea.alineacion);
    printer.bold(linea.negrita);
    printer.setTextSize(...TAMANO[linea.tamano]);
    printer.println(textoCP850(linea.texto));
  }

  printer.setTextSize(0, 0);
  printer.bold(false);
  printer.alignLeft();
  printer.add(CORTE_PARCIAL);

  return printer.getBuffer();
}
