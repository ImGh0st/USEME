import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CreateCategoryDto,
  SetCategoryLaunchStatusDto,
  UpdateCategoryInterestDto
} from './admin.dto.js';

const CATEGORY_LAUNCH_STATUSES = new Set([
  'AVAILABLE',
  'VERIFICATION_REQUIRED',
  'LICENSE_REQUIRED',
  'PARTNER_REQUIRED',
  'REGION_REVIEW_REQUIRED',
  'CATEGORY',
  'DISABLED'
]);
const REVIEW_STATUSES = new Set(['PUBLISHED', 'HIDDEN', 'PENDING']);
const INTEREST_STATUSES = new Set(['OPEN', 'CONTACTED', 'RESOLVED']);

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  private async audit(
    tx: Prisma.TransactionClient,
    actorUserId: string,
    action: string,
    resourceType: string,
    resourceId?: string,
    metadata: Prisma.InputJsonValue = {}
  ): Promise<void> {
    await tx.adminAuditLog.create({
      data: {
        actorUserId,
        action,
        resourceType,
        resourceId,
        metadata
      }
    });
  }

  async overview() {
    const [
      users,
      workers,
      businesses,
      openBookings,
      completedBookings,
      pendingVerifications,
      categories,
      recentBookings
    ] = await Promise.all([
      this.prisma.user.count({ where: { status: 'ACTIVE' } }),
      this.prisma.workerProfile.count(),
      this.prisma.business.count(),
      this.prisma.booking.count({ where: { status: { notIn: ['COMPLETED', 'CANCELLED'] } } }),
      this.prisma.booking.count({ where: { status: 'COMPLETED' } }),
      this.prisma.workerProfile.count({ where: { verificationStatus: { in: ['PENDING', 'UNVERIFIED'] } } }),
      this.prisma.serviceCategory.count({ where: { active: true } }),
      this.prisma.booking.findMany({
        take: 8,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          title: true,
          status: true,
          urgency: true,
          createdAt: true,
          customer: { select: { displayName: true } },
          category: { select: { name: true } }
        }
      })
    ]);

    return {
      users,
      workers,
      businesses,
      openBookings,
      completedBookings,
      pendingVerifications,
      categories,
      recentBookings: recentBookings.map((booking) => ({
        id: booking.id,
        title: booking.title,
        status: booking.status,
        urgency: booking.urgency,
        createdAt: booking.createdAt,
        customerName: booking.customer.displayName,
        categoryName: booking.category.name
      }))
    };
  }

  async listUsers() {
    const users = await this.prisma.user.findMany({
      take: 200,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        displayName: true,
        email: true,
        status: true,
        createdAt: true,
        roles: { select: { role: true } }
      }
    });
    return users.map((user) => ({
      id: user.id,
      displayName: user.displayName,
      email: user.email,
      status: user.status,
      createdAt: user.createdAt,
      roles: user.roles.map((item) => item.role)
    }));
  }

  async listBookings() {
    const bookings = await this.prisma.booking.findMany({
      take: 200,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        title: true,
        status: true,
        urgency: true,
        createdAt: true,
        customer: { select: { displayName: true } },
        worker: { select: { displayName: true } },
        category: { select: { name: true } }
      }
    });
    return bookings.map((booking) => ({
      id: booking.id,
      title: booking.title,
      status: booking.status,
      urgency: booking.urgency,
      createdAt: booking.createdAt,
      customerName: booking.customer.displayName,
      workerName: booking.worker?.displayName ?? null,
      categoryName: booking.category.name
    }));
  }

  async listCategories() {
    const rows = await this.prisma.serviceCategory.findMany({
      orderBy: [{ parentId: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        slug: true,
        name: true,
        description: true,
        icon: true,
        active: true,
        parentId: true,
        sortOrder: true,
        launchStatus: true,
        eligibilityNote: true,
        parent: { select: { name: true } }
      }
    });
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: row.description,
      icon: row.icon,
      active: row.active,
      parentId: row.parentId,
      parentName: row.parent?.name ?? null,
      sortOrder: row.sortOrder,
      launchStatus: row.launchStatus,
      eligibilityNote: row.eligibilityNote
    }));
  }

  async listCategoryInterests() {
    const rows = await this.prisma.categoryInterestRequest.findMany({
      take: 500,
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { displayName: true, email: true } },
        category: {
          select: {
            name: true,
            slug: true,
            launchStatus: true,
            parent: { select: { name: true } }
          }
        }
      }
    });
    const statusPriority: Record<string, number> = { OPEN: 0, CONTACTED: 1, RESOLVED: 2 };
    return rows.map((row) => ({
      id: row.id,
      status: row.status,
      note: row.note,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      customerName: row.user.displayName,
      customerEmail: row.user.email,
      categoryName: row.category.name,
      categorySlug: row.category.slug,
      launchStatus: row.category.launchStatus,
      parentName: row.category.parent?.name ?? null
    })).sort((left, right) =>
      (statusPriority[left.status] ?? 99) - (statusPriority[right.status] ?? 99) ||
      right.createdAt.getTime() - left.createdAt.getTime()
    );
  }

  async updateCategoryInterest(adminId: string, interestId: string, input: UpdateCategoryInterestDto) {
    const status = String(input.status ?? '').toUpperCase();
    const note = String(input.note ?? '').trim();
    if (!INTEREST_STATUSES.has(status)) throw new BadRequestException('Choose a valid interest status.');
    if (note.length < 8 || note.length > 500) throw new BadRequestException('Add a review note between 8 and 500 characters.');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.categoryInterestRequest.update({
          where: { id: interestId },
          data: { status },
          select: { id: true, status: true, updatedAt: true }
        });
        await this.audit(tx, adminId, 'CATEGORY_INTEREST_REVIEWED', 'category_interest', interestId, {
          status,
          note
        });
        return updated;
      });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
        throw new NotFoundException('Service interest request not found.');
      }
      throw error;
    }
  }

  async listReviews() {
    const rows = await this.prisma.review.findMany({
      take: 200,
      orderBy: { createdAt: 'desc' },
      include: {
        reviewer: { select: { displayName: true } },
        reviewee: { select: { displayName: true } },
        booking: { select: { title: true } }
      }
    });
    return rows.map((row) => ({
      id: row.id,
      overallRating: row.overallRating,
      comment: row.comment,
      status: row.moderationStatus,
      createdAt: row.createdAt,
      reviewerName: row.reviewer.displayName,
      revieweeName: row.reviewee.displayName,
      bookingTitle: row.booking.title
    }));
  }

  async setReviewStatus(adminId: string, reviewId: string, statusInput: string) {
    const status = String(statusInput ?? '').toUpperCase();
    if (!REVIEW_STATUSES.has(status)) throw new BadRequestException('Choose a valid moderation status.');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const review = await tx.review.update({
          where: { id: reviewId },
          data: { moderationStatus: status },
          select: { id: true, moderationStatus: true }
        });
        await this.audit(tx, adminId, 'REVIEW_MODERATED', 'review', reviewId, { status });
        return { id: review.id, status: review.moderationStatus };
      });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
        throw new NotFoundException('Review not found.');
      }
      throw error;
    }
  }

  async createCategory(adminId: string, input: CreateCategoryDto) {
    const name = String(input.name ?? '').trim();
    const description = String(input.description ?? '').trim();
    const icon = String(input.icon ?? '✦').trim().slice(0, 16);
    const slug = String(input.slug ?? name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).trim();
    if (name.length < 2 || name.length > 90 || !/^[a-z0-9-]{2,90}$/.test(slug)) {
      throw new BadRequestException('Enter a valid category name and slug.');
    }
    if (input.parentId) {
      const parent = await this.prisma.serviceCategory.findUnique({
        where: { id: input.parentId },
        select: { id: true, parentId: true }
      });
      if (!parent) throw new NotFoundException('Parent service category not found.');
      if (parent.parentId) throw new BadRequestException('Only a top-level division can contain service categories.');
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const category = await tx.serviceCategory.create({
          data: {
            name,
            slug,
            description: description.slice(0, 500),
            icon,
            parentId: input.parentId ?? null,
            sortOrder: input.sortOrder ?? 500,
            launchStatus: input.parentId ? 'AVAILABLE' : 'CATEGORY'
          },
          select: {
            id: true,
            slug: true,
            name: true,
            description: true,
            icon: true,
            active: true,
            parentId: true,
            sortOrder: true,
            launchStatus: true
          }
        });
        await this.audit(tx, adminId, 'CATEGORY_CREATED', 'service_category', category.id);
        return category;
      });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new ConflictException('A category with that slug already exists.');
      }
      throw error;
    }
  }

  async setCategoryActive(adminId: string, categoryId: string, active: boolean) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const category = await tx.serviceCategory.update({
          where: { id: categoryId },
          data: { active },
          select: { id: true, slug: true, name: true, description: true, icon: true, active: true }
        });
        await this.audit(tx, adminId, active ? 'CATEGORY_ENABLED' : 'CATEGORY_DISABLED', 'service_category', categoryId);
        return category;
      });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
        throw new NotFoundException('Category not found.');
      }
      throw error;
    }
  }

  async setCategoryLaunchStatus(adminId: string, categoryId: string, input: SetCategoryLaunchStatusDto) {
    const launchStatus = String(input.launchStatus ?? '').toUpperCase();
    const reviewNote = String(input.reviewNote ?? '').trim();
    if (!CATEGORY_LAUNCH_STATUSES.has(launchStatus)) {
      throw new BadRequestException('Choose a valid service activation status.');
    }
    if (reviewNote.length < 20 || reviewNote.length > 1000) {
      throw new BadRequestException('Record a review note between 20 and 1,000 characters.');
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const category = await tx.serviceCategory.findUnique({
          where: { id: categoryId },
          select: { id: true, parentId: true }
        });
        if (!category) throw new NotFoundException('Category not found.');
        if (category.parentId && launchStatus === 'CATEGORY') {
          throw new BadRequestException('Only a division/group may use CATEGORY status.');
        }
        if (!category.parentId && launchStatus !== 'CATEGORY' && launchStatus !== 'DISABLED') {
          throw new BadRequestException('A division/group cannot be directly bookable. Change the status of its individual services.');
        }
        const updated = await tx.serviceCategory.update({
          where: { id: categoryId },
          data: { launchStatus, eligibilityNote: reviewNote },
          select: { id: true, slug: true, name: true, launchStatus: true, eligibilityNote: true }
        });
        await this.audit(tx, adminId, 'CATEGORY_LAUNCH_STATUS_CHANGED', 'service_category', categoryId, {
          launchStatus,
          reviewNote
        });
        return updated;
      });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
        throw new NotFoundException('Category not found.');
      }
      throw error;
    }
  }
}
