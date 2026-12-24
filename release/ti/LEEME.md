# `release/ti/` — despliegue por política TI

Guía completa en [docs/13-despliegue-ti.md](../../docs/13-despliegue-ti.md). Esta carpeta contiene lo que TI necesita para forzar la instalación y las actualizaciones de S4Alert.

## Archivos a usar

- `S4Alert-<versión>.crx`: extensión firmada (CRX3, RSA 2048 SHA-256). Es el archivo que se aloja y se descarga.
- `update.xml`: manifiesto de actualización. Debe apuntar al `.crx` en la misma URL base.
- `politica/ExtensionSettings.json`: política recomendada (`force_installed` + `update_url` + `override_update_url`).
- `politica/ExtensionInstallForcelist.txt`: alternativa en una línea (`ID;URL_UPDATE_XML`).
- `extension-id.txt`: ID de la extensión derivado de la llave; debe coincidir con el `appid` de `update.xml` y con la política.

> **Importante:** los archivos se regeneraron con la URL de ejemplo `https://s4alert.invalid/s4alert/`, que **no funciona**. Antes de desplegar, ejecuta desde la raíz del proyecto:
>
> ```bash
> npm run pack:ti -- --base-url https://<host-interno>/<ruta-s4alert>/
> ```
>
> y vuelve a subir el `.crx` y el `update.xml` generados. Esto actualiza también el `update_url` incrustado en el CRX.

## Pasos de despliegue

1. **Alojar** `S4Alert-<versión>.crx` y `update.xml` en un servidor HTTPS interno accesible por los equipos gestionados, sin login ni cookies (Chrome no envía cookies al comprobar actualizaciones). Deben quedar así:
   - `https://<host>/<ruta>/update.xml`
   - `https://<host>/<ruta>/S4Alert-<versión>.crx`
   - `update.xml` debe servirse como XML y el `.crx` como `application/x-chrome-extension` o `application/octet-stream` (sin `X-Content-Type-Options: nosniff` si usas otro content-type). El certificado TLS debe ser confiable en los equipos.
2. **Configurar la política** solo en la OU o el grupo piloto (no en todo el dominio):
   - Recomendado: aplicar el JSON de `politica/ExtensionSettings.json` en la política `ExtensionSettings` (Admin console de Chrome Enterprise, GPO/ADMX o Intune).
   - Alternativa: usar `politica/ExtensionInstallForcelist.txt` en `ExtensionInstallForcelist`. En Windows, Chrome solo acepta instalación forzada fuera de Chrome Web Store en equipos unidos a dominio/Azure AD o inscritos en Chrome Enterprise Core. Para actualizaciones posteriores usa también `ExtensionSettings` con `override_update_url: true` (o el `update_url` que ya va dentro del CRX).
3. **Verificar en un equipo de prueba**:
   - `chrome://policy` → Recargar políticas: `ExtensionSettings` o `ExtensionInstallForcelist` en estado OK y con el ID correcto.
   - `chrome://extensions` → S4Alert instalada sin modo desarrollador, ID igual a `extension-id.txt`, versión igual a la del `manifest.json`.
   - Abrir el popup y la pestaña `/requests` con sesión; la primera lectura debe generar la línea base.
4. **Actualizar** (misma llave, nunca cambiarla):
   - Subir la versión en `manifest.json` y `package.json` (semver).
   - `npm test` y `npm run pack:ti -- --base-url https://<host>/<ruta>/`.
   - Subir el nuevo `.crx` y el `update.xml` (mismo nombre de `update.xml`, nuevo `codebase`/`version`); conservar el `.crx` anterior si algún equipo aún lo descarga.
   - Chrome comprueba actualizaciones periódicamente; para forzar en pruebas: `chrome://extensions` → activar modo desarrollador → **Actualizar extensiones** (o esperar el ciclo normal).

## Seguridad

- **No subir** `release/llaves/` al servidor ni compartirla. La llave privada solo vive en el equipo que empaqueta y en un respaldo seguro.
- Para desinstalar en un grupo, quitar el ID de la política (y de `ExtensionSettings`); una extensión forzada no se puede desinstalar desde la interfaz del usuario.
- La extensión sigue siendo local-only: este alojamiento solo lo usa Chrome para instalar/actualizar; el código de `src/` no hace peticiones adicionales.
