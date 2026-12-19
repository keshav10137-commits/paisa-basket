# PaisaBasket Localization Test Results

## 1. Automated Test Summary

| Check | Command | Result | Details |
|---|---|---|---|
| **Vitest Unit & Integration** | `npm test` | **Passed** | **36 / 36** test files passed, **177 / 177** tests passed (including 5 tests in `lib/i18n/i18n.test.ts`) |
| **TypeScript Typecheck** | `npx tsc --noEmit` | **Passed** | 0 errors |
| **ESLint** | `npm run lint` | **Passed** | 0 errors, 0 warnings |
| **Playwright E2E** | `npx playwright test tests/e2e/multilingual.spec.ts` | **Passed** | **1 / 1** test passed (`9.4s`) |

## 2. Covered Test Cases

### Vitest (`lib/i18n/i18n.test.ts`)
1. **11-Locale Dictionary Loading**: Verifies `en`, `hi`, `te`, `ta`, `kn`, `ml`, `bn`, `mr`, `es`, `fr`, `de` dictionaries load and expose `common`, `home`, and `categories` namespaces.
2. **Browser Language Detection**: Verifies `detectBrowserLocale()` parses `Accept-Language` headers (`hi-IN`, `ta-IN`, `de-DE`, fallback to `en`) and `normalizeLocale()`.
3. **English Fallback & RTL Readiness**: Verifies `deepMergeMessages()` falls back to English for missing or empty strings and `getLocaleDirection()` returns `"rtl"` for RTL codes.
4. **Localized Transactional Emails**: Verifies `renderOrderEmail()` and `renderPriceDropEmail()` localize subjects and `<html lang="...">` while keeping `₹` INR formatting unchanged.
5. **Guest Cookie & Supabase Persistence (`/api/preferences/locale`)**: Verifies invalid locale rejection (`400`), guest `pb_locale` cookie persistence, and authenticated Supabase `user_preferences` upsert/read.

### Playwright (`tests/e2e/multilingual.spec.ts`)
1. **Language Selector & 11 Options**: Verifies `[data-testid="language-selector"]` renders with 11 language options.
2. **Manual Switching & Persistence**: Switches from English to Hindi (`hi`), verifies `<html lang="hi">` and translated Hindi hero heading, reloads the page to verify persistence across sessions, then switches to Tamil (`ta`) and confirms `₹` INR branding remains intact.
