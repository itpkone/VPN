import axiosInstance, { type ApiResponse } from "../api/axios";

type UserRole = "admin" | "dev" | "user" | "manager" | "oa" | "trainer" | "leader" | "it-hardware";
const path = "/users";

export interface ListUsersParams {
    accountType?: "user" | "admin";
    role?: UserRole;
    site?: string;
    group?: string;
    search?: string;
    page?: number;
    limit?: number;
}

/**
 * Server-side paginated member list. BE returns { users, total, page, limit }
 * (de-duped by username). Only `page` + `limit` are always sent; filters are
 * omitted when empty.
 */
export const getUsers = async (params: ListUsersParams = {}): Promise<ApiResponse> => {
    const qs = new URLSearchParams();
    if (params.accountType) qs.set("accountType", params.accountType);
    if (params.role) qs.set("role", params.role);
    if (params.site) qs.set("site", params.site);
    if (params.group) qs.set("group", params.group);
    if (params.search) qs.set("search", params.search);
    qs.set("page", String(params.page ?? 1));
    qs.set("limit", String(params.limit ?? 10));
    try {
        const response = await axiosInstance.get<ApiResponse>(`/users?${qs.toString()}`);
        return response.data;
    } catch (error) {
        throw new Error("Failed to fetch users. Please try again later.");
    }
}

export const createUser = async (data: object): Promise<ApiResponse> => {
    const response = await axiosInstance.post<ApiResponse>(path, data);
    return response.data;
}

export const updateUser = async (id: string, data: object): Promise<ApiResponse> => {
    const response = await axiosInstance.patch<ApiResponse>(path + `/${id}`, data);
    return response.data;
}

export const getUserDetail = async (id?: string): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.get<ApiResponse>(path + `/${id}`);
        return response.data;
    } catch (error) {
        throw new Error("Failed to get user detail. please try again later.");
    }
}

export const deleteUser = async (id?: string): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.delete<ApiResponse>(path + `/${id}`);
        return response.data;
    } catch (error) {
        throw new Error("Failed to delete user. Please try again laater.");
    }
}

/** Clear a member's bound device so their next PC can bind (device-binding reset). */
export const resetUserDevice = async (id: string): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.patch<ApiResponse>(path + `/${id}/reset-device`);
        return response.data;
    } catch (error) {
        throw new Error("Failed to reset device. Please try again later.");
    }
}

/** Admin "Reset OTP" — wipe the member's 2FA secret + enrollment so they re-enroll. */
export const resetUserOtp = async (id: string): Promise<ApiResponse> => {
    try {
        const response = await axiosInstance.patch<ApiResponse>(path + `/${id}/reset-otp`);
        return response.data;
    } catch (error) {
        throw new Error("Failed to reset OTP. Please try again later.");
    }
}

export interface UserStats {
    total: number;
    byRole: Record<string, number>;
    connectedUserCount: number;
}

/** Aggregate user counts (registered + isConnected) for the dashboard summary card. */
export const getUserStats = async (): Promise<UserStats> => {
    const response = await axiosInstance.get<ApiResponse>(path + "/stats");
    return response.data.data as UserStats;
}
