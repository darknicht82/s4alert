export const PORTAL_ORIGIN = 'https://portaldesolicitudes.utel.edu.mx';
export const REQUESTS_PATH = '/requests';

export function buildRequestUrl(id) {
  return `${PORTAL_ORIGIN}${REQUESTS_PATH}/${encodeURIComponent(String(id ?? '').trim())}`;
}

export function portalHomeUrl() {
  return `${PORTAL_ORIGIN}${REQUESTS_PATH}`;
}

export function isPortalUrl(url) {
  try {
    const u = new URL(url);
    return u.origin === PORTAL_ORIGIN;
  } catch {
    return false;
  }
}

export function isRequestsUrl(url) {
  try {
    const u = new URL(url);
    return u.origin === PORTAL_ORIGIN && u.pathname.startsWith(REQUESTS_PATH);
  } catch {
    return false;
  }
}
