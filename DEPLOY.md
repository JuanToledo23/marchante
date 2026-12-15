# DEPLOY — Marchante on Fly.io

First deployment, step by step. After that, updating the demo is a single
command: `make deploy`.

The app runs on **one machine** that is always on (`fly.toml`). Live payment
delivery uses an in-process broadcaster and payment recovery runs inside the
same process, so never scale above one machine.

> **Why `make deploy` is `fly deploy --ha=false`.** On the first real deploy,
> plain `fly deploy` created **two** machines (Fly's default for high
> availability). With two machines a webhook handled by one never reaches a
> Caja connected to the other, and both would run payment recovery.
> `--ha=false` keeps exactly one. If two ever exist, run
> `fly scale count 1 -a marchante`.

**Terminal hygiene (learned on the first deploy).** Some commands print
secrets. Never share their output, and run `clear` before copying anything
from the terminal into a chat or a document.

Expected monthly cost (Fly pricing page, checked 2026-12-09):

| Item | Plan | USD / month |
|---|---|---|
| App machine | shared-cpu-1x, 512 MB, running 24/7 | ~3.69 (cheapest regions; may be slightly higher in `dfw`) |
| Postgres | Fly Managed Postgres, Developer plan (`dev-256`, 1 GB storage included) | 4.00 |
| **Total** | | **~8** |

Fly's legacy unmanaged Postgres (`fly postgres create`) is cheaper, at about
US$2.34/month, but Fly has archived it and no longer supports it, so it is not
used here.

---

## 0. Prerequisites (once)

```bash
fly version                  # flyctl installed
fly auth login               # your session had expired on this machine
fly orgs list                # confirm "juantoledo" is listed
```

You need these values at hand (from your password manager or pey's portal). Do
not paste them into any chat:

- `PEY_API_KEY`: pey portal → Developer → API keys.
- `PEY_WEBHOOK_SECRET`: you get it in step 5, after registering the webhook.

## 1. Choose the region

```bash
fly platform regions
```

Fly has no region in Mexico. Use **`dfw` (Dallas)**: it is the closest region to
Mexico City that also supports Managed Postgres. If the table above lists a
region inside Mexico that supports Managed Postgres, use that one instead and
replace `dfw` in every command below and in `fly.toml` (`primary_region`).

## 2. Create the app (no deploy yet)

From the repository root:

```bash
fly launch --no-deploy --copy-config --org juantoledo --region dfw --name marchante
```

- If the name `marchante` is taken, pick another one, for example
  `marchante-mx`. `fly launch` writes it to `fly.toml`. From then on, use that
  name wherever this guide says `marchante`.
- If `fly launch` offers to create a Postgres database or a Redis instance,
  answer **No**. Postgres is created in step 3.
- If it offers to tweak settings, answer **No**. `fly.toml` is already complete.
- `fly launch` **rewrites `fly.toml` and strips its comments**. Restore the
  versioned file right after it finishes. If it chose a different app name,
  edit only the `app = "..."` line after restoring:

  ```bash
  git checkout fly.toml
  ```

## 3. Create Postgres and attach it

```bash
fly mpg create --plan dev-256 --name marchante-db --region dfw --org juantoledo
fly mpg list                                # copy the cluster ID of marchante-db
fly mpg attach <CLUSTER_ID> -a marchante    # sets the DATABASE_URL secret on the app
```

`fly mpg attach` stores `DATABASE_URL` as an app secret. The app converts
`postgres://…` to the asyncpg driver by itself.

> **`fly mpg create` and `fly mpg attach` print a connection string that
> contains the database password.** Do not share that output with anyone or
> paste it anywhere. Run `clear` when they finish.

## 4. Set the secrets

Generate the two app secrets and store them in your password manager first.
**Never rotate `PAYER_FINGERPRINT_PEPPER`.** Changing it makes every customer
look new and breaks the pilón counts.

Generate each one straight into the clipboard, so it never appears on screen,
and paste it into your password manager before generating the next:

```bash
openssl rand -hex 24 | pbcopy   # -> ADMIN_TOKEN (paste it into your password manager)
openssl rand -hex 32 | pbcopy   # -> PAYER_FINGERPRINT_PEPPER (same)
```

Then set them, together with your pey key and the public URL. Typing the
values in your own terminal is fine; they are not printed back:

```bash
fly secrets set -a marchante --stage \
  PEY_API_KEY='<your pey API key>' \
  ADMIN_TOKEN='<ADMIN_TOKEN>' \
  PAYER_FINGERPRINT_PEPPER='<PAYER_FINGERPRINT_PEPPER>' \
  APP_BASE_URL='https://marchante.fly.dev'
```

`PEY_WEBHOOK_SECRET` is set in step 5, after the webhook exists in pey's portal.

**Owner login by SMS (SPEC 09).** Three more secrets, from the Twilio Console
(Account info: Account SID and Auth Token; Verify → Services: the Service SID,
which starts with `VA`). Set all three, or none:

```bash
fly secrets set -a marchante --stage \
  TWILIO_ACCOUNT_SID='<AC...>' \
  TWILIO_AUTH_TOKEN='<auth token>' \
  TWILIO_VERIFY_SERVICE_SID='<VA...>'
```

Without them the app runs normally and `/entrar` answers "No pudimos mandar el
mensaje…" (503); owner links of stalls without a phone keep working.
**Never set `LOGIN_FAKE_CODE` on Fly** (on Fly, or with an https
`APP_BASE_URL`, the app refuses it anyway). It is for local use only: with the
Twilio values empty it accepts that fixed code and sends no SMS. The session
cookie is checked against `APP_BASE_URL` (Origin header), so it must be the
exact public URL.

**Lost phone:** in `/admin`, on that stall, press "Cerrar sesión en todos sus
celulares"; the owner then logs in again at `/entrar` (ADR-41).

**Self-service signup (SPEC 10).** Any Mexican number can now get a code and
create a stall, so the Twilio limits above are what bounds SMS cost. Each new
stall registers the merchant's bank account with pey (`POST /bank-account`)
using the same `PEY_API_KEY`; no other secret is needed for that. Optional:
the "Ayuda" button's WhatsApp number, digits only, country code first:

```bash
fly secrets set -a marchante --stage SUPPORT_WHATSAPP_E164='52XXXXXXXXXX'
```

Without it the button is hidden. It is shown publicly (`GET /api/public/config`).
Migration 0006 runs as the release command; every existing stall becomes
"legacy" and keeps charging as before. Downgrading migration 0006 deletes the
self-registered stalls that are still in review (they have no QR yet).

`SMS_DAILY_CAP` (default 200) is the most login codes sent in any 24 hours, all
numbers together (ADR-47). At the cap `/entrar` answers "No pudimos mandar el
mensaje…" (503) and the log shows "daily SMS cap … reached". It is not a
secret; to change it, set it in `fly.toml` `[env]` (or with `fly secrets set`).

Per-phone and per-address code limits (ADR-54), also not secrets, same way to
change them:

- `LOGIN_CODES_PER_PHONE_15MIN` (default 5): codes one phone may ask for in 15
  minutes.
- `LOGIN_CODES_PER_PHONE_DAY` (default 20): codes one phone may ask for in 24
  hours.
- `LOGIN_CODES_PER_IP_HOUR` (default 30): codes asked for from one address
  (an IPv6 /64) in an hour, whatever the numbers.

The 60-second gap between two codes and the 5 code checks per 15 minutes are
fixed.

**Owner locked out of codes:** in `/admin`, open that stall, and in the
"Dueño" card press "Desbloquear códigos". "Listo. Ya puede pedir un código."
means that phone's code requests and code checks are forgotten; the owner asks
for a new code at `/entrar` right away. Those deleted requests no longer count
toward `SMS_DAILY_CAP`. If the page instead said "Muchos intentos desde esta
conexión…", the limit was the address, not the phone: unblocking the phone
does not fully clear it; wait the hour or use another connection (mobile data).

Until then every webhook is rejected with 401, which is the safe default.

Check what is set (this shows names only, not values):

```bash
fly secrets list -a marchante
```

Expected: `ADMIN_TOKEN`, `APP_BASE_URL`, `DATABASE_URL`, `PAYER_FINGERPRINT_PEPPER`,
`PEY_API_KEY`, and, for the owner login, `TWILIO_ACCOUNT_SID`,
`TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID`; optionally
`SUPPORT_WHATSAPP_E164`.

## 5. Deploy

```bash
make deploy          # = fly deploy --ha=false
```

The deploy builds the image (frontend and API), runs `alembic upgrade head` as
the release command, then starts one machine. Verify it:

```bash
curl -s https://marchante.fly.dev/api/health     # {"ok":true}
fly status -a marchante                          # exactly 1 machine, state "started"
```

## 6. Register the webhook in pey and store its secret

1. In pey's portal, go to Developer → Webhooks and set the URL to
   `https://marchante.fly.dev/webhooks/pey`.
2. Copy the signing secret it shows. It starts with `whsec_` and is shown only
   once.
3. Store it:

```bash
fly secrets set -a marchante PEY_WEBHOOK_SECRET='<whsec_...>'
```

Setting a secret without `--stage` restarts the machine with the new value.

The same webhook URL receives `bank.account.updated` (a merchant's bank
account became ACTIVE, SPEC 10); nothing more to configure. If it never
arrives, the recovery loop still asks pey for every account in review.

You are ready for `RUNBOOK_first_real_payment.md`.

---

## Updating the demo later

```bash
make deploy
```

Each deploy runs pending migrations first (`release_command`). Stage 2's
migration (`0002`) only adds columns and a table; existing stalls get their
owner link and the default pilón rule (every 5 purchases).

Stage 9's migration (`0005`) only adds three tables (`owners`,
`owner_sessions`, `login_code_requests`) and a nullable `stalls.owner_id`;
every existing owner link keeps working until a phone is linked to its stall
in `/admin`. Its downgrade drops exactly those.

`RECONCILE_INTERVAL_SECONDS` (payment recovery, default 300 seconds) is a
plain setting in `fly.toml` `[env]`, not a secret. `0` turns recovery off.

## Useful commands

```bash
fly logs -a marchante                 # live logs (no payer data is ever logged)
fly ssh console -a marchante -C "/venv/bin/python /app/scripts/audit_tracking_keys.py"
fly ssh console -a marchante          # shell on the machine
fly secrets list -a marchante
fly scale count 1 -a marchante        # if anything ever created a second machine
```
