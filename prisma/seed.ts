import 'dotenv/config';
import * as bcrypt from 'bcrypt';
import { PrismaPg } from '@prisma/adapter-pg';
import { Role } from '../src/generated/prisma/enums.js';
import { PrismaClient } from '../src/generated/prisma/client.js';

const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

async function main() {
        const categories = [
        { name: 'Car wash', hourlyRate: 1500 },
        { name: 'shop', hourlyRate: 1000 },
        { name: 'delivery', hourlyRate: 800 },
    ];

    for (const c of categories) {
        await prisma.category.upsert({
            where: { name: c.name },
            update: {},
            create: c,
        });
    }
    const phone = process.env.ADMIN_PHONE!;
    const passwordHash = await bcrypt.hash(process.env.ADMIN_PASSWORD!, 10);
    const [firstName, ...lastName] = (process.env.ADMIN_FULL_NAME ?? 'Admin').trim().split(/\s+/);

    await prisma.user.upsert({
        where: { phone },
        update: {},
        create: {
            role: Role.ADMIN,
            firstName,
            lastName: lastName.join(' '),
            phone,
            passwordHash,
            wallet: { create: {} },
        },
    });

    console.log('Seed done');
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());