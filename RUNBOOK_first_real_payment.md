# RUNBOOK — Primer pago real (MXN 0.01)

Objetivo: escuchar en el celular de la Caja un pago CoDi real de **$0.01** hecho
desde una app bancaria, y guardar la evidencia de lo que pey manda de verdad.

Necesitas:

- La terminal en la raíz del repositorio, con `fly auth login` ya hecho.
- Un celular para la **Caja** (con volumen alto y conectado a la corriente).
- Otra pantalla para mostrar el **QR** (laptop u otro celular).
- Un celular con una app bancaria que pague con CoDi (escaneando un QR).
- Unos 15 minutos.

En los comandos, `marchante` es el nombre de la app en Fly. Si usaste otro
nombre en `DEPLOY.md`, cámbialo.

---

## 1. Desplegar

Si es la primera vez, sigue `DEPLOY.md` (pasos 0 a 5). Si ya está desplegada:

```bash
make deploy
curl -s https://marchante.fly.dev/api/health
```

Debe responder `{"ok":true}`.

## 2. Registrar el webhook en pey y guardar su secreto

1. En el portal de pey, ve a **Developer → Webhooks** y registra esta URL:
   `https://marchante.fly.dev/webhooks/pey`
2. Copia el **secreto de firma** (empieza con `whsec_`). pey lo muestra una sola vez.
3. Guárdalo en Fly desde tu terminal. No lo pegues en ningún chat:

   ```bash
   fly secrets set -a marchante PEY_WEBHOOK_SECRET='whsec_...'
   ```

4. Espera a que la máquina reinicie y verifica:

   ```bash
   fly secrets list -a marchante     # debe aparecer PEY_WEBHOOK_SECRET
   curl -s https://marchante.fly.dev/api/health
   ```

## 3. Crear el puesto en `/admin`

1. Abre `https://marchante.fly.dev/admin`.
2. En **Token de administrador**, pega tu `ADMIN_TOKEN` (de tu gestor de contraseñas)
   y toca **Entrar**. Si dice «Token de administrador inválido.», revisa el valor.
3. En **Nuevo puesto**, escribe el **Nombre del puesto** (por ejemplo, `Puesto de prueba`).
   El **Nombre del titular de la cuenta** es opcional.
4. Toca **Crear puesto**. Debe aparecer «Listo: se creó …» y el puesto al inicio de
   **Puestos creados**, con dos enlaces: **Página del QR** y **Caja (privado)**.
   - Si dice «No se pudo crear el código QR con el banco», revisa `PEY_API_KEY`
     con `fly secrets list` y `fly logs -a marchante`. No se guardó nada, así que
     puedes intentar de nuevo.

## 4. Abrir la Caja en el celular y activar el sonido

1. Manda el enlace **Caja (privado)** al celular de la Caja (por ejemplo, por
   mensaje a ti mismo) y ábrelo en Chrome (Android) o Safari (iPhone).
2. Sube el volumen y quita el modo silencio.
3. Toca **Activar sonido**. El celular debe decir **«Sonido activado»**.
4. Arriba debe aparecer **Conectado**. Si aparece un aviso rojo **Sin conexión**,
   revisa el internet del celular; la página se reconecta sola.
5. Deja el celular conectado a la corriente, con la pantalla encendida.

## 5. Mostrar el QR y pagar $0.01

1. En la otra pantalla, abre el enlace **Página del QR**.
2. Con el tercer celular, abre la app de tu banco y busca la opción **CoDi /
   pagar con QR**.
3. Escanea el QR, escribe el monto **0.01** y aprueba el pago.

## 6. Confirmar el anuncio

En uno o dos segundos, el celular de la Caja debe:

1. hacer un sonido corto («ding-ding»);
2. decir **«Recibiste un centavo, de {banco}»** (o «Recibiste un centavo» si no
   reconoce el banco);
3. mostrar **$0.01** como último pago, con el banco y la hora;
4. repetir el anuncio cuando tocas **Repetir último**.

Anota el resultado: qué celular, qué navegador, qué banco y si la voz se entendió.

### Si no se escuchó nada

```bash
fly logs -a marchante
```

Busca la línea `pey webhook … : processed`, `unmatched`, `needs_review` o
`rejected`:

| Lo que ves en los logs | Qué significa | Qué hacer |
|---|---|---|
| Ninguna línea `pey webhook` | pey no llamó a la URL | Revisa la URL del webhook y los «Webhook Logs» en el portal de pey |
| `rejected: No matching signature found` | El secreto no coincide | Repite el paso 2 con el secreto correcto |
| `rejected: PEY_WEBHOOK_SECRET is not configured` | Falta el secreto | Paso 2 |
| `unmatched` | Llegó el pago, pero no se encontró el puesto | Corre el paso 7; el reporte muestra el `codiQrId` real |
| `needs_review` | Faltó el monto o la CLABE donde se esperaban | Corre el paso 7; el reporte muestra los campos reales |
| `processed`, pero la Caja no habló | Falló el navegador o el audio | Recarga la Caja, toca **Activar sonido** y revisa el volumen; el pago aparece en la lista |

## 7. Correr el script de investigación

Corre este comando en tu terminal, en la raíz del repositorio. El script se
ejecuta en la máquina de Fly, que ya tiene la base de datos y la llave de pey:

```bash
fly ssh console -a marchante -C "/venv/bin/python /app/scripts/investigate_pey.py --stdout" > INVESTIGATION_pey_payloads.md
```

Luego revísalo:

```bash
head -40 INVESTIGATION_pey_payloads.md
```

Contiene:

- el cuerpo (con la CLABE redactada) y los nombres de encabezados de los webhooks guardados;
- la respuesta de `GET /transaction/{id}` y de `GET /transaction/codi/qr/{id}`;
- las diferencias contra la sección 6 del SPEC, y lo que no se pudo verificar.

Antes de compartirlo, confirma que no tiene ninguna CLABE:

```bash
grep -E '[0-9]{18}' INVESTIGATION_pey_payloads.md || echo "sin CLABEs"
```

> `INVESTIGATION_*` está en `.gitignore`. **Nunca lo agregues a un commit.**

**Opcional:** paga el **mismo QR** una segunda vez (otros $0.01) y vuelve a correr el
paso 7. Así el reporte puede responder qué devuelve pey para un QR pagado varias veces.

## 8. Listo

Ya tienes el ciclo completo con un pago real: QR fijo → pago desde la app
bancaria → webhook firmado → anuncio en voz alta. Comparte con el equipo el
resultado del paso 6 y el archivo `INVESTIGATION_pey_payloads.md` (sin
subirlo a git).
