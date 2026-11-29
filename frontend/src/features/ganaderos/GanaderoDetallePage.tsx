import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ChevronDown,
  CircleAlertIcon,
  DownloadIcon,
  FileTextIcon,
  Phone,
  PlusIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  TEXTO_GANADERO_NO_ENCONTRADO,
  aErrorApi,
  esCancelacion,
  mensajeDeError,
  type ErrorApi,
} from "@/shared/api/errores";
import {
  borrarCredencialesOvz,
  cambiarTelefonoGanadero,
  descargarDocumentoOvz,
  guardarCredencialesOvz,
  listarDocumentosOvz,
  obtenerGanadero,
} from "./api";
import type { DocumentoOvz, ExplotacionDeGanadero, GanaderoDetalle } from "./types";
import { etiquetaTipoDocumento, formatearTamano } from "./documentosOvz";
import { fechaHoraMadrid } from "@/features/tramites/fechaMadrid";
import { formatearTelefono, hrefTelefono } from "./telefono";
import { CLASE_ENLACE } from "@/shared/ui/enlace";
import { AnimalesDeExplotacion } from "@/features/explotaciones/AnimalesDeExplotacion";
import { AltaTramiteDialog } from "@/features/tramites/AltaTramiteDialog";
import { PersonasDeExplotacion } from "@/features/contactos/PersonasDeExplotacion";

/** Con más explotaciones que esto, la ficha abre con un índice de enlaces a cada sección. */
const MAX_EXPLOTACIONES_SIN_INDICE = 3;

type Vista =
  | { estado: "cargando" }
  | { estado: "error"; error: ErrorApi }
  | { estado: "no-encontrado" }
  | { estado: "listo"; ganadero: GanaderoDetalle };

/** Resultado de una carga, atado al id que se pidió (I1): React Router reutiliza esta pantalla al
 * pasar de /ganaderos/1 a /ganaderos/2, y sin el id el primer render de 2 enseñaría la ficha de 1. */
type Carga = Vista & { id: number };

/** Solo un entero positivo es un id: lo demás es "no encontrado" sin preguntar al backend. */
function idDeRuta(valor: string | undefined): number | null {
  if (!valor || !/^[1-9]\d*$/.test(valor)) return null;
  const id = Number(valor);
  return Number.isSafeInteger(id) ? id : null;
}

function textoExplotaciones(total: number): string {
  return `${total} ${total === 1 ? "explotación" : "explotaciones"}`;
}

const idSeccion = (explotacionId: number) => `explotacion-${explotacionId}`;
const idTituloSeccion = (explotacionId: number) => `explotacion-${explotacionId}-titulo`;

export function GanaderoDetallePage() {
  const { id: idParam } = useParams();
  const id = idDeRuta(idParam);
  const [carga, setCarga] = useState<Carga | null>(null);
  const [intento, setIntento] = useState(0);

  const reintentar = useCallback(() => setIntento((n) => n + 1), []);

  useEffect(() => {
    if (id === null) return;
    const controlador = new AbortController();
    setCarga({ id, estado: "cargando" });
    obtenerGanadero(id, controlador.signal)
      .then((ganadero) => setCarga({ id, estado: "listo", ganadero }))
      .catch((err: unknown) => {
        // Una petición cancelada (cambio de id, desmontaje, StrictMode) no es un fallo que enseñar.
        if (esCancelacion(err)) return;
        const error = aErrorApi(err);
        // 404: de otra gestoría o inexistente, indistinguibles a propósito. Nunca un error genérico.
        setCarga(
          error.tipo === "no-encontrado"
            ? { id, estado: "no-encontrado" }
            : { id, estado: "error", error },
        );
      });
    return () => controlador.abort();
  }, [id, intento]);

  // Lo cargado solo vale para el id que se pidió; mientras no coincida, se está cargando.
  const vista: Vista =
    id === null
      ? { estado: "no-encontrado" }
      : carga && carga.id === id
        ? carga
        : { estado: "cargando" };

  return (
    <div className="mx-auto flex w-full max-w-[1360px] min-w-0 flex-col gap-5">
      {/* En "no encontrado" la única acción es "Volver a Ganaderos", bajo el mensaje. */}
      {vista.estado !== "no-encontrado" && (
        <Link
          to="/ganaderos"
          className={cn(
            "inline-flex w-fit items-center gap-1 text-[13px] font-medium text-enlace",
            "hover:underline focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring",
          )}
        >
          <ArrowLeft aria-hidden="true" className="size-3.5" />
          Ganaderos
        </Link>
      )}

      {vista.estado === "cargando" && <FichaCargando />}

      {vista.estado === "no-encontrado" && (
        <div className="flex flex-col gap-1">
          <h1 className="text-[28px] leading-tight font-bold tracking-[-0.02em]">
            Ganadero no encontrado
          </h1>
          <p className="text-sm text-muted-foreground">{TEXTO_GANADERO_NO_ENCONTRADO}</p>
          <Link to="/ganaderos" className={cn("mt-2 w-fit", CLASE_ENLACE)}>
            Volver a Ganaderos
          </Link>
        </div>
      )}

      {vista.estado === "error" && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>No se ha podido cargar el ganadero</AlertTitle>
          <AlertDescription>
            <p>{mensajeDeError(vista.error, "detalle-ganadero")}</p>
            <Button variant="outline" size="sm" onClick={reintentar} className="mt-2">
              Reintentar
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {vista.estado === "listo" && (
        <Ficha
          // id no nulo aquí (vista "listo" solo se da con un id válido).
          ganadero={vista.ganadero}
          onNoEncontrado={() => id !== null && setCarga({ id, estado: "no-encontrado" })}
        />
      )}
    </div>
  );
}

function FichaCargando() {
  return (
    <div role="status" className="flex flex-col gap-6">
      <span className="sr-only">Cargando ganadero…</span>
      <div aria-hidden="true" className="flex flex-col gap-2">
        <div className="h-6 w-56 max-w-full rounded-sm bg-muted motion-safe:animate-pulse" />
        <div className="h-4 w-28 rounded-sm bg-muted motion-safe:animate-pulse" />
      </div>
      <div aria-hidden="true" className="h-40 rounded-lg border border-border bg-card" />
    </div>
  );
}

function Ficha({
  ganadero: ganaderoInicial,
  onNoEncontrado,
}: {
  ganadero: GanaderoDetalle;
  onNoEncontrado: () => void;
}) {
  // Estado local sembrado del prop: tras el PUT del teléfono la ficha se repinta con la respuesta,
  // sin volver a pedir el detalle. La ficha se desmonta al cambiar de ganadero, así que no se
  // desincroniza con el prop.
  const [ganadero, setGanadero] = useState(ganaderoInicial);

  // Tras cambiar los contactos de una explotación se vuelve a pedir el detalle y se repinta la
  // ficha con la respuesta (misma vía que el teléfono: estado local, sin recargar la pantalla). Si
  // falla la recarga, se mantiene lo mostrado (el cambio ya se aplicó en el backend).
  const recargarContactos = useCallback(() => {
    obtenerGanadero(ganaderoInicial.id)
      .then(setGanadero)
      .catch(() => {});
  }, [ganaderoInicial.id]);

  const { explotaciones } = ganadero;
  const { hash } = useLocation();
  const hashAtendido = useRef(false);

  // m3: con #explotacion-N en la URL (un enlace del índice copiado o abierto en otra pestaña), el
  // navegador intentó saltar antes de que llegaran los datos. Se hace aquí, una vez.
  useEffect(() => {
    if (hashAtendido.current) return;
    hashAtendido.current = true;
    const explotacionId = /^#explotacion-(\d+)$/.exec(hash)?.[1];
    if (explotacionId) irASeccion(Number(explotacionId));
  }, [hash]);

  return (
    <>
      {/* `div`, no `header`: un <header> fuera de <main>/<section> sería un landmark banner
          y rompería getByRole("banner") de la barra de la app. */}
      <div className="flex min-w-0 flex-wrap items-center gap-4 border-b-2 border-divisor pb-5">
        <span
          aria-hidden="true"
          className="grid size-14 shrink-0 place-items-center rounded-md bg-foreground text-lg font-bold text-background"
        >
          {iniciales(ganadero.nombre)}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="min-w-0 text-[28px] leading-tight font-bold tracking-[-0.02em] break-words">
            {ganadero.nombre}
          </h1>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {ganadero.nif ? (
              <span className="tabular-nums">
                <span aria-hidden="true">NIF </span>
                <span className="sr-only">NIF </span>
                {ganadero.nif}
              </span>
            ) : (
              <span>Sin NIF</span>
            )}
            {ganadero.telefono ? (
              <a
                href={hrefTelefono(ganadero.telefono)}
                className={cn("inline-flex items-center gap-1.5 tabular-nums", CLASE_ENLACE)}
              >
                <Phone aria-hidden="true" className="size-3.5" />
                {formatearTelefono(ganadero.telefono)}
              </a>
            ) : (
              <span>Sin teléfono</span>
            )}
            <span className="tabular-nums">{textoExplotaciones(explotaciones.length)}</span>
          </div>
          <EditorTelefono
            ganaderoId={ganadero.id}
            telefono={ganadero.telefono}
            onActualizado={setGanadero}
            onNoEncontrado={onNoEncontrado}
          />
        </div>
      </div>

      <AccesoOvz
        ganaderoId={ganadero.id}
        tieneCredenciales={ganadero.tieneCredencialesOvz}
        usaCertificado={ganadero.usaCertificadoOvz}
        onActualizado={setGanadero}
        onNoEncontrado={onNoEncontrado}
      />

      <DocumentosOvz ganaderoId={ganadero.id} />

      {explotaciones.length > MAX_EXPLOTACIONES_SIN_INDICE && (
        <IndiceExplotaciones explotaciones={explotaciones} />
      )}

      {explotaciones.length === 0 ? (
        <div className="text-muted-foreground">
          <p>Este ganadero no tiene explotaciones. Se añaden al importar el Excel.</p>
          <Link to="/explotaciones" className={cn("mt-1 inline-block", CLASE_ENLACE)}>
            Ir a Explotaciones
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {explotaciones.map((explotacion) => (
            <SeccionExplotacion
              key={explotacion.id}
              explotacion={explotacion}
              onCambio={recargarContactos}
            />
          ))}
        </div>
      )}
    </>
  );
}

const ID_INPUT_TELEFONO = "ficha-telefono-input";
const ID_AYUDA_TELEFONO = "ficha-telefono-ayuda";

/** Edición en línea del teléfono del ganadero (PUT /ganaderos/{id}/telefono). Una petición a la
 * vez; el 200 repinta la ficha con la respuesta (el padre no vuelve a pedir el detalle); el 404
 * lleva a "Ganadero no encontrado"; el 400 (y la red/5xx) conservan lo escrito y muestran el motivo.
 * El foco vuelve al botón disparador al terminar. */
function EditorTelefono({
  ganaderoId,
  telefono,
  onActualizado,
  onNoEncontrado,
}: {
  ganaderoId: number;
  telefono: string | null;
  onActualizado: (ganadero: GanaderoDetalle) => void;
  onNoEncontrado: () => void;
}) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const botonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Tras cerrar la edición, el foco vuelve al botón disparador (que se vuelve a montar entonces).
  const volverAlBoton = useRef(false);

  useEffect(() => {
    if (editando) {
      inputRef.current?.focus();
    } else if (volverAlBoton.current) {
      volverAlBoton.current = false;
      botonRef.current?.focus();
    }
  }, [editando]);

  function abrir() {
    setValor(telefono ?? "");
    setError(null);
    setEditando(true);
  }

  function cancelar() {
    volverAlBoton.current = true;
    setError(null);
    setEditando(false);
  }

  async function guardar(telefonoAEnviar: string | null) {
    if (guardando) return; // Una sola petición a la vez.
    setError(null);
    setGuardando(true);
    try {
      const actualizado = await cambiarTelefonoGanadero(ganaderoId, telefonoAEnviar);
      onActualizado(actualizado);
      volverAlBoton.current = true;
      setEditando(false);
    } catch (err) {
      const errorApi = aErrorApi(err);
      // El 404 (ajeno o inexistente) saca a "Ganadero no encontrado", igual que la carga.
      if (errorApi.tipo === "no-encontrado") {
        onNoEncontrado();
        return;
      }
      // 400 con motivo, o red/5xx: se conserva lo escrito y se muestra el texto.
      setError(mensajeDeError(errorApi));
    } finally {
      setGuardando(false);
    }
  }

  if (!editando) {
    return (
      <div className="mt-2">
        <Button ref={botonRef} variant="outline" size="sm" onClick={abrir}>
          {telefono ? "Cambiar teléfono" : "Añadir teléfono"}
        </Button>
      </div>
    );
  }

  return (
    <form
      className="mt-2 flex max-w-sm flex-col gap-2"
      onSubmit={(evento) => {
        evento.preventDefault();
        void guardar(valor.trim());
      }}
      noValidate
    >
      <Label htmlFor={ID_INPUT_TELEFONO}>Teléfono</Label>
      <Input
        id={ID_INPUT_TELEFONO}
        ref={inputRef}
        type="tel"
        inputMode="tel"
        autoComplete="off"
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        placeholder="612 345 678"
        aria-invalid={error != null || undefined}
        aria-describedby={ID_AYUDA_TELEFONO}
      />
      <p id={ID_AYUDA_TELEFONO} className="text-[13px] text-muted-foreground">
        Para que Ganera reconozca sus WhatsApp, añade este número como contacto de una explotación
      </p>
      {error && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={guardando}>
          {guardando ? "Guardando…" : "Guardar"}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={cancelar} disabled={guardando}>
          Cancelar
        </Button>
        {telefono && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void guardar(null)}
            disabled={guardando}
          >
            Quitar teléfono
          </Button>
        )}
      </div>
    </form>
  );
}

const ID_TITULO_OVZ = "ficha-acceso-ovz-titulo";
const ID_INPUT_OVZ_USUARIO = "ficha-ovz-usuario";
const ID_INPUT_OVZ_PASSWORD = "ficha-ovz-password";
const ID_AYUDA_OVZ = "ficha-ovz-ayuda";

/**
 * Sección «Acceso a OVZ.net»: credenciales por ganadero (PUT/DELETE /ganaderos/{id}/credenciales-ovz). La
 * contraseña es de solo escritura — nunca llega del servidor, así que el campo arranca vacío y nunca se rellena.
 * Estado: «No configuradas» / «Credenciales guardadas» / «Entra con certificado digital». Una petición a la vez;
 * el 200 repinta la ficha con la respuesta (sin volver a pedir el detalle); el 404 lleva a «Ganadero no
 * encontrado»; el 400 (y la red/5xx) conservan lo escrito y muestran el motivo.
 */
function AccesoOvz({
  ganaderoId,
  tieneCredenciales,
  usaCertificado,
  onActualizado,
  onNoEncontrado,
}: {
  ganaderoId: number;
  tieneCredenciales: boolean;
  usaCertificado: boolean;
  onActualizado: (ganadero: GanaderoDetalle) => void;
  onNoEncontrado: () => void;
}) {
  const [editando, setEditando] = useState(false);
  const [cert, setCert] = useState(usaCertificado);
  const [usuario, setUsuario] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  const botonRef = useRef<HTMLButtonElement>(null);
  const primerCampoRef = useRef<HTMLInputElement>(null);
  const volverAlBoton = useRef(false);

  useEffect(() => {
    if (editando) {
      primerCampoRef.current?.focus();
    } else if (volverAlBoton.current) {
      volverAlBoton.current = false;
      botonRef.current?.focus();
    }
  }, [editando]);

  const configurado = tieneCredenciales || usaCertificado;

  function abrir() {
    setCert(usaCertificado);
    // La contraseña NUNCA se siembra desde el servidor: el campo arranca vacío siempre.
    setUsuario("");
    setPassword("");
    setError(null);
    setEditando(true);
  }

  function cancelar() {
    volverAlBoton.current = true;
    setError(null);
    setEditando(false);
  }

  async function aplicar(accion: () => Promise<GanaderoDetalle>) {
    if (trabajando) return; // Una sola petición a la vez.
    setError(null);
    setTrabajando(true);
    try {
      const actualizado = await accion();
      onActualizado(actualizado);
      volverAlBoton.current = true;
      setEditando(false);
    } catch (err) {
      const errorApi = aErrorApi(err);
      if (errorApi.tipo === "no-encontrado") {
        onNoEncontrado();
        return;
      }
      setError(mensajeDeError(errorApi));
    } finally {
      setTrabajando(false);
    }
  }

  const faltanDatos = !cert && (usuario.trim() === "" || password === "");

  if (!editando) {
    return (
      <section
        aria-labelledby={ID_TITULO_OVZ}
        className="flex flex-col gap-2 rounded-lg border border-border bg-card p-5"
      >
        <h2 id={ID_TITULO_OVZ} className="text-sm font-bold text-muted-foreground">
          Acceso a OVZ.net
        </h2>
        {usaCertificado ? (
          <div className="flex flex-col gap-1">
            <p className="text-sm font-semibold">Entra con certificado digital</p>
            <p className="text-[13px] text-muted-foreground">
              La baja por muerte no se puede enviar en automático con certificado; se hace a mano en OVZ.net.
            </p>
          </div>
        ) : (
          <p className="text-sm font-semibold">
            {tieneCredenciales ? "Credenciales guardadas" : "No configuradas"}
          </p>
        )}
        <div className="mt-1 flex flex-wrap gap-2">
          <Button ref={botonRef} variant="outline" size="sm" onClick={abrir} disabled={trabajando}>
            {configurado ? "Cambiar credenciales" : "Añadir credenciales"}
          </Button>
          {configurado && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void aplicar(() => borrarCredencialesOvz(ganaderoId))}
              disabled={trabajando}
            >
              Borrar credenciales
            </Button>
          )}
        </div>
        {error && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </section>
    );
  }

  return (
    <section
      aria-labelledby={ID_TITULO_OVZ}
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-5"
    >
      <h2 id={ID_TITULO_OVZ} className="text-sm font-bold text-muted-foreground">
        Acceso a OVZ.net
      </h2>
      <form
        className="flex max-w-sm flex-col gap-3"
        onSubmit={(evento) => {
          evento.preventDefault();
          if (faltanDatos) return;
          void aplicar(() =>
            guardarCredencialesOvz(ganaderoId, {
              usuario: usuario.trim(),
              password,
              usaCertificado: cert,
            }),
          );
        }}
        noValidate
      >
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            ref={primerCampoRef}
            type="checkbox"
            className="size-4 accent-primary"
            checked={cert}
            onChange={(e) => setCert(e.target.checked)}
          />
          La cuenta entra con certificado digital
        </label>

        {!cert && (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ID_INPUT_OVZ_USUARIO}>Usuario de OVZ.net</Label>
              <Input
                id={ID_INPUT_OVZ_USUARIO}
                autoComplete="off"
                value={usuario}
                onChange={(e) => setUsuario(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ID_INPUT_OVZ_PASSWORD}>Contraseña de OVZ.net</Label>
              <Input
                id={ID_INPUT_OVZ_PASSWORD}
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby={ID_AYUDA_OVZ}
              />
              <p id={ID_AYUDA_OVZ} className="text-[13px] text-muted-foreground">
                La contraseña no se muestra nunca. Para cambiar el usuario, vuelve a escribir la contraseña.
              </p>
            </div>
          </>
        )}

        {error && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={trabajando || faltanDatos}>
            {trabajando ? "Guardando…" : "Guardar"}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={cancelar} disabled={trabajando}>
            Cancelar
          </Button>
        </div>
      </form>
    </section>
  );
}

const ID_TITULO_DOCS_OVZ = "ficha-documentos-ovz-titulo";

type VistaDocs =
  | { estado: "cargando" }
  | { estado: "error" }
  | { estado: "listo"; documentos: DocumentoOvz[] };

/**
 * Sección «Documentos de OVZ» (escalón 2, T5): los justificantes que Ganera ha descargado de OVZ tras
 * presentar una baja. Lista (tipo, fecha, tamaño) y descarga. El binario lo sirve el backend como adjunto
 * tras comprobar la gestoría, así que la descarga va con el JWT (httpClient) y un enlace temporal de blob,
 * nunca una URL directa. Carga sola; un 404 (ganadero ajeno) o un fallo caen en el estado de error con
 * «Reintentar». Si no hay documentos, no se enseña nada (la sección aparece solo cuando hay justificantes).
 */
function DocumentosOvz({ ganaderoId }: { ganaderoId: number }) {
  const [vista, setVista] = useState<VistaDocs>({ estado: "cargando" });
  const [intento, setIntento] = useState(0);
  const [descargando, setDescargando] = useState<number | null>(null);
  const [errorDescarga, setErrorDescarga] = useState<string | null>(null);

  useEffect(() => {
    const controlador = new AbortController();
    setVista({ estado: "cargando" });
    listarDocumentosOvz(ganaderoId, controlador.signal)
      .then((documentos) => setVista({ estado: "listo", documentos }))
      .catch((err: unknown) => {
        if (esCancelacion(err)) return;
        setVista({ estado: "error" });
      });
    return () => controlador.abort();
  }, [ganaderoId, intento]);

  async function descargar(documento: DocumentoOvz) {
    if (descargando !== null) return; // una descarga a la vez
    setErrorDescarga(null);
    setDescargando(documento.id);
    try {
      const blob = await descargarDocumentoOvz(documento.id);
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = documento.nombre;
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
      URL.revokeObjectURL(url);
    } catch {
      setErrorDescarga("No se ha podido descargar el documento. Inténtalo de nuevo.");
    } finally {
      setDescargando(null);
    }
  }

  // Mientras carga o si falla la carga, no se ocupa espacio con una sección vacía salvo el error (que sí
  // se muestra, con «Reintentar»). Sin documentos tampoco se pinta: la sección solo existe si hay papeles.
  if (vista.estado === "cargando") return null;
  if (vista.estado === "error") {
    return (
      <section aria-labelledby={ID_TITULO_DOCS_OVZ} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-5">
        <h2 id={ID_TITULO_DOCS_OVZ} className="text-sm font-bold text-muted-foreground">
          Documentos de OVZ
        </h2>
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertDescription>
            <p>No se han podido cargar los documentos de OVZ.</p>
            <Button variant="outline" size="sm" onClick={() => setIntento((n) => n + 1)} className="mt-2">
              Reintentar
            </Button>
          </AlertDescription>
        </Alert>
      </section>
    );
  }
  if (vista.documentos.length === 0) return null;

  return (
    <section aria-labelledby={ID_TITULO_DOCS_OVZ} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-5">
      <h2 id={ID_TITULO_DOCS_OVZ} className="text-sm font-bold text-muted-foreground">
        Documentos de OVZ
      </h2>
      <p className="text-[13px] text-muted-foreground">
        Justificantes que Ganera ha descargado de OVZ al presentar una baja.
      </p>
      {errorDescarga && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertDescription>{errorDescarga}</AlertDescription>
        </Alert>
      )}
      <ul className="flex flex-col divide-y divide-border">
        {vista.documentos.map((documento) => (
          <li key={documento.id} className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 py-3 first:pt-0">
            <FileTextIcon aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="min-w-0 truncate text-sm font-medium">{etiquetaTipoDocumento(documento.tipo)}</p>
              <p className="text-[13px] text-muted-foreground tabular-nums">
                {fechaHoraMadrid(documento.creadoEn) ?? "—"}
                {" · "}
                {formatearTamano(documento.tamano)}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void descargar(documento)}
              disabled={descargando !== null}
            >
              <DownloadIcon aria-hidden="true" className="size-3.5" />
              {descargando === documento.id ? "Descargando…" : "Descargar"}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Iniciales para el avatar de la ficha (mock v2). Sin inventar foto. */
function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "?";
  if (partes.length === 1) return partes[0].slice(0, 2).toLocaleUpperCase("es");
  return `${partes[0][0] ?? ""}${partes[partes.length - 1]?.[0] ?? ""}`.toLocaleUpperCase("es");
}

/** Lleva la vista y el foco al título de una sección: quien navega con teclado sigue leyendo
 * desde ahí. scroll-mt deja aire arriba. false si la sección no existe. */
function irASeccion(explotacionId: number): boolean {
  const titulo = document.getElementById(idTituloSeccion(explotacionId));
  if (!titulo) return false;
  titulo.closest("section")?.scrollIntoView?.({ block: "start" });
  titulo.focus({ preventScroll: true });
  return true;
}

function IndiceExplotaciones({ explotaciones }: { explotaciones: ExplotacionDeGanadero[] }) {
  function alPulsar(evento: MouseEvent<HTMLAnchorElement>, explotacionId: number) {
    // m2: con modificadores o botón no principal (nueva pestaña/ventana) decide el navegador.
    if (evento.button !== 0) return;
    if (evento.ctrlKey || evento.metaKey || evento.shiftKey || evento.altKey) return;
    if (irASeccion(explotacionId)) evento.preventDefault();
  }

  return (
    <nav aria-label="Explotaciones de este ganadero">
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
        {explotaciones.map((explotacion) => (
          <li key={explotacion.id} className="min-w-0">
            <a
              href={`#${idSeccion(explotacion.id)}`}
              onClick={(evento) => alPulsar(evento, explotacion.id)}
              className={CLASE_ENLACE}
            >
              <span className="tabular-nums">{explotacion.codigoRega}</span> · {explotacion.nombre}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function SeccionExplotacion({
  explotacion,
  onCambio,
}: {
  explotacion: ExplotacionDeGanadero;
  onCambio: () => void;
}) {
  const navigate = useNavigate();
  const [animalesAbiertos, setAnimalesAbiertos] = useState(false);
  const [altaAbierta, setAltaAbierta] = useState(false);
  const idTitulo = idTituloSeccion(explotacion.id);
  const idContactos = `explotacion-${explotacion.id}-contactos`;
  const idPanelAnimales = `explotacion-${explotacion.id}-animales`;

  return (
    <section
      id={idSeccion(explotacion.id)}
      aria-labelledby={idTitulo}
      className="scroll-mt-6 rounded-lg border border-border bg-card"
    >
      <header className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b-2 border-divisor px-5 py-2">
        <div className="min-w-0">
          <h2
            id={idTitulo}
            tabIndex={-1}
            className="rounded-sm text-lg font-bold break-words outline-none focus-visible:ring-3 focus-visible:ring-ring"
          >
            <Link to={`/explotaciones/${explotacion.id}`} className={CLASE_ENLACE}>
              <span className="tabular-nums">{explotacion.codigoRega}</span>
              <span className="font-normal"> · {explotacion.nombre}</span>
            </Link>
          </h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground tabular-nums">
            {explotacion.numeroAnimales}{" "}
            {explotacion.numeroAnimales === 1 ? "animal" : "animales"}
            {" · "}
            {explotacion.tramitesPendientesRevision}{" "}
            {explotacion.tramitesPendientesRevision === 1
              ? "trámite pendiente"
              : "trámites pendientes"}
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => setAltaAbierta(true)}>
          <PlusIcon aria-hidden="true" className="size-3.5" />
          Nuevo trámite
        </Button>
      </header>

      <div className="px-5 py-4">
        <h3 id={idContactos} className="mb-2 text-sm font-bold text-muted-foreground">
          Contactos
        </h3>
        <PersonasDeExplotacion
          explotacionId={explotacion.id}
          contactos={explotacion.contactos}
          onCambio={onCambio}
          idEtiquetaLista={idContactos}
        />
      </div>

      <div className="border-t border-border bg-muted/50 px-5 py-2">
        <Button
          variant="ghost"
          size="sm"
          className="-mx-2.5"
          aria-expanded={animalesAbiertos}
          aria-controls={idPanelAnimales}
          onClick={() => setAnimalesAbiertos((abierto) => !abierto)}
        >
          Ver animales
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 transition-transform duration-200 motion-reduce:transition-none",
              animalesAbiertos && "rotate-180",
            )}
          />
        </Button>
        <div id={idPanelAnimales} hidden={!animalesAbiertos} className="pt-1 pb-2">
          {/* Solo se monta desplegado: los animales se piden al abrir, y plegar cancela y desmonta. */}
          {animalesAbiertos && <AnimalesDeExplotacion explotacionId={explotacion.id} />}
        </div>
      </div>

      <AltaTramiteDialog
        open={altaAbierta}
        onOpenChange={setAltaAbierta}
        explotacionIdInicial={explotacion.id}
        onCreado={(creado) => navigate("/tramites", { state: { abrirTramiteId: creado.id } })}
      />
    </section>
  );
}

