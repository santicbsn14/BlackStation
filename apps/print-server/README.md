# Black Station — Print server

Programa que corre en la notebook del local: cada pocos segundos le pregunta a la API si hay
pedidos confirmados para imprimir, imprime el ticket en la Epson TM-T20IV-L y le avisa a la API
que salió (el panel lo muestra como impreso). Queda siempre levantado con **PM2** y arranca solo
con Windows, aunque nadie inicie sesión.

Todos los comandos son de **PowerShell**.

---

## Requisitos

1. **Node 24 LTS** (instalador de [nodejs.org](https://nodejs.org), con las opciones por defecto).
   Verificar en una terminal nueva: `node -v` → `v24.x`.
2. **Driver TM Virtual Port Driver** de Epson (de la página de soporte de la TM-T20IV-L). Bajar la
   versión **sin "Europe"** en el nombre (la de la región AR).
3. **Asignar el puerto COM**: con la impresora enchufada por USB y prendida, abrir como
   administrador `C:\Program Files (x86)\EPSON\TMCOMUSB\EpsonPA.exe`:
   - elegir un COM **libre** (evitar los que ya están en uso, por ejemplo los de Bluetooth);
   - tipo **"TM printer port"**;
   - **Assign Port**.
     Anotar el COM (por ejemplo `COM7`): va en el `.env`.
4. **Prueba rápida de la impresora** (cambiar `COM7` por el que asignaste):
   ```powershell
   $p = New-Object System.IO.Ports.SerialPort 'COM7', 38400
   $p.ReadTimeout = 2000
   $p.Open()
   $p.Write([byte[]](0x10, 0x04, 0x01), 0, 3)   # DLE EOT 1: estado de la impresora
   '0x{0:X2}' -f $p.ReadByte()
   $p.Close()
   ```
   - En línea responde **`0x16`**.
   - Otro valor (por ejemplo `0x1E`) → está fuera de línea: tapa abierta, sin papel o en error.
   - Error de timeout → no contesta: revisar USB, COM y que esté prendida.
   - "Access denied" → el COM está ocupado por otro programa (o por el print server ya
     instalado: `pm2 stop bs-print` antes de probar).

---

## Instalación

Desde la **cuenta de Windows que usa el local** (la tarea de arranque corre con esa cuenta).

### 1. PM2 y la carpeta de PM2

```powershell
[Environment]::SetEnvironmentVariable('PM2_HOME', 'C:\BlackStation\.pm2', 'User')
```

**Cerrar la terminal y abrir una nueva** (para que tome `PM2_HOME`). Verificar:
`$env:PM2_HOME` → `C:\BlackStation\.pm2`. Todo lo de PM2 (procesos guardados, módulos) queda en
esa carpeta; así la tarea de arranque y la terminal ven lo mismo.

```powershell
npm i -g pm2
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 10M
pm2 set pm2-logrotate:retain 7
```

Rota los logs una vez por día (y antes si un archivo llega a 10 MB) y guarda los últimos 7.

### 2. Descomprimir

Descomprimir `bs-print-server-<fecha>.zip` en **`C:\BlackStation\print-server`** (adentro tienen que
quedar `dist\`, `package.json`, `ecosystem.config.cjs`, etc.).

### 3. `.env`

```powershell
cd C:\BlackStation\print-server
Copy-Item .env.example .env
notepad .env
```

| Variable       | Valor                                                                            |
| -------------- | -------------------------------------------------------------------------------- |
| `API_URL`      | La URL de la API de producción, sin `/` al final (`https://<api>.onrender.com`). |
| `PRINT_KEY`    | La `PRINT_KEY` de producción (la misma que tiene la API en Render).              |
| `PRINTER_PORT` | El COM de **esta** notebook (paso 3 de Requisitos).                              |
| `POLL_MS`      | Dejar `3000`.                                                                    |

### 4. Dependencias

```powershell
npm install --omit=dev
```

### 5. Levantar y guardar

```powershell
pm2 start ecosystem.config.cjs
pm2 save
pm2 logs bs-print
```

En el log tiene que aparecer `print server iniciado: …`. Salir de los logs con `Ctrl+C` (el print
server sigue corriendo).

### 6. Arranque con Windows

PowerShell **como administrador** (clic derecho → "Ejecutar como administrador", con la misma
cuenta):

```powershell
cd C:\BlackStation\print-server
powershell -ExecutionPolicy Bypass -File .\scripts\instalar-tarea.ps1
```

Registra la tarea **"BlackStation Print Server"**: 30 s después de prender la notebook corre
`pm2 resurrect`, sin que nadie inicie sesión. Para borrarla:
`powershell -ExecutionPolicy Bypass -File .\scripts\instalar-tarea.ps1 -Desinstalar`.

### 7. Reiniciar y verificar

1. Reiniciar Windows. **No** iniciar sesión; esperar un minuto.
2. Hacer un pedido de prueba y confirmarlo desde el panel → el ticket sale.
3. Iniciar sesión, abrir una terminal y correr `pm2 status` → `bs-print` en **online**.

---

## Checklist de la notebook

En **Configuración → Sistema → Energía** (y "Opciones de energía" del Panel de control):

- [ ] **Enchufada: no suspender nunca** (pantalla puede apagarse; el equipo no).
- [ ] **No apagar el disco duro** (Opciones avanzadas → Disco duro → "Nunca" enchufada).
- [ ] **Suspensión selectiva de USB: deshabilitada** (Opciones avanzadas → Configuración de USB).
- [ ] Si la usan **con la tapa cerrada**: "Al cerrar la tapa" → **No hacer nada** (enchufada).

---

## Comandos

| Comando                | Para qué                                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------------------------- |
| `pm2 status`           | Ver si `bs-print` está online.                                                                       |
| `pm2 logs bs-print`    | Ver el log en vivo (`Ctrl+C` para salir). Los archivos están en `C:\BlackStation\print-server\logs`. |
| `pm2 restart bs-print` | Reiniciar (después de cambiar el `.env` o actualizar).                                               |

---

## Actualizar

1. Descomprimir el zip nuevo en una carpeta aparte.
2. En `C:\BlackStation\print-server`, reemplazar **`dist\`** por el nuevo.
3. Si cambió `package.json`: reemplazarlo y correr `npm install --omit=dev`.
4. `pm2 restart bs-print`.

El `.env` y `logs\` **no se tocan**.

---

## Problemas comunes

| Síntoma                                             | Qué hacer                                                                                                                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| No imprime                                          | `pm2 logs bs-print` y buscar el último mensaje.                                                                                                              |
| `impresora sin conexión: <motivo>`                  | USB desenchufado, COM equivocado, impresora apagada o tapa abierta (con la tapa abierta no responde al estado). Al resolverlo imprime lo que estaba en cola. |
| `impresora sin conexión: ... Access denied`         | Otro programa tiene el COM abierto (utilidad de Epson, terminal serie): cerrarlo.                                                                            |
| `impresora fuera de línea: <motivo>`                | Tapa abierta, sin papel o error: resolverlo y sigue sola.                                                                                                    |
| `PRINT_KEY inválida`                                | Revisar `PRINT_KEY` en el `.env` (tiene que ser la de la API de producción) y `pm2 restart bs-print`.                                                        |
| `sin conexión con la API`                           | Sin internet o la API caída. Reintenta sola; al volver dice `conexión recuperada`.                                                                           |
| Cambió el COM (otro puerto USB, driver reinstalado) | Corregir `PRINTER_PORT` en el `.env` y `pm2 restart bs-print`.                                                                                               |
| `pm2 status` no muestra `bs-print`                  | Revisar que `$env:PM2_HOME` sea `C:\BlackStation\.pm2` (terminal nueva). Si falta: paso 5 de nuevo.                                                          |
