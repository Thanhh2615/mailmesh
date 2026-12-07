import { enLocale, type LocaleMessages } from './en'
import { koLocale } from './ko'

export { enLocale, koLocale, type LocaleMessages }

export const locales: Readonly<Record<'en' | 'ko', LocaleMessages>> = {
  en: enLocale,
  ko: koLocale,
}
