import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { UpdateRevenueRuleDto } from './revenue.dto.js';

const MODES: Record<string, string> = {
  SERVICE: 'TRANSACTION_COMMISSION',
  TRAVEL: 'PARTNER_COMMISSION',
  BUSINESS_SUBSCRIPTION: 'SUBSCRIPTION',
  FEATURED_LISTING: 'SPONSORED_LISTING',
  POOL_PASSENGER: 'POOL_COMMISSION',
  POOL_GOODS: 'POOL_COMMISSION',
  MEMBERSHIP: 'SUBSCRIPTION',
  PAY_PER_USE: 'PAY_PER_USE'
};

const NO_COMMISSION = new Set(['BUSINESS_SUBSCRIPTION', 'FEATURED_LISTING', 'MEMBERSHIP', 'PAY_PER_USE']);
const VALID_DIVISIONS = Object.keys(MODES);

@Injectable()
export class RevenueService {
  constructor(private readonly prisma: PrismaService) {}

  async listPublic() {
    const rows = await this.prisma.revenueRule.findMany({ orderBy: { division: 'asc' } });
    return rows.map((row) => ({
      division: row.division,
      collectionMode: row.collectionMode,
      enabled: row.enabled,
      customerFeePaise: row.enabled ? row.customerFeePaise.toString() : '0',
      disclosure: row.disclosure,
      feeStatus: row.enabled ? 'CONFIGURED_NOT_A_PAYMENT_CONFIRMATION' : 'NO_FEE_ENABLED_IN_THIS_BUILD',
      paymentCollectionConfigured: false
    }));
  }

  async listAdmin() {
    const rows = await this.prisma.revenueRule.findMany({ orderBy: { division: 'asc' } });
    return rows.map((row) => ({
      id: row.id,
      division: row.division,
      providerCommissionBps: row.providerCommissionBps,
      customerFeePaise: row.customerFeePaise.toString(),
      collectionMode: row.collectionMode,
      enabled: row.enabled,
      disclosure: row.disclosure,
      updatedAt: row.updatedAt
    }));
  }

  async update(adminId: string, divisionInput: string, input: UpdateRevenueRuleDto) {
    const division = String(divisionInput ?? '').trim().toUpperCase();
    if (!VALID_DIVISIONS.includes(division)) throw new BadRequestException('Unknown revenue division.');

    const commission = input.providerCommissionBps ?? 0;
    const customerFee = input.customerFeePaise ?? 0;
    const maximumCommission = division === 'POOL_PASSENGER' ? 2000 : 3000;
    if (commission > maximumCommission) {
      throw new BadRequestException(`Commission must not exceed ${maximumCommission} basis points for this division.`);
    }
    if (NO_COMMISSION.has(division) && commission !== 0) {
      throw new BadRequestException('This revenue type uses a disclosed customer/merchant fee, not a provider commission.');
    }
    if (!Number.isSafeInteger(customerFee) || customerFee < 0 || customerFee > 100000000) {
      throw new BadRequestException('Customer fee is invalid.');
    }
    const collectionMode = String(input.collectionMode ?? MODES[division]).trim().toUpperCase();
    if (collectionMode !== MODES[division]) {
      throw new BadRequestException(`The ${division.toLowerCase()} division must use ${MODES[division]}.`);
    }

    const disclosure = String(input.disclosure ?? '').trim();
    if (disclosure.length < 20 || disclosure.length > 1000) {
      throw new BadRequestException('A clear customer/provider fee disclosure between 20 and 1000 characters is required.');
    }
    const authorizationNote = String(input.authorizationNote ?? '').trim();
    if (input.enabled && authorizationNote.length < 12) {
      throw new BadRequestException('Enabling a revenue rule requires a documented authorization/contract review note.');
    }
    if (['POOL_PASSENGER', 'POOL_GOODS'].includes(division) && input.enabled && input.poolingAuthorityConfirmed !== true) {
      throw new BadRequestException('Pooling monetization requires explicit State transport, licensing, insurance and payment-flow authorization.');
    }
    if (division === 'TRAVEL' && input.enabled && (commission > 0 || customerFee > 0) && input.partnerFeeAuthorizationConfirmed !== true) {
      throw new BadRequestException('Travel fees require explicit written partner authorization and legal review confirmation.');
    }

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.revenueRule.findUnique({ where: { division } });
      if (!current) throw new NotFoundException('Revenue rule is not seeded. Apply the revenue defaults migration before editing policies.');
      const updated = await tx.revenueRule.update({
        where: { division },
        data: {
          providerCommissionBps: commission,
          customerFeePaise: BigInt(customerFee),
          collectionMode,
          enabled: input.enabled === true,
          disclosure
        }
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: adminId,
          action: 'REVENUE_RULE_UPDATED',
          resourceType: 'revenue_rule',
          resourceId: division,
          metadata: {
            providerCommissionBps: commission,
            customerFeePaise: String(customerFee),
            collectionMode,
            enabled: input.enabled === true,
            authorizationNote,
            poolingAuthorityConfirmed: input.poolingAuthorityConfirmed === true,
            partnerFeeAuthorizationConfirmed: input.partnerFeeAuthorizationConfirmed === true,
            paymentCollectionConfigured: false
          } as Prisma.InputJsonValue
        }
      });
      return {
        division: updated.division,
        providerCommissionBps: updated.providerCommissionBps,
        customerFeePaise: updated.customerFeePaise.toString(),
        collectionMode: updated.collectionMode,
        enabled: updated.enabled,
        disclosure: updated.disclosure,
        updatedAt: updated.updatedAt,
        paymentCollectionConfigured: false
      };
    });
  }
}
