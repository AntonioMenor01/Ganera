package com.ganera.core.gestoria;

/**
 * Usuario que no existe o no es de la gestoria autenticada. El controlador la traduce SIEMPRE a 404 sin
 * cuerpo: no distingue «no existe» de «es de otra gestoria», para no revelar la existencia de datos ajenos
 * (el mismo patron que RecursoNoEncontradoException de Contactos).
 */
public class UsuarioNoEncontradoException extends RuntimeException {
}
