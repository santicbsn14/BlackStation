# Brief Etapa 07a — Docs del deploy + print server (núcleo)

## Objetivo
1. Registrar en los docs el deploy de producción de la Etapa 05 (se hizo a mano) y corregir los desvíos de los docs.
2. Crear `apps/print-server`: consulta la cola de impresión, imprime cada ticket por ESC/POS en una Epson TM-T20IV-L por puerto serie virtual (COM), confirma que salió y manda el `ack`. Sin PM2 ni empaquetado (eso es la 07b).

## Docs a leer
- `CLAUDE.md`
- `docs/MODELO_DATOS.md` §3.4 (`impresoAt`), §5.7, §9 y §10
- `packages/shared/src/utils/ticket.ts` (`armarTicket`, `TicketLinea`, `TICKET_TAMANOS`)
- `docs/ESTADO.md` y `docs/DEPLOY.md`
- Como referencia de patrones: `apps/api/src/config/env.ts` y el `tsup` de la api

## Alcance

### Parte 1 — Docs
- `docs/ESTADO.md`:
  - Tabla de etapas: 05 → ✅ Cerrada (en producción). Orden de lo que falta: 07 (en curso) → 06 → 08. Que la tabla lo refleje.
  - Entrada nueva "Etapa 05: deploy a producción (hecho a mano)": API en Render **Free** (región Virginia) + web en **Render Static Site**; Atlas M0 en AWS N. Virginia, base `blackstation`; Cloudinary y UptimeRobot en cuentas de la clienta; `TRUST_PROXY=1` verificado; probado con un pedido real desde el celular; `PRINT_KEY` de producción generada. Los pedidos de prueba quedaron en el historial de ese día.
- `docs/DEPLOY.md`: aclarar que hoy la API está en **Free** y pasa a Starter cuando la clienta cargue la tarjeta (Settings → Instance Type). En Free no hay Shell: el seed se corre desde una compu local contra Atlas con la `MONGODB_URI` de producción; en Windows, si falla el DNS SRV, usar la URI sin `+srv` (los 3 hosts). UptimeRobot además mantiene despierta la API en Free.
- `CLAUDE.md`: `npm run build` es el que usa el Static Site de Render (Vercel solo para la demo con mocks). Sumar la sección `apps/print-server` (estructura, variables, comandos y cómo funciona el ciclo, en pocas líneas) y sacar el "todavía no existe".

### Parte 2 — `apps/print-server` (`@blackstation/print-server`)
ESM, TS strict con las reglas de `CLAUDE.md`. Consume `@blackstation/shared` (tipos de §9 y `armarTicket`).

**Env** (zod; si falta algo no arranca y dice qué). Se carga con `--env-file`, sin dotenv.
| Variable | Regla |
|---|---|
| `API_URL` | URL; sin barra final |
| `PRINT_KEY` | string, mínimo 32 caracteres |
| `PRINTER_PORT` | string no vacío (ej. `COM7`) |
| `POLL_MS` | entero ≥ 1000, default 3000 |

Timeouts fijos en el código: 15 s por request HTTP, 2 s para el estado de la impresora, 15 s para confirmar la impresión.

**Ticket → ESC/POS** (función pura `ticketABytes(lineas: TicketLinea[]): Buffer`). Bytes exactos, probados en la impresora real:
- Inicio: `ESC @` (`1B 40`) + `ESC t 2` (`1B 74 02`, codepage PC850).
- Cada línea: `ESC a n` (izquierda 0, centro 1, derecha 2) + `ESC E n` (negrita 1/0) + `GS ! n` + texto en CP850 + `LF`.
  - `GS ! n`: `normal` `00`, `alto` `01`, `grande` `11`, `gigante` `33`.
- Final: `GS ! 00`, `ESC E 0`, `ESC a 0` y corte parcial con avance `GS V 66 3` (`1D 56 42 03`).
- Texto: comillas tipográficas → `"` / `'`; guiones largos → `-`; `…` → `...`; espacio duro → espacio; cualquier otro carácter que no exista en CP850 → `?`. Tildes, ñ, ü, ¿, ¡, ×, ° salen tal cual en CP850.
- Armar el buffer con `node-thermal-printer` (type `EPSON`). Si no permite generar exactamente estos bytes, **frenar y avisar** antes de reemplazarlo.

**Impresora** (interfaz `Impresora`, para poder mockearla en tests), con `serialport` sobre `PRINTER_PORT`; abre y cierra el puerto en cada uso:
- `estado()`: vacía la entrada, manda `DLE EOT 1` (`10 04 01`) y espera 1 byte (2 s). Sin respuesta → `sin_conexion`. Bit 3 en 1 → fuera de línea: manda `DLE EOT 2` (`10 04 02`) para el motivo (bit 2 tapa abierta, bit 5 sin papel, bit 6 error). En línea responde `0x16`.
- `imprimir(bytes)`: escribe y espera el drain, después manda `GS r 1` (`1D 72 01`) y espera 1 byte (15 s). Respuesta = el ticket salió (la impresora contesta recién después de procesar lo anterior). Sin respuesta → error.
- Lo enviado con la impresora apagada se pierde (verificado): no hay cola.

**Cliente de la API**: `fetch` nativo con header `X-Print-Key` y `AbortSignal.timeout`. `getQueue()` (`GET /api/print/queue`) y `ack(id)` (`POST /api/print/:id/ack`). Errores tipados: red/timeout vs HTTP con `status` y `code` de §10.

**Ciclo** (`setTimeout` encadenado al terminar cada ciclo; nunca superpuestos):
1. `getQueue()`. Imprime de a uno, en el orden de la cola.
2. `pendientesAck`: set en memoria de los ids impresos con `ack` fallido por red. Al empezar cada ciclo se descartan los que ya no están en la cola. Si un pedido de la cola está en el set → **solo `ack`, sin reimprimir**.
3. Para el resto: `estado()` → si no está lista, no imprime ni manda `ack` y corta el ciclo. Si está lista → `imprimir()` → agrega a `pendientesAck` → `ack` → saca del set.
4. `ack` con 409 `NOT_CONFIRMED` o 404 → log, saca del set y sigue. `ack` con error de red → queda en el set y corta el ciclo. Error de impresión (sin respuesta de `GS r 1`) → sin `ack`, corta el ciclo (se reintenta en el próximo; un duplicado es aceptado, un ticket perdido no).
5. Próximo ciclo: `POLL_MS` si salió bien. Error de red o de la API: espera progresiva 3 → 6 → 12 → 30 s (máx.) y vuelve a `POLL_MS` al primer éxito. 401: log de error bien visible ("revisar PRINT_KEY") y 60 s. El proceso nunca termina por estos errores.
- SIGINT/SIGTERM: termina el ticket en curso, cierra el puerto y sale.

**Logs** (`console`, una línea con hora por evento): solo cambios de estado ("impresora sin conexión / fuera de línea: <motivo>", "impresora lista", "sin conexión con la API", "conexión recuperada", "PRINT_KEY inválida") y una línea por ticket impreso (`#<numero> (<id>) impreso`). Sin línea por ciclo. Sin nombre ni teléfono del cliente.

**Workspace**
- Scripts: `dev` (tsx watch con `--env-file=.env`), `build` (tsup a `dist/`, `noExternal` de `@blackstation/shared` y `node-thermal-printer`; `serialport` queda externo porque es nativo), `typecheck`, `test`.
- Raíz: `dev:print` y `build:print`. ESLint con globals de Node para `apps/print-server`.
- `.env.example` con las 4 variables; `.env` en `.gitignore`.
- Dependencias permitidas: `node-thermal-printer`, `serialport`, `zod`; dev: `tsup`, `tsx`, `vitest` (las mismas versiones que la api donde aplique).

## Qué NO
- Nada de PM2, `ecosystem.config.cjs`, tarea de Windows, `pack:print` ni README de instalación (07b).
- Sin cambios en la API, el front, `shared` ni `MODELO_DATOS.md`. Si algo de §9 no alcanza, frenar y avisar.
- Sin heartbeat ni aviso de "impresora desconectada" en el panel.

## Archivos a crear o modificar
- `apps/print-server/` completo: `package.json`, `tsconfig.json`, `tsup.config.ts`, `.env.example`, `src/{index.ts, config/env.ts, api/client.ts, printer/escpos.ts, printer/serial.ts, printer/types.ts, loop.ts, lib/log.ts}`, `test/`.
- Raíz: `package.json` (scripts), config de ESLint y `.gitignore` si hace falta.
- `docs/ESTADO.md`, `docs/DEPLOY.md`, `CLAUDE.md`.

## Criterios de aceptación
- Tests (Vitest, con fake timers y fakes de `Impresora` y API):
  - `ticketABytes`: inicio y final exactos; cada tamaño, alineación y negrita; `á Ó ñ × ¿ °` en CP850; reemplazos (comillas, guiones, `…`, emoji → `?`); un ticket completo de `armarTicket` contra su buffer esperado.
  - Ciclo: camino feliz en orden; impresora sin conexión y fuera de línea (no imprime ni manda `ack`); error de `GS r 1` (sin `ack`, reintenta); `ack` con error de red (el próximo ciclo solo manda `ack`, no reimprime); `pendientesAck` se limpia si el pedido ya no está en la cola; 409 y 404; 401 → 60 s; espera progresiva 3/6/12/30 y vuelta a `POLL_MS`; ciclos que no se superponen.
  - Env: cada regla y el default de `POLL_MS`.
- `npm run typecheck`, `lint`, `test`, `build` y `build:print` pasan.
- Prueba manual en mi compu (impresora en `COM7`, API local con `FORCE_OPEN=true`, web con `VITE_USE_MOCKS=false`, `npm run dev:print`):
  - confirmar un pedido → sale el ticket en ≤ 5 s y el panel lo muestra impreso;
  - reimprimir;
  - impresora apagada → no imprime; al prenderla, imprime lo acumulado;
  - tapa abierta → log con el motivo;
  - wifi apagado → espera progresiva y recupera;
  - pedido cancelado con la impresora apagada → no sale.
  - Lo que no se pueda probar queda en ESTADO como "Sin verificar".

## Al terminar
- Guardar este brief en `docs/briefs/etapa-07a-print-server.md`.
- Actualizar `docs/ESTADO.md` (fecha, qué se hizo, desvíos), sin código.
- Commit con prefijo y `git push` a `main`.
