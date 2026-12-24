# 05 · Idempotencia

Objetivo: **exactamente un aviso por transición relevante**, aunque el snapshot llegue repetido, el SW muera a mitad de emitir, o dos caminos (timer visible + alarma) coincidan.

## Identidades deterministas

| Concepto | Fórmula | Ejemplo (ficticio) |
|---|---|---|
| `estadoKey` | slug de `normalizeKey(estado)` | `abierto-y-en-atencion` |
| `alertKey` | `${id}:${estadoKey}:${cycleId}` | `9000000001:asignado:1` |
| `notificationId` | `s4n:${alertKey}` | `s4n:9000000001:asignado:1` |
| Línea base | `s4n:resumen:${YYYY-MM-DD}` | `s4n:resumen:2026-01-15` |
| Sesión expirada | `s4n:sesion-expirada` (fijo) | — |

## `cycleId`

- Primer match del trámite: `cycleId = 1`.
- Sigue en match (mismo u otro estado vigilado): no cambia.
- Sale de match (pasa a `Resuelto`, cambia de área, etc.): conserva el valor.
- Vuelve a entrar a match: `cycleId + 1` (nuevo ciclo → nueva alerta legítima).
- Ausente ≥ 2 sondeos: se marca `present=false`, `match=false`, `notifiedKey=''`; si reaparece en match → `cycleId + 1`.

## Regla de alerta

```
match = áreaNormalizada == config.area && estadoNormalizado ∈ config.watchedStates
si baseline:        notifiedKey = alertKey            (sin alerta)
si no baseline y match y notifiedKey != alertKey:
     alertar ; notifiedKey = alertKey
```

Consecuencias:
- Un sondeo idéntico no cambia `alertKey` → no alerta (probado con 5 sondeos repetidos).
- Cambio `Abierto → Asignado`: cambia `estadoKey` → alerta `cambio_estado`.
- `Asignado → En análisis → Asignado` sin salir de match: `Asignado → En análisis` no es match (`salida`), al volver es `cycleId+1` → alerta `reingreso` (correcto: volvió a requerir atención).
- Cambio de nombre o fecha sin cambio de estado: no alerta, solo actualiza campos.

## Outbox (patrón write-ahead)

Orden obligatorio en `processSnapshot`:

1. Calcular transiciones y armar entradas de outbox.
2. **Persistir** snapshot + log + outbox + health (`storage.local.set`).
3. `flushOutbox()`: por cada entrada, `chrome.notifications.create(notificationId, …)`; si tiene éxito se elimina del outbox y se incrementa `ui.unread`; las entradas `kind:'request'` suman 1 y las `kind:'digest'` suman su `count` a `ui.newRequests` (línea base y sesión no suman). También se agregan los ids notificados a `ui.newIds` (para resaltar `Nueva` en el popup) y se actualiza `ui.lastAlert` con la última solicitud notificada; `S4N_MARK_READ` reinicia `unread`, `newRequests` y `newIds` pero conserva `lastAlert`.

Si el SW se suspende entre 2 y 3, la siguiente ejecución (alarma, snapshot o `onStartup`) llama `flushOutbox()` y emite lo pendiente. Si se emite dos veces con el mismo `notificationId`, Chrome **actualiza/coalesce** la notificación existente en lugar de duplicarla en la bandeja. Si `create` falla (p. ej. extensión recién actualizada), la entrada permanece en outbox y se reintenta.

## Serialización

- `enqueue(job)` encadena promesas en el SW: `processSnapshot`, `saveConfig`, `forcePoll`, `markSessionExpired`, `flushOutbox` no se solapan dentro de una vida del SW.
- Si el SW se reinicia, las promesas en vuelo se pierden, pero cualquier cambio de estado ya quedó en storage antes de notificar; al despertar, la siguiente ejecución es consistente (la transición ya está marcada como `notifiedKey`, y si la notificación no salió está en outbox).
- Doble camino de refresco (timer visible 30 s y alarma 2 min): ambos terminan en `S4N_SNAPSHOT`; el segundo snapshot con los mismos datos no produce alertas.

## Dedupe de outbox

Antes de encolar una entrada se verifica `outbox.some(e => e.notificationId === entrada.notificationId)`. Además `applySnapshot` ya no generaría la misma alerta dos veces porque `notifiedKey` queda persistido.

## Ráfagas de alertas

- `match` depende de `config.areas`, `config.watchedStates` y `config.assignees`; cambiar esos ajustes recalcula el estado en el siguiente snapshot sin alterar `cycleId` de las solicitudes que siguen en match.
- `maxAlertsPerPoll` limita cuántas notificaciones individuales se emiten por sondeo; el excedente se resume en una única `s4n:lote:{timestamp}`.
- Las alertas del excedente igualmente actualizan `notifiedKey` y `cycleId` en el snapshot, de modo que el siguiente sondeo no las vuelve a emitir.
- Quitar o poner un filtro/búsqueda en el portal: mientras está activo, `meta.filtered` hace que el SW ignore el snapshot por completo (no toca `notifiedKey`, `missingCount` ni `present`); al quitarlo, el siguiente snapshot completo se compara contra el último snapshot válido, así que solo alertan las solicitudes nuevas o con transición real — las que ya estaban en estado vigilado no se re-notifican — sujetas al mismo límite y resumen.

## Antiparpadeo

- Un trámite que desaparece del listado necesita `missingCount >= 2` para marcarse ausente (un render incompleto o un sondeo durante navegación no lo elimina).
- Vista filtrada o búsqueda activa (`meta.filtered`): el snapshot se ignora por completo (no altera `missingCount`).
- `handleRefresh` ignora recargas si se recargó hace < 4 s (`sessionStorage s4n:lastReload`).

## Casos límite cubiertos

| Caso | Resultado |
|---|---|
| SW muere tras persistir y antes de notificar | Notificación sale en el siguiente flush (mismo id). |
| Snapshot duplicado por timer + alarma | 0 alertas duplicadas. |
| Trámite ausente 1 sondeo y vuelve | Sin alerta (sigue `match`). |
| Trámite ausente 2 sondeos y vuelve | 1 alerta `reingreso`, `cycleId+1`. |
| Línea base con N coincidencias | 1 notificación resumen, badge N, sin alertas por ítem. |
| Sesión expirada repetida | 1 notificación (id fijo, no se re-encola mientras siga expirada). |
