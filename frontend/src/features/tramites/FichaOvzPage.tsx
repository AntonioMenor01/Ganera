import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { Link, useParams } from "react-router-dom";
import { CheckIcon, ChevronDown, CircleAlertIcon, CircleCheckIcon, EyeIcon, InfoIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  TEXTO_TRAMITE_NO_ENCONTRADO,
  aErrorApi,
  esCancelacion,
  mensajeDeError,
  type ErrorApi,
} from "@/shared/api/errores";
import { LogoGanera } from "@/shared/brand/LogoGanera";
import { BotonCopiar } from "@/shared/ui/BotonCopiar";
import { CLASE_ENLACE } from "@/shared/ui/enlace";
import { BadgeEstadoTramite } from "./BadgesTramite";
import { obtenerPreferenciasOvz, type PreferenciaOvz } from "@/features/configuracion/preferenciasOvzApi";
import { desmarcarHechoEnOvz, marcarHechoEnOvz, obtenerDetalleTramite } from "./api";
import { TEXTO_FICHA_DESCARTADO, TITULO_FICHA_DESCARTADO } from "./descarte";
import { esDescartado } from "./etiquetas";
import { estadoPresentacionOvz } from "./presentacionOvz";
import {
  PISTA_EXPLOTACION,
  construirFichaOvz,
  modoFicha,
  type BloqueFicha,
  type CampoFicha,
  type FichaOvz,
  type ModoFicha,
} from "./fichaOvz";
import {
  PISTA_MARCAR_HECHO_EN_OVZ,
  PREGUNTA_QUITAR_MARCA,
  TEXTO_BOTON_MARCANDO,
  TEXTO_BOTON_MARCAR,
  TEXTO_BOTON_QUITANDO_MARCA,
  TEXTO_BOTON_QUITAR_MARCA,
  TEXTO_CONFIRMAR_QUITAR_MARCA,
  textoHechoEnOvz,
} from "./hechoEnOvz";
import type { Tramite, TramiteDetalle } from "./types";

/**
 * Ficha para OVZ (plan de la ficha OVZ, T5; shape aprobado por Antonio el 2026-10-07). Ventana
 * auxiliar que el gestor pone al lado de OVZ: los datos del trámite en el orden del formulario de
 * OVZ, con Copiar en cada campo. Ganera no envía nada a OVZ (3c no existe): solo prepara lo que el
 * gestor pega. Sin la barra de navegación de la app (va fuera de `AppLayout`, dentro de
 * `RequireAuth`). El orden, las etiquetas y las pistas salen de `fichaOvz.ts`; el estado decide si se
 * puede copiar (`modoFicha`, D4): `APROBADO` y `HECHO_EN_OVZ`.
 *
 * Hecho en OVZ (2026-10-07): en `APROBADO`, al final, «Marcar como hecho en OVZ» (sin confirmación)
 * deja constancia de que el gestor ya lo metió él; en `HECHO_EN_OVZ` la ficha se queda en consulta con
 * la franja de quién y cuándo, y «Quitar la marca» (con confirmación en línea). Una petición a la vez;
 * un 409 recarga el detalle y enseña el `motivo`.
 */

type AccionHecho = "marcar" | "desmarcar";

/** Error de la última acción de marcar/quitar la marca, para enseñarlo junto a la acción. */
interface AvisoAccion {
  accion: AccionHecho;
  mensaje: string;
}

const TITULO_AVISO: Record<AccionHecho, string> = {
  marcar: "No se ha podido marcar el trámite",
  desmarcar: "No se ha podido quitar la marca",
};

/** Anuncio educado del resultado (sin «OVZ»: la franja y el badge ya lo dicen). */
const TEXTO_EXITO: Record<AccionHecho, string> = {
  marcar: "Marca guardada.",
  desmarcar: "Marca quitada.",
};

/** Estado al que lleva cada acción: si una recarga tras red/5xx ya lo muestra, se aplicó. */
const ESTADO_TRAS: Record<AccionHecho, string> = {
  marcar: "HECHO_EN_OVZ",
  desmarcar: "APROBADO",
};

/** A dónde va el foco tras una acción (I1 de la revisión): nunca se queda en el `body`. `n` hace que
 * dos peticiones seguidas al mismo destino sean distintas; quien la atiende la borra. */
type DestinoFoco = "franja" | "marcar" | "aviso";
interface PeticionFoco {
  destino: DestinoFoco;
  n: number;
}

/** La respuesta de marcar/desmarcar es la del listado (`TramiteResponse`): se aplica sobre el detalle
 * (el titular y el mensaje no cambian), sin otra petición. */
function fusionar(detalle: TramiteDetalle, tramite: Tramite): TramiteDetalle {
  return {
    ...detalle,
    estado: tramite.estado,
    version: tramite.version,
    tipoTramite: tramite.tipoTramite,
    explotacionId: tramite.explotacionId,
    explotacionCodigoRega: tramite.explotacionCodigoRega ?? null,
    explotacionNombre: tramite.explotacionNombre ?? null,
    motivoError: tramite.motivoError,
    crotales: tramite.crotales,
    hechoEnOvzEn: tramite.hechoEnOvzEn ?? null,
    hechoEnOvzPorNombre: tramite.hechoEnOvzPorNombre ?? null,
  };
}

type Vista =
  | { estado: "cargando" }
  | { estado: "error"; error: ErrorApi }
  | { estado: "no-encontrado" }
  | { estado: "listo"; detalle: TramiteDetalle };

/** Resultado de una carga atado al id que se pidió (mismo patrón que la ficha del Ganadero). */
type Carga = Vista & { id: number };

/** Solo un entero positivo es un id: lo demás es "no encontrado" sin preguntar al backend. */
function idDeRuta(valor: string | undefined): number | null {
  if (!valor || !/^[1-9]\d*$/.test(valor)) return null;
  const id = Number(valor);
  return Number.isSafeInteger(id) ? id : null;
}

export function FichaOvzPage() {
  const { id: idParam } = useParams();
  const id = idDeRuta(idParam);
  const [carga, setCarga] = useState<Carga | null>(null);
  const [preferencias, setPreferencias] = useState<PreferenciaOvz | null>(null);
  const [intento, setIntento] = useState(0);
  const reintentar = useCallback(() => setIntento((n) => n + 1), []);
  const [enviando, setEnviando] = useState<AccionHecho | null>(null);
  const [avisoAccion, setAvisoAccion] = useState<AvisoAccion | null>(null);
  const [anuncio, setAnuncio] = useState("");
  const [foco, setFoco] = useState<PeticionFoco | null>(null);
  const pedirFoco = useCallback(
    (destino: DestinoFoco) => setFoco((actual) => ({ destino, n: (actual?.n ?? 0) + 1 })),
    [],
  );
  /** Envío único síncrono: el estado de React llega un render tarde para dos clics seguidos. */
  const enviandoRef = useRef(false);
  /** Id que se está viendo: una respuesta que llega tras cambiar de ficha o desmontar no escribe. */
  const idActualRef = useRef<number | null>(id);
  useEffect(() => {
    idActualRef.current = id;
    return () => {
      idActualRef.current = null;
    };
  }, [id]);

  // D3: la ventana se abrió con opener para heredar la sesión; aquí se corta el vínculo.
  useEffect(() => {
    try {
      window.opener = null;
    } catch {
      // Algún navegador no deja asignarlo: no pasa nada, la página es de nuestro mismo origen.
    }
  }, []);

  // Con varias ventanas abiertas (OVZ, la cola, la ficha), el título dice cuál es.
  useEffect(() => {
    if (id === null) return;
    const anterior = document.title;
    document.title = `Ficha OVZ · #${id}`;
    return () => {
      document.title = anterior;
    };
  }, [id]);

  useEffect(() => {
    if (id === null) return;
    const controlador = new AbortController();
    setCarga({ id, estado: "cargando" });
    setAvisoAccion(null);
    setAnuncio("");
    // N7: una petición de foco que quedó sin atender (p. ej. 409 cuya recarga falló) no sobrevive.
    setFoco(null);
    obtenerDetalleTramite(id, controlador.signal)
      .then((detalle) => setCarga({ id, estado: "listo", detalle }))
      .catch((err: unknown) => {
        if (esCancelacion(err)) return;
        const error = aErrorApi(err);
        // 404: de otra gestoría o inexistente, indistinguibles a propósito.
        setCarga(error.tipo === "no-encontrado" ? { id, estado: "no-encontrado" } : { id, estado: "error", error });
      });
    void obtenerPreferenciasOvz()
      .then((prefs) => {
        if (idActualRef.current === id) setPreferencias(prefs);
      })
      .catch(() => {
        if (idActualRef.current === id) setPreferencias(null);
      });
    return () => controlador.abort();
  }, [id, intento]);

  const vista: Vista =
    id === null ? { estado: "no-encontrado" } : carga && carga.id === id ? carga : { estado: "cargando" };

  /** Tras un 409: el detalle actual (el que se veía está desfasado). Si falla, no queda a la vista. */
  async function recargar(idTramite: number): Promise<void> {
    try {
      const detalle = await obtenerDetalleTramite(idTramite);
      if (idActualRef.current === idTramite) setCarga({ id: idTramite, estado: "listo", detalle });
    } catch (err) {
      if (idActualRef.current !== idTramite || esCancelacion(err)) return;
      const error = aErrorApi(err);
      setCarga(
        error.tipo === "no-encontrado"
          ? { id: idTramite, estado: "no-encontrado" }
          : { id: idTramite, estado: "error", error },
      );
    }
  }

  /** Detalle tras una respuesta incierta (red/5xx): el detalle, "no-encontrado", o null si tampoco se
   * pudo leer (entonces se conserva el que se ve, con el error y el botón). */
  async function leerTrasIncierto(idTramite: number): Promise<TramiteDetalle | "no-encontrado" | null> {
    try {
      return await obtenerDetalleTramite(idTramite);
    } catch (err) {
      return aErrorApi(err).tipo === "no-encontrado" ? "no-encontrado" : null;
    }
  }

  function exito(accion: AccionHecho) {
    setAnuncio(TEXTO_EXITO[accion]);
    pedirFoco(accion === "marcar" ? "franja" : "marcar");
  }

  async function ejecutarAccion(accion: AccionHecho, detalle: TramiteDetalle): Promise<void> {
    if (enviandoRef.current) return;
    enviandoRef.current = true;
    setEnviando(accion);
    setAvisoAccion(null);
    setAnuncio("");
    const idTramite = detalle.id;
    try {
      const tramite =
        accion === "marcar"
          ? await marcarHechoEnOvz(idTramite, detalle.version)
          : await desmarcarHechoEnOvz(idTramite, detalle.version);
      if (idActualRef.current !== idTramite) return;
      setCarga((actual) =>
        actual && actual.id === idTramite && actual.estado === "listo"
          ? { ...actual, detalle: fusionar(actual.detalle, tramite) }
          : actual,
      );
      exito(accion);
    } catch (err) {
      if (idActualRef.current !== idTramite) return;
      const error = aErrorApi(err);
      if (error.tipo === "no-encontrado") {
        setCarga({ id: idTramite, estado: "no-encontrado" });
        return;
      }
      const aviso: AvisoAccion = {
        accion,
        mensaje: mensajeDeError(error, accion === "marcar" ? "marcar-hecho-ovz" : "desmarcar-hecho-ovz"),
      };
      if (error.tipo === "conflicto") {
        // 409: el trámite cambió (otra ventana, otra persona): se enseña tal como está, sin reintentar.
        setAvisoAccion(aviso);
        await recargar(idTramite);
        pedirFoco("aviso");
        return;
      }
      if (error.tipo === "red" || error.tipo === "servidor") {
        // M2: puede que el servidor sí lo aplicara. Se lee el detalle, como hace el modal.
        const leido = await leerTrasIncierto(idTramite);
        if (idActualRef.current !== idTramite) return;
        if (leido === "no-encontrado") {
          setCarga({ id: idTramite, estado: "no-encontrado" });
          return;
        }
        if (leido) {
          setCarga({ id: idTramite, estado: "listo", detalle: leido });
          if (leido.estado === ESTADO_TRAS[accion]) {
            exito(accion);
            return;
          }
        }
      }
      setAvisoAccion(aviso);
      pedirFoco("aviso");
    } finally {
      enviandoRef.current = false;
      setEnviando(null);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-10 border-b-2 border-divisor bg-sidebar px-4 py-2.5 text-sidebar-foreground">
        <div className="mx-auto flex w-full max-w-xl items-center gap-2">
          <LogoGanera decorativo className="size-5 text-marca" />
          <span className="text-sm font-bold text-foreground">Ficha para OVZ</span>
          {id !== null && (
            <span className="ml-auto flex items-center gap-2">
              <span className="text-sm text-muted-foreground tabular-nums">{`#${id}`}</span>
              {vista.estado === "listo" && <BadgeEstadoTramite estado={vista.detalle.estado} motivoRechazo={vista.detalle.motivoRechazo} />}
            </span>
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-xl flex-col gap-5 px-4 py-5">
        {vista.estado === "cargando" && <FichaCargando />}

        {vista.estado === "no-encontrado" && (
          <SinFicha titulo="Trámite no encontrado" texto={TEXTO_TRAMITE_NO_ENCONTRADO} />
        )}

        {vista.estado === "error" && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>No se ha podido cargar la ficha</AlertTitle>
            <AlertDescription>
              <p>{mensajeDeError(vista.error, "detalle-tramite")}</p>
              <Button variant="outline" size="sm" onClick={reintentar} className="mt-2">
                Reintentar
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {/* I1: el resultado de marcar o quitar la marca se anuncia aquí (siempre montada, educada). */}
        <p role="status" data-anuncio-hecho-en-ovz className="sr-only">
          {anuncio}
        </p>

        {vista.estado === "listo" && (
          <Contenido
            detalle={vista.detalle}
            preferencias={preferencias}
            accion={{
              enviando,
              aviso: avisoAccion,
              foco,
              onFocoAtendido: () => setFoco(null),
              onMarcar: () => void ejecutarAccion("marcar", vista.detalle),
              onQuitarMarca: () => void ejecutarAccion("desmarcar", vista.detalle),
            }}
          />
        )}
      </main>
    </div>
  );
}

function FichaCargando() {
  return (
    <div role="status" className="flex flex-col gap-5">
      <span className="sr-only">Cargando la ficha…</span>
      <div aria-hidden="true" className="flex flex-col gap-2">
        <div className="h-6 w-48 max-w-full bg-muted motion-safe:animate-pulse" />
        <div className="h-4 w-64 max-w-full bg-muted motion-safe:animate-pulse" />
      </div>
      <div aria-hidden="true" className="h-48 rounded-lg border border-border bg-card" />
    </div>
  );
}

/** Estados sin ficha: título, una frase y la vuelta a la cola (patrón "Not found" de DESIGN.md). */
function SinFicha({ titulo, texto, neutro = false }: { titulo: string; texto: string; neutro?: boolean }) {
  return (
    <div className={cn("flex flex-col gap-1", neutro && "bg-neutral px-4 py-3 text-neutral-foreground")}>
      <h1 className="text-xl font-bold">{titulo}</h1>
      <p className={cn("text-sm", neutro ? "text-neutral-foreground" : "text-muted-foreground")}>{texto}</p>
      <Link to="/tramites" className={cn("mt-2 w-fit", CLASE_ENLACE)}>
        Volver a trámites
      </Link>
    </div>
  );
}

/** Lo que la ficha necesita para marcar o quitar la marca (el estado vive en la página). */
interface PropsAccionHecho {
  enviando: AccionHecho | null;
  aviso: AvisoAccion | null;
  /** Último destino de foco pedido por la página; cada pieza enfoca el suyo cuando le toca. */
  foco: PeticionFoco | null;
  /** Una petición de foco atendida se olvida: un remontaje posterior no vuelve a robar el foco. */
  onFocoAtendido: () => void;
  onMarcar: () => void;
  onQuitarMarca: () => void;
}

function Contenido({
  detalle,
  preferencias,
  accion,
}: {
  detalle: TramiteDetalle;
  preferencias: PreferenciaOvz | null;
  accion: PropsAccionHecho;
}) {
  const modo = modoFicha(detalle.estado);
  if (modo === "rechazado") {
    if (esDescartado(detalle)) {
      return <SinFicha titulo={TITULO_FICHA_DESCARTADO} texto={TEXTO_FICHA_DESCARTADO} neutro />;
    }
    return <SinFicha titulo="Trámite rechazado" texto="Un trámite rechazado no se pasa a OVZ." />;
  }
  if (modo === "extraccion") {
    return (
      <SinFicha
        titulo="Extracción en curso"
        texto="Ganera aún está leyendo el mensaje. Cuando acabe, revisa y aprueba el trámite para tener su ficha."
      />
    );
  }
  if (modo === "no-disponible") {
    return <SinFicha titulo="Ficha no disponible" texto="Ganera no prepara la ficha de un trámite en este estado." />;
  }
  // Escalón 2 (T5, D10): una baja APROBADA pero en cola de presentación automática NO se copia a mano
  // (la va a presentar Ganera; decirle al gestor que la copie y que «Ganera no envía nada» sería
  // deshonesto). Los demás estados automáticos (EN_PROCESO/EJECUTADO_OVZ/ERROR_OVZ) ya son «no-disponible».
  if (estadoPresentacionOvz(detalle)?.clase === "en-cola") {
    return (
      <SinFicha
        titulo="Se presentará en OVZ automáticamente"
        texto="Esta baja está en cola: la presentará Ganera en OVZ con las credenciales del ganadero. No hay que copiarla a mano."
        neutro
      />
    );
  }

  const resultado = construirFichaOvz(detalle, preferencias);
  switch (resultado.tipo) {
    case "sin-tipo":
      return (
        <SinFicha
          titulo="Falta el tipo de trámite"
          texto="Asígnalo en la revisión del trámite para ver su ficha."
        />
      );
    case "tipo-desconocido":
      return (
        <SinFicha
          titulo="Ficha no disponible"
          texto={`Ganera aún no tiene ficha para este tipo de trámite (${resultado.valor}).`}
        />
      );
    case "sin-preparar":
      return (
        <SinFicha
          titulo={resultado.formulario}
          texto="Ganera aún no prepara esta ficha (las líneas de categoría, raza y cantidad). Rellénala directamente en OVZ."
        />
      );
    case "ficha":
      return (
        <Ficha ficha={resultado.ficha} modo={modo} detalle={detalle} accion={accion} />
      );
  }
}

function Ficha({
  ficha,
  modo,
  detalle,
  accion,
}: {
  ficha: FichaOvz;
  modo: ModoFicha;
  detalle: TramiteDetalle;
  accion: PropsAccionHecho;
}) {
  // `hecho` es la misma ficha en consulta: se sigue pudiendo copiar (para comprobar lo que hay en OVZ).
  const copiable = modo === "copiable" || modo === "hecho";
  const mensaje = detalle.mensajeOriginal;
  // Filas ya copiadas en esta ventana (solo en memoria: ni se guarda ni cambia el trámite).
  const [copiados, setCopiados] = useState<ReadonlySet<string>>(() => new Set());
  const marcarCopiado = useCallback((id: string) => {
    setCopiados((actual) => (actual.has(id) ? actual : new Set(actual).add(id)));
  }, []);

  const tieneCuenta = ficha.explotacion.valor !== null;
  const entrar: CampoFicha[] = [
    campoPagina("cuenta-nombre", "Titular", ficha.cuenta.nombre, tieneCuenta ? "Sin nombre en Ganera" : PISTA_EXPLOTACION),
    campoPagina("cuenta-nif", "NIF del titular", ficha.cuenta.nif, tieneCuenta ? "Sin NIF en Ganera" : PISTA_EXPLOTACION),
    ficha.explotacion,
  ];

  return (
    <>
      {!copiable && (
        <p className="flex items-start gap-2 bg-neutral px-3 py-2 text-sm text-neutral-foreground">
          <EyeIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>Vista previa: aprueba el trámite antes de pasarlo a OVZ.</span>
        </p>
      )}

      {modo === "hecho" && <FranjaHecho detalle={detalle} accion={accion} />}

      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">{ficha.formulario}</h1>
        <p className="text-sm text-muted-foreground">
          En OVZ: <span className="text-foreground">{ficha.rutaOvz}</span>
        </p>
        <p className="text-sm text-muted-foreground">Para copiar en OVZ. Ganera no envía nada.</p>
        {ficha.avisos.length > 0 && (
          <ul aria-label="Avisos" className="mt-2 flex flex-col gap-1 text-sm text-muted-foreground">
            {ficha.avisos.map((aviso) => (
              <li key={aviso} className="flex items-start gap-2">
                <InfoIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>{aviso}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {mensaje && <Mensaje texto={mensaje} />}

      <div className="flex flex-col gap-4">
        <Seccion
          bloque={{ id: "entrar", titulo: "Entrar en OVZ", campos: entrar }}
          copiable={copiable}
          copiables={new Set(["cuenta-nif", ficha.explotacion.id])}
          copiados={copiados}
          onCopiado={marcarCopiado}
        />
        {ficha.bloques.map((bloque) => (
          <Seccion
            key={bloque.id}
            bloque={bloque}
            copiable={copiable}
            copiados={copiados}
            onCopiado={marcarCopiado}
          />
        ))}
      </div>

      {modo === "copiable" && <BloqueMarcar accion={accion} />}
    </>
  );
}

/** Error de marcar o quitar la marca, junto a la acción. Desaparece con la siguiente acción. */
/** Enfoca `ref` cuando la página pide `destino` (una vez por petición). */
function useFocoPedido(
  accion: Pick<PropsAccionHecho, "foco" | "onFocoAtendido">,
  destino: DestinoFoco,
  ref: RefObject<HTMLElement | null>,
) {
  const { foco, onFocoAtendido } = accion;
  useEffect(() => {
    if (!foco || foco.destino !== destino || !ref.current) return;
    ref.current.focus();
    onFocoAtendido();
  });
}

function AvisoAccionHecho({ accion }: { accion: PropsAccionHecho }) {
  const { aviso } = accion;
  const ref = useRef<HTMLDivElement | null>(null);
  useFocoPedido(accion, "aviso", ref);
  if (!aviso) return null;
  return (
    <Alert ref={ref} tabIndex={-1} variant="destructive" className="outline-none focus-visible:ring-3 focus-visible:ring-ring">
      <CircleAlertIcon />
      <AlertTitle>{TITULO_AVISO[aviso.accion]}</AlertTitle>
      <AlertDescription>{aviso.mensaje}</AlertDescription>
    </Alert>
  );
}

/** APROBADO: al final del formulario, para cuando el gestor ya lo ha metido en OVZ. Sin confirmación
 * (D2): marcar no cambia nada fuera de Ganera y se puede deshacer. */
function BloqueMarcar({ accion }: { accion: PropsAccionHecho }) {
  const idPista = useId();
  const marcarRef = useRef<HTMLButtonElement | null>(null);
  useFocoPedido(accion, "marcar", marcarRef);
  return (
    <div className="flex flex-col gap-3 border-t-2 border-divisor pt-4">
      <AvisoAccionHecho accion={accion} />
      <div className="flex flex-col items-start gap-1.5">
        <Button ref={marcarRef} onClick={accion.onMarcar} disabled={accion.enviando !== null} aria-describedby={idPista}>
          {accion.enviando === "marcar" ? TEXTO_BOTON_MARCANDO : TEXTO_BOTON_MARCAR}
        </Button>
        <p id={idPista} className="text-sm text-muted-foreground">
          {PISTA_MARCAR_HECHO_EN_OVZ}
        </p>
      </div>
    </div>
  );
}

/** HECHO_EN_OVZ: quién y cuándo, arriba, para que nadie lo meta dos veces. El par de éxito, nunca rojo.
 * «Quitar la marca» se confirma en línea (mismo patrón que Rechazar en el modal). */
function FranjaHecho({ detalle, accion }: { detalle: TramiteDetalle; accion: PropsAccionHecho }) {
  const [confirmando, setConfirmando] = useState(false);
  const idPregunta = useId();
  const quitarRef = useRef<HTMLButtonElement | null>(null);
  const cancelarRef = useRef<HTMLButtonElement | null>(null);
  const franjaRef = useRef<HTMLDivElement | null>(null);
  /** Tras cerrar la confirmación: a «Quitar la marca» (Cancelar/Esc) o a la franja («Sí»: el grupo
   * desaparece y el botón está desactivado mientras se envía; el foco no puede caer al `body`). */
  const focoAlCerrar = useRef<"boton" | "franja" | null>(null);
  useFocoPedido(accion, "franja", franjaRef);

  useEffect(() => {
    if (confirmando) {
      cancelarRef.current?.focus();
      return;
    }
    const destino = focoAlCerrar.current;
    focoAlCerrar.current = null;
    if (destino === "boton") quitarRef.current?.focus();
    if (destino === "franja") franjaRef.current?.focus();
  }, [confirmando]);

  function cancelar() {
    focoAlCerrar.current = "boton";
    setConfirmando(false);
  }

  function alPulsarTecla(evento: KeyboardEvent<HTMLDivElement>) {
    if (evento.key === "Escape") {
      evento.preventDefault();
      cancelar();
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        ref={franjaRef}
        tabIndex={-1}
        data-franja-hecho-en-ovz
        className="flex flex-wrap items-center gap-x-3 gap-y-2 bg-success px-3 py-2 text-sm text-success-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 flex-1 basis-56 items-start gap-2">
          <CircleCheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="font-medium">{textoHechoEnOvz(detalle)}</span>
        </span>
        {!confirmando && (
          <Button
            ref={quitarRef}
            variant="outline"
            size="sm"
            onClick={() => setConfirmando(true)}
            disabled={accion.enviando !== null}
          >
            {accion.enviando === "desmarcar" ? TEXTO_BOTON_QUITANDO_MARCA : TEXTO_BOTON_QUITAR_MARCA}
          </Button>
        )}
      </div>
      {confirmando && (
        <div
          role="group"
          aria-labelledby={idPregunta}
          onKeyDown={alPulsarTecla}
          className="flex flex-wrap items-center gap-2 bg-neutral px-3 py-2 text-neutral-foreground"
        >
          <p id={idPregunta} className="mr-auto text-sm font-medium">
            {PREGUNTA_QUITAR_MARCA}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button ref={cancelarRef} variant="outline" size="sm" onClick={cancelar}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                focoAlCerrar.current = "franja";
                setConfirmando(false);
                accion.onQuitarMarca();
              }}
            >
              {TEXTO_CONFIRMAR_QUITAR_MARCA}
            </Button>
          </div>
        </div>
      )}
      <AvisoAccionHecho accion={accion} />
    </div>
  );
}

/** Campos de la página que no son del formulario de OVZ (la cuenta con la que entrar). */
function campoPagina(id: string, etiqueta: string, valor: string | null, pista: string): CampoFicha {
  const limpio = valor?.trim() ? valor.trim() : null;
  return { id, etiqueta, obligatorio: false, valor: limpio, pista: limpio === null ? pista : null, escrito: null };
}

function Mensaje({ texto }: { texto: string }) {
  const [abierto, setAbierto] = useState(true);
  const idPanel = useId();
  return (
    <div className="flex flex-col gap-1">
      <Button
        variant="ghost"
        size="sm"
        className="-mx-2.5 w-fit"
        aria-expanded={abierto}
        aria-controls={idPanel}
        onClick={() => setAbierto((a) => !a)}
      >
        Mensaje de WhatsApp
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-4 transition-transform duration-200 motion-reduce:transition-none",
            abierto && "rotate-180",
          )}
        />
      </Button>
      <div id={idPanel} hidden={!abierto}>
        {abierto && (
          <blockquote className="border border-border bg-background px-3 py-2 text-sm whitespace-pre-wrap break-words">
            {texto}
          </blockquote>
        )}
      </div>
    </div>
  );
}

function Seccion({
  bloque,
  copiable,
  copiables,
  copiados,
  onCopiado,
}: {
  bloque: BloqueFicha;
  copiable: boolean;
  /** Si se da, solo estos campos llevan Copiar (en "Entrar en OVZ", el nombre del titular no). */
  copiables?: ReadonlySet<string>;
  copiados: ReadonlySet<string>;
  onCopiado: (id: string) => void;
}) {
  const idTitulo = useId();
  return (
    <section aria-labelledby={idTitulo} className="rounded-lg border border-border bg-card">
      <header className="border-b border-border px-4 py-3">
        <h2 id={idTitulo} className="text-base font-bold">
          {bloque.titulo}
        </h2>
      </header>
      <dl className="divide-y divide-border px-4">
        {bloque.campos.map((campo) => (
          <Fila
            key={campo.id}
            campo={campo}
            conBoton={copiable && (copiables ? copiables.has(campo.id) : true)}
            copiado={copiados.has(campo.id)}
            onCopiado={() => onCopiado(campo.id)}
          />
        ))}
      </dl>
    </section>
  );
}

/** Texto de lo que falta: la pista, y en un crotal sin completar, lo que se escribió. */
function textoFalta(campo: CampoFicha): string {
  return campo.escrito ? `${campo.pista} · escrito: ${campo.escrito}` : `Falta · ${campo.pista}`;
}

function Fila({
  campo,
  conBoton,
  copiado,
  onCopiado,
}: {
  campo: CampoFicha;
  conBoton: boolean;
  copiado: boolean;
  onCopiado: () => void;
}) {
  const { valor, escrito } = campo;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-2.5">
      <dt className="col-start-1 flex items-center gap-1.5 text-sm text-muted-foreground">
        {copiado && <CheckIcon aria-hidden="true" className="size-3.5 shrink-0 text-foreground" />}
        <span>{campo.etiqueta}</span>
        {campo.obligatorio && (
          <>
            {/* Tinta, no rojo: en Ganera el rojo sólido es para acciones (DESIGN.md, los dos rojos). */}
            <span aria-hidden="true" className="font-medium text-foreground">
              *
            </span>
            <span className="sr-only">obligatorio</span>
          </>
        )}
        {copiado && <span className="sr-only">(copiado)</span>}
      </dt>
      <dd className="col-start-1 min-w-0">
        {valor !== null ? (
          <>
            <span className="block font-medium break-all tabular-nums">{valor}</span>
            {escrito && escrito !== valor && (
              <span className="block text-xs text-muted-foreground">escrito: {escrito}</span>
            )}
          </>
        ) : (
          <span className="text-sm text-muted-foreground">{textoFalta(campo)}</span>
        )}
      </dd>
      {conBoton && valor !== null && (
        <dd className="col-start-2 row-span-2 row-start-1 self-center">
          <BotonCopiar texto={valor} etiqueta={campo.etiqueta} onCopiado={onCopiado} />
        </dd>
      )}
    </div>
  );
}
