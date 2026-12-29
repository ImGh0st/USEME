const VALID_STATUSES = new Set([
  'VERIFIED',
  'ACTIVE',
  'AVAILABLE',
]);

const BLOCKED_STATUSES = new Set([
  'SUSPENDED',
  'BANNED',
  'REJECTED',
  'INACTIVE',
]);

function normalise(value) {
  return String(value ?? '').trim().toLowerCase();
}

function distanceKm(a, b) {
  if (!a || !b) return null;

  const lat1 = Number(a.latitude);
  const lon1 = Number(a.longitude);
  const lat2 = Number(b.latitude);
  const lon2 = Number(b.longitude);

  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return null;
  if (Math.abs(lat1) > 90 || Math.abs(lat2) > 90) return null;
  if (Math.abs(lon1) > 180 || Math.abs(lon2) > 180) return null;

  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) *
    Math.cos(lat2 * rad) *
    Math.sin(dLon / 2) ** 2;

  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

function providerEligibility(provider, need) {
  const reasons = [];

  if (!provider || typeof provider !== 'object') {
    return { eligible: false, reasons: ['INVALID_PROVIDER'] };
  }

  if (!provider.id) reasons.push('MISSING_PROVIDER_ID');

  const status = String(provider.status ?? '').toUpperCase();

  if (BLOCKED_STATUSES.has(status)) {
    reasons.push('PROVIDER_BLOCKED');
  } else if (!VALID_STATUSES.has(status)) {
    reasons.push('STATUS_NOT_VERIFIED_ACTIVE');
  }

  if (provider.verified !== true) {
    reasons.push('IDENTITY_OR_BUSINESS_NOT_VERIFIED');
  }

  if (provider.available === false) {
    reasons.push('NOT_AVAILABLE');
  }

  if (provider.suspended === true) {
    reasons.push('PROVIDER_SUSPENDED');
  }

  const categories = Array.isArray(provider.categories)
    ? provider.categories.map(normalise)
    : [];

  const requested = [
    ...(Array.isArray(need.matchedCategories) ? need.matchedCategories : []),
    need.category,
  ].map(normalise).filter(Boolean);

  const categoryMatches = requested.some((category) =>
    categories.includes(category)
  );

  if (!categoryMatches) reasons.push('CATEGORY_NOT_SUPPORTED');

  if (need.requiresQualification === true &&
      provider.qualified !== true) {
    reasons.push('QUALIFICATION_REQUIRED');
  }

  if (need.requiresLicense === true &&
      provider.licenseVerified !== true) {
    reasons.push('LICENSE_NOT_VERIFIED');
  }

  return {
    eligible: reasons.length === 0,
    reasons,
    categoryMatches,
  };
}

export function scoreProvider(provider, need, options = {}) {
  const eligibility = providerEligibility(provider, need);

  if (!eligibility.eligible) {
    return {
      providerId: provider?.id ?? null,
      eligible: false,
      score: 0,
      reasons: eligibility.reasons,
    };
  }

  const weights = {
    category: 35,
    verification: 20,
    availability: 15,
    location: 15,
    quality: 10,
    responsiveness: 5,
    ...options.weights,
  };

  const totalWeight = Object.values(weights).reduce(
    (sum, value) => sum + value,
    0
  );

  if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
    throw new Error('Matching weights must have a positive total.');
  }

  let score = 0;
  const reasons = [];

  score += weights.category;
  reasons.push('CATEGORY_MATCH');

  score += weights.verification;
  reasons.push('VERIFIED_PROVIDER');

  if (provider.available === true) {
    score += weights.availability;
    reasons.push('AVAILABLE_NOW');
  }

  const distance = distanceKm(need.location, provider.location);
  const maxDistance = Number(need.maxDistanceKm ?? options.maxDistanceKm ?? 50);

  if (distance !== null && Number.isFinite(maxDistance) && maxDistance >= 0) {
    if (distance > maxDistance) {
      return {
        providerId: provider.id,
        eligible: false,
        score: 0,
        distanceKm: distance,
        reasons: ['OUTSIDE_SERVICE_DISTANCE'],
      };
    }

    score += weights.location *
      (1 - Math.min(distance / Math.max(maxDistance, 1), 1));
    reasons.push('LOCATION_COMPATIBLE');
  } else {
    reasons.push('LOCATION_NOT_VERIFIED_FOR_DISTANCE');
  }

  const rating = Number(provider.rating);
  if (Number.isFinite(rating) && rating >= 0 && rating <= 5) {
    score += weights.quality * (rating / 5);
    reasons.push('QUALITY_SIGNAL_AVAILABLE');
  }

  const responseRate = Number(provider.responseRate);
  if (Number.isFinite(responseRate) &&
      responseRate >= 0 && responseRate <= 100) {
    score += weights.responsiveness * responseRate / 100;
    reasons.push('RESPONSIVENESS_SIGNAL_AVAILABLE');
  }

  return {
    providerId: provider.id,
    eligible: true,
    score: Math.round((score / totalWeight) * 10000) / 100,
    distanceKm: distance === null ? null : Math.round(distance * 100) / 100,
    reasons,
  };
}

export function rankProviders(providers, need, options = {}) {
  if (!Array.isArray(providers)) {
    throw new TypeError('Providers must be an array.');
  }

  if (!need || typeof need !== 'object') {
    throw new TypeError('A valid need is required.');
  }

  const seen = new Set();

  return providers
    .map((provider) => scoreProvider(provider, need, options))
    .filter((result) => {
      if (!result.eligible || !result.providerId) return false;
      if (seen.has(result.providerId)) return false;
      seen.add(result.providerId);
      return true;
    })
    .sort((a, b) =>
      b.score - a.score ||
      String(a.providerId).localeCompare(String(b.providerId))
    );
}

export function explainMatch(result) {
  if (!result || typeof result !== 'object') {
    throw new TypeError('A match result is required.');
  }

  return {
    providerId: result.providerId,
    eligible: result.eligible === true,
    score: result.score ?? 0,
    reasons: Array.isArray(result.reasons) ? [...result.reasons] : [],
    distanceKm: result.distanceKm ?? null,
  };
}
