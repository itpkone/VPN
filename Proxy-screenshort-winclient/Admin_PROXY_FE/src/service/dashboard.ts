import axiosInstance, { type ApiResponse } from "../api/axios";

export interface Client {
  username: string;
  ip: string;
  virtualIP: string;
  virtualIPv6: string;
  bytesReceived: number;
  bytesSent: number;
  connectedSince: string;
}

export interface ClientsResponse {
  clients: Client[];
}

export interface GraphPointRaw {
  bytesReceived: number;
  bytesSent: number;
}

export interface GraphPoint {
  [key: string]: string | number | null | undefined;
  hour: number;
  receivedMB: number;
  sentMB: number;
}

interface GraphApiResponse extends ApiResponse {
  data: GraphPointRaw[];
}

export const getConnectClients = async (): Promise<Client[]> => {
  try {
    const res = await axiosInstance.get("/vpn/clients");
    const data: ClientsResponse = await res.data;
    return data.clients || [];
  } catch (error) {
    return [];
  }
};

export const getGraphData = async (): Promise<GraphPoint[]> => {
  try {
    let path = "/traffic/graph"
    const res = await axiosInstance.get<GraphApiResponse>(path);
    const raw: GraphPointRaw[] = res.data.data ?? [];

    const hourMap: Record<number, { receivedMB: number; sentMB: number }> = {};
    raw.forEach((p, index) => {
      hourMap[index] = {
        receivedMB: p.bytesReceived / (1024 * 1024),
        sentMB: p.bytesSent / (1024 * 1024),
      };
    });

    return Array.from({ length: 24 }, (_, hour) => ({
      hour,
      receivedMB: hourMap[hour]?.receivedMB ?? null,
      sentMB: hourMap[hour]?.sentMB ?? null,
    }));
  } catch (error) {
    return [];
  }
}