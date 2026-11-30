package com.ganera.core.gestoria;

/**
 * Una persona del equipo de la gestoria. NUNCA lleva el hash de la contrasena (ni ningun secreto): solo
 * id, nombre, email y si esta activa. Lo devuelve GET /usuarios y la reactivacion.
 */
public record UsuarioResponse(Long id, String nombre, String email, boolean activo) {

    public static UsuarioResponse from(Usuario usuario) {
        return new UsuarioResponse(usuario.getId(), usuario.getNombre(), usuario.getEmail(), usuario.isActivo());
    }
}
