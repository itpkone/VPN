import axiosInstance, { type ApiResponse } from "../api/axios"

const path = "/websites";

export const getWebsites = async (): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.get<ApiResponse>(path)
        return response.data;
    } catch (error) {
        throw new Error("Failed to fetch websites. Please try again later.");
    }
}

export const createWebsite = async (data: { name: string }): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.post<ApiResponse>(path, data)
        return response.data;
    } catch (error) {
        throw new Error("Failed to create website.");
    }
}

export const updateWebsite = async (id: string, data: { name: string }): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.patch<ApiResponse>(`${path}/${id}`, data)
        return response.data;
    } catch (error) {
        throw new Error("Failed to update website.");
    }
}

export const deleteWebsite = async (id: string): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.delete<ApiResponse>(`${path}/${id}`)
        return response.data;
    } catch (error) {
        throw new Error("Failed to delete website.");
    }
}
