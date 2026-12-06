export type CreateServerInput = {
    name: string;
    domain: string;
    ip: string;
    port?: number;
    mongoUser: string;
    mongoPass: string;
};

export type UpdateServerInput = {
    name?: string;
    url?: string;
    ip?: string;
    domain?: string;
    port?: number;
    mongoUser?: string;
    mongoPass?: string;
    status?: 'pending' | 'installing' | 'online' | 'offline';
};
