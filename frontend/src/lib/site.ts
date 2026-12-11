/** Public facts about the project, used by the home page. */
export const REPOSITORY_URL = "https://github.com/JuanToledo23/marchante";
export const PRIVACY_PATH = "/privacidad";

/**
 * The poster's pilón line: only when the pilón is on (SPEC 04 section 4.3), and
 * with the minimum purchase when the owner set one, so the paper never promises
 * a pilón for purchases that do not count.
 */
export function posterPilonLine(stall: {
  pilon_enabled: boolean;
  pilon_every: number;
  pilon_min_centavos: number | null;
}): string | null {
  if (!stall.pilon_enabled) return null;
  if (stall.pilon_min_centavos === null) return `Cada ${stall.pilon_every} compras, tu pilón.`;
  const pesos = (stall.pilon_min_centavos / 100).toLocaleString("es-MX", { maximumFractionDigits: 2 });
  return `Cada ${stall.pilon_every} compras de $${pesos} o más, tu pilón.`;
}

/** "Aviso de privacidad: marchante.fly.dev/privacidad". */
export function privacyLine(host: string): string {
  return `Aviso de privacidad: ${host}${PRIVACY_PATH}`;
}
