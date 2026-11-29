import { Role, UserStatus } from "../../generated/prisma/enums.js";



export interface JwtPayload {
    sub: number;
    role: Role;
    sid: number;
    state: UserStatus;
}

export interface AuthUser {
    id: number;
    role: Role;
    sessionId: number;
}