import {
  isErrorCode,
  type ErrorCode,
  type Order,
  type PrintAckResponse,
} from '@blackstation/shared';

/** No se llegó a tener respuesta: sin red, DNS, conexión rechazada o timeout. */
export class ApiNetworkError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ApiNetworkError';
  }
}

/** La API respondió con error. `code` es el de §10 (o `null` si el cuerpo no lo trae). */
export class ApiHttpError extends Error {
  readonly status: number;
  readonly code: ErrorCode | null;

  constructor(status: number, code: ErrorCode | null, message: string) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
    this.code = code;
  }
}

export type PrintApi = {
  /** `GET /api/print/queue`: pedidos a imprimir, en orden. */
  getQueue(): Promise<Order[]>;
  /** `POST /api/print/:id/ack`. */
  ack(id: string): Promise<PrintAckResponse>;
};

export type PrintApiOptions = {
  apiUrl: string;
  printKey: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
};

const TIMEOUT_MS = 15_000;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function errorHttp(status: number, body: unknown): ApiHttpError {
  const error = isObject(body) && isObject(body.error) ? body.error : undefined;
  const code =
    error && typeof error.code === 'string' && isErrorCode(error.code) ? error.code : null;
  const message = error && typeof error.message === 'string' ? error.message : `HTTP ${status}`;
  return new ApiHttpError(status, code, message);
}

export function createPrintApi({
  apiUrl,
  printKey,
  timeoutMs = TIMEOUT_MS,
  fetchFn = fetch,
}: PrintApiOptions): PrintApi {
  async function request(method: 'GET' | 'POST', path: string): Promise<unknown> {
    let res: Response;
    try {
      res = await fetchFn(`${apiUrl}${path}`, {
        method,
        headers: { 'X-Print-Key': printKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timeout = error instanceof DOMException && error.name === 'TimeoutError';
      throw new ApiNetworkError(timeout ? 'timeout' : 'sin red', { cause: error });
    }

    let body: unknown;
    try {
      body = await res.json();
    } catch (error) {
      if (!res.ok) throw errorHttp(res.status, undefined);
      // Cuerpo que no es JSON → respuesta inválida; cualquier otro error es la conexión cortada.
      if (error instanceof SyntaxError)
        throw new ApiHttpError(res.status, null, 'respuesta inválida');
      throw new ApiNetworkError('conexión cortada', { cause: error });
    }
    if (!res.ok) throw errorHttp(res.status, body);
    return body;
  }

  return {
    async getQueue() {
      const body = await request('GET', '/api/print/queue');
      if (!isObject(body) || !Array.isArray(body.orders)) {
        throw new ApiHttpError(200, null, 'respuesta inválida');
      }
      return body.orders as Order[];
    },
    async ack(id) {
      const body = await request('POST', `/api/print/${encodeURIComponent(id)}/ack`);
      if (!isObject(body) || body.ok !== true) {
        throw new ApiHttpError(200, null, 'respuesta inválida');
      }
      return body as PrintAckResponse;
    },
  };
}
