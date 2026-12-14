import { useEffect } from "react";
import Wordmark from "../components/Wordmark";
import { CONTACT_EMAIL, PRIVACY_NOTICE_DATE, RESPONSIBLE_NAME } from "../lib/privacyContact";

export const PRIVACY_TITLE = "Aviso de privacidad · Marchante";

/**
 * Privacy notice (SPEC 04 section 4.4), written against the Ley Federal de
 * Protección de Datos Personales en Posesión de los Particulares published in
 * the DOF on 20 March 2025 (sources and gaps in DECISIONS.md, section G).
 * Every statement describes what the code does today.
 */
export default function PrivacyPage() {
  useEffect(() => {
    document.title = PRIVACY_TITLE;
  }, []);
  return <PrivacyView />;
}

export function PrivacyView() {
  const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
  return (
    <main className="screen privacy">
      <header className="privacy-header">
        <a className="brand-link" href="/">
          <Wordmark className="wordmark-small" />
        </a>
      </header>
      <h1>Aviso de privacidad</h1>
      <p>
        Marchante es una app para que un puesto de mercado escuche cada pago que recibe con su código de CoDi. Este aviso explica
        qué datos guarda de quien paga, para qué, y cómo pedir que se borren.
      </p>

      <section aria-labelledby="quien">
        <h2 id="quien">Quién responde</h2>
        <p>
          {RESPONSIBLE_NAME} es el responsable de los datos en Marchante. Para cualquier pregunta o solicitud sobre tus
          datos, escribe a {mail}.
        </p>
      </section>

      <section aria-labelledby="que">
        <h2 id="que">Qué se guarda de quien paga</h2>
        <ul>
          <li>
            Una <strong>huella</strong> de la cuenta de banco desde la que pagaste. Se calcula a partir del número de
            cuenta con una clave secreta. No es tu número de cuenta y no se puede convertir de vuelta en él. Tu número
            de cuenta <strong>nunca se guarda</strong>.
          </li>
          <li>El banco desde el que pagaste.</li>
          <li>El monto, la fecha y la hora del pago.</li>
          <li>
            La clave de rastreo de la transferencia y los datos técnicos del aviso de pago que manda pey (como el
            número de la operación y el tipo de cuenta), siempre sin ningún número de cuenta.
          </li>
          <li>Cuántas compras llevas en cada puesto, para el pilón.</li>
        </ul>
        <p>
          <strong>Nunca</strong> guardamos tu nombre, tu teléfono ni tu domicilio.
        </p>
      </section>

      <section aria-labelledby="para-que">
        <h2 id="para-que">Para qué</h2>
        <ul>
          <li>Avisarle al puesto, en voz alta, que tu pago llegó.</li>
          <li>Contar tus compras en ese puesto, para que te toque tu pilón.</li>
          <li>Mostrarle al dueño del puesto sus totales: cuánto recibió, cuántos pagos y cuántos clientes regresaron.</li>
        </ul>
        <p>No usamos tus datos para nada más.</p>
        <p>
          Si solo visitas estas páginas, el registro técnico del servidor anota la dirección de internet de cada visita,
          como en cualquier sitio. No se usa para nada más.
        </p>
      </section>

      <section aria-labelledby="con-quien">
        <h2 id="con-quien">Con quién se comparte</h2>
        <p>Nadie compra ni recibe estos datos. Los procesan, para que Marchante funcione:</p>
        <ul>
          <li>
            <strong>pey</strong>, el servicio que hace el cobro con CoDi.
          </li>
          <li>
            <strong>Fly.io</strong>, donde funciona Marchante. Sus servidores están en Estados Unidos.
          </li>
        </ul>
        <p>
          El puesto ve los montos, los bancos y cuántos clientes regresan. <strong>Nunca</strong> ve quién pagó ni tu
          número de cuenta.
        </p>
      </section>

      <section aria-labelledby="cuanto">
        <h2 id="cuanto">Cuánto tiempo</h2>
        <p>
          Los datos se guardan mientras el puesto use Marchante. Si lo pides, se desligan de ti como se explica abajo.
          Las copias de respaldo de la base de datos pueden conservar los datos anteriores por un tiempo.
        </p>
      </section>

      <section aria-labelledby="borrar">
        <h2 id="borrar">Cómo pedir que se borre o se corrija</h2>
        <p>Escribe a {mail} con:</p>
        <ol>
          <li>el número de cuenta (CLABE) o de tarjeta desde el que pagaste, y</li>
          <li>el nombre del puesto.</li>
        </ol>
        <p>
          Con ese número calculamos la huella, borramos tu conteo del pilón y desligamos tus pagos: siguen sumando en lo
          que recibió el puesto, pero Marchante ya no los relaciona entre sí ni contigo, y borra su clave de rastreo.
          pey conserva su propio registro de cada operación. Marchante no guarda en su sistema el número que nos
          mandes; tu correo llega a Gmail (Google) y lo borramos cuando terminamos de atender tu solicitud.
        </p>
        <p>
          También puedes escribir para saber qué datos hay de tus pagos, corregirlos u oponerte a que se usen. Te
          respondemos en un máximo de 20 días hábiles. Si sigues pagando en un puesto con Marchante, tus pagos nuevos
          se cuentan otra vez desde cero.
        </p>
        <p>
          Si no quieres que se cuenten tus compras, puedes pagarle al puesto de otra forma, por ejemplo en efectivo.
        </p>
        <p>
          Si no estás de acuerdo con nuestra respuesta, puedes acudir a la Secretaría Anticorrupción y Buen Gobierno,
          la autoridad encargada de la Ley Federal de Protección de Datos Personales en Posesión de los Particulares.
        </p>
      </section>

      <section aria-labelledby="dueno">
        <h2 id="dueno">Si tienes un puesto</h2>
        <p>
          Guardamos el número de tu celular para que puedas entrar a tu puesto. Cuando entras, te mandamos un código
          por mensaje (SMS) a través de <strong>Twilio</strong>, un servicio de mensajes. Twilio recibe tu número solo
          para mandarte ese código.
        </p>
        <p>Si alguien escribe un número para pedir un código, lo guardamos hasta 24 horas para evitar abusos.</p>
        <p>
          Guardamos el nombre del titular y los últimos 4 números de tu CLABE. La CLABE completa se la mandamos a
          pey para registrar tu cuenta y no la guardamos.
        </p>
        <p>
          El nombre del titular aparece en tu cartel y en tu página de cobro, para que quien te paga sepa a nombre de
          quién va.
        </p>
      </section>

      <section aria-labelledby="cambios">
        <h2 id="cambios">Cambios al aviso</h2>
        <p>Si este aviso cambia, publicaremos la nueva versión en esta misma página, con su fecha.</p>
        <p className="privacy-date">Versión del {PRIVACY_NOTICE_DATE}.</p>
      </section>
    </main>
  );
}
