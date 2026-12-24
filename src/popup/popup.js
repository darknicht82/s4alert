import { UNASSIGNED_LABEL } from '../shared/config.js';
import { PORTAL_STATES } from '../shared/states-catalog.js';
import { buildRequestUrl } from '../shared/url.js';

const $ = (id) => document.getElementById(id);

let state = null;
let settingsDirty = false;
let settingsFilled = false;
let loadSeq = 0;
let listFilter = '';
let stateFilter = '';
let listPage = 1;
let pageCount = 1;
let pageSize = 10;
let openedNewRequests = 0;
let openedNewIds = new Set();
let nextPollAt = null;

const norm = (v) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const UNASSIGNED_KEY = norm(UNASSIGNED_LABEL);

function mergeOptions({ catalog = [], observed = [], selected = [], markObserved = false }) {
  const map = new Map();
  const add = (value, source) => {
    const v = String(value ?? '').replace(/\s+/g, ' ').trim();
    if (!v) return;
    const k = norm(v);
    if (!map.has(k)) map.set(k, { value: v, observed: false, catalog: false });
    const item = map.get(k);
    if (source === 'observed') item.observed = true;
    if (source === 'catalog') item.catalog = true;
  };
  catalog.forEach((v) => add(v, 'catalog'));
  observed.forEach((v) => add(v, 'observed'));
  selected.forEach((v) => add(v, 'selected'));
  return Array.from(map.values()).map((it) => ({
    value: it.value,
    label: markObserved && it.observed && !it.catalog ? `${it.value} (observado)` : it.value,
  }));
}

function buildCheckGroup(container, items, selected) {
  const sel = new Set((selected || []).map(norm));
  container.replaceChildren();
  for (const item of items) {
    const label = document.createElement('label');
    label.className = 'check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = item.value;
    input.checked = sel.has(norm(item.value));
    const span = document.createElement('span');
    span.textContent = item.label;
    label.append(input, span);
    container.append(label);
  }
}

function collectChecked(id) {
  return Array.from($(id).querySelectorAll('input[type="checkbox"]:checked')).map((el) => el.value);
}

function applyStateFilter() {
  const q = norm($('stateSearch').value);
  for (const label of $('stateChecks').querySelectorAll('label')) {
    label.classList.toggle('hidden', Boolean(q) && !norm(label.textContent).includes(q));
  }
}

function applyAssigneeFilter() {
  const q = norm($('assigneeSearch').value);
  for (const label of $('assigneeChecks').querySelectorAll('label')) {
    label.classList.toggle('hidden', Boolean(q) && !norm(label.textContent).includes(q));
  }
}

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function fmtShortDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtClock(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function fmtCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function updateTimers() {
  const pollEl = $('nextPoll');
  const refreshEl = $('nextRefresh');
  if (!pollEl || !refreshEl || !state) return;
  if (state.config.paused) {
    pollEl.textContent = 'Pausado';
    refreshEl.textContent = 'Pausado';
    return;
  }
  const now = Date.now();
  const pollCandidates = [];
  if (nextPollAt) pollCandidates.push(nextPollAt);
  if (state.health.nextAllowedAt && state.health.nextAllowedAt > now) pollCandidates.push(state.health.nextAllowedAt);
  const pollAt = pollCandidates.length ? Math.max(...pollCandidates) : null;
  pollEl.textContent = pollAt ? `${fmtCountdown(pollAt - now)} (${fmtClock(pollAt)})` : '—';

  if (!state.config.autoRefresh) {
    refreshEl.textContent = 'Desactivado';
    return;
  }
  if (!state.health.lastOkAt) {
    refreshEl.textContent = `cada ${state.config.refreshSeconds} s`;
    return;
  }
  const refreshAt = Date.parse(state.health.lastOkAt) + state.config.refreshSeconds * 1000;
  const remaining = refreshAt - now;
  refreshEl.textContent = remaining > 0 ? `${fmtCountdown(remaining)} (≈ ${fmtClock(refreshAt)})` : 'al estar visible';
}

function matchesListFilter(rec, query) {
  if (!query) return true;
  const hay = norm(
    [rec.id, rec.nombre, rec.estado, rec.area, rec.asignadoA, rec.creadoPor, rec.creadoEn, rec.url].filter(Boolean).join(' '),
  );
  return query.split(' ').every((token) => hay.includes(token));
}

function pageNumberList(total, current) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const set = new Set([1, total, current - 1, current, current + 1]);
  if (current <= 3) [2, 3, 4].forEach((p) => set.add(p));
  if (current >= total - 2) [total - 3, total - 2, total - 1].forEach((p) => set.add(p));
  const sorted = [...set].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i && sorted[i] - sorted[i - 1] > 1) out.push('…');
    out.push(sorted[i]);
  }
  return out;
}

function statusInfo(s) {
  const { config, health } = s;
  if (config.paused) return { text: 'Pausado', cls: 'off' };
  if (health.status === 'sesion_expirada') return { text: 'Inicia sesión en el portal', cls: 'err' };
  if (health.status === 'filtrada') return { text: 'Vista filtrada en el portal', cls: 'warn' };
  if (health.status === 'error') return { text: 'Con errores', cls: 'err' };
  if (health.status === 'sin_pestana') return { text: 'Sin pestaña del portal', cls: 'warn' };
  if (health.status === 'ok') return { text: 'Monitoreando', cls: 'ok' };
  return { text: 'Iniciando…', cls: '' };
}

function render(s, skipSettings = false) {
  const info = statusInfo(s);
  const pill = $('statusPill');
  pill.textContent = info.text;
  pill.className = `pill ${info.cls}`;

  $('lastCheck').textContent = fmtDate(s.health.lastOkAt);
  $('lastAttempt').textContent = fmtDate(s.health.lastAttemptAt);
  const expired = s.health.status === 'sesion_expirada';
  const sessionActive = !expired && Boolean(s.health.sessionStartedAt || s.health.lastContentAt);
  $('sessionState').textContent = expired ? 'Expirada / sin iniciar' : sessionActive ? 'Iniciada' : 'Sin detectar';
  $('sessionSince').textContent = expired ? '—' : fmtDate(s.health.sessionStartedAt);
  const errLine = $('errorLine');
  if (s.health.lastError) {
    errLine.hidden = false;
    errLine.textContent = s.health.lastError;
  } else if (s.health.status === 'iniciando') {
    errLine.hidden = false;
    errLine.textContent = s.health.lastContentAt
      ? 'Content script conectado; leyendo la tabla del portal…'
      : 'Sin señal del portal todavía. Si ya está abierto, recarga la pestaña del portal.';
  } else {
    errLine.hidden = true;
    errLine.textContent = '';
  }
  $('btnPause').textContent = s.config.paused ? 'Reanudar' : 'Pausar';

  const newIndicator = $('newIndicator');
  newIndicator.classList.toggle('has-new', openedNewRequests > 0);
  $('newIndicatorCount').textContent = String(openedNewRequests);
  $('newIndicatorText').textContent = openedNewRequests > 0
    ? openedNewRequests === 1
      ? 'solicitud nueva notificada desde tu última consulta'
      : 'solicitudes nuevas notificadas desde tu última consulta'
    : 'Sin solicitudes nuevas desde tu última consulta';

  const lastEl = $('lastNotice');
  lastEl.replaceChildren();
  const last = s.lastAlert;
  if (last && last.id) {
    const prefix = document.createElement('span');
    prefix.textContent = 'Última notificada: ';
    const link = document.createElement('a');
    const lastMatch = s.matches.find((r) => r.id === last.id);
    link.href = lastMatch?.url || last.url || buildRequestUrl(last.id);
    link.target = '_blank';
    link.rel = 'noopener';
    link.title = `Abrir solicitud #${last.id}`;
    link.textContent = `#${last.id}`;
    const detail = document.createElement('span');
    const parts = [fmtShortDate(last.at), last.estado].filter(Boolean);
    detail.textContent = parts.length ? ` · ${parts.join(' · ')}` : '';
    lastEl.append(prefix, link, detail);
  } else {
    lastEl.textContent = 'Última notificada: aún sin alertas';
  }

  updateTimers();

  if (stateFilter && !s.config.watchedStates.some((st) => norm(st) === norm(stateFilter))) stateFilter = '';

  const counts = $('stateCounts');
  counts.replaceChildren();
  for (const st of s.config.watchedStates) {
    const key = norm(st);
    const n = s.matches.filter((r) => norm(r.estado) === key).length;
    const chip = document.createElement('button');
    chip.type = 'button';
    const active = norm(stateFilter) === key;
    chip.className = `count-chip${active ? ' active' : ''}`;
    chip.setAttribute('aria-pressed', active ? 'true' : 'false');
    chip.title = active ? `Quitar filtro de estado ${st}` : `Filtrar por estado ${st}`;
    chip.append(document.createTextNode(st));
    const strong = document.createElement('strong');
    strong.textContent = String(n);
    chip.append(strong);
    chip.addEventListener('click', () => {
      stateFilter = norm(stateFilter) === key ? '' : st;
      listPage = 1;
      if (state) render(state, true);
    });
    counts.append(chip);
  }

  const query = norm(listFilter);
  const stateKey = norm(stateFilter);
  const filtered = s.matches.filter((rec) => {
    if (stateKey && norm(rec.estado) !== stateKey) return false;
    if (query && !matchesListFilter(rec, query)) return false;
    return true;
  });
  pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  if (listPage > pageCount) listPage = pageCount;
  if (listPage < 1) listPage = 1;
  const start = (listPage - 1) * pageSize;
  const shown = filtered.slice(start, start + pageSize);
  $('matchesCount').textContent = String(s.matches.length);
  const list = $('alertsList');
  list.replaceChildren();
  const filterInfo = $('listFilterInfo');
  const activeFilters = [];
  if (stateKey) activeFilters.push(`estado "${stateFilter}"`);
  if (query) activeFilters.push(`texto "${listFilter.trim()}"`);
  if (activeFilters.length) {
    filterInfo.hidden = false;
    filterInfo.textContent = `${filtered.length} de ${s.matches.length} solicitudes coinciden (${activeFilters.join(' + ')}).`;
  } else {
    filterInfo.hidden = true;
    filterInfo.textContent = '';
  }
  const emptyEl = $('emptyMsg');
  emptyEl.hidden = filtered.length > 0;
  emptyEl.textContent = s.matches.length
    ? 'No hay solicitudes que coincidan con el filtro.'
    : 'No hay solicitudes del área en los estados vigilados.';
  const pager = $('listPager');
  if (filtered.length > 0) {
    pager.hidden = false;
    $('pageInfo').textContent = `Página ${listPage} de ${pageCount} · ${start + 1}–${start + shown.length} de ${filtered.length}`;
    $('btnPrevPage').disabled = listPage <= 1;
    $('btnNextPage').disabled = listPage >= pageCount;
    const nums = $('pageNumbers');
    nums.replaceChildren();
    if (pageCount > 1) {
      for (const item of pageNumberList(pageCount, listPage)) {
        if (item === '…') {
          const dots = document.createElement('span');
          dots.className = 'page-ellipsis';
          dots.textContent = '…';
          nums.append(dots);
          continue;
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `mini-btn page-num${item === listPage ? ' active' : ''}`;
        btn.textContent = String(item);
        if (item === listPage) btn.setAttribute('aria-current', 'page');
        btn.addEventListener('click', () => {
          if (listPage === item) return;
          listPage = item;
          if (state) render(state, true);
        });
        nums.append(btn);
      }
    }
  } else {
    pager.hidden = true;
  }
  for (const rec of shown) {
    const card = document.createElement('div');
    const isNew = openedNewIds.has(String(rec.id));
    card.className = `alert${isNew ? ' is-new' : ''}`;

    const a = document.createElement('a');
    a.className = 'alert-main';
    a.href = rec.url || '#';
    a.target = '_blank';
    a.rel = 'noopener';

    const top = document.createElement('div');
    top.className = 'alert-top';
    const ticket = document.createElement('span');
    ticket.className = 'ticket';
    ticket.textContent = `#${rec.id}`;
    const estado = document.createElement('span');
    estado.className = 'estado';
    estado.textContent = rec.estado;
    if (isNew) {
      const tag = document.createElement('span');
      tag.className = 'new-tag';
      tag.textContent = 'Nueva';
      top.append(ticket, estado, tag);
    } else {
      top.append(ticket, estado);
    }
    a.append(top);

    const f = { nombre: true, area: true, creadoEn: true, asignadoA: true, creadoPor: false, ...(s.config.fields || {}) };
    if (f.nombre !== false) {
      const name = document.createElement('div');
      name.className = 'alert-name';
      name.textContent = rec.nombre || '(sin nombre)';
      a.append(name);
    }

    const metaParts = [];
    if (f.area !== false && rec.area) metaParts.push(rec.area);
    if (f.creadoEn !== false) metaParts.push(`Creada ${rec.creadoEn || '—'}`);
    if (metaParts.length) {
      const meta = document.createElement('div');
      meta.className = 'alert-meta';
      meta.textContent = metaParts.join(' · ');
      a.append(meta);
    }
    if (f.creadoPor && rec.creadoPor) {
      const createdBy = document.createElement('div');
      createdBy.className = 'alert-meta';
      createdBy.textContent = `Creado por: ${rec.creadoPor}`;
      a.append(createdBy);
    }
    if (f.asignadoA !== false && rec.asignadoA) {
      const assigned = document.createElement('div');
      assigned.className = 'alert-meta';
      assigned.textContent = `Asignado a: ${rec.asignadoA}`;
      a.append(assigned);
    }

    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'copy';
    copy.textContent = 'Copiar #';
    copy.addEventListener('click', async () => {
      const ok = await copyText(rec.id);
      copy.textContent = ok ? 'Copiado' : 'Error';
      setTimeout(() => {
        copy.textContent = 'Copiar #';
      }, 1400);
    });

    card.append(a, copy);
    list.append(card);
  }

  if (!skipSettings && (!settingsFilled || !settingsDirty)) {
    fillSettings(s.config, s.observed || {});
    settingsFilled = true;
  }

  $('diagPre').textContent = JSON.stringify(
    {
      estado: s.health.status,
      ultimoOk: s.health.lastOkAt,
      ultimoIntento: s.health.lastAttemptAt,
      error: s.health.lastError,
      fallos: s.health.consecutiveFailures,
      tramites: s.health.recordCount,
      coincidencias: s.health.matchCount,
      pendientesOutbox: s.outboxPending,
      maxAvisosPorSondeo: s.config.maxAlertsPerPoll,
      sinLeer: s.unread,
      nuevasDesdeUltimaConsulta: openedNewRequests,
      ultimaNotificada: s.lastAlert || null,
      pestanasPortal: s.health.lastTabPaths || [],
      sesion: {
        estado: expired ? 'expirada' : sessionActive ? 'iniciada' : 'sin_detectar',
        inicio: s.health.sessionStartedAt || null,
      },
      contentScript: s.health.lastContentAt,
      paginaContent: s.health.lastContentPage,
      endpointsVistos: s.health.endpoints || [],
      scrapeDebug: s.health.lastScrapeDebug || null,
      log: s.logTail,
    },
    null,
    2,
  );
}

function fillSettings(config, observed = {}) {
  const watched = config.watchedStates || [];
  const stateItems = mergeOptions({ catalog: PORTAL_STATES, observed: observed.states || [], selected: watched, markObserved: true });
  buildCheckGroup($('stateChecks'), stateItems, watched);
  $('stateSearch').value = '';
  applyStateFilter();

  const areaItems = mergeOptions({ observed: observed.areas || [], selected: config.areas || [] });
  buildCheckGroup($('areaChecks'), areaItems, config.areas || []);

  const assigneeItems = mergeOptions({ observed: observed.assignees || [], selected: config.assignees || [] });
  const selNorm = new Set((config.assignees || []).map(norm));
  if ((observed.hasUnassigned || selNorm.has(UNASSIGNED_KEY)) && !assigneeItems.some((i) => norm(i.value) === UNASSIGNED_KEY)) {
    assigneeItems.push({ value: UNASSIGNED_LABEL, label: UNASSIGNED_LABEL });
  }
  if (assigneeItems.length) {
    buildCheckGroup($('assigneeChecks'), assigneeItems, config.assignees || []);
  } else {
    const empty = document.createElement('span');
    empty.className = 'hint subtle';
    empty.textContent = 'Aún no se observan asignados en el listado.';
    $('assigneeChecks').replaceChildren(empty);
  }
  $('assigneeSearch').value = '';
  applyAssigneeFilter();

  const f = { nombre: true, area: true, creadoEn: true, asignadoA: true, creadoPor: false, ...(config.fields || {}) };
  $('fFieldNombre').checked = f.nombre !== false;
  $('fFieldArea').checked = f.area !== false;
  $('fFieldCreadoEn').checked = f.creadoEn !== false;
  $('fFieldAsignadoA').checked = f.asignadoA !== false;
  $('fFieldCreadoPor').checked = Boolean(f.creadoPor);
  $('fRefresh').value = String(config.refreshSeconds);
  $('fPoll').value = String(config.pollMinutes);
  $('fMaxAlerts').value = String(config.maxAlertsPerPoll);
  $('fAuto').checked = Boolean(config.autoRefresh);
  $('fBackground').checked = Boolean(config.backgroundRefresh);
  $('fNotif').checked = Boolean(config.notifications);
  $('fSound').checked = Boolean(config.sound);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

async function load(markRead = false) {
  const seq = ++loadSeq;
  try {
    const alarmPromise = chrome.alarms?.get
      ? chrome.alarms.get('s4n:poll').catch(() => null)
      : Promise.resolve(null);
    const [s, alarm] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'S4N_GET_STATE' }),
      alarmPromise,
    ]);
    if (seq !== loadSeq || !s) return;
    nextPollAt = alarm?.scheduledTime || null;
    if (markRead) {
      openedNewRequests = Number(s.newRequests) || 0;
      openedNewIds = new Set(Array.isArray(s.newIds) ? s.newIds.map(String) : []);
    }
    state = s;
    render(s);
    if (markRead && (s.unread > 0 || s.newRequests > 0)) {
      chrome.runtime.sendMessage({ type: 'S4N_MARK_READ' }).catch(() => {});
    }
  } catch (err) {
    $('statusPill').textContent = 'Sin conexión';
    $('statusPill').className = 'pill err';
  }
}

$('btnCheck').addEventListener('click', async () => {
  const btn = $('btnCheck');
  btn.disabled = true;
  $('actionMsg').textContent = 'Solicitando actualización…';
  try {
    const res = await chrome.runtime.sendMessage({ type: 'S4N_FORCE_POLL' });
    $('actionMsg').textContent = res?.opened
      ? 'No había pestaña del portal: se abrió en una pestaña nueva; inicia sesión.'
      : res?.needLogin
        ? 'Inicia sesión en el portal para poder verificar.'
        : res?.ok
          ? 'Actualización solicitada.'
          : 'No se pudo contactar la pestaña del portal.';
  } catch {
    $('actionMsg').textContent = 'Error al solicitar la actualización.';
  }
  btn.disabled = false;
  setTimeout(() => load(false), 2500);
});

$('btnPause').addEventListener('click', async () => {
  if (!state) return;
  await chrome.runtime.sendMessage({ type: 'S4N_TOGGLE_PAUSE', paused: !state.config.paused });
  load(false);
});

for (const id of ['fRefresh', 'fPoll', 'fMaxAlerts', 'fAuto', 'fBackground', 'fNotif', 'fSound', 'fFieldNombre', 'fFieldArea', 'fFieldCreadoEn', 'fFieldAsignadoA', 'fFieldCreadoPor']) {
  $(id).addEventListener('input', () => {
    settingsDirty = true;
  });
}

for (const id of ['areaChecks', 'stateChecks', 'assigneeChecks']) {
  $(id).addEventListener('change', () => {
    settingsDirty = true;
  });
}

$('stateSearch').addEventListener('input', applyStateFilter);
$('stateSearch').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') e.preventDefault();
});

$('assigneeSearch').addEventListener('input', applyAssigneeFilter);
$('assigneeSearch').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') e.preventDefault();
});

$('listSearch').addEventListener('input', () => {
  listFilter = $('listSearch').value;
  listPage = 1;
  if (state) render(state, true);
});

$('btnPrevPage').addEventListener('click', () => {
  if (listPage <= 1) return;
  listPage -= 1;
  if (state) render(state, true);
});

$('btnNextPage').addEventListener('click', () => {
  if (listPage >= pageCount) return;
  listPage += 1;
  if (state) render(state, true);
});

$('pageSize').addEventListener('change', () => {
  const value = Number($('pageSize').value);
  if (Number.isFinite(value) && value > 0) pageSize = value;
  listPage = 1;
  if (state) render(state, true);
});

$('btnStatesAll').addEventListener('click', () => {
  for (const label of $('stateChecks').querySelectorAll('label:not(.hidden) input[type="checkbox"]')) label.checked = true;
  settingsDirty = true;
});

$('btnStatesClear').addEventListener('click', () => {
  for (const label of $('stateChecks').querySelectorAll('label:not(.hidden) input[type="checkbox"]')) label.checked = false;
  settingsDirty = true;
});

$('settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const patch = {
    areas: collectChecked('areaChecks'),
    watchedStates: collectChecked('stateChecks'),
    assignees: collectChecked('assigneeChecks'),
    fields: {
      nombre: $('fFieldNombre').checked,
      area: $('fFieldArea').checked,
      creadoEn: $('fFieldCreadoEn').checked,
      asignadoA: $('fFieldAsignadoA').checked,
      creadoPor: $('fFieldCreadoPor').checked,
    },
    refreshSeconds: Number($('fRefresh').value),
    pollMinutes: Number($('fPoll').value),
    maxAlertsPerPoll: Number($('fMaxAlerts').value),
    autoRefresh: $('fAuto').checked,
    backgroundRefresh: $('fBackground').checked,
    notifications: $('fNotif').checked,
    sound: $('fSound').checked,
  };
  const res = await chrome.runtime.sendMessage({ type: 'S4N_SET_CONFIG', patch });
  if (res?.ok) {
    settingsDirty = false;
    settingsFilled = false;
    $('savedMsg').textContent = res.refreshed ? 'Guardado; actualizando portal…' : 'Guardado';
    setTimeout(() => {
      $('savedMsg').textContent = '';
    }, 1800);
    load(false);
  } else {
    $('savedMsg').textContent = 'No se pudo guardar';
  }
});

$('btnCopyDiag').addEventListener('click', async () => {
  const ok = await copyText($('diagPre').textContent || '');
  $('btnCopyDiag').textContent = ok ? 'Copiado' : 'Error al copiar';
  setTimeout(() => {
    $('btnCopyDiag').textContent = 'Copiar diagnóstico';
  }, 1500);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes['s4n:snapshot'] || changes['s4n:health'] || changes['s4n:config'] || changes['s4n:ui']) load(false);
});

$('appVersion').textContent = chrome.runtime.getManifest().version;

setInterval(() => {
  if (!document.hidden) updateTimers();
}, 1000);

load(true);
