import type { Device } from "../lib/api";

/**
 * "Ver mi cartel" and "Abrir mi Caja", in one card on the owner page's
 * "Inicio" (SPEC 11), for a stall that can charge (active or legacy). The Caja link
 * comes from the owner's own devices list (session or owner link), exactly
 * what the Celulares section already shows; nobody else ever sees it.
 */

/** Caja 1's link, or null when it is switched off or deleted (or not loaded). */
export function cajaOnePath(devices: Device[] | null): string | null {
  const first = devices?.find((d) => d.number === 1);
  return first && first.active ? first.caja_path : null;
}

export function StallShortcuts(props: {
  canCharge: boolean;
  cartelPath: string;
  cajaPath: string | null;
  onCartel?: () => void;
}) {
  if (!props.canCharge) return null;
  return (
    <nav className="card stall-shortcuts" aria-label="Tu cartel y tu Caja">
      <a
        className="secondary button-link"
        href={props.cartelPath}
        target="_blank"
        rel="noopener noreferrer"
        onClick={props.onCartel}
      >
        Ver mi cartel
      </a>
      {props.cajaPath && (
        <a className="primary button-link" href={props.cajaPath}>
          Abrir mi Caja
        </a>
      )}
    </nav>
  );
}
