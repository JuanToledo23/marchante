# Marchante

Marchante hace que el celular de un puesto de mercado **diga en voz alta cada
pago que recibe**. El cliente escanea un código QR fijo con la app de su
banco, escribe el monto y aprueba; segundos después, el celular del puesto
dice, por ejemplo: «Recibiste ciento ochenta y siete pesos, de BBVA».

Así quien cobra no tiene que revisar la pantalla del cliente ni su propia app
del banco (con las manos ocupadas o sucias), puede cobrar alguien que no tiene
acceso a la cuenta, y una captura de pantalla falsa no sirve de nada: solo se
anuncia lo que confirma el sistema de pagos.

Esta es la **etapa 1** (ver `SPEC_01_marchante_core.md`): el ciclo básico de
QR, aviso del pago y anuncio hablado.

## Cobros reales con la API de pey

Marchante usa la API de [pey](https://docs.pey.mx) para cobrar con **CoDi**,
el esquema de pagos instantáneos de Banco de México:

- Al crear un puesto, el backend llama a `POST /codi/qr` de pey y obtiene **un
  QR reutilizable, sin monto fijo y sin vencimiento**. pey no tiene ambiente de
  pruebas: cada QR que se crea es real.
- Cuando alguien paga ese QR, pey envía un **webhook firmado**
  (`codi.qr.payment_received`). Ese webhook es la única fuente de pagos: no hay
  botón, ruta ni opción que invente un pago en la app desplegada.

## Cómo funciona el ciclo de pago

```
App del banco ──paga el QR──▶ pey ──webhook firmado──▶ POST /webhooks/pey
                                                          │ 1. verifica la firma (Standard Webhooks)
                                                          │ 2. descarta duplicados (webhook-id y
                                                          │    id de transacción, con restricciones únicas)
                                                          │ 3. guarda el pago (sin la CLABE del pagador)
                                                          ▼
                          Página «Caja» ◀── Server-Sent Events ── difusión en memoria
                          (celular del puesto)
                          campanita + voz: «Recibiste …»
```

1. **Admin** (`/admin`): con el token de administrador se crea un puesto con
   solo su nombre. Se obtienen dos enlaces: la página del QR (pública) y la
   Caja (privada).
2. **Página del QR** (`/qr/{id}`): muestra el QR tal como lo entrega pey, con
   la instrucción «Escanea desde la app de tu banco, escribe el monto y
   aprueba». Se imprime en una sola hoja.
3. **Caja** (`/caja/{token}`): se abre en el celular del puesto y se toca una
   vez **Activar sonido** (los navegadores no permiten audio sin un toque).
   Desde ahí cada pago suena con una campanita y se dice en voz alta, uno por
   uno y una sola vez. También muestra el último pago en grande, el botón
   **Repetir último** y los pagos del día.
4. **Si se cae el internet**, la Caja lo muestra en grande y dice «Sin
   conexión» en menos de 15 segundos. Al volver dice «Conexión recuperada» y
   recibe los pagos que se perdió: anuncia los de 120 segundos o menos y lista
   sin hablar los más viejos, marcados «Llegó sin conexión».

**Privacidad del pagador.** pey envía la CLABE de quien paga. Marchante nunca
la guarda ni la escribe en los logs: en memoria calcula una huella
(HMAC-SHA256 con un secreto del servidor) y reemplaza la CLABE por
`[redacted]` antes de guardar el webhook. Una prueba automática lo verifica
contra todas las tablas y los logs capturados.

## Tecnología

- Backend: Python 3.12, FastAPI, SQLAlchemy 2 (async), Alembic, PostgreSQL 16.
- Frontend: React 18, TypeScript y Vite, instalable como PWA.
- Una sola imagen Docker para Fly.io: FastAPI sirve la API y el frontend
  compilado. Corre en **una sola máquina**, porque la difusión a las Cajas
  vive en memoria (`fly.toml`, `DEPLOY.md`).

## Correr en local

Necesitas Docker, [uv](https://docs.astral.sh/uv/) y Node 24.

```bash
cp .env.example .env    # llena los valores; cada uno está explicado en el archivo
make install            # dependencias de Python y de Node
make dev                # Postgres (Docker, puerto 5544) + API (:8080) + Vite (:5174)
```

Abre `http://localhost:5174/admin`. Si el puerto 5174 está ocupado, Vite usa
el siguiente libre; todo sigue funcionando porque el navegador solo habla con
Vite y Vite reenvía `/api` y `/webhooks` al backend.

Crear un puesto en local llama a la API real de pey con tu `PEY_API_KEY`.
Para probar la Caja sin pagar, existe un script **solo de desarrollo** que
firma un webhook simulado con tu secreto local y se niega a enviarlo a
cualquier host que no sea `localhost`:

```bash
uv run --project backend python scripts/send_test_webhook.py --stall <public_id> --amount 187.50
```

## Pruebas

```bash
make test       # backend (pytest contra Postgres de Docker) + frontend (vitest)
make e2e        # extremo a extremo en Chromium (Playwright)
```

La primera vez que corras `make e2e`, instala el navegador:
`cd frontend && npx playwright install chromium`.

Las pruebas extremo a extremo levantan el backend real con su propia base de
datos (`marchante_e2e`), el frontend compilado, un **servidor local que
reemplaza a pey** (ninguna prueba llama a la API real) y un proxy que puede
"desconectar" al navegador para simular un celular que pierde la red. Cubren:
crear un puesto (token correcto, token incorrecto, falla de pey), la página
del QR, enlaces desconocidos, la Caja antes y después de activar el sonido,
un webhook firmado que aparece en menos de 2 segundos, el texto exacto que se
dice y su orden (con `speechSynthesis` simulado), Repetir último, pérdida y
recuperación de conexión, la regla de 120 segundos y un webhook duplicado que
se anuncia una sola vez. En cada pantalla revisan, a 360 px de ancho: sin
desplazamiento horizontal, texto de 18 px o más, el monto del último pago de
48 px o más, una sola acción principal, áreas táctiles de 48 px o más,
contraste WCAG AA (axe) e idioma `es-MX`.

Las capturas de pantalla (360×740 y 1280×800) y el PDF de impresión del QR
quedan en `frontend/e2e-artifacts/screens/` (no se suben a git).

## Desplegar

`DEPLOY.md` tiene los comandos exactos para el primer despliegue en Fly.io, y
`RUNBOOK_first_real_payment.md` los pasos para hacer y escuchar el primer
pago real de $0.01. Las decisiones que la especificación dejó abiertas están
en `DECISIONS.md`.

## Límites conocidos

- **Necesita internet** en el celular de la Caja. Sin conexión no se anuncia
  nada; al volver se recuperan los pagos perdidos (los de más de 120 segundos
  se listan sin voz).
- **La pantalla debe quedarse encendida y la página abierta.** La página pide
  al navegador que no apague la pantalla, pero eso no funciona en todos los
  celulares. Con el celular bloqueado o el navegador en segundo plano no se
  anuncia nada.
- **El celular debe estar conectado a la corriente**: la pantalla encendida
  todo el día gasta la batería.
- Hay que tocar **Activar sonido** cada vez que se abre o recarga la Caja.
- La voz es la del navegador del celular; su calidad y acento cambian según el
  dispositivo.
- Una sola máquina en el servidor: no escala horizontalmente en esta etapa.
- El cliente escribe el monto en su app; si se equivoca, lo arreglan entre
  ellos (Marchante no reembolsa ni corrige montos).
