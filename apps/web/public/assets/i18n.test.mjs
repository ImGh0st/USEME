import test from 'node:test';
import assert from 'node:assert/strict';
import '../apps/web/public/assets/i18n.js';

const i18n = globalThis.USEME_I18N;

test('web UI language packs include the initial supported regional languages', () => {
  const codes = i18n.availableLanguages.map((item) => item.code);
  assert.deepEqual(codes, ['en','te','hi','ta','bn','kn','ml','mr','gu','pa','ur']);
});

test('every reviewed UI pack covers the primary service and preferences journey', () => {
  for (const { code } of i18n.availableLanguages) {
    for (const key of [
      'nav.discover',
      'hero.title1',
      'hero.intro',
      'search.label',
      'category.title',
      'booking.title',
      'booking.submit',
      'preferences.displayLanguage',
      'preferences.save'
    ]) {
      const value = i18n.translate(key, code);
      assert.ok(value && value !== key, `Missing ${key} in ${code}`);
    }
  }
});

test('locale tags select language packs across regional subtags', () => {
  assert.equal(i18n.languageFor('te-IN'), 'te');
  assert.equal(i18n.languageFor('hi-Latn-IN'), 'hi');
  assert.equal(i18n.languageFor('ur-PK'), 'ur');
  assert.equal(i18n.languageFor('hi-Latn-IN'), 'en');
  assert.equal(i18n.languageFor('ar-SA'), 'en');
  assert.equal(i18n.translate('nav.activity', 'te-IN'), 'నా కార్యకలాపాలు');
  assert.equal(i18n.translate('nav.discover', 'hi-IN'), 'खोजें');
});

test('unsupported languages use English fallback without fabricating translations', () => {
  assert.equal(i18n.languageFor('es-MX'), 'en');
  assert.equal(i18n.translate('hero.title1', 'es-MX'), 'Good people.');
  assert.equal(i18n.translate('unknown.key', 'te-IN'), 'unknown.key');
  assert.equal(i18n.canonicalize('invalid locale'), 'en');
});

test('apply localizes text, placeholders and page language with safe RTL direction', () => {
  const textNodes = [{
    dataset: { i18n: 'nav.discover' },
    textContent: 'Discover'
  }];
  const placeholderNodes = [{
    dataset: { i18nPlaceholder: 'search.placeholder' },
    attributes: { placeholder: 'Search' },
    getAttribute(name) { return this.attributes[name] ?? null; },
    setAttribute(name, value) { this.attributes[name] = value; }
  }];
  const attributes = {};
  const fakeDocument = {
    documentElement: {
      setAttribute(name, value) { attributes[name] = value; }
    },
    querySelectorAll(selector) {
      if (selector === '[data-i18n]') return textNodes;
      if (selector === '[data-i18n-placeholder]') return placeholderNodes;
      if (selector === '[data-i18n-aria]') return [];
      return [];
    }
  };

  const result = i18n.apply(fakeDocument, 'ur-PK');
  assert.equal(result.language, 'ur');
  assert.equal(attributes.lang, 'ur-PK');
  assert.equal(attributes.dir, 'rtl');
  i18n.apply(fakeDocument, 'ar-SA');
  assert.equal(attributes.dir, 'ltr', 'unsupported Arabic UI pack falls back to left-to-right English');
  assert.equal(attributes.lang, 'en', 'accessibility language matches English fallback content');
  assert.equal(textNodes[0].textContent, 'دریافت کریں');
  assert.notEqual(placeholderNodes[0].attributes.placeholder, 'Search');
});

test('left-to-right language selection restores document direction', () => {
  const attributes = {};
  const fakeDocument = {
    documentElement: { setAttribute(name, value) { attributes[name] = value; } },
    querySelectorAll() { return []; }
  };
  i18n.apply(fakeDocument, 'te-IN');
  assert.equal(attributes.dir, 'ltr');
});
