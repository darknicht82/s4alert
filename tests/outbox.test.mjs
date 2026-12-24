import test from 'node:test';
import assert from 'node:assert/strict';
import { notificationIdFor, buildOutboxEntry, buildSummaryEntry, buildSessionEntry, splitAlertsForNotifications, buildBatchDigestEntry } from '../src/core/outbox.js';
import { pruneSnapshot, pruneLog } from '../src/core/retention.js';
import { normalizeConfig } from '../src/shared/config.js';
import { config, makeRecord } from './helpers.mjs';

const T0 = Date.parse('2026-12-23T10:00:00-06:00');
const NOW = new Date(T0).toISOString();

test('notificationId es determinista por trámite, estado y ciclo', () => {
  const a = { alertKey: '9000000001:asignado:1' };
  assert.equal(notificationIdFor(a), 's4n:9000000001:asignado:1');
  assert.equal(notificationIdFor(a), notificationIdFor({ ...a }));
  assert.notEqual(notificationIdFor(a), notificationIdFor({ alertKey: '9000000001:asignado:2' }));
});

test('entrada de outbox contiene id, nombre, área, fecha de creación y estado', () => {
  const alert = {
    id: '9000000001',
    nombre: 'Solicitud demo',
    area: 'WFM GM',
    estado: 'Asignado',
    creadoEn: '2026-12-21 19:31:35',
    url: 'https://portaldesolicitudes.utel.edu.mx/requests/9000000001',
    alertKey: '9000000001:asignado:1',
  };
  const e = buildOutboxEntry(alert, config, NOW);
  assert.equal(e.notificationId, 's4n:9000000001:asignado:1');
  assert.equal(e.requestId, '9000000001');
  assert.equal(e.estado, 'Asignado');
  assert.equal(e.title, 'S4Alert · Asignado');
  assert.equal(e.message, '#9000000001 · Solicitud demo\nWFM GM · 2026-12-21 19:31:35');
  assert.equal(e.contextMessage, 'Asignado');
  assert.equal(e.url, alert.url);
  assert.equal(e.silent, false);
  assert.equal(e.createdAt, NOW);
});

test('nombre largo se trunca solo en la notificación', () => {
  const alert = {
    id: '9000000002',
    nombre: 'SOLICITUD DEMO MUY LARGA PARA PROBAR EL CORTE DE TEXTO EN NOTIFICACIONES DE CHROME',
    area: 'WFM GM',
    estado: 'Abierto',
    creadoEn: '2026-12-22 12:43:00',
    url: 'https://portaldesolicitudes.utel.edu.mx/requests/9000000002',
    alertKey: '9000000002:abierto:1',
  };
  const e = buildOutboxEntry(alert, config, NOW);
  const firstLine = e.message.split('\n')[0];
  assert.ok(firstLine.endsWith('…'));
  assert.ok(firstLine.length <= '#9000000002 · '.length + 60);
  assert.equal(buildOutboxEntry(alert, { ...config, sound: false }, NOW).silent, true);
});

test('la entrada usa la URL del portal del registro o la construye por id', () => {
  const alert = { id: '42', nombre: 'N', area: 'WFM GM', estado: 'Abierto', creadoEn: '2026-01-01 00:00:00', alertKey: '42:abierto:1' };
  assert.equal(buildOutboxEntry(alert, config, NOW).url, 'https://portaldesolicitudes.utel.edu.mx/requests/42');
});

test('la entrada incluye asignado a cuando el portal lo muestra', () => {
  const alert = {
    id: '9000000006',
    nombre: 'Solicitud demo',
    area: 'WFM GM',
    estado: 'Asignado',
    creadoEn: '2026-12-23 09:00:00',
    asignadoA: 'PERSONA DEMO 2',
    alertKey: '9000000006:asignado:1',
  };
  const e = buildOutboxEntry(alert, config, NOW);
  assert.equal(e.message, '#9000000006 · Solicitud demo\nWFM GM · 2026-12-23 09:00:00\nAsignado a: PERSONA DEMO 2');
});

test('aviso masivo: divide directos y genera un solo resumen para el excedente', () => {
  const alerts = Array.from({ length: 7 }, (_, i) => ({ id: String(i), estado: i < 5 ? 'Abierto' : 'Asignado' }));
  const { direct, overflow } = splitAlertsForNotifications(alerts, 5);
  assert.equal(direct.length, 5);
  assert.equal(overflow.length, 2);
  const digest = buildBatchDigestEntry(overflow, config, NOW);
  assert.equal(digest.kind, 'digest');
  assert.equal(digest.count, 2);
  assert.deepEqual(digest.requestIds, ['5', '6']);
  assert.equal(digest.lastRequestId, '6');
  assert.equal(digest.lastEstado, 'Asignado');
  assert.equal(digest.notificationId, 's4n:lote:20261223160000');
  assert.match(digest.title, /2 aviso/);
  assert.match(digest.message, /2 Asignado/);
  assert.equal(buildBatchDigestEntry([], config, NOW).message.includes('Se omitieron 0'), true);
});

test('resumen de línea base y aviso de sesión', () => {
  const s = buildSummaryEntry({ count: 3 }, config, NOW);
  assert.equal(s.kind, 'summary');
  assert.match(s.message, /3 solicitud/);
  const sess = buildSessionEntry(NOW);
  assert.equal(sess.kind, 'session');
  assert.match(sess.title, /sesión expirada/);
});

test('poda snapshot: conserva coincidencias y recientes, elimina ausentes viejos', () => {
  const old = new Date(T0 - 20 * 86400000).toISOString();
  const snapshot = {
    keepMatch: { match: true, lastSeenAt: old, present: true },
    dropOld: { match: false, lastSeenAt: old, present: true },
    keepRecent: { match: false, lastSeenAt: new Date(T0 - 86400000).toISOString(), present: true },
  };
  const out = pruneSnapshot(snapshot, T0);
  assert.deepEqual(Object.keys(out).sort(), ['keepMatch', 'keepRecent']);
});

test('poda log: límite de entradas y antigüedad', () => {
  const entries = [];
  for (let i = 0; i < 10; i++) entries.push({ at: new Date(T0 - i * 1000).toISOString(), type: 'alerta', id: String(i) });
  entries.push({ at: new Date(T0 - 40 * 86400000).toISOString(), type: 'alerta', id: 'viejo' });
  const out = pruneLog(entries, T0, { maxEntries: 4, maxAgeDays: 30 });
  assert.equal(out.length, 4);
  assert.ok(out.every((e) => e.id !== 'viejo'));
  assert.deepEqual(out.map((e) => e.id), ['6', '7', '8', '9']);
});

test('config: valores por defecto, saneo y límites', () => {
  const c = normalizeConfig({});
  assert.deepEqual(c.watchedStates, ['Abierto', 'Asignado', 'Abierto y asignado', 'Abierto y en atención']);
  assert.deepEqual(c.areas, ['WFM GM']);
  assert.deepEqual(c.assignees, []);
  assert.equal(c.fields.creadoPor, false);
  assert.equal(c.fields.asignadoA, true);
  assert.equal(c.refreshSeconds, 30);
  assert.equal(c.pollMinutes, 2);
  assert.equal(c.maxAlertsPerPoll, 5);
  assert.equal(normalizeConfig({ maxAlertsPerPoll: 999 }).maxAlertsPerPoll, 50);
  assert.equal(normalizeConfig({ maxAlertsPerPoll: 0 }).maxAlertsPerPoll, 1);
  assert.equal(normalizeConfig({ maxAlertsPerPoll: 'x' }).maxAlertsPerPoll, 5);
  assert.equal(normalizeConfig({}, { ...c, schemaVersion: 1, maxAlertsPerPoll: undefined }).schemaVersion, 5);
  const c2 = normalizeConfig({ refreshSeconds: 2, pollMinutes: 999, watchedStates: 'Abierto\n\nAbierto\nAsignado', area: '  WFM   GM ' });
  assert.equal(c2.refreshSeconds, 10);
  assert.equal(c2.pollMinutes, 60);
  assert.deepEqual(c2.watchedStates, ['Abierto', 'Asignado']);
  assert.deepEqual(c2.areas, ['WFM GM']);
  const c3 = normalizeConfig({ watchedStates: [] });
  assert.equal(c3.watchedStates.length, 4);
  const c4 = normalizeConfig({ areas: ['WFM GM', 'gtr', ' GTR '], assignees: ['Demo', '', 'Demo', 'Otra'], fields: { creadoPor: true, area: false } });
  assert.deepEqual(c4.areas, ['WFM GM', 'gtr']);
  assert.deepEqual(c4.assignees, ['Demo', 'Otra']);
  assert.equal(c4.fields.creadoPor, true);
  assert.equal(c4.fields.area, false);
  assert.equal(c4.fields.nombre, true);
});

test('campos configurables del aviso y contexto de múltiples áreas', () => {
  const alert = {
    id: '9000000006',
    nombre: 'Solicitud demo',
    area: 'WFM GM',
    estado: 'Asignado',
    creadoEn: '2026-12-23 09:00:00',
    asignadoA: 'PERSONA DEMO 2',
    creadoPor: 'PERSONA DEMO 1',
    alertKey: '9000000006:asignado:1',
  };
  const full = buildOutboxEntry(alert, normalizeConfig({ areas: ['WFM GM', 'GTR'], fields: { creadoPor: true } }), NOW);
  assert.match(full.message, /Creado por: PERSONA DEMO 1/);
  assert.match(full.message, /Asignado a: PERSONA DEMO 2/);
  const minimal = buildOutboxEntry(alert, normalizeConfig({ fields: { nombre: false, area: false, creadoEn: false, asignadoA: false } }), NOW);
  assert.equal(minimal.message, '#9000000006');
  const digest = buildBatchDigestEntry([alert], normalizeConfig({ areas: ['WFM GM', 'GTR'] }), NOW);
  assert.equal(digest.contextMessage, 'WFM GM, GTR');
});
