# 02 · Arquitectura

## Vista de componentes

```
┌──────────────────────────── Chrome del usuario ────────────────────────────┐
│                                                                             │
│  Pestaña del portal (/requests)                                             │
│  ┌─────────────────────────────────────────────┐                            │
│  │ SPA React + content.js (mundo aislado)      │                            │
│  │  • timer 30 s visible → recarga la vista    │                            │
│  │  • chip (shadow DOM) pausa local            │                            │
│  │  • findTable() → RequestRecord[]            │                            │
│  │  • viewIsFiltered(), sesión expirada        │                            │
│  └───────────────┬─────────────────────────────┘                            │
│                  │ S4N_SNAPSHOT / S4N_SESSION_EXPIRED (runtime.sendMessage)  │
│                  ▼                                                          │
│  ┌─────────────────────────────────────────────┐    ┌────────────────────┐  │
│  │ Service Worker (MV3, ESM)                   │◄───┤ Popup              │  │
│  │  alarms(2 min) ─► scheduledPoll             │    │ GET_STATE          │  │
│  │      └─► tabs.sendMessage S4N_REFRESH       │    │ SET_CONFIG/PAUSE   │  │
│  │  onMessage ─► enqueue(processSnapshot)      │    │ FORCE_POLL/MARK_READ│ │
│  │      ├─ core.applySnapshot (puro)           │    └────────────────────┘  │
│  │      ├─ storage.local (snapshot/log/outbox) │                            │
│  │      ├─ flushOutbox ─► notifications + badge│                            │
│  │      └─ health (estado, backoff, endpoints) │                            │
│  └─────────────────────────────────────────────┘                            │
│                                                                             │
│  chrome.storage.local: s4n:config|snapshot|outbox|log|health|ui            │
│  chrome.storage.session: s4n:token (reservado, no usado hoy)                │
└─────────────────────────────────────────────────────────────────────────────┘
        Ninguna petición de red propia: el SW solo habla con pestañas del portal
```

## Contratos

### Mensajes (todos con respuesta asíncrona)

| Tipo | Emisor | Valida SW | Efecto |
|---|---|---|---|
| `S4N_SNAPSHOT {records, meta}` | content | `sender.tab.url` es del portal | `processSnapshot` |
| `S4N_SESSION_EXPIRED` | content | portal | `markSessionExpired` |
| `S4N_REFRESH {reason: 'background'\|'manual'}` | SW → content | — | recarga la vista si procede |
| `S4N_SCRAPE` | SW → content | — | scrapea y envía snapshot sin recargar |
| `S4N_GET_STATE` | popup | `sender.url` del popup | `{config, health, unread, newRequests, newIds, lastAlert, matches, observed, logTail, outboxPending}` (`newRequests`/`newIds` = solicitudes nuevas alertadas desde la última consulta; `lastAlert = {id, estado, at}`; `observed` = estados, áreas y asignados vistos en el snapshot) |
| `S4N_CONTENT_READY {page, path}` | content | `sender.tab.url` del portal | registra `lastContentAt/Page`, sanea `sesion_expirada` en `/requests` y guarda hora de inicio observada |
| `S4N_PING` | SW → content | — | verifica que el content script esté vivo antes de reinyectar (`ensureContent`) |
| `S4N_SET_CONFIG {patch}` | popup | popup | `normalizeConfig` + persistir + re-alarma + `S4N_REFRESH {reason:'config'}` a pestañas `/requests` para re-scrapear |
| `S4N_TOGGLE_PAUSE {paused}` | popup | popup | config.paused |
| `S4N_FORCE_POLL` | popup | popup | refresca pestañas del portal o abre una |
| `S4N_MARK_READ` | popup | popup | `ui.unread = 0`, `ui.newRequests = 0`, `ui.newIds = []` (conserva `ui.lastAlert`) + badge |

`meta = { tableFound, filtered, capturedAt, pageUrl, endpoints[], debug }`.

### Registro normalizado (`RequestRecord` → snapshot)

```js
{
  id, nombre, area, estado,           // tal como se muestran en la tabla
  asignadoA,                          // columna "Asignado a" (se conserva el valor previo si no viene)
  estadoNorm,                         // normalizeKey(estado)
  creadoEn,                           // "2026-12-21 19:31:35" (texto del portal)
  creadoEnIso,                        // Date local → ISO, para ordenar
  creadoPor,                          // columna "Creado por"
  url,                                // href del trámite si existe; si no buildRequestUrl(id)
  match, estadoKey, cycleId,          // control de alertas
  notifiedKey,                        // "<id>:<estadoKey>:<cycleId>" ya notificado
  firstSeenAt, lastSeenAt, missingCount, present
}
```

No se persisten descripciones, adjuntos ni historial (minimización de datos). `Creado por` y `Asignado a` se guardan como textos visibles de la tabla.

### `core.applySnapshot({prev, incoming, config, now, baseline})`

Salida: `{ snapshot, alerts[], logEntries[], baselineSummary }`. Ver reglas en [05-idempotencia.md](05-idempotencia.md).

## Decisiones (ADRs)

### ADR-001 · Local-only, sin backend
**Contexto:** el aviso es para el usuario que ya tiene sesión en el portal; los datos son operativos y sensibles. **Decisión:** el SW usa la sesión del navegador (misma cookie que la pestaña) y todo queda en `chrome.storage.local`. **Consecuencias:** cero infraestructura, cero filtración; no hay avisos si el navegador está cerrado ni difusión a terceros. Punto de extensión futuro: `flushOutbox()` es el único lugar que "emite" avisos; un webhook con backend mínimo (token, allowlist, TLS) se añadiría ahí sin tocar `core/`. Ver [06-seguridad.md](06-seguridad.md).

### ADR-002 · Fuente de datos: DomAdapter inicial, ApiAdapter diferido
**Contexto:** la SPA es React y no se conocen endpoints públicos estables de su API; no se deben inventar rutas ni credenciales. **Decisión:** leer la tabla renderizada desde el content script. La alarma fuerza la recarga de la pestaña del portal y el scrape ocurre tras el render. El ApiAdapter no se implementa hasta contar con un contrato real; el popup expone `endpointsVistos` para facilitar el análisis. **Consecuencias:** depende del DOM y de tener la pestaña abierta; si el portal pagina o filtra, hay que mitigar (ver [08-viabilidad-riesgos.md](08-viabilidad-riesgos.md)). **Sin mocks:** la extensión trabaja con los datos reales que renderiza el portal.

### ADR-003 · Sin paso de build (ESM nativo)
**Contexto:** se busca una extensión simple de cargar directamente en Chrome sin herramientas de compilación ni dependencias de runtime. **Decisión:** JS ESM puro en `src/`, `manifest.json` en la raíz y pruebas con `node:test`. **Consecuencias:** instalación = "Cargar descomprimida"; sin tipos estáticos; el content script es un IIFE autocontenido. Si más adelante se adopta TypeScript, el contrato de mensajes y `core/` ya están aislados.

### ADR-004 · Idempotencia por outbox persistente
**Decisión:** calcular transiciones de forma pura, persistir el outbox antes de notificar y usar `notificationId` determinista. Ver [05-idempotencia.md](05-idempotencia.md).

### ADR-005 · El content script solo refresca y reporta; el SW decide
Evita sondeos duplicados y estados divergentes. La pestaña visible refresca a 30 s y la alarma cada 2 min; ambos caminos terminan en el mismo `processSnapshot` serializado.

## Límites de plataforma considerados

- Chrome suspende el SW; el estado real está en `storage`, no en memoria. Las alarmas lo despiertan; `enqueue()` serializa el trabajo dentro de cada vida del SW.
- `chrome.alarms` mínimo 30 s; se usa `pollMinutes` (default 2) como periodo.
- Los content scripts no son módulos; `content.js` no importa `core/`.
- Chrome estrangula timers en pestañas ocultas: por eso el refresco de fondo lo ordena la alarma del SW (`S4N_REFRESH reason=background`), no el timer de la página.
