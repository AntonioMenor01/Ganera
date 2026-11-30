package com.ganera.core.gestoria;

/** Alta de un compañero de la gestoria: nombre y email. La contrasena la genera el servidor (temporal). */
public record CrearUsuarioRequest(String nombre, String email) {
}
