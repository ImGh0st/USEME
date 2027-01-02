import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AddWorkerSkillDto, UpdateWorkerProfileDto, WorkerAvailabilityDto } from './workers.dto.js';

@Injectable()
export class WorkersService {
  constructor(private readonly prisma: PrismaService) {}

  async addSkill(userId: string, input: AddWorkerSkillDto) {
    const category = await this.prisma.serviceCategory.findFirst({
      where: {
        id: input.categoryId,
        active: true,
        launchStatus: 'AVAILABLE',
        OR: [{ parentId: null }, { parent: { is: { active: true } } }]
      },
      select: { id: true, name: true }
    });
    if (!category) throw new BadRequestException('This category is not currently open for worker onboarding.');
    const profile = await this.prisma.workerProfile.findUnique({ where: { userId } });
    if (!profile) throw new NotFoundException('Create a worker profile before adding services.');

    const skillName = input.skillName?.trim() || null;
    const existing = await this.prisma.workerSkill.findFirst({
      where: { workerUserId: userId, categoryId: category.id, skillName }
    });
    if (existing) throw new ConflictException('This service is already listed on your worker profile.');

    try {
      const skill = await this.prisma.workerSkill.create({
        data: {
          workerUserId: userId,
          categoryId: category.id,
          skillName,
          proficiency: input.proficiency ?? 'BASIC'
        }
      });
      return { id: skill.id, category, skillName: skill.skillName, proficiency: skill.proficiency };
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new ConflictException('This service is already listed on your worker profile.');
      }
      throw error;
    }
  }

  async listMySkills(userId: string) {
    const rows = await this.prisma.workerSkill.findMany({
      where: { workerUserId: userId },
      include: { category: { select: { id: true, slug: true, name: true, launchStatus: true } } },
      orderBy: [{ category: { sortOrder: 'asc' } }, { skillName: 'asc' }]
    });
    return rows.map((item) => ({
      id: item.id,
      category: item.category,
      skillName: item.skillName,
      proficiency: item.proficiency
    }));
  }

  async updateProfile(userId: string, input: UpdateWorkerProfileDto) {
    const categoryIds = [...new Set(input.categoryIds)];
    try {
      return await this.prisma.$transaction(async (tx) => {
        const categories = categoryIds.length
          ? await tx.serviceCategory.findMany({
              where: {
                id: { in: categoryIds },
                active: true,
                launchStatus: 'AVAILABLE',
                OR: [{ parentId: null }, { parent: { is: { active: true } } }]
              },
              select: { id: true }
            })
          : [];
        if (categories.length !== categoryIds.length) {
          throw new BadRequestException('One or more selected services are unavailable for worker onboarding.');
        }

        const profile = await tx.workerProfile.update({
          where: { userId },
          data: {
            headline: input.headline.trim(),
            bio: input.bio.trim(),
            experienceYears: input.experienceYears
          },
          select: {
            headline: true, bio: true, experienceYears: true, qualificationLevel: true,
            verificationStatus: true, availability: true, serviceRadiusKm: true
          }
        });
        await tx.workerSkill.deleteMany({ where: { workerUserId: userId } });
        if (categoryIds.length) {
          await tx.workerSkill.createMany({
            data: categoryIds.map((categoryId) => ({
              workerUserId: userId, categoryId, skillName: null, proficiency: 'BASIC'
            }))
          });
        }
        return { ...profile, categoryIds };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034') {
        throw new ConflictException('Worker profile changed concurrently. Refresh and try again.');
      }
      throw error;
    }
  }

    async updateAvailability(userId: string, input: WorkerAvailabilityDto) {
    const result = await this.prisma.workerProfile.updateMany({
      where: { userId },
      data: {
        availability: input.availability,
        ...(input.experienceYears === undefined ? {} : { experienceYears: input.experienceYears })
      }
    });
    if (result.count !== 1) throw new NotFoundException('Worker profile not found.');
    return this.prisma.workerProfile.findUnique({
      where: { userId },
      select: { headline: true, experienceYears: true, qualificationLevel: true, verificationStatus: true, availability: true, serviceRadiusKm: true }
    });
  }
}
