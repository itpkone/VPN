import { UserModel } from '../models/user.model';
import { hashPassword } from '../utils/password';

/**
 * Unified model: everyone lives in the User collection with a role.
 * Safety net for a fresh database — ensure at least one `dev` account exists
 * so the dashboard is reachable. Production devs (neung/robert) already exist,
 * so this is effectively a no-op there.
 */
export async function ensureDefaultAdmin() {
    const devExists = await UserModel.findOne({ role: 'dev' }).exec();
    if (devExists) {
        console.log('Dev account already exists');
        return;
    }

    await UserModel.create({
        username: 'dev',
        name: 'Developer',
        password: await hashPassword('p@ssw0rd'),
        role: 'dev',
        websites: [],
        status: true,
    });
    console.log("Default dev account 'dev' created");
}
