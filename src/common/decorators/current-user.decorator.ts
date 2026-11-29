import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AuthUser } from '../types/auth-user.type.js';

export const CurrentUser = createParamDecorator(
    (field: keyof AuthUser | undefined, context: ExecutionContext) => {
        const user = context.switchToHttp().getRequest<{ user: AuthUser }>().user;
        return field ? user?.[field] : user;
    },
);