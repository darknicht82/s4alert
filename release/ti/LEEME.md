# `release/ti/` — despliegue por política TI

Guía completa en [docs/13-despliegue-ti.md](../../docs/13-despliegue-ti.md). Esta carpeta contiene los archivos generados para la política TI y actualización de S4Alert.

## Publicación oficial (GitHub Pages)

El repositorio público aloja los entregables listos para TI en GitHub Pages:

- `update.xml`: `https://darknicht82.github.io/s4alert/ti/update.xml`
- `S4Alert-0.1.0.crx`: `https://darknicht82.github.io/s4alert/ti/S4Alert-0.1.0.crx`
- Política recomendada: `https://darknicht82.github.io/s4alert/ti/ExtensionSettings.json`
- Alternativa: `https://darknicht82.github.io/s4alert/ti/ExtensionInstallForcelist.txt`
- ID de extensión: `kgfdnkcmbimdhfdklplgjbfmegnmddng` (`extension-id.txt`)

Los archivos publicados son copias de esta carpeta en `docs/ti/`.

## Archivos a usar

- `S4Alert-<versión>.crx`: extensión firmada (CRX3, RSA 2048 SHA-256). Es el archivo que Chrome descarga.
- `update.xml`: manifiesto de actualización. Apunta al `.crx` en la misma URL base.
- `politica/ExtensionSettings.json`: política recomendada (`force_installed` + `update_url` + `override_update_url`).
- `politica/ExtensionInstallForcelist.txt`: alternativa en una línea (`ID;URL_UPDATE_XML`).
- `extension-id.txt`: ID de la extensión derivado de la llave; coincide con el `appid` de `update.xml` y con la política.

## Pasos de despliegue

1. **Entregar a TI** la política de `politica/ExtensionSettings.json` (recomendada) o `politica/ExtensionInstallForcelist.txt`, junto con el ID de `extension-id.txt`. No hace falta que TI aloje archivos: Chrome consulta `update.xml` y descarga el `.crx` desde GitHub Pages.
2. **Aplicar la política solo en la OU o el grupo piloto** (no en todo el dominio):
   - Recomendado: `ExtensionSettings` en Admin console de Chrome Enterprise, GPO/ADMX o Intune.
   - Alternativa: `ExtensionInstallForcelist`. En Windows, Chrome solo permite instalación forzada fuera de Chrome Web Store en equipos unidos a dominio/Azure AD o inscritos en Chrome Enterprise Core.
3. **Verificar en un equipo de prueba**:
   - Abrir `https://darknicht82.github.io/s4alert/ti/update.xml` y confirmar `appid`, `codebase` y `version`.
   - `chrome://policy` → Recargar políticas: política OK con el ID correcto.
   - `chrome://extensions` → S4Alert instalada sin modo desarrollador, con ID y versión esperados.
   - Abrir el popup y la pestaña `/requests` con sesión; la primera lectura genera la línea base.
4. **Usuario final:** no instala ni configura nada; al abrir Chrome S4Alert aparece instalada y se actualiza automáticamente.

## Actualizaciones

1. Subir la versión en `manifest.json` y `package.json` (semver).
2. `npm test` en verde y validación funcional en un equipo piloto.
3. Regenerar con la misma llave:
   ```bash
   npm run pack:ti -- --base-url https://darknicht82.github.io/s4alert/ti/
   ```
4. Copiar `S4Alert-<nueva-versión>.crx`, `update.xml`, `extension-id.txt`, `politica/ExtensionSettings.json` y `politica/ExtensionInstallForcelist.txt` a `docs/ti/`, y hacer commit/push a `main`. GitHub Pages actualiza el sitio.
5. Chrome conserva el mismo ID y `chrome.storage.local` (configuración, snapshot, outbox) al actualizar.

## Seguridad

- **No subir** `release/llaves/` al repositorio ni al servidor: la llave privada solo vive en el equipo que empaqueta y en un respaldo seguro.
- El `.gitignore` ignora `release/llaves/` y `*.pem`.
- El código de `src/` sigue siendo local-only; el único tráfico adicional es el que hace Chrome como navegador al consultar `update.xml` y descargar el `.crx`.
