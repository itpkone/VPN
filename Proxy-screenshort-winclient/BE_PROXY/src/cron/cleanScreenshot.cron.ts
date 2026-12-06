import cron from 'node-cron';
import { cleanScreenshot } from '../utils/time';

export function startCleanScreenshotCron() {
    let isRunning = false;

    cron.schedule('0 0 */2 * * *', async () => {
        if (isRunning) {
            console.log('[CRON] Clean screenshot skipped (previous run still active)');
            return;
        }

        isRunning = true;
        try {
            console.log('[CRON] Clean screenshot start');
            await cleanScreenshot();
        } catch (error) {
            console.error('[CRON] Clean screenshot error', error);
        } finally {
            isRunning = false;
        }
    });

    console.log('[CRON] Clean screenshot cron started (every 2 hours)');
}
