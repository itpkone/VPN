import axiosInstance, { type ApiResponse } from "../api/axios"

const path = "/blocklist";

export const getBlockList = async (): Promise<ApiResponse> => {
    try {
        let apiUrl = path + "/list"
        const response = await axiosInstance.get<ApiResponse>(apiUrl);
        return response.data;
    } catch (error) {
        throw new Error("Failed to get Black List. Please try again later.");
    }
}

export const addBlockList = async (data: object): Promise<ApiResponse> => {
    try {
        let apiUrl = path + "/add"
        const response = await axiosInstance.post<ApiResponse>(apiUrl, data);
        return response.data;
    } catch (error) {
        throw new Error("Failed to create Block List. Please try again later.");
    }
}

export const deleteBlockList = async (domain?: string): Promise<ApiResponse> => {
    try {
        let apiUrl = path + "/remove"
        const apiPath = apiUrl + `/${domain}`;
        const response = await axiosInstance.delete<ApiResponse>(apiPath);
        return response.data;
    } catch (error) {
        throw new Error("Failed to delete Block List. Please try again laater.");
    }
}

// POST /blocklist/resync — BE_PROXY pushes master list to every online Xray
// server in parallel (server-side, not from browser). Avoids CORS + keeps the
// x-api-key on the backend where it belongs. Returns per-server pass/fail.
export interface ResyncResult {
    xrayApiUrl: string;
    ok: boolean;
    error?: string;
}
export interface ResyncPayload {
    domainCount: number;
    serverCount: number;
    results: ResyncResult[];
    failed: ResyncResult[];
}
export const resyncBlockList = async (): Promise<ApiResponse> => {
    const response = await axiosInstance.post<ApiResponse>(path + "/resync", {}, { timeout: 60000 });
    return response.data;
}