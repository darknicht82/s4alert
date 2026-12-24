import { normalizeKey, parsePortalDate, truncate } from '../src/shared/normalize.js';
import { isTargetArea, isWatchedState, isTargetAssignee, isMatch, estadoKey } from '../src/core/matching.js';
import { normalizeConfig, DEFAULT_CONFIG } from '../src/shared/config.js';

const config = normalizeConfig({});

// Datos ficticios de demostración: no contienen información real del portal.
export function makeRecord(overrides = {}) {
  const id = overrides.id ?? '9000000001';
  return {
    id,
    nombre: 'Solicitud demo',
    area: 'WFM GM',
    estado: 'Asignado',
    creadoEn: '2026-12-21 19:31:35',
    url: `https://portaldesolicitudes.utel.edu.mx/requests/${id}`,
    ...overrides,
  };
}

export { config, DEFAULT_CONFIG, normalizeConfig, normalizeKey, parsePortalDate, truncate, isTargetArea, isWatchedState, isTargetAssignee, isMatch, estadoKey };
