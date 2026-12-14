import { useEffect, useRef, useState } from "react";
import { AmountDrawing, ApproveDrawing, ScanDrawing, SpeakDrawing } from "../components/Drawings";
import ExampleStory from "../components/ExampleStory";
import { HeroSwash, PaintedRule } from "../components/Ornaments";
import Wordmark from "../components/Wordmark";
import { api } from "../lib/api";
import { EXAMPLE_ANNOUNCEMENT } from "../lib/homeExample";
import { useMotionAllowed, useReveal } from "../lib/motion";
import { CONTACT_EMAIL } from "../lib/privacyContact";
import { PRIVACY_PATH, REPOSITORY_URL } from "../lib/site";

export const HOME_TITLE = "Marchante · Tu puesto dice en voz alta los pagos con su código";

/** Exactly what the Caja says for the example card (same function as the Caja). */
export { EXAMPLE_ANNOUNCEMENT };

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
  const root = useRef<HTMLDivElement>(null);
  useReveal(root, useMotionAllowed());
  return (
    <div className="home" ref={root}>
      <header className="home-hero">
        {/* The full identity: the wordmark large, a painted swash under it (SPEC 07 section 5). */}
        <div className="home-brand-block">
          <h1 className="home-brand">
            <Wordmark className="wordmark-hero" />
          </h1>
          <HeroSwash />
          <p className="home-chalan">Marchante y su Chalán: la voz que te avisa cada pago.</p>
        </div>
        <p className="home-tagline">Cada pago con el código de tu puesto, tu celular te lo dice en voz alta.</p>
        <ExampleStory />
        <p className="home-lead">
          Para puestos de mercado que cobran con transferencia: el cliente paga con la app de su banco y el
          celular del puesto anuncia el pago en cuanto llega.
        </p>
        <div className="home-signup">
          <a className="primary button-link" href="/entrar">
            Quiero Marchante en mi puesto
          </a>
        </div>
      </header>

      <main className="home-main">
        <PaintedRule />
        <section className="home-section home-how" aria-labelledby="como-funciona">
          <h2 id="como-funciona" className="reveal">Cómo funciona</h2>
          <ol className="home-steps">
            <li className="reveal step-1" style={{ ["--i" as string]: 0 }}>
              <ScanDrawing />
              <span className="step-number" aria-hidden="true">
                1
              </span>
              <p>
                <strong>El cliente escanea el código del puesto</strong> desde la app de su banco.
              </p>
            </li>
            <li className="reveal step-2" style={{ ["--i" as string]: 1 }}>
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
            <li className="reveal step-3" style={{ ["--i" as string]: 2 }}>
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

        <PaintedRule />

        <section className="home-section reveal" aria-labelledby="comerciante">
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

        <PaintedRule />

        <section className="home-section reveal" aria-labelledby="cliente">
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
          <section className="home-section home-demo reveal" aria-labelledby="pruebalo">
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

        <PaintedRule />

        <section className="home-section reveal" aria-labelledby="como-esta-hecho">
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

        <PaintedRule />

        <section className="home-section reveal" aria-labelledby="estado">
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
