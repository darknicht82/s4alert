# `release/` — entregables de S4Alert

Carpeta separada para los artefactos de distribución. **No contiene código fuente**; el código y la documentación viven en la raíz y en `docs/`. Todo lo de esta carpeta se regenera con los scripts de `scripts/` (salvo las llaves, que se conservan entre versiones).

```
release/
├─ README.md                         # este índice
├─ descomprimida/
│  └─ S4Alert-<versión>.zip          # instalación manual; contiene la carpeta raíz S4Alert/
├─ ti/
│  ├─ LEEME.md                       # guía operativa corta para TI
│  ├─ extension-id.txt               # ID de la extensión derivado de la llave
│  ├─ S4Alert-<versión>.crx          # extensión firmada (CRX3)
│  ├─ update.xml                     # manifiesto de actualización (Omaha)
│  └─ politica/
│     ├─ ExtensionSettings.json      # política recomendada (forzar instalación + update_url)
│     └─ ExtensionInstallForcelist.txt # alternativa en formato id;update_url
└─ llaves/                           # PRIVADO: nunca subir a un servidor ni compartir
   ├─ LEEME.md
   ├─ S4Alert.pem                    # llave privada RSA (firma el CRX)
   └─ S4Alert.pub.pem                # llave pública (deriva el ID)
```

## Qué usar según el caso

| Caso | Archivo | Guía |
|---|---|---|
| Instalar en un equipo a mano, sin política | `release/descomprimida/S4Alert-<versión>.zip` | [docs/14-instalacion-usuarios.md](../docs/14-instalacion-usuarios.md) |
| Desplegar solo a un grupo/OU con política TI | `release/ti/S4Alert-<versión>.crx` + `update.xml` + `politica/` | [docs/13-despliegue-ti.md](../docs/13-despliegue-ti.md) y [release/ti/LEEME.md](ti/LEEME.md) |
| Publicar la página y los entregables oficiales | `docs/index.html` + `docs/ti/` (copias públicas en `main`) | [docs/13-despliegue-ti.md](../docs/13-despliegue-ti.md#alojamiento-oficial-en-github-pages) |
| Publicar una actualización | mismo `release/llaves/S4Alert.pem`, nueva versión en `manifest.json` | [docs/13-despliegue-ti.md](../docs/13-despliegue-ti.md#actualizaciones) |

## Comandos

```bash
# ZIP para "Cargar descomprimida" -> release/descomprimida/
npm run pack

# CRX3 + update.xml + política con la URL oficial de GitHub Pages -> release/ti/
npm run pack:ti -- --base-url https://darknicht82.github.io/s4alert/ti/

# CRX3 + update.xml + política para un servidor interno alternativo
npm run pack:ti -- --base-url https://tu-servidor.ejemplo/s4alert/
```

`pack:ti` sin `--base-url` usa la URL de ejemplo `https://s4alert.invalid/s4alert/` y lo advierte en consola. Esa URL **no es funcional**: reejecuta con la URL HTTPS real donde se alojarán `update.xml` y el `.crx` antes de desplegar. La URL base se usa en `update.xml` (`codebase`), en la política (`update_url`) y en el `update_url` del `manifest.json` que queda dentro del CRX.

La publicación oficial usa GitHub Pages desde `main` (`docs/`): la página está en `docs/index.html`, las ilustraciones en `docs/img/` y las copias públicas del CRX, `update.xml`, ID y política en `docs/ti/`.

## Reglas

- La llave privada (`release/llaves/S4Alert.pem`) **no** se incluye en el ZIP, ni en el CRX, ni se sube al servidor. Respáldala: sin ella no se pueden publicar actualizaciones que conserven el mismo ID de extensión.
- Solo se comparten `S4Alert-<versión>.crx`, `update.xml` y la configuración de política. No compartas la carpeta `release/llaves/` ni la carpeta completa `release/ti/` si añades archivos privados.
- El ID de extensión se deriva de la llave pública. El ID generado queda en `release/ti/extension-id.txt`; si se reemplaza la llave, cambia el ID y hay que actualizar la política.
- Los artefactos generados localmente en `release/descomprimida/`, `release/ti/` y las llaves de `release/llaves/` no se versionan. Las copias públicas necesarias para GitHub Pages sí se versionan en `docs/ti/` (nunca incluyen llaves).
