/**
 * Backfill `websites` on existing Users / Groups.
 *
 * After website-scoped access control shipped, docs created before it have an
 * empty `websites` array and are therefore invisible to scoped admins. This
 * one-off tool assigns a chosen website to every website-less user/group.
 *
 * Usage (run from BE_PROXY/, with the target MONGO_URL in .env):
 *   npx ts-node src/scripts/backfillWebsites.ts --list
 *   npx ts-node src/scripts/backfillWebsites.ts --website <id>            # dry-run preview
 *   npx ts-node src/scripts/backfillWebsites.ts --website <id> --apply    # write
 *   npx ts-node src/scripts/backfillWebsites.ts --website-name "88ok" --target users --apply
 *
 * Safe by default: DRY-RUN unless --apply is passed, and it only ever touches
 * documents that currently have NO website (never overwrites an existing one).
 */
import mongoose from 'mongoose';
import { connectMongo } from '../db/mongo';
import { UserModel } from '../models/user.model';
import { GroupModel } from '../models/group.model';
import { WebsiteModel } from '../models/website.model';

const arg = (name: string): string | undefined => {
    const i = process.argv.indexOf(name);
    return i >= 0 ? process.argv[i + 1] : undefined;
};
const flag = (name: string): boolean => process.argv.includes(name);

// Matches docs with no usable website binding.
const emptyWebsites = {
    $or: [
        { websites: { $exists: false } },
        { websites: { $size: 0 } },
        { websites: null },
    ],
};

async function main() {
    await connectMongo();

    const websites = await WebsiteModel.find().select('_id name').lean();

    if (flag('--list')) {
        console.log('Websites:');
        if (websites.length === 0) console.log('  (none)');
        for (const w of websites) console.log(`  ${w._id}  ${w.name}`);
    }

    const emptyUserFilter = { role: 'user', ...emptyWebsites };
    const emptyUsers = await UserModel.countDocuments(emptyUserFilter);
    const emptyGroups = await GroupModel.countDocuments(emptyWebsites);
    console.log(`\nWithout websites  →  users: ${emptyUsers}  |  groups: ${emptyGroups}`);

    // Resolve target website id (by id or by name).
    let websiteId = arg('--website');
    if (!websiteId) {
        const name = arg('--website-name');
        if (name) websiteId = websites.find((w) => w.name === name)?._id?.toString();
    }

    if (!websiteId) {
        console.log('\nReport only — pass --website <id> (or --website-name <name>) to preview,');
        console.log('then add --apply to write. Use --list to see website ids.');
        await mongoose.disconnect();
        return;
    }

    if (!websites.some((w) => w._id.toString() === websiteId)) {
        console.error(`\n✗ Website id ${websiteId} not found. Use --list to see valid ids.`);
        await mongoose.disconnect();
        process.exit(1);
    }

    const target = arg('--target') ?? 'both'; // users | groups | both
    const doUsers = target === 'both' || target === 'users';
    const doGroups = target === 'both' || target === 'groups';
    const apply = flag('--apply');
    const wobj = new mongoose.Types.ObjectId(websiteId);

    console.log(`\n${apply ? '🟢 APPLYING' : '🟡 DRY-RUN'} — assign website ${websiteId} to website-less ${target}`);

    if (doUsers) {
        if (apply) {
            const res = await UserModel.updateMany(emptyUserFilter, { $set: { websites: [wobj] } });
            console.log(`  users updated:  ${res.modifiedCount}`);
        } else {
            console.log(`  users that would be updated:  ${emptyUsers}`);
        }
    }
    if (doGroups) {
        if (apply) {
            const res = await GroupModel.updateMany(emptyWebsites, { $set: { websites: [wobj] } });
            console.log(`  groups updated: ${res.modifiedCount}`);
        } else {
            console.log(`  groups that would be updated: ${emptyGroups}`);
        }
    }

    if (!apply) console.log('\n(dry-run — nothing written. Re-run with --apply to commit.)');
    await mongoose.disconnect();
    console.log('done.');
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
