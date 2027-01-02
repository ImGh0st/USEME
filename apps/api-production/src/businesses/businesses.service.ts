import {
  BadRequestException, ConflictException, ForbiddenException,
  Injectable, NotFoundException
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateBusinessDto, UpdateBusinessDto } from './businesses.dto.js';

const BUSINESS_EDITOR_ROLES = new Set(['OWNER', 'ADMIN']);
const BUSINESS_SELECT = {
  id: true, name: true, legalName: true, registrationCountry: true,
  email: true, phoneE164: true, status: true, verificationStatus: true,
  createdAt: true, updatedAt: true
} as const;

@Injectable()
export class BusinessesService {
  constructor(private readonly prisma: PrismaService) {}

  async listForUser(userId: string) {
    const memberships = await this.prisma.businessMembership.findMany({
      where: { userId },
      include: {
        business: {
          select: {
            ...BUSINESS_SELECT,
            _count: { select: { memberships: true, bookings: true } }
          }
        }
      },
      orderBy: { createdAt: 'desc' },
      take: 100
    });
    return memberships.map((membership) => ({
      ...membership.business,
      membershipRole: membership.role,
      permissions: membership.permissions
    }));
  }

  async create(userId: string, input: CreateBusinessDto) {
    const role = await this.prisma.userRole.findUnique({
      where: { userId_role: { userId, role: 'business' } },
      select: { role: true }
    });
    if (!role) throw new ForbiddenException('Add business capability to this account before registering a company.');

    const name = input.name.trim();
    if (name.length < 2) throw new BadRequestException('Business name is required.');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const business = await tx.business.create({
          data: {
            name,
            legalName: input.legalName?.trim() || null,
            registrationCountry: input.registrationCountry ?? 'IN',
            email: input.email?.trim().toLowerCase() || null,
            phoneE164: input.phoneE164 || null,
            creator: { connect: { id: userId } },
            memberships: {
              create: {
                role: 'OWNER',
                permissions: {},
                user: { connect: { id: userId } }
              }
            }
          },
          select: BUSINESS_SELECT
        });
        return { business, membershipRole: 'OWNER' };
      }, { isolationLevel: 'Serializable' });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new ConflictException('A business with this unique registration detail already exists.');
      }
      throw error;
    }
  }

  async detail(userId: string, businessId: string) {
    const membership = await this.prisma.businessMembership.findUnique({
      where: { businessId_userId: { businessId, userId } },
      include: {
        business: {
          select: {
            ...BUSINESS_SELECT,
            _count: { select: { memberships: true, bookings: true } }
          }
        }
      }
    });
    if (!membership) throw new NotFoundException('Business not found.');
    return {
      ...membership.business,
      membershipRole: membership.role,
      permissions: membership.permissions
    };
  }

  async update(userId: string, businessId: string, input: UpdateBusinessDto) {
    const membership = await this.prisma.businessMembership.findUnique({
      where: { businessId_userId: { businessId, userId } },
      select: { role: true }
    });
    if (!membership) throw new NotFoundException('Business not found.');
    if (!BUSINESS_EDITOR_ROLES.has(membership.role)) {
      throw new ForbiddenException('Only a business owner or administrator can edit company details.');
    }
    const data = {
      ...(input.name === undefined ? {} : { name: input.name.trim() }),
      ...(input.legalName === undefined ? {} : { legalName: input.legalName.trim() || null }),
      ...(input.registrationCountry === undefined ? {} : { registrationCountry: input.registrationCountry }),
      ...(input.email === undefined ? {} : { email: input.email.trim().toLowerCase() || null }),
      ...(input.phoneE164 === undefined ? {} : { phoneE164: input.phoneE164 || null })
    };
    if (Object.keys(data).length === 0) throw new BadRequestException('Provide at least one company field to update.');
    const changed = await this.prisma.business.updateMany({ where: { id: businessId }, data });
    if (changed.count !== 1) throw new NotFoundException('Business not found.');
    return this.detail(userId, businessId);
  }
}
