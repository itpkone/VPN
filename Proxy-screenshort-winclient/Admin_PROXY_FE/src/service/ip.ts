import axiosInstance, { type ApiResponse } from "../api/axios"

const path = "/whitelists";

export const getIp = async (): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.get<ApiResponse>(path);
        return response.data;
    } catch (error) {
        throw new Error("Failed to get IP List. Please try again later.");
    }
}

export const addIp = async (data: object): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.post<ApiResponse>(path, data);
        return response.data;
    } catch (error) {
        throw new Error("Failed to create IP. Please try again later.");
    }
}

export const updateIp = async (id: string, data: object): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.patch<ApiResponse>(path + `/${id}`, data);
        return response.data;
    } catch (error) {
        throw new Error("Failed to update IP. Please try again later.");
    }
}

export const deleteIp = async (id?: string): Promise<ApiResponse> => {
    try {
        const path1 = path + `/${id}`;
        console.log(path1);
        const response = await axiosInstance.delete<ApiResponse>(path1);
        return response.data;
    } catch (error) {
        throw new Error("Failed to delete IP. Please try again laater.");
    }
}