package com.ganera.core.gestoria;

import com.ganera.core.shared.auditoria.AccionAuditoria;
import com.ganera.core.shared.auditoria.Actor;
import com.ganera.core.shared.auditoria.AuditoriaService;
import com.ganera.core.shared.auditoria.Clave;
import com.ganera.core.shared.auditoria.DatosAuditoria;
import com.ganera.core.shared.auditoria.EntidadAuditada;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.util.Base64;

/**
 * Gestion del equipo de una gestoria (multiusuario). Toda consulta lleva el gestoriaId del JWT como
 * parametro explicito (findByGestoriaId / findByIdAndGestoriaId), nunca findById a secas sobre un
 * GestoriaScopedEntity ni el filtro ambiente.
 *
 * <p>Sin roles todavia (como el resto de la app: cualquier Usuario opera en toda su gestoria); esto solo
 * da de alta/baja a las personas con acceso. La contrasena se genera temporal y se guarda SOLO hasheada;
 * se devuelve en claro UNA vez (en memoria, al crear) para que el gestor la comunique, nunca en auditoria
 * ni en logs. Un email duplicado (UNIQUE global) se detecta por la violacion del constraint en
 * saveAndFlush, sin consulta previa: la DataIntegrityViolationException propaga fuera del @Transactional
 * (rollback limpio) y la captura el controlador (409), igual que ContactoService.
 *
 * <p>Auditoria: crear -> USUARIO_CREADO; desactivar -> USUARIO_DESACTIVADO; reactivar -> USUARIO_REACTIVADO.
 * Las operaciones idempotentes que no cambian nada (desactivar uno ya inactivo, reactivar uno ya activo)
 * NO dejan fila. El actor es el usuario del JWT (lo pasa el controlador).
 */
@Service
public class GestionUsuariosService {

    /** 18 bytes de SecureRandom en base64url -> 24 caracteres (~144 bits), igual criterio que el alta automatica. */
    static final int BYTES_PASSWORD = 18;
    private static final SecureRandom RNG = new SecureRandom();

    private final UsuarioRepository usuarioRepository;
    private final GestoriaRepository gestoriaRepository;
    private final PasswordEncoder passwordEncoder;
    private final AuditoriaService auditoriaService;

    public GestionUsuariosService(UsuarioRepository usuarioRepository, GestoriaRepository gestoriaRepository,
                                  PasswordEncoder passwordEncoder, AuditoriaService auditoriaService) {
        this.usuarioRepository = usuarioRepository;
        this.gestoriaRepository = gestoriaRepository;
        this.passwordEncoder = passwordEncoder;
        this.auditoriaService = auditoriaService;
    }

    @Transactional(readOnly = true)
    public Page<UsuarioResponse> listar(Long gestoriaId, Pageable pageable) {
        return usuarioRepository.findByGestoriaId(gestoriaId, pageable).map(UsuarioResponse::from);
    }

    @Transactional
    public UsuarioCreadoResponse crear(Long gestoriaId, Long actorId, String nombre, String email) {
        String passwordTemporal = generarPasswordTemporal();
        Usuario usuario = new Usuario();
        usuario.setGestoria(gestoriaRepository.getReferenceById(gestoriaId));
        usuario.setNombre(nombre);
        usuario.setEmail(email);
        usuario.setPasswordHash(passwordEncoder.encode(passwordTemporal));
        usuario.setActivo(true);
        // UNIQUE(email) global -> DataIntegrityViolationException fuera del @Transactional (rollback) -> 409.
        usuarioRepository.saveAndFlush(usuario);
        auditoriaService.registrar(AccionAuditoria.USUARIO_CREADO, gestoriaId, Actor.usuario(actorId),
                EntidadAuditada.USUARIO, usuario.getId(), null, DatosAuditoria.con(Clave.ACTIVO, Boolean.TRUE));
        return UsuarioCreadoResponse.from(usuario, passwordTemporal);
    }

    /** Baja logica, idempotente: conserva la persona y su historial. Desactivar uno ya inactivo no cambia
     * nada -> sin fila. El controlador ya impide que alguien se desactive a si mismo. */
    @Transactional
    public void desactivar(Long gestoriaId, Long actorId, Long usuarioId) {
        Usuario usuario = buscar(gestoriaId, usuarioId);
        if (!usuario.isActivo()) {
            return;
        }
        usuario.setActivo(false);
        usuarioRepository.save(usuario);
        auditoriaService.registrar(AccionAuditoria.USUARIO_DESACTIVADO, gestoriaId, Actor.usuario(actorId),
                EntidadAuditada.USUARIO, usuario.getId(),
                DatosAuditoria.con(Clave.ACTIVO, true), DatosAuditoria.con(Clave.ACTIVO, false));
    }

    /** Idempotente: reactivar uno ya activo no cambia nada -> sin fila. */
    @Transactional
    public UsuarioResponse reactivar(Long gestoriaId, Long actorId, Long usuarioId) {
        Usuario usuario = buscar(gestoriaId, usuarioId);
        if (!usuario.isActivo()) {
            usuario.setActivo(true);
            usuarioRepository.save(usuario);
            auditoriaService.registrar(AccionAuditoria.USUARIO_REACTIVADO, gestoriaId, Actor.usuario(actorId),
                    EntidadAuditada.USUARIO, usuario.getId(),
                    DatosAuditoria.con(Clave.ACTIVO, false), DatosAuditoria.con(Clave.ACTIVO, true));
        }
        return UsuarioResponse.from(usuario);
    }

    private Usuario buscar(Long gestoriaId, Long usuarioId) {
        return usuarioRepository.findByIdAndGestoriaId(usuarioId, gestoriaId)
                .orElseThrow(UsuarioNoEncontradoException::new);
    }

    /** Contrasena temporal aleatoria segura (base64url, sin relleno). Nunca se persiste en claro. */
    static String generarPasswordTemporal() {
        byte[] bytes = new byte[BYTES_PASSWORD];
        RNG.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
}
