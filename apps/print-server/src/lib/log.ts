export type Logger = {
  info(mensaje: string): void;
  error(mensaje: string): void;
};

function hora(): string {
  const d = new Date();
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}`;
}

/** Una línea por evento, con la hora local adelante. */
export const consoleLogger: Logger = {
  info: (mensaje) => console.log(`[${hora()}] ${mensaje}`),
  error: (mensaje) => console.error(`[${hora()}] ${mensaje}`),
};
