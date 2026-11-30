import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { BellIcon, CircleAlertIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CLASE_ENLACE } from "@/shared/ui/enlace";
import { mensajeDeError } from "@/shared/api/errores";
import { useAutoRefresco } from "@/shared/ui/useAutoRefresco";
import type { VarianteBadge } from "@/features/tramites/etiquetas";
import { useNovedades } from "./useNovedades";
import { textoContador, type ItemNovedad } from "./novedades";

/** Punto de color de cada novedad según su severidad (mismos tokens que los badges del sistema). */
const COLOR_PUNTO: Record<VarianteBadge, string> = {
  danger: "bg-danger",
  warning: "bg-warning-foreground",
  success: "bg-success-foreground",
  outline: "bg-muted-foreground",
};

/** Ancho máximo del panel (22rem) y margen al borde de la ventana / a la campana. */
const ANCHO_PANEL_PX = 352;
const MARGEN_PX = 8;

/**
 * Campana de novedades: indicador siempre visible (desde cualquier pantalla) de los plazos y avisos
 * urgentes (idea #2). Badge con el número; al abrir, un panel con la lista, cada una enlazando a su
 * trámite o al calendario. Accesible: aria-expanded/haspopup, cierra con Esc o clic fuera, y al
 * abrir refresca para no quedarse obsoleta.
 *
 * El panel se pinta en un **portal** con `position: fixed` anclado a la campana: así se SUPERPONE
 * sobre todo y nunca lo recorta el `overflow`/stacking de la barra lateral (antes, con
 * `position: absolute` dentro de la barra, el panel salía cortado y «no se veía nada»).
 */
export function CampanaNovedades() {
  const { items, total, cargando, error, recargar, refrescar } = useNovedades();
  // La campana está siempre visible: el badge se mantiene al día solo (silencioso, sin vaciarse ante
  // un fallo puntual) para que un plazo que vence o una cola atascada no pasen desapercibidos.
  useAutoRefresco(refrescar);
  const [abierto, setAbierto] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const botonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const contador = textoContador(total);

  // Coloca el panel (fixed) justo bajo la campana, alineado a su borde derecho y sin salirse de la
  // ventana. Se recalcula al abrir y ante scroll/resize (en móvil la cabecera se desplaza al hacer
  // scroll). getBoundingClientRect ya da coordenadas de viewport, que es lo que usa `position: fixed`.
  useLayoutEffect(() => {
    if (!abierto) return;
    function colocar() {
      const b = botonRef.current?.getBoundingClientRect();
      if (!b) return;
      const ancho = Math.min(window.innerWidth - MARGEN_PX * 2, ANCHO_PANEL_PX);
      const left = Math.max(MARGEN_PX, Math.min(b.right - ancho, window.innerWidth - ancho - MARGEN_PX));
      setPos({ top: b.bottom + MARGEN_PX, left });
    }
    colocar();
    window.addEventListener("resize", colocar);
    window.addEventListener("scroll", colocar, true);
    return () => {
      window.removeEventListener("resize", colocar);
      window.removeEventListener("scroll", colocar, true);
    };
  }, [abierto]);

  useEffect(() => {
    if (!abierto) return;
    recargar();
    function fuera(e: MouseEvent) {
      const t = e.target as Node;
      if (botonRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setAbierto(false);
    }
    function esc(e: KeyboardEvent) {
      if (e.key === "Escape") setAbierto(false);
    }
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", esc);
    };
    // recargar es estable (useCallback); solo depende de abrir/cerrar.
  }, [abierto, recargar]);

  return (
    <>
      <button
        ref={botonRef}
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-haspopup="true"
        aria-expanded={abierto}
        aria-controls={panelId}
        aria-label={contador ? `Novedades (${total})` : "Novedades"}
        className="relative grid size-9 shrink-0 place-items-center rounded-md text-foreground outline-none transition-colors hover:bg-gris-200 aria-expanded:bg-gris-200 focus-visible:ring-3 focus-visible:ring-ring"
      >
        <BellIcon aria-hidden="true" className="size-[18px]" />
        {contador && (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-md bg-danger px-1 text-[10px] leading-4 font-bold text-danger-foreground tabular-nums"
          >
            {contador}
          </span>
        )}
      </button>

      {abierto &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            id={panelId}
            role="region"
            aria-label="Novedades"
            style={{ position: "fixed", top: pos.top, left: pos.left, width: `min(92vw, ${ANCHO_PANEL_PX}px)` }}
            className="z-50 flex max-h-[min(70vh,28rem)] flex-col overflow-hidden rounded-lg border border-border bg-card shadow-lg motion-safe:animate-[subir-inicio_0.14s_ease-out_both]"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <span className="text-sm font-bold">Novedades</span>
              {!cargando && !error && (
                <span className="text-[13px] text-muted-foreground tabular-nums">
                  {total === 0 ? "al día" : `${total} ${total === 1 ? "aviso" : "avisos"}`}
                </span>
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-auto">
              {cargando ? (
                <p className="px-4 py-6 text-sm text-muted-foreground">Cargando…</p>
              ) : error ? (
                <div className="px-4 py-5">
                  <p className="flex items-center gap-2 text-sm text-destructive">
                    <CircleAlertIcon className="size-4 shrink-0" />
                    {mensajeDeError(error, "listar-tramites")}
                  </p>
                  <button type="button" onClick={recargar} className={cn(CLASE_ENLACE, "mt-2 text-[13px] font-medium")}>
                    Reintentar
                  </button>
                </div>
              ) : items.length === 0 ? (
                <p className="px-4 py-6 text-sm text-muted-foreground">
                  Estás al día. No hay plazos ni trámites atascados ahora mismo.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {items.map((item) => (
                    <FilaNovedad key={item.id} item={item} onIr={() => setAbierto(false)} />
                  ))}
                </ul>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5">
              <Link
                to="/tramites"
                onClick={() => setAbierto(false)}
                className={cn(CLASE_ENLACE, "text-[13px] font-medium")}
              >
                Ver los trámites
              </Link>
              <Link
                to="/calendario"
                onClick={() => setAbierto(false)}
                className={cn(CLASE_ENLACE, "text-[13px] font-medium")}
              >
                Ver el calendario
              </Link>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function FilaNovedad({ item, onIr }: { item: ItemNovedad; onIr: () => void }) {
  return (
    <li>
      <Link
        to={item.to}
        state={item.tramiteId != null ? { abrirTramiteId: item.tramiteId } : undefined}
        onClick={onIr}
        className="flex gap-2.5 px-4 py-3 outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span aria-hidden="true" className={cn("mt-1.5 size-2 shrink-0 rounded-full", COLOR_PUNTO[item.variante])} />
        <span className="flex min-w-0 flex-col">
          <span className="text-sm font-medium">{item.titulo}</span>
          <span className="text-[13px] text-muted-foreground">{item.detalle}</span>
        </span>
      </Link>
    </li>
  );
}
