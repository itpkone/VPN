import { createHash, randomUUID, sign } from 'node:crypto';
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { model, Schema } from 'mongoose';
import { authMiddleware, requireRole } from '../middlewares/auth';

const Release = model('WindowsRelease', new Schema({
    _id: String, version: String, minimum: String, notes: String, installer: String,
    payload: String, signature: String, revision: Number,
    previousRelease: {
        version: String, minimum: String, notes: String, installer: String,
        payload: String, signature: String,
    },
}));
const limit = 95 * 1024 * 1024;

async function storeInstaller(directory: string, installer: string, bytes: Buffer) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const path = join(directory, installer);
    const temp = path + '.part';
    try {
        await writeFile(temp, bytes, { flag: 'wx', mode: 0o600 });
        await rename(temp, path);
    } catch (error) {
        await unlink(temp).catch(() => {});
        throw error;
    }
}

function versionNumber(version: string) {
    if (!/^[1-9]\d{0,3}\.(0|[1-9]\d{0,3})$/.test(version)) return NaN;
    const [major, minor] = version.split('.').map(Number);
    return major * 10000 + minor;
}

function isInstaller(bytes: Buffer, mac: boolean) {
    if (mac) return bytes.length >= 512 && bytes.subarray(-512, -508).toString() === 'koly';
    return bytes.length >= 64 && bytes.readUInt16LE(0) === 0x5a4d &&
        bytes.subarray(bytes.readUInt32LE(60), bytes.readUInt32LE(60) + 4).toString() === 'PE\0\0';
}

export default async function clientUpdates(app: FastifyInstance, options: { platform: 'mac' | 'windows' }) {
    const mac = options.platform === 'mac';
    const channel = mac ? 'mac-arm64' : 'win-x64';
    const directory = mac ? process.env.MAC_RELEASE_DIR || '/root/PKONE/Release/mac'
        : process.env.WINDOWS_RELEASE_DIR || '/root/PKONE/Release/windows';
    const keyPath = mac ? process.env.MAC_UPDATE_KEY_PATH || '/etc/pkone/mac-update.pem'
        : process.env.WINDOWS_UPDATE_KEY_PATH || '/etc/pkone/windows-update.pem';
    const installerName = mac ? /^PKONE_Proxy_[a-f0-9-]{36}\.dmg$/ : /^(?:OKProxy|PKONE_Proxy)_[a-f0-9-]{36}\.exe$/;
    const filename = (version: string) => mac ? `PKONE_Proxy_v${version}_macOS-arm64.dmg`
        : `PKONE_Proxy_Setup_v${version}_win-x64.exe`;
    const devOnly = [authMiddleware, requireRole('dev')];
    app.get('/manifest.json', async (_, reply) => {
        reply.header('Cache-Control', 'no-store');
        const release = await Release.findById(channel).lean();
        if (!release) return reply.code(204).send();
        return { Payload: release.payload, Signature: release.signature };
    });

    app.get<{ Params: { file: string } }>('/:file', async (req, reply) => {
        const { file } = req.params;
        if (!installerName.test(file)) return reply.code(404).send();
        return reply.type('application/octet-stream').send(createReadStream(join(directory, file)));
    });

    app.get('/latest', async (_, reply) => {
        const current = await Release.findById(channel, 'version installer').lean();
        if (!current?.installer || !installerName.test(current.installer) ||
            !current.version || !versionNumber(current.version)) return reply.code(404).send();
        reply.header('Cache-Control', 'no-store');
        reply.header('Content-Disposition', `attachment; filename="${filename(current.version)}"`);
        return reply.type('application/octet-stream').send(createReadStream(join(directory, current.installer)));
    });

    app.get('/current', { preHandler: devOnly }, async (_, reply) => {
        const current = await Release.findById(channel, 'version minimum notes revision').lean();
        return reply.success(current);
    });

    app.post('/publish', { preHandler: devOnly, bodyLimit: limit + 65536 }, async (req, reply) => {
        const form = await req.file({ limits: { fileSize: limit, files: 1, fields: 4 } });
        if (!form) return reply.error('Choose an installer.');
        const bytes = await form.toBuffer();
        const field = (name: string) => {
            const part = form.fields[name];
            return part && 'value' in part ? String(part.value).trim() : '';
        };
        const version = field('version');
        const minimum = field('minimum');
        const notes = field('notes');
        // Snapshot before reading the revision. A later publisher's winning installer
        // cannot be in this snapshot: it must read our new revision before writing it.
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const candidates = (await readdir(directory, { withFileTypes: true }))
            .filter(entry => entry.isFile() && (installerName.test(entry.name) ||
                (mac && /^mac-\d+\.\d+\.dmg$/.test(entry.name))))
            .map(entry => entry.name);
        const previous = await Release.findById(channel).lean();
        const revision = previous?.revision ?? 0;
        if (field('revision') !== String(revision)) return reply.error('Refresh release settings.', 409);
        if (!(versionNumber(minimum) <= versionNumber(version))) {
            return reply.error('Enter valid versions. Minimum version must be at or below the release version.');
        }
        if (notes.length > 1000) {
            return reply.error('Release notes must be 1,000 characters or fewer.');
        }
        if (form.filename !== filename(version) || !isInstaller(bytes, mac)) {
            return reply.error('Choose a valid ' + filename(version));
        }
        const installer = 'PKONE_Proxy_' + randomUUID() + (mac ? '.dmg' : '.exe');
        const payload = Buffer.from(JSON.stringify({
            Version: version + '.0', MinimumVersion: minimum + '.0', Installer: installer,
            Size: bytes.length, Sha256: createHash('sha256').update(bytes).digest('hex'), Notes: notes,
        }));
        const key = await readFile(keyPath);
        const signature = sign('RSA-SHA256', payload, key).toString('base64');
        await storeInstaller(directory, installer, bytes);
        const record = { version, minimum, notes, installer, payload: payload.toString('base64'), signature };
        const previousRelease = previous && {
            version: previous.version, minimum: previous.minimum, notes: previous.notes,
            installer: previous.installer, payload: previous.payload, signature: previous.signature,
        };
        let published = false;
        try {
            const saved = await Release.updateOne({ _id: channel, revision },
                { $set: { ...record, previousRelease }, $inc: { revision: 1 } }, { upsert: !previous });
            published = Boolean(saved.modifiedCount || saved.upsertedCount);
        } catch (error: any) {
            if (error.code !== 11000) throw error;
        }
        if (!published) {
            await unlink(join(directory, installer)).catch((error: NodeJS.ErrnoException) => {
                if (error.code !== 'ENOENT') throw error;
            });
            return reply.error('Another release was published. Refresh first.', 409);
        }
        for (const candidate of candidates) {
            if (candidate === previous?.installer || candidate === installer) continue;
            try {
                await unlink(join(directory, candidate));
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
                    req.log.warn({ err: error, channel, candidate }, 'Could not remove old installer');
                }
            }
        }
        return reply.success({ version, minimum, notes, revision: revision + 1 });
    });
}
