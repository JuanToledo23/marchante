import { useEffect } from "react";

export default function Home() {
  useEffect(() => {
    document.title = "Marchante";
  }, []);
  return (
    <main className="screen center">
      <h1 className="brand">Marchante</h1>
      <p>Tu puesto dice en voz alta cada pago que recibes por transferencia.</p>
    </main>
  );
}
