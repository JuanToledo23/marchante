import { useEffect, useState } from "react";
import {
  installPrompt,
  inviteKind,
  isIos,
  isStandalone,
  readDismissed,
  writeDismissed,
  type InstallPage,
  type InviteKind,
} from "../lib/install";
import { AddToHomeStepDrawing, ShareStepDrawing } from "./Drawings";

/**
 * "Instalar en este celular" (Android) or "Pon Marchante en tu pantalla de
 * inicio" (iPhone), on /caja/{token} and /dueno/{token} only (SPEC 06 section
 * 4.2). Never a requirement: nothing else depends on it, and it sits in the
 * page's flow, so it never covers an amount.
 */
export default function InstallInvite({ page }: { page: InstallPage }) {
  const prompt = installPrompt();
  const [, rerender] = useState(0);
  const [dismissed, setDismissed] = useState(() => readDismissed(page));
  useEffect(() => prompt.subscribe(() => rerender((n) => n + 1)), [prompt]);

  const kind = inviteKind({
    standalone: isStandalone(),
    installed: prompt.installed,
    canPrompt: prompt.available,
    ios: isIos(navigator),
    dismissed,
  });
  return (
    <InstallInviteView
      kind={kind}
      onInstall={() => void prompt.prompt()}
      onDismiss={() => {
        writeDismissed(page);
        setDismissed(true);
      }}
    />
  );
}

export function InstallInviteView(props: {
  kind: InviteKind;
  onInstall: () => void;
  onDismiss: () => void;
  /** Start with the iPhone guide open (for tests and screenshots). */
  guideOpen?: boolean;
}) {
  const [guide, setGuide] = useState(props.guideOpen ?? false);
  if (props.kind === "android") {
    return (
      <div className="install-invite">
        <button type="button" className="secondary install-button" onClick={props.onInstall}>
          Instalar en este celular
        </button>
      </div>
    );
  }
  if (props.kind !== "ios") return null;
  if (guide) {
    return (
      <section className="card install-guide" aria-labelledby="install-guide-title">
        <h2 id="install-guide-title" className="install-title">
          Pon Marchante en tu pantalla de inicio
        </h2>
        <ol className="install-steps">
          <li>
            <ShareStepDrawing />
            <span>Toca Compartir</span>
          </li>
          <li>
            <AddToHomeStepDrawing />
            <span>Toca «Agregar a inicio»</span>
          </li>
        </ol>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setGuide(false);
            props.onDismiss();
          }}
        >
          Entendido
        </button>
      </section>
    );
  }
  return (
    <section className="card install-card" aria-labelledby="install-card-title">
      <p id="install-card-title" className="install-title">
        Pon Marchante en tu pantalla de inicio
      </p>
      <div className="install-card-actions">
        <button type="button" className="secondary" onClick={() => setGuide(true)}>
          Ver cómo
        </button>
        <button type="button" className="install-close" aria-label="Cerrar" onClick={props.onDismiss}>
          <span aria-hidden="true">×</span>
        </button>
      </div>
    </section>
  );
}
