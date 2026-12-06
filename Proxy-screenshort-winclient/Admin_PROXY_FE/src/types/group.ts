export interface Group {
    _id: string;
    name: string;
    start_time?: string | null;
    end_time?: string | null;
    server?: GroupServer | null;
    users?: GroupUser[];
    websites?: string[];
}

export type GroupUser = {
  _id: string;
  name: string;
  username?: string;
};

export interface GroupServer {
  _id: string;
  name: string;
}

export interface CreateGroupInput {
    name: string;
    start_time?: string | null;
    end_time?: string | null;
    userIds?: string[] | null;
    server: string;
    websiteIds?: string[];
}

export interface UpdateGroupInput {
    name?: string;
    start_time?: string | null;
    end_time?: string | null;
    userIds?: string[] | null;
    server?: string;
    websiteIds?: string[];
}
