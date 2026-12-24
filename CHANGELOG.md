# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/); versionado semántico alineado con `manifest.json` y `package.json`.

## [0.1.2] — 2026-12-24

### Agregado

- Pie del popup con la versión instalada y botón **Revisar actualización**, que abre GitHub Releases (`https://github.com/darknicht82/s4alert/releases/latest`) en una pestaña nueva. Es un enlace manual del usuario: no usa `fetch`, no agrega permisos ni consulta actualizaciones por su cuenta; la instalación manual no se actualiza sola y la administrada por TI sigue actualizándose vía `update.xml`.

## [0.1.1] — 2026-12-24

### Corregido

- Clic en la notificación (cuerpo y botón `Abrir solicitud`) y enlace **Última notificada** del popup: ahora abren el `href` real del trámite guardado en el snapshot/outbox en lugar de reconstruir `https://portaldesolicitudes.utel.edu.mx/requests/{# de trámite visible}`, que devolvía 404 cuando el portal usa un id interno distinto. Si no hay URL guardada, se mantiene el respaldo `buildRequestUrl(id)`.
- `lastAlert` guarda la URL real de la solicitud notificada para que el enlace de **Última notificada** coincida con la tarjeta de la lista.

## [0.1.0] — 2026-12-24

Primera versión pública de S4Alert.

### Agregado

- Extensión Chrome MV3 local-only: permisos `storage`, `alarms`, `notifications`, `scripting` y host `https://portaldesolicitudes.utel.edu.mx/*`; sin backend, analytics ni código remoto.
- Monitoreo de solicitudes del área **WFM GM** en estados vigilados configurables (`Abierto`, `Asignado`, `Abierto y asignado`, `Abierto y en atención` por defecto).
- Lectura del listado renderizado sin `<table>`: encabezados + filas `div` por alineación X y barrido de IDs numéricos; enlace usando el `href` real del trámite, distinto del `# de trámite` mostrado.
- Alerta por transición (`nueva`, `cambio_estado`, `reingreso`) con `# de trámite`, nombre, área, fecha/hora de creación, estado, asignado a y enlace directo; notificación con botón `Abrir solicitud` y tarjeta en el popup.
- Idempotencia: `alertKey = id:estadoKey:cycleId`, `notificationId` determinista, outbox persistente write-ahead, línea base con resumen único y detección de ausencia tras 2 sondeos.
- Control de ráfagas: `maxAlertsPerPoll` (default 5, rango 1–50, ajustable en Ajustes); el excedente se agrupa en una notificación resumen `s4n:lote:{timestamp}` y queda marcado como notificado.
- Refresco visible cada 30 s (pausable por pestaña desde el chip), sondeo en segundo plano cada 2 min por alarma del SW y botón `Verificar ahora`.
- Sesión: detección de login/expiración (solo campo de contraseña visible), aviso único, reanudación automática al volver a `/requests` y hora de inicio observada en popup y Diagnóstico.
- Vista filtrada o búsqueda activa: el sondeo se omite y se indica en el popup; no altera conteos ni marca ausentes.
- Popup con estado, contadores por estado, lista, Ajustes y Diagnóstico copiable (`health`, `sesion`, `scrapeDebug`, `endpointsVistos`, `log` redactado).
- **Checkboxes de estados vigilados** en Ajustes: catálogo de estados del portal + estados observados en el snapshot, con buscador y botones Todos/Ninguno.
- **Indicador de nuevas solicitudes notificadas** en el popup: cuenta las solicitudes alertadas desde la última consulta, incluye las agrupadas en el resumen de lote y excluye línea base y sesión; se reinicia al abrir el popup.
- **Última solicitud notificada** debajo del indicador: día, hora, `#` de trámite enlazado y estado; se conserva al reiniciar el contador.
- **Resaltado de solicitudes nuevas** en la lista (`Nueva`) usando los ids notificados desde la última consulta.
- **Chips de estado clicables** para filtrar la lista por estado, combinables con el buscador de texto.
- **Próximo sondeo y próximo refresco visible** con hora y cuenta regresiva, actualizados cada segundo.
- **Buscador en el filtro por asignado a** en Ajustes, sin alterar las marcas seleccionadas.
- **Empaquetado ZIP** con `npm run pack`: genera `release/descomprimida/S4Alert-<versión>.zip` con una carpeta raíz `S4Alert/` que contiene `manifest.json`, `src/` e `icons/`, para extraer directamente en `C:\` sin dispersar archivos.
- **Despliegue por política TI** con `npm run pack:ti -- --base-url https://<host>/<ruta>/`: firma un CRX3 (RSA 2048 SHA-256) con `update_url` incrustado y genera en `release/ti/` el `.crx`, `update.xml`, `extension-id.txt` y ejemplos de política. La llave privada queda aislada en `release/llaves/` y nunca se comparte.
- **Guía de instalación para usuarios finales** en `docs/14-instalacion-usuarios.md` y publicación del ZIP en GitHub Releases.
- **Página de descarga en GitHub Pages** con enlaces de instalación manual y TI, e ilustraciones del flujo de uso, el popup y el aviso de Chrome con datos de ejemplo.
- **Áreas multiselección** (`areas: string[]`) con áreas observadas y seleccionadas; migración automática desde `area` legado.
- **Filtro opcional por `Asignado a`** (`assignees: string[]`) con asignados observados/seleccionados y opción `(Sin asignar)`; vacío significa cualquier asignado.
- **Toggles de campos visibles** (`nombre`, `area`, `creadoEn`, `asignadoA`, `creadoPor`) aplicados en notificaciones y en la tarjeta del popup; se lee y guarda `creadoPor`.
- `S4N_GET_STATE` expone `observed` (estados, áreas, asignados vistos y si hay sin asignar) para poblar los checkboxes.
- Scripts `npm test` y `npm run build` → `dist/` instalable con "Cargar descomprimida".

### Cambiado

- Los entregables generados se separaron en `release/` (`descomprimida/`, `ti/`, `llaves/`) del código fuente y de `dist/` de desarrollo. El generador ZIP sin dependencias se concentra en `scripts/lib/zip.mjs`.
- `matching.js` valida áreas múltiples y filtro de asignado; las notificaciones y la tarjeta del popup omiten campos desactivados.
- `config.js` expone `areasLabel()` para el contexto de notificaciones y el resumen de línea base con varias áreas.
- Popup con subtítulo **Gestión de Folios**; se retiró la detección/muestra del nombre de usuario de la sesión porque el portal no lo expone de forma confiable.
- Marca visible renombrada a **S4Alert** en popup, `manifest.json`, notificaciones, chip del portal, títulos del badge, prefijo de logs, `package.json` y documentación. Los identificadores internos (`s4n:`, `S4N_`, `__s4notiInjected`) se conservan para no romper storage ni mensajes.
- Al guardar Ajustes se refrescan las pestañas `/requests` abiertas para re-leer la tabla con la configuración nueva.
- Lista de solicitudes vigiladas paginada con selector de tamaño (10/25/50/100), numeración de páginas con elipsis y filtro de texto normalizado por `#`, nombre, estado, área, asignado a, creado por, fecha o URL.
- Al quitar el filtro o la búsqueda del portal, el siguiente snapshot completo conserva el estado notificado de lo que ya estaba vigilado: solo se alertan solicitudes nuevas o con transición real. La detección de búsqueda cubre inputs `type="search"` y etiquetas con "filtrar".
- `SCHEMA_VERSION` actual `5`: agrega `newRequests`, `newIds` y `lastAlert` en `s4n:ui`; `requestId`/`estado` y detalles del lote en el outbox; migraciones automáticas de configuraciones anteriores. La migración `1 → 2` agrega `maxAlertsPerPoll` y `asignadoA` en snapshot/alerta.
- Optimización de recursos: `MutationObserver` desactivado con pestaña oculta o extensión pausada, debounce 2 s, timer limpiado al ocultar, escaneo de respaldo acotado, posiciones de encabezado precalculadas y escrituras del chip deduplicadas.

### Corregido

- Falso positivo de `sesion_expirada` con content script activo en `/requests`: `S4N_CONTENT_READY` sanea el estado y `looksLikeLogin()` solo considera contraseña visible.
- Falso positivo de "vista filtrada" por selectores de filtro del portal.
- `trámites: 0` con filas visibles: la tabla del portal es un grid de `div`, no `<table>`.
- Enlace y `# de trámite` distintos: se usa el texto para el id/alerta y el `href` real para abrir el trámite.

### Limitaciones conocidas

- Solo se lee lo visible en la tabla; si el portal pagina, las filas fuera de la página no se ven.
- La integración con un API del portal (ApiAdapter) queda pendiente de contar con un contrato real; el adaptador activo es DOM.
