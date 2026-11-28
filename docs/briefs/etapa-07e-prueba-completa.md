# Brief 07e — Registrar la prueba completa del print server

## Objetivo
Dejar en los docs que el print server se probó entero en la compu de Santiago (TM-T20IV-L en COM7, API local con FORCE_OPEN, instalado desde el zip según el README, con PM2 y la tarea de Windows).

## Docs a leer
- `docs/ESTADO.md` (entradas 07a, 07b, 07c y 07d)
- `apps/print-server/README.md`

## Alcance
- `docs/ESTADO.md`: entrada nueva del 2026-11-28 "Etapa 07: prueba completa en la compu de Santiago". Verificado:
  - pedido confirmado → ticket y figura impreso en el panel;
  - reimprimir;
  - impresora apagada → al prenderla imprime lo acumulado;
  - tapa abierta → no imprime y al cerrarla sale;
  - pedido cancelado con la impresora apagada → no sale;
  - API caída → un solo log y "conexión recuperada" al volver;
  - matar el proceso → PM2 lo levanta (↺ 1);
  - `pm2 stop` justo después de confirmar → el ticket sale completo;
  - reinicio sin iniciar sesión → la tarea lo levanta, `pm2 status` online desde la terminal e imprime.
  Sacar de "Sin verificar" lo que cubre esta prueba en 07a y 07b.
- Desvío a anotar: con la tapa abierta, la TM-T20IV-L no responde a `DLE EOT`, así que el log dice "impresora sin conexión: no respondió al estado" en vez de "fuera de línea: tapa_abierta". El comportamiento es el correcto (no imprime y sale al cerrarla).
- `README.md` → Problemas comunes: la fila de "impresora sin conexión" suma "tapa abierta".
- Fila de la Etapa 07 en la tabla: "probado en la compu de Santiago; falta la instalación en el local".

## Qué NO
- Sin cambios de código.

## Al terminar
- Guardar el brief en `docs/briefs/etapa-07e-prueba-completa.md`.
- Commit con prefijo (`docs:`) y `git push` a `main`.
