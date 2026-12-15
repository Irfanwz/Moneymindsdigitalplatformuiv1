# MoneyMinds go-live runbook

Target: Docker on your own server behind nginx, at `https://moneymindsdigital.site`, with Supabase for data.

## 1. Before you deploy

- [ ] **Supabase project.** Create (or restore) the production project. Use a Pro plan or another backup arrangement, and confirm backups are on.
- [ ] **New database only:** run `supabase/schema.sql` once in the Supabase SQL editor.
- [ ] **Never run in production:** `supabase/seed_100_startups.sql`, `supabase/migrations/001_*` and `002_*`, or any `server/seed*.js` script. They create accounts with shared or published passwords, or target a different schema.
- [ ] **`.env.production`** on the server, copied from `.env.production.example`:
  - `JWT_SECRET`: a new random value (`openssl rand -hex 48`)
  - `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12+ characters). The password is only applied when the admin account is first created. Later changes use "Forgot password".
  - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
  - `AUTO_MIGRATE=true` and `SUPABASE_DB_URL` (direct or session pooler, port 5432)
  - `SENDGRID_API_KEY`, `SENDGRID_FROM_EMAIL` (verified sender). The server refuses to start without the key while `EMAIL_OTP_ENABLED` is on.
  - `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (leave blank to launch without payments)
  - At least one AI key (`GROQ_API_KEY`, `ANTHROPIC_API_KEY` or `GEMINI_API_KEY`) and `TAVILY_API_KEY`
  - `ERROR_ALERT_WEBHOOK_URL`
- [ ] **Stripe webhook:** `https://moneymindsdigital.site/api/payments/webhook` with `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`.
- [ ] **Server:** DNS points to it, and the firewall allows ports 80 and 443 (not 3001).

## 2. Deploy

```bash
docker compose up -d --build
docker compose logs -f moneyminds   # expect "using supabase storage"
sudo cp moneyminds-nginx.conf /etc/nginx/sites-available/moneyminds
sudo ln -s /etc/nginx/sites-available/moneyminds /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d moneymindsdigital.site
```

HTTPS is mandatory: sign-in does not work over plain HTTP.

If the database already holds identity documents with public links, run
`node scripts/migrate-verification-private.mjs --dry-run`, then again without `--dry-run`.

## 3. Check straight after launch

- [ ] `https://moneymindsdigital.site/api/health` returns `{"ok":true}`
- [ ] Admin signs in, receives the email code, enrols an authenticator app and stores its recovery details safely
- [ ] A test applicant registers with a document; admin approves; applicant signs in
- [ ] "Forgot password" email arrives (check spam) and the link works
- [ ] A profile photo uploads and is visible
- [ ] One AI research run completes
- [ ] With Stripe test keys: purchase, then refund
- [ ] A demo login (`demo@moneyminds.com`) is refused
- [ ] Admin test alert arrives (`POST /api/admin/console/alerts/test`)
- [ ] Safari on an iPhone and Chrome on Android: home, sign-in, one dashboard

## 4. After launch

- Monitor `/api/health` with an uptime service.
- Watch `docker compose logs` and the alert channel daily in the first week.
- Watch AI, search and email provider quotas.
- Test restoring a Supabase backup once.
- **Rollback:** keep the previous image (`docker tag` it before rebuilding). Database migrations only add or tighten; they do not delete data.

## 5. Decisions needed from the business

- [x] Unproven compliance/SLA claims ("SOC-2 Type II Certified", "ISO 27001", "99.99% accuracy", "99.99% uptime SLA") are not present in the frontend.
- [ ] Landing page testimonials use stock photos and sample videos. Replace with real, consented customer clips when ready.
- [x] Legal pages updated from `@moneyminds.io` to `@moneymindsdigital.site` (`legal@`, `compliance@`, `security@`). Confirm those mailboxes are active on your domain.
- [ ] "Sessions & Bookings" is marked as Coming Soon. Hide it or keep as Coming Soon.
- [ ] Confirm card renewal, Canadian tax rates, platform fee, and payout rules in Platform Governance / Stripe.
