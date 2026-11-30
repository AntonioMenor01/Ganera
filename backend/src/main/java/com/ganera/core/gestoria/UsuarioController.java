package com.ganera.core.gestoria;

import com.ganera.core.shared.auditoria.AccesoAjeno;
import com.ganera.core.shared.auditoria.OperacionAuditada;
import com.ganera.core.shared.security.GaneraUserPrincipal;
import com.ganera.core.shared.web.MotivoErrorResponse;
import com.ganera.core.shared.web.OrdenacionPermitida;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Equipo de la gestoria autenticada (multiusuario). gestoriaId SIEMPRE del JWT. Formato de errores como el
 * resto (decision 8): 400/409 con { "motivo" }; 404 sin cuerpo para un usuario inexistente o de otra
 * gestoria (indistinguibles a proposito). Toda la logica vive en GestionUsuariosService.
 *
 * <p>Sin roles todavia: cualquier Usuario de la gestoria puede gestionar el equipo (como opera en todo lo
 * demas). El alta devuelve la contrasena temporal UNA vez para que el gestor la comunique.
 */
@RestController
public class UsuarioController {

    static final String MOTIVO_NOMBRE_OBLIGATORIO = "El nombre es obligatorio.";
    static final String MOTIVO_NOMBRE_DEMASIADO_LARGO = "El nombre no puede superar los 255 caracteres.";
    static final String MOTIVO_EMAIL_INVALIDO = "El email no es válido.";
    static final String MOTIVO_EMAIL_EN_USO = "Ya hay un usuario con ese email.";
    static final String MOTIVO_NO_PUEDES_DESACTIVARTE = "No puedes desactivar tu propia cuenta.";
    static final int LONGITUD_MAXIMA = 255;

    /** Solo campos del propio Usuario que el DTO expone (nunca el hash ni la gestoria ni internos). */
    static final Set<String> CAMPOS_ORDENACION = Set.of("nombre", "email", "id");

    /** Validacion simple de email (no RFC completa): algo@algo.algo, sin espacios. La fuente de verdad de
     * la unicidad es el UNIQUE global de la BD (409), no una consulta previa. */
    private static final Pattern EMAIL = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");

    private final GestionUsuariosService service;
    private final AccesoAjeno accesoAjeno;

    public UsuarioController(GestionUsuariosService service, AccesoAjeno accesoAjeno) {
        this.service = service;
        this.accesoAjeno = accesoAjeno;
    }

    @GetMapping("/usuarios")
    public ResponseEntity<?> listar(
            @AuthenticationPrincipal GaneraUserPrincipal principal,
            @PageableDefault(sort = {"nombre", "id"}) Pageable pageable) {
        if (!OrdenacionPermitida.esValida(pageable.getSort(), CAMPOS_ORDENACION)) {
            return ResponseEntity.badRequest().body(new MotivoErrorResponse(OrdenacionPermitida.MOTIVO));
        }
        return ResponseEntity.ok(service.listar(principal.gestoriaId(), pageable));
    }

    @PostMapping("/usuarios")
    public ResponseEntity<?> crear(
            @AuthenticationPrincipal GaneraUserPrincipal principal,
            @RequestBody CrearUsuarioRequest request) {
        String nombre = request.nombre() == null ? "" : request.nombre().strip();
        String email = request.email() == null ? "" : request.email().strip().toLowerCase(Locale.ROOT);
        if (nombre.isBlank()) {
            return ResponseEntity.badRequest().body(new MotivoErrorResponse(MOTIVO_NOMBRE_OBLIGATORIO));
        }
        if (nombre.length() > LONGITUD_MAXIMA) {
            return ResponseEntity.badRequest().body(new MotivoErrorResponse(MOTIVO_NOMBRE_DEMASIADO_LARGO));
        }
        if (email.length() > LONGITUD_MAXIMA || !EMAIL.matcher(email).matches()) {
            return ResponseEntity.badRequest().body(new MotivoErrorResponse(MOTIVO_EMAIL_INVALIDO));
        }
        try {
            return ResponseEntity.status(HttpStatus.CREATED)
                    .body(service.crear(principal.gestoriaId(), principal.usuarioId(), nombre, email));
        } catch (DataIntegrityViolationException e) {
            // UNIQUE(email) global: no se dice si el email esta en esta u otra gestoria (no-enumeracion).
            return ResponseEntity.status(HttpStatus.CONFLICT).body(new MotivoErrorResponse(MOTIVO_EMAIL_EN_USO));
        }
    }

    @DeleteMapping("/usuarios/{id}")
    public ResponseEntity<?> desactivar(
            @AuthenticationPrincipal GaneraUserPrincipal principal,
            @PathVariable Long id) {
        // Nadie se desactiva a si mismo (se quedaria sin poder entrar). 409 antes de tocar la BD.
        if (id.equals(principal.usuarioId())) {
            return ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(new MotivoErrorResponse(MOTIVO_NO_PUEDES_DESACTIVARTE));
        }
        try {
            service.desactivar(principal.gestoriaId(), principal.usuarioId(), id);
            return ResponseEntity.noContent().build();
        } catch (UsuarioNoEncontradoException e) {
            accesoAjeno.usuario(principal.usuarioId(), principal.gestoriaId(), id, OperacionAuditada.DESACTIVAR_USUARIO);
            return ResponseEntity.notFound().build();
        }
    }

    @PostMapping("/usuarios/{id}/reactivar")
    public ResponseEntity<?> reactivar(
            @AuthenticationPrincipal GaneraUserPrincipal principal,
            @PathVariable Long id) {
        try {
            return ResponseEntity.ok(service.reactivar(principal.gestoriaId(), principal.usuarioId(), id));
        } catch (UsuarioNoEncontradoException e) {
            accesoAjeno.usuario(principal.usuarioId(), principal.gestoriaId(), id, OperacionAuditada.REACTIVAR_USUARIO);
            return ResponseEntity.notFound().build();
        }
    }
}
