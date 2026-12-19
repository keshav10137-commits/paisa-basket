# PaisaBasket Language Translation Status

| Locale | Language | Native Name | Dictionary File | Namespaces Covered | Fallback |
|---|---|---|---|---|---|
| `en` | English | English | `messages/en.json` | `common`, `nav`, `home`, `compare`, `cart`, `checkout`, `orders`, `auth`, `savings`, `zepto`, `categories`, `products`, `api`, `emails` | Base |
| `hi` | Hindi | हिन्दी | `messages/hi.json` | All 14 namespaces | English (`en`) |
| `te` | Telugu | తెలుగు | `messages/te.json` | All 14 namespaces | English (`en`) |
| `ta` | Tamil | தமிழ் | `messages/ta.json` | All 14 namespaces | English (`en`) |
| `kn` | Kannada | ಕನ್ನಡ | `messages/kn.json` | All 14 namespaces | English (`en`) |
| `ml` | Malayalam | മലയാളം | `messages/ml.json` | All 14 namespaces | English (`en`) |
| `bn` | Bengali | বাংলা | `messages/bn.json` | All 14 namespaces | English (`en`) |
| `mr` | Marathi | मराठी | `messages/mr.json` | All 14 namespaces | English (`en`) |
| `es` | Spanish | Español | `messages/es.json` | All 14 namespaces | English (`en`) |
| `fr` | French | Français | `messages/fr.json` | All 14 namespaces | English (`en`) |
| `de` | German | Deutsch | `messages/de.json` | All 14 namespaces | English (`en`) |

## Localized Surface Summary
- **Header & Navigation**: `app/components/site-header.tsx`, `app/components/language-selector.tsx`, `app/layout.tsx`
- **Core Screens**: `app/page.tsx`, `app/components/store-map-view.tsx`, `app/cart/view.tsx`, `app/orders/view.tsx`, `app/login/form.tsx`
- **Product Categories & Descriptions**: `categories` and `products` namespaces in `messages/*.json`, integrated in `app/page.tsx`
- **API Messages & Emails**: `lib/i18n/server-messages.ts`, `app/api/preferences/locale/route.ts`, `app/api/cart/route.ts`, `lib/email/templates.ts`
