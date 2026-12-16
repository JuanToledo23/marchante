import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AdminStall } from "../src/lib/api";
import { StallDetail, filterStalls, maskPhone, parseAdminHash, stallChip } from "../src/pages/AdminPage";

const noop = () => undefined;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const stall = (over: Partial<AdminStall>): AdminStall => ({
  public_id: "pubA0001",
  name: "Puesto",
  account_holder_name: null,
  qr_path: "/qr/pubA0001",
  caja_path: "/caja/caja-token",
  owner_path: "/dueno/owner-token",
  qr_url: "",
  caja_url: "",
  owner_url: "",
  created_at: "2026-12-01T00:00:00Z",
  owner_phone: null,
  is_demo: false,
  bank_status: "legacy",
  bank_error_message: null,
  bank_name: null,
  clabe_last4: null,
  has_qr: true,
  ...over,
});

describe("/admin list: search (SPEC 11)", () => {
  const stalls = [
    stall({ public_id: "a", name: "Pollería Doña Mari", owner_phone: "5500000001" }),
    stall({ public_id: "b", name: "Tortillería La Güera" }),
    stall({ public_id: "c", name: "Fonda La Esperanza", owner_phone: "5500000002" }),
  ];
  const names = (q: string) => filterStalls(stalls, q).map((s) => s.public_id);

  it("filters by stall name, ignoring case and accents", () => {
    expect(names("")).toEqual(["a", "b", "c"]);
    expect(names("polleria")).toEqual(["a"]);
    expect(names("LA ")).toEqual(["b", "c"]);
    expect(names("tortillería la güera")).toEqual(["b"]);
    expect(names("nada así")).toEqual([]);
  });

  it("filters by owner phone when only digits are typed", () => {
    expect(names("0001")).toEqual(["a"]);
    expect(names("00 0002")).toEqual(["c"]);
    expect(names("55")).toEqual(["a", "c"]);
  });

  it("masks the phone to its last 4 digits and names the status", () => {
    expect(maskPhone("5500000001")).toBe("•••• 0001");
    expect(maskPhone(null)).toBeNull();
    expect(stallChip(stall({ bank_status: "active" })).label).toBe("Puede cobrar");
    expect(stallChip(stall({ bank_status: "legacy" })).label).toBe("Puede cobrar");
    expect(stallChip(stall({ bank_status: "pending", has_qr: false })).label).toBe("En revisión");
    expect(stallChip(stall({ bank_status: "processing", has_qr: false })).label).toBe("En revisión");
    expect(stallChip(stall({ bank_status: "error", has_qr: false }))).toEqual({ label: "Con error", tone: "error" });
    expect(stallChip(stall({ bank_status: "none", has_qr: false })).label).toBe("Sin cuenta");
    expect(stallChip(stall({ is_demo: true })).label).toBe("Demostración");
  });

  it("keeps the screen in the hash", () => {
    expect(parseAdminHash("")).toEqual({ screen: "list" });
    expect(parseAdminHash("#nuevo")).toEqual({ screen: "new" });
    expect(parseAdminHash("#puesto/pubA0001")).toEqual({ screen: "stall", publicId: "pubA0001" });
  });
});

describe("/admin detail: only the actions that apply (SPEC 11)", () => {
  const detail = (s: AdminStall) =>
    renderToStaticMarkup(<StallDetail token="t" stall={s} onChanged={noop} onError={noop} />);

  it("a stall that can charge, without an owner phone: every link, and the owner link can be renewed", () => {
    const html = detail(stall({}));
    const words = text(html);
    for (const s of ["Abrir", "Página del QR", "Cartel", "Caja", "Panel del dueño", "Dueño", "Renovar enlace del dueño", "Cuenta"]) {
      expect(words).toContain(s);
    }
    expect(html).toContain('href="/dueno/owner-token"');
    // Outline buttons, never a second primary.
    expect(html.match(/class="secondary button-link"/g)).toHaveLength(4);
    expect(html).not.toContain('class="primary');
    expect(words).not.toContain("Quitar celular");
    expect(words).not.toContain("Cerrar sesión en todos sus celulares");
  });

  it("with an owner phone: no owner link to open or renew; the phone can be removed or logged out", () => {
    const words = text(detail(stall({ owner_phone: "5500000001", bank_status: "active", bank_name: "BBVA", clabe_last4: "2107" })));
    expect(words).toContain("Página del QR");
    expect(words).not.toContain("Panel del dueño");
    expect(words).not.toContain("Renovar enlace del dueño");
    expect(words).toContain("5500000001");
    expect(words).toContain("Quitar celular");
    expect(words).toContain("Cerrar sesión en todos sus celulares");
    expect(words).toContain("BBVA · termina en 2107");
    expect(words).not.toContain("Cuenta:");
  });

  it("a stall that cannot charge: nothing to open, and pey's message under Cuenta", () => {
    const html = detail(
      stall({ bank_status: "error", has_qr: false, owner_phone: "5500000001", bank_error_message: "Cuenta no válida para CoDi" }),
    );
    const words = text(html);
    expect(words).not.toContain("Abrir");
    for (const s of ["Página del QR", "Cartel", "/caja/", "Panel del dueño"]) expect(html).not.toContain(s);
    expect(words).toContain("pey: Cuenta no válida para CoDi");
    expect(html).toContain('<span class="chip chip-error">Error</span>');
  });

  it("the demo stall: no owner phone controls", () => {
    const words = text(detail(stall({ is_demo: true })));
    expect(words).not.toContain("Celular del dueño");
    expect(words).toContain("Renovar enlace del dueño");
  });
});
