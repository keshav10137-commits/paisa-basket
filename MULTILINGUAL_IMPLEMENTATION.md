# PaisaBasket Multilingual Implementation (`next-intl`)

## 1. Architecture Overview
PaisaBasket uses `next-intl` with JSON translation dictionaries (`messages/*.json`) and cookie/header/Supabase preference resolution (`i18n/request.ts`), preserving all existing application routes without URL prefix rewrites.

## 2. Supported Languages
- English (`en`, default & fallback)
- Hindi (`hi`, हिन्दी)
- Telugu (`te`, తెలుగు)
- Tamil (`ta`, தமிழ்)
- Kannada (`kn`, ಕನ್ನಡ)
- Malayalam (`ml`, മലയാളം)
- Bengali (`bn`, বাংলা)
- Marathi (`mr`, मराठी)
- Spanish (`es`, Español)
- French (`fr`, Français)
- German (`de`, Deutsch)

## 3. Language Detection & Persistence
1. **First Visit Browser Detection**: `lib/supabase/proxy.ts` inspects the `Accept-Language` header via `detectBrowserLocale()` when no `pb_locale` cookie is set and stores the detected locale in `pb_locale`.
2. **Manual Language Switching**: `app/components/language-selector.tsx` renders an accessible `<select data-testid="language-selector">` in `SiteHeader` (`app/components/site-header.tsx`).
3. **Guest Persistence**: Stored in both `localStorage` (`paisabasket_locale`) and the `pb_locale` cookie (1-year `max-age`, `SameSite=Lax`).
4. **Authenticated User Persistence (Supabase)**:
   - Migration: `supabase/migrations/20261219180000_user_language_preferences.sql` creates `public.user_preferences` with strict Row Level Security (`auth.uid() = user_id`).
   - API Endpoint: `app/api/preferences/locale/route.ts` (`GET` & `POST`) validates locales against `SUPPORTED_LOCALES`, updates the `pb_locale` cookie, and upserts `user_preferences` + `user_metadata.locale` for signed-in Supabase users.

## 4. English Fallback, Unicode Fonts & RTL Readiness
- **English Fallback**: `deepMergeMessages()` in `i18n/config.ts` merges each target dictionary onto `messages/en.json`, ensuring any missing or empty key falls back to English.
- **Unicode & Regional Fonts**: `app/layout.tsx` loads `Noto_Sans`, `Noto_Sans_Devanagari`, `Noto_Sans_Telugu`, `Noto_Sans_Tamil`, `Noto_Sans_Kannada`, `Noto_Sans_Malayalam`, and `Noto_Sans_Bengali` via `next/font/google`, wired into `body` font-family in `app/globals.css`.
- **RTL Readiness**: `<html lang={locale} dir={dir}>` uses `getLocaleDirection(locale)` and `[dir="rtl"]` CSS rules in `app/globals.css`.

## 5. Scope Compliance
- Currency remains INR (`₹`) only; no currency selector, currency conversion, or payment amount modifications were introduced.
- Supabase Auth remains the sole authentication provider.
