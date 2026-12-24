import { normalizeKey, parsePortalDate } from '../shared/normalize.js';
import { isMatch, estadoKey } from './matching.js';

function cleanRecord(raw) {
  const id = String(raw?.id ?? '').trim();
  if (!id) return null;
  return {
    id,
    nombre: String(raw?.nombre ?? '').replace(/\s+/g, ' ').trim(),
    area: String(raw?.area ?? '').replace(/\s+/g, ' ').trim(),
    estado: String(raw?.estado ?? '').replace(/\s+/g, ' ').trim(),
    creadoEn: String(raw?.creadoEn ?? '').replace(/\s+/g, ' ').trim(),
    creadoPor: String(raw?.creadoPor ?? '').replace(/\s+/g, ' ').trim(),
    asignadoA: String(raw?.asignadoA ?? '').replace(/\s+/g, ' ').trim(),
    url: String(raw?.url ?? '').trim(),
  };
}

export function applySnapshot({ prev = {}, incoming = [], config, now = Date.now(), baseline = false }) {
  const nowIso = new Date(now).toISOString();
  const prevMap = prev || {};
  const snapshot = {};
  const alerts = [];
  const logEntries = [];

  const byId = new Map();
  for (const raw of incoming) {
    const rec = cleanRecord(raw);
    if (rec) byId.set(rec.id, rec);
  }

  let matchCount = 0;

  for (const [id, rec] of byId) {
    const p = prevMap[id] || null;
    const match = isMatch(rec, config);
    let cycleId;
    if (match) {
      cycleId = !p ? 1 : p.match ? p.cycleId : (p.cycleId || 0) + 1;
    } else {
      cycleId = p ? p.cycleId || 0 : 0;
    }
    const ek = match ? estadoKey(rec.estado) : '';
    const alertKey = match ? `${id}:${ek}:${cycleId}` : '';
    let notifiedKey = p?.notifiedKey || '';
    const next = {
      id,
      nombre: rec.nombre || p?.nombre || '',
      area: rec.area || p?.area || '',
      estado: rec.estado,
      estadoNorm: normalizeKey(rec.estado),
      creadoEn: rec.creadoEn || p?.creadoEn || '',
      creadoEnIso: parsePortalDate(rec.creadoEn) || p?.creadoEnIso || null,
      creadoPor: rec.creadoPor || p?.creadoPor || '',
      asignadoA: rec.asignadoA || p?.asignadoA || '',
      url: rec.url || p?.url || '',
      match,
      estadoKey: ek,
      cycleId,
      notifiedKey,
      firstSeenAt: p?.firstSeenAt || nowIso,
      lastSeenAt: nowIso,
      missingCount: 0,
      present: true,
    };

    if (match) {
      matchCount += 1;
      if (baseline) {
        next.notifiedKey = alertKey;
      } else if (notifiedKey !== alertKey) {
        next.notifiedKey = alertKey;
        const kind = !p ? 'nueva' : p.match ? 'cambio_estado' : 'reingreso';
        alerts.push({
          id,
          nombre: next.nombre,
          area: next.area,
          estado: next.estado,
          creadoEn: next.creadoEn,
          creadoPor: next.creadoPor,
          asignadoA: next.asignadoA,
          url: next.url,
          estadoKey: ek,
          cycleId,
          alertKey,
          fromEstado: p?.estado ?? null,
          kind,
        });
        logEntries.push({ at: nowIso, type: 'alerta', kind, id, from: p?.estado ?? null, to: next.estado, cycleId });
      }
    } else if (p?.match) {
      logEntries.push({ at: nowIso, type: 'salida', id, from: p.estado, to: next.estado, cycleId });
    }

    snapshot[id] = next;
  }

  for (const [id, p] of Object.entries(prevMap)) {
    if (byId.has(id)) continue;
    const missingCount = (p.missingCount || 0) + 1;
    const gone = missingCount >= 2;
    const next = { ...p, lastSeenAt: p.lastSeenAt, missingCount };
    if (gone && p.present !== false) {
      next.present = false;
      next.match = false;
      next.estadoKey = '';
      next.notifiedKey = '';
      logEntries.push({ at: nowIso, type: 'ausente', id, from: p.estado, to: null, cycleId: p.cycleId || 0 });
    }
    snapshot[id] = next;
  }

  let baselineSummary = null;
  if (baseline) {
    if (matchCount > 0) {
      baselineSummary = { count: matchCount };
      logEntries.push({ at: nowIso, type: 'linea_base', count: matchCount });
    }
  }

  return { snapshot, alerts, logEntries, baselineSummary };
}

export function visibleAlerts(snapshot) {
  return Object.values(snapshot || {})
    .filter((r) => r.match && r.present !== false)
    .sort((a, b) => {
      const ta = a.creadoEnIso ? Date.parse(a.creadoEnIso) : 0;
      const tb = b.creadoEnIso ? Date.parse(b.creadoEnIso) : 0;
      if (ta !== tb) return tb - ta;
      return String(a.id).localeCompare(String(b.id));
    });
}
