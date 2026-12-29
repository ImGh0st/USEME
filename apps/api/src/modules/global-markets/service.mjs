const MARKET_STATUSES = new Set([
  'INACTIVE',
  'PENDING_REVIEW',
  'PILOT',
  'ACTIVE',
  'RESTRICTED',
  'SUSPENDED'
]);

export function createMarketProfile(input = {}) {
  if (!input.countryCode || !/^[A-Z]{2}$/.test(input.countryCode)) {
    throw new TypeError('ISO alpha-2 country code required.');
  }

  if (!input.currency || !/^[A-Z]{3}$/.test(input.currency)) {
    throw new TypeError('ISO 4217 currency code required.');
  }

  const status = input.status ?? 'PENDING_REVIEW';

  if (!MARKET_STATUSES.has(status)) {
    throw new TypeError('Invalid market status.');
  }

  return {
    countryCode: input.countryCode,
    currency: input.currency,
    timezone: input.timezone ?? null,
    languages: [...new Set(input.languages ?? [])],
    status,
    legalEntityApproved: input.legalEntityApproved === true,
    privacyApproved: input.privacyApproved === true,
    paymentsApproved: input.paymentsApproved === true,
    taxApproved: input.taxApproved === true,
    providerRulesApproved: input.providerRulesApproved === true
  };
}

export function canActivateMarket(profile) {
  if (!profile || profile.status === 'SUSPENDED') return false;

  return profile.legalEntityApproved &&
    profile.privacyApproved &&
    profile.paymentsApproved &&
    profile.taxApproved &&
    profile.providerRulesApproved;
}

export function activateMarket(profile) {
  if (!canActivateMarket(profile)) {
    throw new Error('Market activation requirements are incomplete.');
  }

  return { ...profile, status: 'ACTIVE' };
}
