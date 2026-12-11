import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { PRIVACY_PATH, privacyLine } from "../lib/site";

/**
 * "Marchante · Aviso de privacidad: {host}/privacidad" under the QR page and the
 * poster. The host is APP_BASE_URL's (from the server), so a printed page names
 * the public site even when printed from elsewhere; until it loads, or if it
 * cannot, the page's own host is used.
 */
export function useSiteHost(): string {
  const [host, setHost] = useState(() => window.location.host);
  useEffect(() => {
    let alive = true;
    api
      .publicSite()
      .then((site) => alive && site.host && setHost(site.host))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return host;
}

export function PrivacyFooterView({ host }: { host: string }) {
  return (
    <p className="privacy-footer">
      Marchante · <a href={PRIVACY_PATH}>{privacyLine(host)}</a>
    </p>
  );
}

export default function PrivacyFooter() {
  return <PrivacyFooterView host={useSiteHost()} />;
}
