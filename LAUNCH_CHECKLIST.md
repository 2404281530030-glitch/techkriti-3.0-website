# Techkriti 3.0 production acceptance

Keep the approved preview layout. Sources: Techkriti 3.0 AI Website Prompt and TK3WR (full requirements). Status below distinguishes a visible screen or isolated test from a verified staging workflow. Do not expose live registration, payment, or voting until the relevant release checks pass.

| Full spec | Present in existing build | Remaining acceptance for launch |
|---|---|---|
| §1–3 Public site and roles | Public routes, branded event pages, schedule, gallery and seven portal entry points | Approve event list, dates, schedule/code collisions, eligibility, team sizes and official assets; verify mobile, access and accessibility. Check requested cinematic/3D and content controls against real assets. |
| §4 Participant signup | Existing auth/profile screens and database roles | On separate Supabase, test Google, email verification and password recovery; finish configurable profile, invite/join teams, standardized colleges, eligibility and clashes. |
| §5 Payment and receipts | Captured-payment verification, signed webhook, original-order pricing, review disabled; server separates Razorpay modes | Bind event holds and exact fee to each order. Test failed/retried/captured/duplicate/delayed payments and refunds. Produce branded PDF and test transactional email. |
| §6 Participant dashboard | Profile, payment, event/QR and print receipt views | Verify team and payment history, published rewards, check-in/ID history, live schedule and notifications from one account. |
| §7 and §16 Super Admin/CMS | Admin route, fee/capacity/deadline controls, portal functions | Finish editable event catalog and public CMS, draft/publish and audit history, bulk tools and role provisioning, refund workflow, MFA and server-enforced toggles for every write. |
| §8–9 QR and guards | QR and manual entry, distinct arrival and ID status, scoped guard route | Test real mobile camera, per-gate scoping and device permissions, exceptional reissue and audited override, duplicate arrival/ID behavior and operational stats. |
| §10 Academic | Scoped academic reporting | Verify named record, field, per-module, export and aggregate exclusions end-to-end. |
| §11 Coordinator | Scoped assignments and attendance windows | Verify onboarding, check-out, attendance correction/reasons, late/absent reports and export real flows. |
| §12 Voting | Synthetic roster isolation, per-student uniqueness, public results gating | Obtain authorized roster, verify OTP and per-round eligibility; add private consent/selfie capture, manual review/retention and audited administration. No facial recognition. |
| §13 Prizes | Private drafts and published prizes, tested in isolated database | Verify event/dashboard publishing, unpublishing and notification; confirm real award data before publication. |
| §14 Notifications | Provider configuration not verified | Build and verify targeted in-app and transactional notice/receipt delivery and retries. |
| §15 Reports | Existing CSV utilities and scoped views | Verify exports and reconcile participants vs entries vs teams; deliver requested formats, operational reports and filtered finance totals. |
| §17–23 Release, data and QA | TypeScript/Supabase schema and migration set, private review, selected synthetic tests | Staging credentials, private storage and retention, logs/backups and restoration drill, least-privilege role matrix, real mobile/provider testing, administrator setup and deployment handoff. |

Release order: recheck event/catalog inputs; finish participant checkout and provider staging; finish remaining portal/admin workflows; run the complete role and launch test matrix; only then promote to the authorized production project. A printed receipt, synthetic fixture or read-only preview is not evidence of live checkout.
