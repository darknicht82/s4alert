# 07 · Escalabilidad

## Escala real actual

| Dimensión | Valor | Impacto |
|---|---|---|
| Usuarios | 1 por perfil de Chrome (cada analista instala en el suyo) | Sin coordinación ni servidor |
| Trámites en snapshot | decenas–cientos (lista del portal) | ≈ 0.2–0.5 MB en `storage.local` |
| Refresco visible | 1 recarga / 30 s por pestaña activa | ~120/hora mientras el usuario mira el portal |
| Sondeo de fondo | 1 refresco / 2 min por pestaña del portal | ~30/hora |
| Procesamiento | `applySnapshot` O(n) sobre ≤ cientos de registros | < 5 ms |
| Almacenamiento | cuota `storage.local` 10 MB; uso esperado < 1 MB | Holgado |
| Notificaciones por sondeo | hasta `maxAlertsPerPoll` (default 5) + 1 resumen de lote | Evita avalancha al quitar filtros o con picos |
| Memoria/CPU por pestaña | observador solo visible/no pausado, debounce 2 s, escaneo acotado, popup paginado (10/25/50/100 por página) con filtro | Apto para equipos con pocos recursos |

Cuellos de botella reales, en orden: (1) carga del portal por recargas frecuentes, (2) throttling de Chrome a pestañas ocultas (resuelto ordenando el refresco desde la alarma del SW), (3) vida corta del SW (resuelto con estado en storage + outbox).

## Crecimiento dentro del mismo diseño

- **Muchos más trámites**: `applySnapshot` y el snapshot completo se reescriben cada vez; con miles de trámites convendría separar snapshot por estado o usar un índice. No es necesario al volumen actual.
- **Picos de cambios simultáneos**: cubiertos por `maxAlertsPerPoll` + resumen de lote; el excedente no se re-notifica porque queda en `notifiedKey`. El popup pagina con tamaño configurable y filtra en memoria, así que solo crea los nodos DOM de la página visible.
- **Más áreas vigiladas**: la configuración ya soporta múltiples áreas (`areas: string[]`), con migración desde `area` único; añadir más áreas solo amplía el volumen de coincidencias a evaluar.
- **Más frecuencia**: `refreshSeconds` mín 10 y `pollMinutes` mín 0.5 (límite de `chrome.alarms`). Reducir más exigiría `setTimeout` en SW con `offscreen` document y aumenta riesgo de carga/bloqueo del portal; no recomendado.
- **Varios analistas**: cada uno con su extensión; la carga sobre el portal crece linealmente con el número de analistas. Con 5–10 analistas es despreciable.

## Si se necesita difusión al equipo (referencia, no implementado)

```
[ Servicio de sondeo (Azure Function + timer) ]
   ├─ sesión/servicio autorizado del portal (a definir con TI)
   ├─ mismo core.applySnapshot portado a Node (los módulos core/ son puros y reutilizables)
   └─ distribución: Teams webhook / correo / canal
[ Extensión ]  ── opcional: recibe o consulta avisos; o se retira
```

Ventajas: un solo sondeo para todo el equipo. Costos: custodiar credenciales, autorización de TI/dueños del portal, disponibilidad y auditoría. Solo se justifica si el aviso debe llegar a personas que no tienen el portal abierto.

## Qué mantener igual al escalar

- `core/` puro y sin Chrome para poder reutilizarlo en un backend futuro.
- `flushOutbox()` como único punto de emisión de avisos.
- Idempotencia por `alertKey` + outbox.
- Permisos mínimos.
