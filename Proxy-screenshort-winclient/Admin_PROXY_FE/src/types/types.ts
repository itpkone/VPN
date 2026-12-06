import type { Group } from "./group";

export type User = {
  _id: string;
  username: string;
  name: string;
  password?: string;
  role: "admin" | "dev" | "user" | "manager" | "oa" | "trainer" | "leader" | "it-hardware";
  status: boolean;
  start_time: string;
  end_time: string;
  websites: string[];
  group_id: Group | null;
  totpEnabled?: boolean;    // Google Authenticator 2FA required at connect
  totpEnrolled?: boolean;   // user has scanned the QR + confirmed once
}

export type Website = {
  _id: string;
  name: string;
}

export type Server = {
  _id: string;
  name: string;
  url: string;
  ip?: string;
  domain?: string;
  port?: number;
  mongoUser?: string;
  mongoPass?: string;
  status?: 'pending' | 'installing' | 'online' | 'offline';
  installToken?: string | null;
  installTokenExpiresAt?: string | null;
  installedAt?: string | null;
}

// Screenshot types
export type Setting = {
  _id: string;
  interval: number;
}

export type ScreenFile = {
  file: string;
  thumbnail: string;
}

export type ScreenItem = {
  _id: string;
  username: string;
  files: ScreenFile[];
  createdAt: string;
}

export type ScreenPagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export type GetScreenByNameParams = {
  page?: number;
  limit?: 50 | 100 | 150 | 200;
  startDate?: string | null;
  endDate?: string | null;
}

export type GetScreensResponse = {
  data: ScreenItem[];
  pagination: ScreenPagination;
}
