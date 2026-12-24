const DAY_MS = 24 * 60 * 60 * 1000;

export function pruneSnapshot(snapshot, now = Date.now(), { maxAgeDays = 14 } = {}) {
  const out = {};
  for (const [id, rec] of Object.entries(snapshot || {})) {
    if (rec.match) {
      out[id] = rec;
      continue;
    }
    const last = Date.parse(rec.lastSeenAt || rec.firstSeenAt || '');
    if (Number.isFinite(last) && now - last > maxAgeDays * DAY_MS) continue;
    out[id] = rec;
  }
  return out;
}

export function pruneLog(log, now = Date.now(), { maxEntries = 500, maxAgeDays = 30 } = {}) {
  const cutoff = now - maxAgeDays * DAY_MS;
  const kept = (log || []).filter((entry) => {
    const t = Date.parse(entry?.at || '');
    return Number.isFinite(t) && t >= cutoff;
  });
  return kept.length > maxEntries ? kept.slice(kept.length - maxEntries) : kept;
}
