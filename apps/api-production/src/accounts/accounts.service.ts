import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RegionalPreferencesDto } from './preferences.dto.js';

const LANGUAGE_SETTINGS = [
  'display', 'reading', 'speaking', 'translationTarget',
  'voiceAssistant', 'search', 'notifications', 'subtitles'
] as const;

const DEFAULT_LANGUAGE_PROFILE = Object.freeze({
  display: 'en', reading: 'en', speaking: 'en', translationTarget: 'en',
  voiceAssistant: 'en', search: 'en', notifications: 'en', subtitles: 'en'
});

const FALLBACK_CURRENCIES = [
  'AED','AFN','ALL','AMD','ANG','AOA','ARS','AUD','AWG','AZN','BAM','BBD','BDT','BGN','BHD','BIF','BMD','BND','BOB','BRL',
  'BSD','BTN','BWP','BYN','BZD','CAD','CDF','CHF','CLP','CNY','COP','CRC','CUP','CVE','CZK','DJF','DKK','DOP','DZD','EGP',
  'ERN','ETB','EUR','FJD','FKP','GBP','GEL','GHS','GIP','GMD','GNF','GTQ','GYD','HKD','HNL','HTG','HUF','IDR','ILS','INR',
  'IQD','IRR','ISK','JMD','JOD','JPY','KES','KGS','KHR','KMF','KPW','KRW','KWD','KYD','KZT','LAK','LBP','LKR','LRD','LSL',
  'LYD','MAD','MDL','MGA','MKD','MMK','MNT','MOP','MRU','MUR','MVR','MWK','MXN','MYR','MZN','NAD','NGN','NIO','NOK','NPR',
  'NZD','OMR','PAB','PEN','PGK','PHP','PKR','PLN','PYG','QAR','RON','RSD','RUB','RWF','SAR','SBD','SCR','SDG','SEK','SGD',
  'SHP','SLE','SLL','SOS','SRD','SSP','STN','SYP','SZL','THB','TJS','TMT','TND','TOP','TRY','TTD','TWD','TZS','UAH','UGX',
  'USD','UYU','UZS','VES','VND','VUV','WST','XAF','XCD','XOF','XPF','YER','ZAR','ZMW','ZWL'
];

function supportedCurrencies(): string[] {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: 'currency') => string[] };
  return intl.supportedValuesOf ? intl.supportedValuesOf('currency') : FALLBACK_CURRENCIES;
}

const CURRENCY_SET = new Set(supportedCurrencies());
const DEFAULT_PREFERENCES = Object.freeze({
  countryCode: 'IN',
  locale: 'en-IN',
  currency: 'INR',
  timeZone: 'Asia/Kolkata',
  languageProfile: DEFAULT_LANGUAGE_PROFILE
});

function validCountryCode(value: string): string {
  if (!/^[A-Za-z]{2}$/.test(value)) throw new BadRequestException('A two-letter ISO 3166-1 country code is required.');
  const code = value.toUpperCase();
  const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(code);
  if (!name || name === code || name === 'Unknown Region') {
    throw new BadRequestException('Unsupported country/region code.');
  }
  return code;
}

function validLocale(value: string): string {
  if (!value || value.length > 64) throw new BadRequestException('A valid BCP 47 locale tag is required.');
  let canonical: string;
  try {
    const parsed = Intl.getCanonicalLocales(value.trim());
    if (parsed.length !== 1) throw new Error('Expected a single locale.');
    canonical = parsed[0];
  } catch {
    throw new BadRequestException('A valid BCP 47 locale tag is required.');
  }
  if (Intl.DateTimeFormat.supportedLocalesOf([canonical]).length === 0) {
    throw new BadRequestException('This server runtime does not have locale data for the selected locale.');
  }
  return canonical;
}

function validCurrency(value: string): string {
  if (!/^[A-Za-z]{3}$/.test(value)) throw new BadRequestException('A three-letter ISO 4217 currency code is required.');
  const code = value.toUpperCase();
  if (!CURRENCY_SET.has(code)) throw new BadRequestException('Unsupported currency code.');
  return code;
}

function validTimeZone(value: string): string {
  if (!value || value.length > 80) throw new BadRequestException('An IANA time-zone identifier is required.');
  try {
    return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    throw new BadRequestException('Unsupported IANA time-zone identifier.');
  }
}

function normalizeLanguageProfile(input: Record<string, unknown>, base: Record<string, string>) {
  const unknown = Object.keys(input).filter((key) => !LANGUAGE_SETTINGS.includes(key as typeof LANGUAGE_SETTINGS[number]));
  if (unknown.length) throw new BadRequestException(`Unsupported language preference: ${unknown[0]}.`);
  const output: Record<string, string> = { ...base };
  for (const key of LANGUAGE_SETTINGS) {
    if (Object.hasOwn(input, key)) {
      const value = input[key];
      if (typeof value !== 'string') throw new BadRequestException(`Language preference ${key} must be a BCP 47 tag.`);
      output[key] = validLocale(value);
    }
  }
  return output;
}

@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}

  private async storedPreferences(userId: string) {
    const row = await this.prisma.regionalPreference.findUnique({ where: { userId } });
    if (!row) return {
      ...DEFAULT_PREFERENCES,
      languageProfile: { ...DEFAULT_LANGUAGE_PROFILE }
    };
    return {
      countryCode: row.countryCode.trim(),
      locale: row.locale,
      currency: row.currency.trim(),
      timeZone: row.timeZone,
      languageProfile: normalizeLanguageProfile(
        (row.languageProfile ?? {}) as Record<string, unknown>,
        { ...DEFAULT_LANGUAGE_PROFILE }
      )
    };
  }

  async getPreferences(userId: string) {
    const exists = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!exists) throw new NotFoundException('Account not found.');
    return this.storedPreferences(userId);
  }

  async updatePreferences(userId: string, input: RegionalPreferencesDto) {
    const current = await this.getPreferences(userId);
    const normalized = {
      countryCode: input.countryCode === undefined ? current.countryCode : validCountryCode(input.countryCode),
      locale: input.locale === undefined ? current.locale : validLocale(input.locale),
      currency: input.currency === undefined ? current.currency : validCurrency(input.currency),
      timeZone: input.timeZone === undefined ? current.timeZone : validTimeZone(input.timeZone),
      languageProfile: normalizeLanguageProfile(
        input.languageProfile ?? {},
        current.languageProfile as Record<string, string>
      )
    };
    await this.prisma.regionalPreference.upsert({
      where: { userId },
      create: {
        userId,
        countryCode: normalized.countryCode,
        locale: normalized.locale,
        currency: normalized.currency,
        timeZone: normalized.timeZone,
        languageProfile: normalized.languageProfile as Prisma.InputJsonValue
      },
      update: {
        countryCode: normalized.countryCode,
        locale: normalized.locale,
        currency: normalized.currency,
        timeZone: normalized.timeZone,
        languageProfile: normalized.languageProfile as Prisma.InputJsonValue
      }
    });
    await this.prisma.user.update({
      where: { id: userId },
      data: { preferredLanguage: normalized.languageProfile.display.split('-')[0] }
    });
    return normalized;
  }

  listCurrencies(localeInput = 'en-IN') {
    const locale = validLocale(localeInput);
    const names = new Intl.DisplayNames([locale], { type: 'currency' });
    return CURRENCY_SET.size ? [...CURRENCY_SET].sort().map((code) => {
      const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency: code });
      return {
        code,
        name: names.of(code) ?? code,
        symbol: formatter.formatToParts(1).find((part) => part.type === 'currency')?.value ?? code,
        minorUnits: formatter.resolvedOptions().maximumFractionDigits
      };
    }) : [];
  }

  capabilities() {
    return {
      localeStandard: 'BCP 47',
      countryStandard: 'ISO 3166-1 alpha-2',
      currencyStandard: 'ISO 4217',
      currencyRegistrySource: 'Node ICU / ECMA-402',
      uiTranslationLocales: ['en','te-IN','hi-IN','ta-IN','bn-IN','kn-IN','ml-IN','mr-IN','gu-IN','pa-IN','ur-IN'],
      allValidLanguageTagsCanBeStored: true,
      machineTranslation: { configured: false, provider: 'UNCONFIGURED' },
      voiceAssistant: { configured: false, provider: 'UNCONFIGURED' },
      liveExchangeRates: { configured: false, provider: 'UNCONFIGURED' },
      transactionCurrencyConversion: { configured: false },
      note: 'Preference changes do not convert or re-denominate existing transactions. An enabled payment/FX provider must supply a quoted rate and rounding policy.'
    };
  }
}
