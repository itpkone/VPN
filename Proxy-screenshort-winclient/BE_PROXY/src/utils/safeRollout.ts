import type { ConnectOptions } from 'mongoose';

export function rolloutOptions(values: NodeJS.ProcessEnv = process.env) {
    const safe = values.SAFE_ROLLOUT === 'true';
    return {
        startupTasks: !safe,
        mongo: (safe ? { autoIndex: false, autoCreate: false } : {}) as ConnectOptions,
    };
}

export async function runStartupTasks(
    options: ReturnType<typeof rolloutOptions>,
    bootstrap: () => Promise<void>,
    startJobs: () => void,
) {
    if (!options.startupTasks) return;
    await bootstrap();
    startJobs();
}
