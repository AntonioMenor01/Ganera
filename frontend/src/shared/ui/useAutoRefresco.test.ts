import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useAutoRefresco } from "./useAutoRefresco";

/** Fuerza el estado de visibilidad de la pestaña y notifica (como hace el navegador). */
function ponerVisibilidad(estado: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => estado,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("useAutoRefresco", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    ponerVisibilidad("visible");
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("refresca en cada intervalo mientras la pestaña está visible", () => {
    const refrescar = vi.fn();
    renderHook(() => useAutoRefresco(refrescar, { intervaloMs: 1000 }));

    expect(refrescar).not.toHaveBeenCalled(); // no dispara en el montaje
    vi.advanceTimersByTime(1000);
    expect(refrescar).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    expect(refrescar).toHaveBeenCalledTimes(3);
  });

  it("no refresca con el intervalo si la pestaña está oculta", () => {
    const refrescar = vi.fn();
    renderHook(() => useAutoRefresco(refrescar, { intervaloMs: 1000 }));

    ponerVisibilidad("hidden");
    refrescar.mockClear();
    vi.advanceTimersByTime(3000);
    expect(refrescar).not.toHaveBeenCalled();
  });

  it("refresca al volver a la pestaña (visibilitychange a visible)", () => {
    const refrescar = vi.fn();
    renderHook(() => useAutoRefresco(refrescar, { intervaloMs: 100000 }));

    ponerVisibilidad("hidden");
    refrescar.mockClear();
    ponerVisibilidad("visible");
    expect(refrescar).toHaveBeenCalledTimes(1);
  });

  it("no hace nada si está desactivado", () => {
    const refrescar = vi.fn();
    renderHook(() => useAutoRefresco(refrescar, { intervaloMs: 1000, activo: false }));
    vi.advanceTimersByTime(5000);
    ponerVisibilidad("visible");
    expect(refrescar).not.toHaveBeenCalled();
  });

  it("deja de refrescar tras desmontar", () => {
    const refrescar = vi.fn();
    const { unmount } = renderHook(() => useAutoRefresco(refrescar, { intervaloMs: 1000 }));
    vi.advanceTimersByTime(1000);
    expect(refrescar).toHaveBeenCalledTimes(1);
    unmount();
    vi.advanceTimersByTime(5000);
    expect(refrescar).toHaveBeenCalledTimes(1);
  });

  it("usa siempre el último callback sin reiniciar el intervalo", () => {
    const primero = vi.fn();
    const segundo = vi.fn();
    const { rerender } = renderHook(({ cb }) => useAutoRefresco(cb, { intervaloMs: 1000 }), {
      initialProps: { cb: primero },
    });
    vi.advanceTimersByTime(1000);
    expect(primero).toHaveBeenCalledTimes(1);
    rerender({ cb: segundo });
    vi.advanceTimersByTime(1000);
    expect(segundo).toHaveBeenCalledTimes(1);
    expect(primero).toHaveBeenCalledTimes(1); // no se volvió a llamar al viejo
  });
});
