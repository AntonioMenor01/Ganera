import { useEffect, useState } from "react";
import { CompassIcon, XIcon } from "lucide-react";
import { useAuth } from "@/shared/auth/AuthContext";
import { usePrimerosPasos } from "./PrimerosPasosContexto";

/** Clave (localStorage, POR USUARIO) para ocultar la píldora de forma permanente al pulsar «×». Antes
 * era de sesión (MEJ-06) y reaparecía cada vez; el usuario pidió que, si la descarta, no vuelva a
 * salir. Es solo la píldora flotante: el botón «Primeros pasos» del Inicio sigue abriendo la guía. */
function claveOculta(usuarioId: number | null): string {
  return `ganera.pill-continuar.oculta.${usuarioId ?? "anon"}`;
}

function leerOculta(usuarioId: number | null): boolean {
  try {
    return localStorage.getItem(claveOculta(usuarioId)) === "1";
  } catch {
    return false;
  }
}

/**
 * Acceso a la guía mientras el onboarding esté incompleto: una píldora flotante «Continuar
 * configuración · N/Total» que reabre la guía por donde iba. Muestra el MISMO contador que el Inicio y
 * la guía (MEJ-05). Se oculta cuando la guía está abierta, cuando el onboarding terminó, cuando ya no
 * está «activo» (configuración completa: OVZ + ganadero + inventario — así deja de salir al acabar los
 * pasos) o cuando el usuario la descarta con la «×» (ahora de forma permanente, por usuario).
 */
export function PillContinuar() {
  const { activo, abierta, terminada, hechos, total, abrir } = usePrimerosPasos();
  const { usuario } = useAuth();
  const usuarioId = usuario?.id ?? null;
  const [oculta, setOculta] = useState(() => leerOculta(usuarioId));

  // Al cambiar de usuario (o al montar con su id ya disponible), relee su preferencia.
  useEffect(() => setOculta(leerOculta(usuarioId)), [usuarioId]);

  if (!activo || abierta || terminada || oculta) return null;

  function descartar() {
    try {
      localStorage.setItem(claveOculta(usuarioId), "1");
    } catch {
      /* sin almacenamiento: al menos se oculta en memoria */
    }
    setOculta(true);
  }

  return (
    <div className="fixed right-4 bottom-4 z-40 flex items-stretch shadow-lg print:hidden">
      <button
        type="button"
        onClick={abrir}
        className="flex items-center gap-2 border border-primary bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground outline-none transition-colors hover:bg-primary-hover focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <CompassIcon aria-hidden="true" className="size-4" />
        Continuar configuración
        <span className="tabular-nums opacity-90">
          · {hechos}/{total}
        </span>
      </button>
      <button
        type="button"
        onClick={descartar}
        aria-label="Ocultar recordatorio"
        className="flex items-center border border-l-0 border-primary bg-primary px-2 text-primary-foreground outline-none transition-colors hover:bg-primary-hover focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <XIcon aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}
