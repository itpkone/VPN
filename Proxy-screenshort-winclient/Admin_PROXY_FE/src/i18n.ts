import i18n from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import thTranslations from './locales/th.json';
import enTranslations from './locales/en.json';
import idTranslations from './locales/id.json';
import zhTranslations from './locales/zh.json';

const resources = {
  th: {
    translation: thTranslations
  },
  en: {
    translation: enTranslations
  },
  id: {
    translation: idTranslations
  },
  zh: {
    translation: zhTranslations
  }
};

i18n
  .use(LanguageDetector)
  .init({
    resources,
    fallbackLng: 'th',
    lng: localStorage.getItem('i18nextLng') || 'th',
    debug: false,
    interpolation: {
      escapeValue: false
    },
    detection: {
      order: ['localStorage'],
      caches: ['localStorage']
    }
  });

export default i18n;
