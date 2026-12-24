# 14 · Instalación para usuarios finales

S4Alert se instala en Google Chrome. Hay dos formas según cómo se administre el equipo:

| Forma | Quién instala | Qué necesita el usuario |
|---|---|---|
| **Administrada por TI** (recomendada) | TI, aplicando política al grupo u OU | Nada: al abrir Chrome la extensión aparece instalada y se actualiza sola |
| **Manual desde GitHub Releases** | El propio usuario | Descargar un ZIP y seguir los pasos de esta guía; no requiere comandos |

Si tu equipo es corporativo y TI gestiona políticas de Chrome, pide el despliegue administrado (ver [docs/13-despliegue-ti.md](13-despliegue-ti.md)). No necesitas hacer nada de esta guía.

## Antes de empezar

- Google Chrome 120 o superior.
- Sesión activa en `https://portaldesolicitudes.utel.edu.mx/requests`.
- Descarga S4Alert **solo** desde el enlace oficial de Releases:
  `https://github.com/darknicht82/s4alert/releases/latest`
- Si el enlace de Releases no está disponible para ti (por ejemplo, porque el repositorio es privado), solicita el ZIP por el canal interno de tu organización o pide la instalación administrada por TI.
- No hace falta instalar Node, npm ni ningún programa adicional.

## Instalación manual paso a paso

1. Abre el enlace oficial de Releases y descarga el archivo `S4Alert-<versión>.zip` (por ejemplo `S4Alert-0.1.2.zip`).
2. Descomprime el ZIP en `C:\` (o en la ubicación fija que prefieras).
   - Clic derecho al ZIP → **Extraer todo…** → elige `C:\` → **Extraer**.
   - El ZIP crea una carpeta `S4Alert`; si extraes en `C:\`, la ruta final será `C:\S4Alert`.
   - No ejecutes ni abras la extensión desde dentro del ZIP.
3. Abre la carpeta `S4Alert` y confirma que adentro se vean directamente:
   - `manifest.json`
   - la carpeta `src`
   - la carpeta `icons`
   - Esa carpeta `S4Alert` es la que se carga en Chrome y la que conviene conservar en una ruta fija.
4. En Chrome, escribe en la barra de direcciones: `chrome://extensions` y pulsa Enter.
5. Activa el interruptor **Modo de desarrollador** (arriba a la derecha).
6. Pulsa **Cargar descomprimida** (aparece al activar el modo desarrollador).
7. Selecciona la carpeta `S4Alert` que contiene `manifest.json` (por ejemplo `C:\S4Alert`) y confirma.
8. Fija el icono: pulsa el icono de piezas de rompecabezas de Chrome y luego el pin junto a **S4Alert**.
9. Abre el portal, inicia sesión y deja abierta la pestaña `/requests`.
10. Pulsa el icono de S4Alert en la barra de Chrome.
    - La primera lectura crea la **línea base** y muestra un resumen; no avisa una por una las solicitudes existentes.
    - El badge muestra la cantidad de solicitudes vigiladas.
11. Si necesitas cambiar área, estados vigilados, asignados o intervalos, abre **Ajustes** en el popup y pulsa **Guardar**. Las pestañas del portal abiertas se refrescan con la configuración nueva.

## Uso diario

- Deja una pestaña del portal abierta mientras quieras monitorear. Si cierras todas las pestañas del portal, no hay sondeo.
- Con la pestaña del portal visible, S4Alert la refresca automáticamente cada 30 s; en segundo plano sondea cada 2 min.
- Cuando entra una solicitud nueva o cambia a un estado vigilado, aparece una notificación de Chrome con el botón **Abrir solicitud**.
- El popup muestra el estado, la última solicitud notificada y la lista de solicitudes vigiladas con filtro y paginación. Al pie muestra la versión instalada y el botón **Revisar actualización**, que abre GitHub Releases en una pestaña nueva para comparar versiones; la instalación manual no se actualiza sola.
- Si el portal muestra un filtro o búsqueda activa, el monitoreo se pausa hasta quitarlo para no marcar solicitudes como ausentes.
- Si la sesión expira, el badge muestra `!`; inicia sesión de nuevo y vuelve a `/requests` para reanudar.
- Para ver ilustraciones del flujo, del popup y del aviso de Chrome, consulta la sección [Cómo se ve y cómo se usa](https://darknicht82.github.io/s4alert/#como-se-ve) en la página de S4Alert.

## Cómo actualizar la instalación manual

La instalación manual no se actualiza sola. El popup muestra la versión instalada y el botón **Revisar actualización**, que abre GitHub Releases en una pestaña nueva para comparar con la última versión publicada.

1. Descarga el nuevo `S4Alert-<versión>.zip` desde el mismo enlace de Releases.
2. Descomprímelo en una carpeta temporal (por ejemplo `C:\Temp`). Se creará una carpeta `S4Alert` con la versión nueva.
3. Copia `manifest.json`, `src` e `icons` de esa carpeta nueva dentro de tu carpeta fija `C:\S4Alert`, reemplazando los archivos anteriores. Conserva el mismo nombre y ruta de carpeta (`C:\S4Alert`) para que Chrome siga cargando la extensión y no haya que seleccionarla de nuevo.
4. Abre `chrome://extensions` y pulsa el icono de recargar en la tarjeta de S4Alert.
5. Tus ajustes y el historial se conservan.

Si la instalación es administrada por TI, Chrome actualiza la extensión automáticamente; no hay que descargar ni reemplazar nada.

## Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| Chrome dice que falta el manifiesto o no muestra archivos al elegir carpeta | Se seleccionó el ZIP o una carpeta que no contiene `manifest.json` | Selecciona la carpeta `S4Alert` que contiene directamente `manifest.json`, `src` e `icons` |
| No aparece la opción **Cargar descomprimida** | Modo de desarrollador desactivado | Activa **Modo de desarrollador** en `chrome://extensions` |
| El administrador bloquea el modo de desarrollador | Política corporativa de Chrome | Pide a TI la instalación por política (ver [docs/13-despliegue-ti.md](13-despliegue-ti.md)) |
| Chrome muestra un aviso de extensiones en modo desarrollador al reiniciar | Comportamiento normal de Chrome para extensiones no administradas | Mantén/habilita S4Alert; si molesta, usa la instalación administrada por TI |
| No llegan notificaciones | Pestaña `/requests` cerrada, sesión expirada, extensión pausada o notificaciones desactivadas en Chrome/Windows | Abre el popup y revisa estado y Diagnóstico; verifica notificaciones del sistema y que la extensión no esté pausada |
| El popup dice que hay filtro activo en el portal | La tabla del portal tiene filtro o búsqueda aplicada | Quita el filtro/búsqueda del portal; el siguiente sondeo se reanuda y solo avisa lo nuevo real |
| No aparecen solicitudes vigiladas | Área o estados incorrectos en Ajustes, o no hay coincidencias | Revisa **Ajustes** y **Diagnóstico** en el popup |
| El badge muestra `!` | Sesión del portal expirada | Inicia sesión en el portal y vuelve a `/requests` |
| Al abrir una solicitud desde la notificación aparece `404 NOT FOUND` | Versión anterior que reconstruía `/requests/{# de trámite visible}` | Actualiza a `0.1.1` o superior y vuelve a probar con una notificación nueva |

## Seguridad

- Descarga la extensión solo desde el enlace oficial de Releases; no compartas el ZIP modificado.
- S4Alert no pide contraseña ni lee cookies; usa la sesión que ya tienes abierta en Chrome.
- La extensión no envía datos a otros dominios ni incluye analytics.
- Nunca compartas la carpeta `release/llaves/` del proyecto: contiene la llave privada de firma.
