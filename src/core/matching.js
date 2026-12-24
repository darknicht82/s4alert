import { normalizeKey } from '../shared/normalize.js';

const UNASSIGNED_KEYS = new Set(['sin asignar', 'sin asignar a']);

function isUnassignedValue(value) {
  const key = normalizeKey(String(value ?? '').replace(/^\(|\)$/g, ''));
  return !key || UNASSIGNED_KEYS.has(key);
}

export function isWatchedState(estado, config) {
  const key = normalizeKey(estado);
  return (config.watchedStates || []).some((s) => normalizeKey(s) === key);
}

export function isTargetArea(area, config) {
  const list = Array.isArray(config.areas) ? config.areas : config.area ? [config.area] : [];
  const key = normalizeKey(area);
  return list.some((a) => normalizeKey(a) === key);
}

export function isTargetAssignee(asignadoA, config) {
  const list = config.assignees || [];
  if (!list.length) return true;
  const key = normalizeKey(asignadoA);
  return list.some((a) => {
    if (isUnassignedValue(a)) return !key;
    return normalizeKey(a) === key;
  });
}

export function isMatch(record, config) {
  if (!record) return false;
  return isTargetArea(record.area, config) && isWatchedState(record.estado, config) && isTargetAssignee(record.asignadoA, config);
}

export function estadoKey(estado) {
  return normalizeKey(estado).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
