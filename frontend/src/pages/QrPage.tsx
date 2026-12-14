import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import PrivacyFooter from "../components/PrivacyFooter";
import { ApiError, api, type PublicStall } from "../lib/api";
import NotFound from "./NotFound";
import { NotReadyScreen } from "./SetupScreens";

type Load = { state: "loading" } | { state: "ready"; stall: PublicStall } | { state: "error"; message: string } | { state: "notFound" } | { state: "notReady" };

export default function QrPage() {
  const { publicId = "" } = useParams();
  const [load, setLoad] = useState<Load>({ state: "loading" });

  const fetchStall = useCallback(() => {
    setLoad({ state: "loading" });
    api
      .publicStall(publicId)
      .then((stall) => {
        setLoad({ state: "ready", stall });
        document.title = `${stall.name} · Marchante`;
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setLoad({ state: "notFound" });
        else if (err instanceof ApiError && err.status === 409) setLoad({ state: "notReady" });
        else setLoad({ state: "error", message: err instanceof ApiError ? err.message : "No se pudo cargar el QR." });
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

  const { stall } = load;
  return (
    <main className="screen center qr-page">
      <h1 className="stall-name">{stall.name}</h1>
      <div className="qr-box">
        {/* qr_string is rendered exactly as pey returned it. */}
        <QRCodeSVG value={stall.qr_string} level="M" size={300} marginSize={2} title={`Código QR de ${stall.name}`} />
      </div>
      <p className="qr-instructions">Escanea desde la app de tu banco, escribe el monto y aprueba</p>
      {stall.account_holder_name && (
        <p className="qr-holder">El pago aparecerá a nombre de {stall.account_holder_name}</p>
      )}
      <PrivacyFooter />
    </main>
  );
}
