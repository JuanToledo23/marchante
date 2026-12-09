import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { ApiError, api, type PublicStall } from "../lib/api";
import NotFound from "./NotFound";

export default function QrPage() {
  const { publicId = "" } = useParams();
  const [stall, setStall] = useState<PublicStall | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .publicStall(publicId)
      .then((s) => {
        setStall(s);
        document.title = `${s.name} · Marchante`;
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setNotFound(true);
        else setError(err.message);
      });
  }, [publicId]);

  if (notFound) return <NotFound />;
  if (!stall) {
    return (
      <main className="screen center">
        <p className={error ? "error" : "hint"}>{error ?? "Cargando…"}</p>
      </main>
    );
  }

  return (
    <main className="screen center qr-page">
      <h1 className="stall-name">{stall.name}</h1>
      <div className="qr-box">
        {/* qr_string is rendered exactly as pey returned it. */}
        <QRCodeSVG value={stall.qr_string} level="M" size={300} marginSize={2} title={`QR de ${stall.name}`} />
      </div>
      <p className="qr-instructions">Escanea desde la app de tu banco, escribe el monto y aprueba</p>
      {stall.account_holder_name && (
        <p className="qr-holder">El pago aparecerá a nombre de {stall.account_holder_name}</p>
      )}
    </main>
  );
}
