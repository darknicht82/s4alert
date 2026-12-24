# 01 · Estructura del proyecto

Sin build ni dependencias: `manifest.json` apunta directo a los archivos de `src/`. La carpeta que se carga en Chrome es **`dist/`** (generada por `scripts/build-dist.mjs`; contiene solo `manifest.json`, `src/` e `icons/`).

```
S4Alert/                             # raíz del repositorio
├─ manifest.json                     # MV3: permisos, SW ESM, content script, popup
├─ package.json                      # solo metadata y scripts `test` / `build` / `pack` / `pack:ti`
├─ README.md                         # guía de instalación, uso, empaquetado y pruebas
├─ CHANGELOG.md                      # cambios por versión (Keep a Changelog)
├─ scripts/build-dist.mjs            # copia manifest + src + icons a dist/ (sin docs, tests)
├─ scripts/lib/zip.mjs               # generador ZIP sin dependencias (CRC32, deflate, cabeceras)
├─ scripts/pack.mjs                  # regenera dist/ y crea release/descomprimida/S4Alert-<versión>.zip
├─ scripts/pack-ti.mjs               # CRX3 firmado + update.xml + ejemplos de política en release/ti/
├─ dist/                             # salida instalable en Chrome (generada, no editar)
├─ release/                          # entregables separados del código fuente (ver release/README.md)
│  ├─ README.md                      # índice de entregables, comandos y reglas de la llave
│  ├─ descomprimida/                 # S4Alert-<versión>.zip para "Cargar descomprimida"
│  ├─ ti/                            # S4Alert-<versión>.crx, update.xml, extension-id.txt, politica/
│  └─ llaves/                        # PRIVADO: S4Alert.pem / S4Alert.pub.pem (nunca compartir)
├─ estadosS4.txt                     # catálogo de estados del portal (fuente para defaults)
├─ icons/                            # icon16/32/48/128.png (generados)
├─ src/
│  ├─ shared/                        # puro, sin APIs de Chrome
│  │  ├─ config.js                   # claves de storage, defaults, normalizeConfig(), areasLabel()
│  │  ├─ normalize.js                # normalizeText/Key, parsePortalDate, truncate
│  │  ├─ states-catalog.js           # catálogo de estados del portal para los checkboxes del popup
│  │  └─ url.js                      # PORTAL_ORIGIN, buildRequestUrl, isPortalUrl
│  ├─ core/                          # lógica de negocio pura (testeable en Node)
│  │  ├─ matching.js                 # isMatch, isWatchedState, estadoKey
│  │  ├─ state-machine.js            # applySnapshot(prev, incoming, config) → snapshot/alertas/log
│  │  ├─ outbox.js                   # notificationId determinista + entradas de notificación
│  │  └─ retention.js                # pruneSnapshot, pruneLog
│  ├─ adapters/
│  │  └─ README.md                   # estado de adaptadores (DOM activo; API pendiente, ADR-001)
│  ├─ background/
│  │  └─ service-worker.js           # orquesta Chrome APIs; única fuente de verdad del sondeo
│  ├─ content/
│  │  └─ content.js                  # IIFE: timer 30 s visible, chip, scrape DOM, filtro, sesión
│  └─ popup/
│     ├─ popup.html / popup.css / popup.js
├─ tests/
│  ├─ helpers.mjs                    # registros ficticios de demostración + config default
│  ├─ matching.test.mjs
│  ├─ state-machine.test.mjs
│  ├─ outbox.test.mjs                # incluye retención y config
│  └─ service-worker.test.mjs        # humo del SW con stub de APIs Chrome (sin mock del portal)
└─ docs/                             # documentación técnica + página pública de GitHub Pages
   ├─ index.html                     # página de descarga, instalación e ilustraciones
   ├─ img/                           # ilustraciones de uso con datos de ejemplo
   ├─ ti/                            # copias públicas de CRX, update.xml y política
   └─ adr/
```

## Responsabilidades por capa

- **`shared/`**: constantes y funciones sin estado. No importa nada de Chrome.
- **`core/`**: decisión de qué alertar y qué guardar. Funciones puras con `now` inyectable. Único lugar donde vive la regla de idempotencia.
- **`background/`**: efectos: `chrome.alarms`, `chrome.tabs`, `chrome.notifications`, `chrome.storage`, `chrome.action`. No contiene reglas de negocio; llama a `core/`.
- **`content/`**: vive en la página del portal. No decide alertas; solo refresca, lee la tabla y envía snapshots. Autocontenido (los content scripts no soportan `import`).
- **`popup/`**: presentación y configuración; habla con el SW por mensajes `S4N_*`.

## Dependencias entre módulos

```
service-worker ──► shared/config, shared/url, core/{state-machine,retention,outbox}
popup          ──► (solo mensajes S4N_*; sin imports de core)
content        ──► (autónomo; storage.local solo lectura de config)
tests          ──► shared/*, core/*
```

Regla: `core/` y `shared/` nunca importan desde `background/`, `content/` ni `popup/`.

## Entregables (`release/`)

- **`release/descomprimida/`**: ZIP con una carpeta raíz `S4Alert/` que contiene `manifest.json`, `src/` e `icons/`; se descomprime en `C:\` (o en una carpeta fija) y se instala con "Cargar descomprimida" seleccionando `S4Alert`.
- **`release/ti/`**: `.crx` firmado (CRX3), `update.xml`, `extension-id.txt` y ejemplos de política (`ExtensionSettings.json`, `ExtensionInstallForcelist.txt`) para despliegue por TI en OU/grupos autorizados.
- **`release/llaves/`**: llave privada RSA que firma el CRX y su llave pública; **privado**, no se comparte ni se sube. El ID de extensión se deriva de la llave pública.
- Nada de `release/` se edita a mano: se regenera con `npm run pack` o `npm run pack:ti -- --base-url https://...` (ver [13-despliegue-ti.md](13-despliegue-ti.md)). `dist/` sigue siendo la carpeta de desarrollo para "Cargar descomprimida".
- Las copias públicas para TI y la página de descarga viven en `docs/ti/`, `docs/index.html` y `docs/img/`; GitHub Pages las publica desde `main`. Los archivos generados localmente en `release/` no se versionan.
