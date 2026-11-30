package com.ganera.core.tramite;

import com.ganera.core.explotacion.Explotacion;

/**
 * Un trámite en el buscador global (saltar a él por su número). Solo lo que hace falta para pintarlo en
 * la paleta y abrirlo: id, tipo, estado y de quién es (explotación + ganadero, si los tiene). tipoTramite
 * y estado se serializan por su name() (el front los traduce). Nunca credenciales ni datos sensibles.
 */
public record TramiteResultado(
        Long id,
        TipoTramite tipoTramite,
        EstadoTramite estado,
        String explotacionCodigoRega,
        String ganaderoNombre) {

    public static TramiteResultado from(Tramite tramite) {
        Explotacion explotacion = tramite.getExplotacion();
        String rega = explotacion != null ? explotacion.getCodigoRega() : null;
        String ganadero = explotacion != null && explotacion.getGanadero() != null
                ? explotacion.getGanadero().getNombre()
                : null;
        return new TramiteResultado(
                tramite.getId(), tramite.getTipoTramite(), tramite.getEstado(), rega, ganadero);
    }
}
