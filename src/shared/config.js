import { normalizeKey } from './normalize.js';

export const STORAGE = {
  config: 's4n:config',
  snapshot: 's4n:snapshot',
  outbox: 's4n:outbox',
  log: 's4n:log',
  health: 's4n:health',
  ui: 's4n:ui',
};

export const SESSION = {
  lease: 's4n:lease',
  token: 's4n:token',
};

export const SCHEMA_VERSION = 5;
export const UNASSIGNED_LABEL = '(Sin asignar)';

export const DEFAULT_CONFIG = Object.freeze({
  schemaVersion: SCHEMA_VERSION,
  watchedStates: ['Abierto', 'Asignado', 'Abierto y asignado', 'Abierto y en atención'],
  areas: ['WFM GM'],
  assignees: [],
  fields: Object.freeze({
    nombre: true,
    area: true,
    creadoEn: true,
    asignadoA: true,
    creadoPor: false,
  }),
  refreshSeconds: 30,
  pollMinutes: 2,
  maxAlertsPerPoll: 5,
  notifications: true,
  sound: true,
  autoRefresh: true,
  backgroundRefresh: true,
  paused: false,
});

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function cleanList(list) {
  const source = Array.isArray(list) ? list : String(list ?? '').split(/\r?\n/);
  const seen = new Set();
  const out = [];
  for (const item of source) {
    const s = String(item ?? '').replace(/\s+/g, ' ').trim();
    if (!s) continue;
    const key = normalizeKey(s);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

function pickList(patch, base, key, legacyKey) {
  if (patch[key] !== undefined) return patch[key];
  if (legacyKey && patch[legacyKey] !== undefined) return [patch[legacyKey]];
  if (base[key] !== undefined) return base[key];
  if (legacyKey && base[legacyKey] !== undefined) return [base[legacyKey]];
  return DEFAULT_CONFIG[key];
}

export function normalizeConfig(patch = {}, base = DEFAULT_CONFIG) {
  const merged = { ...DEFAULT_CONFIG, ...base, ...patch };
  const watchedStates = cleanList(merged.watchedStates);
  const areas = cleanList(pickList(patch, base, 'areas', 'area'));
  const assignees = cleanList(pickList(patch, base, 'assignees'));
  const fields = {
    nombre: (patch.fields?.nombre ?? base.fields?.nombre ?? DEFAULT_CONFIG.fields.nombre) !== false,
    area: (patch.fields?.area ?? base.fields?.area ?? DEFAULT_CONFIG.fields.area) !== false,
    creadoEn: (patch.fields?.creadoEn ?? base.fields?.creadoEn ?? DEFAULT_CONFIG.fields.creadoEn) !== false,
    asignadoA: (patch.fields?.asignadoA ?? base.fields?.asignadoA ?? DEFAULT_CONFIG.fields.asignadoA) !== false,
    creadoPor: Boolean(patch.fields?.creadoPor ?? base.fields?.creadoPor ?? DEFAULT_CONFIG.fields.creadoPor),
  };
  return {
    schemaVersion: SCHEMA_VERSION,
    watchedStates: watchedStates.length ? watchedStates : [...DEFAULT_CONFIG.watchedStates],
    areas: areas.length ? areas : [...DEFAULT_CONFIG.areas],
    assignees,
    fields,
    refreshSeconds: Math.round(clampNumber(merged.refreshSeconds, 10, 600, DEFAULT_CONFIG.refreshSeconds)),
    pollMinutes: clampNumber(merged.pollMinutes, 0.5, 60, DEFAULT_CONFIG.pollMinutes),
    maxAlertsPerPoll: Math.round(clampNumber(merged.maxAlertsPerPoll, 1, 50, DEFAULT_CONFIG.maxAlertsPerPoll)),
    notifications: Boolean(merged.notifications),
    sound: Boolean(merged.sound),
    autoRefresh: Boolean(merged.autoRefresh),
    backgroundRefresh: Boolean(merged.backgroundRefresh),
    paused: Boolean(merged.paused),
  };
}

export function areasLabel(config = {}) {
  const list = Array.isArray(config.areas) && config.areas.length ? config.areas : config.area ? [config.area] : [...DEFAULT_CONFIG.areas];
  return list.join(', ');
}
