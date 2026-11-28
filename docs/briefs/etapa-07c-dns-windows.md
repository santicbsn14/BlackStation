# Brief 07c — DNS públicos para Mongo en Windows

## Objetivo
Que la API y el seed conecten a Atlas con `mongodb+srv://` en Windows. Hoy fallan con `querySrv ECONNREFUSED` porque Node no resuelve los registros SRV con el DNS del sistema.

## Docs a leer
- `CLAUDE.md` (sección `apps/api`)
- `docs/DEPLOY.md` (seed desde una compu local)

## Alcance
- `apps/api/src/db/connect.ts`: si `process.platform === 'win32'`, antes de conectar, `dns.setServers(['1.1.1.1', '8.8.8.8'])` y `dns.promises.setServers(...)` con los mismos. En Linux (Render) no se toca nada. Comentario corto explicando el porqué. Nunca loguear la URI.
- `apps/api/.env.example`: la URI de ejemplo sin la forma `usuario:password@host.mongodb.net`. Explicar en un comentario de dónde sale en Atlas. Ningún ejemplo de URI con credenciales en el repo.
- `docs/DEPLOY.md`: sacar lo de "en Windows usar la URI sin `+srv`". La API y el seed ya resuelven el SRV solos en Windows.

## Qué NO
- Nada más de la API, ni del front, `shared` o el print server.

## Criterios de aceptación
- typecheck, lint, test y `build:api` pasan.
- En mi compu (Windows), `npm run dev:api` con la URI `mongodb+srv://` de desarrollo conecta y `/health` da 200.

## Al terminar
- Guardar el brief en `docs/briefs/etapa-07c-dns-windows.md`.
- Entrada corta en `docs/ESTADO.md`.
- Commit con prefijo y `git push` a `main`.
