# Adaptadores de datos del portal

Interfaz conceptual: `fetchSnapshot(): RequestRecord[]` donde `RequestRecord = { id, nombre, area, estado, creadoEn, url }`.

| Adaptador | Estado | Dónde vive | Notas |
|---|---|---|---|
| **DomAdapter** | Activo | `src/content/content.js` (`findTable`) | Lee la tabla renderizada de `/requests`. Es la fuente real actual. |
| **ApiAdapter** | Pendiente (ADR-001) | — | Solo se implementará cuando se capture el endpoint real y su autenticación desde DevTools → Network. No inventar rutas. |

El popup → Diagnóstico → `endpointsVistos` muestra las rutas del portal observadas por la SPA para facilitar el análisis de un futuro ApiAdapter.

No existe adaptador mock ni modo demo (decisión del proyecto: las pruebas son contra el sitio real).
