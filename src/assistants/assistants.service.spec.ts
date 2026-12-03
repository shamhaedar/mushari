import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { AssistantsService } from './assistants.service.js';

describe('AssistantsService availability', () => {
    let service: AssistantsService;
    let prisma: {
        assistantProfile: { findUnique: ReturnType<typeof vi.fn> };
        $transaction: ReturnType<typeof vi.fn>;
    };

    beforeEach(() => {
        prisma = {
            assistantProfile: {
                findUnique: vi.fn().mockResolvedValue({ id: 4 }),
            },
            $transaction: vi.fn(),
        };
        service = new AssistantsService(prisma as unknown as PrismaService);
    });

    it('rejects overlapping weekly availability slots before replacing the schedule', async () => {
        await expect(
            service.setAvailabilitySlots(8, {
                slots: [
                    { dayOfWeek: 1, startMinute: 540, endMinute: 720 },
                    { dayOfWeek: 1, startMinute: 700, endMinute: 900 },
                ],
            }),
        ).rejects.toThrow('availability slots cannot overlap');

        expect(prisma.$transaction).not.toHaveBeenCalled();
    });
});
