import { STORAGE, DEFAULT_CONFIG, normalizeConfig } from '../shared/config.js';
import { applySnapshot, visibleAlerts } from '../core/state-machine.js';
import { pruneSnapshot, pruneLog } from '../core/retention.js';
import { buildOutboxEntry, buildSummaryEntry, buildSessionEntry, splitAlertsForNotifications, buildBatchDigestEntry } from '../core/outbox.js';
import { buildRequestUrl, portalHomeUrl, isPortalUrl, isRequestsUrl } from '../shared/url.js';

const POLL_ALARM = 's4n:poll';
const PORTAL_MATCH = 'https://portaldesolicitudes.utel.edu.mx/*';
const ICON_URL = 'icons/icon128.png';
const BADGE_COLOR = '#2f4b8f';

let chain = Promise.resolve();
function enqueue(job) {
  chain = chain.then(job).catch((err) => console.error('[S4Alert]', err));
  return chain;
}

async function read(key, fallback) {
  const data = await chrome.storage.local.get(key);
  return data[key] === undefined ? fallback : data[key];
}

async function getConfig() {
  const stored = await read(STORAGE.config, null);
  if (!stored) {
    const fresh = normalizeConfig({});
    await chrome.storage.local.set({ [STORAGE.config]: fresh });
    return fresh;
  }
  if (
    stored.schemaVersion !== DEFAULT_CONFIG.schemaVersion ||
    stored.maxAlertsPerPoll == null ||
    !Array.isArray(stored.areas) ||
    !Array.isArray(stored.assignees) ||
    !stored.fields
  ) {
    const migrated = normalizeConfig(stored);
    await chrome.storage.local.set({ [STORAGE.config]: migrated });
    return migrated;
  }
  return stored;
}

function defaultHealth() {
  return {
    status: 'iniciando',
    lastAttemptAt: null,
    lastSnapshotAt: null,
    lastOkAt: null,
    lastError: null,
    consecutiveFailures: 0,
    nextAllowedAt: 0,
    recordCount: 0,
    matchCount: 0,
    endpoints: [],
    lastContentAt: null,
    lastContentPage: null,
    lastTabPaths: [],
    lastScrapeDebug: null,
    sessionStartedAt: null,
  };
}

async function updateHealth(patch) {
  const health = { ...defaultHealth(), ...(await read(STORAGE.health, {})) };
  const next = { ...health, ...patch };
  delete next.sessionUser;
  delete next.sessionUserSource;
  await chrome.storage.local.set({ [STORAGE.health]: next });
  return next;
}

async function setBadge() {
  const [config, health, ui] = await Promise.all([
    getConfig(),
    read(STORAGE.health, {}),
    read(STORAGE.ui, { unread: 0, newRequests: 0, newIds: [], lastAlert: null }),
  ]);
  const unread = Number(ui?.unread) || 0;
  let text = '';
  let color = BADGE_COLOR;
  let title = 'S4Alert · monitoreando';
  if (config.paused) {
    text = 'II';
    color = '#6b7280';
    title = 'S4Alert · pausado';
  } else if (health?.status === 'sesion_expirada') {
    text = '!';
    color = '#c62828';
    title = 'S4Alert · sesión expirada';
  } else if (unread > 0) {
    text = unread > 99 ? '99+' : String(unread);
    title = `S4Alert · ${unread} aviso(s) sin leer`;
  } else if (health?.status === 'sin_pestana') {
    title = 'S4Alert · abre el portal para monitorear';
  }
  try {
    await chrome.action.setBadgeBackgroundColor({ color });
    await chrome.action.setBadgeText({ text });
    await chrome.action.setTitle({ title });
  } catch {}
}

async function flushOutbox() {
  const outbox = await read(STORAGE.outbox, []);
  if (!outbox.length) return;
  const config = await getConfig();
  const remaining = [];
  let created = 0;
  let newRequests = 0;
  const notifiedIds = [];
  let lastAlert = null;
  for (const entry of outbox) {
    try {
      if (config.notifications) {
        const options = {
          type: 'basic',
          iconUrl: chrome.runtime.getURL(ICON_URL),
          title: entry.title,
          message: entry.message,
          contextMessage: entry.contextMessage || '',
          priority: 2,
          silent: entry.silent ?? !config.sound,
          buttons: [{ title: entry.kind === 'request' ? 'Abrir solicitud' : 'Abrir portal' }],
        };
        await chrome.notifications.create(entry.notificationId, options);
      }
      created += 1;
      const ids = entry.kind === 'request'
        ? [entry.requestId || String(entry.notificationId || '').split(':')[1] || '']
        : entry.kind === 'digest'
          ? (Array.isArray(entry.requestIds) ? entry.requestIds : [])
          : [];
      const validIds = ids.filter(Boolean);
      if (entry.kind === 'request') newRequests += 1;
      else if (entry.kind === 'digest') newRequests += Math.max(validIds.length, Number(entry.count) || 0);
      notifiedIds.push(...validIds);
      if (entry.kind === 'request' && validIds[0]) {
        lastAlert = {
          id: validIds[0],
          estado: entry.estado || String(entry.title || '').split('·')[1]?.trim() || '',
          at: entry.createdAt || new Date().toISOString(),
          url: isPortalUrl(entry.url) ? entry.url : '',
        };
      } else if (entry.kind === 'digest' && (entry.lastRequestId || validIds.length)) {
        lastAlert = {
          id: entry.lastRequestId || validIds[validIds.length - 1],
          estado: entry.lastEstado || '',
          at: entry.createdAt || new Date().toISOString(),
          url: '',
        };
      }
    } catch (err) {
      console.warn('[S4Alert] no se pudo notificar', entry.notificationId, err);
      remaining.push(entry);
    }
  }
  await chrome.storage.local.set({ [STORAGE.outbox]: remaining });
  if (created > 0) {
    const ui = { unread: 0, newRequests: 0, newIds: [], lastAlert: null, ...(await read(STORAGE.ui, {})) };
    ui.unread = (Number(ui.unread) || 0) + created;
    ui.newRequests = (Number(ui.newRequests) || 0) + newRequests;
    const prevIds = Array.isArray(ui.newIds) ? ui.newIds : [];
    ui.newIds = Array.from(new Set([...prevIds, ...notifiedIds])).slice(-500);
    if (lastAlert) ui.lastAlert = lastAlert;
    await chrome.storage.local.set({ [STORAGE.ui]: ui });
  }
  await setBadge();
}

async function processSnapshot(records, meta = {}) {
  if (!Array.isArray(records)) return;
  const config = await getConfig();
  if (config.paused) return;
  if (meta.filtered) {
    const patch = { status: 'filtrada', lastError: 'Vista filtrada o búsqueda activa: no se evaluó el listado' };
    if (meta.debug) patch.lastScrapeDebug = meta.debug;
    await updateHealth(patch);
    await setBadge();
    return;
  }
  if (meta.tableFound === false) {
    await recordFailure('No se encontró la tabla de solicitudes (¿cambió la pantalla o expiró la sesión?)', meta.debug);
    return;
  }

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const stored = await chrome.storage.local.get([STORAGE.snapshot, STORAGE.log, STORAGE.outbox, STORAGE.health, STORAGE.ui]);
  const prev = stored[STORAGE.snapshot] || {};
  const baseline = stored[STORAGE.snapshot] === undefined || stored[STORAGE.snapshot] === null;

  const result = applySnapshot({ prev, incoming: records, config, now, baseline });
  const snapshot = pruneSnapshot(result.snapshot, now);
  const log = pruneLog([...(stored[STORAGE.log] || []), ...result.logEntries], now);
  const outbox = [...(stored[STORAGE.outbox] || [])];

  const pushEntry = (entry) => {
    if (!outbox.some((e) => e.notificationId === entry.notificationId)) outbox.push(entry);
  };
  const { direct, overflow } = splitAlertsForNotifications(result.alerts, config.maxAlertsPerPoll);
  for (const alert of direct) pushEntry(buildOutboxEntry(alert, config, nowIso));
  if (overflow.length) pushEntry(buildBatchDigestEntry(overflow, config, nowIso));
  if (result.baselineSummary) pushEntry(buildSummaryEntry(result.baselineSummary, config, nowIso));

  const prevHealth = stored[STORAGE.health] || {};
  const justLoggedIn = prevHealth.status === 'sesion_expirada' || !prevHealth.sessionStartedAt;
  const health = {
    ...defaultHealth(),
    ...prevHealth,
    status: 'ok',
    lastSnapshotAt: nowIso,
    lastOkAt: nowIso,
    lastError: null,
    consecutiveFailures: 0,
    nextAllowedAt: 0,
    recordCount: records.length,
    matchCount: visibleAlerts(snapshot).length,
    endpoints: Array.isArray(meta.endpoints) ? meta.endpoints.slice(0, 40) : prevHealth.endpoints || [],
    lastScrapeDebug: meta.debug || prevHealth.lastScrapeDebug || null,
    sessionStartedAt: justLoggedIn ? nowIso : prevHealth.sessionStartedAt,
  };
  delete health.sessionUser;
  delete health.sessionUserSource;

  await chrome.storage.local.set({
    [STORAGE.snapshot]: snapshot,
    [STORAGE.log]: log,
    [STORAGE.outbox]: outbox,
    [STORAGE.health]: health,
  });
  await flushOutbox();
  await setBadge();
}

async function recordFailure(message, debug) {
  const health = { ...defaultHealth(), ...(await read(STORAGE.health, {})) };
  const failures = (health.consecutiveFailures || 0) + 1;
  const backoffMs = Math.min(16, 2 ** (failures - 1)) * 60000;
  const patch = {
    status: health.status === 'sesion_expirada' ? 'sesion_expirada' : 'error',
    lastError: message,
    consecutiveFailures: failures,
    nextAllowedAt: Date.now() + backoffMs,
  };
  if (debug) patch.lastScrapeDebug = debug;
  await updateHealth(patch);
  await setBadge();
}

async function markSessionExpired() {
  const prev = { ...defaultHealth(), ...(await read(STORAGE.health, {})) };
  const wasExpired = prev.status === 'sesion_expirada';
  await updateHealth({
    status: 'sesion_expirada',
    lastError: 'Sesión del portal expirada',
    lastAttemptAt: new Date().toISOString(),
    sessionStartedAt: null,
  });
  if (!wasExpired) {
    const log = await read(STORAGE.log, []);
    log.push({ at: new Date().toISOString(), type: 'sesion_expirada', id: null, from: null, to: null, cycleId: 0 });
    const outbox = await read(STORAGE.outbox, []);
    const entry = buildSessionEntry();
    if (!outbox.some((e) => e.notificationId === entry.notificationId)) outbox.push(entry);
    await chrome.storage.local.set({ [STORAGE.log]: pruneLog(log), [STORAGE.outbox]: outbox });
    await flushOutbox();
  }
  await setBadge();
}

function parseNotificationRequestId(notificationId) {
  const m = /^s4n:(\d+):/.exec(String(notificationId || ''));
  return m ? m[1] : '';
}

async function resolveNotificationUrl(notificationId) {
  const id = parseNotificationRequestId(notificationId);
  if (!id) return portalHomeUrl();
  const [outbox, snapshot] = await Promise.all([
    read(STORAGE.outbox, []),
    read(STORAGE.snapshot, {}),
  ]);
  const entry = outbox.find((e) => e.notificationId === notificationId && e.url);
  if (entry && isPortalUrl(entry.url)) return entry.url;
  const storedUrl = snapshot?.[id]?.url;
  if (storedUrl && isPortalUrl(storedUrl)) return storedUrl;
  return buildRequestUrl(id);
}

async function focusOrOpen(url) {
  const tabs = await chrome.tabs.query({ url: PORTAL_MATCH });
  if (tabs.length) {
    const tab = tabs.find((t) => t.url === url) || tabs[0];
    await chrome.tabs.update(tab.id, { url, active: true });
    if (tab.windowId != null) {
      try {
        await chrome.windows.update(tab.windowId, { focused: true });
      } catch {}
    }
    return;
  }
  await chrome.tabs.create({ url, active: true });
}

async function ensureAlarm() {
  const config = await getConfig();
  const existing = await chrome.alarms.get(POLL_ALARM);
  const period = config.pollMinutes;
  if (!existing || existing.periodInMinutes !== period) {
    await chrome.alarms.clear(POLL_ALARM);
    await chrome.alarms.create(POLL_ALARM, { delayInMinutes: period, periodInMinutes: period });
  }
}

async function portalTabs() {
  const tabs = await chrome.tabs.query({ url: PORTAL_MATCH });
  return tabs.filter((t) => typeof t.id === 'number');
}

function pathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

async function ensureContent(tabId) {
  try {
    const pong = await chrome.tabs.sendMessage(tabId, { type: 'S4N_PING' });
    if (pong?.ok) return true;
  } catch {}
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['src/content/content.js'] });
  } catch {
    return false;
  }
  try {
    const pong = await chrome.tabs.sendMessage(tabId, { type: 'S4N_PING' });
    return Boolean(pong?.ok);
  } catch {
    return false;
  }
}

async function scheduledPoll() {
  const config = await getConfig();
  if (config.paused) return;
  const health = { ...defaultHealth(), ...(await read(STORAGE.health, {})) };
  if (health.nextAllowedAt && Date.now() < health.nextAllowedAt) return;
  const nowIso = new Date().toISOString();
  const tabs = await portalTabs();
  const lastTabPaths = tabs.map((t) => pathOf(t.url || '')).filter(Boolean);
  if (!tabs.length) {
    await updateHealth({ status: 'sin_pestana', lastAttemptAt: nowIso, lastError: 'No hay pestaña del portal abierta', lastTabPaths });
    await setBadge();
    return;
  }
  await updateHealth({ lastAttemptAt: nowIso, lastTabPaths });
  if (!config.backgroundRefresh) return;
  if (Date.now() - (health.lastForcedAtMs || 0) <= 30000) return;
  for (const tab of tabs) {
    const ready = await ensureContent(tab.id);
    if (ready) {
      try {
        await chrome.tabs.sendMessage(tab.id, { type: 'S4N_REFRESH', reason: 'background' });
      } catch {}
    } else {
      try {
        await chrome.tabs.reload(tab.id);
      } catch {}
    }
  }
  await updateHealth({ lastForcedAtMs: Date.now() });
}

async function forcePoll() {
  const tabs = await portalTabs();
  const nowIso = new Date().toISOString();
  if (!tabs.length) {
    await chrome.tabs.create({ url: portalHomeUrl(), active: true });
    await updateHealth({ status: 'sin_pestana', lastAttemptAt: nowIso });
    await setBadge();
    return { ok: true, opened: true };
  }
  const listTabs = tabs.filter((tab) => isRequestsUrl(tab.url || ''));
  const lastTabPaths = tabs.map((t) => pathOf(t.url || '')).filter(Boolean);
  if (!listTabs.length) {
    await updateHealth({ lastAttemptAt: nowIso, lastTabPaths, lastError: 'Inicia sesión en el portal para verificar' });
    await setBadge();
    return { ok: false, needLogin: true };
  }
  let sent = 0;
  for (const tab of listTabs) {
    const ready = await ensureContent(tab.id);
    if (!ready) {
      try {
        await chrome.tabs.reload(tab.id);
        sent += 1;
      } catch {}
      continue;
    }
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'S4N_REFRESH', reason: 'manual' });
      sent += 1;
    } catch {}
  }
  await updateHealth({ lastAttemptAt: nowIso, lastForcedAtMs: Date.now(), lastTabPaths });
  return { ok: sent > 0, sent };
}

async function refreshRequestTabs(reason) {
  const tabs = await portalTabs();
  let sent = 0;
  for (const tab of tabs) {
    if (!isRequestsUrl(tab.url || '')) continue;
    const ready = await ensureContent(tab.id);
    if (!ready) {
      try {
        await chrome.tabs.reload(tab.id);
        sent += 1;
      } catch {}
      continue;
    }
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'S4N_REFRESH', reason });
      sent += 1;
    } catch {}
  }
  return sent;
}

async function saveConfig(patch) {
  const current = await getConfig();
  const next = normalizeConfig({ ...patch, schemaVersion: current.schemaVersion }, current);
  await chrome.storage.local.set({ [STORAGE.config]: next });
  const log = await read(STORAGE.log, []);
  log.push({ at: new Date().toISOString(), type: 'config', id: null, from: null, to: null, cycleId: 0 });
  await chrome.storage.local.set({ [STORAGE.log]: pruneLog(log) });
  await ensureAlarm();
  await setBadge();
  return next;
}

function collectObserved(snapshot) {
  const states = new Set();
  const areas = new Set();
  const assignees = new Set();
  let hasUnassigned = false;
  for (const rec of Object.values(snapshot || {})) {
    if (!rec || typeof rec !== 'object') continue;
    const estado = String(rec.estado || '').trim();
    if (estado) states.add(estado);
    const area = String(rec.area || '').trim();
    if (area) areas.add(area);
    const asignadoA = String(rec.asignadoA || '').trim();
    if (asignadoA) assignees.add(asignadoA);
    else if (rec.present !== false) hasUnassigned = true;
  }
  const sort = (set) => Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  return { states: sort(states), areas: sort(areas), assignees: sort(assignees), hasUnassigned };
}

async function getState() {
  const [config, health, ui, snapshot, log, outbox] = await Promise.all([
    getConfig(),
    read(STORAGE.health, defaultHealth()),
    read(STORAGE.ui, { unread: 0, newRequests: 0, newIds: [], lastAlert: null }),
    read(STORAGE.snapshot, {}),
    read(STORAGE.log, []),
    read(STORAGE.outbox, []),
  ]);
  return {
    config,
    health: { ...defaultHealth(), ...health },
    unread: Number(ui?.unread) || 0,
    newRequests: Number(ui?.newRequests) || 0,
    newIds: Array.isArray(ui?.newIds) ? ui.newIds : [],
    lastAlert: ui?.lastAlert || null,
    matches: visibleAlerts(snapshot),
    observed: collectObserved(snapshot),
    logTail: log.slice(-40),
    outboxPending: outbox.length,
  };
}

chrome.runtime.onInstalled.addListener(() => {
  enqueue(async () => {
    await getConfig();
    await ensureAlarm();
    await setBadge();
  });
});

chrome.runtime.onStartup.addListener(() => {
  enqueue(async () => {
    await ensureAlarm();
    await flushOutbox();
    await setBadge();
  });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== POLL_ALARM) return;
  enqueue(scheduledPoll);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[STORAGE.config]) enqueue(ensureAlarm);
});

chrome.notifications.onClicked.addListener((notificationId) => {
  resolveNotificationUrl(notificationId).then(focusOrOpen).catch(() => {});
});

chrome.notifications.onButtonClicked.addListener((notificationId) => {
  resolveNotificationUrl(notificationId).then(focusOrOpen).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const type = message?.type;
  if (!type) return false;

  if (type === 'S4N_CONTENT_READY') {
    const fromPortal = isPortalUrl(sender?.tab?.url || sender?.url || '');
    if (!fromPortal) return false;
    enqueue(async () => {
      const nowIso = new Date().toISOString();
      const health = { ...defaultHealth(), ...(await read(STORAGE.health, {})) };
      const patch = { lastContentAt: nowIso, lastContentPage: message.page || null };
      if (message.page === 'requests' && health.status === 'sesion_expirada') {
        patch.status = 'iniciando';
        patch.lastError = null;
        patch.sessionStartedAt = nowIso;
      }
      await updateHealth(patch);
      await setBadge();
    }).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (type === 'S4N_SNAPSHOT') {
    const fromPortal = isPortalUrl(sender?.tab?.url || sender?.url || '');
    if (!fromPortal) return false;
    enqueue(() => processSnapshot(message.records, message.meta || {}))
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (type === 'S4N_SESSION_EXPIRED') {
    const fromPortal = isPortalUrl(sender?.tab?.url || sender?.url || '');
    if (!fromPortal) return false;
    enqueue(markSessionExpired).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (type === 'S4N_GET_STATE') {
    if (!isPopupSender(sender)) return false;
    getState().then((state) => sendResponse(state));
    return true;
  }

  if (type === 'S4N_SET_CONFIG') {
    if (!isPopupSender(sender)) return false;
    enqueue(async () => {
      const config = await saveConfig(message.patch || {});
      const refreshed = await refreshRequestTabs('config');
      return { config, refreshed };
    })
      .then(({ config, refreshed }) => sendResponse({ ok: true, config, refreshed }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (type === 'S4N_TOGGLE_PAUSE') {
    if (!isPopupSender(sender)) return false;
    enqueue(() => saveConfig({ paused: Boolean(message.paused) }))
      .then((config) => sendResponse({ ok: true, config }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (type === 'S4N_FORCE_POLL') {
    if (!isPopupSender(sender)) return false;
    enqueue(forcePoll)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (type === 'S4N_MARK_READ') {
    if (!isPopupSender(sender)) return false;
    enqueue(async () => {
      const ui = { ...(await read(STORAGE.ui, {})), unread: 0, newRequests: 0, newIds: [] };
      await chrome.storage.local.set({ [STORAGE.ui]: ui });
      await setBadge();
    }).then(() => sendResponse({ ok: true }));
    return true;
  }

  return false;
});

function isPopupSender(sender) {
  return typeof sender?.url === 'string' && sender.url.startsWith(`chrome-extension://${chrome.runtime.id}/`);
}
