import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';


@Injectable()
export class CategoriesService {
    constructor(private readonly prisma: PrismaService) {}

    async create(d: CreateCategoryDto) {
        const existing = await this.prisma.category.findUnique({
            where: { name: d.name },
        });

        if (existing) {
            throw new ConflictException('category already exists');
        }

        return this.prisma.category.create({
            data: { name: d.name, hourlyRate: d.hourlyRate },
        });
    }

    async findAll() {
        return this.prisma.category.findMany({
            where: { isActive: true },
            orderBy: { name: 'asc' },
        });
    }

    async findAllAdmin() {
        return this.prisma.category.findMany({
            orderBy: { id: 'asc' },
        });
    }

    async findOne(id: number) {
        const category = await this.prisma.category.findUnique({ where: { id } });

        if (!category) {
            throw new NotFoundException('category not found');
        }

        return category;
    }

    async update(id: number, d: UpdateCategoryDto) {
        await this.findOne(id);

        if (d.name) {
            const existing = await this.prisma.category.findUnique({
                where: { name: d.name },
            });

            if (existing && existing.id !== id) {
                throw new ConflictException('category already exists');
            }
        }

        return this.prisma.category.update({
            where: { id },
            data: d,
        });
    }

    async remove(id: number) {
        await this.findOne(id);

        const tasks = await this.prisma.task.count({ where: { categoryId: id } });

        if (tasks > 0) {
            throw new ConflictException('category has tasks, deactivate it instead');
        }

        await this.prisma.category.delete({ where: { id } });

        return { message: 'category deleted' };
    }
}