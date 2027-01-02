export interface NeedClassification {
  category: string;
  matchedCategories: string[];
  requiresClarification: boolean;
  originalDescription: string;
  classificationMethod: 'RULE_BASED';
  requiresHumanReview: true;
}

const RULES: ReadonlyArray<{ category: string; keywords: readonly string[] }> = [
  { category: 'HOME_SERVICES', keywords: ['electrician', 'plumber', 'cleaning', 'repair'] },
  { category: 'TRANSPORT', keywords: ['transport', 'taxi', 'vehicle', 'driver', 'moving'] },
  { category: 'HEALTHCARE', keywords: ['doctor', 'hospital', 'medical', 'nurse'] },
  { category: 'EDUCATION', keywords: ['teacher', 'tutor', 'course', 'education'] },
  { category: 'PROFESSIONAL', keywords: ['lawyer', 'accountant', 'consultant'] },
  { category: 'PROCUREMENT', keywords: ['buy', 'purchase', 'supplier', 'product'] }
];

/** Deterministic hinting only; it never establishes eligibility or makes a booking decision. */
export function classifyNeed(descriptionInput: string): NeedClassification {
  const description = descriptionInput.trim();
  if (!description || description.length > 10_000) {
    throw new TypeError('A valid need description is required.');
  }
  const normalized = description.toLocaleLowerCase('en');
  const matches = RULES.filter((rule) => rule.keywords.some((keyword) => normalized.includes(keyword)));
  return {
    category: matches.length === 1 ? matches[0].category : matches.length > 1 ? 'MULTI_CATEGORY' : 'GENERAL',
    matchedCategories: matches.map((item) => item.category),
    requiresClarification: matches.length !== 1,
    originalDescription: description,
    classificationMethod: 'RULE_BASED',
    requiresHumanReview: true
  };
}
