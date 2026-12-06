import axiosInstance, { type ApiResponse } from "../api/axios";


export const userLogin = async (value: { "username": string, "password": string }): Promise<ApiResponse> => {
    let path = "/auth/login";
    const response = await axiosInstance.post<ApiResponse>(path, value);
    return response.data;
}

export const saveLogin = async ( authToken: string, role: string, user: string, allsite: string, accountsite: string ): Promise<void> => {
    try {
        localStorage.setItem("token", authToken);
        localStorage.setItem("role", role);
        localStorage.setItem("user", user);
        localStorage.setItem("assignedSite", accountsite);
        localStorage.setItem("allsite", allsite);
    } catch (error) {
        console.error("Error saving user details", error);
    }
}

export const user = localStorage.getItem("user");
export const role = localStorage.getItem("role");
export const authToken = localStorage.getItem("token") ?? "";
export const assignedSite = localStorage.getItem("assignedSite");
export const allSite = localStorage.getItem("allsite");