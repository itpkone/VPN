import { createHash, createPrivateKey, sign } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';

const [version, installerPath, keyPath, output = 'latest.json', minimumVersion] = process.argv.slice(2);
if (!/^(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){2}$/.test(version ?? '') ||
    version.split('.').some(part => Number(part) > 2147483647) || !installerPath || !keyPath) {
  throw new Error('Usage: node sign-update.mjs <major.minor.patch> <installer.exe> <private-key.pem> [latest.json] [minimum-version]');
}

const installer = basename(installerPath);
const { size } = await stat(installerPath);
const maximumMiB = installer.endsWith('.dmg') ? 256 : 512;
if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.(exe|dmg)$/.test(installer) || size < 1 || size > maximumMiB * 1024 * 1024) {
  throw new Error('Invalid installer name or size.');
}

const key = createPrivateKey(await readFile(keyPath));
if (key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails.modulusLength < 2048) {
  throw new Error('Use an RSA key of at least 2048 bits.');
}

const hash = createHash('sha256');
for await (const chunk of createReadStream(installerPath)) {
  hash.update(chunk);
}

if (minimumVersion !== undefined) {
  const parse = value => value.split('.').map(Number);
  const minimum = parse(minimumVersion);
  const latest = parse(version);
  const mismatch = minimum.findIndex((part, index) => part !== latest[index]);
  if (!/^(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){2}$/.test(minimumVersion) ||
      (mismatch >= 0 && minimum[mismatch] > latest[mismatch])) {
    throw new Error('Minimum version must be a three-part version no higher than the release.');
  }
}

const payload = Buffer.from(JSON.stringify({ Version: version, Installer: installer, Sha256: hash.digest('hex'), Size: size, MinimumVersion: minimumVersion }));
const manifest = {
  Payload: payload.toString('base64'),
  Signature: sign('sha256', payload, key).toString('base64')
};

await writeFile(output, JSON.stringify(manifest) + '\n', { flag: 'wx' });
