# Brief Etapa 07b — PM2, arranque con Windows, empaquetado e instalación

## Objetivo
Que el print server de la 07a quede siempre levantado en la notebook del local con PM2, que arranque solo con Windows, y que se instale y actualice con un zip y un README, sin git en la notebook. De paso, sacar de `DEPLOY.md` el ejemplo de URI que disparó la alerta de secretos de GitHub.

## Docs a leer
- `CLAUDE.md` (sección `apps/print-server`)
- `docs/ESTADO.md` (entrada de la 07a: desvíos y "Sin verificar")
- `docs/briefs/etapa-07a-print-server.md`
- `docs/DEPLOY.md` (sección del seed desde una compu local)

## Alcance

### 1. PM2 — `apps/print-server/ecosystem.config.cjs`
- `name: 'bs-print'`, `script: 'dist/index.js'`, `node_args: '--env-file=.env'`, `cwd` = la carpeta del archivo.
- `autorestart: true`, `exp_backoff_restart_delay` (si el proceso se cae en loop, por ejemplo por un `.env` mal puesto, reintenta cada vez más espaciado y no satura), sin `watch`.
- Logs en `logs/` (out y error), con fecha y hora en cada línea.
- `windowsHide: true` (que no aparezcan ventanas de consola).
- **Cierre limpio en Windows:** PM2 no puede mandar SIGINT en Windows. Usar `shutdown_with_message: true` y `kill_timeout: 20000` (alcanza para terminar un ticket con los 15 s de `GS r 1`). En `src/index.ts`, además de SIGINT/SIGTERM, escuchar `process.on('message')` con `'shutdown'` y hacer el mismo cierre. Es el único cambio de lógica permitido.

### 2. Arranque con Windows — `apps/print-server/scripts/instalar-tarea.ps1`
- `pm2 startup` no funciona en Windows: se usa una **tarea del Programador de tareas**.
- El script, corrido como administrador:
  - setea la variable de usuario `PM2_HOME=C:\BlackStation\.pm2`, para que la tarea y la terminal del usuario usen el mismo daemon de PM2;
  - registra la tarea "BlackStation Print Server": se dispara **al iniciar el sistema**, con 30 s de demora (que levanten la red y el USB);
  - corre con el usuario actual, `LogonType S4U` (funciona aunque nadie inicie sesión y no guarda la contraseña) y privilegios máximos;
  - la acción corre `pm2 resurrect` con esa `PM2_HOME` (la ruta de `pm2.cmd` se resuelve con `Get-Command`).
- Parámetro `-Desinstalar`: borra la tarea.
- Si después de reiniciar, `pm2 status` desde la terminal del usuario no ve el proceso que levantó la tarea, **frenar y avisar**. No probar alternativas por tu cuenta.

### 3. Empaquetado — `npm run pack:print` (raíz)
- Script en Node (`apps/print-server/scripts/pack.mjs`), sin dependencias nuevas:
  - corre `build:print`;
  - arma `apps/print-server/release/print-server/` con:
    - `dist/`;
    - un `package.json` mínimo: `private`, `type: module` y en `dependencies` solo `serialport`, con la versión exacta instalada;
    - `ecosystem.config.cjs`, `.env.example`, `scripts/instalar-tarea.ps1` y `README.md`;
  - comprime todo en `apps/print-server/release/bs-print-server-<YYYY-MM-DD>.zip` con `Compress-Archive`, llamado desde Node.
- `release/` en `.gitignore`.
- El `dist` tiene que correr solo con lo que instala `npm install --omit=dev` en esa carpeta: `shared` y `node-thermal-printer` van bundleados; `serialport` queda externo.

### 4. `apps/print-server/README.md` (en español, para instalar en el local)
- **Requisitos:**
  - Node 24 LTS.
  - Driver **TM Virtual Port Driver** (Epson, versión sin "Europe" para la región AR).
  - Asignar el COM con `C:\Program Files (x86)\EPSON\TMCOMUSB\EpsonPA.exe` como administrador: un COM libre, "TM printer port", "Assign Port". Evitar los COM ocupados (por ejemplo, los de Bluetooth).
  - Prueba rápida de la impresora en PowerShell con `DLE EOT 1`: en línea responde `0x16`.
- **Instalación paso a paso:**
  1. `npm i -g pm2`, `pm2 install pm2-logrotate` y configurarlo (10 MB por archivo, 7 días).
  2. Descomprimir en `C:\BlackStation\print-server`.
  3. Crear el `.env` desde `.env.example` (`API_URL` de producción, `PRINT_KEY` de producción, el COM de esa notebook).
  4. `npm install --omit=dev`.
  5. `pm2 start ecosystem.config.cjs` y `pm2 save`.
  6. `instalar-tarea.ps1` como administrador.
  7. Reiniciar y verificar.
- **Checklist de la notebook:** no suspender nunca enchufada, no apagar el disco, suspensión selectiva de USB desactivada y, si la usan cerrada, que no se suspenda al cerrar la tapa.
- **Comandos:** `pm2 status`, `pm2 logs bs-print`, `pm2 restart bs-print`.
- **Actualizar:** reemplazar `dist/` (y `package.json` si cambió + `npm install --omit=dev`), `pm2 restart bs-print`. El `.env` y `logs/` no se tocan.
- **Problemas comunes:**
  - no imprime → `pm2 logs bs-print`;
  - "impresora sin conexión" → USB, COM o impresora apagada;
  - "PRINT_KEY inválida" → revisar el `.env`;
  - cambió el COM → corregir `PRINTER_PORT` y `pm2 restart bs-print`.

### 5. Docs
- `docs/DEPLOY.md`: reescribir el ejemplo de URI sin `+srv` **sin la forma `usuario:password@host.mongodb.net`**. Explicar en texto de dónde se saca en Atlas y dónde va la contraseña. Ningún ejemplo de URI con credenciales en el repo.
- `CLAUDE.md`: comandos `pack:print` y lo de PM2 en la sección `apps/print-server` (pocas líneas, con un link al README).

## Qué NO
- Fuera de `src/index.ts` (cierre por mensaje), no tocar la lógica del print server.
- Sin cambios en la API, el front, `shared` ni `MODELO_DATOS.md`.
- No instalar PM2 como servicio de Windows (`pm2-installer`, `node-windows`, etc.).

## Archivos a crear o modificar
- `apps/print-server/ecosystem.config.cjs`, `scripts/instalar-tarea.ps1`, `scripts/pack.mjs`, `README.md` y `src/index.ts` (solo el cierre).
- Raíz: `package.json` (`pack:print`) y `.gitignore` (`release/`, `logs/`).
- `docs/DEPLOY.md`, `CLAUDE.md` y `docs/ESTADO.md`.

## Criterios de aceptación
- `npm run typecheck`, `lint`, `test`, `build`, `build:print` y `pack:print` pasan. El zip se genera.
- En una carpeta temporal fuera del repo (el zip descomprimido + `npm install --omit=dev` + `.env`), `node --env-file=.env dist/index.js` arranca.
- En mi compu, con la impresora en `COM7` y la API local con `FORCE_OPEN=true`:
  - `pm2 start` + `pm2 save` y el ticket sale al confirmar un pedido;
  - matar el proceso de Node → PM2 lo levanta solo;
  - `pm2 stop bs-print` mientras imprime → el ticket termina antes de cerrar;
  - reiniciar Windows → la tarea lo levanta sin iniciar sesión y `pm2 status` lo ve desde la terminal;
  - `pm2 logs` muestra fecha y hora y `pm2-logrotate` está activo.
- También las pruebas manuales que quedaron "Sin verificar" en la 07a:
  - pedido confirmado → ticket en ≤ 5 s y el panel lo muestra impreso;
  - reimprimir;
  - impresora apagada → al prenderla imprime lo acumulado;
  - tapa abierta → motivo en el log;
  - wifi apagado → espera progresiva y recupera;
  - pedido cancelado con la impresora apagada → no sale.
- Lo que no se pueda probar queda en ESTADO como "Sin verificar".

## Al terminar
- Guardar este brief en `docs/briefs/etapa-07b-pm2-instalacion.md`.
- Actualizar `docs/ESTADO.md` (fecha, qué se hizo, desvíos), sin código.
- Commit con prefijo y `git push` a `main`.
