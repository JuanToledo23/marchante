# RUNBOOK — Probar el pilón con pagos reales (MXN 0.01)

Objetivo: escuchar en la Caja «Lleva una de dos.» y después «Le toca su
pilón.» con pagos reales de **$0.01**, comprobar que otro banco cuenta por
separado y revisar que ninguna clave de rastreo guarda la CLABE de quien paga.

Necesitas:

- La terminal en la raíz del repositorio, con `fly auth login` ya hecho.
- El puesto que ya creaste para el primer pago (`RUNBOOK_first_real_payment.md`).
- Un celular para la **Caja** (volumen alto, conectado a la corriente).
- Otra pantalla para mostrar el **QR**.
- Un celular con una app bancaria que pague con CoDi. Si tienes una segunda
  app de **otro banco**, mejor (paso 6).
- Unos 20 minutos y $0.04 o $0.05 en total.

En los comandos, `marchante` es el nombre de la app en Fly. Si usaste otro
nombre, cámbialo.

---

## 1. Desplegar

```bash
make deploy
curl -s https://marchante.fly.dev/api/health
```

Debe responder `{"ok":true}`. El despliegue aplica la migración de la etapa 2
antes de arrancar.

Confirma que hay **una sola máquina**:

```bash
fly status -a marchante
```

Si aparecen dos, deja una: `fly scale count 1 -a marchante`.

## 2. Abrir el enlace del dueño desde `/admin`

1. Abre `https://marchante.fly.dev/admin` y entra con tu `ADMIN_TOKEN`.
2. En **Puestos creados**, cada puesto tiene ahora tres enlaces: **Página del
   QR**, **Caja (privado)** y **Dueño (privado)**.
3. Toca **Dueño (privado)** del puesto de prueba. Debe abrir una página con el
   nombre del puesto y la sección **Pilón**:
   - **Dar pilón**: Sí
   - **Cada cuántas compras**: 5
   - **Decir cuántas lleva**: Sí
   - **Compra mínima para que cuente**: No

   Este enlace es privado: quien lo tenga puede cambiar la regla. Mándalo solo
   al dueño del puesto.

## 3. Poner el pilón cada 2 compras

1. En **Cada cuántas compras**, toca **−** tres veces hasta que diga **2**.
2. Abajo debe aparecer **✓ Guardado**.
3. Deja **Compra mínima para que cuente** en **No** ($0.01 no llegaría a ningún
   mínimo).
4. La frase verde debe decir: «Cada 2 compras, tu cliente gana su pilón.»
5. Toca **Escuchar ejemplo**. Debe decir «Recibiste ciento ochenta y siete
   pesos. Lleva una de dos.» y luego, con otra campanita más larga, «Recibiste
   ciento ochenta y siete pesos. Le toca su pilón.». Es solo un ejemplo: no
   crea ningún pago.
6. Recarga la página: el **2** debe seguir ahí.

> El cambio vale para los pagos que lleguen **después**. Los pagos de la
> etapa 1 no cuentan para el pilón: la cuenta empieza con esta versión.

## 4. Abrir la Caja y activar el sonido

1. En el celular de la Caja abre el enlace **Caja (privado)** (o recarga la
   página si ya estaba abierta).
2. Toca **Activar sonido**. Debe decir «Sonido activado».
3. Arriba debe decir **Conectado**.

## 5. Pagar $0.01 dos veces desde la misma app

1. En la otra pantalla abre **Página del QR**.
2. Desde tu app bancaria, escanea el QR, escribe **0.01** y aprueba.
3. La Caja debe sonar «ding-ding» y decir:
   **«Recibiste un centavo, de {banco}. Lleva una de dos.»**
   En pantalla: $0.01, dos círculos con uno lleno y el texto **1 de 2**.
4. Paga otra vez **0.01** desde **la misma app y la misma cuenta**.
5. La Caja debe sonar una campanita **más larga, de tres notas**, y decir:
   **«Recibiste un centavo, de {banco}. Le toca su pilón.»**
   En pantalla aparece la franja negra **¡Le toca su pilón!**, que se queda
   hasta el siguiente pago. En **Pagos de hoy** ese pago lleva la marca
   **Pilón**.
6. Toca **Repetir último**: repite la frase completa, con «Le toca su pilón.».

Anota qué celular, qué navegador y qué banco usaste, y si se entendió la voz.

## 6. (Si tienes otra app de otro banco) Confirmar que cuenta por separado

1. Paga **0.01** desde la app del **otro banco**.
2. La Caja debe decir **«Recibiste un centavo, de {otro banco}. Lleva una de
   dos.»** Empieza en una porque es otra cuenta: Marchante reconoce la cuenta
   que paga, no a la persona.
3. Paga **0.01** otra vez desde la **primera** app: debe decir «Lleva una de
   dos.» (la primera cuenta ya había recibido su pilón en el paso 5 y empezó de
   nuevo).

## 7. Revisar las claves de rastreo

Este script revisa, en la máquina de Fly, si alguna clave de rastreo guardada
contiene la CLABE de quien pagó. Solo imprime conteos, nunca una clave ni un
dígito:

```bash
fly ssh console -a marchante -C "/venv/bin/python /app/scripts/audit_tracking_keys.py"
```

Resultado esperado: `checked N, containing the payer CLABE: M`.

- Si **M es 0**: las claves de rastreo no contienen la CLABE. Anótalo.
- Si **M es mayor que 0**: los pagos de la etapa 1 se guardaron con la CLABE
  dentro de la clave de rastreo (los nuevos ya se guardan sin ella). Límpialos:

  ```bash
  fly ssh console -a marchante -C "/venv/bin/python /app/scripts/audit_tracking_keys.py --fix"
  ```

  Debe imprimir `changed M`. Vuelve a correr el comando sin `--fix`: ahora debe
  decir `containing the payer CLABE: 0`.

En los dos casos, comparte el resultado (solo los números) para registrar la
respuesta en `DECISIONS.md` (sección E, clave de rastreo).

## 8. Regresar el pilón a 5

1. Abre otra vez **Dueño (privado)**.
2. En **Cada cuántas compras** toca **+** tres veces hasta que diga **5**.
3. Espera **✓ Guardado** y recarga la página para confirmar el **5**.

## Si algo no se oyó

Primero mira la lista **Pagos de hoy** en la Caja: si el pago aparece ahí, el
sistema lo recibió y el problema es el audio del celular. Después revisa los
logs:

```bash
fly logs -a marchante
```

| Lo que ves en los logs | Qué significa | Qué hacer |
|---|---|---|
| `pey webhook … : processed (payment …)` y la Caja no habló | El pago llegó; falló el audio del navegador | Sube el volumen, recarga la Caja y toca **Activar sonido**; **Repetir último** dice el último pago |
| `processed`, pero la frase no dice «Lleva …» | El pilón está apagado, «Decir cuántas lleva» está en No, o hay una compra mínima | Revisa la página del dueño (paso 3) |
| `pey webhook … : duplicate` | pey reenvió un pago ya guardado | Nada: se anuncia una sola vez |
| Ninguna línea `pey webhook` después de pagar | pey no avisó (o el aviso se perdió) | Espera hasta 5 minutos: la recuperación de pagos debe registrar `payment recovery: stall … recovered 1 payment(s)` y la Caja lo muestra (lo dice en voz alta solo si se pagó hace 2 minutos o menos) |
| `payment recovery: stall … failed (pey returned HTTP …)` | pey no respondió a la consulta de recuperación | Se reintenta sola más tarde; revisa `PEY_API_KEY` con `fly secrets list -a marchante` si sigue fallando |
| `payment recovery: pey rate limit reached` | Se alcanzó el límite de llamadas de pey | Nada: espera; los webhooks siguen funcionando |
| `rejected: No matching signature found` | El secreto del webhook no coincide | Repite el paso 2 de `RUNBOOK_first_real_payment.md` |
| `unmatched` o `needs_review` | El pago llegó pero no se pudo asignar o le faltaban datos | Corre `scripts/investigate_pey.py` como en `RUNBOOK_first_real_payment.md`, paso 7 |

> Ningún log muestra la CLABE ni la huella de quien paga. Antes de copiar
> cualquier salida de la terminal, corre `clear` y copia solo lo necesario.
