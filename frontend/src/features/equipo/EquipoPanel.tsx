import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CircleAlertIcon, KeyRoundIcon, UserPlusIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { aErrorApi, mensajeDeError, type ErrorApi } from "@/shared/api/errores";
import { useAuth } from "@/shared/auth/AuthContext";
import { BotonCopiar } from "@/shared/ui/BotonCopiar";
import {
  crearUsuario,
  desactivarUsuario,
  listarUsuarios,
  reactivarUsuario,
  type Usuario,
  type UsuarioCreado,
} from "./api";

/**
 * Equipo de la gestoría (multiusuario). Lista a las personas con acceso, permite invitar a un compañero
 * (nombre + email; el servidor genera una contraseña temporal que se muestra UNA vez para comunicársela)
 * y dar de baja / reactivar accesos. Sin roles todavía: cualquiera opera en toda su gestoría.
 */
export function EquipoPanel() {
  const { usuario } = useAuth();
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<ErrorApi | null>(null);
  const [version, setVersion] = useState(0);
  const recargar = useCallback(() => setVersion((v) => v + 1), []);

  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [errorAlta, setErrorAlta] = useState<ErrorApi | null>(null);
  /** Último compañero creado: su contraseña temporal se enseña una vez, hasta que se descarta. */
  const [recienCreado, setRecienCreado] = useState<UsuarioCreado | null>(null);
  const [errorAccion, setErrorAccion] = useState<ErrorApi | null>(null);

  useEffect(() => {
    let cancelado = false;
    setCargando(true);
    setErrorCarga(null);
    listarUsuarios()
      .then((pagina) => {
        if (cancelado) return;
        setUsuarios(pagina.content);
        setCargando(false);
      })
      .catch((err) => {
        if (cancelado) return;
        setUsuarios([]);
        setErrorCarga(aErrorApi(err));
        setCargando(false);
      });
    return () => {
      cancelado = true;
    };
  }, [version]);

  async function onAlta(evento: FormEvent) {
    evento.preventDefault();
    setGuardando(true);
    setErrorAlta(null);
    try {
      const creado = await crearUsuario(nombre.trim(), email.trim());
      setRecienCreado(creado);
      setNombre("");
      setEmail("");
      recargar();
    } catch (err) {
      setErrorAlta(aErrorApi(err));
    } finally {
      setGuardando(false);
    }
  }

  async function onDesactivar(id: number) {
    setErrorAccion(null);
    try {
      await desactivarUsuario(id);
      recargar();
    } catch (err) {
      setErrorAccion(aErrorApi(err));
    }
  }

  async function onReactivar(id: number) {
    setErrorAccion(null);
    try {
      await reactivarUsuario(id);
      recargar();
    } catch (err) {
      setErrorAccion(aErrorApi(err));
    }
  }

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="flex h-14 items-center border-b-2 border-divisor px-5">
        <h2 className="text-lg font-bold">Equipo</h2>
      </div>
      <div className="px-5 py-5">
        <p className="mb-4 text-sm text-muted-foreground">
          Las personas con acceso a esta gestoría. Invita a tus compañeros para que trabajen contigo.
        </p>

        <form onSubmit={onAlta} className="mb-4 flex flex-col gap-3 rounded-md border border-border p-4">
          <p className="flex items-center gap-2 text-sm font-medium">
            <UserPlusIcon aria-hidden="true" className="size-4" />
            Invitar compañero
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="equipo-nombre">Nombre</Label>
              <Input
                id="equipo-nombre"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                required
                autoComplete="name"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="equipo-email">Email</Label>
              <Input
                id="equipo-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                inputMode="email"
                autoComplete="off"
                placeholder="compañero@gestoria.es"
              />
            </div>
          </div>
          {errorAlta && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle>No se ha podido invitar</AlertTitle>
              <AlertDescription>{mensajeDeError(errorAlta)}</AlertDescription>
            </Alert>
          )}
          <Button type="submit" disabled={guardando} className="w-fit">
            {guardando ? "Invitando…" : "Invitar"}
          </Button>
        </form>

        {recienCreado && (
          <div className="mb-4 flex flex-col gap-2 rounded-md border border-primary/40 bg-primary/5 p-4">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <KeyRoundIcon aria-hidden="true" className="size-4 text-primary" />
              Contraseña temporal de {recienCreado.nombre}
            </p>
            <p className="text-sm text-muted-foreground">
              Dásela a {recienCreado.nombre} ({recienCreado.email}). La necesita para entrar la primera vez
              y deberá cambiarla. No volverá a mostrarse.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="rounded-sm border border-border bg-card px-2 py-1 text-sm tabular-nums break-all">
                {recienCreado.passwordTemporal}
              </code>
              <BotonCopiar texto={recienCreado.passwordTemporal} etiqueta="la contraseña temporal" />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-fit"
              onClick={() => setRecienCreado(null)}
            >
              Hecho
            </Button>
          </div>
        )}

        {errorAccion && (
          <Alert variant="destructive" className="mb-4">
            <CircleAlertIcon />
            <AlertDescription>{mensajeDeError(errorAccion)}</AlertDescription>
          </Alert>
        )}

        {errorCarga ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>No se ha podido cargar el equipo</AlertTitle>
            <AlertDescription className="flex flex-col gap-3">
              <p>{mensajeDeError(errorCarga)}</p>
              <Button type="button" variant="outline" size="sm" className="w-fit" onClick={recargar}>
                Reintentar
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {cargando && <li className="px-4 py-6 text-sm text-muted-foreground">Cargando…</li>}
            {!cargando && usuarios.length === 0 && (
              <li className="px-4 py-6 text-sm text-muted-foreground">Aún no hay nadie en el equipo.</li>
            )}
            {usuarios.map((u) => {
              const soyYo = usuario?.id === u.id;
              return (
                <li
                  key={u.id}
                  className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm ${u.activo ? "" : "opacity-60"}`}
                >
                  <div className="flex items-center gap-3">
                    <span className="grid size-10 place-items-center rounded-md bg-muted text-[13px] font-bold">
                      {iniciales(u.nombre)}
                    </span>
                    <div className="min-w-0">
                      <p className="font-medium">
                        {u.nombre}
                        {soyYo && (
                          <span className="ml-2 text-xs font-normal text-muted-foreground">(tú)</span>
                        )}
                        {!u.activo && (
                          <span className="ml-2 text-xs font-normal text-muted-foreground">(sin acceso)</span>
                        )}
                      </p>
                      <p className="text-muted-foreground">{u.email}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {u.activo ? (
                      <span className="inline-flex h-6 items-center bg-success px-2 text-xs font-medium text-success-foreground">
                        Activo
                      </span>
                    ) : (
                      <span className="inline-flex h-6 items-center bg-neutral px-2 text-xs font-medium text-neutral-foreground">
                        Sin acceso
                      </span>
                    )}
                    {!soyYo &&
                      (u.activo ? (
                        <Button type="button" size="sm" variant="outline" onClick={() => void onDesactivar(u.id)}>
                          Quitar acceso
                        </Button>
                      ) : (
                        <Button type="button" size="sm" variant="outline" onClick={() => void onReactivar(u.id)}>
                          Dar acceso
                        </Button>
                      ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).slice(0, 2);
  const texto = partes.map((p) => p[0]?.toUpperCase() ?? "").join("");
  return texto || "?";
}
