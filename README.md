# Marchante

Marchante hace que el celular de un puesto de mercado **diga en voz alta cada
pago que recibe**. El cliente escanea un código QR fijo con la app de su
banco, escribe el monto y aprueba; segundos después, el celular del puesto
dice, por ejemplo: «Recibiste ciento ochenta y siete pesos, de BBVA».

Así quien cobra no tiene que revisar la pantalla del cliente ni su propia app
del banco (con las manos ocupadas o sucias), puede cobrar alguien que no tiene
acceso a la cuenta, y una captura de pantalla falsa no sirve de nada: solo se
anuncia lo que confirma el sistema de pagos.

Además, Marchante **reconoce a los clientes que regresan** y avisa en voz alta
cuándo le toca su **pilón** (el extra que el marchante le da a su cliente de
siempre): «Recibiste ciento ochenta y siete pesos, de BBVA. Le toca su
pilón.». El cliente no hace nada: ni registro, ni teléfono, ni app.

- **Etapa 1** (`SPEC_01_marchante_core.md`): el ciclo básico de QR, aviso del
  pago y anuncio hablado.
- **Etapa 2** (`SPEC_02_marchante_pilon.md`): el pilón, la página privada del
  dueño y la recuperación de pagos cuyo aviso se perdió.

## Cobros reales con la API de pey

Marchante usa la API de [pey](https://docs.pey.mx) para cobrar con **CoDi**,
el esquema de pagos instantáneos de Banco de México:

- Al crear un puesto, el backend llama a `POST /codi/qr` de pey y obtiene **un
  QR reutilizable, sin monto fijo y sin vencimiento**. pey no tiene ambiente de
  pruebas: cada QR que se crea es real.
- Cuando alguien paga ese QR, pey envía un **webhook firmado**
  (`codi.qr.payment_received`). Es la vía principal y la más rápida.
- **Recuperación de pagos.** Si un webhook se pierde (un reinicio, un
  despliegue, la red), cada 5 minutos el servidor consulta a pey los pagos de
  cada QR (`GET /transaction/codi/qr/{id}`, con nuestra llave de API) y guarda
  los que falten, por el mismo camino que el webhook. Un pago que llega por
  las dos vías se guarda y se anuncia una sola vez.
- No hay botón, ruta ni opción que invente un pago o un pilón en la app
  desplegada: todo pago viene de pey.

## Cómo funciona el ciclo de pago

```
App del banco ──paga el QR──▶ pey ──webhook firmado──▶ POST /webhooks/pey
                                                          │ 1. verifica la firma (Standard Webhooks)
                                                          │ 2. descarta duplicados (webhook-id y
                                                          │    id de transacción, con restricciones únicas)
                                                          │ 3. guarda el pago (sin la CLABE del pagador)
                                                          │    y cuenta la compra para el pilón
                                                          ▼
                          Página «Caja» ◀── Server-Sent Events ── difusión en memoria
                          (celular del puesto)
                          campanita + voz: «Recibiste …»

Recuperación (cada 5 min): GET /transaction/codi/qr/{id} en pey ──▶ mismos pasos 2 y 3
```

1. **Admin** (`/admin`): con el token de administrador se crea un puesto con
   solo su nombre. Se obtienen tres enlaces: la página del QR (pública), la
   Caja (privada, para quien cobra) y la página del Dueño (privada, para la
   regla del pilón).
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

## El pilón

1. **Reconoce la cuenta que paga.** Con la huella de la cuenta (nunca la
   CLABE), Marchante lleva por cada puesto cuántas compras lleva cada cuenta.
   El conteo se actualiza en la misma transacción que guarda el pago, con un
   candado de base de datos: dos pagos simultáneos de la misma cuenta nunca
   pierden una compra ni dan dos pilones.
2. **Regla por defecto: un pilón cada 5 compras.** La quinta compra se anuncia
   con «Le toca su pilón.» y una campanita distinta, más larga (tres notas),
   para que se reconozca aunque haya ruido. La sexta empieza otra vez en una.
3. **La Caja dice cuántas lleva** («Lleva tres de cinco.») si el dueño lo deja
   encendido, y lo muestra en pantalla con círculos y «3 de 5». Cuando toca
   pilón aparece una franja negra **¡Le toca su pilón!** hasta el siguiente
   pago. En la lista del día, cada compra contada dice «3/5» y la del pilón
   lleva la marca **Pilón**. Si un pago con pilón llegó sin conexión, se marca
   «Le tocaba pilón» para que el marchante lo arregle si el cliente sigue ahí.
4. **Página del dueño** (`/dueno/{token}`, enlace privado que se ve solo en
   `/admin`): encender o apagar el pilón, cada cuántas compras (de 2 a 20),
   decir o no cuántas lleva y una compra mínima opcional (de 10 a 1,000 pesos).
   Todo con botones grandes, sin escribir nada y sin botón de guardar: cada
   cambio se guarda al momento y dice **Guardado**. **Escuchar ejemplo** dice
   en el celular lo que diría la Caja, sin crear ningún pago. Los cambios valen
   para los pagos siguientes; los anteriores no se reescriben.

Marchante no sabe qué es el pilón: lo decide y lo entrega el marchante. No hay
lista de clientes, ni descuentos, ni puntos, ni forma de cambiar a mano el
conteo de un cliente.

**Privacidad del pagador.** pey envía la CLABE de quien paga. Marchante nunca
la guarda ni la escribe en los logs: en memoria calcula una huella
(HMAC-SHA256 con un secreto del servidor) y reemplaza la CLABE por
`[redacted]` antes de guardar el webhook. También la quita de la clave de
rastreo antes de guardarla. Una prueba automática lo verifica contra todas las
tablas y los logs capturados, incluso con una clave de rastreo que contiene la
CLABE. La huella nunca sale del servidor: ni la API, ni las páginas, ni los
logs la muestran. `scripts/audit_tracking_keys.py` revisa en producción las
claves de rastreo guardadas antes de esta versión (solo imprime conteos).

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

En la etapa 2 cubren además: la página del dueño desde el enlace de `/admin`,
que sus controles se guardan y sobreviven una recarga, que no tiene campos de
texto, el error al guardar con «Reintentar», «Escuchar ejemplo», cinco pagos
de un mismo cliente que terminan en «Le toca su pilón.», un segundo cliente
que cuenta aparte, la franja del pilón que se va con el siguiente pago, «Le
tocaba pilón» para un pago que llegó sin conexión, y un pago que pey lista
pero cuyo webhook nunca llegó, recuperado y anunciado una sola vez. En la
página del dueño las áreas táctiles miden 56 px o más.

Las capturas de pantalla (360×740 y 1280×800) y el PDF de impresión del QR
quedan en `frontend/e2e-artifacts/screens/` (no se suben a git).

## Desplegar

`DEPLOY.md` tiene los comandos exactos para el primer despliegue en Fly.io;
`RUNBOOK_first_real_payment.md`, los pasos para hacer y escuchar el primer
pago real de $0.01; y `RUNBOOK_pilon_real_test.md`, los pasos para probar el
pilón con pagos reales. Las decisiones que la especificación dejó abiertas están
en `DECISIONS.md`.

## Límites conocidos

- **Necesita internet** en el celular de la Caja. Sin conexión no se anuncia
  nada; al volver se recuperan los pagos perdidos: los que el servidor recibió
  hace más de 120 segundos (o, si llegaron por la recuperación, los que se
  pagaron hace más de 120 segundos) se listan sin voz. Esa cuenta usa siempre
  el reloj del servidor de Marchante, nunca el de pey, para un pago que llegó
  por webhook.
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
- **Pilón: un cliente que paga desde otra cuenta cuenta como otro cliente.**
  Marchante reconoce la cuenta bancaria, no a la persona.
- **El conteo del pilón empieza cuando se despliega la etapa 2.** Los pagos
  anteriores no cuentan.
- **La huella de la cuenta es un dato personal seudónimo**: no permite
  conocer la CLABE, pero identifica de forma estable a quien paga en cada
  puesto. El aviso de privacidad llega en la etapa 4.
- Un pago que llega por la recuperación (porque su webhook se perdió) se
  cuenta cuando se guarda; si llega varios minutos tarde, su lugar en el
  conteo puede quedar después de compras más nuevas del mismo cliente.
- La recuperación de pagos depende de que la API de pey responda; si falla,
  espera y reintenta sola. pey no documenta un límite numérico de llamadas,
  solo un error de «límite alcanzado», que hace esperar a la recuperación.
