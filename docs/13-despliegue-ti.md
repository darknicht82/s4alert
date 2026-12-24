# 13 · Despliegue con política TI (CRX3 + update.xml)

Esta guía cubre la distribución gestionada de S4Alert fuera de Chrome Web Store: empaquetado `.crx` firmado, alojamiento de `update.xml` y configuración de políticas para instalar solo en las OU/grupos autorizados. El uso manual con ZIP descomprimido está en [README.md](../README.md#empaquetar-para-otros-equipos).

## Estructura separada de entregables

Los artefactos generados viven en `release/` para no mezclarlos con el código fuente:

```
release/
├─ README.md                              # índice de entregables y comandos
├─ descomprimida/
│  └─ S4Alert-<versión>.zip               # instalación manual ("Cargar descomprimida")
├─ ti/
│  ├─ LEEME.md                            # guía operativa corta
│  ├─ extension-id.txt                    # ID derivado de la llave pública
│  ├─ S4Alert-<versión>.crx               # extensión firmada (CRX3)
│  ├─ update.xml                          # manifiesto de actualización
│  └─ politica/
│     ├─ ExtensionSettings.json           # política recomendada
│     └─ ExtensionInstallForcelist.txt    # alternativa id;update_url
└─ llaves/                                # PRIVADO — no compartir ni subir
   ├─ LEEME.md
   ├─ S4Alert.pem                         # llave privada (firma)
   └─ S4Alert.pub.pem                     # llave pública
```

`dist/` sigue siendo la carpeta instalable para desarrollo ("Cargar descomprimida" desde Chrome); **no** es la que se entrega a TI.

## Generación

```bash
npm test
npm run pack:ti -- --base-url https://<host-interno>/<ruta-s4alert>/
```

Qué hace `scripts/pack-ti.mjs`:

1. Regenera `dist/` con `scripts/build-dist.mjs` (solo `manifest.json`, `src/` e `icons/`).
2. Normaliza `--base-url` (debe ser `https://`, con `/` final) y calcula:
   - `update_url`: `<base-url>update.xml` (se incrusta en el `manifest.json` del CRX y en la política),
   - `codebase`: `<base-url>S4Alert-<versión>.crx`.
3. Empaqueta el contenido en ZIP (mismo generador sin dependencias que `npm run pack`).
4. Firma un CRX3 con la llave `release/llaves/S4Alert.pem` (RSA 2048, SHA-256, PKCS#1 v1.5; `crx_id` = primeros 16 bytes de SHA-256 de la llave pública SPKI).
5. Verifica la estructura del CRX, el `crx_id`/ID y la firma antes de escribir.
6. Escribe `release/ti/S4Alert-<versión>.crx`, `update.xml`, `extension-id.txt` y los ejemplos de `release/ti/politica/`, y elimina CRX antiguos de `release/ti/`.

Sin `--base-url` (o sin `S4ALERT_UPDATE_BASE_URL`) usa la URL de ejemplo `https://s4alert.invalid/s4alert/` y muestra un aviso. Esa URL **no es funcional**; se usa solo para generar los archivos antes de conocer el host real. Vuelve a ejecutar con la URL HTTPS definitiva antes de desplegar: el `.crx` debe regenerarse porque lleva el `update_url` dentro del manifiesto.

### Llave de firma e ID de extensión

- La primera ejecución genera `release/llaves/S4Alert.pem` (PKCS#8) y `S4Alert.pub.pem`; las siguientes reutilizan la llave existente (`--key <ruta>` permite usar otra).
- El ID de extensión se deriva de la llave pública y se muestra en consola, en `release/ti/extension-id.txt`, en `update.xml` (`appid`) y en los ejemplos de política. Ese ID es el que debe configurarse en la política TI.
- **La llave privada nunca se incluye en el CRX/ZIP ni se sube al servidor.** Respáldala: cambiarla cambia el ID y obliga a reinstalar/reconfigurar la política en todos los equipos.
- Si se filtra o se pierde, hay que generar otra llave, obtener un ID nuevo y actualizar la política; el ID anterior deja de recibir actualizaciones.

## Dónde se publica

### Alojamiento oficial en GitHub Pages

El repositorio público `darknicht82/s4alert` publica los entregables TI en **GitHub Pages** (rama `main`, carpeta `docs/` con `.nojekyll`):

- Página base: `https://darknicht82.github.io/s4alert/`
- `update.xml`: `https://darknicht82.github.io/s4alert/ti/update.xml`
- CRX: `https://darknicht82.github.io/s4alert/ti/S4Alert-0.1.0.crx`
- Política recomendada: `https://darknicht82.github.io/s4alert/ti/ExtensionSettings.json`
- ID de extensión: `kgfdnkcmbimdhfdklplgjbfmegnmddng` ([extension-id.txt](ti/extension-id.txt))

Los archivos publicados viven en `docs/ti/`. Para publicar una actualización:

```bash
npm run pack:ti -- --base-url https://darknicht82.github.io/s4alert/ti/
```

y copia `S4Alert-<versión>.crx`, `update.xml`, `extension-id.txt`, `politica/ExtensionSettings.json` y `politica/ExtensionInstallForcelist.txt` a `docs/ti/`, luego haz commit y push a `main`. GitHub Pages actualiza el sitio con el nuevo contenido.

### Alojamiento alternativo interno

También puede alojarse en un servidor HTTPS interno (IIS, Apache, Nginx, blob/static hosting interno, etc.) accesible por los equipos gestionados. En ese caso, regenera el CRX con la URL base interna:

```
https://<host>/<ruta>/update.xml
https://<host>/<ruta>/S4Alert-<versión>.crx
```

Requisitos del alojamiento:

- **HTTPS con certificado confiable** en los equipos; las actualizaciones se descargan por HTTPS.
- **Sin autenticación interactiva ni cookies**: Chrome no envía cookies al consultar `update.xml` ni al descargar el CRX; la URL debe ser accesible para los equipos (p. ej. red interna o ruta con token si tu política lo permite).
- `update.xml` servido como `application/xml` o `text/xml`.
- El `.crx` servido como `application/x-chrome-extension`, `application/octet-stream` o `text/plain` (sin `X-Content-Type-Options: nosniff` si usas un content-type distinto de `application/x-chrome-extension`).
- `update.xml` debe tener `codebase` con la URL absoluta HTTPS del `.crx` y `version` igual a la del `manifest.json`. El `appid` debe ser el ID de `extension-id.txt`.
- En el servidor **solo** van el `.crx` y `update.xml` (y la política donde se configure). Nunca subir `release/llaves/`.

Ejemplo de `update.xml` generado (con la URL real sustituida y el ID real de `extension-id.txt`):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<gupdate xmlns="http://www.google.com/update2/response" protocol="2.0">
  <app appid="<extension-id>">
    <updatecheck codebase="https://intranet.ejemplo/s4alert/S4Alert-0.1.0.crx" version="0.1.0" />
  </app>
</gupdate>
```

## Configuración de la política

Aplicar **solo** a la OU o el grupo piloto autorizado, nunca a todo el dominio. El ID debe coincidir con `release/ti/extension-id.txt`.

### Opción recomendada: `ExtensionSettings`

Usa el JSON de `release/ti/politica/ExtensionSettings.json` (regenerado con la URL real):

```json
{
  "<extension-id>": {
    "installation_mode": "force_installed",
    "update_url": "https://intranet.ejemplo/s4alert/update.xml",
    "override_update_url": true
  }
}
```

`override_update_url: true` fuerza a Chrome a usar esa URL también en las actualizaciones posteriores. Se configura en:

- **Chrome Enterprise / Admin console**: *Dispositivos → Chrome → Apps y extensiones → Usuarios y navegadores*, seleccionando la OU o el grupo; política `ExtensionSettings`.
- **Windows GPO** (plantillas ADMX de Chrome): *Plantillas administrativas → Google → Google Chrome → Extensiones → Configure extension settings* (o el nombre equivalente de la política `ExtensionSettings`); o vía Intune/MDM con la misma política.
- **Prueba local en un equipo** (solo para validar; en producción usar GPO/Intune/Admin console): valor `REG_SZ` en `HKLM\SOFTWARE\Policies\Google\Chrome\ExtensionSettings` con el JSON anterior, y en equipos de 32 bits la ruta equivalente de Chrome.

### Alternativa: `ExtensionInstallForcelist`

Usa la línea de `release/ti/politica/ExtensionInstallForcelist.txt`:

```
<extension-id>;https://intranet.ejemplo/s4alert/update.xml
```

En Windows el valor va como `REG_SZ` en `HKLM\SOFTWARE\Policies\Google\Chrome\ExtensionInstallForcelist` (valor `1`, `2`, … con `ID;URL_update.xml`). Ten en cuenta:

- En Windows, la instalación forzada de extensiones fuera de Chrome Web Store solo está permitida en equipos unidos a dominio, unidos a Azure AD o inscritos en Chrome Enterprise Core.
- La URL de `ExtensionInstallForcelist` se usa para la instalación inicial; para actualizaciones posteriores Chrome usa el `update_url` del manifiesto (que el CRX ya incluye al generarlo con `--base-url`) o el de `ExtensionSettings` con `override_update_url: true`. Por eso se recomienda combinar con `ExtensionSettings` o usar directamente `ExtensionSettings`.

### Desinstalar o retirar

Quita el ID de la política/OU y de `ExtensionSettings`. Al dejar de estar forzada, Chrome la desinstala automáticamente en los equipos gestionados (una extensión forzada no se puede desinstalar desde la interfaz del usuario).

## Verificación en un equipo piloto

1. Abrir `https://<host>/<ruta>/update.xml` en el navegador: debe descargarse/verse el XML con `appid`, `codebase` y `version` correctos.
2. Abrir `https://<host>/<ruta>/S4Alert-<versión>.crx` y confirmar que responde (descarga o inicio de instalación).
3. `chrome://policy` → **Recargar políticas** → confirmar la política aplicada en estado OK y con el ID correcto.
4. `chrome://extensions` → S4Alert instalada, sin modo desarrollador, con ID y versión esperados. No debe aparecer como "Cargar descomprimida".
5. Abrir el popup, iniciar sesión en el portal y dejar `/requests` abierto; la primera lectura debe generar la línea base (no una alerta por solicitud).
6. Probar una transición real en el equipo piloto (o esperar una solicitud real en estado vigilado).

## Actualizaciones

1. Subir la versión en `manifest.json` y `package.json` (semver; ambos deben coincidir por convención del repo).
2. `npm test` en verde y validación funcional en un equipo piloto según corresponda.
3. `npm run pack:ti -- --base-url https://<host>/<ruta>/` (misma llave `release/llaves/S4Alert.pem`).
4. Subir el nuevo `S4Alert-<nueva-versión>.crx` y reemplazar `update.xml` (nuevo `codebase` y `version`). Opcionalmente conservar el CRX anterior durante la transición.
5. Chrome busca actualizaciones cada pocas horas; para forzar en pruebas: `chrome://extensions` → activar **Modo de desarrollador** → **Actualizar extensiones**. La extensión conserva su ID y, por tanto, `chrome.storage.local` (configuración, snapshot, outbox) y su historial de notificaciones.

## Seguridad y alcance

- El código de la extensión no cambia: sigue siendo local-only (sin peticiones propias a otros dominios). El único tráfico adicional es el que hace Chrome como navegador para consultar `update.xml` y descargar el `.crx` desde el host interno.
- La firma CRX3 garantiza que Chrome rechace un `.crx` alterado o firmado con otra llave (`CRX_REQUIRED_PROOF_MISSING` / firma inválida).
- La política va dirigida solo al grupo/OU autorizado; no usar `ExtensionInstallForcelist` a nivel raíz del dominio.
- No commitear ni compartir `release/llaves/`; el `.gitignore` del repositorio ignora `release/llaves/` y `*.pem`.

## Diagnóstico rápido

| Síntoma | Causa probable | Acción |
|---|---|---|
| `chrome://extensions` marca error de firma / `CRX_REQUIRED_PROOF_MISSING` | CRX corrupto, firmado con otra llave o rehecho a mano | Regenerar con `npm run pack:ti` usando la misma llave; no editar el CRX |
| La política no instala | ID no coincide, OU/grupo mal asignado o equipo no gestionado | Comparar ID con `extension-id.txt`; revisar `chrome://policy`; en Windows validar unión a dominio/Azure AD o Chrome Enterprise Core |
| Instala pero no actualiza | Versión distinta entre manifest/update.xml, `codebase` inalcanzable, sin `override_update_url` o URL de ejemplo `.invalid` | Revisar `update.xml`; reejecutar con `--base-url` real; añadir `ExtensionSettings` con `override_update_url: true`; forzar actualización en `chrome://extensions` |
| No descarga el `.crx` | `X-Content-Type-Options: nosniff` con content-type incorrecto, certificado TLS no confiable o login requerido | Servir como `application/x-chrome-extension` o `application/octet-stream` sin `nosniff`; certificado confiable; acceso sin cookies |
| El ID cambió tras reinstalar | Se perdió o reemplazó `release/llaves/S4Alert.pem` | Restaurar el respaldo de la llave; si es irrecuperable, actualizar la política con el ID nuevo |
