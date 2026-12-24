# 00 · Alcance y requisitos

## Problema

El área WFM GM debe revisar manualmente la lista de `portaldesolicitudes.utel.edu.mx/requests` para detectar solicitudes nuevas en `Abierto` / `Asignado` (y variantes). La SPA no se refresca sola y no hay avisos. Resultado: tiempo de reacción alto y riesgo de perder solicitudes.

## Objetivo

Extensión Chrome MV3 que, mientras el usuario tiene sesión activa en el portal:

1. Refresca automáticamente la vista del portal abierta (solo esa pestaña).
2. Detecta solicitudes del **Área WFM GM** que entran o cambian a estados de atención y notifica **una vez** por transición con: `# de trámite`, nombre de la solicitud, área, fecha y hora de creación, estado, asignado a (si aparece) y enlace directo.
3. Funciona 100 % local, sin backend ni salida de datos del equipo.

## No objetivos

- No escribe ni modifica nada en el portal (solo lectura del DOM/sesión del usuario).
- No hay servidor, base de datos central ni notificación a terceros (Teams/Outlook) en esta versión.
- No usa credenciales propias ni almacena tokens/contraseñas.
- No cubre otros navegadores (código MV3 estándar; Edge/Chromium podría cargarlo sin cambios, no verificado).

## Requisitos

| ID | Requisito | Criterio de aceptación |
|---|---|---|
| REQ-01 | Vigilar solicitudes de una o varias áreas configuradas (default `WFM GM`), en estados configurados con checkboxes (default `Abierto`, `Asignado`, `Abierto y asignado`, `Abierto y en atención`) y, opcionalmente, filtrar por `Asignado a`. | Cambiar áreas/estados/asignados en Ajustes cambia lo que se alerta; comparación insensible a mayúsculas/acentos/espacios/punto final; los estados muestran catálogo del portal y observados. |
| REQ-02 | Notificar una sola vez por transición a estado vigilado. | Sondeos repetidos sin cambio no notifican; cambio de estado vigilado→vigilado sí; salir y volver sí (nuevo ciclo). |
| REQ-03 | La alerta contiene `# trámite`, nombre, área, fecha/hora de creación, estado, asignado a (si aparece) y enlace directo; los campos opcionales (nombre, área, fecha, asignado a, creado por) se pueden ocultar en Ajustes. | Notificación y tarjeta del popup muestran los campos activos; botón `Abrir solicitud` y clic abren el trámite. |
| REQ-04 | Refrescar la pestaña visible del portal cada 30 s (configurable), pausado si está oculta, sin recargar en bucle ni interrumpir edición/diálogos. | Timer visible; al cambiar de pestaña se detiene; chip muestra cuenta regresiva; foco en input pospone. |
| REQ-05 | Sondeo en segundo plano cada 2 min que refresca la pestaña del portal para alertar aunque el usuario esté en otra pestaña. | Con la pestaña del portal abierta (aunque no activa) llegan alertas; si no hay pestaña, el estado lo indica. |
| REQ-06 | Sin backend ni peticiones fuera del portal; datos solo en almacenamiento local de Chrome. | DevTools del SW no muestra peticiones a otros orígenes; `manifest.json` sin endpoints externos. |
| REQ-07 | Permisos mínimos: `storage`, `alarms`, `notifications`, host del portal. | `chrome://extensions` → permisos coinciden exactamente. |
| REQ-08 | Primera ejecución sin avalancha: una sola notificación resumen. | Primer snapshot con N coincidencias → 1 notificación de línea base + badge. |
| REQ-09 | Detectar sesión expirada y pausar alertas. | Al redirigir a login: estado `sesión expirada`, badge `!`, una notificación; al volver a leer con éxito se reanuda. |
| REQ-10 | Backoff ante fallos (2, 4, 8, 16 min). | Fallos consecutivos espacian el sondeo; éxito reinicia contador. |
| REQ-11 | Popup con estado, última lectura, contadores clicables por estado, indicador de solicitudes nuevas notificadas desde la última consulta (se reinicia al abrir el popup), última notificada (día, hora, `#`, estado), resaltado de nuevas, próximos sondeo/refresco, lista con filtro y paginación, `Verificar ahora`, pausar, ajustes (con buscador de asignados) y diagnóstico redactado. | Popup funcional; diagnóstico copiable sin tokens. |
| REQ-12 | Persistencia versionada con retención. | `schemaVersion` en config; snapshot sin coincidencias > 14 días se poda; log > 500 entradas o > 30 días se recorta. |
| REQ-13 | Trazabilidad de eventos. | Log local (`s4n:log`) registra alertas, salidas, ausencias, línea base, sesión y cambios de configuración; el Diagnóstico del popup lo muestra redactado. |
| REQ-14 | No marcar ausentes por filtros o paginación parcial. | Vista filtrada/búsqueda activa → sondeo omitido (aviso en popup); ausencia exige 2 sondeos consecutivos. |
| REQ-15 | Configuración persistente y validada. | Intervalos dentro de rango (10–600 s; 0.5–60 min); al menos 1 estado y 1 área (si se vacían vuelven a default); asignados vacío = cualquiera; campos booleanos saneados. |

## Supuestos

- El usuario mantiene la pestaña del portal abierta y con sesión iniciada para recibir avisos.
- La tabla del listado muestra todas las solicitudes relevantes sin paginación (por validar con uso real; ver riesgos).
- El portal expone la tabla con columnas `# de trámite`, `Nombre de solicitud`, `Creado por`, `Área`, `Estado`, `Fecha de creación`, `Asignado a`.
