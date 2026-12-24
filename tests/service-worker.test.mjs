import test from 'node:test';
import assert from 'node:assert/strict';

// Stub mínimo de las APIs de Chrome para ejercitar el service worker en Node.
// Los registros son datos ficticios de demostración; no contienen datos reales del portal.
const store = new Map();
const sessionStore = new Map();
const listeners = { localChanged: [], message: [], alarm: [], notifClick: [], notifButton: [] };
const calls = { notifications: [], badge: [], tabsSent: [], tabsCreated: [], tabsUpdated: [] };
let tabsOpen = [];

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

function pick(keys) {
  const out = {};
  const list = Array.isArray(keys) ? keys : [keys];
  for (const k of list) if (store.has(k)) out[k] = clone(store.get(k));
  return out;
}

function makeArea(map, isLocal) {
  return {
    async get(keys) {
      if (keys == null) return Object.fromEntries([...map].map(([k, v]) => [k, clone(v)]));
      const out = {};
      const list = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys || {});
      for (const k of list) if (map.has(k)) out[k] = clone(map.get(k));
      return out;
    },
    async set(obj) {
      const changes = {};
      for (const [k, v] of Object.entries(obj)) {
        changes[k] = { oldValue: map.get(k), newValue: clone(v) };
        map.set(k, clone(v));
      }
      if (isLocal) for (const fn of listeners.localChanged) fn(changes, 'local');
    },
  };
}

globalThis.chrome = {
  storage: {
    local: makeArea(store, true),
    session: makeArea(sessionStore, false),
    onChanged: { addListener: (fn) => listeners.localChanged.push(fn) },
  },
  runtime: {
    id: 'tests4noti',
    getURL: (p) => `chrome-extension://tests4noti/${p}`,
    onInstalled: { addListener: () => {} },
    onStartup: { addListener: () => {} },
    onMessage: { addListener: (fn) => listeners.message.push(fn) },
  },
  alarms: {
    async get() {
      return { name: 's4n:poll', periodInMinutes: 2 };
    },
    async clear() {},
    async create() {},
    onAlarm: { addListener: (fn) => listeners.alarm.push(fn) },
  },
  action: {
    async setBadgeText(o) {
      calls.badge.push({ text: o.text });
    },
    async setBadgeBackgroundColor() {},
    async setTitle() {},
  },
  notifications: {
    async create(id, opts) {
      calls.notifications.push({ id, ...opts });
      return id;
    },
    onClicked: { addListener: (fn) => listeners.notifClick.push(fn) },
    onButtonClicked: { addListener: (fn) => listeners.notifButton.push(fn) },
  },
  tabs: {
    async query() {
      return tabsOpen;
    },
    async sendMessage(id, msg) {
      calls.tabsSent.push({ id, msg });
      if (msg.type === 'S4N_PING') return { ok: true, page: 'requests' };
      return undefined;
    },
    async update(id, o) {
      calls.tabsUpdated.push({ id, ...o });
    },
    async reload() {},
    async create(o) {
      calls.tabsCreated.push(o);
      return { id: 99 };
    },
  },
  scripting: {
    async executeScript() {
      calls.injected = (calls.injected || 0) + 1;
    },
  },
  windows: { async update() {} },
};

await import('../src/background/service-worker.js');

const PORTAL = 'https://portaldesolicitudes.utel.edu.mx/requests';
const POPUP = 'chrome-extension://tests4noti/src/popup/popup.html';

function send(message, sender) {
  return new Promise((resolve) => {
    for (const fn of listeners.message) {
      const handled = fn(message, sender, resolve);
      if (handled === true) return;
    }
    resolve(undefined);
  });
}

const snap = (records, meta = {}) => send({ type: 'S4N_SNAPSHOT', records, meta: { tableFound: true, ...meta } }, { tab: { url: PORTAL } });
const popup = (msg) => send(msg, { url: POPUP });

const base = [
  { id: '9000000001', nombre: 'Solicitud demo', area: 'WFM GM', estado: 'Asignado', creadoEn: '2026-12-21 19:31:35', url: 'https://portaldesolicitudes.utel.edu.mx/requests/9000000001' },
  { id: '9000000002', nombre: 'SOLICITUD DEMO LARGA...', area: 'WFM GM', estado: 'En análisis', creadoEn: '2026-12-22 12:43:00', url: 'https://portaldesolicitudes.utel.edu.mx/requests/9000000002' },
  { id: '9000000003', nombre: 'Solicitud demo de otra área', area: 'GTR', estado: 'Rechazado', creadoEn: '2026-12-21 15:16:03', url: 'https://portaldesolicitudes.utel.edu.mx/requests/9000000003' },
  { id: '9000000004', nombre: 'Campaña demo', area: 'WFM GM', estado: 'Abierto y asignado', creadoEn: '2026-12-22 09:31:07', url: 'https://portaldesolicitudes.utel.edu.mx/requests/9000000004' },
];

test('service worker: línea base, alerta única, badge y popup', async () => {
  await snap(base);
  assert.equal(calls.notifications.length, 1);
  assert.match(calls.notifications[0].title, /línea base/);
  assert.equal(calls.notifications[0].id, `s4n:resumen:${new Date().toISOString().slice(0, 10)}`);
  assert.equal(calls.badge.at(-1).text, '1');

  await snap(base);
  assert.equal(calls.notifications.length, 1, 'sondeo repetido no notifica');

  const nuevo = { id: '9000000005', nombre: 'Solicitud demo nueva', area: 'WFM GM', estado: 'Abierto', creadoEn: '2026-12-23 09:59:00', url: 'https://portaldesolicitudes.utel.edu.mx/requests/9000000005' };
  await snap([...base, nuevo]);
  assert.equal(calls.notifications.length, 2);
  const n = calls.notifications[1];
  assert.equal(n.id, 's4n:9000000005:abierto:1');
  assert.equal(n.title, 'S4Alert · Abierto');
  assert.match(n.message, /^#9000000005 · Solicitud demo nueva\nWFM GM · 2026-12-23 09:59:00$/);
  assert.equal(n.buttons[0].title, 'Abrir solicitud');
  assert.equal(calls.badge.at(-1).text, '2');

  await snap([...base, nuevo]);
  assert.equal(calls.notifications.length, 2, 'la nueva no se repite');

  const state = await popup({ type: 'S4N_GET_STATE' });
  assert.equal(state.matches.length, 3);
  assert.equal(state.matches[0].id, '9000000005', 'orden por fecha de creación descendente');
  assert.equal(state.health.status, 'ok');
  assert.equal(state.unread, 2);
  assert.equal(state.newRequests, 1, 'la línea base no cuenta como solicitud nueva');
  assert.deepEqual(state.newIds, ['9000000005']);
  assert.equal(state.lastAlert.id, '9000000005');
  assert.equal(state.lastAlert.estado, 'Abierto');
  assert.ok(state.lastAlert.at);

  await popup({ type: 'S4N_MARK_READ' });
  const state2 = await popup({ type: 'S4N_GET_STATE' });
  assert.equal(state2.unread, 0);
  assert.equal(state2.newRequests, 0);
  assert.deepEqual(state2.newIds, []);
  assert.equal(state2.lastAlert.id, '9000000005', 'la última notificada se conserva al reiniciar el contador');
  assert.equal(calls.badge.at(-1).text, '');
});

test('service worker: vista filtrada no altera el snapshot y al quitar el filtro solo notifica nuevas', async () => {
  const before = clone(store.get('s4n:snapshot'));
  await snap([], { filtered: true });
  const after = clone(store.get('s4n:snapshot'));
  assert.deepEqual(after, before);
  const state = await popup({ type: 'S4N_GET_STATE' });
  assert.match(state.health.lastError, /Vista filtrada/);
  assert.equal(state.matches.length, 3);

  const existente = {
    id: '9000000005',
    nombre: 'Solicitud demo nueva',
    area: 'WFM GM',
    estado: 'Abierto',
    creadoEn: '2026-12-23 09:59:00',
    url: 'https://portaldesolicitudes.utel.edu.mx/requests/9000000005',
  };
  const nueva = {
    id: '9000000007',
    nombre: 'Solicitud demo reciente',
    area: 'WFM GM',
    estado: 'Abierto',
    creadoEn: '2026-12-23 10:10:00',
    url: 'https://portaldesolicitudes.utel.edu.mx/requests/9000000007',
  };
  const beforeNotif = calls.notifications.length;
  await snap([...base, existente, nueva]);
  const added = calls.notifications.slice(beforeNotif);
  assert.equal(added.length, 1, 'solo debe notificar la solicitud nueva');
  assert.equal(added[0].id, 's4n:9000000007:abierto:1');
  const afterUnfilter = await popup({ type: 'S4N_GET_STATE' });
  assert.equal(afterUnfilter.health.status, 'ok');
  assert.equal(afterUnfilter.matches.length, 4);
  assert.equal(afterUnfilter.newRequests, 1, 'solo la nueva tras quitar el filtro suma al indicador');
  assert.ok(afterUnfilter.newIds.includes('9000000007'));
  assert.equal(afterUnfilter.lastAlert.id, '9000000007');

  await snap([...base, existente, nueva]);
  assert.equal(calls.notifications.length, beforeNotif + 1, 'no repite al siguiente sondeo');
});

test('service worker: sesión expirada avisa una vez y se reanuda con el siguiente snapshot', async () => {
  const countBefore = calls.notifications.length;
  await send({ type: 'S4N_SESSION_EXPIRED' }, { tab: { url: 'https://portaldesolicitudes.utel.edu.mx/login' } });
  await send({ type: 'S4N_SESSION_EXPIRED' }, { tab: { url: 'https://portaldesolicitudes.utel.edu.mx/login' } });
  const added = calls.notifications.slice(countBefore);
  assert.equal(added.length, 1);
  assert.equal(added[0].id, 's4n:sesion-expirada');
  let state = await popup({ type: 'S4N_GET_STATE' });
  assert.equal(state.health.status, 'sesion_expirada');

  await snap(base);
  state = await popup({ type: 'S4N_GET_STATE' });
  assert.equal(state.health.status, 'ok');
  assert.equal(state.health.lastError, null);
});

test('service worker: mensajes de remitentes no confiables se ignoran', async () => {
  const r1 = await send({ type: 'S4N_SNAPSHOT', records: [], meta: { tableFound: true } }, { tab: { url: 'https://evil.example/requests' } });
  assert.equal(r1, undefined);
  const r2 = await send({ type: 'S4N_GET_STATE' }, { tab: { url: PORTAL } });
  assert.equal(r2, undefined);
});

test('service worker: ajustes se sanean y persisten', async () => {
  const res = await popup({ type: 'S4N_SET_CONFIG', patch: { watchedStates: 'Abierto\nAsignado', refreshSeconds: 1, pollMinutes: 999, area: ' WFM  GM ', areas: ['WFM GM', 'GTR'], assignees: ['DEMO'], fields: { creadoPor: true } } });
  assert.equal(res.ok, true);
  assert.deepEqual(res.config.watchedStates, ['Abierto', 'Asignado']);
  assert.equal(res.config.refreshSeconds, 10);
  assert.equal(res.config.pollMinutes, 60);
  assert.deepEqual(res.config.areas, ['WFM GM', 'GTR']);
  assert.deepEqual(res.config.assignees, ['DEMO']);
  assert.equal(res.config.fields.creadoPor, true);
  assert.equal(res.config.fields.asignadoA, true);
  const st0 = await popup({ type: 'S4N_GET_STATE' });
  assert.ok(st0.observed.states.includes('En análisis'));
  assert.ok(st0.observed.areas.includes('WFM GM'));
  await popup({ type: 'S4N_SET_CONFIG', patch: { areas: ['WFM GM'], assignees: [], fields: { creadoPor: false } } });

  await popup({ type: 'S4N_TOGGLE_PAUSE', paused: true });
  const state = await popup({ type: 'S4N_GET_STATE' });
  assert.equal(state.config.paused, true);
  assert.equal(calls.badge.at(-1).text, 'II');
  await popup({ type: 'S4N_TOGGLE_PAUSE', paused: false });
});

test('service worker: guardar ajustes refresca las pestañas de /requests', async () => {
  tabsOpen = [{ id: 7, url: PORTAL }, { id: 8, url: 'https://portaldesolicitudes.utel.edu.mx/login' }];
  const before = calls.tabsSent.length;
  const res = await popup({ type: 'S4N_SET_CONFIG', patch: { refreshSeconds: 30 } });
  assert.equal(res.ok, true);
  assert.equal(res.refreshed, 1);
  const sent = calls.tabsSent.slice(before).filter((c) => c.msg.type === 'S4N_REFRESH');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].id, 7);
  assert.equal(sent[0].msg.reason, 'config');
  tabsOpen = [];
});

test('service worker: forzar verificación sin pestaña abre el portal', async () => {  tabsOpen = [];
  const res = await popup({ type: 'S4N_FORCE_POLL' });
  assert.equal(res.opened, true);
  assert.equal(calls.tabsCreated.at(-1).url, 'https://portaldesolicitudes.utel.edu.mx/requests');
  tabsOpen = [{ id: 7, url: PORTAL }];
  const res2 = await popup({ type: 'S4N_FORCE_POLL' });
  assert.equal(res2.ok, true);
  assert.equal(res2.sent, 1);
  assert.equal(calls.tabsSent.at(-1).msg.type, 'S4N_REFRESH');

  tabsOpen = [{ id: 8, url: 'https://portaldesolicitudes.utel.edu.mx/login' }];
  const res3 = await popup({ type: 'S4N_FORCE_POLL' });
  assert.equal(res3.ok, false);
  assert.equal(res3.needLogin, true);
  tabsOpen = [];
});

test('service worker: content ready registra la página del portal', async () => {
  await send({ type: 'S4N_CONTENT_READY', page: 'requests' }, { tab: { url: PORTAL } });
  const st = await popup({ type: 'S4N_GET_STATE' });
  assert.equal(st.health.lastContentPage, 'requests');
  assert.ok(st.health.lastContentAt);
  const fromOther = await send({ type: 'S4N_CONTENT_READY', page: 'requests' }, { tab: { url: 'https://evil.example/' } });
  assert.equal(fromOther, undefined);
});

test('service worker: volver a /requests limpia sesión expirada y guarda diagnóstico de scrapeo', async () => {
  await send({ type: 'S4N_SESSION_EXPIRED' }, { tab: { url: 'https://portaldesolicitudes.utel.edu.mx/login' } });
  let st = await popup({ type: 'S4N_GET_STATE' });
  assert.equal(st.health.status, 'sesion_expirada');
  await send({ type: 'S4N_CONTENT_READY', page: 'requests' }, { tab: { url: PORTAL } });
  st = await popup({ type: 'S4N_GET_STATE' });
  assert.equal(st.health.status, 'iniciando');
  assert.equal(st.health.lastError, null);
  assert.ok(st.health.sessionStartedAt);
  const debug = { path: '/requests', tables: 1, roleRows: 0, headerCells: ['# de tramite', 'estado'], anchors: 0, anchorSample: '' };
  await send({ type: 'S4N_SNAPSHOT', records: [], meta: { tableFound: false, debug } }, { tab: { url: PORTAL } });
  st = await popup({ type: 'S4N_GET_STATE' });
  assert.equal(st.health.status, 'error');
  assert.deepEqual(st.health.lastScrapeDebug, debug);
  assert.equal(st.health.sessionUser, undefined);
});

test('service worker: ráfaga de cambios respeta el máximo y agrupa el excedente sin repetir', async () => {
  const cfg = await popup({ type: 'S4N_SET_CONFIG', patch: { maxAlertsPerPoll: 2 } });
  assert.equal(cfg.config.maxAlertsPerPoll, 2);
  const beforeState = await popup({ type: 'S4N_GET_STATE' });
  const before = calls.notifications.length;
  const nuevos = [
    { id: '9000000008', nombre: 'Campaña demo A', area: 'WFM GM', estado: 'Abierto', creadoEn: '2026-12-23 10:01:00', asignadoA: 'DEMO', url: 'https://portaldesolicitudes.utel.edu.mx/requests/9000000008' },
    { id: '9000000009', nombre: 'Campaña demo B', area: 'WFM GM', estado: 'Abierto', creadoEn: '2026-12-23 10:02:00', url: 'https://portaldesolicitudes.utel.edu.mx/requests/9000000009' },
    { id: '9000000010', nombre: 'Campaña demo C', area: 'WFM GM', estado: 'Asignado', creadoEn: '2026-12-23 10:03:00', url: 'https://portaldesolicitudes.utel.edu.mx/requests/9000000010' },
  ];
  await snap([...base, ...nuevos]);
  const added = calls.notifications.slice(before);
  assert.equal(added.length, 3, '2 individuales + 1 resumen');
  assert.equal(added.filter((n) => n.id.startsWith('s4n:900000000')).length, 2);
  const digest = added.find((n) => n.id.startsWith('s4n:lote:'));
  assert.ok(digest);
  assert.match(digest.title, /1 aviso/);
  assert.match(added[0].message, /Asignado a: DEMO/);

  await snap([...base, ...nuevos]);
  assert.equal(calls.notifications.length, before + 3, 'los omitidos quedan marcados y no se repiten');
  const state = await popup({ type: 'S4N_GET_STATE' });
  assert.equal(state.matches.filter((m) => m.id.startsWith('900000000')).length, 3);
  assert.equal(state.newRequests, beforeState.newRequests + 3, 'el resumen de lote suma todas las solicitudes omitidas');
  for (const id of ['9000000008', '9000000009', '9000000010']) assert.ok(state.newIds.includes(id), `newIds incluye ${id}`);
  assert.equal(state.lastAlert.id, '9000000010');
  assert.equal(state.lastAlert.estado, 'Asignado');
  await popup({ type: 'S4N_SET_CONFIG', patch: { maxAlertsPerPoll: 5 } });
});

test('service worker: clic de notificación abre el href real del trámite, no el ID visible', async () => {
  const realUrl = 'https://portaldesolicitudes.utel.edu.mx/requests/12940';
  const nueva = {
    id: '9000000011',
    nombre: 'Solicitud demo con enlace interno',
    area: 'WFM GM',
    estado: 'Abierto',
    creadoEn: '2026-12-23 10:20:00',
    url: realUrl,
  };
  const before = calls.notifications.length;
  await snap([...base, nueva]);
  const notif = calls.notifications.slice(before).find((n) => n.id === 's4n:9000000011:abierto:1');
  assert.ok(notif, 'debe crear la notificación de la solicitud nueva');

  const state = await popup({ type: 'S4N_GET_STATE' });
  assert.equal(state.lastAlert.id, '9000000011');
  assert.equal(state.lastAlert.url, realUrl, 'lastAlert conserva el enlace real para el popup');
  assert.equal(state.matches.find((m) => m.id === '9000000011')?.url, realUrl);

  tabsOpen = [{ id: 7, url: 'https://portaldesolicitudes.utel.edu.mx/login' }];
  const beforeUpdates = calls.tabsUpdated.length;
  listeners.notifClick[0](notif.id);
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(calls.tabsUpdated.length, beforeUpdates + 1);
  assert.equal(calls.tabsUpdated.at(-1).id, 7);
  assert.equal(calls.tabsUpdated.at(-1).url, realUrl, 'no debe navegar a /requests/{id visible}');
  assert.equal(calls.tabsUpdated.at(-1).active, true);

  listeners.notifButton[0](notif.id);
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(calls.tabsUpdated.length, beforeUpdates + 2);
  assert.equal(calls.tabsUpdated.at(-1).url, realUrl);
  tabsOpen = [];
});

