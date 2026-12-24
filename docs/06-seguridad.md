# 06 · Seguridad

## ¿Se necesita una conexión/backend para que sea seguro?

**No.** Un backend *aumentaría* la superficie de riesgo: obligaría a guardar credenciales de servicio del portal en un servidor, replicar datos de solicitudes y abrir un canal de salida. La opción más segura para este caso es **no sacar los datos del equipo**: la extensión reutiliza la sesión que Chrome ya tiene abierta y guarda todo en `chrome.storage.local` del perfil del usuario.

| Aspecto | Local-only (elegido) | Backend central |
|---|---|---|
| Datos en reposo | Solo en el perfil de Chrome del usuario | Servidor + base de datos |
| Credenciales | Ninguna almacenada; cookie de sesión gestionada por Chrome | Credencial/token de servicio que custodiar |
| Tráfico de red | Solo la navegación normal al portal | Portal + API propia + canales de aviso |
| Superficie de ataque | Extensión + Chrome | Extensión + servidor + red + auth |
| Aviso a terceros | No | Sí (requiere autorización y control de acceso) |

Si en el futuro se requiere difusión al equipo (Teams/Outlook), ver "Punto de extensión" al final.

## Modelo de amenazas

| Amenaza | Mitigación |
|---|---|
| Fuga de datos a terceros | Sin peticiones propias a otros orígenes; sin analytics; sin código remoto (MV3 lo prohíbe); CSP por defecto; `manifest.json` solo con host del portal. |
| Robo de credenciales/tokens | La extensión no lee `document.cookie`, no pide permiso `cookies`, no escribe tokens en `storage.local` ni en logs. Si se añade auth bearer, el token vivirá solo en memoria/`storage.session`. |
| Página maliciosa invocando la extensión | Sin `externally_connectable`, sin `onMessageExternal`. El SW valida que `S4N_SNAPSHOT`/`S4N_SESSION_EXPIRED` vengan de pestañas del portal y que los comandos de UI vengan del popup (`chrome-extension://<id>/`). |
| XSS en el popup con datos del portal | Todo dato se inserta con `textContent`/`createElement`; `innerHTML` solo con plantillas estáticas propias (chip). Sin `eval`, sin `new Function`. |
| Inyección en la página | Content script en mundo aislado; el chip usa Shadow DOM; solo lectura del DOM, no modifica la SPA. |
| Filtración por logs | `s4n:log` guarda solo tipo de evento, id, estados y conteos; el diagnóstico del popup expone health + log; nunca cookies/tokens/headers. |
| Cadena de suministro | Cero dependencias npm en runtime; iconos generados localmente; sin actualizaciones remotas en el código de la extensión. El despliegue gestionado usa CRX3 firmado con llave RSA 2048 propia (`release/llaves/S4Alert.pem`), `update.xml` y política `ExtensionSettings` limitada a la OU/grupo; Chrome valida firma/ID antes de instalar o actualizar. |
| Sesión robada en el equipo | Fuera de alcance: el perfil de Chrome ya está comprometido en ese escenario. No se cifra `storage.local` porque la clave tendría que estar en la extensión (seguridad ilusoria); se minimiza lo almacenado. |
| Frecuencia excesiva / bloqueo del portal (WAF) | 1 recarga por pestaña visible a 30 s y 1 refresco de fondo a 2 min; backoff 2–16 min ante fallos; jitter no crítico para este volumen. |

## Permisos declarados y por qué

| Permiso | Uso | No se usa para |
|---|---|---|
| `storage` | `chrome.storage.local`: config, snapshot, outbox, log, health, ui | `sync` (no viaja a la nube) |
| `alarms` | Alarma `s4n:poll` cada `pollMinutes` | — |
| `notifications` | Avisos del sistema con botón `Abrir solicitud` | — |
| `scripting` | Reinyectar `src/content/content.js` bajo demanda en pestañas del portal abiertas antes de instalar/recargar la extensión (o descartadas por Chrome), y verificar con un `S4N_PING` | Ejecutar código en páginas fuera del portal; solo se inyecta el propio content script en pestañas que ya cumplen el match del host |
| `host_permissions: https://portaldesolicitudes.utel.edu.mx/*` | `tabs.query`/`sendMessage`/`reload`, `scripting.executeScript` y crear/focar pestaña del portal | Cualquier otro dominio |
| `content_scripts.matches` mismo host | Refresco y lectura de la tabla | — |

**No declarados**: `tabs` (no se leen URLs arbitrarias: `tabs.query({url: host})` funciona con host permission), `cookies`, `webRequest`, `history`, `downloads`, `<all_urls>`, `externally_connectable`.

El pie del popup muestra la versión instalada y un enlace manual **Revisar actualización** a GitHub Releases (`https://github.com/darknicht82/s4alert/releases/latest`). Solo abre una pestaña nueva cuando el usuario hace clic; no usa `fetch`, no agrega permisos de host ni envía datos. La extensión no consulta actualizaciones por su cuenta: la actualización automática aplica solo a instalaciones administradas por TI mediante `update.xml`.

## Manejo de la sesión

- La sesión es la cookie del portal en Chrome; la extensión nunca la ve.
- Al detectar redirección/login → `status='sesion_expirada'`, aviso único, badge `!`. No se reintenta con credenciales ni se muestran formularios.
- Al volver a `/requests` con sesión válida se reanuda automáticamente.

## Datos almacenados (minimización)

Solo campos de la alerta: `# trámite`, nombre, área, estado, fecha de creación, `Creado por`, `Asignado a` (cuando el portal los muestra) y enlace; más metadatos de control (`cycleId`, `notifiedKey`, contadores). **No** se guarda descripciones, adjuntos ni historial.

## Punto de extensión para un webhook futuro (no implementado)

Si se decide notificar a Teams/Outlook:

1. Backend mínimo (p. ej. Azure Function) con HTTPS, autenticación por token por usuario, allowlist de destino.
2. La extensión guardaría el token en `chrome.storage.session` (nunca en `local`), y solo en `flushOutbox()` se enviaría un payload mínimo (`id`, `estado`, `area`, `creadoEn`) — sin nombres si no son necesarios.
3. Requiere aprobación de seguridad y de los dueños del portal; el modo local sigue siendo el predeterminado.

## Firma y distribución gestionada (TI)

- La llave privada `release/llaves/S4Alert.pem` (RSA 2048) **nunca** se incluye en `dist/`, ZIP, CRX, servidor web ni repo compartido; solo se usa en el equipo que ejecuta `scripts/pack-ti.mjs`. Respaldarla: cambiarla cambia el ID de extensión y rompe actualizaciones/política.
- El CRX3 lleva `update_url` HTTPS interno en su manifiesto; el ID (`release/ti/extension-id.txt`) se deriva de la llave pública. Chrome rechaza CRX alterados o firmados con otra llave.
- El host de `update.xml`/CRX es infraestructura interna de TI: debe ser HTTPS confiable y accesible sin cookies/login para los equipos gestionados. La extensión no agrega peticiones propias a ese host.
- La política (`ExtensionSettings` recomendada con `override_update_url: true`, o `ExtensionInstallForcelist`) se aplica solo a la OU/grupo autorizado, nunca a todo el dominio. Ver [13-despliegue-ti.md](13-despliegue-ti.md).
- `release/llaves/` está separado de `release/ti/` para reducir el riesgo de subirlo por error; `.gitignore` ignora `release/llaves/` y `*.pem`, y no se versiona ningún material privado.

## Checklist de revisión antes de publicar cambios

- [ ] `manifest.json`: permisos sin cambios no justificados.
- [ ] `grep` de `innerHTML` solo en plantilla estática del chip.
- [ ] Sin `fetch`/`XMLHttpRequest`/`WebSocket` en `src/` (la extensión no hace red propia).
- [ ] Sin `console.log` con datos de solicitudes o tokens.
- [ ] `normalizeConfig` sigue saneando rangos.
- [ ] Diagnóstico copiado no contiene tokens ni campos fuera de la lista permitida.
- [ ] `release/llaves/` no aparece dentro de `dist/`, ZIP, CRX ni `release/ti/`; el CRX fue firmado con la misma llave y su ID coincide con `extension-id.txt` y `update.xml`.
