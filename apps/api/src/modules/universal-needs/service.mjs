import { randomUUID } from 'node:crypto';

const ALLOWED_URGENCY = new Set([
  'LOW', 'NORMAL', 'HIGH', 'URGENT', 'EMERGENCY'
]);

const ALLOWED_STATUS = new Set([
  'DRAFT', 'REQUESTED', 'CLARIFICATION_REQUIRED',
  'MATCHING', 'QUOTED', 'ACCEPTED', 'IN_PROGRESS',
  'COMPLETED', 'CANCELLED', 'DISPUTED', 'ON_HOLD'
]);

export function classifyNeed(input = {}) {
  const description = String(input.description ?? '').trim();

  if (!description || description.length > 10000) {
    throw new TypeError('A valid need description is required.');
  }

  const text = description.toLowerCase();

  const categories = [
    {
      category: 'HOME_SERVICES',
      keywords: ['electrician', 'plumber', 'cleaning', 'repair']
    },
    {
      category: 'TRANSPORT',
      keywords: ['transport', 'taxi', 'vehicle', 'driver', 'moving']
    },
    {
      category: 'HEALTHCARE',
      keywords: ['doctor', 'hospital', 'medical', 'nurse']
    },
    {
      category: 'EDUCATION',
      keywords: ['teacher', 'tutor', 'course', 'education']
    },
    {
      category: 'PROFESSIONAL',
      keywords: ['lawyer', 'accountant', 'consultant']
    },
    {
      category: 'PROCUREMENT',
      keywords: ['buy', 'purchase', 'supplier', 'product']
    }
  ];

  const matches = categories.filter(item =>
    item.keywords.some(keyword => text.includes(keyword))
  );

  return {
    category: matches.length === 1
      ? matches[0].category
      : matches.length > 1
        ? 'MULTI_CATEGORY'
        : 'GENERAL',
    matchedCategories: matches.map(item => item.category),
    requiresClarification: matches.length !== 1,
    originalDescription: description,
    classificationMethod: 'RULE_BASED',
    requiresHumanReview: true
  };
}

export function createNeed(input = {}) {
  const classification = classifyNeed(input);
  const urgency = String(input.urgency ?? 'NORMAL').toUpperCase();

  if (!ALLOWED_URGENCY.has(urgency)) {
    throw new TypeError('Unsupported urgency.');
  }

  return {
    id: randomUUID(),
    reference: `USEME-${randomUUID().slice(0, 8).toUpperCase()}`,
    customerId: input.customerId ?? null,
    description: classification.originalDescription,
    category: input.category ?? classification.category,
    matchedCategories: classification.matchedCategories,
    location: input.location ?? null,
    budget: input.budget ?? null,
    currency: input.currency ?? null,
    urgency,
    status: classification.requiresClarification
      ? 'CLARIFICATION_REQUIRED'
      : 'REQUESTED',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    metadata: {
      classificationMethod: classification.classificationMethod,
      requiresHumanReview: true
    }
  };
}

export function validateNeedStatus(status) {
  return ALLOWED_STATUS.has(status);
}
