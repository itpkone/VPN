import axiosInstance from "../api/axios";

/**
 * DEV-only Xray operations through BE_PROXY; the shared key stays server-side.
 */

function xrayApi(serverUrl: string, timeout = 10000) {
  const request = (method: string, path: string, data?: unknown) =>
    axiosInstance.post("/server/xray", { serverUrl, method, path, data }, { timeout, silentError: true });
  return {
    get: (path: string) => request("GET", path),
    post: (path: string, data?: unknown) => request("POST", path, data),
    put: (path: string, data?: unknown) => request("PUT", path, data),
    delete: (path: string) => request("DELETE", path),
  };
}

// ─── Health / Status ───
export const getXrayHealth = async (serverUrl: string) => {
  const res = await xrayApi(serverUrl).get("/health");
  return res.data;
};

export const getXrayStatus = async (serverUrl: string) => {
  const res = await xrayApi(serverUrl).get("/status");
  return res.data;
};

// ─── Install / Uninstall ───
export interface InstallPayload {
  domain: string;
  email?: string;
  port?: number;
}

export const installXray = async (serverUrl: string, data: InstallPayload) => {
  const res = await xrayApi(serverUrl, 180000).post("/install", data);
  return res.data;
};

export const uninstallXray = async (serverUrl: string) => {
  const res = await xrayApi(serverUrl, 60000).delete("/delete");
  return res.data;
};

// ─── Users ───
export interface XrayUser {
  user: string;
  uuid: string;
  url?: string;
}

export interface XrayUsersResponse {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  items: XrayUser[];
  serverHost?: string;
  serverPort?: string;
}

export const getXrayUsers = async (serverUrl: string, page = 1, limit = 20): Promise<XrayUsersResponse> => {
  const res = await xrayApi(serverUrl).get(`/users?page=${page}&limit=${limit}`);
  return res.data;
};

export const addXrayUser = async (serverUrl: string, data: { user: string; uuid?: string }) => {
  const res = await xrayApi(serverUrl).post("/users", data);
  return res.data;
};

export const updateXrayUser = async (serverUrl: string, data: { user: string; uuid?: string }) => {
  const res = await xrayApi(serverUrl).put("/users", data);
  return res.data;
};

export const deleteXrayUser = async (serverUrl: string, username: string) => {
  const res = await xrayApi(serverUrl).delete(`/users/${encodeURIComponent(username)}`);
  return res.data;
};

// ─── Blocklist ───
export const setDomains = async (serverUrl: string, data: { domains: string[] }) => {
  const res = await xrayApi(serverUrl).put("/blocklist", data);
  return res.data;
};
