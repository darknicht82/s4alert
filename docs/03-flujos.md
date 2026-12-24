# 03 · Flujos

> Al guardar **Ajustes** (`S4N_SET_CONFIG`), el SW persiste la config y envía `S4N_REFRESH {reason:'config'}` a cada pestaña `/requests` (recarga inmediata aunque la pestaña esté oculta o la extensión pausada) para que el content script vuelva a scrapear con los nuevos criterios; si no hay pestaña `/requests`, solo guarda.

## 1. Carga de la página del portal (`/requests`)

```
content.js (document_idle)
  ├─ lee s4n:config de storage.local
  ├─ waitForTable(): cada 700 ms hasta 40 intentos (28 s)
  │    └─ findTable() localiza la fila de encabezados ("# de trámite" y "Estado") en tablas o grids con rol ARIA;
  │         si no hay filas hermanas (grid con contenedores separados), escanea elementos con ID numérico (\d{5,15})
  │         y ubica su fila contenedora; mapea columnas por posición X contra los encabezados (o por offset desde el ID)
  │         └─ arma RequestRecord[] (id, nombre, area, estado, creadoEn, creadoPor, asignadoA, url)
  │              ├─ viewIsFiltered() → meta.filtered (búsqueda con texto, o dropdown de filtro con valor distinto de "Todas/Todos"; ignora desplegables ajenos como filas por página)
  │              └─ chrome.runtime.sendMessage(S4N_SNAPSHOT {records, meta:{endpoints, debug}})  [solo si cambió]
  ├─ MutationObserver(body): solo pestaña visible y extensión no pausada; debounce 2 s → re-scrape (refetch interno de la SPA)
  └─ setInterval(tick, 1 s) → cuenta regresiva y recarga visible
```

## 2. Refresco de la pestaña visible (30 s)

```
tick() cada 1 s:
  si !autoRefresh || paused || tabPaused || pestaña oculta → no hace nada
  si quedan ≤ 0 s:
     si isEditing() (input/textarea/select/contenteditable/diálogo modal) → pospone 5 s
     si doReload() (guard: no recargar si ya se recargó hace < 4 s) → location.reload()
     si no → pospone 5 s
```

`visibilitychange` reinicia la cuenta; al ocultar la pestaña el timer se detiene y el chip muestra `S4Alert · activo`.

## 3. Sondeo en segundo plano (cada 2 min)

```
chrome.alarms 's4n:poll'
  └─ scheduledPoll()
       ├─ config.paused → fin
       ├─ now < health.nextAllowedAt (backoff) → fin
       ├─ tabs.query(host del portal)
       │    ├─ sin pestañas → health.status='sin_pestana', lastError, badge; fin
       │    └─ con pestañas → por cada una: ensureContent(tabId)
       │         ├─ S4N_PING responde → tabs.sendMessage(S4N_REFRESH, reason='background')
       │         ├─ no responde → scripting.executeScript(content.js) → reintento
       │         └─ no se puede inyectar → tabs.reload(tabId)   (pestaña descartada)
       │         └─ content.handleRefresh(): recarga si backgroundRefresh && !editing
       └─ health.lastAttemptAt, lastForcedAtMs, lastTabPaths
  (la recarga dispara el flujo 1 → S4N_SNAPSHOT → flujo 4)
```

`ensureContent` cubre el caso de una pestaña del portal abierta antes de instalar/recargar la extensión (no tiene content script hasta que se recarga o se inyecta). `S4N_PING` responde `{ok, page: 'requests'|'login'|'other'}` y el content script envía `S4N_CONTENT_READY` al arrancar.

Si `backgroundRefresh=false`, la alarma solo registra el intento; los datos llegan cuando la pestaña visible se refresca o el usuario navega/recarga.

## 4. Procesamiento de un snapshot

```
onMessage(S4N_SNAPSHOT)  [solo si sender.tab.url es del portal]
  └─ enqueue(processSnapshot(records, meta))
       1. config.paused → fin
       2. meta.filtered → health.lastError='Vista filtrada…' ; fin  (no toca snapshot)
       3. meta.tableFound===false → recordFailure() (backoff)
       4. baseline = s4n:snapshot no existe
       5. core.applySnapshot({prev, incoming, config, now, baseline})
       6. pruneSnapshot(14 días) ; pruneLog(500 / 30 días)
       7. outbox += buildOutboxEntry(alerta) para las primeras config.maxAlertsPerPoll alertas;
          si hay excedente → una sola entrada buildBatchDigestEntry (todas quedan marcadas notifiedKey)
          (+ buildSummaryEntry si baseline)
       8. escribir snapshot, log, outbox, health (status='ok', fallos=0)   ← ANTES de notificar
       9. flushOutbox(): notifications.create(id determinista) → quitar de outbox → ui.unread++ → ui.newRequests += solicitudes (1 por alerta directa; count del lote) → ui.newIds += ids notificados → ui.lastAlert = última solicitud notificada (solo request/lote) → badge
```

## 5. Regla de transición → alerta (máquina por trámite)

```
                 ┌──────────── (fuera de vigilancia) ◄──── salida (Resuelto, etc.)
                 │                     │
   no existe ────┤                     │ entra a estado vigilado
                 ▼                     ▼
          [match, cycle=1] ──estado vigilado cambia──► [match, cycle=1, nuevo estado]  → alerta
                 │
                 ├── sale del estado vigilado → [no match] → registra 'salida'
                 │        └── vuelve a entrar → cycle+1 → alerta 'reingreso'
                 └── desaparece del listado 2 sondeos → present=false, match=false ('ausente')
                          └── vuelve a aparecer en estado vigilado → cycle+1 → alerta 'reingreso'
```

`match = área normalizada ∈ config.areas && estado normalizado ∈ config.watchedStates && (config.assignees vacío || asignado normalizado ∈ config.assignees || config.assignees incluye "(Sin asignar)" y la solicitud no tiene asignado)` (normalización: minúsculas, sin acentos, espacios colapsados, sin punto final).

Alerta (`kind`): `nueva` (no existía), `cambio_estado` (seguía en match con otro estado), `reingreso` (existía fuera de match o estaba ausente). Incluye `fromEstado`.

## 6. Contrato de la alerta (ejemplo con datos ficticios)

| Campo | Origen | Ejemplo |
|---|---|---|
| `# de trámite` | columna `# de trámite` (dígitos) | `9000000001` |
| Nombre de solicitud | columna `Nombre de solicitud` | `Solicitud demo` |
| Área | columna `Área` | `WFM GM` |
| Fecha y hora de creación | columna `Fecha de creación` (texto tal cual) | `2026-01-15 09:30:00` |
| Estado | columna `Estado` | `Asignado` |
| Creado por | columna `Creado por` (visible si `fields.creadoPor`) | `PERSONA DEMO 1` |
| Asignado a | columna `Asignado a` (si el portal la muestra y `fields.asignadoA`) | `PERSONA DEMO 2` |
| Enlace | `href` del trámite o `https://portaldesolicitudes.utel.edu.mx/requests/{id}` | `…/requests/9000000001` |

**Notificación Chrome** (`buildOutboxEntry`):

```
título:           S4Alert · Asignado
mensaje:          #9000000001 · Solicitud demo
                  WFM GM · 2026-01-15 09:30:00
                  Creado por: PERSONA DEMO 1   (solo si fields.creadoPor y existe)
                  Asignado a: PERSONA DEMO 2   (solo si fields.asignadoA y existe)
contextMessage:   Asignado
botones:          [ Abrir solicitud ]
id:               s4n:9000000001:asignado:1
```

**Campos visibles (`config.fields`):** `nombre`, `area`, `creadoEn`, `asignadoA` (default `true`) y `creadoPor` (default `false`). `buildOutboxEntry` y la tarjeta del popup omiten los campos desactivados; `# de trámite`, estado y enlace siempre se muestran.

**Ráfagas (p. ej. quitar un filtro y aparecer 300 solicitudes):** `splitAlertsForNotifications` emite hasta `config.maxAlertsPerPoll` (default 5, rango 1–50, editable en Ajustes) notificaciones individuales y agrupa el resto en una sola notificación resumen `s4n:lote:{timestamp}` con el conteo por estado. Todas las alertas quedan con `notifiedKey` en el snapshot, así que el excedente no se repite en sondeos posteriores. El popup muestra la lista paginada con selector de tamaño (10/25/50/100 por página), numeración de páginas con elipsis, Anterior/Siguiente y filtro de texto (normalizado, sin acentos, por `#`, nombre, estado, área, asignado a, creado por, fecha o URL) para no cargar cientos de nodos DOM.

**Filtro/búsqueda del portal:** mientras hay búsqueda o filtro activo, `viewIsFiltered()` marca `meta.filtered` (inputs `type=search`, placeholder/etiqueta de buscar/filtrar con valor, o controles de filtro con valor distinto de "Todas/Todos") y el SW ignora el snapshot sin tocar `missingCount`, `notifiedKey` ni `present`. Al quitar el filtro, el siguiente snapshot completo se compara contra el último snapshot válido: las solicitudes que ya estaban en estado vigilado conservan su `notifiedKey` y no se re-notifican; solo las nuevas (o las que cambiaron de estado/entraron al vigilado durante el filtro) generan alerta, sujetas a `maxAlertsPerPoll`.

Clic en cuerpo o botón → se resuelve la URL guardada del trámite (`href` real en outbox/snapshot; si no existe, `buildRequestUrl(id)`) → `focusOrOpen(url)`: reutiliza la pestaña del portal y navega al trámite; si no hay, crea una pestaña activa.

**Ítem en el popup**: tarjeta-enlace (`<a target="_blank" rel="noopener">`) con `#id`, estado, nombre completo, `área · Creada {fecha}`, `Creado por`, `Asignado a` (según `fields`), y botón `Copiar #`. La sección incluye buscador (`#listSearch`), selector de tamaño de página (`#pageSize`: 10/25/50/100), paginación Anterior/Siguiente con números de página (ventana con elipsis), indicador `Página X de Y · a–b de N`; cambiar el filtro o el tamaño reinicia a la página 1.

**Indicador de nuevas solicitudes:** el popup muestra `N` solicitudes nuevas notificadas desde la última consulta (o `Sin solicitudes nuevas...` si es 0). El conteo se captura al abrir el popup desde `S4N_GET_STATE.newRequests` y se reinicia en storage al abrir mediante `S4N_MARK_READ`; durante esa sesión abierta el indicador conserva el valor capturado. No cuentan la línea base ni el aviso de sesión; las alertas agrupadas en el resumen de lote suman su cantidad real (`count`). Debajo se muestra **Última notificada** con día, hora, `#` de trámite (enlace directo al trámite) y estado; este dato persiste al reiniciar el contador. En la lista, las solicitudes de `newIds` se marcan con la etiqueta `Nueva` (borde/fondo verde) mientras el popup siga abierto. En Ajustes, el filtro por asignado a incluye buscador (`#assigneeSearch`) que oculta los checkboxes que no coinciden sin cambiar su selección.

**Conteos, filtros y tiempos:** los chips de conteo por estado son botones; al pulsarlos filtran la lista por ese estado (clic de nuevo para quitar) y se combinan con el buscador de texto (`#listSearch`), reiniciando la página a 1. El popup muestra `Próximo sondeo` (hora y cuenta regresiva a partir de la alarma `s4n:poll` y `health.nextAllowedAt` si hay backoff) y `Próximo refresco visible` (estimado con `lastOkAt + refreshSeconds`), actualizados cada segundo; si está pausado muestra `Pausado`, si `autoRefresh=false` muestra `Desactivado` y si el estimado ya venció muestra `al estar visible`. Al pie muestra la versión instalada y el botón **Revisar actualización**, que abre GitHub Releases en una pestaña nueva (enlace manual, sin petición de red de la extensión).

**Línea base** (primer snapshot): una notificación `S4Alert · línea base` ("N solicitud(es) de WFM GM ya están en estados vigilados.") y badge N; las coincidencias quedan marcadas como notificadas para no alertar después.

## 7. Primera ejecución

```
instalación → onInstalled → getConfig() (crea s4n:config) → ensureAlarm()
primer snapshot → baseline=true → alertas=[] ; baselineSummary={count} si >0
                → 1 notificación resumen → ui.unread=1, ui.newRequests=0
```

## 8. Sesión expirada / reanudación

Comportamiento del portal: sin sesión, `GET /requests` redirige a `/login` en el mismo host.

```
pestaña fuera de /requests y hay login/password input, o path /login → S4N_SESSION_EXPIRED
  └─ markSessionExpired(): si antes no estaba expirada → log + outbox(buildSessionEntry) → 1 notificación
     health.status='sesion_expirada', badge '!' (rojo), popup: "Inicia sesión en el portal"
/requests sin tabla tras 28 s y sin señales de login → snapshot {tableFound:false} → error + backoff
usuario inicia sesión → vuelve a /requests → S4N_CONTENT_READY{page:'requests'} limpia `sesion_expirada` (pasa a `iniciando`) y snapshot ok
  └─ health.status='ok', lastError=null, fallos=0
Si no se encuentra la tabla tras 28 s, el snapshot incluye `meta.debug` (ruta, nº de tablas/filas ARIA, encabezados normalizados, controles de filtro candidatos y patrón de ancla con dígitos enmascarados, nunca filas) y el SW lo guarda en `health.lastScrapeDebug` (visible en Diagnóstico → `scrapeDebug`).
`looksLikeLogin()` solo considera campo de contraseña visible (evita falsos positivos por inputs ocultos). `markSessionExpired` limpia `sessionStartedAt`; al volver a `/requests` se registra `sessionStartedAt` (hora de inicio observada), mostrada en el popup y en Diagnóstico → `sesion`.
```

Mientras está expirada, `scheduledPoll` sigue enviando `S4N_REFRESH` con el periodo normal (la página de login lo ignora), pero no se generan notificaciones repetidas (el aviso tiene id fijo y no se re-encola mientras el estado siga igual). `Verificar ahora` con pestaña en `/login` responde `needLogin` y el popup pide iniciar sesión.

## 9. Fallo y backoff

```
meta.tableFound=false o error de proceso → recordFailure(msg)
  failures++ ; nextAllowedAt = now + min(16, 2^(failures-1)) min   (2, 4, 8, 16)
  status='error' (o se conserva 'sesion_expirada')
próximo snapshot ok → failures=0, nextAllowedAt=0, status='ok'
```

`scheduledPoll` no hace nada mientras `now < nextAllowedAt`.
