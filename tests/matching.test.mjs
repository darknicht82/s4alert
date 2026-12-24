import test from 'node:test';
import assert from 'node:assert/strict';
import { config, DEFAULT_CONFIG, normalizeConfig, normalizeKey, parsePortalDate, truncate, isTargetArea, isWatchedState, isTargetAssignee, isMatch, estadoKey } from './helpers.mjs';

test('normaliza acentos, mayúsculas, espacios y punto final', () => {
  assert.equal(normalizeKey('  En   ANÁLISIS. '), 'en analisis');
  assert.equal(normalizeKey('Derivado a otra área.'), normalizeKey('Derivado a otra área'));
  assert.equal(normalizeKey('ABIERTO'), normalizeKey('abierto'));
});

test('estados vigilados por defecto incluyen Abierto, Asignado y variantes', () => {
  for (const s of ['Abierto', 'Asignado', 'Abierto y asignado', 'Abierto y en atención']) {
    assert.equal(isWatchedState(s, config), true, s);
  }
  assert.equal(isWatchedState('ABIERTO Y ASIGNADO', config), true);
  assert.equal(isWatchedState('Abierto y asignado.', config), true);
  assert.equal(isWatchedState('En análisis', config), false);
  assert.equal(isWatchedState('Por asignar', config), false);
  assert.equal(isWatchedState('Escalado', config), false);
});

test('área se compara normalizada y acepta múltiples áreas', () => {
  assert.equal(isTargetArea('WFM GM', config), true);
  assert.equal(isTargetArea(' wfm  gm ', config), true);
  assert.equal(isTargetArea('GTR', config), false);
  assert.equal(isTargetArea('WFM GMX', config), false);
  const multi = normalizeConfig({ areas: ['WFM GM', 'GTR'] });
  assert.equal(isTargetArea('GTR', multi), true);
  assert.equal(isTargetArea('Otra', multi), false);
});

test('filtro por asignado a: vacío = cualquiera, nombres y Sin asignar', () => {
  assert.equal(isTargetAssignee('DEMO', config), true);
  assert.equal(isTargetAssignee('', config), true);
  const onlyDemo = normalizeConfig({ assignees: ['Demo Pérez'] });
  assert.equal(isTargetAssignee('DEMO PEREZ', onlyDemo), true);
  assert.equal(isTargetAssignee('Otra', onlyDemo), false);
  assert.equal(isTargetAssignee('', onlyDemo), false);
  const unassigned = normalizeConfig({ assignees: ['(Sin asignar)'] });
  assert.equal(isTargetAssignee('', unassigned), true);
  assert.equal(isTargetAssignee('DEMO', unassigned), false);
});

test('match exige área, estado y filtro de asignado', () => {
  assert.equal(isMatch({ area: 'WFM GM', estado: 'Asignado' }, config), true);
  assert.equal(isMatch({ area: 'GTR', estado: 'Rechazado' }, config), false);
  assert.equal(isMatch({ area: 'GTR', estado: 'Asignado' }, config), false);
  assert.equal(isMatch({ area: 'WFM GM', estado: 'En análisis' }, config), false);
  const filtered = normalizeConfig({ assignees: ['DEMO'] });
  assert.equal(isMatch({ area: 'WFM GM', estado: 'Asignado', asignadoA: 'Demo' }, filtered), true);
  assert.equal(isMatch({ area: 'WFM GM', estado: 'Asignado', asignadoA: 'OTRA' }, filtered), false);
});

test('estadoKey genera un slug estable', () => {
  assert.equal(estadoKey('Abierto y en atención'), 'abierto-y-en-atencion');
  assert.equal(estadoKey('Abierto y asignado'), 'abierto-y-asignado');
});

test('parsePortalDate interpreta la fecha del portal como hora local', () => {
  const iso = parsePortalDate('2026-01-15 09:30:00');
  const d = new Date(iso);
  assert.equal(d.getFullYear(), 2026);
  assert.equal(d.getMonth(), 0);
  assert.equal(d.getDate(), 15);
  assert.equal(d.getHours(), 9);
  assert.equal(d.getMinutes(), 30);
  assert.equal(parsePortalDate('no-es-fecha'), null);
});

test('truncate corta con elipsis', () => {
  assert.equal(truncate('NOMBRE DEMO MUY LARGO PARA PROBAR', 10), 'NOMBRE DE…');
  assert.equal(truncate('corto', 10), 'corto');
});

test('config normaliza y respeta límites', () => {
  const c = DEFAULT_CONFIG;
  assert.deepEqual(c.watchedStates.length, 4);
  const n = normalizeKey(' X ');
  assert.equal(n, 'x');
});
