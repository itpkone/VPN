import axiosInstance, { type ApiResponse } from "../api/axios"

const path = "/server";

export type DashboardServer = {
    _id: string;
    name: string;
    health: {
        xray?: string;
        active_users?: number;
        active_connections?: number;
        cpu_pct?: number;
        ram_used_mb?: number;
        ram_total_mb?: number;
        ram_pct?: number;
        net_rx_bps?: number;
        net_tx_bps?: number;
        details?: { tls_cert_expires_in_days?: number };
    } | null;
};

export const getDashboardServers = async (): Promise<DashboardServer[]> => {
    const response = await axiosInstance.get<ApiResponse>(`${path}/dashboard`);
    return response.data.data ?? [];
};

export const getServers = async (): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.get<ApiResponse>(path);
        return response.data;
    } catch (error) {
        throw new Error("Failed to get Server List. Please try again later.");
    }
}

export const addServer = async (data: {
    name: string;
    domain: string;
    ip: string;
    port?: number;
    mongoUser: string;
    mongoPass: string;
}): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.post<ApiResponse>(path, data);
        return response.data;
    } catch (error) {
        throw new Error("Failed to create Server. Please try again later.");
    }
}

export const updateServer = async (id: string, data: {
    name?: string;
    url?: string;
    domain?: string;
    ip?: string;
    port?: number;
    mongoUser?: string;
    mongoPass?: string;
}): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.patch<ApiResponse>(path + `/${id}`, data);
        return response.data;
    } catch (error) {
        throw new Error("Failed to update Server. Please try again later.");
    }
}

export const deleteServer = async (id?: string): Promise<ApiResponse> => {
    try {
        const path1 = path + `/${id}`;
        const response = await axiosInstance.delete<ApiResponse>(path1);
        return response.data;
    } catch (error) {
        throw new Error("Failed to delete Server. Please try again later.");
    }
}

export const getInstallScript = async (id: string, token: string): Promise<string> => {
    try {
        const response = await axiosInstance.get(path + `/${id}/install-script`, {
            responseType: 'text',
            params: { token },
        });
        return response.data;
    } catch (error) {
        throw new Error("Failed to get install script. Token may be expired — rotate it and try again.");
    }
}

export const rotateInstallToken = async (id: string): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.post<ApiResponse>(path + `/${id}/install-token`);
        return response.data;
    } catch (error) {
        throw new Error("Failed to rotate install token. Please try again later.");
    }
}
