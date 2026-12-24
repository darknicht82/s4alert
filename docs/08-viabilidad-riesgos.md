# 08 · Viabilidad y riesgos

## Viabilidad

| Pregunta | Respuesta |
|---|---|
| ¿Se puede leer el estado sin acceso especial al portal? | Sí. La tabla `/requests` que el usuario ya ve contiene `# de trámite`, `Nombre de solicitud`, `Creado por`, `Área`, `Estado`, `Fecha de creación`, `Asignado a`. El content script la lee en la misma sesión (grid de `div` sin `<table>`, ID con `href` interno distinto del `# de trámite`). |
| ¿Hace falta backend? | No para avisar al propio usuario. Ver [06-seguridad.md](06-seguridad.md). |
| ¿Se puede refrescar solo esa pestaña? | Sí: `location.reload()` desde el content script únicamente en la pestaña del portal; el timer se detiene si está oculta. |
| ¿Se puede avisar estando en otra pestaña? | Sí, mientras la pestaña del portal siga abierta: la alarma del SW le ordena recargar y el content script reporta al terminar el render. |
| ¿Se puede desarrollar sin Node? | Sí: JS ESM sin build; se carga la carpeta directo en Chrome. Las pruebas unitarias usan cualquier Node ≥ 20. |
| ¿Qué falta validar en el sitio real? | (1) si la tabla pagina y cuántas filas muestra; (2) que las recargas de 30 s/2 min no molesten ni disparen controles del portal; (3) comportamiento real al expirar sesión. El `href` real del trámite se usa para el enlace. |

## Riesgos

| # | Riesgo | Prob. | Impacto | Mitigación / plan B |
|---|---|---|---|---|
| R1 | **Paginación**: la tabla muestra N filas por página y WFM GM tiene solicitudes en otras páginas | Media | Alto (falsos ausentes) | Detectar controles de paginación en el DOM (pendiente de validar en sitio). Plan B: ApiAdapter con paginación completa (ADR-001) o aumentar tamaño de página. |
| R2 | **Filtros/búsqueda activos** parcializan la tabla | Media | Alto | Implementado: `viewIsFiltered()` omite el sondeo si detecta filtro/búsqueda; se avisa en el popup. |
| R3 | Cambio de columnas o de estructura de la tabla por actualización del portal | Media | Medio | `findTable` mapea por encabezados normalizados y alineación X (no por estructura fija de `<table>`), con barrido de respaldo de IDs numéricos; si no encuentra tabla, `tableFound=false` → estado de error y backoff; nunca borra datos. |
| R4 | Sesión expirada (SSO, inactividad) | Alta | Medio | Detección y aviso único; se reanuda solo. El usuario debe volver a iniciar sesión. |
| R5 | Recarga cada 30 s molesta (pierde filtros escritos, scroll, parpadeo) | Media | Medio | Se pospone si hay foco en campos o diálogo modal; toggle `autoRefresh`; pausa por pestaña desde el chip; botón Pausar global. Si la SPA expone un refetch interno, se preferirá sobre `location.reload()`. |
| R6 | Pestaña del portal cerrada | Media | Medio | Estado `sin_pestana` visible en popup/icono; `Verificar ahora` la abre. Sin backend no hay alternativa. |
| R7 | WAF/rate limit del portal | Baja | Alto | Frecuencias bajas (30 s visible / 2 min fondo); backoff 2–16 min en fallos. Si aparece bloqueo, subir intervalos en Ajustes y documentar. |
| R8 | Chrome estrangula timers en pestañas ocultas | Alta | Bajo | El refresco de fondo lo ordena la alarma del SW (`S4N_REFRESH`), no el timer de la página. |
| R9 | El portal cambia a otra ruta o dominio | Baja | Alto | Ajustar `PORTAL_ORIGIN`/`REQUESTS_PATH` en `src/shared/url.js`, `manifest.json`, `content.js` y `service-worker.js`. |
| R10 | Hora de creación mostrada en otra zona o formato | Baja | Bajo | `parsePortalDate` toma la hora local del equipo; si el formato cambia, `creadoEnIso=null` y solo se ordena por id; la alerta muestra el texto crudo. |
| R11 | Muchas alertas a la vez (pico de solicitudes o quitar filtro con cientos de filas) | Media | Medio | Implementado: `maxAlertsPerPoll` (default 5, configurable 1–50) notificaciones individuales + 1 resumen de lote; el excedente queda marcado y no se repite. |
| R12 | SW se suspende a mitad de emisión | Media | Bajo | Outbox persistente + id determinista (ver 05). |
| R13 | Uso del portal/no autorización de automatización | Baja | Alto | Solo lectura, misma sesión, frecuencia moderada, sin escritura ni scraping masivo. Validar con dueños del portal antes de distribución amplia. |

## Plan B por escenario

- Si hay paginación real → priorizar ApiAdapter (capturar endpoint con DevTools → Network en `/requests`, y ver `endpointsVistos` en Diagnóstico). Los módulos `core/` se reutilizan tal cual; solo cambia el origen de `records`.
- Si el portal bloquea recargas frecuentes → desactivar `autoRefresh` y subir `pollMinutes` a 5–10; el usuario conserva `Verificar ahora`.
- Si se requiere aviso sin navegador abierto → backend de referencia en [07-escalabilidad.md](07-escalabilidad.md).
