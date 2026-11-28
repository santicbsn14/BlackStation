# Brief 07d — Fix: el COM virtual de Epson no soporta drain

## Objetivo
El print server nunca habla con la impresora: `drain` (FlushFileBuffers) falla en el COM virtual del TM Virtual Port Driver con "Unknown error code 50" (no soportado), y eso se toma como "impresora sin conexión". Verificado a mano en COM7: open, flush y write andan; drain falla; la impresora responde `0x16` igual.

## Docs a leer
- `CLAUDE.md` (sección `apps/print-server`)
- `docs/briefs/etapa-07a-print-server.md` (impresora y confirmación con `GS r 1`)

## Alcance
- `apps/print-server/src/printer/serial.ts`: `escribir()` ya no llama a `drain`. Resuelve con el callback de `write`. La confirmación real sigue siendo la respuesta de la impresora (`DLE EOT` en `estado()`, `GS r 1` en `imprimir()`).
- El log de "impresora sin conexión" incluye el motivo real cuando lo hay (por ejemplo "sin conexión: Opening COM7: Access denied" o "sin conexión: no respondió al estado"). Sigue saliendo solo cuando cambia el estado.
- Tests que cubran lo que cambió con los fakes que ya existen. Sin dependencias nuevas.
- Comentario corto en `serial.ts` explicando por qué no se usa `drain`.

## Qué NO
- No cambiar timeouts, el ciclo ni los bytes ESC/POS.
- Nada fuera de `apps/print-server` (salvo ESTADO y el brief).

## Criterios de aceptación
- typecheck, lint, test, `build:print` y `pack:print` pasan.
- En mi compu (`C:\BlackStation\print-server`, actualizado según el README): con un pedido confirmado en cola, el ticket sale y el log dice `#<número> (...) impreso`.

## Al terminar
- Guardar el brief en `docs/briefs/etapa-07d-fix-drain.md`.
- Entrada corta en `docs/ESTADO.md`.
- Commit con prefijo y `git push` a `main`.
