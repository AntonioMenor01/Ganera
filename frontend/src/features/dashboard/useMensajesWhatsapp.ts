import { useCallback, useEffect, useState } from "react";
import { aErrorApi, type ErrorApi } from "@/shared/api/errores";
import { listarTramites, obtenerDetalleTramite } from "@/features/tramites/api";

/** Cuántos trámites se piden para buscar los de WhatsApp, y cuántos mensajes se previsualizan. */
const TAMANIO_LISTA = 15;
const MAX_MENSAJES = 3;

/** Un mensaje de WhatsApp para el widget del Inicio: quién escribió, el texto y en qué trámite se
 * convirtió. El texto solo existe en el detalle del trámite, así que se pide el detalle de los
 * primeros (acotado a MAX_MENSAJES para no hacer N+1 grande). */
export interface MensajeInicio {
  tramiteId: number;
  /** Nombre del contacto/ganadero que escribió (del detalle), o null. */
  quien: string | null;
  /** Texto del mensaje original, o null si el trámite no tenía texto. */
  texto: string | null;
  tipoTramite: string | null;
  estado: string;
  motivoRechazo: string | null;
}

export interface EstadoMensajes {
  items: MensajeInicio[];
  /** Hay al menos un trámite de WhatsApp entre los recientes (para decidir si enseñar el widget lleno). */
  hayAlguno: boolean;
  cargando: boolean;
  error: ErrorApi | null;
  recargar: () => void;
  /** Refresco silencioso (auto): no muestra «cargando» y un fallo conserva lo que ya se ve. */
  refrescar: () => void;
}

/**
 * Últimos mensajes de WhatsApp para el widget del Inicio. Reutiliza `GET /tramites` (filtrando
 * `origen=WHATSAPP`, como Bandeja) y pide el detalle solo de los primeros para sacar el texto del
 * mensaje. Es una PREVIA del Inicio; la conversación completa vive en Bandeja. Un fallo deja el
 * widget vacío y honesto, nunca rompe el layout.
 */
export function useMensajesWhatsapp(): EstadoMensajes {
  const [items, setItems] = useState<MensajeInicio[]>([]);
  const [hayAlguno, setHayAlguno] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<ErrorApi | null>(null);
  const [version, setVersion] = useState(0);

  const recargar = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let cancelado = false;
    setCargando(true);
    setError(null);
    listarTramites(0, TAMANIO_LISTA)
      .then(async (pagina) => {
        const whatsapp = pagina.content.filter((t) => t.origen === "WHATSAPP");
        if (cancelado) return;
        setHayAlguno(whatsapp.length > 0);
        const primeros = whatsapp.slice(0, MAX_MENSAJES);
        const detalles = await Promise.all(
          primeros.map((t) =>
            obtenerDetalleTramite(t.id)
              .then((d) => ({ t, d }))
              .catch(() => ({ t, d: null })),
          ),
        );
        if (cancelado) return;
        setItems(
          detalles.map(({ t, d }) => ({
            tramiteId: t.id,
            quien: d?.whatsapp?.destinatarioNombre ?? d?.ganaderoNombre ?? t.ganaderoNombre ?? null,
            texto: d?.mensajeOriginal ?? null,
            tipoTramite: t.tipoTramite,
            estado: t.estado,
            motivoRechazo: t.motivoRechazo,
          })),
        );
        setCargando(false);
      })
      .catch((err: unknown) => {
        if (cancelado) return;
        setError(aErrorApi(err));
        setItems([]);
        setHayAlguno(false);
        setCargando(false);
      });
    return () => {
      cancelado = true;
    };
  }, [version]);

  // Refresco silencioso para el auto-refresco: mismo trabajo, sin «cargando» y conservando lo que ya
  // se ve si falla (el widget no se vacía por un corte de red puntual).
  const refrescar = useCallback(() => {
    listarTramites(0, TAMANIO_LISTA)
      .then(async (pagina) => {
        const whatsapp = pagina.content.filter((t) => t.origen === "WHATSAPP");
        const primeros = whatsapp.slice(0, MAX_MENSAJES);
        const detalles = await Promise.all(
          primeros.map((t) =>
            obtenerDetalleTramite(t.id)
              .then((d) => ({ t, d }))
              .catch(() => ({ t, d: null })),
          ),
        );
        setError(null);
        setHayAlguno(whatsapp.length > 0);
        setItems(
          detalles.map(({ t, d }) => ({
            tramiteId: t.id,
            quien: d?.whatsapp?.destinatarioNombre ?? d?.ganaderoNombre ?? t.ganaderoNombre ?? null,
            texto: d?.mensajeOriginal ?? null,
            tipoTramite: t.tipoTramite,
            estado: t.estado,
            motivoRechazo: t.motivoRechazo,
          })),
        );
      })
      .catch(() => {
        /* se conserva lo último bueno */
      });
  }, []);

  return { items, hayAlguno, cargando, error, recargar, refrescar };
}
