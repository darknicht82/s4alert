# S4Alert

Extensión de Chrome (Manifest V3) para vigilar las solicitudes del área **WFM GM** en el portal corporativo `portaldesolicitudes.utel.edu.mx/requests` y avisar cuando una solicitud entra o cambia a un estado de atención.

S4Alert funciona **100 % local**: no tiene backend, no usa analytics, no carga código remoto y no envía datos a otros dominios. La configuración, el estado del monitoreo y el historial operativo viven en `chrome.storage.local` del perfil de Chrome del usuario.

## Descripción del proyecto

El portal muestra las solicitudes en una SPA que no se refresca sola y no genera avisos. S4Alert reutiliza la sesión que el usuario ya tiene abierta en Chrome y automatiza la vigilancia de la vista `/requests`:

- Refresca la pestaña del portal mientras está visible.
- Fuerza un sondeo periódico aunque el usuario esté en otra pestaña.
- Lee la tabla renderizada y compara cada solicitud contra las reglas configuradas.
- Notifica una sola vez por transición relevante, con enlace directo al trámite.
- Muestra el estado, las solicitudes vigiladas y los ajustes en el popup.
- Se pausa o avisa cuando la sesión del portal expira.

No modifica datos en el portal, no usa credenciales propias y no almacena cookies, contraseñas ni tokens.

## Qué hace paso a paso

1. **Instalación y configuración inicial.** Al cargar la extensión se crea la configuración local con valores por defecto: área `WFM GM`, estados `Abierto`, `Asignado`, `Abierto y asignado` y `Abierto y en atención`, refresco visible cada 30 s, sondeo de fondo cada 2 min y máximo de 5 notificaciones individuales por sondeo.

2. **Apertura del portal.** El usuario inicia sesión y deja abierta la pestaña `/requests`. El content script lee la configuración local y busca la tabla renderizada del portal.

3. **Primera lectura (línea base).** En el primer snapshot, S4Alert marca las solicitudes que ya cumplen los criterios y muestra una única notificación resumen con el conteo. No dispara una alerta por cada solicitud existente.

4. **Refresco visible.** Mientras la pestaña del portal está visible, un temporizador recarga la vista cada 30 s (configurable). Se detiene si la pestaña se oculta, si la extensión está pausada o si el usuario está escribiendo en un campo o tiene un diálogo abierto. En la esquina inferior derecha aparece un chip con la cuenta regresiva y un botón para pausar el refresco solo en esa pestaña.

5. **Sondeo de fondo.** Una alarma del service worker ordena cada 2 min (configurable) el refresco de las pestañas del portal, aunque estén en segundo plano. Si una pestaña del portal no tiene el content script cargado, S4Alert lo reinyecta o recarga la pestaña cuando corresponde.

6. **Lectura de la tabla.** El content script detecta encabezados, filas y columnas de la tabla del portal, extrae `# de trámite`, nombre de solicitud, área, estado, fecha de creación, creado por, asignado a y enlace real del trámite, y envía un snapshot al service worker.

7. **Evaluación de reglas.** La lógica pura compara cada solicitud contra las áreas, estados vigilados y filtro opcional de asignado. Detecta solicitudes nuevas, cambios entre estados vigilados, salidas y reingresos.

8. **Idempotencia.** Cada solicitud en estado vigilado recibe una clave determinista `id:estadoKey:cycleId`. S4Alert persiste el snapshot, el outbox y el estado antes de emitir notificaciones, de modo que un sondeo repetido o un service worker reiniciado no duplica avisos.

9. **Notificación.** Cada transición relevante genera una notificación de Chrome con `# de trámite`, nombre, área, fecha/hora, estado, creado por y asignado a (según los campos activos), más un botón `Abrir solicitud`. Si entran más solicitudes que el máximo configurado en un mismo sondeo, el excedente se agrupa en una sola notificación resumen y queda marcado como notificado para no repetirse.

10. **Popup de consulta.** El popup muestra el estado actual, la última lectura, el indicador de solicitudes nuevas notificadas desde la última consulta, la última solicitud notificada con día/hora/enlace, chips de estado clicables, próximos sondeo y refresco visible con cuenta regresiva, la lista paginada y filtrable de solicitudes vigiladas, el acceso a Ajustes y Diagnóstico, y al pie la versión instalada con el botón **Revisar actualización** (abre GitHub Releases en una pestaña nueva; enlace manual, sin red propia).

11. **Ajustes.** El usuario puede configurar áreas, estados vigilados con checkboxes, filtro por `Asignado a` con buscador, campos visibles en avisos y lista, intervalos de refresco y sondeo, máximo de notificaciones, opciones de sonido/notificaciones y pausa global. Al guardar, las pestañas `/requests` abiertas se refrescan para re-leer la tabla con los criterios nuevos.

12. **Filtros del portal y ausencias.** Si la tabla del portal está filtrada o tiene una búsqueda activa, el sondeo se omite y el popup lo indica, para no marcar solicitudes como ausentes. Al quitar el filtro, las solicitudes que ya estaban vigiladas conservan su estado notificado y solo se alertan las nuevas o las que cambiaron realmente. Una solicitud desaparecida requiere dos sondeos consecutivos para marcarse ausente.

13. **Sesión expirada y recuperación.** Si el portal redirige a la pantalla de login, S4Alert cambia el estado a sesión expirada, muestra el badge `!` y emite un aviso único. Al volver a `/requests` con sesión válida, reanuda el monitoreo automáticamente.

14. **Diagnóstico.** El popup permite copiar un diagnóstico redactado con salud del sondeo, última lectura, endpoints observados y últimas entradas de log, sin tokens ni credenciales.

## Privacidad y seguridad

- **Local-only:** no hay peticiones a dominios distintos de `portaldesolicitudes.utel.edu.mx`; no hay backend, CDNs, fuentes remotas ni código remoto.
- **Permisos mínimos:** `storage`, `alarms`, `notifications` y `scripting`, más el host del portal. `scripting` se usa solo para reinyectar el content script propio en pestañas del portal ya abiertas.
- **Sin credenciales:** la extensión nunca lee `document.cookie`, no pide permisos `cookies`/`webRequest`/`tabs` y no guarda contraseñas ni tokens.
- **Datos mínimos:** solo se guardan los campos de la tabla necesarios para la alerta y metadatos de control; no se almacenan descripciones, adjuntos ni historial.
- **Construcción segura del popup:** los datos del portal se insertan con `textContent`/`createElement`, nunca con `innerHTML` sobre datos.
- **Sin datos reales en el repositorio:** las pruebas usan registros ficticios de demostración; no se incluyen datos sensibles del portal ni del usuario.

## Estructura del proyecto

```text
S4Alert/
├─ manifest.json                 # MV3: permisos, service worker ESM, content script, popup
├─ package.json                  # scripts test / build / pack / pack:ti; sin dependencias
├─ README.md                     # esta guía
├─ CHANGELOG.md                  # cambios por versión
├─ estadosS4.txt                 # referencia del catálogo de estados del portal
├─ icons/                        # iconos 16/32/48/128
├─ src/
│  ├─ shared/                    # configuración, normalización, catálogo de estados, URL
│  ├─ core/                      # matching, máquina de estados, outbox, retención (puro)
│  ├─ adapters/README.md         # estado de adaptadores (DOM activo; API pendiente, ADR-001)
│  ├─ background/service-worker.js
│  ├─ content/content.js
│  └─ popup/                     # popup.html / popup.css / popup.js
├─ scripts/                      # build-dist.mjs, pack.mjs, pack-ti.mjs, lib/zip.mjs
├─ tests/                        # pruebas node:test con datos ficticios de demostración
├─ docs/                         # documentación técnica y despliegue
│  ├─ 00-alcance-requisitos.md
│  ├─ 01-estructura.md
│  ├─ 02-arquitectura.md
│  ├─ 03-flujos.md
│  ├─ 04-persistencia.md
│  ├─ 05-idempotencia.md
│  ├─ 06-seguridad.md
│  ├─ 07-escalabilidad.md
│  ├─ 08-viabilidad-riesgos.md
│  ├─ 13-despliegue-ti.md
│  ├─ 14-instalacion-usuarios.md
│  ├─ index.html                 # página pública de GitHub Pages (descarga, guía e ilustraciones)
│  ├─ img/                       # ilustraciones de uso con datos de ejemplo
│  ├─ ti/                        # copias públicas de CRX, update.xml y política
│  └─ adr/ADR-001-adaptador-portal.md
├─ release/                      # entregables generados localmente (no versionados)
│  ├─ README.md
│  ├─ descomprimida/             # ZIP para "Cargar descomprimida"
│  ├─ ti/                        # CRX3, update.xml, extension-id.txt, politica/
│  └─ llaves/                    # PRIVADO: llaves de firma (ignoradas por git)
└─ dist/                         # carpeta instalable generada por npm run build (ignorada)
```

## Instalación en Chrome

Requisitos: Chrome 120 o superior, sesión activa en el portal y la pestaña `/requests` abierta.

### Para usuarios finales (sin comandos)

Página oficial de descarga e instalación: **https://darknicht82.github.io/s4alert/** (incluye ilustraciones del flujo, del popup y del aviso de Chrome). También puedes descargar el ZIP desde [GitHub Releases](https://github.com/darknicht82/s4alert/releases/latest) y seguir la guía paso a paso, incluida la solución de problemas, en [docs/14-instalacion-usuarios.md](docs/14-instalacion-usuarios.md). No requiere Node ni comandos.

Si TI administra los equipos, no hace falta descargar nada: el despliegue con política instala y actualiza S4Alert automáticamente (ver [docs/13-despliegue-ti.md](docs/13-despliegue-ti.md)).

### Instalación desde el código (desarrollo)

1. Genera la carpeta instalable `dist/`, que contiene solo `manifest.json`, `src/` e `icons/`:

   ```bash
   npm run build
   ```

2. Abre `chrome://extensions` y activa **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y selecciona `dist/` (no la raíz del repositorio).
4. Fija S4Alert en la barra de extensiones.
5. Inicia sesión en el portal y deja abierta la pestaña `/requests`.
6. Abre el popup: la primera lectura genera la notificación de línea base y el badge muestra el número de coincidencias.

No hace falta `npm install`: la extensión usa JavaScript ESM puro sin dependencias de runtime.

## Uso

- **Badge:** azul con el número de avisos sin leer, `!` rojo cuando la sesión expiró y `II` cuando está pausada.
- **Popup:** estado, última lectura, indicador de nuevas solicitudes notificadas desde la última consulta, última solicitud notificada con enlace, chips de estado clicables, próximos sondeo y refresco visible, lista de solicitudes vigiladas con filtro y paginación, botones **Verificar ahora** y **Pausar/Reanudar**, Ajustes, Diagnóstico, versión instalada y botón **Revisar actualización**.
- **Lista:** cada tarjeta muestra los datos de la solicitud y abre el trámite; el botón `Copiar #` copia el `# de trámite`.
- **Chip del portal:** cuenta regresiva del próximo refresco y botón para pausar el auto-refresco solo en esa pestaña.
- **Ajustes:** áreas, estados vigilados, filtro por asignado, campos visibles, intervalos, máximo de notificaciones y pausa.

## Desarrollo y pruebas

```bash
npm test
```

Las pruebas usan `node:test` (Node 20 o superior) y cubren `src/core`, `src/shared` y el flujo principal del service worker con un stub mínimo de APIs de Chrome. Los registros usados en las pruebas son datos ficticios de demostración, no datos reales del portal.

No hay paso de compilación: se edita `src/`, se regenera `dist/` con `npm run build` y se recarga la extensión en `chrome://extensions`.

## Empaquetado y distribución

### ZIP para otro equipo

```bash
npm run pack
```

Regenera `dist/` y crea `release/descomprimida/S4Alert-<versión>.zip` con una carpeta raíz `S4Alert/` que contiene `manifest.json`, `src/` e `icons/`. Para instalarlo en otro equipo, descomprímelo en `C:\` (se crea `C:\S4Alert`), activa Modo de desarrollador en `chrome://extensions` y usa **Cargar descomprimida** seleccionando `C:\S4Alert`.

### Política TI (CRX3 + `update.xml`)

```bash
npm run pack:ti -- --base-url https://<host-interno>/<ruta-s4alert>/
```

Genera en `release/ti/` el `.crx` firmado (CRX3), `update.xml`, `extension-id.txt` y ejemplos de política (`ExtensionSettings.json` y `ExtensionInstallForcelist.txt`). La llave privada se guarda en `release/llaves/` y **nunca debe subirse al servidor, compartirse ni incluirse en el CRX/ZIP**. La URL base debe ser la URL HTTPS real donde TI alojará `update.xml` y el `.crx`; sin `--base-url` se usa un marcador no funcional.

Guía completa de alojamiento, políticas, verificación y actualizaciones: [docs/13-despliegue-ti.md](docs/13-despliegue-ti.md) y [release/README.md](release/README.md).

### Publicación oficial (GitHub Pages)

La página `https://darknicht82.github.io/s4alert/` y los entregables TI de `docs/ti/` se publican desde `main` con `docs/` como raíz de Pages. Para regenerar con la URL oficial:

```bash
npm run pack:ti -- --base-url https://darknicht82.github.io/s4alert/ti/
```

Después copia el CRX, `update.xml`, `extension-id.txt` y la política a `docs/ti/` y haz commit/push a `main`. El procedimiento completo está en [docs/13-despliegue-ti.md](docs/13-despliegue-ti.md#alojamiento-oficial-en-github-pages).

## Límites conocidos

- Solo lee lo que la tabla renderizada muestra. Si el portal paginara y existieran solicitudes fuera de la página visible, esas filas no se verían.
- Si la tabla está filtrada o con búsqueda activa, el sondeo se omite mientras el filtro esté activo.
- Si se cierra la pestaña del portal, no hay sondeo; sin backend no se puede consultar sin pestaña y sesión activas.
- El refresco recarga la vista del listado, por lo que se pierden scroll o búsqueda no guardados.
- La integración con un API del portal no está implementada; el adaptador actual lee el DOM (ver ADR-001).

## Documentación

| Documento | Contenido |
|---|---|
| [CHANGELOG.md](CHANGELOG.md) | Cambios por versión |
| [docs/00-alcance-requisitos.md](docs/00-alcance-requisitos.md) | Alcance, requisitos y criterios de aceptación |
| [docs/01-estructura.md](docs/01-estructura.md) | Estructura de carpetas y responsabilidades |
| [docs/02-arquitectura.md](docs/02-arquitectura.md) | Componentes, contratos y decisiones |
| [docs/03-flujos.md](docs/03-flujos.md) | Flujos de monitoreo, alertas y máquina de estados |
| [docs/04-persistencia.md](docs/04-persistencia.md) | Esquema de almacenamiento local |
| [docs/05-idempotencia.md](docs/05-idempotencia.md) | Deduplicación, outbox y ciclos |
| [docs/06-seguridad.md](docs/06-seguridad.md) | Modelo de amenazas, permisos y firma |
| [docs/07-escalabilidad.md](docs/07-escalabilidad.md) | Límites y crecimiento |
| [docs/08-viabilidad-riesgos.md](docs/08-viabilidad-riesgos.md) | Viabilidad y riesgos |
| [docs/13-despliegue-ti.md](docs/13-despliegue-ti.md) | Despliegue con política TI: CRX3, `update.xml`, hosting y políticas |
| [docs/14-instalacion-usuarios.md](docs/14-instalacion-usuarios.md) | Instalación manual para usuarios finales y solución de problemas |
| [docs/index.html](docs/index.html) | Página pública de GitHub Pages: descarga, instalación, ilustraciones y enlaces TI |
| [docs/adr/ADR-001-adaptador-portal.md](docs/adr/ADR-001-adaptador-portal.md) | Fuente de datos del portal |
| [release/README.md](release/README.md) | Entregables generados y reglas de llaves |
