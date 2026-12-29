import { randomUUID } from 'node:crypto';

const now = () => new Date().toISOString();
const DIVISIONS = {
  SERVICE: 'TRANSACTION_COMMISSION',
  TRAVEL: 'PARTNER_COMMISSION',
  BUSINESS_SUBSCRIPTION: 'SUBSCRIPTION',
  FEATURED_LISTING: 'SPONSORED_LISTING',
  POOL_PASSENGER: 'POOL_COMMISSION',
  POOL_GOODS: 'POOL_COMMISSION',
  MEMBERSHIP: 'SUBSCRIPTION',
  PAY_PER_USE: 'PAY_PER_USE',
};
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

export function createRevenueService(db) {
  function listAdmin() {
    return db.prepare(`SELECT division,provider_commission_bps AS providerCommissionBps,
      customer_fee_paise AS customerFeePaise,collection_mode AS collectionMode,enabled,disclosure,
      updated_at AS updatedAt FROM revenue_rules ORDER BY division`).all();
  }

  function listPublic() {
    return db.prepare(`SELECT division,collection_mode AS collectionMode,enabled,
      CASE WHEN enabled=1 THEN customer_fee_paise ELSE 0 END AS customerFeePaise,
      disclosure FROM revenue_rules ORDER BY division`).all().map((row) => ({
      ...row,
      enabled: Boolean(row.enabled),
      feeStatus: row.enabled ? 'CONFIGURED_NOT_A_PAYMENT_CONFIRMATION' : 'NO_FEE_ENABLED_IN_THIS_BUILD',
    }));
  }

  function update(adminId, divisionInput, input) {
    const division = String(divisionInput).toUpperCase();
    if (!Object.hasOwn(DIVISIONS, division)) throw fail('Unknown revenue division.');
    const commission = Number(input.providerCommissionBps ?? 0);
    const customerFee = Number(input.customerFeePaise ?? 0);
    const maxCommission = division === 'POOL_PASSENGER' ? 2000 : 3000;
    if (!Number.isInteger(commission) || commission < 0 || commission > maxCommission) throw fail(`Commission must be between 0 and ${maxCommission} basis points for this division.`);
    if (['MEMBERSHIP','PAY_PER_USE','BUSINESS_SUBSCRIPTION','FEATURED_LISTING'].includes(division) && commission !== 0) throw fail('This revenue type uses a disclosed customer/merchant fee, not a provider commission.');
    if (!Number.isSafeInteger(customerFee) || customerFee < 0 || customerFee > 100000000) throw fail('Customer fee is invalid.');
    const mode = String(input.collectionMode ?? DIVISIONS[division]).toUpperCase();
    if (mode !== DIVISIONS[division]) throw fail(`The ${division.toLowerCase()} division must use ${DIVISIONS[division]}.`);
    const enabled = input.enabled === true;
    const disclosure = String(input.disclosure ?? '').trim();
    const authorizationNote = String(input.authorizationNote ?? '').trim();
    if (!disclosure || disclosure.length < 20 || disclosure.length > 1000) throw fail('A clear customer/provider fee disclosure between 20 and 1000 characters is required.');
    if (enabled && authorizationNote.length < 12) throw fail('Enabling a revenue rule requires a documented authorization/contract review note.');
    if (division === 'POOL_PASSENGER' && enabled && commission > 2000) throw fail('Passenger pooling commission cannot exceed the driver-payout protection limit in this configuration.');
    if (['POOL_PASSENGER','POOL_GOODS'].includes(division) && enabled && input.poolingAuthorityConfirmed !== true) throw fail('Pooling monetization requires explicit State transport, licensing, insurance and payment-flow authorization.');
    if (division === 'TRAVEL' && enabled && (commission > 0 || customerFee > 0) && input.partnerFeeAuthorizationConfirmed !== true) {
      throw fail('Travel fees require explicit written partner authorization and legal review confirmation.');
    }
    const ts = now();
    const result = db.prepare(`UPDATE revenue_rules SET provider_commission_bps=?,customer_fee_paise=?,collection_mode=?,enabled=?,disclosure=?,updated_at=? WHERE division=?`)
      .run(commission, customerFee, mode, enabled ? 1 : 0, disclosure, ts, division);
    if (result.changes !== 1) throw fail('Revenue rule not found.', 404);
    db.prepare(`INSERT INTO audit_logs(id,actor_user_id,action,resource_type,resource_id,metadata_json,created_at)
      VALUES(?,?,'REVENUE_RULE_UPDATED','revenue_rule',?,?,?)`)
      .run(randomUUID(), adminId, division, JSON.stringify({ providerCommissionBps: commission, customerFeePaise: customerFee, collectionMode: mode, enabled, authorizationNote }), ts);
    return db.prepare(`SELECT division,provider_commission_bps AS providerCommissionBps,customer_fee_paise AS customerFeePaise,
      collection_mode AS collectionMode,enabled,disclosure,updated_at AS updatedAt FROM revenue_rules WHERE division=?`).get(division);
  }

  return { listAdmin, listPublic, update };
}
