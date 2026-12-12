import { useEffect, useState } from "react";
import { AmountDrawing, ApproveDrawing, ScanDrawing, SpeakDrawing } from "../components/Drawings";
import Wordmark, { SignCorner } from "../components/Wordmark";
import { api } from "../lib/api";
import { paymentText } from "../lib/pilon";
import { CONTACT_EMAIL } from "../lib/privacyContact";
import { PRIVACY_PATH, REPOSITORY_URL } from "../lib/site";

export const HOME_TITLE = "Marchante · Tu puesto dice en voz alta los pagos con su código";

/** Exactly what the Caja says for the example card (same function as the Caja). */
export const EXAMPLE_ANNOUNCEMENT = paymentText(18700, "BBVA", { position: 3, every: 5, reward: false, sayProgress: true });

export interface DemoLinks {
  caja_path: string;
  qr_path: string;
}

/**
 * The public page (SPEC 04 section 4.1). Every sentence describes something
 * that exists and works today; nothing here is a claim about adoption.
 */
export default function Home() {
  const [demo, setDemo] = useState<DemoLinks | null>(null);

  useEffect(() => {
    document.title = HOME_TITLE;
    let alive = true;
    // The demo section appears only when the server says a demo stall exists;
    // while loading, or on any error, the page simply has no demo section.
    api
      .publicDemo()
      .then((d) => alive && d.enabled && setDemo({ caja_path: d.caja_path, qr_path: d.qr_path }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  return <HomeView demo={demo} />;
}

const EXTERNAL = { rel: "noopener noreferrer" } as const;

export function HomeView({ demo }: { demo: DemoLinks | null }) {
  return (
    <div className="home">
      <header className="home-hero">
        <div className="home-hero-text">
          {/* The full identity, framed like a painted market sign (SPEC 07 section 5). */}
          <div className="home-sign">
            <SignCorner corner="tl" />
            <SignCorner corner="tr" />
            <SignCorner corner="bl" />
            <SignCorner corner="br" />
            <h1 className="home-brand">
              <Wordmark className="wordmark-hero" />
            </h1>
            <p className="home-chalan">Marchante y su Chalán: la voz que te avisa cada pago.</p>
          </div>
          <p className="home-tagline">Cada pago con el código de tu puesto, tu celular te lo dice en voz alta.</p>
          <p className="home-lead">
            Para puestos de mercado que cobran con transferencia: el cliente paga con la app de su banco y el
            celular del puesto anuncia el pago en cuanto llega.
          </p>
        </div>
        <figure className="home-caja-example">
          <div className="example-screen" aria-hidden="true">
            <p className="example-status">Conectado</p>
            <p className="example-amount">$187.00</p>
            <p className="example-meta">BBVA · 13:42</p>
            <p className="example-markers">
              {[1, 2, 3, 4, 5].map((k) => (
                <span key={k} className={k <= 3 ? "filled" : undefined} />
              ))}
            </p>
            <p className="example-progress">3 de 5</p>
          </div>
          <figcaption>
            <span className="example-label">Ejemplo de la pantalla de la Caja</span>
            <q>{EXAMPLE_ANNOUNCEMENT}</q>
          </figcaption>
        </figure>
      </header>

      <main className="home-main">
        <section className="home-section" aria-labelledby="como-funciona">
          <h2 id="como-funciona">Cómo funciona</h2>
          <ol className="home-steps">
            <li>
              <ScanDrawing />
              <span className="step-number" aria-hidden="true">
                1
              </span>
              <p>
                <strong>El cliente escanea el código del puesto</strong> desde la app de su banco.
              </p>
            </li>
            <li>
              <span className="step-drawings">
                <AmountDrawing />
                <ApproveDrawing />
              </span>
              <span className="step-number" aria-hidden="true">
                2
              </span>
              <p>
                <strong>Escribe el monto y aprueba</strong> el pago.
              </p>
            </li>
            <li>
              <SpeakDrawing />
              <span className="step-number" aria-hidden="true">
                3
              </span>
              <p>
                <strong>El celular del puesto dice el pago en voz alta</strong>, con el monto y el banco.
              </p>
            </li>
          </ol>
        </section>

        <section className="home-section" aria-labelledby="comerciante">
          <h2 id="comerciante">Qué gana el comerciante</h2>
          <ul className="home-benefits">
            <li>
              <strong>Sabe que el dinero llegó</strong> sin revisar capturas de pantalla: solo se anuncia lo que
              confirma el sistema de pagos.
            </li>
            <li>
              <strong>Un empleado puede cobrar</strong> sin tener acceso a la cuenta del banco.
            </li>
            <li>
              <strong>Sus clientes de siempre ganan su pilón</strong> sin registrarse: la Caja avisa cuando le toca.
            </li>
            <li>
              <strong>Ve cuánto le entró</strong> y cuántos clientes regresan, por día, semana, mes y año.
            </li>
          </ul>
        </section>

        <section className="home-section" aria-labelledby="cliente">
          <h2 id="cliente">Qué gana el cliente</h2>
          <ul className="home-benefits">
            <li>
              <strong>Paga desde la fila</strong>, con el código impreso del puesto.
            </li>
            <li>
              <strong>Gana su pilón</strong> sin dar su teléfono ni instalar nada.
            </li>
          </ul>
        </section>

        {demo && (
          <section className="home-section home-demo" aria-labelledby="pruebalo">
            <h2 id="pruebalo">Pruébalo</h2>
            <ol className="demo-steps">
              <li>
                Abre la Caja en un celular y toca <strong>Activar sonido</strong>.
              </li>
              <li>Abre el código en otra pantalla y págalo desde la app de tu banco.</li>
              <li>
                Paga <strong>un centavo</strong>. Escucha.
              </li>
            </ol>
            <p className="demo-warning" role="note">
              <strong>Es un cobro real.</strong> Va a la cuenta de pruebas de pey y no se devuelve. Paga solo un
              centavo.
            </p>
            <div className="demo-actions">
              <a className="primary button-link" href={demo.caja_path}>
                Abrir la Caja de demostración
              </a>
              <a className="secondary button-link" href={demo.qr_path}>
                Ver el código para pagar
              </a>
            </div>
          </section>
        )}

        <section className="home-section" aria-labelledby="como-esta-hecho">
          <h2 id="como-esta-hecho">Cómo está hecho</h2>
          <ul className="home-facts">
            <li>
              Cobra con <strong>CoDi</strong>, de Banco de México, a través de la API de pey. Los cobros son reales.
            </li>
            <li>
              El pago va directo a la cuenta bancaria ligada al código; Marchante no mueve ni guarda dinero. En la
              demostración, esa cuenta es la de pruebas de pey.
            </li>
            <li>
              Marchante nunca guarda el número de cuenta de quien paga, solo una huella que no se puede convertir de
              vuelta en ese número.
            </li>
            <li>
              El código es público:{" "}
              <a href={REPOSITORY_URL} {...EXTERNAL}>
                github.com/JuanToledo23/marchante
              </a>
            </li>
          </ul>
        </section>

        <section className="home-section" aria-labelledby="estado">
          <h2 id="estado">Estado actual</h2>
          <ul className="home-facts">
            <li>Hecho para el Hackatón México 2026.</li>
            <li>
              {demo
                ? "La demostración cobra con la cuenta bancaria de pruebas de pey, con cobros de un centavo."
                : "Las pruebas con pagos reales se hacen con la cuenta bancaria de pruebas de pey, con cobros de un centavo."}
            </li>
            <li>Necesita internet, la pantalla encendida y el celular conectado a la corriente.</li>
            <li>Solo muestra lo que se cobra con el código de Marchante: el efectivo no aparece.</li>
          </ul>
        </section>
      </main>

      <footer className="home-footer">
        <p className="home-footer-brand">Marchante</p>
        <a href={PRIVACY_PATH}>Aviso de privacidad</a>
        <p>
          Contacto: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </p>
      </footer>
    </div>
  );
}
