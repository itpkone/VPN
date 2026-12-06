import axiosInstance, { type ApiResponse } from "../api/axios";
import type { CreateGroupInput, UpdateGroupInput } from "../types/group";

export async function getGroups(): Promise<ApiResponse> {
    const res = await axiosInstance.get<ApiResponse>("/groups");
    return res.data;
}

export async function getGroup(id: string): Promise<ApiResponse> {
    const res = await axiosInstance.get<ApiResponse>(`/groups/${id}`);
    return res.data;
}

export async function createGroup(payload: CreateGroupInput): Promise<ApiResponse> {
    const res = await axiosInstance.post<ApiResponse>("/groups", payload);
    return res.data;
}

export async function updateGroup(id: string, payload: UpdateGroupInput): Promise<ApiResponse> {
    const res = await axiosInstance.put<ApiResponse>(`/groups/${id}`, payload);
    return res.data;
}

export async function deleteGroup(id: string): Promise<ApiResponse> {
    const res = await axiosInstance.delete<ApiResponse>(`/groups/${id}`);
    return res.data;
}

export async function getUnassignedUsers(): Promise<ApiResponse> {
    const res = await axiosInstance.get<ApiResponse>("/groups/unassigned-users");
    return res.data;
}
