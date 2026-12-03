import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { Role } from '../../generated/prisma/enums.js';
import { CreateUserDto } from './create-user.dto.js';

const validAccount = {
    phone: '+963991234567',
    password: 'StrongPass123!',
    role: Role.CLIENT,
};

describe('CreateUserDto', () => {
    it.each([
        { firstName: 'Sara', lastName: 'Ahmed' },
        { fullName: 'Sara Ahmed' },
    ])('accepts a supported name format', async (name) => {
        const dto = plainToInstance(CreateUserDto, { ...validAccount, ...name });

        await expect(validate(dto)).resolves.toHaveLength(0);
    });

    it('rejects missing or partial name fields', async () => {
        const missingName = plainToInstance(CreateUserDto, validAccount);
        const partialName = plainToInstance(CreateUserDto, {
            ...validAccount,
            firstName: 'Sara',
        });

        await expect(validate(missingName)).resolves.not.toHaveLength(0);
        await expect(validate(partialName)).resolves.not.toHaveLength(0);
    });
});
