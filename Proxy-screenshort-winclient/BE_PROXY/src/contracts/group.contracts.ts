export interface CreateGroupInput {
    name: string;
    start_time?: string | null;
    end_time?: string | null;
    server: string;
    userIds?: string[];
    websiteIds?: string[];
}

export interface UpdateGroupInput {
    name?: string;
    start_time?: string | null;
    end_time?: string | null;
    server?: string;
    userIds?: string[];
    websiteIds?: string[];
}

export interface AssignUsersGroupInput {
    userIds: string[];
    groupId: string | null;
}
