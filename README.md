# Marchante

*Marchante makes a market stall's phone announce out loud every payment it
receives. Customers scan the stall's fixed QR code with their bank app and pay
through CoDi, Banco de México's instant payment scheme. Marchante creates those
QR codes and registers each merchant's bank account through the pey API, and
learns about each payment from pey's signed webhook, with a periodic check
against pey's transaction list as a fallback.*

Marchante hace que el celular de un puesto de mercado **diga en voz alta cada
pago que recibe con su código de Marchante**. El cliente escanea un código QR fijo con la app de su
banco, escribe el monto y aprueba; segundos después, el celular del puesto
dice, por ejemplo: «Recibiste ciento ochenta y siete pesos, de BBVA».

Así quien cobra no tiene que revisar la pantalla del cliente ni su propia app
del banco (con las manos ocupadas o sucias), puede cobrar alguien que no tiene
acceso a la cuenta, y una captura de pantalla falsa no sirve de nada: solo se
anuncia lo que confirma el sistema de pagos.

Cada trabajador puede tener **su propio celular de cobro**: el dueño agrega
hasta cinco «Cajas» desde su página, con un código que el trabajador escanea,
y puede apagarlas o borrarlas cuando quiera. La Caja y la página del dueño se
pueden **instalar como app** en el celular (es una invitación, nunca un
requisito).

Además, Marchante **reconoce a los clientes que regresan** y avisa en voz alta
cuándo le toca su **pilón** (el extra que el marchante le da a su cliente de
siempre): «Recibiste ciento ochenta y siete pesos, de BBVA. Le toca su
pilón.». El cliente no hace nada: ni registro, ni teléfono, ni app.

- **Etapa 1** (`SPEC_01_marchante_core.md`): el ciclo básico de QR, aviso del
  pago y anuncio hablado.
- **Etapa 2** (`SPEC_02_marchante_pilon.md`): el pilón, la página privada del
  dueño y la recuperación de pagos cuyo aviso se perdió.
- **Etapa 3** (`SPEC_03_marchante_panel.md`): las ventas del puesto en la
  página del dueño, un resumen que se escucha y un reporte para WhatsApp.
- **Etapa 4** (`SPEC_04_marchante_entrega.md`): la página pública con un puesto
  de demostración, el cartel para imprimir, el aviso de privacidad con un
  borrado que funciona, y el endurecimiento de seguridad.
- **Etapa 5** (`SPEC_05_voz_chalan.md`): «el Chalán», una voz propia de
  Marchante, igual en todos los celulares.
- **Etapa 6** (`SPEC_06_celulares_y_app.md`): un enlace de Caja por celular
  de cada trabajador, que el dueño agrega, apaga o borra; renovar el enlace
  del dueño desde `/admin`; e instalar la Caja y la página del dueño como app,
  que abre aunque no haya internet y dice «Sin conexión».
- **Etapa 7** (`SPEC_07_identidad.md`): la identidad visual, «rótulo de
  mercado», en todas las pantallas, sin cambiar cómo funciona nada.
- **Etapa 8** (`SPEC_08_marchante_lo_que_te_quedas.md`): «Lo que te
  quedas», en Ventas, un cálculo aproximado de lo que el dueño habría pagado
  de comisión con una terminal de tarjetas por lo cobrado en el periodo.
- **Etapa 9** (`SPEC_09_marchante_entrar_con_celular.md`): el dueño entra a
  su puesto con su número de celular y un código por SMS, en lugar del enlace
  secreto. Las Cajas siguen con su enlace.
- **Etapa 10** (`SPEC_10_marchante_registro_y_cuenta.md`): un comerciante se
  registra solo (celular y código por SMS, nombre del puesto y la cuenta
  bancaria que recibe el dinero), espera la activación y empieza a cobrar; el
  dinero llega directo a su cuenta.
- **Etapa 11** (`SPEC_11_marchante_navegacion.md`): un repaso de la
  navegación y el orden de las pantallas (todo dentro de tarjetas, una barra
  de menú visible para el dueño y `/admin` en lista, detalle y formulario),
  sin funciones nuevas.
- **Etapa 12** (`SPEC_12_marchante_cobro_con_monto_guias_segundo_puesto.md`):
  **Cobrar con monto** desde la Caja (un QR por el total exacto, en la
  pantalla), guías con dibujos para encontrar la CLABE y para pagar, y
  **Agregar otro puesto**.

Los archivos `SPEC_*.md` son las especificaciones, etapa por etapa, a partir
de las cuales se construyó el proyecto; están en inglés y escritas como
instrucciones de trabajo. [`DECISIONS.md`](DECISIONS.md) es el registro de
decisiones: lo que cada especificación dejó abierto, las diferencias con la
documentación de pey y un índice de todas las decisiones numeradas (ADR-1 a
ADR-54).

**Video de demostración:** <https://youtu.be/lKZ5LLArs-M>

**Demo en vivo:** <https://marchante.fly.dev>. Cuando está configurado el
puesto de demostración, la página principal muestra la sección «Pruébalo»: la
Caja y el código de ese puesto, que cobran de verdad con la cuenta bancaria de
pruebas de pey y cobros de un centavo (lo que pagas no se devuelve).

## Así se ve

Capturas de la app con datos de prueba (puesto, montos y titular inventados).

| | | |
|---|---|---|
| ![Página principal de Marchante: el letrero, «Cada pago con el código de tu puesto, tu celular te lo dice en voz alta» y un ejemplo de la Caja](docs/img/inicio.png) | ![Caja de un puesto con el último pago de $187.00 de BBVA, el conteo del pilón «1 de 5» y la lista de pagos de hoy](docs/img/caja-pago.png) | ![Caja con un pago de $10.00, cinco círculos llenos y la franja amarilla «¡Le toca su pilón!»](docs/img/caja-pilon.png) |
| La página principal. | La Caja: el último pago en grande y los pagos del día. | La quinta compra de un cliente: le toca su pilón. |
| ![Caja mostrando un código QR por «Cobro de $85.00» que vence en 9:59, con el botón Cancelar](docs/img/caja-cobro-con-monto.png) | ![Ventas del dueño en el periodo Hoy: recibiste $4,300 en 17 pagos, comparado con ayer a esta hora](docs/img/dueno-ventas.png) | ![Cartel para imprimir: letrero de Marchante, nombre del puesto, «Paga aquí con CoDi», el QR, tres pasos con dibujos y «Cada 5 compras, tu pilón»](docs/img/cartel.png) |
| Cobrar con monto: un QR por el total exacto. | Ventas del dueño. | El cartel para imprimir. |

## Cobros reales con la API de pey

Marchante usa la API de [pey](https://docs.pey.mx) para cobrar con **CoDi**,
el esquema de pagos instantáneos de Banco de México. pey no tiene ambiente de
pruebas: cada QR y cada cuenta que se registran son reales. Todas las llamadas
salen del backend (`backend/app/pey_client.py`), a `PEY_API_BASE` con
`Authorization: Bearer PEY_API_KEY`; el navegador nunca habla con pey.

- **La cuenta que recibe el dinero.** Un comerciante que se registra solo da
  su CLABE y el backend la registra con `POST /bank-account`. Su estado
  (`codiStatus`: `PENDING`, `PROCESSING`, `ACTIVE` o `ERROR`) se consulta con
  `GET /bank-account/{id}`.
- **El QR fijo del puesto.** Cuando esa cuenta está activa, el backend llama a
  `POST /codi/qr` con su `bankAccountId` y obtiene **un QR reutilizable, sin
  monto fijo y sin vencimiento**: el dinero va directo a la cuenta del
  comerciante. Los puestos que crea el administrador en `/admin` y los que
  existían antes de la etapa 10 son *legacy*: su QR se crea sin
  `bankAccountId` y cobra con la cuenta ligada a la llave de API de pey
  (ADR-45).
- **El QR con monto** (etapa 12). **Cobrar con monto** en la Caja llama a
  `POST /codi/qr` con el monto exacto y un vencimiento, para la misma cuenta
  que el QR fijo del puesto (ADR-50).
- **Webhooks firmados.** pey avisa en `POST /webhooks/pey`. El backend
  verifica la firma (Standard Webhooks, con `PEY_WEBHOOK_SECRET`) antes de
  leer nada y rechaza lo demás. Escucha dos eventos:
  `codi.qr.payment_received` (alguien pagó un QR; la vía principal y más
  rápida) y `bank.account.updated` (una cuenta se activó; el backend no le
  cree al contenido y vuelve a preguntar con `GET /bank-account/{id}`, ADR-46).
- **Recuperación de pagos.** Si un webhook se pierde (un reinicio, un
  despliegue, la red), cada 5 minutos el servidor consulta a pey los pagos de
  cada QR, el fijo y los de cobros con monto (`GET /transaction/codi/qr/{id}`),
  y guarda los que falten, por el mismo camino que el webhook. Un pago que
  llega por las dos vías se guarda y se anuncia una sola vez. En la misma
  pasada revisa las cuentas que siguen en revisión.
- No hay botón, ruta ni opción que invente un pago o un pilón en la app
  desplegada: todo pago viene de pey.

### Dónde se usa la API de pey

| Uso | Llamada | Definición | Quién la llama |
|---|---|---|---|
| Crear QR CoDi (fijo, o con monto y vencimiento) | `POST /codi/qr` | [`backend/app/pey_client.py:33-83`](backend/app/pey_client.py#L33-L83) (`create_codi_qr`; `bankAccountId` en [`:56-57`](backend/app/pey_client.py#L56-L57)) | [`backend/app/admin.py:165-191`](backend/app/admin.py#L165-L191) (`create_stall_qr`, que decide la cuenta con `qr_bank_account_id`, [`:149-162`](backend/app/admin.py#L149-L162)), usado en [`admin.py:217`](backend/app/admin.py#L217) (alta desde `/admin`), [`signup.py:282`](backend/app/signup.py#L282) (al activarse la cuenta) y [`amount_charges.py:129`](backend/app/amount_charges.py#L129) (cobro con monto, ruta en [`:85-86`](backend/app/amount_charges.py#L85-L86)) |
| Consultar pagos de un QR (recuperación) | `GET /transaction/codi/qr/{id}` | [`backend/app/pey_client.py:96-124`](backend/app/pey_client.py#L96-L124) (`list_qr_transactions`), cliente en [`:127-135`](backend/app/pey_client.py#L127-L135) | [`backend/app/reconcile.py:147`](backend/app/reconcile.py#L147) y [`:263`](backend/app/reconcile.py#L263) |
| Registrar cuenta bancaria (CLABE) | `POST /bank-account` | [`backend/app/pey_client.py:221-247`](backend/app/pey_client.py#L221-L247) (`register_bank_account`) | [`backend/app/signup.py:479`](backend/app/signup.py#L479) |
| Estado de la cuenta bancaria | `GET /bank-account/{id}` | [`backend/app/pey_client.py:250-271`](backend/app/pey_client.py#L250-L271) (`get_bank_account`) | [`backend/app/signup.py:314`](backend/app/signup.py#L314) (desde el webhook, la recuperación y la página del puesto) |
| Webhook (ruta) | `POST /webhooks/pey` | [`backend/app/webhooks.py:68-69`](backend/app/webhooks.py#L68-L69) (`pey_webhook`) | pey |
| Verificación de firma (Standard Webhooks, `PEY_WEBHOOK_SECRET`) | — | [`backend/app/webhooks.py:56-65`](backend/app/webhooks.py#L56-L65) (`_verify`) | — |
| Evento de pago `codi.qr.payment_received` | — | constante [`backend/app/webhooks.py:30`](backend/app/webhooks.py#L30), proceso [`:164`](backend/app/webhooks.py#L164) (`_process`) | — |
| Evento de cuenta `bank.account.updated` | — | constante [`backend/app/webhooks.py:33`](backend/app/webhooks.py#L33), detección [`:113`](backend/app/webhooks.py#L113), proceso [`:126`](backend/app/webhooks.py#L126) (`_process_bank_account`, vuelve a consultar a pey) | — |
| Diagnóstico manual (solo lectura) | `GET /transaction/{id}`, `GET /transaction/codi/qr/{id}` | [`scripts/investigate_pey.py:54-58`](scripts/investigate_pey.py#L54-L58), [`:139-155`](scripts/investigate_pey.py#L139-L155) | se ejecuta a mano |
| Webhook simulado local (solo `localhost`) | — | [`scripts/send_test_webhook.py:85`](scripts/send_test_webhook.py#L85) | desarrollo |
| Sustituto de pey para pruebas y desarrollo local | `POST /codi/qr`, `GET /transaction/codi/qr/{id}` | [`frontend/e2e/pey-stub.mjs`](frontend/e2e/pey-stub.mjs) | [`frontend/playwright.config.ts`](frontend/playwright.config.ts); ver «Correr en local» |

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
   Caja (privada, para quien cobra; es la «Caja 1» del puesto) y la página
   del Dueño (privada, para sus ventas, la regla del pilón y sus celulares).
   **Renovar enlace del dueño** crea un enlace nuevo del dueño (tras
   confirmar «El enlace anterior dejará de servir. ¿Renovar?») y el anterior
   deja de servir al momento. Renovar el enlace del dueño no cambia los
   enlaces de las Cajas: quien tuvo el enlace anterior pudo copiarlos, así que
   conviene revisar Celulares y borrar los que no se reconozcan.
2. **Página del QR** (`/qr/{id}`): muestra el QR tal como lo entrega pey, con
   la instrucción «Escanea desde la app de tu banco, escribe el monto y
   aprueba», un dibujo por paso y «La primera vez, tu banco puede pedirte
   activar CoDi. Solo se hace una vez.». Se imprime en una sola hoja.
   **Cartel** (`/cartel/{id}`, cuarto enlace en `/admin`): una hoja tamaño
   carta, con el letrero de Marchante arriba y un marco de rótulo alrededor
   (sale bien también en blanco y negro), el nombre del puesto, «Paga aquí con CoDi»,
   el QR de 11 cm, tres pasos con dibujos («Abre la app de tu banco y
   escanea», «Escribe el monto», «Aprueba»), «Cada 5 compras, tu pilón.»
   cuando el pilón está encendido (con la compra mínima si el dueño puso una:
   «Cada 5 compras de $50 o más, tu pilón.») y el titular de la cuenta. Sin
   logotipos de bancos ni de CoDi.
3. **Caja** (`/caja/{token}`): cada celular que cobra tiene su propio enlace
   (sección **Celulares** del dueño) y muestra discreto su nombre, «Caja 2».
   Se abre en el celular y se toca una
   vez **Activar sonido** (los navegadores no permiten audio sin un toque).
   Desde ahí cada pago suena con una campanita y se dice en voz alta, uno por
   uno y una sola vez. También muestra el último pago en grande, el botón
   **Repetir último** y los pagos del día.
   **Cobrar con monto** (SPEC 12): quien cobra escribe el total en un teclado
   grande en la pantalla, toca **Mostrar código** y la Caja muestra un QR por
   ese monto exacto («Cobro de $85.00», «Vence en 9:41»), que el cliente
   escanea de la pantalla. Al pagarse se anuncia como cualquier pago, cuenta
   para el pilón y la pantalla dice «Cobrado: $85.00»; a los 8 segundos
   vuelve sola. El QR fijo del puesto no cambia. El QR por monto vence en 10
   minutos; **Cancelar** solo lo quita de la pantalla (pey no tiene
   cancelación). Ningún pago se pierde: si el mismo código se paga dos veces,
   o después de cancelarlo o de vencer en la Caja, el pago se guarda y se
   anuncia, y la Caja avisa «Este código se pagó dos veces. Revísalo con tu
   cliente.». Máximo 60 códigos por puesto por hora. El dinero va a la misma
   cuenta que el QR fijo del puesto (ADR-50).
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
   pilón aparece una franja amarilla con letras negras **¡Le toca su pilón!** hasta el siguiente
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

## La voz: el Chalán

La Caja habla con una voz propia, **el Chalán**, la misma en cualquier
celular. Cada frase que puede decir se generó una sola vez, antes, y vive como
un archivo de audio en `frontend/public/voz/` (se sirve en `/voz/`): 2,684
frases cortas y completas («Recibiste ciento ochenta y siete pesos.», «De
Banorte.», «Lleva tres de cinco.», «Le toca su pilón.», «Sin conexión.»…). Al
llegar un pago, la Caja descarga sus 1 a 5 frases y las dice una tras otra
después de la campanita. La app desplegada nunca llama a un servicio de voz.

- Si falta una frase, no carga o no está lista en 1.5 segundos, la Caja dice
  **todo** ese anuncio con la voz del celular, como antes: nunca se queda
  callada y nunca mezcla dos voces en un anuncio. Sin `/voz/manifest.json`,
  la Caja funciona exactamente como antes.
- Al tocar **Activar sonido** carga las frases fijas, así «Sin conexión» se
  oye aunque ya no haya internet, y en lugar de «Sonido activado» dice «Ya
  llegó su Chalán. Yo le aviso cada pago.».
- Los montos van de un centavo a 99,999.99 pesos. Hay una frase para cada uno
  de los 96 bancos que Marchante conoce; `scripts/voice/banks.json` marca los
  38 que aparecen en la lista de participantes de CoDi de Banco de México
  (`DECISIONS.md`, sección H). Un monto mayor se dice con la voz del celular.

**Generar las frases** (en tu computadora; necesita `ffmpeg` y
`ELEVENLABS_API_KEY` en `.env`):

```bash
uv run --project backend python scripts/generate_voice_bank.py                     # plan: cuánto falta y cuánto crédito hay (no gasta)
uv run --project backend python scripts/generate_voice_bank.py plan --texts banks  # revisar cómo se dirá cada banco
uv run --project backend python scripts/generate_voice_bank.py check               # una prueba de 3 caracteres
uv run --project backend python scripts/generate_voice_bank.py sample              # 14 frases y ejemplos en audio_preview/
uv run --project backend python scripts/generate_voice_bank.py run                 # todo lo que falta
```

Se puede interrumpir y volver a correr: sigue donde se quedó, también cuando
se acaba el crédito. `redo <id>` vuelve a grabar una frase y `reprocess`
rehace los archivos finales sin llamar a la API. Las descargas originales
(`audio_raw/`) y los ejemplos (`audio_preview/`) no se suben a git; los
archivos de `frontend/public/voz/` sí. Las frases y sus textos están en
`scripts/voice_catalog.py`; cómo se dice cada banco, en
`scripts/voice/banks.json`.

## Privacidad

**Privacidad del pagador.** pey envía la CLABE de quien paga. Marchante nunca
la guarda ni la escribe en los logs: en memoria calcula una huella
(HMAC-SHA256 con un secreto del servidor) y reemplaza la CLABE por
`[redacted]` antes de guardar el webhook. También la quita de la clave de
rastreo antes de guardarla. Una prueba automática lo verifica contra todas las
tablas y los logs capturados, incluso con una clave de rastreo que contiene la
CLABE. La huella nunca sale del servidor: ni la API, ni las páginas, ni los
logs la muestran. `scripts/audit_tracking_keys.py` revisa en producción las
claves de rastreo guardadas antes de esta versión (solo imprime conteos).

**Aviso de privacidad** (`/privacidad`, enlazado desde la página pública, la
página del QR y el cartel): qué se guarda de quien paga, para qué, quién lo
procesa (pey y Fly.io), cuánto tiempo y cómo pedir que se borre. Está escrito
conforme a la Ley Federal de Protección de Datos Personales en Posesión de los
Particulares publicada en el DOF el 20 de marzo de 2025; las fuentes están en
`DECISIONS.md`.

**Borrado que funciona.** `scripts/forget_payer.py` (en la imagen de Docker) lee
la CLABE de la entrada estándar, nunca como argumento, calcula la huella en
memoria y, con `--apply`, borra el conteo del pilón de esa cuenta y le pone a
cada uno de sus pagos una huella aleatoria distinta, además de borrar su clave
de rastreo. Los totales del dueño no cambian, pero los pagos ya no se pueden
relacionar en Marchante entre sí ni con quien pagó (pey conserva su propio
registro de cada operación, y las copias de respaldo de la base de datos
pueden conservar lo anterior por un tiempo). Sin `--apply` solo dice qué
haría. Solo imprime conteos:

```bash
fly ssh console -a marchante
/venv/bin/python /app/scripts/forget_payer.py              # simulación: escribe la CLABE y Enter
/venv/bin/python /app/scripts/forget_payer.py --apply      # hacerlo (opcional: --stall <id del QR>)
```

## Seguridad

Los enlaces de la Caja y del dueño son llaves dentro de la dirección. Por eso:

- Cada respuesta (páginas, API, errores, el flujo en vivo) lleva
  `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, HSTS de un
  año, `X-Frame-Options: DENY`, una `Content-Security-Policy` que solo permite
  lo propio (sin scripts, estilos ni fuentes de terceros, sin analítica) y una
  `Permissions-Policy` que apaga cámara, micrófono, ubicación y pagos.
- Los enlaces que salen del sitio llevan `rel="noopener noreferrer"`; una prueba
  sigue el reporte de WhatsApp desde la página del dueño y comprueba que no se
  envía `Referer`.
- La Caja, el dueño, `/admin`, el QR, el cartel y la API dicen `noindex` (en
  el encabezado y en la página); `robots.txt` solo permite `/` y
  `/privacidad`. Las páginas privadas y la API no se guardan en caché.
- Cada celular tiene su propio enlace de Caja; apagado o borrado, el
  servidor lo rechaza (sin decir de qué puesto es) y corta su conexión al
  momento. El enlace del dueño se puede renovar desde `/admin`.
- El service worker solo se registra desde la Caja y la página del dueño y
  nunca toca la API (tampoco la de entrar ni los datos del dueño), el flujo en
  vivo, los manifiestos, los webhooks, `/admin`, `/entrar` ni las páginas
  públicas.
- La sesión del dueño es una cookie `HttpOnly`, `Secure` y `SameSite=Lax`; la
  base de datos solo guarda su huella SHA-256. Una sesión solo llega a los
  puestos de su dueño (cualquier otro es 404), y todo cambio con ella, y todo
  `POST` de `/api/entrar`, exige que el encabezado `Origin` sea
  `APP_BASE_URL`. Los logs nunca muestran un número completo (solo los últimos
  4 dígitos) ni un código.
- Tras 10 tokens de administrador equivocados en 10 minutos desde una misma
  dirección, `/api/admin` responde 429 durante 10 minutos. El token se compara
  en tiempo constante.

## Entrar con tu celular

Un puesto al que el administrador le puso **Celular del dueño** (en `/admin`)
ya no se abre con el enlace del dueño: el dueño entra en `/entrar`.

1. «Entra a tu puesto»: escribe su número de 10 dígitos y toca **Mandarme el
   código**.
2. Le llega un SMS con 6 números (Twilio Verify). Lo escribe y toca
   **Entrar**. Si no llega, puede pedir otro al pasar 60 segundos, o cambiar el
   número.
3. Entra directo a su puesto (`/mi-puesto/{id}`: Ventas, Pilón y Celulares,
   la misma página de siempre). Si tiene varios puestos, elige uno de la
   lista.

La sesión dura 90 días en ese celular, sin renovarse sola. Abajo de la página
está **Cerrar sesión en este celular**. Si pierde el celular, entra igual
desde otro.

- El enlace del dueño de un puesto con celular ya no muestra nada del puesto:
  dice «Este puesto ahora se abre con tu celular.» con **Entrar con mi
  celular**, o lleva directo al puesto si ese celular ya entró.
- **Quitar celular** en `/admin` hace que el enlace del dueño vuelva a servir.
- Cualquier número de celular de México recibe su código: con el primer
  código correcto se crea el dueño (registro abierto, `DECISIONS.md`, ADR-42,
  que reemplaza a ADR-38).
- Límites: por número, 3 códigos cada 15 minutos, 6 al día y uno por minuto;
  por dirección de internet, 10 por hora; 5 intentos de código por número
  cada 15 minutos.
- Las Cajas, las páginas públicas y el puesto de demostración no cambian.

En local, con `LOGIN_FAKE_CODE=123456` en `.env` y sin las variables de
Twilio, no se manda ningún SMS y el código es ese.

## Registro sin ayuda y cuenta para recibir

Un comerciante puede empezar solo (SPEC 10). En la página principal, **Quiero
Marchante en mi puesto** lleva a `/entrar` («¿Es tu primera vez? Con tu número
creas tu puesto.»).

1. Entra con su número y el código por SMS.
2. «Crea tu puesto»: escribe el nombre y toca **Continuar** (máximo 3 puestos
   por dueño y 1 nuevo cada 24 horas).
3. «Tu cuenta para recibir»: nombre del titular, CLABE (18 números, con su
   dígito verificador) y la casilla de autorización. Al tocar **Registrar mi
   cuenta**, el servidor registra la cuenta con pey (`POST /bank-account`).
   Bajo la CLABE se ve el nombre del banco. Máximo 3 intentos por puesto al
   día. «¿Dónde encuentro mi CLABE?» abre tres pasos con dibujos («Abre la
   app de tu banco.», «Entra a tu cuenta.», «Busca «CLABE» o «Datos de la
   cuenta». Son 18 números.») y «También viene en tu estado de cuenta.».
4. «Tu cuenta está en revisión.»: Banxico tarda hasta 5 días hábiles. Mientras
   tanto puede escuchar un ejemplo y ajustar su pilón.
5. Cuando pey dice que la cuenta está activa, se crea el QR del puesto con
   esa cuenta (`bankAccountId`) y su Caja 1: «¡Tu puesto ya puede cobrar!» y
   la lista «Para empezar» (cuenta, primer cobro, cartel, pilón y, opcional,
   celulares de trabajadores). Si pey dice que hubo error: «No pudimos
   registrar tu cuenta.» e **Intentar con otra CLABE**.

El dinero llega directo a la cuenta del comerciante. Marchante guarda solo el
nombre del titular y los últimos 4 números de la CLABE; la CLABE completa va a
pey y no se guarda (ADR-44). El estado se revisa con pey de tres formas: el
webhook `bank.account.updated` (sin creerle al contenido del webhook), cada
pasada de la recuperación de pagos y al abrir la página del puesto (máximo una
vez por minuto). Mientras la cuenta no está activa, el cartel, el QR y la Caja
dicen «Tu puesto todavía no puede cobrar.»

**Otro puesto.** Un dueño con sesión ve **Agregar otro puesto** en «Tus
puestos» y al final de Inicio, arriba de «Cerrar sesión en este celular».
Lleva a «Crea tu puesto» y luego a «Tu cuenta para recibir», como el primero;
después se abre el puesto nuevo, y «Cambiar de puesto» regresa a la lista.
Los límites no cambian (3 puestos por dueño, 1 nuevo cada 24 horas); con 3
puestos el botón no aparece.

Los puestos que ya existían y los que crea el administrador quedan como
**legacy**: cobran con la cuenta de la API como siempre y no cambian (ADR-45).
En `/admin` se ve el estado de la cuenta de cada puesto y, si falló, el
mensaje de pey.

**Ayuda.** Con `SUPPORT_WHATSAPP_E164` (solo dígitos, por ejemplo
`52XXXXXXXXXX`), `/entrar`, las pantallas de registro y la página del puesto
muestran **Ayuda**, que abre WhatsApp con «Hola, necesito ayuda con Marchante.
Estoy en: <paso>. Mi puesto: <nombre>.» (nunca un teléfono, CLABE ni token).
Sin la variable, el botón no aparece.

## Celulares: una Caja por trabajador

En la página del dueño, la sección **Celulares** (tercer botón abajo, junto a
Ventas y Pilón) lista las Cajas del puesto: «Caja 1», «Caja 2»…, cada una con
«Conectado ahora», «Última vez: hoy 3:40 p. m.» (o «ayer», o «9 de
diciembre») o «Nunca se conectó», un interruptor grande **Prendido** /
**Apagado**, **Ver código** y **Borrar**. Se actualiza cada 30 segundos.

- **Agregar celular** crea una Caja nueva y muestra su código QR en grande:
  «Escanéalo con el celular del trabajador.», con **Mandar por WhatsApp** («Abre
  tu Caja de {puesto}: {enlace}»; este mensaje sí lleva el enlace, a
  propósito) y **Listo**. Hasta 5 celulares por puesto; el servidor lo
  respeta aunque se agreguen dos a la vez.
- **Apagar** o **borrar** una Caja corta su conexión al instante: ese
  celular se calla, deja de reconectarse y muestra «Este celular ya no tiene
  acceso. Pídele al dueño que lo active.» con **Intentar de nuevo**. Las
  demás Cajas siguen cobrando. Borrar pregunta antes y es definitivo: el
  número no se vuelve a usar («Caja 3» después de borrar la 2) y su enlace
  no vuelve a servir.
- Todas las Cajas prendidas de un puesto reciben y dicen cada pago.

## Instalar como app

La Caja y la página del dueño tienen cada una su propio manifiesto, así que
el celular instala esa página: la app abre directo en la Caja o en «Mi
puesto». En Android (Chrome) aparece **Instalar en este celular** cuando el
navegador lo permite; en iPhone y iPad, una tarjeta pequeña **Pon Marchante en
tu pantalla de inicio** con **Ver cómo** (dos pasos dibujados: «Toca
Compartir», «Toca «Agregar a inicio»») que se puede cerrar. En la Caja la
invitación solo sale en la pantalla de **Activar sonido**, nunca mientras se
cobra.

Un service worker pequeño, escrito a mano, guarda solo la página y los
archivos estáticos (nunca pagos ni datos del dueño): la app instalada abre sin
internet y muestra «Sin conexión» en lugar de la página de error del
navegador. Siempre que hay red, carga la versión nueva.

## Ventas: lo que ve el dueño

La página del dueño (`/dueno/{token}`) abre en **Ventas**. Abajo hay tres
botones grandes fijos, **Ventas**, **Pilón** (la regla del pilón de la
etapa 2) y **Celulares** (etapa 6). La sección y el periodo quedan en la dirección de la página, así que
al recargar se queda donde estaba.

1. **Cuatro periodos a un toque:** **Hoy**, **Semana** (desde el lunes),
   **Mes** y **Año**, siempre con el calendario de la Ciudad de México. Un pago
   que llega por webhook cuenta en el momento en que el servidor lo recibió; uno
   recuperado, en el momento en que pey dice que se pagó (el mismo momento que
   usa la Caja para decidir si lo anuncia).
2. **Recibiste**, en grande (con centavos solo si los hay), cuántos pagos, y
   una frase que compara con el periodo anterior **hasta el mismo momento**:
   «Llevas $300 más que ayer a esta hora», «… que la semana pasada a estas
   alturas». Si el periodo anterior no tuvo ningún pago, no se compara.
3. **Clientes, Regresaron y Nuevos.** Un cliente es una cuenta de banco, y la
   pantalla lo dice: «Contamos una cuenta de banco como un cliente.».
   «Regresaron» son las cuentas que ya habían pagado en el puesto antes del
   periodo, o que pagaron en dos días distintos dentro de él.
4. **Pilones** que se dieron en el periodo.
5. **Desglose** por hora (Hoy), por día (Semana), por semana del mes (Mes) o
   por mes (Año): cada renglón tiene el monto escrito y una barra; la barra
   nunca es la única forma de leerlo. Con 10 pagos o más dice también **tu mejor
   hora** y **tu mejor día**.
6. **Escuchar resumen** lo dice en voz alta («Hoy recibiste dos mil trescientos
   cincuenta pesos en dieciocho pagos. …»); otro toque lo detiene.
7. **Compartir** abre el menú de compartir del celular (WhatsApp incluido) con
   un reporte de texto. El reporte nunca lleva un enlace: el enlace del dueño
   es su llave y quien lo recibiera podría cambiar la regla del pilón. Tampoco
   lleva nada que identifique a un cliente.
8. Mientras está abierta, la pantalla **se actualiza sola** cada 30 segundos y
   al volver a la página. Si no hay internet, deja los últimos números y
   muestra «Sin conexión».

No hay lista de clientes, ni ranking, ni lista de pagos (la Caja ya tiene los
del día), ni campos para escribir, ni filtros. Siempre dice: «Solo aparece lo
cobrado con tu código de Marchante. El efectivo no se cuenta aquí.».

Los números salen de la base de datos con unas cuantas consultas agregadas;
con 50,000 pagos de un puesto, el resumen del año responde en menos de 300 ms
(prueba automática).

## Identidad: rótulo de mercado

Marchante se ve como el letrero pintado a mano de un puesto de mercado, sin
dejar de ser fácil para cualquiera:

- **Las letras de rótulo solo existen como imagen**: el letrero «Marchante»
  (naranja, contorno amarillo, sombra verde) y el ícono de la app (la M en un
  cuadro verde). Todo lo demás, nombres de puesto y montos incluidos, va en
  una sola letra clara, **Source Sans 3** (con el cero sin barra), servida
  desde el propio sitio.
- **Cinco colores**: naranja mamey, amarillo cálido, verde profundo, crema y
  negro. Texto negro sobre crema; botones verdes con letra crema; el momento
  del pilón, amarillo con letras negras. El naranja nunca es texto (no tiene
  contraste suficiente sobre crema): solo adorna. Todo texto cumple WCAG AA
  (`DECISIONS.md`, sección K).
- **El QR siempre limpio**: negro sobre blanco, con su margen, sin nada
  encima ni pegado. Los adornos (doble filete y esquinas) solo enmarcan el
  título de la página pública y el cartel, nunca junto a un monto, un QR o un
  botón principal.
- **El cartel sale bien en blanco y negro**: en papel usa el letrero de un
  solo color.
- **Dibujos de línea** (`frontend/src/components/Drawings.tsx`), SVG en el
  código, con el trazo y los colores de la marca, sin logotipos ni pantallas
  de ningún banco (ADR-52):
  - escanear, escribir el monto y aprobar: página principal, cartel y, con
    texto alternativo, la página del QR;
  - la Caja que habla: página principal;
  - compartir y «Agregar a inicio»: guía para instalar en iPhone;
  - «¿Dónde encuentro mi CLABE?»: la app del banco entre otras, tocar la
    cuenta, los 18 números marcados y el estado de cuenta en papel.

Todos los archivos de la marca salen de una sola imagen,
`brand/source/identidad-original.jpeg`, con un script que se puede volver a
correr y da siempre los mismos archivos:

```bash
uv run --with pillow python scripts/build_brand_assets.py
```

## Tecnología

- Backend: Python 3.12, FastAPI, SQLAlchemy 2 (async), Alembic, PostgreSQL 16.
- Frontend: React 18, TypeScript y Vite. La Caja y la página del dueño se
  instalan como app, con un service worker propio (sin bibliotecas).
- Una sola imagen Docker para Fly.io: FastAPI sirve la API y el frontend
  compilado. Corre en **una sola máquina**, porque la difusión a las Cajas
  vive en memoria (`fly.toml`, `DEPLOY.md`).

## Correr en local

Necesitas Docker, [uv](https://docs.astral.sh/uv/) y Node 24. El backend
exige **Python 3.12** (`backend/pyproject.toml`); si no lo tienes, `uv` lo
descarga solo.

```bash
cp .env.example .env    # llena los valores; cada uno está explicado en el archivo
make install            # dependencias de Python y de Node
make dev                # Postgres (Docker, puerto 5544) + API (:8080) + Vite (:5174)
```

Abre `http://localhost:5174/admin`. Si el puerto 5174 está ocupado, Vite usa
el siguiente libre; todo sigue funcionando porque el navegador solo habla con
Vite y Vite reenvía `/api` y `/webhooks` al backend.

**Variables necesarias en local** (en `.env`; las demás pueden quedar como
vienen):

| Variable | Para qué | Sin ella |
|---|---|---|
| `ADMIN_TOKEN` | El token que pide `/admin` (`openssl rand -hex 24`). | `/admin` queda cerrado para todos y no se pueden crear puestos desde ahí. |
| `PAYER_FINGERPRINT_PEPPER` | El secreto de la huella de quien paga (`openssl rand -hex 32`). | El primer pago falla con un error y no se guarda. |
| `PEY_WEBHOOK_SECRET` | El secreto que firma los webhooks; en local, cualquiera con formato `whsec_…` (`echo "whsec_$(openssl rand -base64 32)"`). | Todo webhook se rechaza, también el simulado. |
| `LOGIN_FAKE_CODE` | Un código fijo de 6 números para `/entrar`, sin Twilio (por ejemplo `123456`). | Sin Twilio, `/entrar` no puede mandar códigos y no se puede entrar con celular. |

Además, crear un puesto necesita `PEY_API_KEY` y `PEY_API_BASE`: con una
cuenta de pey, la llave real (cada QR que se crea es real); sin cuenta de pey,
el sustituto local de abajo.

### Sin cuenta de pey: el sustituto local

Las pruebas extremo a extremo usan `frontend/e2e/pey-stub.mjs`, un servidor
que responde como pey sin llamarlo. También sirve para desarrollar: crea QR
de prueba (no cobran) y lista transacciones, así que con él se puede crear un
puesto en `/admin`, abrir su Caja y ver llegar un pago simulado.

1. En `.env`:

   ```bash
   PEY_API_KEY=e2e-pey-api-key
   PEY_API_BASE=http://127.0.0.1:8766
   ```

   y `ADMIN_TOKEN`, `PAYER_FINGERPRINT_PEPPER` y `PEY_WEBHOOK_SECRET` como
   dice la tabla.
2. En una terminal, el sustituto (puerto 8766): `node frontend/e2e/pey-stub.mjs`.
3. En otra, `make dev`.
4. Abre `http://localhost:5174/admin`, escribe tu `ADMIN_TOKEN` y crea un
   puesto. Abre su enlace de Caja y toca **Activar sonido**.
5. Manda un pago simulado con el id del puesto (el que va después de `/qr/` en
   su enlace del QR):

   ```bash
   uv run --project backend python scripts/send_test_webhook.py --stall <public_id> --amount 187
   ```

   La Caja suena y dice «Recibiste ciento ochenta y siete pesos, de BBVA…».

El sustituto no tiene `POST /bank-account` ni `GET /bank-account/{id}`: el
registro de un comerciante con su CLABE (etapa 10) sí necesita una cuenta de
pey. Los puestos de `/admin` son *legacy* y no lo usan, y **Cobrar con monto**
también funciona con el sustituto. Lo que guarda vive en memoria: al
reiniciarlo, los QR que creó se olvidan.

### Webhook simulado

Para probar la Caja sin pagar, con pey real o con el sustituto, existe un
script **solo de desarrollo** que firma un webhook simulado con tu secreto
local y se niega a enviarlo a cualquier host que no sea `localhost`:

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

En la etapa 3 cubren: que el enlace del dueño abre en Ventas, el estado vacío,
dos clientes que pagan con webhooks firmados y cambian los números en la
siguiente actualización, el desglose de cada periodo, una recarga que se queda
en el periodo, «Escuchar resumen» con el texto exacto y el toque que lo
detiene, «Compartir» con el texto exacto (y WhatsApp cuando el celular no
tiene menú de compartir), ir a Pilón y volver sin perder el periodo, el error
de carga con «Reintentar», una actualización fallida que conserva los números
con «Sin conexión», abrir en Pilón y luego tocar Ventas, cambiar de periodo
mientras habla (se calla), WhatsApp cuando el navegador bloquea la pestaña
nueva, y montos muy grandes con un nombre de puesto largo a
360 px. Las pruebas del backend comparan cada número con una consulta SQL
independiente en los cuatro periodos y en los bordes de día, semana, mes y año.

En la etapa 4 cubren: la página pública con y sin puesto de demostración (y
con la API de la demostración caída), que la demostración lleva a una Caja que
anuncia un pago firmado de un centavo y a su QR, el cartel (contenido, pilón
encendido, apagado y con otra N, nombre muy largo, «Imprimir», un PDF de una
sola hoja tamaño carta sin botón, el QR de 9 cm o más, todo en negro), el aviso
de privacidad desde la página pública, el QR y el cartel, los encabezados de
seguridad en cada tipo de respuesta, `robots.txt` y `noindex`, que no se envía
`Referer` a WhatsApp ni a GitHub, y un análisis de accesibilidad con axe en
cada página y estado. **Toda prueba extremo a extremo falla si el navegador
reporta una violación de la Content-Security-Policy**, así que la voz, el audio,
el flujo en vivo, el QR, la impresión y el reporte de WhatsApp están probados
bajo la política real.

En la etapa 5 cubren, con frases sintéticas de prueba (no la voz real): que
un pago suena con la campanita y luego sus frases en orden, «Repetir último»,
que una frase faltante hace que todo el anuncio se diga con la voz del
celular, y que «Sin conexión» suena con la red caída. Las demás pruebas
ocultan `/voz/manifest.json` y siguen revisando la voz del celular.

En la etapa 6 cubren: el dueño agrega un celular y ve su QR, «Mandar por
WhatsApp» con el texto exacto, el enlace nuevo abre su «Caja 2», un pago
firmado se anuncia en las dos Cajas, el dueño apaga la segunda y esta muestra
«Este celular ya no tiene acceso» sin volver a conectarse mientras la primera
sigue cobrando, «Intentar de nuevo» al prenderla otra vez, borrar con
confirmación, que el número no se reusa, un interruptor que no se pudo guardar
y regresa, el límite de 5, renovar el enlace del dueño en `/admin`, la
invitación para instalar (Android solo tras `beforeinstallprompt` y nunca ya
instalada; iPhone con su guía, que se queda cerrada) y, con el service
worker, la Caja y la página del dueño abiertas sin internet con «Sin
conexión». Las demás pruebas bloquean el service worker. En el backend:
la migración (el enlace de siempre es la Caja 1), el rechazo de Cajas
apagadas o borradas en cada ruta, el corte inmediato de solo esa conexión,
dos Cajas que reciben el mismo pago, el límite con altas simultáneas, que un
dueño no ve ni cambia Cajas de otro puesto, la renovación con su límite de
intentos y que «última vez» se escribe al conectar y no en cada petición.

En la etapa 7 cubren: que los íconos y la imagen para compartir existen con
su tamaño y que los manifiestos y el HTML los usan; que la imagen para
compartir solo está en la página pública; que la fuente y el letrero vienen
del propio sitio sin abrir la Content-Security-Policy; que el service worker
trata la fuente y el letrero como cualquier archivo del build; y que el QR del
cartel se lee desde la página dibujada, a color y en gris, en pantalla y en
papel, sin que nada lo toque.

Las capturas de pantalla (360×740 y 1280×800, más la primera pantalla del
celular sin desplazarse) y los PDF de impresión del QR y del cartel quedan en
`frontend/e2e-artifacts/screens/` (no se suben a git).

## Desplegar

`DEPLOY.md` tiene los comandos exactos para el primer despliegue en Fly.io;
`RUNBOOK_first_real_payment.md`, los pasos para hacer y escuchar el primer
pago real de $0.01; y `RUNBOOK_pilon_real_test.md`, los pasos para probar el
pilón con pagos reales. Las decisiones que la especificación dejó abiertas están
en [`DECISIONS.md`](DECISIONS.md), con un índice de todas al principio.

## Límites conocidos

- **Necesita internet** en el celular de la Caja, también instalada como app:
  sin internet abre y dice «Sin conexión», pero no recibe pagos. Sin conexión no se anuncia
  nada; al volver se recuperan los pagos perdidos: los que el servidor recibió
  hace más de 120 segundos (o, si llegaron por la recuperación, los que se
  pagaron hace más de 120 segundos) se listan sin voz. Esa cuenta usa siempre
  el reloj del servidor de Marchante, nunca el de pey, para un pago que llegó
  por webhook.
  Al reconectar, la Caja recupera solo los pagos que el servidor recibió en
  las últimas 24 horas; los anteriores no los vuelve a mandar (el dueño los ve
  en Ventas).
- **La pantalla debe quedarse encendida y la página abierta.** La página pide
  al navegador que no apague la pantalla, pero eso no funciona en todos los
  celulares. Con el celular bloqueado o el navegador en segundo plano no se
  anuncia nada.
- **El celular debe estar conectado a la corriente**: la pantalla encendida
  todo el día gasta la batería.
- Hay que tocar **Activar sonido** cada vez que se abre o recarga la Caja,
  también en la app instalada (regla del navegador).
- **Un enlace abierto en dos celulares es una sola «Caja»**: los dos suenan,
  y apagarla los apaga a los dos. Para distinguirlos, cada celular necesita
  su propio enlace (Celulares → Agregar celular).
- «Conectado ahora» en Celulares significa que esa Caja tiene abierta su
  conexión con el servidor; un celular que perdió la red sin avisar puede
  seguir apareciendo así unos segundos.
- La voz del Chalán cubre montos hasta 99,999.99 pesos y los bancos que
  Marchante conoce; lo demás se dice con la voz del navegador del celular, cuya calidad y acento
  cambian según el dispositivo. La página del dueño («Escuchar resumen»,
  «Escuchar ejemplo») sigue usando la voz del celular.
- La primera vez que llega un monto, sus frases se descargan (unos kilobytes);
  con internet muy lento ese anuncio puede decirse con la voz del celular.
- Una sola máquina en el servidor: no escala horizontalmente en esta etapa.
- El cliente escribe el monto en su app; si se equivoca, lo arreglan entre
  ellos (Marchante no reembolsa ni corrige montos).
- **Pilón: un cliente que paga desde otra cuenta cuenta como otro cliente.**
  Marchante reconoce la cuenta bancaria, no a la persona.
- **El conteo del pilón empieza cuando se despliega la etapa 2.** Los pagos
  anteriores no cuentan.
- **La huella de la cuenta es un dato personal seudónimo**: no permite
  conocer la CLABE, pero identifica de forma estable a quien paga en cada
  puesto. Por eso existen el aviso de privacidad y el borrado.
- **El aviso de privacidad está escrito de buena fe para la demostración** y
  debe revisarlo un abogado antes de un lanzamiento comercial. Le falta, por
  ejemplo, el domicilio del responsable que pide la ley (`DECISIONS.md`).
- No hay un plazo automático de borrado: los datos se guardan mientras el
  puesto use Marchante y se borran cuando quien pagó lo pide.
- Si el dueño cambia la regla del pilón, los carteles ya impresos dicen la
  regla anterior: hay que imprimir el cartel otra vez.
- **Los puestos *legacy* cobran con la cuenta de la llave de API de pey.**
  Cada puesto que se registra solo cobra con su propia cuenta
  (`bankAccountId`), pero los que crea el administrador en `/admin` (entre
  ellos el de demostración) y los que existían antes de la etapa 10 no tienen
  cuenta propia: su QR cobra con la cuenta ligada a la llave de API (ADR-45).
- La Caja del puesto de demostración es pública a propósito (la enlaza la
  página principal): cualquiera puede verla y escuchar sus pagos. Debe ser un
  puesto creado solo para la demostración.
- Un pago que llega por la recuperación (porque su webhook se perdió) se
  cuenta cuando se guarda; si llega varios minutos tarde, su lugar en el
  conteo puede quedar después de compras más nuevas del mismo cliente.
- **Ventas solo muestra lo cobrado con el QR de Marchante.** El efectivo, las
  transferencias a la cuenta por otro medio y los pagos con otros QR no
  aparecen; la pantalla y el reporte lo dicen siempre.
- **Un cliente es una cuenta de banco:** quien paga desde dos cuentas cuenta
  como dos clientes, y dos personas que pagan desde la misma cuenta, como uno.
- No se puede elegir un día pasado ni un rango de fechas: solo hoy, esta
  semana, este mes y este año.
- La pantalla de Ventas se actualiza cada 30 segundos, no al instante como la
  Caja.
- Los 5 intentos de código por número se cuentan en la memoria del servidor:
  un reinicio los olvida (Twilio mantiene su propio límite por código).
- Un dueño no ve en qué celulares tiene la sesión abierta ni la puede cerrar
  a distancia; quitar su celular en `/admin` le quita el acceso a ese puesto
  al momento.
- La recuperación de pagos depende de que la API de pey responda; si falla,
  espera y reintenta sola. pey no documenta un límite numérico de llamadas,
  solo un error de «límite alcanzado», que hace esperar a la recuperación.

## Componentes previos

Todo el código de este repositorio se escribió para este hackatón. No se
reutilizó código de otros proyectos. Lo que sí es de terceros:

**Servicios**
- [pey](https://docs.pey.mx): la API que crea el QR de CoDi, procesa el cobro y
  avisa con un webhook firmado.
- CoDi, el esquema de cobros de Banco de México, a través de pey.
- [Fly.io](https://fly.io): el servidor y la base de datos PostgreSQL
  administrada.
- [Twilio Verify](https://www.twilio.com/docs/verify): manda por SMS el código
  con el que el dueño entra a su puesto (su API REST, sin la biblioteca de
  Twilio).
- WhatsApp (`wa.me`) solo cuando el celular no tiene menú de compartir.
- [ElevenLabs](https://elevenlabs.io): la voz del Chalán se generó con su
  texto a voz (**voz generada con inteligencia artificial**), voz «JavierVite -
  Serious & Friendly», modelo `eleven_v4`. Solo se usa al generar los
  archivos; la app no lo llama.
- ElevenLabs Sound Effects: los dos sonidos de aviso de la Caja (pago y
  pilón) se generaron con él (**audio generado con inteligencia artificial**).

**Bibliotecas del backend** (`backend/pyproject.toml`): FastAPI, Starlette,
Uvicorn, SQLAlchemy, asyncpg, Alembic, Pydantic y pydantic-settings, httpx,
standardwebhooks, tzdata. Para las pruebas: pytest, pytest-asyncio y respx.

**Bibliotecas del frontend** (`frontend/package.json`): React, React DOM,
React Router y qrcode.react. Para construir y probar: Vite, TypeScript,
Vitest, Playwright, axe-core (`@axe-core/playwright`) y jsQR (lee el QR del
cartel en las pruebas).

**Fuente:** [Source Sans 3](https://github.com/adobe-fonts/source-sans)
(© 2023 Adobe, nombre reservado «Source»), con licencia **SIL Open Font
License 1.1**, instalada desde el paquete `@fontsource/source-sans-3` y
servida desde el propio sitio.

**Marca:** el letrero «Marchante» y el ícono de la app salen de una imagen
generada con Google Gemini (**imagen generada con inteligencia artificial**),
elegida por el autor (`brand/source/identidad-original.jpeg`).
`scripts/build_brand_assets.py` usa Pillow solo en la computadora de
desarrollo; no va en la imagen de producción.

No se usa ningún script, analítica ni rastreador de terceros en las páginas,
y ninguna página pide nada a otro sitio: la fuente y las imágenes se sirven
desde Marchante.

## Autor

Juan Alberto Toledo Tello concibió, diseñó y dirigió el proyecto.

- Correo: johntoledot@gmail.com
- WhatsApp: +52 777 493 9562

## Licencia

Copyright (c) 2026 Juan Alberto Toledo Tello. Todos los derechos reservados.
El código se publica solo para evaluarlo y leerlo; no se concede permiso para
usarlo, copiarlo, modificarlo ni distribuirlo sin autorización escrita del
autor. Ver [`LICENSE`](LICENSE). Los avisos de arriba sobre la fuente, la voz,
los sonidos y la imagen de la marca siguen valiendo para esos archivos.
