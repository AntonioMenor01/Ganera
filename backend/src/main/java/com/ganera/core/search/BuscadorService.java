package com.ganera.core.search;

import com.ganera.core.explotacion.AnimalRepository;
import com.ganera.core.explotacion.AnimalResultado;
import com.ganera.core.explotacion.ExplotacionBusquedaService;
import com.ganera.core.explotacion.ExplotacionResultado;
import com.ganera.core.ganadero.GanaderoBusquedaService;
import com.ganera.core.ganadero.GanaderoResultado;
import com.ganera.core.shared.texto.NormalizadorBusqueda;
import com.ganera.core.tramite.TramiteRepository;
import com.ganera.core.tramite.TramiteResultado;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Locale;

/**
 * Buscador global: cruza ganaderos (nombre o NIF), explotaciones (REGA, nombre o nombre del ganadero)
 * y crotales, cada grupo limitado, SIEMPRE dentro de la gestoría del JWT. Orquesta las búsquedas de
 * cada dominio (cada una pone su gestoriaId como predicado real).
 */
@Service
public class BuscadorService {

    /** Resultados por grupo: suficiente para «saltar a» sin volcar listados enteros. */
    static final int LIMITE_POR_GRUPO = 6;
    /** Por debajo de 2 caracteres (tras recortar) no se busca: demasiado ruido y consultas caras. */
    static final int LONGITUD_MINIMA = 2;
    private static final char ESCAPE_LIKE = '!';

    private final GanaderoBusquedaService ganaderoBusquedaService;
    private final ExplotacionBusquedaService explotacionBusquedaService;
    private final AnimalRepository animalRepository;
    private final TramiteRepository tramiteRepository;

    public BuscadorService(GanaderoBusquedaService ganaderoBusquedaService,
                           ExplotacionBusquedaService explotacionBusquedaService,
                           AnimalRepository animalRepository,
                           TramiteRepository tramiteRepository) {
        this.ganaderoBusquedaService = ganaderoBusquedaService;
        this.explotacionBusquedaService = explotacionBusquedaService;
        this.animalRepository = animalRepository;
        this.tramiteRepository = tramiteRepository;
    }

    public BusquedaResponse buscar(Long gestoriaId, String texto) {
        String q = texto == null ? "" : texto.strip();
        // Token «tal cual» (sin espacios/puntos/guiones, en mayúsculas) para NIF, crotal y nº de trámite.
        String token = q.replaceAll("[\\s.-]", "").toUpperCase(Locale.ROOT);

        // Trámite por NÚMERO: saltar a uno por su id EN LA GESTORÍA (findByIdAndGestoriaId, nunca findById
        // a secas). Es una búsqueda por id (barata y precisa), así que funciona AUNQUE q sea más corto que
        // el mínimo de nombres/crotales — resuelve el «revisa el trámite 7»; por tipo/ganadero ya se llega
        // encontrando al ganadero.
        List<TramiteResultado> tramites = buscarTramitePorNumero(gestoriaId, token);

        // Por debajo del mínimo no se buscan nombres/crotales (ruido y consultas caras con LIKE), pero el
        // número de trámite sí se devuelve.
        if (q.length() < LONGITUD_MINIMA) {
            return new BusquedaResponse(List.of(), List.of(), List.of(), tramites);
        }
        List<String> palabras = NormalizadorBusqueda.palabras(q);

        List<GanaderoResultado> ganaderos =
                ganaderoBusquedaService.buscar(gestoriaId, palabras, token, LIMITE_POR_GRUPO);
        List<ExplotacionResultado> explotaciones =
                explotacionBusquedaService.buscar(gestoriaId, palabras, LIMITE_POR_GRUPO);
        List<AnimalResultado> animales = token.isBlank()
                ? List.of()
                : animalRepository.buscarPorCrotal(gestoriaId, patronContiene(token),
                        PageRequest.of(0, LIMITE_POR_GRUPO));

        return new BusquedaResponse(ganaderos, explotaciones, animales, tramites);
    }

    /** Si el token es un número válido, el trámite con ese id en la gestoría (o vacío). */
    private List<TramiteResultado> buscarTramitePorNumero(Long gestoriaId, String token) {
        if (token.isEmpty() || !token.chars().allMatch(Character::isDigit)) {
            return List.of();
        }
        long id;
        try {
            id = Long.parseLong(token);
        } catch (NumberFormatException e) {
            return List.of(); // número más grande que un Long: ningún id posible
        }
        return tramiteRepository.findByIdAndGestoriaId(id, gestoriaId)
                .map(TramiteResultado::from)
                .map(List::of)
                .orElseGet(List::of);
    }

    /** Patrón LIKE «contiene», escapando el carácter de escape, % y _ con {@link #ESCAPE_LIKE}. */
    private static String patronContiene(String texto) {
        StringBuilder patron = new StringBuilder(texto.length() + 2).append('%');
        for (char c : texto.toCharArray()) {
            if (c == ESCAPE_LIKE || c == '%' || c == '_') {
                patron.append(ESCAPE_LIKE);
            }
            patron.append(c);
        }
        return patron.append('%').toString();
    }
}
