import { applyDecorators, UseGuards } from '@nestjs/common';

import { Roles } from './roles.decorator.js';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard.js';
import { RolesGuard } from '../guards/roles.guard.js';
import { Role } from '../../generated/prisma/enums.js';


export function Auth(...roles: Role[]) {
    return applyDecorators(Roles(...roles), UseGuards(JwtAuthGuard, RolesGuard));
}