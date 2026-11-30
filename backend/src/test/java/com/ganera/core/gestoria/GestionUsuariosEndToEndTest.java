package com.ganera.core.gestoria;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ganera.core.auth.LoginRequest;
import com.ganera.core.auth.LoginResponse;
import com.ganera.core.facturacion.SuscripcionRepository;
import com.ganera.core.onboarding.OnboardingRequest;
import com.ganera.core.onboarding.OnboardingResponse;
import com.ganera.core.shared.auditoria.AccionAuditoria;
import com.ganera.core.shared.auditoria.ActorTipo;
import com.ganera.core.shared.auditoria.Auditoria;
import com.ganera.core.shared.auditoria.AuditoriaRepository;
import com.ganera.core.shared.auditoria.EntidadAuditada;
import com.ganera.core.shared.auditoria.GuardiaDmlExtension;
import com.ganera.core.shared.auditoria.LimpiezaAuditoria;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * E2E real (servidor embebido + TestRestTemplate) de la gestion del equipo (multiusuario): GET/POST
 * /usuarios, DELETE /usuarios/{id} (desactivar) y POST /usuarios/{id}/reactivar. Dos gestorias con su JWT:
 * comprueba el alta (201 + contrasena temporal, sin el hash), el aislamiento multi-tenant (B no ve ni
 * puede tocar al equipo de A), el email duplicado (409), que nadie se desactiva a si mismo (409), la
 * baja/alta logica con su auditoria, y que sin token no se puede.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ExtendWith(GuardiaDmlExtension.class)
class GestionUsuariosEndToEndTest {

    private static final String SECRETO_ONBOARDING = "test-onboarding-secret";

    @Autowired
    private TestRestTemplate restTemplate;
    @Autowired
    private ObjectMapper objectMapper;
    @Autowired
    private UsuarioRepository usuarioRepository;
    @Autowired
    private SuscripcionRepository suscripcionRepository;
    @Autowired
    private GestoriaRepository gestoriaRepository;
    @Autowired
    private AuditoriaRepository auditoriaRepository;
    @Autowired
    private JdbcTemplate jdbcTemplate;

    private String tokenA;
    private String tokenB;
    private Long gestoriaIdA;
    private Long gestoriaIdB;
    private Long usuarioIdA;

    @BeforeEach
    void preparar() {
        onboarding("Gestoria Equipo A", "equipoA@test.com");
        onboarding("Gestoria Equipo B", "equipoB@test.com");
        tokenA = login("equipoA@test.com");
        tokenB = login("equipoB@test.com");
        Usuario a = usuarioRepository.findByEmail("equipoA@test.com").orElseThrow();
        usuarioIdA = a.getId();
        gestoriaIdA = a.getGestoria().getId();
        gestoriaIdB = usuarioRepository.findByEmail("equipoB@test.com").orElseThrow().getGestoria().getId();
        // El onboarding/login dejan auditoria: se borra para que cada test parta de cero y las
        // afirmaciones de «una fila»/«ninguna» sean exactas. Es setup (antes de armar la GuardiaDml).
        LimpiezaAuditoria.borrar(jdbcTemplate);
    }

    @AfterEach
    void limpiar() {
        LimpiezaAuditoria.borrar(jdbcTemplate);
        suscripcionRepository.deleteAll();
        usuarioRepository.deleteAll();
        gestoriaRepository.deleteAll();
    }

    @Test
    void altaDevuelve201ConContrasenaTemporalYSinElHashYAuditaUsuarioCreado() throws Exception {
        ResponseEntity<String> respuesta = crear(tokenA, " Lucía Gil ", " Lucia@Gestoria.com ");
        assertThat(respuesta.getStatusCode().value()).isEqualTo(201);

        JsonNode creado = objectMapper.readTree(respuesta.getBody());
        assertThat(creado.get("nombre").asText()).isEqualTo("Lucía Gil");
        // El email se normaliza (recortado y en minusculas).
        assertThat(creado.get("email").asText()).isEqualTo("lucia@gestoria.com");
        assertThat(creado.get("activo").asBoolean()).isTrue();
        assertThat(creado.get("id").asLong()).isPositive();
        // Devuelve la contrasena temporal UNA vez, NUNCA el hash.
        assertThat(creado.get("passwordTemporal").asText()).isNotBlank();
        assertThat(respuesta.getBody()).doesNotContain("passwordHash").doesNotContain("password_hash");

        // Aislamiento: la gestoria B no ve al nuevo compañero de A.
        assertThat(emailsDe(tokenB)).doesNotContain("lucia@gestoria.com");

        // Auditoria: EXACTAMENTE una fila USUARIO_CREADO en A (actor USUARIO del JWT), NINGUNA en B.
        List<Auditoria> filasA = auditoriaRepository.findByGestoriaIdOrderByIdAsc(gestoriaIdA);
        assertThat(filasA).hasSize(1);
        Auditoria fila = filasA.get(0);
        assertThat(fila.getAccion()).isEqualTo(AccionAuditoria.USUARIO_CREADO);
        assertThat(fila.getActorTipo()).isEqualTo(ActorTipo.USUARIO);
        assertThat(fila.getUsuarioId()).isEqualTo(usuarioIdA);
        assertThat(fila.getEntidadTipo()).isEqualTo(EntidadAuditada.USUARIO);
        assertThat(fila.getEntidadId()).isEqualTo(creado.get("id").asLong());
        // La contrasena NUNCA va a auditoria.
        assertThat(fila.getDespues()).doesNotContain(creado.get("passwordTemporal").asText());
        assertThat(auditoriaRepository.findByGestoriaIdOrderByIdAsc(gestoriaIdB)).isEmpty();
    }

    @Test
    void elListadoDevuelveSoloElEquipoDeLaPropiaGestoria() throws Exception {
        assertThat(crear(tokenA, "Compañero A", "companeroA@test.com").getStatusCode().value()).isEqualTo(201);

        // A ve a su usuario del onboarding + el compañero; B solo ve al suyo del onboarding. El email del
        // compañero se guarda en minúsculas (lo normaliza el alta); el del onboarding va tal cual.
        assertThat(emailsDe(tokenA)).containsExactlyInAnyOrder("equipoA@test.com", "companeroa@test.com");
        assertThat(emailsDe(tokenB)).containsExactly("equipoB@test.com");
    }

    @Test
    void desactivarYReactivarDejanSusFilasDeAuditoria() throws Exception {
        long idCompanero = objectMapper.readTree(crear(tokenA, "Compa", "compa@test.com").getBody()).get("id").asLong();

        ResponseEntity<String> baja = delete(tokenA, idCompanero);
        assertThat(baja.getStatusCode().value()).isEqualTo(204);
        ResponseEntity<String> alta = post(tokenA, "/usuarios/" + idCompanero + "/reactivar");
        assertThat(alta.getStatusCode().value()).isEqualTo(200);
        assertThat(objectMapper.readTree(alta.getBody()).get("activo").asBoolean()).isTrue();

        assertThat(auditoriaRepository.findByGestoriaIdOrderByIdAsc(gestoriaIdA))
                .extracting(Auditoria::getAccion)
                .containsExactly(AccionAuditoria.USUARIO_CREADO, AccionAuditoria.USUARIO_DESACTIVADO,
                        AccionAuditoria.USUARIO_REACTIVADO);
    }

    @Test
    void nadieSeDesactivaASiMismoDa409SinAuditar() throws Exception {
        ResponseEntity<String> respuesta = delete(tokenA, usuarioIdA);
        assertThat(respuesta.getStatusCode().value()).isEqualTo(409);
        assertThat(motivo(respuesta)).isEqualTo(UsuarioController.MOTIVO_NO_PUEDES_DESACTIVARTE);
        // El usuario del onboarding sigue activo y no hay ninguna fila (el 409 es previo a la BD).
        assertThat(usuarioRepository.findById(usuarioIdA).orElseThrow().isActivo()).isTrue();
        assertThat(auditoriaRepository.findByGestoriaIdOrderByIdAsc(gestoriaIdA)).isEmpty();
    }

    @Test
    void emailDuplicadoDa409YNoDejaFilaExtra() throws Exception {
        assertThat(crear(tokenA, "Primero", "repetido@test.com").getStatusCode().value()).isEqualTo(201);
        ResponseEntity<String> repetido = crear(tokenA, "Otro", "repetido@test.com");
        assertThat(repetido.getStatusCode().value()).isEqualTo(409);
        assertThat(motivo(repetido)).isEqualTo(UsuarioController.MOTIVO_EMAIL_EN_USO);
        // Solo la fila del alta valida; el 409 (rollback) no deja constancia.
        assertThat(auditoriaRepository.findByGestoriaIdOrderByIdAsc(gestoriaIdA))
                .extracting(Auditoria::getAccion)
                .containsExactly(AccionAuditoria.USUARIO_CREADO);
    }

    @Test
    void emailInvalidoDa400() throws Exception {
        ResponseEntity<String> respuesta = crear(tokenA, "Sin arroba", "noesunemail");
        assertThat(respuesta.getStatusCode().value()).isEqualTo(400);
        assertThat(motivo(respuesta)).isEqualTo(UsuarioController.MOTIVO_EMAIL_INVALIDO);
        assertThat(auditoriaRepository.findByGestoriaIdOrderByIdAsc(gestoriaIdA)).isEmpty();
    }

    @Test
    void desactivarUsuarioDeOtraGestoriaDa404YDejaAccesoOtraGestoria() throws Exception {
        long idCompaneroB = objectMapper.readTree(crear(tokenB, "Compa de B", "compaB@test.com").getBody())
                .get("id").asLong();

        // A intenta desactivar a un usuario de B: 404 byte a byte igual al de uno inexistente.
        ResponseEntity<String> respuesta = delete(tokenA, idCompaneroB);
        assertThat(respuesta.getStatusCode().value()).isEqualTo(404);
        assertThat(respuesta.getBody()).isNull();

        // En A queda una fila ACCESO_OTRA_GESTORIA (actor de A, entidad USUARIO con el id ajeno), nunca el
        // gestoria_id de B; B conserva su USUARIO_CREADO y el compañero sigue activo.
        List<Auditoria> filasA = auditoriaRepository.findByGestoriaIdOrderByIdAsc(gestoriaIdA);
        assertThat(filasA).extracting(Auditoria::getAccion).containsExactly(AccionAuditoria.ACCESO_OTRA_GESTORIA);
        assertThat(filasA.get(0).getEntidadTipo()).isEqualTo(EntidadAuditada.USUARIO);
        assertThat(filasA.get(0).getUsuarioId()).isEqualTo(usuarioIdA);
        assertThat(auditoriaRepository.findByGestoriaIdOrderByIdAsc(gestoriaIdB))
                .extracting(Auditoria::getAccion).containsExactly(AccionAuditoria.USUARIO_CREADO);
        assertThat(usuarioRepository.findById(idCompaneroB).orElseThrow().isActivo()).isTrue();
    }

    @Test
    void sinTokenNoSePuedeListarNiCrear() {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        ResponseEntity<String> lista = restTemplate.exchange(
                "/usuarios", HttpMethod.GET, new HttpEntity<>(headers), String.class);
        assertThat(lista.getStatusCode().value()).isBetween(401, 403);
        ResponseEntity<String> alta = restTemplate.exchange(
                "/usuarios", HttpMethod.POST,
                new HttpEntity<>(new CrearUsuarioRequest("Sin sesión", "x@test.com"), headers), String.class);
        assertThat(alta.getStatusCode().value()).isBetween(401, 403);
    }

    // --- helpers -----------------------------------------------------------------------------

    private ResponseEntity<String> crear(String token, String nombre, String email) {
        HttpHeaders headers = cabeceras(token);
        return restTemplate.exchange("/usuarios", HttpMethod.POST,
                new HttpEntity<>(new CrearUsuarioRequest(nombre, email), headers), String.class);
    }

    private ResponseEntity<String> delete(String token, long id) {
        return restTemplate.exchange("/usuarios/" + id, HttpMethod.DELETE,
                new HttpEntity<>(cabeceras(token)), String.class);
    }

    private ResponseEntity<String> post(String token, String ruta) {
        return restTemplate.exchange(ruta, HttpMethod.POST, new HttpEntity<>(cabeceras(token)), String.class);
    }

    private List<String> emailsDe(String token) throws Exception {
        ResponseEntity<String> respuesta = restTemplate.exchange(
                "/usuarios?size=100", HttpMethod.GET, new HttpEntity<>(cabeceras(token)), String.class);
        assertThat(respuesta.getStatusCode().value()).isEqualTo(200);
        JsonNode content = objectMapper.readTree(respuesta.getBody()).get("content");
        List<String> emails = new ArrayList<>();
        content.forEach(fila -> emails.add(fila.get("email").asText()));
        return emails;
    }

    private HttpHeaders cabeceras(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.APPLICATION_JSON);
        return headers;
    }

    private String motivo(ResponseEntity<String> respuesta) throws Exception {
        return objectMapper.readTree(respuesta.getBody()).get("motivo").asText();
    }

    private void onboarding(String nombreGestoria, String email) {
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Internal-Secret", SECRETO_ONBOARDING);
        ResponseEntity<OnboardingResponse> respuesta = restTemplate.postForEntity(
                "/internal/onboarding/gestoria",
                new HttpEntity<>(new OnboardingRequest(nombreGestoria, email, "password123", "Usuario"), headers),
                OnboardingResponse.class);
        assertThat(respuesta.getStatusCode().value()).isEqualTo(200);
    }

    private String login(String email) {
        ResponseEntity<LoginResponse> respuesta = restTemplate.postForEntity(
                "/auth/login", new LoginRequest(email, "password123"), LoginResponse.class);
        return respuesta.getBody().token();
    }
}
