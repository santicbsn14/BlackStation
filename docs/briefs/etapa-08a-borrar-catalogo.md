# Brief 08a — Script para borrar el catálogo de prueba

## Objetivo
Dejar la base de producción sin el catálogo del seed `--demo` antes de cargar el real. En producción
no hay nada cargado por la clienta: se borra todo el catálogo. Es un script de una sola vez.

## Docs a leer
- `CLAUDE.md`
- `docs/MODELO_DATOS.md` §3 (colecciones) y §8.2 (fotos)
- `docs/DEPLOY.md` §5.4 (cómo se corre un script contra producción desde Windows)
- `apps/api/src/scripts/recalcularReputaciones.ts` (patrón a seguir)

## Alcance
- Script nuevo `apps/api/src/scripts/borrarCatalogo.ts`, mismo patrón que `recalcularReputaciones`
  (solo pide `MONGODB_URI`, conecta, corre y cierra la conexión).
  - Comandos: `catalogo:borrar` (tsx + `.env`) y `catalogo:borrar:prod` (`dist/scripts`). Entrada
    nueva en `tsup.config.ts`.
  - Al arrancar, imprime contra qué está conectado: host del cluster y nombre de la base
    (`mongoose.connection.host` / `.name`), sin usuario ni contraseña. Ejemplo:
    "Conectado a cluster0.xxxxx.mongodb.net / blackstation".
  - **Sin `--confirmar`:** no escribe nada. Imprime cuántas categorías, productos y extras hay, la
    lista de nombres, cuántas fotos de Cloudinary se borrarían y si están los 2 clientes de prueba.
    Termina con "Nada borrado. Para borrar, correr con --confirmar."
  - **Con `--confirmar`:**
    1. Fotos: por cada producto con `fotoPublicId`, borrar la foto con `destroyImage` de
       `lib/cloudinary`. Si una falla, va al log y sigue. Si faltan las variables de Cloudinary y
       hay fotos para borrar, no borra nada y lo dice.
    2. `deleteMany({})` en `products`, `categories` y `extras`.
    3. Borrar los clientes de prueba por los `_id` de `seed/data/customers.json`, solo si no hay
       pedidos con su `telefono`.
    4. Resumen: cuántos de cada uno se borraron y cuántas fotos.
  - Se puede correr dos veces: con todo vacío, dice "Nada para borrar."
- No toca `orders`, `pickupSlots`, `settings`, `counters`, `users` ni otros clientes.
- Tests en `apps/api/test/` contra mongodb-memory-server (como el script de reputación, en un
  proceso aparte):
  - sin `--confirmar` no cambia nada;
  - con `--confirmar` deja las tres colecciones vacías;
  - un cliente de prueba con un pedido no se borra;
  - pedidos, settings y otros clientes quedan iguales;
  - la segunda corrida no falla.
  `destroyImage` va mockeado: ningún test sale a la red.
- `docs/DEPLOY.md`: sección nueva **§5.5 Borrar el catálogo de prueba (Etapa 08, una sola vez)**:
  - correrlo antes de cargar el catálogo real;
  - primero sin `--confirmar` para ver la lista, después con `--confirmar`;
  - las mismas notas de PowerShell que §5.4 (URI entre comillas simples, ojo con `&w=majority`);
  - para la foto de Cloudinary hacen falta sus variables en el entorno;
  - **aviso en negrita:** una vez cargado el catálogo real, no se vuelve a correr.
- `CLAUDE.md`: el comando nuevo en la tabla de comandos y en la carpeta `scripts/`.

## Qué NO
- No cambiar el seed ni sacar `--demo` (sirve para desarrollo).
- Sin cambios de front.

## Criterios de aceptación
- typecheck, lint, test y `build:api` pasan.
- `npm run catalogo:borrar -w @blackstation/api` contra `blackstation-dev` sin `--confirmar` lista
  el catálogo demo y no borra nada.

## Al terminar
- Guardar el brief en `docs/briefs/etapa-08a-borrar-catalogo.md`.
- Actualizar `docs/ESTADO.md`: entrada 08a, con la fila 08 "En curso".
- Commit + `git push` a `main`.
