import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { AmountDrawing, ApproveDrawing, ScanDrawing } from "../components/Drawings";
import { GiftIcon } from "../components/Icons";
import { PrivacyFooterView, useSiteHost } from "../components/PrivacyFooter";
import Wordmark, { SignCorner } from "../components/Wordmark";
import { ApiError, api, type PublicStall } from "../lib/api";
import { posterPilonLine } from "../lib/site";
import NotFound from "./NotFound";
import { NotReadyScreen } from "./SetupScreens";

type Load =
  | { state: "loading" }
  | { state: "ready"; stall: PublicStall }
  | { state: "error"; message: string }
  | { state: "notFound" }
  /** SPEC 10: the stall's bank account is not active yet (409). */
  | { state: "notReady" };

/**
 * The stall's poster (SPEC 04 section 4.3): one US Letter page, black text on
 * white, read by a customer in a few seconds: scan, type the amount, approve.
 * The wordmark and a painted-sign border are the only colour (SPEC 07); on paper
 * the wordmark is the one-colour version, so the sheet works in black and white.
 */
export default function PosterPage() {
  const { publicId = "" } = useParams();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const host = useSiteHost();

  const fetchStall = useCallback(() => {
    setLoad({ state: "loading" });
    api
      .publicStall(publicId)
      .then((stall) => {
        setLoad({ state: "ready", stall });
        document.title = `Cartel de ${stall.name} · Marchante`;
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setLoad({ state: "notFound" });
        else if (err instanceof ApiError && err.status === 409) setLoad({ state: "notReady" });
        else setLoad({ state: "error", message: err instanceof ApiError ? err.message : "No se pudo cargar el cartel." });
      });
  }, [publicId]);

  useEffect(fetchStall, [fetchStall]);

  if (load.state === "notFound") return <NotFound />;
  if (load.state === "notReady") return <NotReadyScreen />;
  if (load.state === "loading") {
    return (
      <main className="screen center">
        <p className="hint" aria-busy="true">
          Cargando…
        </p>
      </main>
    );
  }
  if (load.state === "error") {
    return (
      <main className="screen center">
        <p className="notice error" role="alert">
          {load.message}
        </p>
        <button className="primary" onClick={fetchStall}>
          Reintentar
        </button>
      </main>
    );
  }

  return (
    <main className="poster-screen">
      <div className="card poster-toolbar screen-only">
        <p>Vista previa del cartel. Se imprime en una hoja tamaño carta, a color o en blanco y negro.</p>
        <button type="button" className="primary" onClick={() => window.print()}>
          Imprimir
        </button>
      </div>
      <PosterView stall={load.stall} host={host} />
    </main>
  );
}

/** Stall names this long or longer get smaller type so the poster stays one page. */
const LONG_NAME = 28;
const VERY_LONG_NAME = 48;
/** Long texts make the printed QR a little smaller (never under 9 cm) so everything fits. */
const LONG_HOLDER = 60;

export function PosterView({ stall, host }: { stall: PublicStall; host: string }) {
  const pilon = posterPilonLine(stall);
  const nameSize = stall.name.length >= VERY_LONG_NAME ? " very-long" : stall.name.length >= LONG_NAME ? " long" : "";
  const tight = stall.name.length >= VERY_LONG_NAME || (stall.account_holder_name ?? "").length >= LONG_HOLDER;
  return (
    <article className={`poster${tight ? " tight" : ""}`} aria-label={`Cartel de ${stall.name}`}>
      {/* A painted-sign border around the sheet, far from the QR (SPEC 07 section 5). */}
      <SignCorner corner="tl" />
      <SignCorner corner="tr" />
      <SignCorner corner="bl" />
      <SignCorner corner="br" />
      {/* Colour on screen; the one-colour version on paper, which stays crisp on a
          black-and-white printer (the colour one turns muddy in gray). */}
      <p className="poster-brand">
        <Wordmark className="wordmark-poster screen-only" />
        <Wordmark className="wordmark-poster print-only" variant="black" />
      </p>
      {/* The stall's name in the plain bold font, never in lettering. */}
      <h1 className={`poster-name${nameSize}`}>{stall.name}</h1>
      <p className="poster-pay">Paga aquí con CoDi</p>
      <div className="poster-qr">
        {/* qr_string exactly as pey returned it; level M, 4-module quiet zone. */}
        <QRCodeSVG value={stall.qr_string} level="M" size={400} marginSize={4} title={`Código QR de ${stall.name}`} />
      </div>
      <ol className="poster-steps">
        <li>
          <ScanDrawing />
          <span className="poster-step-text">
            <b>1</b> Abre la app de tu banco y escanea
          </span>
        </li>
        <li>
          <AmountDrawing />
          <span className="poster-step-text">
            <b>2</b> Escribe el monto
          </span>
        </li>
        <li>
          <ApproveDrawing />
          <span className="poster-step-text">
            <b>3</b> Aprueba
          </span>
        </li>
      </ol>
      {pilon && (
        <div className="poster-pilon">
          <p className="poster-pilon-line">
            <GiftIcon /> {pilon}
          </p>
          <p className="poster-pilon-how">Sin registrarte: contamos las compras que pagas aquí desde la misma cuenta.</p>
        </div>
      )}
      {stall.account_holder_name && (
        <p className="poster-holder">El pago aparecerá a nombre de {stall.account_holder_name}</p>
      )}
      <footer className="poster-footer">
        <PrivacyFooterView host={host} />
      </footer>
    </article>
  );
}
