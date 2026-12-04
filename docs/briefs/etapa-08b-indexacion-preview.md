# Brief 08b — Indexación, preview del link y ajuste de la comanda

## Objetivo
Que Google indexe la parte pública y no el panel, que el link de la web se vea con preview al
compartirlo por WhatsApp, y corregir el texto de la comanda para un cliente puesto a mano sin
no-shows.

## Docs a leer
- `CLAUDE.md`
- `docs/DESIGN_SYSTEM.md` §10 (marca)
- `docs/DEPLOY.md` §6 (Static Site)
- `apps/web/src/features/admin/components/reputacionTexto.ts`

## Alcance
1. **robots.txt** — `apps/web/public/robots.txt`: `User-agent: *` + `Allow: /`. No bloquear
   `/admin`: si Google no puede entrar, no ve el `noindex`.
2. **noindex fuera de la parte pública**
   - Hook genérico `hooks/useNoIndex.ts`: al montar agrega
     `<meta name="robots" content="noindex, nofollow">` al `<head>` y lo saca al desmontar.
   - Se usa en el layout del panel (todo `/admin`, login incluido), en el checkout y en el
     seguimiento `/pedido/:codigo`. El catálogo (`/`) queda indexable.
   - `DEPLOY.md` §6: paso nuevo para cargar a mano en el Static Site de Render
     (Settings → Headers) el header `X-Robots-Tag: noindex` para la ruta `/admin/*`.
3. **Meta y Open Graph** en `apps/web/index.html`:
   - `description`: "Lomitos, hamburguesas y sánguches en San Nicolás. Armá tu pedido online,
     elegí el horario y pasá a retirar."
   - `og:title` "Black Station", `og:description` con el mismo texto, `og:type` website,
     `og:locale` es_AR, `og:url` e `og:image` absolutos, `og:image:width`/`height`, y
     `twitter:card` summary_large_image.
   - `theme-color` `#0C0C0C`.
   - La URL base sale de `VITE_SITE_URL`, con el reemplazo `%VITE_SITE_URL%` de Vite en el HTML.
     Va en `.env.example` (con `http://localhost:5173`) y en `CLAUDE.md`. Si falta en el build de
     producción, el build falla con un mensaje claro: un preview con una URL rota no se nota hasta
     que alguien comparte el link.
   - `DEPLOY.md` §6: `VITE_SITE_URL` en las variables del Static Site (la URL pública de la web,
     sin barra final), con una nota para cambiarla si se pasa a un dominio propio (§10).
4. **Imagen de preview provisoria** — `apps/web/public/og.png`, de 1200×630 y menos de 300 KB:
   fondo `#0C0C0C` y `assets/brand/logo.svg` centrado, a unos 60 % del alto. Se genera una vez
   con lo que haga falta (por ejemplo, sharp o playwright desde una carpeta temporal), sin
   agregar dependencias al repo. Es provisoria hasta que lleguen los assets finales: se reemplaza
   el archivo con el mismo nombre. Anotarlo en `DESIGN_SYSTEM.md` §10.
5. **Comanda** — `porQueReputacionCorto`: con `estadoManual` y 0 no-shows vigentes devuelve
   "puesto a mano" (en la comanda se ve "· puesto a mano"). Con 1 o más sigue "N no-shows (a mano)".
   Ajustar el comentario de la función y sumar o ajustar sus tests si los hay.

## Qué NO
- Sin sitemap ni datos estructurados.
- No cambiar el título de la pestaña del panel (`useDocumentTitle`).
- No tocar la API.

## Criterios de aceptación
- typecheck, lint, test y `build` pasan. `build` con `VITE_SITE_URL` vacía en modo producción
  falla con el mensaje.
- En el `dist`, `index.html` tiene las meta con la URL absoluta y `robots.txt` y `og.png` están
  en la raíz.
- Con mocks: en `/admin`, `/checkout` y `/pedido/:codigo` está el meta `noindex`; en `/` no está,
  y al volver de `/admin` a `/` desaparece.
- Comanda con mocks: el fixture manual con 0 vigentes dice "· puesto a mano".

## Al terminar
- Guardar el brief en `docs/briefs/etapa-08b-indexacion-preview.md`.
- `docs/ESTADO.md`:
  - entrada 08b;
  - en la 08a, sumar que `catalogo:borrar` se corrió en producción el 2026-12-04: 2 categorías,
    5 productos, 2 extras y 5 fotos borradas;
  - fila 08 al día.
- Commit + `git push` a `main`.
