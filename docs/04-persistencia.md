# 04 · Persistencia

Todo en `chrome.storage.local` (por perfil de Chrome, en el equipo del usuario). Sin `sync` para evitar que datos operativos viajen a la nube de Google. Claves con prefijo `s4n:`.

## Claves

| Clave | Tipo | Contenido | Retención |
|---|---|---|---|
| `s4n:config` | objeto | `schemaVersion`, `watchedStates[]`, `areas[]`, `assignees[]`, `fields{nombre,area,creadoEn,asignadoA,creadoPor}`, `refreshSeconds`, `pollMinutes`, `maxAlertsPerPoll`, `notifications`, `sound`, `autoRefresh`, `backgroundRefresh`, `paused` | permanente |
| `s4n:snapshot` | mapa `id → registro` | ver abajo | registro sin `match` y sin avistamiento > 14 días se poda; los `match` se conservan |
| `s4n:outbox` | arreglo | notificaciones pendientes de emitir (`notificationId`, `kind`, `url`, `title`, `message`, `contextMessage`, `createdAt`, `silent`; `requestId`/`estado` en `kind:'request'`; `count`, `requestIds`, `lastRequestId`, `lastEstado` en `kind:'digest'`) | se elimina al crear la notificación |
| `s4n:log` | arreglo | eventos `alerta`, `salida`, `ausente`, `linea_base`, `sesion_expirada`, `config` | máx. 500 entradas y 30 días |
| `s4n:health` | objeto | `status`, `lastAttemptAt`, `lastSnapshotAt`, `lastOkAt`, `lastError`, `consecutiveFailures`, `nextAllowedAt`, `lastForcedAtMs`, `recordCount`, `matchCount`, `endpoints[]`, `lastContentAt`, `lastContentPage`, `lastTabPaths[]`, `lastScrapeDebug`, `sessionStartedAt` | permanente (sobrescrito) |
| `s4n:ui` | objeto | `unread` (avisos sin leer → badge), `newRequests` (solicitudes nuevas notificadas desde la última consulta → indicador del popup), `newIds[]` (ids para resaltar como `Nueva`, máx. 500) y `lastAlert {id, estado, at}` (última solicitud notificada; persiste) | `unread`, `newRequests` y `newIds` se reinician al abrir el popup; `lastAlert` persiste hasta la siguiente notificación |

`chrome.storage.session` (no persiste al cerrar Chrome):

| Clave | Uso |
|---|---|
| `s4n:token` | reservado para bearer token en memoria si el ApiAdapter lo requiere; hoy no se escribe |
| `s4n:lease` | reservado para single-flight entre vidas del SW; hoy la serialización es en memoria (`enqueue`) |

## Registro de snapshot (ejemplo con datos ficticios)

```js
{
  id: "9000000001",
  nombre: "Solicitud demo",
  area: "WFM GM",
  estado: "Asignado",
  estadoNorm: "asignado",
  creadoEn: "2026-01-15 09:30:00",   // texto del portal (lo que se muestra en la alerta)
  creadoEnIso: "2026-01-15T15:30:00.000Z", // ordenar (hora local del equipo → ISO)
  creadoPor: "PERSONA DEMO 1",       // columna "Creado por" (se conserva el anterior si no viene)
  asignadoA: "PERSONA DEMO 2",       // columna "Asignado a" (se conserva el anterior si el snapshot no la trae)
  url: "https://portaldesolicitudes.utel.edu.mx/requests/9000000001",
  match: true,
  estadoKey: "asignado",
  cycleId: 1,
  notifiedKey: "9000000001:asignado:1",
  firstSeenAt: "…", lastSeenAt: "…",
  missingCount: 0,
  present: true
}
```

### Qué NO se guarda

- Credenciales, cookies, tokens, headers.
- Descripciones, adjuntos, historial de la solicitud.
- Ninguna copia fuera del perfil de Chrome. `Creado por` y `Asignado a` solo se guardan como textos de la tabla (el primero se muestra solo si `fields.creadoPor` está activo).

## Versionado y migraciones

- `s4n:config.schemaVersion` (constante `SCHEMA_VERSION` en `src/shared/config.js`, hoy `5`).
- Al leer config con versión distinta (p. ej. v1 sin `maxAlertsPerPoll` o v2 con `area` único): `normalizeConfig(stored)` rellena defaults, migra `area` → `areas[]`, sanea rangos y se reescribe. Cambios de forma de snapshot/outbox deben añadir migración explícita en `getConfig`/`processSnapshot` y subir `SCHEMA_VERSION`.
- v1 → v2: agrega `maxAlertsPerPoll: 5` (rango 1–50) y el campo `asignadoA` en snapshot/alerta (los registros viejos sin el campo se comportan como vacío).
- v2 → v3: `area: string` pasa a `areas: string[]`; se agregan `assignees: string[]` (vacío = cualquiera; incluye el valor especial `(Sin asignar)`), `fields` (toggles de campos visibles) y `creadoPor` en snapshot/alerta.
- v3 → v4: `s4n:ui` agrega `newRequests` (default `0` si falta) y las entradas `kind:'digest'` del outbox agregan `count`; sin cambios en la forma de `s4n:config`.
- v4 → v5: `s4n:ui` agrega `newIds[]` y `lastAlert {id, estado, at}`; el outbox de `kind:'request'` agrega `requestId`/`estado` y el `kind:'digest'` agrega `requestIds`/`lastRequestId`/`lastEstado`; sin cambios en la forma de `s4n:config`.
- `normalizeConfig` garantiza: al menos 1 estado vigilado, al menos 1 área, `refreshSeconds ∈ [10, 600]`, `pollMinutes ∈ [0.5, 60]`, `maxAlertsPerPoll ∈ [1, 50]`, listas deduplicadas normalizadas y `fields` booleanos.

## Tamaño estimado

- Registro ≈ 450 bytes. 500 trámites ≈ 225 KB. Log 500 entradas ≈ 100 KB. Muy por debajo de cuotas de `storage.local` (10 MB sin `unlimitedStorage`).

## Concurrencia

- Dentro de una vida del SW, todo pasa por `enqueue()` (cadena de promesas): un solo `processSnapshot`/`saveConfig`/`flushOutbox` a la vez.
- `processSnapshot` escribe snapshot + log + outbox + health en un solo `storage.local.set` antes de emitir notificaciones (ver [05-idempotencia.md](05-idempotencia.md)).
- `chrome.storage.onChanged` en el popup refresca la UI; el content script solo observa `s4n:config`.
