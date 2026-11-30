import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowUpRightIcon,
  CalendarClockIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CompassIcon,
  EyeIcon,
  HistoryIcon,
  MessageCircleIcon,
  PlusIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { aErrorApi, mensajeDeError, type ErrorApi } from "@/shared/api/errores";
import { useAuth } from "@/shared/auth/AuthContext";
import { etiquetaTipoTramite, iconoTipoTramite, type EstadoTramite } from "@/features/tramites/etiquetas";
import { BadgeEstadoTramite } from "@/features/tramites/BadgesTramite";
import { textoHechoEnOvz } from "@/features/tramites/hechoEnOvz";
import { IconoTramite } from "@/features/tramites/IconoTramite";
import { TramiteReviewDialog } from "@/features/tramites/TramiteReviewDialog";
import { AltaTramiteDialog } from "@/features/tramites/AltaTramiteDialog";
import { listarTramites } from "@/features/tramites/api";
import type { Tramite } from "@/features/tramites/types";
import { useNovedades } from "@/features/novedades/useNovedades";
import type { ItemNovedad } from "@/features/novedades/novedades";
import { useMensajesWhatsapp, type MensajeInicio } from "./useMensajesWhatsapp";
import { abrirPrimerosPasos } from "@/features/onboarding/primerosPasos";
import { usePrimerosPasos } from "@/features/onboarding/PrimerosPasosContexto";
import { useAutoRefresco } from "@/shared/ui/useAutoRefresco";
import { fechaLargaMadrid, nombrePila, saludo } from "./saludo";

/**
 * Inicio = panel de mando del día, en estilo «glass», DISTINTO de Control. Control es el tablero de
 * columnas donde trabajas los trámites; el Inicio es la foto de un vistazo al entrar: el saludo, en
 * qué punto está el flujo del día, lo que necesita tu atención ahora, y los plazos/avisos. No es otro
 * tablero de tarjetas ni un muro de métricas de vanidad (ganaderos, total gestionado no ayudan al
 * trabajo del día); solo números accionables (por revisar, falta OVZ, hechos) y lo urgente.
 *
 * Estructura (referencias UI/UX de dashboards de operaciones, llevadas a la gestoría ganadera):
 *  1. Cabecera glass: saludo + fecha + frase de estado real + acciones.
 *  2. «Estado del día»: el flujo Por revisar → Aprobado·falta OVZ → Hecho en OVZ, como una tira única.
 *  3. Fila principal: «Lo que necesita tu atención» (feed de pendientes, se revisa aquí) + «Plazos y avisos».
 *  4. «Actividad reciente»: lo último cerrado en OVZ, con quién y cuándo (supervisión, no vanidad).
 */

/** Cuántos pendientes se previsualizan en el feed de atención (el contador real sale de totalElements). */
const TAMANIO_FEED = 5;
/** Cuántos «hechos en OVZ» recientes se muestran en «Actividad reciente». */
const TAMANIO_ACTIVIDAD = 5;

/** Panel plano de la app, mismo lenguaje que Control/Informes: borde fino + blanco, cuadrado (radio
 * 0, marca). Minimalismo (ref. dashboard limpio tipo Donezo): nada de glass, degradados ni sombras
 * en reposo; las superficies se separan por el borde fino sobre el fondo gris, y el color aparece
 * solo en el acento (una tarjeta y las acciones), nunca como relleno. */
const PANEL = "rounded-lg border border-border bg-card";

type DatosInicio = {
  porRevisar: number;
  muestra: Tramite[];
  faltaOvz: number;
  hechos: number;
  hechosMuestra: Tramite[];
};

type Carga =
  | { fase: "cargando" }
  | { fase: "error"; error: ErrorApi }
  | ({ fase: "ok" } & DatosInicio);

/**
 * Carga los conteos del «Estado del día». Cada tarjeta cuenta EXACTAMENTE el mismo grupo de estados que
 * su columna en Control (incoherencia #11): «Por revisar» = extracción + revisión; «Aprobado · falta
 * OVZ» = aprobado + en proceso + error OVZ; «Hecho en OVZ» = hecho + ejecutado. Así el número del Inicio
 * y el de Control siempre cuadran, también cuando el escalón 2 empiece a usar los estados OVZ. El feed y
 * la actividad siguen mostrando solo los accionables (revisión / hechos a mano).
 */
async function cargarInicio(): Promise<DatosInicio> {
  const [pendientes, aprobado, hecho, extraccion, enProceso, errorOvz, ejecutado] = await Promise.all([
    listarTramites(0, TAMANIO_FEED, "PENDIENTE_REVISION"),
    listarTramites(0, 1, "APROBADO"),
    listarTramites(0, TAMANIO_ACTIVIDAD, "HECHO_EN_OVZ"),
    listarTramites(0, 1, "PENDIENTE_EXTRACCION"),
    listarTramites(0, 1, "EN_PROCESO"),
    listarTramites(0, 1, "ERROR_OVZ"),
    listarTramites(0, 1, "EJECUTADO_OVZ"),
  ]);
  return {
    porRevisar: pendientes.totalElements + extraccion.totalElements,
    muestra: pendientes.content,
    faltaOvz: aprobado.totalElements + enProceso.totalElements + errorOvz.totalElements,
    hechos: hecho.totalElements + ejecutado.totalElements,
    hechosMuestra: hecho.content,
  };
}

export function DashboardPage() {
  const { usuario } = useAuth();
  const navigate = useNavigate();
  const onboarding = usePrimerosPasos();
  const novedades = useNovedades();
  const mensajes = useMensajesWhatsapp();
  const [carga, setCarga] = useState<Carga>({ fase: "cargando" });
  const [version, setVersion] = useState(0);
  const [altaAbierta, setAltaAbierta] = useState(false);
  const [tramiteSeleccionado, setTramiteSeleccionado] = useState<number | null>(null);

  const recargar = useCallback(() => {
    setCarga({ fase: "cargando" });
    setVersion((v) => v + 1);
    novedades.recargar();
    mensajes.recargar();
  }, [novedades, mensajes]);

  // Auto-refresco: la bandeja del día se mantiene al día sola (los WhatsApp de los ganaderos entran
  // sin que el gestor recargue). Silencioso: no parpadea «cargando» ni se vacía ante un fallo
  // puntual; un éxito posterior recupera el panel si estaba en error.
  const refrescarSilencioso = useCallback(() => {
    cargarInicio()
      .then((datos) => setCarga({ fase: "ok", ...datos }))
      .catch(() => {
        /* se conserva lo que ya se ve */
      });
    novedades.refrescar();
    mensajes.refrescar();
  }, [novedades, mensajes]);
  useAutoRefresco(refrescarSilencioso);

  useEffect(() => {
    let cancelado = false;
    setCarga({ fase: "cargando" });
    cargarInicio()
      .then((datos) => {
        if (cancelado) return;
        setCarga({ fase: "ok", ...datos });
      })
      .catch((err: unknown) => {
        if (cancelado) return;
        setCarga({ fase: "error", error: aErrorApi(err) });
      });
    return () => {
      cancelado = true;
    };
  }, [version]);

  const nombre = nombrePila(usuario?.nombre);
  const fecha = fechaLargaMadrid();

  const verEnControl = useCallback(
    (filtroEstado: EstadoTramite) => navigate("/tramites", { state: { filtroEstado } }),
    [navigate],
  );

  const irANovedad = useCallback(
    (item: ItemNovedad) => {
      if (item.tramiteId != null) setTramiteSeleccionado(item.tramiteId);
      else navigate(item.to);
    },
    [navigate],
  );

  const ok = carga.fase === "ok" ? carga : null;

  return (
    <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-5">
      <header
        className={cn(
          "flex flex-col gap-4 px-5 py-5 motion-safe:animate-[subir-inicio_0.5s_ease-out_both] sm:flex-row sm:items-center sm:justify-between sm:px-7 sm:py-6",
          PANEL,
        )}
      >
        <div className="min-w-0">
          {fecha && <p className="mb-1 text-[13px] font-medium text-muted-foreground">{fecha}</p>}
          <h1 className="text-[30px] leading-[1.1] font-bold tracking-[-0.02em] text-balance">
            {nombre ? `${saludo()}, ${nombre}` : saludo()}
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{fraseEstado(ok)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="ghost"
            className="h-10 gap-2 px-3 text-enlace"
            onClick={abrirPrimerosPasos}
          >
            <CompassIcon aria-hidden="true" className="size-4" />
            Primeros pasos
            {onboarding.activo && (
              <span className="tabular-nums text-muted-foreground">
                · {onboarding.hechos}/{onboarding.total}
              </span>
            )}
          </Button>
          <Button type="button" className="h-10 gap-2 px-3" onClick={() => setAltaAbierta(true)}>
            <PlusIcon aria-hidden="true" className="size-4" />
            Nuevo trámite
          </Button>
        </div>
      </header>

      <EstadoDelDia carga={carga} onReintentar={recargar} onIr={verEnControl} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <PanelAtencion carga={carga} onRevisar={setTramiteSeleccionado} onReintentar={recargar} onVerTodos={() => verEnControl("PENDIENTE_REVISION")} />
        <PanelPlazos novedades={novedades} onIr={irANovedad} />
      </div>

      <PanelMensajes mensajes={mensajes} onAbrir={setTramiteSeleccionado} onVerBandeja={() => navigate("/bandeja")} />

      <PanelActividad carga={carga} onAbrir={setTramiteSeleccionado} onVerTodos={() => verEnControl("HECHO_EN_OVZ")} />

      <TramiteReviewDialog
        tramiteId={tramiteSeleccionado}
        onClose={() => setTramiteSeleccionado(null)}
        onCambiado={recargar}
      />
      <AltaTramiteDialog
        open={altaAbierta}
        onOpenChange={setAltaAbierta}
        onCreado={(creado) => {
          setAltaAbierta(false);
          recargar();
          setTramiteSeleccionado(creado.id);
        }}
      />
    </div>
  );
}

/** Frase de estado del día, a partir de los conteos reales. Específica, nunca de relleno. */
function fraseEstado(ok: { porRevisar: number; faltaOvz: number } | null): string {
  if (!ok) return "Esto es lo que tienes entre manos hoy.";
  const { porRevisar, faltaOvz } = ok;
  if (porRevisar === 0 && faltaOvz === 0) return "Todo al día: no tienes trámites pendientes ahora mismo.";
  const trozos: string[] = [];
  if (porRevisar > 0) trozos.push(`${porRevisar} por revisar`);
  if (faltaOvz > 0) trozos.push(`${faltaOvz} por meter en OVZ`);
  return `Tienes ${trozos.join(" y ")}.`;
}

// ----------------------------------------------------------------- Estado del día (stat cards)

interface SegmentoDef {
  estado: EstadoTramite;
  label: string;
  /** Pie corto y accionable bajo el número (qué hacer con ellos). */
  pie: string;
  acento: boolean;
}

/** Ref. dashboard limpio (Donezo): una fila de tarjetas de métrica, la primera en el color de acento
 * y el resto en blanco. Números ACCIONABLES del día (no vanidad): por revisar, falta OVZ, hechos. */
const SEGMENTOS: readonly SegmentoDef[] = [
  { estado: "PENDIENTE_REVISION", label: "Por revisar", pie: "Esperan tu revisión", acento: true },
  { estado: "APROBADO", label: "Aprobado · falta OVZ", pie: "Mételos en OVZ.net", acento: false },
  { estado: "HECHO_EN_OVZ", label: "Hecho en OVZ", pie: "Ya están en OVZ.net", acento: false },
];

function EstadoDelDia({
  carga,
  onReintentar,
  onIr,
}: {
  carga: Carga;
  onReintentar: () => void;
  onIr: (estado: EstadoTramite) => void;
}) {
  const valor = (estado: EstadoTramite): number | null => {
    if (carga.fase !== "ok") return null;
    if (estado === "PENDIENTE_REVISION") return carga.porRevisar;
    if (estado === "APROBADO") return carga.faltaOvz;
    return carga.hechos;
  };
  if (carga.fase === "error") {
    return (
      <section
        aria-label="Estado del día"
        className={cn("flex flex-wrap items-center justify-between gap-3 px-5 py-4", PANEL)}
      >
        <p className="text-sm text-muted-foreground">{mensajeDeError(carga.error, "listar-tramites")}</p>
        <Button variant="outline" size="sm" onClick={onReintentar}>
          Reintentar
        </Button>
      </section>
    );
  }
  return (
    <section
      aria-label="Estado del día"
      className="grid grid-cols-1 gap-5 motion-safe:animate-[subir-inicio_0.5s_ease-out_both] [animation-delay:60ms] sm:grid-cols-3"
    >
      {SEGMENTOS.map((seg) => (
        <TarjetaEstado key={seg.estado} seg={seg} valor={valor(seg.estado)} onIr={() => onIr(seg.estado)} />
      ))}
    </section>
  );
}

function TarjetaEstado({
  seg,
  valor,
  onIr,
}: {
  seg: SegmentoDef;
  valor: number | null;
  onIr: () => void;
}) {
  const { acento } = seg;
  return (
    <button
      type="button"
      onClick={onIr}
      className={cn(
        "group flex flex-col gap-3 px-5 py-5 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring",
        acento
          ? "rounded-lg border border-primary bg-primary text-primary-foreground hover:bg-primary-hover"
          : "rounded-lg border border-border bg-card hover:bg-gris-100",
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className={cn("text-sm font-medium", acento ? "text-primary-foreground" : "text-muted-foreground")}>
          {seg.label}
        </span>
        <ArrowUpRightIcon
          aria-hidden="true"
          className={cn(
            "size-4 shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5",
            acento ? "text-primary-foreground/80" : "text-muted-foreground",
          )}
        />
      </span>
      <span className="text-[34px] leading-none font-bold tracking-[-0.02em] tabular-nums">
        {valor == null ? "…" : valor}
      </span>
      <span className={cn("text-[13px]", acento ? "text-primary-foreground/90" : "text-muted-foreground")}>
        {seg.pie}
      </span>
    </button>
  );
}

// --------------------------------------------------------------------- Lo que necesita tu atención

function PanelAtencion({
  carga,
  onRevisar,
  onReintentar,
  onVerTodos,
}: {
  carga: Carga;
  onRevisar: (id: number) => void;
  onReintentar: () => void;
  onVerTodos: () => void;
}) {
  const ok = carga.fase === "ok" ? carga : null;
  return (
    <section
      aria-labelledby="inicio-atencion"
      className={cn(
        "flex min-h-[18rem] flex-col motion-safe:animate-[subir-inicio_0.5s_ease-out_both] [animation-delay:120ms]",
        PANEL,
      )}
    >
      <div className="flex items-start gap-3 border-b border-border px-5 py-4">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
          <EyeIcon aria-hidden="true" className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="inicio-atencion" className="flex items-center gap-2 text-base font-bold">
            Lo que necesita tu atención
            {ok && (
              <span className="inline-grid min-w-6 place-items-center rounded-md bg-muted px-1.5 text-sm font-semibold tabular-nums">
                {ok.porRevisar}
              </span>
            )}
          </h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            Trámites por revisar. Pulsa uno para revisarlo aquí mismo.
          </p>
        </div>
      </div>

      <div className="min-h-0 flex-1">
        {carga.fase === "error" ? (
          <div className="p-5">
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle>No se ha podido cargar</AlertTitle>
              <AlertDescription>
                <p>{mensajeDeError(carga.error, "listar-tramites")}</p>
                <Button variant="outline" size="sm" onClick={onReintentar} className="mt-2">
                  Reintentar
                </Button>
              </AlertDescription>
            </Alert>
          </div>
        ) : carga.fase === "cargando" ? (
          <div className="flex flex-col" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-[68px] animate-pulse border-b border-border bg-foreground/[0.03] last:border-b-0"
              />
            ))}
          </div>
        ) : ok && ok.muestra.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            No hay nada por revisar ahora mismo. Cuando lleguen trámites por WhatsApp aparecerán aquí.
          </p>
        ) : (
          <ul className="flex flex-col">
            {ok?.muestra.map((tramite) => (
              <li
                key={tramite.id}
                className="border-b border-border last:border-b-0"
              >
                <FilaAtencion tramite={tramite} onRevisar={onRevisar} />
              </li>
            ))}
          </ul>
        )}
      </div>

      {ok && ok.porRevisar > 0 && (
        <div className="border-t border-border px-5 py-3">
          <button
            type="button"
            onClick={onVerTodos}
            className="text-[13px] font-medium text-enlace outline-none hover:underline focus-visible:underline focus-visible:ring-3 focus-visible:ring-ring"
          >
            {ok.porRevisar > ok.muestra.length
              ? `Ver los ${ok.porRevisar} en Control`
              : "Ver en Control"}
          </button>
        </div>
      )}
    </section>
  );
}

/** Fila del feed de atención: tipo con icono, ganadero (de quién es) y explotación. Abre la revisión. */
function FilaAtencion({ tramite, onRevisar }: { tramite: Tramite; onRevisar: (id: number) => void }) {
  const icono = iconoTipoTramite(tramite.tipoTramite);
  const ganadero = tramite.ganaderoNombre?.trim() || undefined;
  const rega = tramite.explotacionCodigoRega?.trim() || undefined;
  return (
    <button
      type="button"
      aria-label={`Revisar trámite #${tramite.id}`}
      onClick={() => onRevisar(tramite.id)}
      className="flex w-full items-center gap-3 px-5 py-3.5 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:bg-foreground/[0.03] focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-md bg-foreground/[0.05] text-muted-foreground">
        {icono ? <IconoTramite nombre={icono} className="size-[18px]" /> : <EyeIcon className="size-[18px]" aria-hidden="true" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-medium">
          {tramite.tipoTramite ? etiquetaTipoTramite(tramite.tipoTramite) : "Sin determinar"}
        </span>
        <span className="min-w-0 truncate text-sm text-muted-foreground">
          {ganadero ?? "Sin ganadero asignado"}
          {rega && (
            <>
              {" · "}
              <span className="tabular-nums">{rega}</span>
            </>
          )}
        </span>
      </span>
      <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

// ------------------------------------------------------------------------------ Plazos y avisos

function PanelPlazos({
  novedades,
  onIr,
}: {
  novedades: ReturnType<typeof useNovedades>;
  onIr: (item: ItemNovedad) => void;
}) {
  const { items, cargando, error } = novedades;
  return (
    <section
      aria-labelledby="inicio-plazos"
      className={cn(
        "flex min-h-[18rem] flex-col motion-safe:animate-[subir-inicio_0.5s_ease-out_both] [animation-delay:180ms]",
        PANEL,
      )}
    >
      <div className="flex items-start gap-3 border-b border-border px-5 py-4">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-warning-foreground/10 text-warning-foreground">
          <CalendarClockIcon aria-hidden="true" className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="inicio-plazos" className="flex items-center gap-2 text-base font-bold">
            Plazos y avisos
            {!cargando && !error && items.length > 0 && (
              <span className="inline-grid min-w-6 place-items-center rounded-md bg-muted px-1.5 text-sm font-semibold tabular-nums">
                {items.length}
              </span>
            )}
          </h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Plazos legales que vencen y trámites atascados.</p>
        </div>
      </div>

      <div className="min-h-0 flex-1">
        {cargando ? (
          <div className="flex flex-col" aria-hidden="true">
            {[0, 1].map((i) => (
              <div
                key={i}
                className="h-[64px] animate-pulse border-b border-border bg-foreground/[0.03] last:border-b-0"
              />
            ))}
          </div>
        ) : error ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            No se han podido cargar los avisos.
          </p>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
            <span className="grid size-10 place-items-center rounded-md bg-success/40 text-success-foreground">
              <CircleCheckIcon aria-hidden="true" className="size-5" />
            </span>
            <p className="text-sm text-muted-foreground">Estás al día. No hay plazos ni trámites atascados.</p>
          </div>
        ) : (
          <ul className="flex flex-col">
            {items.map((item) => (
              <li
                key={item.id}
                className="border-b border-border last:border-b-0"
              >
                <FilaPlazo item={item} onIr={() => onIr(item)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function FilaPlazo({ item, onIr }: { item: ItemNovedad; onIr: () => void }) {
  const critico = item.variante === "danger";
  return (
    <button
      type="button"
      onClick={onIr}
      className="flex w-full items-start gap-3 px-5 py-3.5 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:bg-foreground/[0.03] focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span
        className={cn(
          "mt-0.5 grid size-8 shrink-0 place-items-center",
          critico ? "bg-danger text-danger-foreground" : "bg-warning text-warning-foreground",
        )}
      >
        <TriangleAlertIcon aria-hidden="true" className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-medium">{item.titulo}</span>
        <span className="min-w-0 truncate text-sm text-muted-foreground">{item.detalle}</span>
      </span>
      <ChevronRightIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

// -------------------------------------------------------------------------- Actividad reciente

/** El pulso del día: lo último que el equipo ha cerrado en OVZ, con quién y cuándo. Da supervisión
 * al gestor (y aprovecha que el backend guarda quién hizo qué). No es métrica de vanidad: es trabajo
 * real, con nombre y hora. Cada fila reabre su revisión (en estado «hecho», solo lectura). */
function PanelActividad({
  carga,
  onAbrir,
  onVerTodos,
}: {
  carga: Carga;
  onAbrir: (id: number) => void;
  onVerTodos: () => void;
}) {
  const ok = carga.fase === "ok" ? carga : null;
  return (
    <section
      aria-labelledby="inicio-actividad"
      className={cn(
        "flex flex-col motion-safe:animate-[subir-inicio_0.5s_ease-out_both] [animation-delay:240ms]",
        PANEL,
      )}
    >
      <div className="flex items-start gap-3 border-b border-border px-5 py-4">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-success/50 text-success-foreground">
          <HistoryIcon aria-hidden="true" className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="inicio-actividad" className="flex items-center gap-2 text-base font-bold">
            Actividad reciente
            {ok && ok.hechos > 0 && (
              <span className="inline-grid min-w-6 place-items-center rounded-md bg-muted px-1.5 text-sm font-semibold tabular-nums">
                {ok.hechos}
              </span>
            )}
          </h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Lo último que tu equipo ha cerrado en OVZ.</p>
        </div>
      </div>

      <div className="min-h-0 flex-1">
        {carga.fase === "error" ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            No se ha podido cargar la actividad reciente.
          </p>
        ) : carga.fase === "cargando" ? (
          <div className="flex flex-col" aria-hidden="true">
            {[0, 1].map((i) => (
              <div
                key={i}
                className="h-[64px] animate-pulse border-b border-border bg-foreground/[0.03] last:border-b-0"
              />
            ))}
          </div>
        ) : ok && ok.hechosMuestra.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            Aún no hay actividad reciente. Lo que marques como hecho en OVZ aparecerá aquí.
          </p>
        ) : (
          <ul className="flex flex-col sm:grid sm:grid-cols-2">
            {ok?.hechosMuestra.map((tramite, i) => (
              <li
                key={tramite.id}
                className={cn(
                  "border-b border-border",
                  // En dos columnas, el borde derecho separa las parejas; la última fila sin borde abajo.
                  "sm:[&:nth-last-child(-n+2)]:border-b-0 sm:[&:nth-child(odd)]:border-r",
                  i === (ok?.hechosMuestra.length ?? 0) - 1 && "border-b-0",
                )}
              >
                <FilaActividad tramite={tramite} onAbrir={onAbrir} />
              </li>
            ))}
          </ul>
        )}
      </div>

      {ok && ok.hechos > ok.hechosMuestra.length && (
        <div className="border-t border-border px-5 py-3">
          <button
            type="button"
            onClick={onVerTodos}
            className="text-[13px] font-medium text-enlace outline-none hover:underline focus-visible:underline focus-visible:ring-3 focus-visible:ring-ring"
          >
            Ver todo en Control
          </button>
        </div>
      )}
    </section>
  );
}

function FilaActividad({ tramite, onAbrir }: { tramite: Tramite; onAbrir: (id: number) => void }) {
  const icono = iconoTipoTramite(tramite.tipoTramite);
  const ganadero = tramite.ganaderoNombre?.trim() || undefined;
  return (
    <button
      type="button"
      aria-label={`Ver trámite #${tramite.id}`}
      onClick={() => onAbrir(tramite.id)}
      className="flex w-full items-center gap-3 px-5 py-3.5 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:bg-foreground/[0.03] focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-md bg-success/40 text-success-foreground">
        {icono ? <IconoTramite nombre={icono} className="size-[18px]" /> : <CircleCheckIcon className="size-[18px]" aria-hidden="true" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-medium">
          {tramite.tipoTramite ? etiquetaTipoTramite(tramite.tipoTramite) : "Sin determinar"}
          {ganadero && <span className="font-normal text-muted-foreground"> · {ganadero}</span>}
        </span>
        <span className="min-w-0 truncate text-sm text-muted-foreground">{textoHechoEnOvz(tramite)}</span>
      </span>
      <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

// --------------------------------------------------------------------- Mensajes de WhatsApp

/** Widget grande: los últimos mensajes de WhatsApp de los ganaderos, con el texto real y en qué
 * trámite se convirtieron. Es LA magia del producto en la portada. Previa del Inicio; la
 * conversación completa está en Bandeja (enlace). Cada mensaje abre la revisión de su trámite. */
function PanelMensajes({
  mensajes,
  onAbrir,
  onVerBandeja,
}: {
  mensajes: ReturnType<typeof useMensajesWhatsapp>;
  onAbrir: (id: number) => void;
  onVerBandeja: () => void;
}) {
  const { items, hayAlguno, cargando, error } = mensajes;
  return (
    <section
      aria-labelledby="inicio-mensajes"
      className={cn(
        "flex flex-col motion-safe:animate-[subir-inicio_0.5s_ease-out_both] [animation-delay:200ms]",
        PANEL,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
            <MessageCircleIcon aria-hidden="true" className="size-[18px]" />
          </span>
          <div className="min-w-0">
            <h2 id="inicio-mensajes" className="text-base font-bold">
              Mensajes de WhatsApp
            </h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Lo que te escriben tus ganaderos, ya convertido en trámite.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onVerBandeja}
          className="text-[13px] font-medium text-enlace outline-none hover:underline focus-visible:underline focus-visible:ring-3 focus-visible:ring-ring"
        >
          Ver bandeja
        </button>
      </div>

      <div className="min-h-0 flex-1">
        {error ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            No se han podido cargar los mensajes.
          </p>
        ) : cargando ? (
          <div className="flex flex-col gap-4 px-5 py-5" aria-hidden="true">
            {[0, 1].map((i) => (
              <div key={i} className="h-16 animate-pulse bg-foreground/[0.03]" />
            ))}
          </div>
        ) : !hayAlguno ? (
          <div className="flex flex-col items-center gap-2 px-5 py-12 text-center">
            <span className="grid size-11 place-items-center rounded-md bg-primary/10 text-primary">
              <MessageCircleIcon aria-hidden="true" className="size-6" />
            </span>
            <p className="max-w-md text-sm text-muted-foreground">
              Aún no has recibido mensajes por WhatsApp. Cuando un ganadero escriba, su mensaje
              aparecerá aquí ya convertido en trámite.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-4 px-5 py-5">
            {items.map((m) => (
              <li key={m.tramiteId}>
                <BurbujaMensaje mensaje={m} onAbrir={() => onAbrir(m.tramiteId)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** Un mensaje entrante estilo chat: quién escribió, la burbuja con su texto, y en qué trámite se
 * convirtió (tipo + estado). Todo el bloque abre la revisión del trámite. */
function BurbujaMensaje({ mensaje, onAbrir }: { mensaje: MensajeInicio; onAbrir: () => void }) {
  const icono = iconoTipoTramite(mensaje.tipoTramite);
  return (
    <button
      type="button"
      aria-label={`Revisar trámite #${mensaje.tramiteId}`}
      onClick={onAbrir}
      className="group flex w-full items-start gap-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
        <MessageCircleIcon aria-hidden="true" className="size-[18px]" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-[13px] font-medium text-muted-foreground">
          {mensaje.quien ?? "Contacto de WhatsApp"}
        </span>
        {/* La burbuja del mensaje: fondo gris de la marca, cuadrada (radio 0). */}
        <span className="w-fit max-w-full border border-border bg-gris-100 px-3.5 py-2.5 text-sm text-foreground transition-colors group-hover:bg-gris-200">
          {mensaje.texto ? (
            <span className="line-clamp-2">{mensaje.texto}</span>
          ) : (
            <span className="text-muted-foreground italic">Mensaje sin texto (foto o audio).</span>
          )}
        </span>
        <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <ChevronRightIcon aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="inline-flex items-center gap-1.5">
            {icono && <IconoTramite nombre={icono} className="size-4 shrink-0" />}
            {mensaje.tipoTramite ? etiquetaTipoTramite(mensaje.tipoTramite) : "Por determinar"}
          </span>
          <BadgeEstadoTramite estado={mensaje.estado} motivoRechazo={mensaje.motivoRechazo} />
        </span>
      </span>
    </button>
  );
}
