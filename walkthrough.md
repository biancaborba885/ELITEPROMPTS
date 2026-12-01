# Security Summary

**Reviewed Files**: 22  
**Issues Resolved**: 8

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Missing Paid-Access Authorization | `app/api/gemini/generate/route.ts` | 67 | The AI generation endpoint only verified that a caller had a verified Google account, allowing signed-in non-paying (`pending` or `expired`) users to invoke Gemini generation directly. | High | Fixed | Replaced token-only validation with `verifyPaidSubscriberOrAdmin` (`lib/firestore-server.ts`) returning HTTP 403 for unpaid/expired accounts, and added strict input length, MIME allowlist, and base64 bounds. |
| Unauthenticated Payment Webhook Bypass | `app/api/webhooks/cakto/route.ts` | 45 | When `CAKTO_WEBHOOK_SECRET` was unset, `POST /api/webhooks/cakto` bypassed signature verification and accepted unauthenticated approval payloads. On refund/chargeback events, active user profiles also retained access until cycle end. | Critical | Fixed | Configured the webhook to fail closed (HTTP 503) when `CAKTO_WEBHOOK_SECRET` is missing, added constant-time SHA-256 secret comparison (`crypto.timingSafeEqual`), validated email/order fields, and expired user profiles immediately upon revocation. |
| Infinite Renewal Replay via Pre-Approvals | `firestore.rules` | 45 | Once a 90-day subscription expired, an older `/approved_purchases/{emailKey}` document remained active and could be re-redeemed repeatedly to extend access without a new payment. | High | Fixed | Restricted `approved_purchases` redemption to a 90-day window from `createdAt`, blocked re-redemption unless `accessExpiresAt <= approvedPurchase.createdAt`, and enforced `createdAt == request.time` on approval updates. |
| Infinite Renewal Replay in Server Sync | `lib/firestore-server.ts`, `lib/supabase-server.ts`, `app/api/cakto/verify/route.ts` | 97 | Server verification (`POST /api/cakto/verify`) and Supabase ledger checks granted a fresh 90-day window from `Date.now()` even when the original purchase timestamp was older than 90 days. | High | Fixed | Anchored expiration timestamps to purchase `receivedAt`/`created_at` + `durationDays`, rejected expired approval records, and blocked older purchase records from overriding admin-expired or newer cycles. |
| Missing Subscription Guard on Sync Routes | `app/api/supabase/sync/route.ts` | 132 | Signed-in unpaid or expired users could call `sync_favorite` and `sync_generation` to write records into Supabase, and `sync_all` did not clamp duration/date fields or verify media URL schemes. | Medium | Fixed | Added `verifyPaidSubscriberOrAdmin` checks returning HTTP 403 for unpaid callers on `sync_favorite` and `sync_generation`, validated email formats/dates/durations, and enforced safe media URL patterns. |
| Upload Content Spoofing & Path Boundary | `app/api/media/upload/route.ts`, `app/api/media/[filename]/route.ts` | 102 | Local media delivery lacked `path.resolve` directory confinement and `X-Content-Type-Options: nosniff`, and uploads relied on client-provided MIME/extensions without inspecting binary file signatures. | Medium | Fixed | Added binary magic-byte verification for JPEG, PNG, GIF, WebP, MP4/MOV, WebM, and OGG uploads; added `path.resolve` prefix confinement, `..` rejection, bounded HTTP Range validation, and `X-Content-Type-Options: nosniff`. |
| Unsafe Media URI Filtering | `components/MediaPreview.tsx` | 17 | Media previews rendered `video` and `data:` image URLs without filtering unsafe schemes such as `javascript:` or `data:image/svg+xml`. | Medium | Fixed | Added `isSafeMediaSrc` allowlisting `/images/`, `/api/media/`, `blob:`, `https://`, `http://`, and base64 raster image or video data URLs only. |
| PostgreSQL Trigger Search Path | `supabase/schema.sql` | 92 | `public.set_updated_at()` omitted an explicit `search_path`, unlike the RLS helper functions in the same schema. | Low | Fixed | Added `set search_path = public` to `public.set_updated_at()`. (Apply updated function definition in Supabase SQL Editor if upgrading an existing database.) |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Live Supabase RLS (Tables & Storage) | `supabase/schema.sql` | Verified live against the connected Supabase project (`profiles`, `approved_purchases`, `prompts`, `favorites`, `generations`, and `media` bucket): anonymous `SELECT` returns 0 rows, anonymous `INSERT` is rejected on all 5 tables (`42501` RLS violation), and anonymous uploads to `media` are rejected (`403 AccessDenied`). |
| Firestore Access & Schema Rules | `firestore.rules` | Enforces verified Google sign-in, strict paid-only access (`hasActiveSubscription()`), admin-only catalog/member writes, owner-scoped subcollections, and field/type allowlists; validated with zero ESLint security warnings. |
| Secrets & Environment Variables | `.env.example`, `lib/supabase-server.ts`, `lib/firestore-server.ts` | Private credentials (`GEMINI_API_KEY`, `CAKTO_WEBHOOK_SECRET`, `CAKTO_CLIENT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `FIREBASE_SERVICE_ACCOUNT_KEY`) are read exclusively from server `process.env` and never bundled into client components. |
| DOM Rendering & XSS Controls | `components/PromptGallery.tsx`, `components/AiGenerators.tsx`, `components/AdminPanel.tsx` | No `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or dynamic code execution sinks exist in the codebase; all prompt text and AI outputs render as escaped text. |

---

## PoC Verification

### Unpaid Access to AI Generation Endpoint
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Paid-Subscription Authorization |
| Impact | High |
| Affected File | `app/api/gemini/generate/route.ts:64` |
| Test Scenario | `POST /api/gemini/generate` with a valid Firebase ID token belonging to a signed-in non-admin user whose Firestore profile has `planStatus: "pending"` or expired `accessExpiresAt`, and payload `{"mode":"headlines","subject":"Teste","goal":"Vendas"}`. |

#### How It Was Fixed
The route now calls `verifyPaidSubscriberOrAdmin(idToken)` in `lib/firestore-server.ts`, which queries the caller's own `users/{uid}` document via Firestore REST using their verified token and checks active expiry before invoking Gemini.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/gemini/generate` receives `Authorization: Bearer <pending_user_token>`. | Token extracted at `app/api/gemini/generate/route.ts:65-67`. |
| 2 | `verifyPaidSubscriberOrAdmin` verifies the email and fetches `/users/{uid}` (`lib/firestore-server.ts:204-224`). | Finds `planStatus === "pending"` (or `accessExpiresAt <= now`), returning `{ caller, authorized: false, isAdmin: false }`. |
| 3 | Guard at `app/api/gemini/generate/route.ts:74-79` checks `if (!auth.authorized)`. | Returns **HTTP 403** (`Acesso exclusivo para assinantes ativos.`) without calling Gemini. |

#### Conclusion
**Fix Verified** - Signed-in users without an active paid subscription or admin role are blocked with HTTP 403 before reaching the Gemini SDK.

---

### Unauthenticated Cakto Webhook Forgery
#### Summary
| Field | Value |
|---|---|
| Issue Type | Fail-Open Webhook Authentication |
| Impact | Critical |
| Affected File | `app/api/webhooks/cakto/route.ts:44` |
| Test Scenario | `POST /api/webhooks/cakto` sent without `CAKTO_WEBHOOK_SECRET` configured in the environment or with mismatched secret header `x-cakto-secret: forged`, payload `{"event":"purchase_approved","customer":{"email":"attacker@gmail.com"}}`. |

#### How It Was Fixed
The handler now fails closed when `CAKTO_WEBHOOK_SECRET` is unset and compares incoming secrets using constant-time SHA-256 hash comparison (`crypto.timingSafeEqual`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives at `POST /api/webhooks/cakto`. | Handler checks `process.env.CAKTO_WEBHOOK_SECRET?.trim()` at line 45. |
| 2 | If unset, returns HTTP 503 immediately (`line 46-53`); if set, computes SHA-256 digests and runs `crypto.timingSafeEqual` (`line 37-41, 78`). | Forged or missing secret fails constant-time comparison. |
| 3 | Execution exits at line 79-83 before any database or ledger write. | Returns **HTTP 401/503** with zero modifications to Firestore, Supabase, or the local Cakto ledger. |

#### Conclusion
**Fix Verified** - Payment approval webhooks cannot be spoofed when the shared secret is missing or invalid.

---

### Expired Pre-Approval Replay Self-Renewal
#### Summary
| Field | Value |
|---|---|
| Issue Type | Privilege / Subscription Replay |
| Impact | High |
| Affected File | `firestore.rules:52` & `lib/firestore-server.ts:97` |
| Test Scenario | An expired user (`planStatus: "expired"`, `accessExpiresAt: Day 90`) attempts to `update` `/users/{uid}` back to `planStatus: "active"` or call `POST /api/cakto/verify` using an un-deleted `approved_purchases` record from Day 0. |

#### How It Was Fixed
Both `firestore.rules` (`hasPreapprovedPurchase` + `canRedeemPreapprovedRenewal`) and server purchase lookups (`getApprovedCaktoRecord`, `getSupabaseApprovedPurchaseByEmail`) enforce a 90-day purchase validity window (`createdAt + 90d > now`) and block updates whenever `existing().accessExpiresAt > approvedPurchase.createdAt`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Expired user attempts Firestore `update` on `/users/{uid}` or requests `POST /api/cakto/verify`. | Enters `canRedeemPreapprovedRenewal()` (`firestore.rules:52`) and `getApprovedCaktoRecord()` (`lib/firestore-server.ts:97`). |
| 2 | `createdAt + duration.value(90, 'd') > request.time` evaluates false after Day 90, and `existing().accessExpiresAt <= createdAt` is false for already-redeemed windows. | Purchase record is treated as expired/redeemed. |
| 3 | Firestore denies update (`PERMISSION_DENIED`) and `/api/cakto/verify` returns `{ approved: false }`. | **Blocked safely** unless a new purchase creates a newer `createdAt`. |

#### Conclusion
**Fix Verified** - Historical purchase approvals cannot be replayed to extend expired subscriptions indefinitely.

---

### Path Boundary & Binary Signature Bypass on Media Endpoints
#### Summary
| Field | Value |
|---|---|
| Issue Type | Path Confinement & Spoofed File Upload |
| Impact | Medium |
| Affected File | `app/api/media/[filename]/route.ts:23` & `app/api/media/upload/route.ts:102` |
| Test Scenario | `GET /api/media/..%2f..%2f.env` or `POST /api/media/upload` with an HTML/script payload disguised with `filename="exploit.png"` and `Content-Type: image/png`. |

#### How It Was Fixed
`GET /api/media/[filename]` rejects `..` substrings, resolves canonical paths inside `uploads/` with `targetPath.startsWith(uploadDir + path.sep)`, validates extensions against an explicit MIME map, and sets `X-Content-Type-Options: nosniff`. `POST /api/media/upload` inspects binary magic bytes before accepting any upload.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Traversal name reaches `GET /api/media/[filename]` (`route.ts:22-35`). | Rejected at regex + `..` check + `path.resolve` prefix check (**HTTP 400**). |
| 2 | Spoofed `exploit.png` reaches `POST /api/media/upload` (`route.ts:102-139`). | Magic-byte check inspects first 12 bytes (`89 50 4E 47` for PNG), mismatches HTML bytes. |
| 3 | Handler aborts before Supabase upload or local `writeFile`. | Returns **HTTP 400** (`O conteúdo do arquivo não corresponde a uma imagem ou vídeo válido.`). |

#### Conclusion
**Fix Verified** - Directory traversal requests and spoofed non-media uploads are rejected prior to disk or storage operations.
