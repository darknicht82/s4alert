import { truncate } from '../shared/normalize.js';
import { buildRequestUrl, portalHomeUrl } from '../shared/url.js';
import { areasLabel } from '../shared/config.js';

export function notificationIdFor(alert) {
  return `s4n:${alert.alertKey}`;
}

export function buildOutboxEntry(alert, config = {}, nowIso = new Date().toISOString()) {
  const f = { nombre: true, area: true, creadoEn: true, asignadoA: true, creadoPor: false, ...(config.fields || {}) };
  const lines = [];
  if (f.nombre) lines.push(`#${alert.id} · ${truncate(alert.nombre || '(sin nombre)', 60)}`);
  else lines.push(`#${alert.id}`);
  if (f.area && f.creadoEn) lines.push(`${alert.area} · ${alert.creadoEn || 'sin fecha'}`);
  else if (f.area) lines.push(alert.area);
  else if (f.creadoEn) lines.push(alert.creadoEn || 'sin fecha');
  if (f.creadoPor && alert.creadoPor) lines.push(`Creado por: ${truncate(alert.creadoPor, 40)}`);
  if (f.asignadoA && alert.asignadoA) lines.push(`Asignado a: ${truncate(alert.asignadoA, 40)}`);
  return {
    notificationId: notificationIdFor(alert),
    kind: 'request',
    requestId: alert.id,
    estado: alert.estado,
    url: alert.url || buildRequestUrl(alert.id),
    title: `S4Alert · ${alert.estado}`,
    message: lines.join('\n'),
    contextMessage: alert.estado,
    createdAt: nowIso,
    silent: config.sound === false,
  };
}

export function splitAlertsForNotifications(alerts = [], maxPerPoll = 5) {
  const limit = Math.max(1, Number(maxPerPoll) || 5);
  return {
    direct: alerts.slice(0, limit),
    overflow: alerts.slice(limit),
  };
}

export function buildBatchDigestEntry(alerts = [], config = {}, nowIso = new Date().toISOString()) {
  const total = alerts.length;
  const byState = new Map();
  for (const a of alerts) {
    const key = a.estado || 'Sin estado';
    byState.set(key, (byState.get(key) || 0) + 1);
  }
  const detail = Array.from(byState.entries())
    .slice(0, 5)
    .map(([estado, count]) => `${count} ${estado}`)
    .join(' · ');
  const compact = nowIso.replace(/[-:.TZ]/g, '').slice(0, 14);
  return {
    notificationId: `s4n:lote:${compact}`,
    kind: 'digest',
    count: total,
    requestIds: alerts.map((a) => a.id),
    lastRequestId: alerts[total - 1]?.id || '',
    lastEstado: alerts[total - 1]?.estado || '',
    url: portalHomeUrl(),
    title: `S4Alert · ${total} aviso(s) más`,
    message: `Se omitieron ${total} avisos para evitar saturación${detail ? `: ${detail}` : ''}. Abre S4Alert para ver la lista.`,
    contextMessage: areasLabel(config),
    createdAt: nowIso,
    silent: config.sound === false,
  };
}

export function buildSummaryEntry(summary, config = {}, nowIso = new Date().toISOString()) {
  return {
    notificationId: `s4n:resumen:${nowIso.slice(0, 10)}`,
    kind: 'summary',
    url: portalHomeUrl(),
    title: 'S4Alert · línea base',
    message: `${summary.count} solicitud(es) de ${areasLabel(config)} ya están en estados vigilados.`,
    contextMessage: (config.watchedStates || []).join(', '),
    createdAt: nowIso,
    silent: config.sound === false,
  };
}

export function buildSessionEntry(nowIso = new Date().toISOString()) {
  return {
    notificationId: 's4n:sesion-expirada',
    kind: 'session',
    url: portalHomeUrl(),
    title: 'S4Alert · sesión expirada',
    message: 'Tu sesión del portal de solicitudes expiró o no se ha iniciado. Inicia sesión para recibir avisos.',
    contextMessage: 'WFM GM',
    createdAt: nowIso,
    silent: false,
  };
}
