import {
    Body,
    Controller,
    Delete,
    Get,
    Param,
    ParseIntPipe,
    Patch,
    Post,
} from '@nestjs/common';
import { CategoriesService } from './categories.service.js';
import { Role } from '../generated/prisma/browser.js';
import { Auth } from '../common/decorators/auth.decorator.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';

@Controller('categories')
export class CategoriesController {
    constructor(private readonly categoriesService: CategoriesService) {}

    @Get()
    findAll() {
        return this.categoriesService.findAll();
    }

    @Get('all')
    @Auth(Role.ADMIN)
    findAllAdmin() {
        return this.categoriesService.findAllAdmin();
    }

    @Get(':id')
    findOne(@Param('id', ParseIntPipe) id: number) {
        return this.categoriesService.findOne(id);
    }

    @Post()
    @Auth(Role.ADMIN)
    create(@Body() d: CreateCategoryDto) {
        return this.categoriesService.create(d);
    }

    @Patch(':id')
    @Auth(Role.ADMIN)
    update(@Param('id', ParseIntPipe) id: number, @Body() d: UpdateCategoryDto) {
        return this.categoriesService.update(id, d);
    }

    @Delete(':id')
    @Auth(Role.ADMIN)
    remove(@Param('id', ParseIntPipe) id: number) {
        return this.categoriesService.remove(id);
    }
}