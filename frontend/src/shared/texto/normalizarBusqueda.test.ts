import { describe, expect, it } from "vitest";
import { normalizarBusqueda } from "./normalizarBusqueda";

describe("normalizarBusqueda", () => {
  it("pasa a minúsculas", () => {
    expect(normalizarBusqueda("Pedro SANZ")).toBe("pedro sanz");
  });

  it("quita tildes y diacríticos (á→a, ü→u, ç→c)", () => {
    expect(normalizarBusqueda("Lucía")).toBe("lucia");
    expect(normalizarBusqueda("Müller")).toBe("muller");
    expect(normalizarBusqueda("Provençal")).toBe("provencal");
  });

  it("convierte ñ en n (como el backend)", () => {
    expect(normalizarBusqueda("Peña")).toBe("pena");
  });

  it("permite que «pena» case con «Peña» y «lucia» con «Lucía»", () => {
    expect(normalizarBusqueda("Peña Blanca").includes(normalizarBusqueda("pena"))).toBe(true);
    expect(normalizarBusqueda("Lucía Gil").includes(normalizarBusqueda("lucia"))).toBe(true);
  });

  it("deja el texto vacío como vacío", () => {
    expect(normalizarBusqueda("")).toBe("");
  });
});
