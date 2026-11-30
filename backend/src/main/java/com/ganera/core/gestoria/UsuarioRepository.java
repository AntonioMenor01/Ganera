package com.ganera.core.gestoria;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface UsuarioRepository extends JpaRepository<Usuario, Long> {
    Optional<Usuario> findByEmail(String email);

    /** Usuario por id con el gestoriaId explicito (nunca findById a secas sobre un
     * GestoriaScopedEntity). Lo usa «hecho en OVZ» para cargar al usuario autenticado. */
    Optional<Usuario> findByIdAndGestoriaId(Long id, Long gestoriaId);

    /** El equipo de una gestoria (todas las personas con acceso, activas e inactivas), con el
     * gestoriaId del JWT como parametro explicito. Lo usa la gestion de usuarios (multiusuario). */
    Page<Usuario> findByGestoriaId(Long gestoriaId, Pageable pageable);

    /** ¿Existe un Usuario con este id en OTRA gestoria? Solo para auditar el acceso ajeno (T5/D3):
     * booleano, nunca la entidad, tras no encontrarlo en la propia; la respuesta sigue siendo 404 sin
     * cuerpo. Consulta NATIVA: tiene que ver filas de otra gestoria, que el gestoriaFilter (activo en
     * toda peticion) oculta a un existsBy derivado; el filtro de Hibernate no se aplica a lo nativo. */
    @Query(value = "select case when count(*) > 0 then true else false end from usuario "
            + "where id = :id and gestoria_id <> :gestoriaId", nativeQuery = true)
    boolean existsByIdAndGestoriaIdNot(@Param("id") Long id, @Param("gestoriaId") Long gestoriaId);
}
