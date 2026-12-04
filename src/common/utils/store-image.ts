import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const IMAGE_TYPES = [
    {
        ext: 'jpg',
        check: (buffer: Buffer) =>
            buffer.length >= 3 &&
            buffer[0] === 0xff &&
            buffer[1] === 0xd8 &&
            buffer[2] === 0xff,
    },
    {
        ext: 'png',
        check: (buffer: Buffer) =>
            buffer.length >= 8 &&
            buffer.subarray(0, 8).equals(
                Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            ),
    },
    {
        ext: 'webp',
        check: (buffer: Buffer) =>
            buffer.length >= 12 &&
            buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
            buffer.subarray(8, 12).toString('ascii') === 'WEBP',
    },
];

export async function storeImage(
    file: { buffer: Buffer } | undefined,
    directory: string,
) {
    if (!file?.buffer?.length) {
        throw new BadRequestException('image file is required');
    }

    const type = IMAGE_TYPES.find(({ check }) => check(file.buffer));
    if (!type) {
        throw new BadRequestException('only jpg, png and webp images are allowed');
    }

    const fileName = `${randomUUID()}.${type.ext}`;
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, fileName), file.buffer);
    return fileName;
}

export async function removeStoredImage(directory: string, fileName: string) {
    await unlink(join(directory, fileName));
}
