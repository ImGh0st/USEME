const MAX_LANGUAGE_TAG_LENGTH = 64;

export const LANGUAGE_SETTINGS = Object.freeze([
  'display',
  'reading',
  'speaking',
  'translationTarget',
  'voiceAssistant',
  'search',
  'notifications',
  'subtitles'
]);

export function validateLanguageTag(tag) {
  if (typeof tag !== 'string' || !tag.trim() || tag.length > MAX_LANGUAGE_TAG_LENGTH) {
    throw new TypeError('A valid BCP 47 language tag is required.');
  }

  try {
    const canonical = Intl.getCanonicalLocales(tag.trim());
    if (canonical.length !== 1) throw new TypeError('A single BCP 47 language tag is required.');
    return canonical[0];
  } catch {
    throw new TypeError('Unsupported language tag format.');
  }
}

export function createLanguageProfile(input = {}) {
  const profile = {};

  for (const setting of LANGUAGE_SETTINGS) {
    const value = input[setting];
    profile[setting] = value ? validateLanguageTag(value) : null;
  }

  return profile;
}

export function preserveTranslation(original, translated, metadata = {}) {
  if (typeof original !== 'string' || !original.trim()) {
    throw new TypeError('Original content is required.');
  }

  if (typeof translated !== 'string' || !translated.trim()) {
    throw new TypeError('Translated content is required.');
  }

  const confidence = metadata.confidence ?? null;

  if (
    confidence !== null &&
    (typeof confidence !== 'number' || confidence < 0 || confidence > 1)
  ) {
    throw new TypeError('Confidence must be between 0 and 1.');
  }

  return {
    original,
    translated,
    sourceLanguage: metadata.sourceLanguage
      ? validateLanguageTag(metadata.sourceLanguage)
      : null,
    targetLanguage: metadata.targetLanguage
      ? validateLanguageTag(metadata.targetLanguage)
      : null,
    confidence,
    provider: metadata.provider ?? 'UNCONFIGURED',
    requiresHumanConfirmation: metadata.highStakes === true ||
      confidence === null || confidence < 0.85,
    createdAt: new Date().toISOString()
  };
}
