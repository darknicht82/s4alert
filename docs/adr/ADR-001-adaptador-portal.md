# ADR-001 · Fuente de datos del portal

- **Estado:** aceptado
- **Decisores:** equipo WFM GM / desarrollo

## Contexto

La extensión necesita el listado de solicitudes del área WFM GM con `# de trámite`, nombre, área, estado, fecha/hora de creación y enlace. La pantalla `/requests` es una SPA React detrás de sesión corporativa. No se conocen endpoints públicos estables de su API y no se deben inventar rutas ni credenciales. La extensión no incluye mocks ni modo demo: trabaja con los datos reales que renderiza el portal.

Datos y estructura considerados del portal:

- Filtros por defecto: `Todas las solicitudes`, `Todos los estados`.
- Tabla con columnas `# de trámite`, `Nombre de solicitud`, `Creado por`, `Área`, `Estado` (ordenado), `Fecha de creación`, `Asignado a`.
- La pantalla no usa `<table>`: es un grid de `div` (encabezados + filas) y el `# de trámite` visible es el texto de un ancla cuyo `href` usa un id interno distinto (por ejemplo, texto visible `9000000001` con `href="/requests/12940"`); el `href` real se usa como enlace del aviso.
- El área se muestra como texto (`WFM GM`, `GTR`).
- Fecha en formato `YYYY-MM-DD HH:mm:ss`.
- Catálogo de estados de referencia en `estadosS4.txt` (incluye variantes y una entrada con punto final).

## Decisión

1. **Adaptador inicial: DomAdapter** en `src/content/content.js`.
   - `findTable()` localiza la fila de encabezados (celdas `th`/`[role=columnheader]`, o en su defecto `td`/`[role=gridcell]` con texto `Estado`) cuyas cabeceras contienen `# de trámite` (o `solicitud`) y `Estado`, mapea columnas por texto normalizado (no por posición fija), lee filas `tbody tr` de la tabla o hermanos del contenedor en grids ARIA, y construye `RequestRecord[]`. Si no hay filas hermanas (p. ej. el grid separa el encabezado de las filas), hace un barrido de elementos con texto de ID numérico (`\d{5,15}` en `a`/`button`/hojas) y ubica su fila contenedora; asigna columnas por posición X contra los encabezados visibles (o por offset desde la celda del ID). En el portal no hay `<table>`, los IDs visibles son anclas con `href="/requests/{idInterno}"` (distinto del `# de trámite` mostrado) y el `href` real se usa para el enlace del aviso; este barrido es el camino activo.
   - Si no se encuentra la tabla, el snapshot `tableFound:false` incluye `meta.debug` (ruta, conteos, encabezados normalizados y patrón de ancla con dígitos enmascarados, nunca filas) que el SW guarda en `health.lastScrapeDebug` y el popup muestra en Diagnóstico → `scrapeDebug`.
   - El enlace usa el `href` real de la fila si pertenece al origen del portal; si no, `buildRequestUrl(id)` = `https://portaldesolicitudes.utel.edu.mx/requests/{id}`.
   - Si la tabla no está presente (carga, cambio de pantalla), no se envía snapshot y el SW registra error con backoff; nunca se vacía el snapshot.
   - Si hay filtro o búsqueda activa (`viewIsFiltered()`), se envía `meta.filtered=true` y el SW omite el procesamiento.
2. **Refresco**: el content script recarga la vista (timer visible de 30 s) y el SW ordena recargas de fondo cada 2 min (`S4N_REFRESH`) para que el DOM esté fresco aun con la pestaña oculta. Esto depende de Chrome y de la sesión del usuario, no de un servidor.
   - **Pestañas preexistentes**: una pestaña del portal abierta antes de instalar/recargar la extensión no tiene el content script inyectado. Antes de cada sondeo/refresco el SW llama `ensureContent(tabId)`: envía `S4N_PING`; si no responde, inyecta `src/content/content.js` con `chrome.scripting.executeScript` (permiso `scripting`, guard `window.__s4notiInjected` contra doble inyección); si la pestaña está descartada y no admite inyección, hace `chrome.tabs.reload`. El content script avisa `S4N_CONTENT_READY` al arrancar y `health.lastContentAt/lastContentPage` lo reflejan en el Diagnóstico.
3. **ApiAdapter diferido**: no se implementa hasta contar con un contrato real. Para ello:
   - Popup → Diagnóstico → `endpointsVistos` lista las rutas XHR/fetch del origen llamadas por la SPA durante la carga de `/requests` (sin query strings completos).
   - Con DevTools → Network (XHR/Fetch) en `/requests` se identifican método, parámetros de área/estado/paginación, forma de respuesta y mecanismo de auth.
   - Si es cookie: el SW puede hacer `fetch` con `credentials: 'include'` y `host_permissions`.
   - Si es bearer en `localStorage`: el content script lo leería en memoria y lo pasaría por mensaje (nunca a `storage.local`); se usaría `storage.session` mientras viva la sesión.
   - El resultado se documentará actualizando este ADR con el contrato y un fixture de respuesta anonimizado.

## Consecuencias

- **Positivas**: funciona hoy contra el sitio real sin acoplamiento a endpoints desconocidos; sin cambios en permisos; sin riesgo de romper auth; fácil de mantener si el API cambia.
- **Negativas**: depende del DOM y de que la pestaña del portal esté abierta; si el portal pagina, solo se ven las filas renderizadas (riesgo R1); si la tabla cambia de estructura, hay que ajustar `findTable`.
- **Mitigación de paginación**: validar en sitio; si existe paginador, (a) detectarlo y omitir el procesamiento si la página no muestra todas las filas, o (b) promover el ApiAdapter.

## Alternativas descartadas

- **Extensión con backend propio y credenciales de servicio**: descartado para esta versión por seguridad y autorización (ver `docs/06-seguridad.md`).
- **Leer `localStorage`/cookies para llamar al API sin un contrato conocido**: descartado por no conocer el contrato; se haría solo con análisis real.
- **Mock/demo para desarrollar**: descartado por decisión del proyecto.
