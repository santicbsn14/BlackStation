import { describe, expect, it } from 'vitest';
import { EnvError, parseEnv } from '../src/config/env';

const valido = {
  API_URL: 'https://black-station-api.onrender.com',
  PRINT_KEY: 'k'.repeat(32),
  PRINTER_PORT: 'COM7',
  POLL_MS: '5000',
};

function errorDe(source: Record<string, string | undefined>): string {
  try {
    parseEnv(source);
  } catch (error) {
    expect(error).toBeInstanceOf(EnvError);
    return (error as EnvError).message;
  }
  throw new Error('parseEnv no tiró');
}

describe('parseEnv', () => {
  it('acepta un env válido', () => {
    expect(parseEnv(valido)).toEqual({ ...valido, POLL_MS: 5000 });
  });

  it('POLL_MS default 3000', () => {
    expect(parseEnv({ ...valido, POLL_MS: undefined }).POLL_MS).toBe(3000);
  });

  it('dice qué variables faltan', () => {
    const msg = errorDe({});
    expect(msg).toContain('API_URL: falta');
    expect(msg).toContain('PRINT_KEY: falta');
    expect(msg).toContain('PRINTER_PORT: falta');
    expect(msg).not.toContain('POLL_MS');
  });

  it('API_URL tiene que ser una URL http(s)', () => {
    expect(errorDe({ ...valido, API_URL: 'no-es-url' })).toContain(
      'API_URL: tiene que ser una URL',
    );
    expect(errorDe({ ...valido, API_URL: 'ftp://x.com' })).toContain('API_URL');
    expect(parseEnv({ ...valido, API_URL: 'http://localhost:3000' }).API_URL).toBe(
      'http://localhost:3000',
    );
  });

  it('API_URL sin barra final', () => {
    expect(errorDe({ ...valido, API_URL: 'http://localhost:3000/' })).toContain(
      'API_URL: sin barra final',
    );
  });

  it('PRINT_KEY mínimo 32 caracteres', () => {
    expect(errorDe({ ...valido, PRINT_KEY: 'k'.repeat(31) })).toContain(
      'PRINT_KEY: mínimo 32 caracteres',
    );
  });

  it('PRINTER_PORT no vacío', () => {
    expect(errorDe({ ...valido, PRINTER_PORT: '' })).toContain(
      'PRINTER_PORT: no puede estar vacía',
    );
    expect(errorDe({ ...valido, PRINTER_PORT: '   ' })).toContain('PRINTER_PORT');
  });

  it('POLL_MS entero ≥ 1000', () => {
    for (const valor of ['999', '1500.5', 'abc', '-3000', '']) {
      expect(errorDe({ ...valido, POLL_MS: valor })).toContain(
        'POLL_MS: tiene que ser un entero ≥ 1000',
      );
    }
    expect(parseEnv({ ...valido, POLL_MS: '1000' }).POLL_MS).toBe(1000);
  });
});
