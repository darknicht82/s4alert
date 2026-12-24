(() => {
  'use strict';

  if (window.__s4notiInjected) return;
  window.__s4notiInjected = true;

  const ORIGIN = 'https://portaldesolicitudes.utel.edu.mx';
  const REQUESTS_PATH = '/requests';
  const CONFIG_KEY = 's4n:config';
  const DEFAULTS = {
    watchedStates: ['Abierto', 'Asignado', 'Abierto y asignado', 'Abierto y en atención'],
    areas: ['WFM GM'],
    assignees: [],
    refreshSeconds: 30,
    notifications: true,
    autoRefresh: true,
    backgroundRefresh: true,
    paused: false,
  };

  let cfg = { ...DEFAULTS };
  let tabPaused = false;
  let refreshAt = 0;
  let lastSentKey = '';
  let sentExpired = false;
  let tableSeen = false;

  const ALL_FILTER = /^(todas?|todos)\b/;
  const PLACEHOLDER_FILTER = /^(selecciona|seleccione|estado|estados|area|areas|solicitud|solicitudes|filtrar|buscar)\b/;

  function filterDebug() {
    const controls = [];
    for (const el of document.querySelectorAll('select, [role="combobox"], [role="listbox"], [aria-haspopup="listbox"], button, [role="button"]')) {
      const t = norm(el.textContent).slice(0, 60);
      if (!t) continue;
      if (!controls.includes(t)) controls.push(t);
      if (controls.length >= 20) break;
    }
    const inputs = [];
    for (const input of document.querySelectorAll('input')) {
      const label = norm(`${input.placeholder || ''} ${input.getAttribute('aria-label') || ''}`).slice(0, 40);
      const hasValue = Boolean(String(input.value || '').trim());
      const type = (input.type || 'text').toLowerCase();
      const isTextLike = type === 'text' || type === 'search';
      if (!label.includes('buscar') && !(hasValue && isTextLike)) continue;
      inputs.push({ placeholder: label, hasValue, type });
      if (inputs.length >= 8) break;
    }
    return { controls, inputs };
  }

  function dropdownText(el) {
    if (el.tagName === 'SELECT') {
      const opt = el.options && el.options[el.selectedIndex];
      return norm(opt ? opt.textContent : '').slice(0, 60);
    }
    return norm(el.textContent).slice(0, 60);
  }

  function isFilterControl(el) {
    const desc = norm(
      [el.getAttribute('aria-label'), el.id, el.name, el.getAttribute('data-testid'), typeof el.className === 'string' ? el.className : '']
        .filter(Boolean)
        .join(' '),
    ).slice(0, 160);
    if (/(estado|estatus|area|solicitud|filter|filtrar)/.test(desc)) return true;
    if (el.tagName === 'SELECT') {
      const opts = norm(Array.from(el.options || []).map((o) => o.textContent).join(' ')).slice(0, 400);
      if (/(todos los estados|todas las solicitudes|todas las areas|estado|estatus)/.test(opts)) return true;
    }
    return false;
  }

  function viewIsFiltered() {
    for (const input of document.querySelectorAll('input')) {
      const value = String(input.value || '').trim();
      if (!value) continue;
      const type = (input.type || 'text').toLowerCase();
      const label = norm(`${input.placeholder || ''} ${input.getAttribute('aria-label') || ''}`);
      if (type === 'search' || label.includes('buscar') || label.includes('filtrar')) return true;
    }
    const watched = (cfg.watchedStates || []).map(norm);
    for (const el of document.querySelectorAll('select, [role="combobox"], [aria-haspopup="listbox"]')) {
      const t = dropdownText(el);
      if (!t || ALL_FILTER.test(t) || PLACEHOLDER_FILTER.test(t)) continue;
      if (watched.includes(t) || isFilterControl(el)) return true;
    }
    for (const el of document.querySelectorAll('button, [role="button"]')) {
      const t = norm(el.textContent).slice(0, 60);
      if (t && watched.includes(t)) return true;
    }
    return false;
  }

  const norm = (v) =>
    String(v ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();

  function isOnRequests() {
    if (location.origin !== ORIGIN) return false;
    return location.pathname.replace(/\/+$/, '') === REQUESTS_PATH;
  }

  function requestUrlFor(id) {
    return `${ORIGIN}${REQUESTS_PATH}/${encodeURIComponent(id)}`;
  }

  function loadConfig() {
    try {
      chrome.storage.local.get(CONFIG_KEY, (data) => {
        if (chrome.runtime.lastError) return;
        cfg = { ...DEFAULTS, ...(data && data[CONFIG_KEY] ? data[CONFIG_KEY] : {}) };
        scheduleChip();
      });
    } catch {}
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[CONFIG_KEY]) {
      cfg = { ...DEFAULTS, ...(changes[CONFIG_KEY].newValue || {}) };
      refreshAt = 0;
      scheduleChip();
    }
  });

  function headerIndex(headers, test, exclude) {
    for (let i = 0; i < headers.length; i++) {
      if (exclude && exclude(headers[i])) continue;
      if (test(headers[i])) return i;
    }
    return -1;
  }

  function cellList(row) {
    if (!row || !row.children) return [];
    const tagged = Array.from(row.children).filter((c) => {
      const role = c.getAttribute('role');
      return c.tagName === 'TD' || c.tagName === 'TH' || role === 'gridcell' || role === 'columnheader';
    });
    return tagged.length ? tagged : Array.from(row.children).filter((c) => c.tagName !== 'SCRIPT' && c.tagName !== 'STYLE');
  }

  function headerMapping(headers) {
    const idx = {
      id: headerIndex(headers, (h) => h.includes('tramite')),
      nombre: headerIndex(headers, (h) => h.includes('nombre')),
      area: headerIndex(headers, (h) => h === 'area' || h.startsWith('area')),
      estado: headerIndex(headers, (h) => h === 'estado' || h.startsWith('estado')),
      fecha: headerIndex(headers, (h) => h.includes('fecha')),
      creadoPor: headerIndex(headers, (h) => h.includes('creado') && h.includes('por')),
      asignado: headerIndex(headers, (h) => h.includes('asignado')),
    };
    if (idx.id < 0) idx.id = headerIndex(headers, (h) => h.includes('#'));
    return idx;
  }

  function parseHeaderRow(cells) {
    const headers = cells.map((c) => norm(c.textContent));
    if (!headers.some((h) => h.includes('tramite') || h.includes('solicitud'))) return null;
    const idx = headerMapping(headers);
    if (idx.id < 0 || idx.estado < 0) return null;
    return { headers, idx };
  }

  function rowsUnder(headerRow) {
    const table = headerRow.closest('table');
    if (table) {
      const body = Array.from(table.querySelectorAll('tbody tr'));
      const pool = body.length ? body : Array.from(table.querySelectorAll('tr'));
      return pool.filter((tr) => tr !== headerRow && !tr.querySelector('th'));
    }
    const parent = headerRow.parentElement;
    if (!parent) return [];
    return Array.from(parent.children).filter((el) => el !== headerRow && cellList(el).length >= 3);
  }

  function recordsFromRows(rows, idx) {
    const records = [];
    for (const tr of rows) {
      const cells = cellList(tr);
      if (cells.length < 3) continue;
      const idCell = cells[idx.id] || cells[0];
      const idText = (idCell.textContent || '').trim();
      const anchor = idCell.querySelector('a[href]') || tr.querySelector('a[href]');
      const href = anchor ? anchor.getAttribute('href') : '';
      const idMatch = /(\d{4,})/.exec(idText) || /requests\/(\d+)/.exec(href || '');
      if (!idMatch) continue;
      const id = idMatch[1];
      let url = requestUrlFor(id);
      if (href && href !== '#') {
        try {
          const u = new URL(href, location.href);
          if (u.origin === ORIGIN && !/\/requests\/?$/i.test(u.pathname)) url = u.href;
        } catch {}
      }
      records.push({
        id,
        nombre: idx.nombre >= 0 ? textOf(cells[idx.nombre]) : '',
        area: idx.area >= 0 ? textOf(cells[idx.area]) : '',
        estado: textOf(cells[idx.estado]),
        creadoEn: idx.fecha >= 0 ? textOf(cells[idx.fecha]) : '',
        creadoPor: idx.creadoPor >= 0 && idx.creadoPor < cells.length ? textOf(cells[idx.creadoPor]) : '',
        asignadoA: idx.asignado >= 0 && idx.asignado < cells.length ? textOf(cells[idx.asignado]) : '',
        url,
      });
    }
    return records;
  }

  function isNumericIdEl(el) {
    return /^\d{5,15}$/.test(String(el.textContent || '').replace(/\s+/g, ''));
  }

  function numericIdElements(scopeEl) {
    const primary = Array.from(document.querySelectorAll('a, [role="link"], button')).filter(isNumericIdEl);
    if (primary.length) return primary;
    const root = scopeEl || document;
    const out = [];
    for (const el of root.querySelectorAll('span, td, div, p, strong')) {
      if (el.children.length) continue;
      if (!isNumericIdEl(el)) continue;
      out.push(el);
      if (out.length >= 300) break;
    }
    return out;
  }

  function rowForIdElement(el) {
    let cur = el;
    for (let depth = 0; depth < 6 && cur && cur.parentElement; depth++) {
      const parent = cur.parentElement;
      const kids = Array.from(parent.children).filter((c) => c.nodeType === 1);
      if (kids.length >= 4 && kids.length <= 16) {
        const withText = kids.filter((c) => textOf(c).length > 0);
        if (withText.length >= 4) return { row: parent, idCell: cur };
      }
      cur = parent;
    }
    return null;
  }

  function centerX(el) {
    const r = el.getBoundingClientRect();
    return { cx: r.left + r.width / 2, width: r.width };
  }

  function headerPositions(headerEls) {
    const positions = [];
    for (const el of headerEls) {
      const { cx, width } = centerX(el);
      if (width <= 0) continue;
      positions.push({ h: norm(el.textContent), cx });
    }
    return positions;
  }

  function mapByX(positions, cells) {
    const idx = { id: -1, nombre: -1, creadoPor: -1, area: -1, estado: -1, fecha: -1, asignado: -1 };
    if (!positions.length) return idx;
    const cellPos = cells.map((c) => centerX(c).cx);
    const pick = (pred) => {
      for (const hp of positions) {
        if (!pred(hp.h)) continue;
        let best = -1;
        let bestDist = Infinity;
        cellPos.forEach((cx, ci) => {
          const d = Math.abs(cx - hp.cx);
          if (d < bestDist) {
            bestDist = d;
            best = ci;
          }
        });
        if (best >= 0 && bestDist <= 140) return best;
      }
      return -1;
    };
    idx.id = pick((h) => h.includes('tramite'));
    idx.nombre = pick((h) => h.includes('nombre'));
    idx.area = pick((h) => h === 'area' || h.startsWith('area'));
    idx.estado = pick((h) => h === 'estado' || h.startsWith('estado'));
    idx.fecha = pick((h) => h.includes('fecha'));
    idx.creadoPor = pick((h) => h.includes('creado') && h.includes('por'));
    idx.asignado = pick((h) => h.includes('asignado'));
    return idx;
  }

  function scanNumericRows(headerEls, scopeEl) {
    const idEls = numericIdElements(scopeEl);
    if (!idEls.length) return [];
    const positions = headerPositions(headerEls);
    const records = [];
    const seen = new Set();
    for (const idEl of idEls) {
      const id = String(idEl.textContent || '').replace(/\s+/g, '');
      if (!/^\d{5,15}$/.test(id) || seen.has(id)) continue;
      const located = rowForIdElement(idEl);
      if (!located) continue;
      const cells = Array.from(located.row.children).filter((c) => c.nodeType === 1);
      if (cells.length < 4) continue;
      let idx = mapByX(positions, cells);
      const mappedOk =
        idx.id >= 0 &&
        idx.estado >= 0 &&
        idx.id < cells.length &&
        idx.estado < cells.length &&
        textOf(cells[idx.estado]) &&
        /\d/.test(textOf(cells[idx.id]));
      if (!mappedOk) {
        const idIdx = cells.findIndex((c) => c === located.idCell || c.contains(idEl));
        if (idIdx < 0 || idIdx + 4 >= cells.length) continue;
        idx = {
          id: idIdx,
          nombre: idIdx + 1 < cells.length ? idIdx + 1 : -1,
          creadoPor: idIdx + 2 < cells.length ? idIdx + 2 : -1,
          area: idIdx + 3 < cells.length ? idIdx + 3 : -1,
          estado: idIdx + 4,
          fecha: idIdx + 5 < cells.length ? idIdx + 5 : -1,
          asignado: idIdx + 7 < cells.length ? idIdx + 7 : -1,
        };
      }
      const estado = textOf(cells[idx.estado]);
      if (!estado) continue;
      const rowText = cells.map((c) => textOf(c)).join(' ');
      if (!/\d{4}-\d{2}-\d{2}/.test(rowText)) continue;
      const fecha = idx.fecha >= 0 && idx.fecha < cells.length ? textOf(cells[idx.fecha]) : '';
      const nombre = idx.nombre >= 0 && idx.nombre < cells.length ? textOf(cells[idx.nombre]) : '';
      const area = idx.area >= 0 && idx.area < cells.length ? textOf(cells[idx.area]) : '';
      const creadoPor = idx.creadoPor >= 0 && idx.creadoPor < cells.length ? textOf(cells[idx.creadoPor]) : '';
      const asignadoA = idx.asignado >= 0 && idx.asignado < cells.length ? textOf(cells[idx.asignado]) : '';
      const linkEl = idEl.closest('a[href]') || located.idCell.querySelector('a[href]');
      const href = linkEl ? linkEl.getAttribute('href') || '' : '';
      let url = requestUrlFor(id);
      if (href && href !== '#') {
        try {
          const u = new URL(href, location.href);
          if (u.origin === ORIGIN && !/\/requests\/?$/i.test(u.pathname)) url = u.href;
        } catch {}
      }
      records.push({ id, nombre, area, estado, creadoEn: fecha, creadoPor, asignadoA, url });
      seen.add(id);
    }
    return records;
  }

  function findTable() {
    const candidates = [];
    const seen = new Set();
    const tryRow = (row) => {
      if (!row || seen.has(row)) return;
      const cells = cellList(row);
      if (cells.length < 3) return;
      if (!parseHeaderRow(cells)) return;
      seen.add(row);
      candidates.push(row);
    };
    const rowOf = (cell) => cell.closest('tr') || cell.closest('[role="row"]') || cell.parentElement;
    for (const cell of document.querySelectorAll('th, [role="columnheader"]')) {
      tryRow(rowOf(cell));
    }
    if (!candidates.length) {
      for (const cell of document.querySelectorAll('td, [role="gridcell"]')) {
        const t = norm(cell.textContent);
        if (t.length > 30 || !(t === 'estado' || t.startsWith('estado '))) continue;
        tryRow(rowOf(cell));
      }
    }
    let headerOnly = false;
    for (const row of candidates) {
      const headerCells = cellList(row);
      const parsed = parseHeaderRow(headerCells);
      if (!parsed) continue;
      const records = recordsFromRows(rowsUnder(row), parsed.idx);
      if (records.length) return { found: true, records };
      headerOnly = true;
      const scope = row.parentElement?.parentElement || row.parentElement || document;
      const scanned = scanNumericRows(headerCells, scope);
      if (scanned.length) return { found: true, records: scanned };
    }
    if (!headerOnly) {
      const scanned = scanNumericRows([], document);
      if (scanned.length) return { found: true, records: scanned };
    }
    if (headerOnly) return { found: true, records: [] };
    return { found: false, records: [] };
  }

  function rowScanDebug() {
    const out = { numericIdElements: 0 };
    try {
      const idEls = numericIdElements();
      out.numericIdElements = idEls.length;
      if (!idEls.length) return out;
      const located = rowForIdElement(idEls[0]);
      if (!located) return out;
      const kids = Array.from(located.row.children).filter((c) => c.nodeType === 1);
      out.rowTag = located.row.tagName.toLowerCase();
      out.rowCells = kids.length;
      out.cellTags = kids.slice(0, 10).map((c) => c.tagName.toLowerCase());
    } catch {}
    return out;
  }

  function scrapeDebug() {
    const out = {
      path: location.pathname,
      tables: document.querySelectorAll('table').length,
      roleRows: document.querySelectorAll('[role="row"]').length,
      headerCells: [],
      anchors: 0,
      anchorSample: '',
      rowScan: rowScanDebug(),
      filters: filterDebug(),
    };
    try {
      const headers = Array.from(document.querySelectorAll('th, [role="columnheader"]'))
        .map((c) => norm(c.textContent).slice(0, 40))
        .filter(Boolean);
      out.headerCells = Array.from(new Set(headers)).slice(0, 12);
      const links = Array.from(document.querySelectorAll('a[href*="/requests/"]'));
      out.anchors = links.length;
      const idAnchor = numericIdElements()
        .map((el) => el.closest('a[href]'))
        .find(Boolean);
      const sampleLink = idAnchor || links[0];
      if (sampleLink) out.anchorSample = String(sampleLink.getAttribute('href') || '').replace(/\d+/g, '#');
    } catch {}
    return out;
  }

  function textOf(el) {
    return String(el && el.textContent ? el.textContent : '').replace(/\s+/g, ' ').trim();
  }

  function collectEndpoints() {
    try {
      const out = new Set();
      for (const e of performance.getEntriesByType('resource')) {
        if (e.initiatorType !== 'fetch' && e.initiatorType !== 'xmlhttprequest') continue;
        try {
          const u = new URL(e.name, location.href);
          if (u.origin !== ORIGIN) continue;
          if (/\.(js|css|png|jpe?g|svg|woff2?|ico)$/i.test(u.pathname)) continue;
          out.add(u.pathname + (u.search ? '?…' : ''));
        } catch {}
        if (out.size >= 40) break;
      }
      return Array.from(out);
    } catch {
      return [];
    }
  }

  function sendSnapshot(force = false) {
    const { found, records } = findTable();
    if (!found) return false;
    tableSeen = true;
    const filtered = viewIsFiltered();
    const key = JSON.stringify(filtered ? { filtered: true } : records);
    if (!force && key === lastSentKey) return true;
    lastSentKey = key;
    try {
      chrome.runtime
        .sendMessage({
          type: 'S4N_SNAPSHOT',
          records: filtered ? [] : records,
          meta: { tableFound: true, filtered, capturedAt: new Date().toISOString(), pageUrl: location.href, endpoints: collectEndpoints(), debug: scrapeDebug() },
        })
        .catch(() => {});
    } catch {}
    return true;
  }

  function waitForTable() {
    if (!isOnRequests()) {
      maybeSessionExpired();
      return;
    }
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (sendSnapshot(true)) {
        clearInterval(timer);
        return;
      }
      if (tries > 40) {
        clearInterval(timer);
        if (looksLikeLogin()) {
          maybeSessionExpired();
          return;
        }
        try {
          chrome.runtime
            .sendMessage({ type: 'S4N_SNAPSHOT', records: [], meta: { tableFound: false, pageUrl: location.href, debug: scrapeDebug() } })
            .catch(() => {});
        } catch {}
      }
    }, 700);
  }

  let mutationTimer = 0;
  function onMutations() {
    if (!isOnRequests() || cfg.paused) return;
    if (document.visibilityState !== 'visible') return;
    clearTimeout(mutationTimer);
    mutationTimer = setTimeout(() => {
      if (document.visibilityState === 'visible' && !cfg.paused) sendSnapshot(false);
    }, 2000);
  }

  function isEditing() {
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return true;
    if (el && el.isContentEditable) return true;
    return Boolean(document.querySelector('[role="dialog"][aria-modal="true"], dialog[open]'));
  }

  function doReload() {
    const last = Number(sessionStorage.getItem('s4n:lastReload') || 0);
    if (Date.now() - last < 4000) return false;
    sessionStorage.setItem('s4n:lastReload', String(Date.now()));
    location.reload();
    return true;
  }

  async function handleRefresh(reason) {
    if (!isOnRequests()) return { ok: false, reason: 'not-requests' };
    const immediate = reason === 'manual' || reason === 'config';
    if (cfg.paused && !immediate) return { ok: false, reason: 'paused' };
    if (reason === 'background' && !cfg.backgroundRefresh) return { ok: false, reason: 'disabled' };
    if (!immediate && isEditing()) return { ok: false, reason: 'editing' };
    return { ok: doReload() };
  }

  function pageKind() {
    if (isOnRequests()) return 'requests';
    if (looksLikeLogin()) return 'login';
    return 'other';
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return false;
    if (message.type === 'S4N_PING') {
      sendResponse({ ok: true, page: pageKind() });
      return false;
    }
    if (message.type === 'S4N_REFRESH') {
      handleRefresh(message.reason || 'background').then(sendResponse);
      return true;
    }
    if (message.type === 'S4N_SCRAPE') {
      const scraped = findTable();
      const ok = scraped.found;
      if (ok) sendSnapshot(true);
      sendResponse({ ok, found: ok, count: scraped.records.length, debug: scrapeDebug() });
      return false;
    }
    return false;
  });

  let chipHost = null;
  let chipRoot = null;
  let chipText = null;
  let chipBtn = null;

  function ensureChip() {
    if (chipHost || !document.documentElement) return;
    chipHost = document.createElement('div');
    chipHost.id = 's4noti-chip-host';
    chipHost.style.all = 'initial';
    chipRoot = chipHost.attachShadow({ mode: 'open' });
    chipRoot.innerHTML = `
      <style>
        :host { all: initial; }
        .chip {
          position: fixed; right: 14px; bottom: 14px; z-index: 2147483647;
          display: flex; align-items: center; gap: 8px;
          background: #253a73; color: #fff; font: 12px/1.2 "Segoe UI", system-ui, sans-serif;
          padding: 7px 10px; border-radius: 999px; box-shadow: 0 2px 10px rgba(0,0,0,.28);
          opacity: .92;
        }
        button {
          all: unset; cursor: pointer; font: inherit; font-weight: 600;
          background: rgba(255,255,255,.18); padding: 2px 8px; border-radius: 999px;
        }
        button:hover { background: rgba(255,255,255,.3); }
      </style>
      <div class="chip"><span class="txt"></span><button type="button"></button></div>`;
    chipText = chipRoot.querySelector('.txt');
    chipBtn = chipRoot.querySelector('button');
    chipBtn.addEventListener('click', () => {
      tabPaused = !tabPaused;
      refreshAt = 0;
      renderChip();
    });
    document.documentElement.appendChild(chipHost);
  }

  function renderChip(remainMs) {
    if (!isOnRequests()) {
      if (chipHost && chipHost.style.display !== 'none') chipHost.style.display = 'none';
      return;
    }
    ensureChip();
    if (!chipHost || !chipText || !chipBtn) return;
    if (chipHost.style.display === 'none') chipHost.style.display = '';
    let text;
    let btn = '';
    let btnHidden = true;
    if (cfg.paused) {
      text = 'S4Alert · pausado';
    } else if (tabPaused) {
      text = 'S4Alert · auto-refresco en pausa';
      btn = 'Reanudar';
      btnHidden = false;
    } else if (document.visibilityState !== 'visible' || !cfg.autoRefresh) {
      text = 'S4Alert · activo';
      btn = 'Pausar';
      btnHidden = false;
    } else {
      const secs = Math.max(0, Math.ceil((remainMs ?? cfg.refreshSeconds * 1000) / 1000));
      text = `S4Alert · actualiza en ${secs} s`;
      btn = 'Pausar';
      btnHidden = false;
    }
    if (chipText.textContent !== text) chipText.textContent = text;
    if (chipBtn.textContent !== btn) chipBtn.textContent = btn;
    const display = btnHidden ? 'none' : '';
    if (chipBtn.style.display !== display) chipBtn.style.display = display;
  }

  function scheduleChip() {
    refreshAt = 0;
    renderChip();
  }

  function tick() {
    if (!isOnRequests()) {
      maybeSessionExpired();
      renderChip();
      return;
    }
    sentExpired = false;
    const active = cfg.autoRefresh && !cfg.paused && !tabPaused && document.visibilityState === 'visible';
    if (!active) {
      refreshAt = 0;
      renderChip();
      return;
    }
    if (!refreshAt) refreshAt = Date.now() + cfg.refreshSeconds * 1000;
    const remain = refreshAt - Date.now();
    if (remain <= 0) {
      if (isEditing()) {
        refreshAt = Date.now() + 5000;
      } else if (doReload()) {
        return;
      } else {
        refreshAt = Date.now() + 5000;
      }
    }
    renderChip(Math.max(0, refreshAt - Date.now()));
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    const style = getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
  }

  function looksLikeLogin() {
    if (/\/(login|signin|sign-in|auth|sso)(\/|$)/i.test(location.pathname)) return true;
    for (const input of document.querySelectorAll('input[type="password"]')) {
      if (isVisible(input)) return true;
    }
    return false;
  }

  function maybeSessionExpired() {
    if (sentExpired) return;
    if (!looksLikeLogin()) return;
    sentExpired = true;
    try {
      chrome.runtime.sendMessage({ type: 'S4N_SESSION_EXPIRED' }).catch(() => {});
    } catch {}
  }

  document.addEventListener('visibilitychange', () => {
    clearTimeout(mutationTimer);
    refreshAt = 0;
    renderChip();
  });

  loadConfig();
  setInterval(tick, 1000);
  try {
    chrome.runtime.sendMessage({ type: 'S4N_CONTENT_READY', page: pageKind(), path: location.pathname }).catch(() => {});
  } catch {}

  if (isOnRequests()) {
    waitForTable();
    const startObserver = () => {
      if (!document.body) return;
      const observer = new MutationObserver(onMutations);
      observer.observe(document.body, { childList: true, subtree: true });
    };
    if (document.body) startObserver();
    else document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  } else {
    maybeSessionExpired();
  }
})();
