import { UserScreen } from "../models/userScreen.model";
import { deleteScreenshot } from "./screenshotStorage";

export function getBangkokNow(): Date {
    const now = new Date();
    const utc = now.getTime() + now.getTimezoneOffset() * 60000;
    return new Date(utc + 7 * 60 * 60000);
}

export function getBangkokDayRange(dateStr: string): { start: Date; end: Date } {
    const [y, m, d] = dateStr.split('-').map(Number);
    const startMs = Date.UTC(y, m - 1, d, -7, 0, 0);
    const endMs = Date.UTC(y, m - 1, d + 1, -7, 0, 0);
    return {
        start: new Date(startMs),
        end: new Date(endMs),
    };
}

export function getMinutesAgo(minutes: number = 2): Date {
    return new Date(Date.now() - minutes * 60 * 1000);
}

export const getMonthsAgo = (months: number = 3) => {
    const d = new Date();
    d.setMonth(d.getMonth() - months);
    return d;
};

export const getDaysAgo = (days: number = 45) => {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return d;
};

export const cleanScreenshot = async () => {
    try {
        const before = getDaysAgo(45);
        const batchSize = 200;
        let totalDocs = 0;
        let totalObjectDeletesTried = 0;
        let totalDbDeleted = 0;
        let idsToDelete: string[] = [];

        console.log('[CLEAN] before:', before);

        const cursor = UserScreen.find({
            createdAt: { $lte: before },
        })
            .select('_id keys')
            .lean()
            .cursor();

        for await (const screen of cursor) {
            totalDocs += 1;

            let deletedAll = true;
            for (const key of screen.keys) {
                totalObjectDeletesTried += 1;
                try {
                    await deleteScreenshot(key);
                } catch (err) {
                    deletedAll = false;
                    console.error('[CLEAN] Screenshot delete failed:', key, err);
                }
            }

            if (!deletedAll) continue;
            idsToDelete.push(screen._id.toString());
            if (idsToDelete.length >= batchSize) {
                const result = await UserScreen.deleteMany({
                    _id: { $in: idsToDelete },
                });
                totalDbDeleted += result.deletedCount ?? 0;
                idsToDelete = [];
            }
        }

        if (idsToDelete.length > 0) {
            const result = await UserScreen.deleteMany({
                _id: { $in: idsToDelete },
            });
            totalDbDeleted += result.deletedCount ?? 0;
        }

        if (totalDocs === 0) {
            console.log('[CLEAN] no screens to clean');
            return;
        }

        console.log('[CLEAN] found:', totalDocs);
        console.log('[CLEAN] Object deletes attempted:', totalObjectDeletesTried);
        console.log('[CLEAN] deleted documents:', totalDbDeleted);
    } catch (error) {
        console.error('[CLEAN] fatal error', error);
    }
};

export function toBangkokDate(input: string, isEnd: boolean) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(input)) {
        return new Date(`${input}T${isEnd ? "23:59:59.999" : "00:00:00.000"}+07:00`);
    }

    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input)) {
        input = `${input}:00`;
    }

    const hasTZ = /([zZ]|[+-]\d{2}:\d{2})$/.test(input);
    return new Date(hasTZ ? input : `${input}+07:00`);
}
