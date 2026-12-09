# DEPLOY — Marchante on Fly.io

First deployment, step by step. After that, updating the demo is a single
command: `make deploy`.

The app runs on **one machine** that is always on (`fly.toml`). Live payment
delivery uses an in-process broadcaster, so never scale above one machine.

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

## 3. Create Postgres and attach it

```bash
fly mpg create --plan dev-256 --name marchante-db --region dfw --org juantoledo
fly mpg list                                # copy the cluster ID of marchante-db
fly mpg attach <CLUSTER_ID> -a marchante    # sets the DATABASE_URL secret on the app
```

`fly mpg attach` stores `DATABASE_URL` as an app secret. The app converts
`postgres://…` to the asyncpg driver by itself.

## 4. Set the secrets

Generate the two app secrets and store them in your password manager first.
**Never rotate `PAYER_FINGERPRINT_PEPPER`.** Changing it breaks the stage 2
loyalty counts.

```bash
openssl rand -hex 24   # -> ADMIN_TOKEN
openssl rand -hex 32   # -> PAYER_FINGERPRINT_PEPPER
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
Until then every webhook is rejected with 401, which is the safe default.

Check what is set (this shows names only, not values):

```bash
fly secrets list -a marchante
```

Expected: `ADMIN_TOKEN`, `APP_BASE_URL`, `DATABASE_URL`, `PAYER_FINGERPRINT_PEPPER`,
`PEY_API_KEY`.

## 5. Deploy

```bash
make deploy          # = fly deploy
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

You are ready for `RUNBOOK_first_real_payment.md`.

---

## Updating the demo later

```bash
make deploy
```

## Useful commands

```bash
fly logs -a marchante                 # live logs (no payer data is ever logged)
fly ssh console -a marchante          # shell on the machine
fly secrets list -a marchante
fly scale count 1 -a marchante        # if anything ever created a second machine
```
