# Marchante

Marchante hace que el celular de un puesto de mercado **diga en voz alta cada
pago que recibe con su código de Marchante**. El cliente escanea un código QR fijo con la app de su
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
- **Etapa 3** (`SPEC_03_marchante_panel.md`): las ventas del puesto en la
  página del dueño, un resumen que se escucha y un reporte para WhatsApp.
- **Etapa 4** (`SPEC_04_marchante_entrega.md`): la página pública con un puesto
  de demostración, el cartel para imprimir, el aviso de privacidad con un
  borrado que funciona, y el endurecimiento de seguridad.
- **Etapa 5** (`SPEC_05_voz_chalan.md`): «el Chalán», una voz propia de
  Marchante, igual en todos los celulares.

**Demo en vivo:** <https://marchante.fly.dev>. Cuando está configurado el
puesto de demostración, la página principal muestra la sección «Pruébalo»: la
Caja y el código de ese puesto, que cobran de verdad con la cuenta bancaria de
pruebas de pey y cobros de un centavo (lo que pagas no se devuelve).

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
   Caja (privada, para quien cobra) y la página del Dueño (privada, para sus
   ventas y la regla del pilón).
2. **Página del QR** (`/qr/{id}`): muestra el QR tal como lo entrega pey, con
   la instrucción «Escanea desde la app de tu banco, escribe el monto y
   aprueba». Se imprime en una sola hoja.
   **Cartel** (`/cartel/{id}`, cuarto enlace en `/admin`): una hoja tamaño
   carta, en blanco y negro, con el nombre del puesto, «Paga aquí con CoDi»,
   el QR de 11 cm, tres pasos con dibujos («Abre la app de tu banco y
   escanea», «Escribe el monto», «Aprueba»), «Cada 5 compras, tu pilón.»
   cuando el pilón está encendido (con la compra mínima si el dueño puso una:
   «Cada 5 compras de $50 o más, tu pilón.») y el titular de la cuenta. Sin
   logotipos de bancos ni de CoDi.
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
- Tras 10 tokens de administrador equivocados en 10 minutos desde una misma
  dirección, `/api/admin` responde 429 durante 10 minutos. El token se compara
  en tiempo constante.

## Ventas: lo que ve el dueño

La página del dueño (`/dueno/{token}`) abre en **Ventas**. Abajo hay dos
botones grandes fijos, **Ventas** y **Pilón** (la regla del pilón de la
etapa 2). La sección y el periodo quedan en la dirección de la página, así que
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

Las capturas de pantalla (360×740 y 1280×800, más la primera pantalla del
celular sin desplazarse) y los PDF de impresión del QR y del cartel quedan en
`frontend/e2e-artifacts/screens/` (no se suben a git).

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
- **Todos los QR se crean para la cuenta ligada a la llave de API de pey**
  (hoy, la cuenta de pruebas de pey). Ligar cada puesto a su propia cuenta
  bancaria espera la respuesta de pey sobre un integrador con varios
  comercios.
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
Vitest, Playwright y axe-core (`@axe-core/playwright`).

No se usa ninguna fuente, script, analítica ni rastreador de terceros en las
páginas.

