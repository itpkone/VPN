import axiosInstance from "../api/axios";
import type { GetScreenByNameParams, GetScreensResponse } from "../types/types";

export const getScreenByName = async (
    username: string,
    params: GetScreenByNameParams = {},
    signal?: AbortSignal
): Promise<GetScreensResponse> => {
    const pageNum = params.page ?? 1;
    const limitNum = params.limit ?? 50;
    const startDate = params.startDate ?? null;
    const endDate = params.endDate ?? null;
    try {
        const urlPath = `/user/getscreenbyname/${encodeURIComponent(username)}`;
        const response = await axiosInstance.get<GetScreensResponse>(urlPath, {
            params: {
                page: pageNum,
                limit: limitNum,
                ...(startDate ? { startDate } : {}),
                ...(endDate ? { endDate } : {}),
            },
            silentError: true,
            signal,
        });
        return response.data;
    } catch (err: any) {
        if (err?.response?.status === 404) {
            return {
                data: [],
                pagination: {
                    page: pageNum,
                    limit: limitNum,
                    total: 0,
                    totalPages: 0,
                    hasNext: false,
                    hasPrev: false,
                },
            };
        }
        throw new Error("Failed to get user screens.");
    }
};
