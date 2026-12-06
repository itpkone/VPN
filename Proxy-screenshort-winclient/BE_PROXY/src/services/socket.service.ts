import { Server } from "socket.io";

let io: Server | null = null;

export function setSocketServer(server: Server) {
    io = server;
}

// client should join room: user:<username>
export function emitToUsername(username: string, event: string, payload: any) {
    if (!io) return false;
    io.to(`user:${username}`).emit(event, payload);
    return true;
}
