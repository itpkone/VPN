import axiosInstance, { type ApiResponse } from "../api/axios";

const path = "/setting";

export const getSettings = async (): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.get<ApiResponse>(path + '/getsetting');
        return response.data;
    } catch (error) {
        throw new Error("Failed to fetch settings.");
    }
};

export const createSetting = async (data: object): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.post<ApiResponse>(path, data);
        return response.data;
    } catch (error) {
        throw new Error("Failed to create setting.");
    }
};

export const updateSetting = async (id: string, data: object): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.patch<ApiResponse>(path + `/${id}`, data);
        return response.data;
    } catch (error) {
        throw new Error("Failed to update setting.");
    }
};

export const deleteSetting = async (id?: string): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.delete<ApiResponse>(path + `/${id}`);
        return response.data;
    } catch (error) {
        throw new Error("Failed to delete setting.");
    }
};

export const getVpnRateLimit = async (): Promise<{ requestsPerMinute: number; release: string | null }> => {
    const { data } = await axiosInstance.get<ApiResponse>(path + '/vpn-rate-limit');
    return data.data;
};

export const saveVpnRateLimit = async (requestsPerMinute: number): Promise<number> => {
    const { data } = await axiosInstance.patch<ApiResponse>(path + '/vpn-rate-limit', { requestsPerMinute });
    return data.data.requestsPerMinute;
};
