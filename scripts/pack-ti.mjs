import './build-dist.mjs';
import crypto from 'node:crypto';
import { chmod, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipDirectory } from './lib/zip.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const tiDir = path.join(root, 'release', 'ti');
const politicaDir = path.join(tiDir, 'politica');
const defaultBaseUrl = 'https://s4alert.invalid/s4alert/';

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) fail(`argumento no reconocido: ${token}`);
    const eq = token.indexOf('=');
    const name = eq === -1 ? token.slice(2) : token.slice(2, eq);
    const inline = eq === -1 ? undefined : token.slice(eq + 1);
    if (inline !== undefined) args[name] = inline;
    else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) args[name] = argv[++i];
    else args[name] = 'true';
  }
  return args;
}

function normalizeBaseUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    fail(`--base-url no es una URL válida: ${raw}`);
  }
  if (url.protocol !== 'https:') fail('--base-url debe usar https:// (Chrome descarga actualizaciones por HTTPS)');
  if (url.search || url.hash) fail('--base-url no debe incluir query ni fragmento');
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.href;
}

function encodeVarint(value) {
  let v = value;
  const bytes = [];
  do {
    let b = v % 128;
    v = Math.floor(v / 128);
    if (v > 0) b |= 0x80;
    bytes.push(b);
  } while (v > 0);
  return Buffer.from(bytes);
}

function fieldBytes(fieldNumber, bytes) {
  return Buffer.concat([encodeVarint(fieldNumber * 8 + 2), encodeVarint(bytes.length), bytes]);
}

function parseFields(buf) {
  const fields = [];
  let i = 0;
  const readVarint = () => {
    let result = 0;
    let shift = 0;
    while (i < buf.length) {
      const b = buf[i++];
      result += (b & 0x7f) * 2 ** shift;
      if (!(b & 0x80)) return result;
      shift += 7;
      if (shift > 49) throw new Error('varint demasiado largo');
    }
    throw new Error('varint truncado');
  };
  while (i < buf.length) {
    const tag = readVarint();
    const fieldNumber = Math.floor(tag / 8);
    const wireType = tag & 7;
    if (wireType === 0) {
      fields.push({ fieldNumber, value: encodeVarint(readVarint()) });
    } else if (wireType === 2) {
      const length = readVarint();
      if (i + length > buf.length) throw new Error('campo protobuf truncado');
      fields.push({ fieldNumber, value: buf.subarray(i, i + length) });
      i += length;
    } else {
      throw new Error(`wire type no soportado: ${wireType}`);
    }
  }
  return fields;
}

function encodeExtensionId(crxId) {
  return [...crxId.toString('hex')]
    .map((hex) => String.fromCharCode(97 + parseInt(hex, 16)))
    .join('');
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function buildCrx3(zip, privateKey, publicKeyDer) {
  const crxId = crypto.createHash('sha256').update(publicKeyDer).digest().subarray(0, 16);
  const signedHeaderData = fieldBytes(1, crxId);
  const signedSize = Buffer.alloc(4);
  signedSize.writeUInt32LE(signedHeaderData.length, 0);
  const signedPrefix = Buffer.concat([
    Buffer.from('CRX3 SignedData\x00', 'utf8'),
    signedSize,
    signedHeaderData,
  ]);
  const payload = Buffer.concat([signedPrefix, zip]);
  const signature = crypto.sign('sha256', payload, {
    key: privateKey,
    padding: crypto.constants.RSA_PKCS1_PADDING,
  });
  const proof = Buffer.concat([
    fieldBytes(1, publicKeyDer),
    fieldBytes(2, signature),
  ]);
  const header = Buffer.concat([
    fieldBytes(2, proof),
    fieldBytes(10000, signedHeaderData),
  ]);
  const headerSize = Buffer.alloc(4);
  headerSize.writeUInt32LE(header.length, 0);
  return {
    crxId,
    extensionId: encodeExtensionId(crxId),
    crx: Buffer.concat([Buffer.from('Cr24', 'ascii'), Buffer.from([3, 0, 0, 0]), headerSize, header, zip]),
  };
}

function verifyCrx3(crx, expectedZip, publicKey, expectedPublicKeyDer, expectedExtensionId) {
  if (!crx.subarray(0, 4).equals(Buffer.from('Cr24', 'ascii'))) throw new Error('magia CRX inválida');
  if (crx.readUInt32LE(4) !== 3) throw new Error('versión CRX inválida');
  const headerLength = crx.readUInt32LE(8);
  const header = crx.subarray(12, 12 + headerLength);
  const archive = crx.subarray(12 + headerLength);
  if (!archive.equals(expectedZip)) throw new Error('el ZIP del CRX no coincide con el empaquetado');

  const headerFields = parseFields(header);
  const proofField = headerFields.find((f) => f.fieldNumber === 2);
  const signedField = headerFields.find((f) => f.fieldNumber === 10000);
  if (!proofField || !signedField) throw new Error('encabezado CRX3 incompleto');

  const proofFields = parseFields(proofField.value);
  const proofPublicKey = proofFields.find((f) => f.fieldNumber === 1)?.value;
  const signature = proofFields.find((f) => f.fieldNumber === 2)?.value;
  if (!proofPublicKey || !signature) throw new Error('prueba RSA incompleta');
  if (!proofPublicKey.equals(expectedPublicKeyDer)) throw new Error('la clave pública del CRX no coincide');

  const signedFields = parseFields(signedField.value);
  const crxId = signedFields.find((f) => f.fieldNumber === 1)?.value;
  const expectedCrxId = crypto.createHash('sha256').update(expectedPublicKeyDer).digest().subarray(0, 16);
  if (!crxId || !crxId.equals(expectedCrxId)) throw new Error('crx_id no coincide con la clave pública');
  if (encodeExtensionId(crxId) !== expectedExtensionId) throw new Error('extension ID inconsistente');

  const signedSize = Buffer.alloc(4);
  signedSize.writeUInt32LE(signedField.value.length, 0);
  const payload = Buffer.concat([
    Buffer.from('CRX3 SignedData\x00', 'utf8'),
    signedSize,
    signedField.value,
    archive,
  ]);
  const valid = crypto.verify('sha256', payload, {
    key: publicKey,
    padding: crypto.constants.RSA_PKCS1_PADDING,
  }, signature);
  if (!valid) throw new Error('firma CRX3 inválida');
}

const args = parseArgs(process.argv.slice(2));
for (const name of Object.keys(args)) {
  if (!['base-url', 'key'].includes(name)) fail(`opción no reconocida: --${name}`);
}

const baseUrl = normalizeBaseUrl(args['base-url'] || process.env.S4ALERT_UPDATE_BASE_URL || defaultBaseUrl);
const updateUrl = new URL('update.xml', baseUrl).href;

const manifestPath = path.join(dist, 'manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const version = manifest.version;
const crxName = `S4Alert-${version}.crx`;
const crxUrl = new URL(crxName, baseUrl).href;

const keyPath = path.resolve(root, args.key || path.join('release', 'llaves', 'S4Alert.pem'));
const keyDir = path.dirname(keyPath);
const keyBase = path.basename(keyPath, path.extname(keyPath));
const pubPath = path.join(keyDir, `${keyBase}.pub.pem`);
await mkdir(keyDir, { recursive: true });

let privateKey;
let keyCreated = false;
if (existsSync(keyPath)) {
  privateKey = crypto.createPrivateKey(await readFile(keyPath, 'utf8'));
  if (privateKey.asymmetricKeyType !== 'rsa') fail(`la llave ${keyPath} no es RSA`);
} else {
  const pair = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  await writeFile(keyPath, pair.privateKey, { mode: 0o600 });
  await chmod(keyPath, 0o600).catch(() => {});
  privateKey = crypto.createPrivateKey(pair.privateKey);
  keyCreated = true;
}
const publicKey = crypto.createPublicKey(privateKey);
if (!existsSync(pubPath)) {
  await writeFile(pubPath, publicKey.export({ type: 'spki', format: 'pem' }), { mode: 0o644 });
}
const publicKeyDer = publicKey.export({ type: 'spki', format: 'der' });

manifest.update_url = updateUrl;
const { buffer: zip, count } = await zipDirectory(dist, {
  overrides: { 'manifest.json': Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`) },
});

const { extensionId, crx } = buildCrx3(zip, privateKey, publicKeyDer);
verifyCrx3(crx, zip, publicKey, publicKeyDer, extensionId);

await mkdir(politicaDir, { recursive: true });
for (const name of await readdir(tiDir)) {
  if (/^S4Alert-.*\.crx$/i.test(name)) await rm(path.join(tiDir, name), { force: true });
}

const crxPath = path.join(tiDir, crxName);
await writeFile(crxPath, crx);

const updateXml = `<?xml version="1.0" encoding="UTF-8"?>
<gupdate xmlns="http://www.google.com/update2/response" protocol="2.0">
  <app appid="${escapeXml(extensionId)}">
    <updatecheck codebase="${escapeXml(crxUrl)}" version="${escapeXml(version)}" />
  </app>
</gupdate>
`;
await writeFile(path.join(tiDir, 'update.xml'), updateXml);

await writeFile(path.join(tiDir, 'extension-id.txt'), `${extensionId}\n`);
const extensionSettings = {
  [extensionId]: {
    installation_mode: 'force_installed',
    update_url: updateUrl,
    override_update_url: true,
  },
};
await writeFile(
  path.join(politicaDir, 'ExtensionSettings.json'),
  `${JSON.stringify(extensionSettings, null, 2)}\n`,
);
await writeFile(
  path.join(politicaDir, 'ExtensionInstallForcelist.txt'),
  `${extensionId};${updateUrl}\n`,
);

const sha256 = crypto.createHash('sha256').update(crx).digest('hex');
console.log(`${keyCreated ? 'Llave creada' : 'Llave reutilizada'}: ${keyPath}`);
console.log(`ID de extensión: ${extensionId}`);
console.log(`CRX listo: ${crxPath} (${count} archivos, ${(crx.length / 1024).toFixed(1)} KB, sha256 ${sha256})`);
console.log(`update.xml: ${path.join(tiDir, 'update.xml')} (codebase=${crxUrl})`);
console.log(`Política: ${politicaDir}`);
if (new URL(baseUrl).hostname.endsWith('.invalid')) {
  console.warn('AVISO: se usó la URL de ejemplo https://s4alert.invalid/. Reejecuta con --base-url https://tu-servidor/ruta/ antes de desplegar.');
}
