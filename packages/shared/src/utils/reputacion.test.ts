import { describe, expect, it } from 'vitest';
import { REPUTACION_DEFAULT } from '../constants';
import type { Reputacion } from '../types/settings';
import { evaluarReputacion, type EventoReputacion } from './reputacion';

/**
 * Historial a partir de un string, del más nuevo al más viejo: `E` entregado, `N` no_retiro.
 * El primero es el de fecha más reciente.
 */
function historial(secuencia: string): EventoReputacion[] {
  const base = Date.UTC(2026, 10, 1);
  return [...secuencia].map((c, i) => ({
    tipo: c === 'N' ? 'no_retiro' : 'entregado',
    fecha: new Date(base - i * 86_400_000).toISOString(),
  }));
}

const reglas = (cambios: Partial<Reputacion> = {}): Reputacion => ({
  ...REPUTACION_DEFAULT,
  ...cambios,
});

describe('evaluarReputacion', () => {
  it('historial vacío → normal, 0/0', () => {
    expect(evaluarReputacion([], reglas())).toEqual({
      estado: 'normal',
      noShowsVigentes: 0,
      entregadosSeguidos: 0,
    });
  });

  it('✅✅❌✅✅✅✅✅❌❌ con defaults → 1 vigente, 2 seguidos, requiereTransferencia', () => {
    expect(evaluarReputacion(historial('EENEEEEENN'), reglas())).toEqual({
      estado: 'requiereTransferencia',
      noShowsVigentes: 1,
      entregadosSeguidos: 2,
    });
  });

  it('3 vigentes → bloqueado', () => {
    expect(evaluarReputacion(historial('NENEEN'), reglas())).toEqual({
      estado: 'bloqueado',
      noShowsVigentes: 3,
      entregadosSeguidos: 0,
    });
  });

  it('4 entregados seguidos no alcanzan para perdonar', () => {
    expect(evaluarReputacion(historial('EEEEN'), reglas()).noShowsVigentes).toBe(1);
  });

  it('noShowsTransferencia = 0 → sin regla de transferencia', () => {
    expect(evaluarReputacion(historial('NN'), reglas({ noShowsTransferencia: 0 })).estado).toBe(
      'normal',
    );
    expect(evaluarReputacion(historial('NNN'), reglas({ noShowsTransferencia: 0 })).estado).toBe(
      'bloqueado',
    );
  });

  it('noShowsBloqueo = 0 → nunca bloquea', () => {
    const r = evaluarReputacion(historial('NNNNN'), reglas({ noShowsBloqueo: 0 }));
    expect(r).toEqual({
      estado: 'requiereTransferencia',
      noShowsVigentes: 5,
      entregadosSeguidos: 0,
    });
  });

  it('los dos umbrales en 0 → siempre normal (pero cuenta los vigentes)', () => {
    const r = evaluarReputacion(
      historial('NNNN'),
      reglas({ noShowsTransferencia: 0, noShowsBloqueo: 0 }),
    );
    expect(r).toEqual({ estado: 'normal', noShowsVigentes: 4, entregadosSeguidos: 0 });
  });

  it('entregadosParaLimpiar = 0 → no se perdona nunca', () => {
    const r = evaluarReputacion(
      historial('EEEEEEEEEENEEEEEEEN'),
      reglas({ entregadosParaLimpiar: 0 }),
    );
    expect(r).toEqual({
      estado: 'requiereTransferencia',
      noShowsVigentes: 2,
      entregadosSeguidos: 10,
    });
  });

  it('entregadosParaLimpiar = 1 → un entregado perdona lo anterior', () => {
    const r = evaluarReputacion(historial('NENN'), reglas({ entregadosParaLimpiar: 1 }));
    expect(r.noShowsVigentes).toBe(1);
  });

  it('historial desordenado → mismo resultado que ordenado', () => {
    const ordenado = historial('EENEEEEENN');
    const desordenado = [...ordenado].reverse();
    [desordenado[2], desordenado[7]] = [desordenado[7]!, desordenado[2]!];
    expect(evaluarReputacion(desordenado, reglas())).toEqual(evaluarReputacion(ordenado, reglas()));
  });

  it('acepta Date además de ISO', () => {
    const eventos = historial('NE').map((e) => ({ ...e, fecha: new Date(e.fecha) }));
    expect(evaluarReputacion(eventos, reglas()).noShowsVigentes).toBe(1);
  });

  it('solo entregados → normal, todos seguidos', () => {
    expect(evaluarReputacion(historial('EEEEEEE'), reglas())).toEqual({
      estado: 'normal',
      noShowsVigentes: 0,
      entregadosSeguidos: 7,
    });
  });
});
