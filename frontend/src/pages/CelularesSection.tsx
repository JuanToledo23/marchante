import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState } from "react";
import { api, type Device } from "../lib/api";
import {
  DevicesModel,
  EMPTY_TEXT,
  FAILED_TEXT,
  QR_HINT,
  cajaShareText,
  deleteQuestion,
  deviceName,
  deviceStatusText,
  limitText,
  type DevicesState,
} from "../lib/devices";
import { shareReport } from "../lib/summary";
import { REFRESH_INTERVAL_MS } from "../lib/summaryRefresher";
import { openWhatsApp } from "./SalesSection";

type Screen = { kind: "list" } | { kind: "qr"; number: number; path: string } | { kind: "confirm"; number: number };

/**
 * Celulares (SPEC 06 section 2.3): one Caja link per worker's phone. One thing
 * per screen: the list, a device's QR, or the delete question. Refreshes every
 * 30 seconds while shown, like Ventas.
 */
export default function CelularesSection(props: { apiBase: string; stallName: string; active: boolean }) {
  const { apiBase, stallName, active } = props;
  const [state, setState] = useState<DevicesState | null>(null);
  const [screen, setScreen] = useState<Screen>({ kind: "list" });
  const [adding, setAdding] = useState(false);
  const modelRef = useRef<DevicesModel | null>(null);
  modelRef.current ??= new DevicesModel(
    {
      list: () => api.ownerDevices(apiBase),
      add: () => api.addDevice(apiBase),
      setActive: (number, on) => api.switchDevice(apiBase, number, on),
      remove: (number) => api.deleteDevice(apiBase, number),
    },
    setState,
  );
  const model = modelRef.current;

  useEffect(() => {
    if (!active) return;
    void model.refresh();
    const refreshIfShown = () => {
      if (document.visibilityState === "visible") void model.refresh();
    };
    const timer = window.setInterval(refreshIfShown, REFRESH_INTERVAL_MS);
    document.addEventListener("visibilitychange", refreshIfShown);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshIfShown);
    };
  }, [model, active]);

  const show = (next: Screen) => {
    setScreen(next);
    window.scrollTo(0, 0);
  };

  if (screen.kind === "qr") {
    return (
      <DeviceQrScreen
        number={screen.number}
        link={window.location.origin + screen.path}
        stallName={stallName}
        onDone={() => show({ kind: "list" })}
      />
    );
  }
  if (screen.kind === "confirm") {
    return (
      <ConfirmDelete
        number={screen.number}
        onDelete={async () => {
          await model.remove(screen.number);
          show({ kind: "list" });
        }}
        onCancel={() => show({ kind: "list" })}
      />
    );
  }
  return (
    <CelularesView
      state={state ?? model.current}
      adding={adding}
      onToggle={(number) => void model.toggle(number)}
      onShowCode={(device) => show({ kind: "qr", number: device.number, path: device.caja_path })}
      onDelete={(device) => show({ kind: "confirm", number: device.number })}
      onRetry={() => void model.refresh()}
      onAdd={async () => {
        if (adding) return;
        setAdding(true);
        try {
          const device = await model.add();
          if (device) show({ kind: "qr", number: device.number, path: device.caja_path });
        } finally {
          setAdding(false);
        }
      }}
    />
  );
}

export function CelularesView(props: {
  state: DevicesState;
  adding?: boolean;
  onToggle: (number: number) => void;
  onShowCode: (device: Device) => void;
  onDelete: (device: Device) => void;
  onAdd: () => void;
  onRetry: () => void;
}) {
  const { state, adding = false } = props;
  const devices = state.devices;
  const now = state.serverNow ? new Date(state.serverNow) : new Date();
  const atLimit = (devices?.length ?? 0) >= state.max;

  return (
    <section className="celulares" aria-labelledby="celulares-title">
      <div className="period-heading">
        <h2 id="celulares-title">Celulares</h2>
        {state.offline && devices && (
          <p className="stale-note" role="status">
            Sin conexión
          </p>
        )}
      </div>

      {!devices && state.status === "loading" && (
        <p className="hint" aria-busy="true">
          Cargando…
        </p>
      )}
      {!devices && state.status === "error" && (
        <div className="sales-error">
          <p className="notice error" role="alert">
            Sin conexión. Revisa el internet del celular.
          </p>
          <button type="button" className="secondary" onClick={props.onRetry}>
            Reintentar
          </button>
        </div>
      )}

      {devices && devices.length === 0 && <p className="card sales-empty">{EMPTY_TEXT}</p>}
      {devices && devices.length > 0 && (
        <ul className="devices">
          {devices.map((device) => (
            <DeviceRow
              key={device.number}
              device={device}
              now={now}
              onToggle={() => props.onToggle(device.number)}
              onShowCode={() => props.onShowCode(device)}
              onDelete={() => props.onDelete(device)}
            />
          ))}
        </ul>
      )}

      <div className="device-feedback" role="alert">
        {state.failed && <p className="notice error">{FAILED_TEXT}</p>}
      </div>

      {devices && (
        <div className="device-add">
          <button
            type="button"
            className="primary"
            disabled={atLimit || adding}
            aria-describedby={atLimit ? "device-limit" : undefined}
            onClick={props.onAdd}
          >
            Agregar celular
          </button>
          {atLimit && (
            <p id="device-limit" className="hint">
              {limitText(state.max)}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export function DeviceRow(props: {
  device: Device;
  now: Date;
  onToggle: () => void;
  onShowCode: () => void;
  onDelete: () => void;
}) {
  const { device, now } = props;
  const nameId = `device-${device.number}-name`;
  const stateId = `device-${device.number}-state`;
  return (
    <li className="card device" data-device={device.number}>
      <div className="device-head">
        <h3 id={nameId} className="device-name">
          {deviceName(device.number)}
        </h3>
        <p className="device-status">{deviceStatusText(device, now)}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={device.active}
        aria-labelledby={`${nameId} ${stateId}`}
        className="device-switch"
        onClick={props.onToggle}
      >
        {/* The state is a word and a knob position, never color alone. */}
        <span id={stateId} className={device.active ? "toggle-state on" : "toggle-state"}>
          <span className="toggle-knob" aria-hidden="true" />
          {device.active ? "Prendido" : "Apagado"}
        </span>
      </button>
      <div className="device-actions">
        <button type="button" className="secondary" onClick={props.onShowCode}>
          Ver código
        </button>
        <button type="button" className="secondary danger" onClick={props.onDelete}>
          Borrar
        </button>
      </div>
    </li>
  );
}

/** A device's QR: shown after adding it and with "Ver código". */
export function DeviceQrScreen(props: { number: number; link: string; stallName: string; onDone: () => void }) {
  const { number, link, stallName } = props;
  return (
    <section className="card device-qr" aria-labelledby="device-qr-title">
      <h2 id="device-qr-title" className="device-qr-title">
        {deviceName(number)}
      </h2>
      <div className="device-qr-code">
        <QRCodeSVG value={link} level="M" size={264} marginSize={2} title={`Código de ${deviceName(number)}`} />
      </div>
      <p className="device-qr-hint">{QR_HINT}</p>
      <button
        type="button"
        className="secondary"
        onClick={() =>
          void shareReport(cajaShareText(stallName, link), {
            share: typeof navigator.share === "function" ? (data) => navigator.share(data) : undefined,
            open: openWhatsApp,
          })
        }
      >
        Mandar por WhatsApp
      </button>
      <button type="button" className="primary" onClick={props.onDone}>
        Listo
      </button>
    </section>
  );
}

export function ConfirmDelete(props: { number: number; onDelete: () => void; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <section className="card device-confirm" role="alertdialog" aria-labelledby="device-confirm-question">
      <p id="device-confirm-question" className="device-confirm-question">
        {deleteQuestion(props.number)}
      </p>
      <button
        type="button"
        className="primary danger"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          props.onDelete();
        }}
      >
        Borrar
      </button>
      <button type="button" className="secondary" onClick={props.onCancel}>
        Cancelar
      </button>
    </section>
  );
}
