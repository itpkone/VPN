import { UserRole } from "../models/user.model";

export type CreateUserInput = {
    username: string;
    name: string;
    password: string;
    ip?: string | null;
    role?: UserRole;
    start_time?: string | null;
    end_time?: string | null;
    websiteIds?: string[] | null;
    status?: boolean;
    group_id?: string | null;
};

export type UpdateUserInput = {
    username?: string;
    name?: string;
    password?: string;
    ip?: string | null;
    role?: UserRole;
    start_time?: string | null;
    end_time?: string | null;
    websiteIds?: string[] | null;
    status?: boolean;
    group_id?: string | null;
    isConnected?: boolean;
    totpEnabled?: boolean;   // admin toggle: require Google Authenticator at connect
};

export type ListUsersQuery = {
    accountType?: "user" | "admin";
    role?: UserRole;
    site?: string;
    // Server-side pagination + filters for the member list.
    page?: number;
    limit?: number;
    search?: string;   // matches username or name (case-insensitive)
    group?: string;    // group_id filter ("all"/empty = no filter)
}

export type BulkCreateInput = {
    Body: {
        users: CreateUserInput[];
    };
}

export type UpdateUserConnectedInput = {
    isConnected: boolean;
}

export type ConnectUsersInput = {
    userIds: string[];
    serverId: string;
}

export type CheckServerQuery = {
    username: string;
    // Hashed device fingerprint sent by Win_client (>= v1.4.5). DEPRECATED — no
    // longer checked (device binding replaced by TOTP 2FA). Still accepted so old
    // clients don't error.
    deviceId?: string;
    // Google Authenticator 6-digit code, sent by the Win_client at connect when
    // the account has 2FA enabled. Absent on background polls (check-user).
    otp?: string;
    // "1" when the request comes from the user pressing Connect (rather than a
    // background watchdog poll). A manual connect always demands a fresh code —
    // it never rides an existing 2FA session.
    manual?: string;
}
