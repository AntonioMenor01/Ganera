import { useEffect, useRef } from "react";

/** Cada cuánto se refresca por defecto (30 s): suficiente para una bandeja viva sin martillear la API. */
export const INTERVALO_AUTO_REFRESCO_MS = 30_000;

/**
 * Llama a `alRefrescar` cada `intervaloMs` mientras la pestaña está visible, y una vez más justo al
 * volver a ella (evento `visibilitychange`). Mientras la pestaña está oculta no dispara nada: ni
 * gasta peticiones ni refresca algo que el gestor no está mirando; al volver, trae lo último.
 *
 * El callback debe ser un refresco SILENCIOSO (sin parpadeo de «cargando» y sin borrar lo que ya se
 * ve ante un fallo puntual): este hook no sabe de estados de carga, solo decide CUÁNDO refrescar.
 *
 * En los tests no se activa en la práctica: el intervalo por defecto nunca vence dentro de un test y
 * no se emiten eventos de visibilidad. Se puede desactivar del todo con `activo: false`, o acelerar
 * con `intervaloMs` para probarlo con temporizadores falsos.
 */
export function useAutoRefresco(
  alRefrescar: () => void,
  opciones?: { intervaloMs?: number; activo?: boolean },
): void {
  const intervaloMs = opciones?.intervaloMs ?? INTERVALO_AUTO_REFRESCO_MS;
  const activo = opciones?.activo ?? true;

  // El callback se guarda en una ref para que recrearlo en cada render no reinicie el intervalo.
  const callbackRef = useRef(alRefrescar);
  useEffect(() => {
    callbackRef.current = alRefrescar;
  });

  useEffect(() => {
    if (!activo) return;
    const visible = () =>
      typeof document === "undefined" || document.visibilityState === "visible";
    const id = window.setInterval(() => {
      if (visible()) callbackRef.current();
    }, intervaloMs);
    const alVolverAVerla = () => {
      if (document.visibilityState === "visible") callbackRef.current();
    };
    document.addEventListener("visibilitychange", alVolverAVerla);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", alVolverAVerla);
    };
  }, [intervaloMs, activo]);
}
