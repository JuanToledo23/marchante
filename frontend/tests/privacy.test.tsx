import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CONTACT_EMAIL, RESPONSIBLE_NAME } from "../src/lib/privacyContact";
import { HomeView } from "../src/pages/Home";
import { PrivacyView } from "../src/pages/PrivacyPage";

const SRC = path.resolve(__dirname, "../src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? sourceFiles(full) : [full];
  });
}

describe("privacy contact constants", () => {
  it("are written in exactly one file", () => {
    for (const value of [CONTACT_EMAIL, RESPONSIBLE_NAME]) {
      const files = sourceFiles(SRC).filter((f) => readFileSync(f, "utf8").includes(value));
      expect(files.map((f) => path.relative(SRC, f))).toEqual([path.join("lib", "privacyContact.ts")]);
    }
  });

  it("are what the notice and the home page show", () => {
    const notice = renderToStaticMarkup(<PrivacyView />);
    expect(notice).toContain(RESPONSIBLE_NAME);
    expect(notice).toContain(`href="mailto:${CONTACT_EMAIL}"`);
    expect(renderToStaticMarkup(<HomeView demo={null} />)).toContain(`href="mailto:${CONTACT_EMAIL}"`);
  });
});

describe("privacy notice", () => {
  const notice = renderToStaticMarkup(<PrivacyView />);

  it("has every part the spec asks for", () => {
    for (const heading of [
      "Quién responde",
      "Qué se guarda de quien paga",
      "Para qué",
      "Con quién se comparte",
      "Cuánto tiempo",
      "Cómo pedir que se borre o se corrija",
      "Cambios al aviso",
    ]) {
      expect(notice).toContain(`>${heading}</h2>`);
    }
    expect(notice).toMatch(/Versión del \d+ de \w+ de \d{4}\./);
  });

  it("names the processors and the current authority, and invents no retention period", () => {
    expect(notice).toContain("<strong>pey</strong>");
    expect(notice).toContain("<strong>Fly.io</strong>");
    expect(notice).toContain("Estados Unidos");
    expect(notice).toContain("Secretaría Anticorrupción y Buen Gobierno");
    expect(notice).toContain("Los datos se guardan mientras el puesto use Marchante.");
    expect(notice).not.toMatch(/INAI|Instituto Nacional de Transparencia/);
    expect(notice).not.toMatch(/\d+ (meses|años)/);
  });

  it("states no legal conclusion about sensitive data", () => {
    expect(notice).toContain("guardamos tu nombre, tu teléfono ni tu domicilio.");
    expect(notice).not.toMatch(/sensible/);
  });

  it("says what deletion really does: unlink in Marchante, pey keeps its record, backups, the e-mail", () => {
    expect(notice).toContain("Marchante ya no los relaciona entre sí ni contigo");
    expect(notice).toContain("pey conserva su propio registro de cada operación");
    expect(notice).toContain("copias de respaldo");
    expect(notice).toContain("tu correo llega a Gmail (Google) y lo borramos");
    expect(notice).not.toContain("ya no se pueden relacionar");
    expect(notice).not.toContain("se borran cuando lo pides");
  });
});
