import test from 'node:test';
import assert from 'node:assert/strict';
import { applySnapshot, visibleAlerts } from '../src/core/state-machine.js';
import { config as defaultConfig, makeRecord } from './helpers.mjs';

const T0 = Date.parse('2026-12-23T10:00:00-06:00');

function run(prev, incoming, opts = {}) {
  return applySnapshot({ prev, incoming, config: opts.config || defaultConfig, now: opts.now ?? T0, baseline: opts.baseline ?? false });
}

test('línea base: marca coincidencias sin disparar alertas y devuelve resumen', () => {
  const incoming = [
    makeRecord(),
    makeRecord({ id: '9000000002', nombre: 'Solicitud demo larga...', estado: 'En análisis' }),
    makeRecord({ id: '9000000003', nombre: 'Solicitud demo de otra área', area: 'GTR', estado: 'Rechazado' }),
    makeRecord({ id: '9000000004', nombre: 'Campaña demo', estado: 'Abierto y asignado', creadoEn: '2026-12-22 09:31:07' }),
  ];
  const r = run({}, incoming, { baseline: true });
  assert.equal(r.alerts.length, 0);
  assert.deepEqual(r.baselineSummary, { count: 2 });
  assert.equal(r.snapshot['9000000001'].match, true);
  assert.equal(r.snapshot['9000000001'].cycleId, 1);
  assert.equal(r.snapshot['9000000001'].notifiedKey, '9000000001:asignado:1');
  assert.equal(r.snapshot['9000000002'].match, false);
  assert.equal(r.snapshot['9000000003'].match, false);
  assert.equal(r.snapshot['9000000004'].notifiedKey, '9000000004:abierto-y-asignado:1');
  assert.equal(visibleAlerts(r.snapshot).length, 2);
});

test('sondeos repetidos no re-notifican', () => {
  const incoming = [makeRecord(), makeRecord({ id: '9000000004', estado: 'Abierto y asignado' })];
  const first = run({}, incoming, { baseline: true });
  for (let i = 1; i <= 5; i++) {
    const r = run(first.snapshot, incoming, { now: T0 + i * 120000 });
    assert.equal(r.alerts.length, 0, `poll ${i}`);
  }
});

test('solicitud nueva en estado vigilado alerta una sola vez con los campos de la tabla', () => {
  const prev = run({}, [makeRecord()], { baseline: true }).snapshot;
  const created = makeRecord({ id: '9000000005', nombre: 'Solicitud demo nueva', estado: 'Abierto', creadoEn: '2026-12-23 09:59:00', asignadoA: 'PERSONA DEMO 3', creadoPor: 'PERSONA DEMO 1' });
  const r1 = run(prev, [makeRecord(), created]);
  assert.equal(r1.alerts.length, 1);
  const a = r1.alerts[0];
  assert.equal(a.id, '9000000005');
  assert.equal(a.nombre, 'Solicitud demo nueva');
  assert.equal(a.area, 'WFM GM');
  assert.equal(a.creadoEn, '2026-12-23 09:59:00');
  assert.equal(a.asignadoA, 'PERSONA DEMO 3');
  assert.equal(a.creadoPor, 'PERSONA DEMO 1');
  assert.equal(r1.snapshot['9000000005'].asignadoA, 'PERSONA DEMO 3');
  assert.equal(r1.snapshot['9000000005'].creadoPor, 'PERSONA DEMO 1');
  assert.equal(a.estado, 'Abierto');
  assert.equal(a.kind, 'nueva');
  assert.equal(a.cycleId, 1);
  assert.equal(a.alertKey, '9000000005:abierto:1');
  assert.equal(a.url, 'https://portaldesolicitudes.utel.edu.mx/requests/9000000005');
  const r2 = run(r1.snapshot, [makeRecord(), created], { now: T0 + 120000 });
  assert.equal(r2.alerts.length, 0);
});

test('cambio de estado vigilado a otro vigilado alerta de nuevo', () => {
  const base = [makeRecord({ id: '9000000002', estado: 'Abierto', nombre: 'X' })];
  const first = run({}, base, { baseline: false });
  assert.equal(first.alerts.length, 1);
  const next = run(first.snapshot, [makeRecord({ id: '9000000002', estado: 'Asignado', nombre: 'X' })], { now: T0 + 120000 });
  assert.equal(next.alerts.length, 1);
  assert.equal(next.alerts[0].kind, 'cambio_estado');
  assert.equal(next.alerts[0].fromEstado, 'Abierto');
  assert.equal(next.alerts[0].estado, 'Asignado');
  assert.equal(next.alerts[0].alertKey, '9000000002:asignado:1');
});

test('salir del estado vigilado y volver incrementa cycleId y re-alerta', () => {
  const first = run({}, [makeRecord({ id: 'A1', estado: 'Abierto' })], { baseline: false });
  assert.equal(first.alerts.length, 1);
  const out = run(first.snapshot, [makeRecord({ id: 'A1', estado: 'Resuelto' })], { now: T0 + 120000 });
  assert.equal(out.alerts.length, 0);
  assert.equal(out.logEntries[0].type, 'salida');
  const back = run(out.snapshot, [makeRecord({ id: 'A1', estado: 'Abierto' })], { now: T0 + 240000 });
  assert.equal(back.alerts.length, 1);
  assert.equal(back.alerts[0].kind, 'reingreso');
  assert.equal(back.alerts[0].cycleId, 2);
  assert.equal(back.alerts[0].alertKey, 'A1:abierto:2');
});

test('trámite ausente: requiere 2 sondeos y al volver alerta como reingreso', () => {
  const base = run({}, [makeRecord({ id: 'A2', estado: 'Asignado' })], { baseline: true });
  const other = makeRecord({ id: 'A3', estado: 'En análisis' });
  const miss1 = run(base.snapshot, [other], { now: T0 + 120000 });
  assert.equal(miss1.snapshot.A2.missingCount, 1);
  assert.equal(miss1.snapshot.A2.match, true);
  assert.equal(miss1.alerts.length, 0);
  const miss2 = run(miss1.snapshot, [other], { now: T0 + 240000 });
  assert.equal(miss2.snapshot.A2.present, false);
  assert.equal(miss2.snapshot.A2.match, false);
  assert.equal(miss2.logEntries[0].type, 'ausente');
  assert.equal(visibleAlerts(miss2.snapshot).length, 0);
  const back = run(miss2.snapshot, [other, makeRecord({ id: 'A2', estado: 'Asignado' })], { now: T0 + 360000 });
  assert.equal(back.alerts.length, 1);
  assert.equal(back.alerts[0].kind, 'reingreso');
  assert.equal(back.alerts[0].cycleId, 2);
  assert.equal(back.snapshot.A2.present, true);
});

test('no alerta para otras áreas ni estados no vigilados', () => {
  const r = run({}, [
    makeRecord({ id: 'G1', area: 'GTR', estado: 'Abierto' }),
    makeRecord({ id: 'G2', area: 'WFM GM', estado: 'En análisis' }),
    makeRecord({ id: 'G3', area: 'WFM GM', estado: 'Por asignar' }),
  ]);
  assert.equal(r.alerts.length, 0);
  assert.equal(r.baselineSummary, null);
});

test('varias solicitudes nuevas a la vez generan una alerta cada una', () => {
  const prev = run({}, [makeRecord()], { baseline: true }).snapshot;
  const r = run(prev, [
    makeRecord(),
    makeRecord({ id: 'B1', estado: 'Abierto', creadoEn: '2026-12-23 10:01:00' }),
    makeRecord({ id: 'B2', estado: 'Abierto y en atención', creadoEn: '2026-12-23 10:02:00' }),
  ]);
  assert.deepEqual(r.alerts.map((a) => a.id).sort(), ['B1', 'B2']);
});

test('los campos se refrescan aunque no haya alerta', () => {
  const base = run({}, [makeRecord({ id: 'C1', nombre: 'Nombre viejo', estado: 'En análisis' })], { baseline: true });
  const r = run(base.snapshot, [makeRecord({ id: 'C1', nombre: 'Nombre nuevo', estado: 'En análisis' })], { now: T0 + 120000 });
  assert.equal(r.snapshot.C1.nombre, 'Nombre nuevo');
  assert.equal(r.alerts.length, 0);
});
