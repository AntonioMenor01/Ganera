package com.ganera.core.gestoria;

/**
 * Respuesta del alta de un compañero: los datos del usuario MAS la contrasena temporal en claro, que se
 * devuelve UNA sola vez (en el acto, para que el gestor se la comunique). No se persiste en claro (solo
 * hasheada) ni se registra en logs/auditoria; el compañero debe cambiarla al entrar.
 */
public record UsuarioCreadoResponse(Long id, String nombre, String email, boolean activo, String passwordTemporal) {

    public static UsuarioCreadoResponse from(Usuario usuario, String passwordTemporal) {
        return new UsuarioCreadoResponse(
                usuario.getId(), usuario.getNombre(), usuario.getEmail(), usuario.isActivo(), passwordTemporal);
    }
}
