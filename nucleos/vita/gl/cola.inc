// La cola de dibujo (v0.184.0). El juego manda cientos de dibujos por imagen y Vita3K, con cada uno, cuatro envíos de datos
// y todo su estado: en Safari cada orden de WebGL pasa a otro proceso. Aquí las funciones de estado solo apuntan lo que se
// quiere, cada dibujo apunta en la cola lo que cambia frente al anterior, y los datos de muchos dibujos van en un envío.
//
// Lo de arriba de este fichero (las funciones w_) sigue siendo la capa que habla con WebGL: sus variables dicen siempre lo
// que tendrá el contexto cuando se vacíe la cola. Toda función que no esté apuntada aquí pasa por Directa, que antes pone el
// estado al día y vacía la cola.

namespace cola {
enum Orden : uint32_t { ENABLE = 1, DISABLE, PROGRAMA, VIEWPORT, SCISSOR, COLOR, Z, Z_FUNC, CARA, FRENTE, DESPLAZAR, MEZCLA, ECUACION, PATRON_FUNC,
    PATRON_OP, PATRON_ESCRIBE, UNIDAD, TEXTURA, MUESTREADOR, CANALES, RANGO, INDICES, PUNTERO, PUNTERO_ENTERO, ATRIBUTO_SI, ATRIBUTO_NO, DIVISOR,
    CONSTANTE, CONSTANTE_ENTERA, DIBUJA, DIBUJA_VECES, DIBUJA_SUELTO, CONSTANTE_NATURAL, CONJUNTO };
}

EM_JS_DEPS(pv_gl_cola, "$webglGetUniformLocation");
EM_JS(void, pv_gl_lote, (const uint32_t *subidas, int cuantas, const uint32_t *cola, int palabras), {
    var gl = GLctx, u = HEAPU32, f = HEAPF32, p = subidas >>> 2, i, prog, ab = -1;
    for (i = 0; i < cuantas; i++, p += 3) {
        gl.bindBuffer(0x8F37, GL.buffers[u[p]]);
        gl.bufferData(0x8F37, HEAPU8, 0x88E0, u[p + 1], u[p + 2]);
    }
    p = cola >>> 2;
    var fin = p + palabras;
    while (p < fin) {
        switch (u[p]) {
            case 1: gl.enable(u[p + 1]); p += 2; break;
            case 2: gl.disable(u[p + 1]); p += 2; break;
            case 3: prog = GL.programs[u[p + 1]]; gl.useProgram(prog); gl.currentProgram = prog; p += 2; break;
            case 4: gl.viewport(u[p + 1] | 0, u[p + 2] | 0, u[p + 3], u[p + 4]); p += 5; break;
            case 5: gl.scissor(u[p + 1] | 0, u[p + 2] | 0, u[p + 3], u[p + 4]); p += 5; break;
            case 6: i = u[p + 1]; gl.colorMask(!!(i & 1), !!(i & 2), !!(i & 4), !!(i & 8)); p += 2; break;
            case 7: gl.depthMask(!!u[p + 1]); p += 2; break;
            case 8: gl.depthFunc(u[p + 1]); p += 2; break;
            case 9: gl.cullFace(u[p + 1]); p += 2; break;
            case 10: gl.frontFace(u[p + 1]); p += 2; break;
            case 11: gl.polygonOffset(f[p + 1], f[p + 2]); p += 3; break;
            case 12: gl.blendFuncSeparate(u[p + 1], u[p + 2], u[p + 3], u[p + 4]); p += 5; break;
            case 13: gl.blendEquationSeparate(u[p + 1], u[p + 2]); p += 3; break;
            case 14: gl.stencilFuncSeparate(u[p + 1], u[p + 2], u[p + 3] | 0, u[p + 4]); p += 5; break;
            case 15: gl.stencilOpSeparate(u[p + 1], u[p + 2], u[p + 3], u[p + 4]); p += 5; break;
            case 16: gl.stencilMaskSeparate(u[p + 1], u[p + 2]); p += 3; break;
            case 17: gl.activeTexture(0x84C0 + u[p + 1]); p += 2; break;
            case 18: gl.bindTexture(u[p + 1], GL.textures[u[p + 2]]); p += 3; break;
            case 19: gl.bindSampler(u[p + 1], GL.samplers[u[p + 2]]); p += 3; break;
            case 20: gl.uniform4i(webglGetUniformLocation(u[p + 1]), u[p + 2], u[p + 3], u[p + 4], u[p + 5]); p += 6; break;
            case 21: gl.bindBufferRange(0x8A11, u[p + 1], GL.buffers[u[p + 2]], u[p + 3], u[p + 4]); p += 5; break;
            case 22: gl.bindBuffer(0x8893, GL.buffers[u[p + 1]]); p += 2; break;
            case 23: if (ab != u[p + 7]) { ab = u[p + 7]; gl.bindBuffer(0x8892, GL.buffers[ab]); } gl.vertexAttribPointer(u[p + 1], u[p + 2], u[p + 3], !!u[p + 4], u[p + 5], u[p + 6]); p += 8; break;
            case 24: if (ab != u[p + 7]) { ab = u[p + 7]; gl.bindBuffer(0x8892, GL.buffers[ab]); } gl.vertexAttribIPointer(u[p + 1], u[p + 2], u[p + 3], u[p + 5], u[p + 6]); p += 8; break;
            case 25: gl.enableVertexAttribArray(u[p + 1]); p += 2; break;
            case 26: gl.disableVertexAttribArray(u[p + 1]); p += 2; break;
            case 27: gl.vertexAttribDivisor(u[p + 1], u[p + 2]); p += 3; break;
            case 28: gl.vertexAttrib4f(u[p + 1], f[p + 2], f[p + 3], f[p + 4], f[p + 5]); p += 6; break;
            case 29: gl.vertexAttribI4i(u[p + 1], u[p + 2] | 0, u[p + 3] | 0, u[p + 4] | 0, u[p + 5] | 0); p += 6; break;
            case 30: gl.drawElements(u[p + 1], u[p + 2], u[p + 3], u[p + 4]); p += 5; break;
            case 31: gl.drawElementsInstanced(u[p + 1], u[p + 2], u[p + 3], u[p + 4], u[p + 5]); p += 6; break;
            case 32: gl.drawArrays(u[p + 1], u[p + 2], u[p + 3]); p += 4; break;
            case 33: gl.vertexAttribI4ui(u[p + 1], u[p + 2], u[p + 3], u[p + 4], u[p + 5]); p += 6; break;
            case 34: gl.bindVertexArray(GL.vaos[u[p + 1]]); p += 2; break;
            default: err('pv_gl_lote: orden ' + u[p]); return;
        }
    }
});

namespace cola {
constexpr uint32_t PALABRAS = 1 << 15, SITIO = 1200, DIBUJOS_POR_LOTE = 256, NADA = ~0u;
constexpr int ATRIBUTOS = 16, RANGOS = 8;
uint32_t datos[PALABRAS], n = 0, en_cola = 0, lote = 1, ultimo = NADA;

template <typename... A>
void apunta(Orden o, A... a) {
    datos[n++] = o;
    ((datos[n++] = [](auto v) { if constexpr (std::is_floating_point_v<decltype(v)>) return std::bit_cast<uint32_t>(static_cast<float>(v)); else return static_cast<uint32_t>(v); }(a)), ...);
}

// Los datos de los dibujos: una memoria larga por búfer. Lo que va de ini a usado es de los dibujos de este lote
struct Zona {
    GLuint bufer = 0;
    uint8_t *datos = nullptr;
    size_t cabe = 0, ini = 0, usado = 0, fin = 0;
};
Zona zonas[6];
int cuantas_zonas = 0;
Zona *zona_de(GLuint b) {
    for (int i = 0; i < cuantas_zonas; i++)
        if (zonas[i].bufer == b)
            return &zonas[i];
    return nullptr;
}

constexpr GLenum CAPACIDADES[] = { GL_BLEND, GL_CULL_FACE, GL_DEPTH_TEST, GL_DITHER, GL_POLYGON_OFFSET_FILL, GL_SAMPLE_ALPHA_TO_COVERAGE, GL_SAMPLE_COVERAGE,
    GL_SCISSOR_TEST, GL_STENCIL_TEST, GL_RASTERIZER_DISCARD };
constexpr int CUANTAS = std::size(CAPACIDADES);
int cual(GLenum c) {
    for (int i = 0; i < CUANTAS; i++)
        if (CAPACIDADES[i] == c)
            return i;
    return -1;
}
// Lo que solo lleva la cola
struct Resto {
    GLenum z_func = GL_LESS, cara = GL_BACK, frente = GL_CCW;
    GLuint mezcla[4] = { GL_ONE, GL_ZERO, GL_ONE, GL_ZERO }, ecuacion[2] = { GL_FUNC_ADD, GL_FUNC_ADD };
    GLfloat desplazar[2] = { 0, 0 };
    struct {
        GLuint func[3] = { GL_ALWAYS, 0, ~0u }, op[3] = { GL_KEEP, GL_KEEP, GL_KEEP }, escribe = ~0u;
    } patron[2];
};
struct Atributo {
    bool puesto = false, entero = false;
    GLuint bufer = 0, tamano = 4, tipo = GL_FLOAT, normal = 0, paso = 0, divisor = 0;
    size_t desde = 0; // en la memoria de la zona o, en lo que tiene el contexto, en el búfer
    uint32_t lote = 0;
    bool misma_forma(const Atributo &o) const {
        return entero == o.entero && bufer == o.bufer && tamano == o.tamano && tipo == o.tipo && normal == o.normal && paso == o.paso;
    }
};
struct Atributos {
    Atributo a[ATRIBUTOS];
    GLuint indices = 0;
};
struct Rango {
    GLuint bufer = 0;
    size_t desde = 0, bytes = 0;
    uint32_t lote = 0;
};
Resto quiere, tiene;
bool q_cap[CUANTAS] = { false, false, false, true }, t_cap[CUANTAS] = { false, false, false, true };
GLint q_vista[4], q_recorte[4];
GLboolean q_mascara[4] = { 1, 1, 1, 1 }, q_mascara_z = 1;
GLuint q_programa = 0, q_unidad = 0, q_array = 0, q_uniforme = 0;
std::array<std::array<GLuint, 4>, UNIDADES> q_puestas{};
std::array<GLuint, UNIDADES> q_muestreadores{};
uint32_t q_toca = 0; // unidades en las que ha cambiado algo
std::unordered_map<GLuint, std::pair<Atributos, Atributos>> de_vao;
Atributos q_at, t_at;
// Los punteros de cada forma de vértice (v0.218.0), en su propio conjunto y siempre al principio del búfer: entre dos dibujos de
// formas distintas basta con cambiar de conjunto y sumar a los índices. En la calle comercial eran tres punteros por dibujo,
// más de la mitad de las órdenes. puesto es el que tiene el contexto: el de Vita3K (t_at) o el de una forma
struct Forma {
    GLuint conjunto = 0;
    Atributos t;
};
std::unordered_map<uint64_t, Forma> formas;
Atributos *puesto = &t_at;
constexpr size_t FORMAS = 256;
Rango q_rango[RANGOS], t_rango[RANGOS];
constexpr GLenum CLASES[4] = { GL_TEXTURE_2D, GL_TEXTURE_CUBE_MAP, GL_TEXTURE_2D_ARRAY, GL_TEXTURE_3D };

void vacia() {
    uint32_t subidas[6 * 3], s = 0;
    for (int i = 0; i < cuantas_zonas; i++) {
        Zona &z = zonas[i];
        if (z.usado <= z.ini)
            continue;
        subidas[s * 3] = z.bufer;
        subidas[s * 3 + 1] = static_cast<uint32_t>(reinterpret_cast<uintptr_t>(z.datos + z.ini));
        subidas[s * 3 + 2] = static_cast<uint32_t>(((z.usado - z.ini) + 15) & ~size_t(15));
        pv_gl.bytes += z.usado - z.ini;
        s++;
    }
    if (n || s) {
        pv_gl.lotes++;
        pv_gl.ordenes += n;
        pv_gl_lote(subidas, static_cast<int>(s), datos, static_cast<int>(n));
        bufers[GL_ARRAY_BUFFER] = bufers[GL_UNIFORM_BUFFER] = NADA; // el lote los ha movido: se vuelven a poner al pedirlos
    }
    for (int i = 0; i < cuantas_zonas; i++) {
        Zona &z = zonas[i];
        if (z.usado > z.ini)
            z.ini = z.usado & ~size_t(255); // lo del dibujo a medias empieza más allá
    }
    n = en_cola = 0;
    ultimo = NADA;
    lote++;
}

bool cambia(void *a, const void *b, size_t t) {
    if (!memcmp(a, b, t))
        return false;
    memcpy(a, b, t);
    return true;
}
// Apunta lo que cambia del estado, sin los vértices ni los datos, que son cosa de cada dibujo
void estado() {
    for (int i = 0; i < CUANTAS; i++)
        if (q_cap[i] != t_cap[i]) {
            t_cap[i] = q_cap[i];
            encendido[CAPACIDADES[i]] = q_cap[i];
            apunta(q_cap[i] ? ENABLE : DISABLE, CAPACIDADES[i]);
        }
    if (cambia(vista, q_vista, sizeof vista))
        apunta(VIEWPORT, vista[0], vista[1], vista[2], vista[3]);
    if (cambia(recorte, q_recorte, sizeof recorte))
        apunta(SCISSOR, recorte[0], recorte[1], recorte[2], recorte[3]);
    if (cambia(mascara, q_mascara, 4))
        apunta(COLOR, (mascara[0] ? 1 : 0) | (mascara[1] ? 2 : 0) | (mascara[2] ? 4 : 0) | (mascara[3] ? 8 : 0));
    if (mascara_z != q_mascara_z)
        apunta(Z, mascara_z = q_mascara_z);
    if (tiene.z_func != quiere.z_func)
        apunta(Z_FUNC, tiene.z_func = quiere.z_func);
    if (tiene.cara != quiere.cara)
        apunta(CARA, tiene.cara = quiere.cara);
    if (tiene.frente != quiere.frente)
        apunta(FRENTE, tiene.frente = quiere.frente);
    if (cambia(tiene.desplazar, quiere.desplazar, sizeof tiene.desplazar))
        apunta(DESPLAZAR, tiene.desplazar[0], tiene.desplazar[1]);
    if (cambia(tiene.mezcla, quiere.mezcla, sizeof tiene.mezcla))
        apunta(MEZCLA, tiene.mezcla[0], tiene.mezcla[1], tiene.mezcla[2], tiene.mezcla[3]);
    if (cambia(tiene.ecuacion, quiere.ecuacion, sizeof tiene.ecuacion))
        apunta(ECUACION, tiene.ecuacion[0], tiene.ecuacion[1]);
    for (int i = 0; i < 2; i++) {
        auto &t = tiene.patron[i];
        const auto &q = quiere.patron[i];
        const GLenum c = i ? GL_BACK : GL_FRONT;
        if (cambia(t.func, q.func, sizeof t.func))
            apunta(PATRON_FUNC, c, t.func[0], t.func[1], t.func[2]);
        if (cambia(t.op, q.op, sizeof t.op))
            apunta(PATRON_OP, c, t.op[0], t.op[1], t.op[2]);
        if (t.escribe != q.escribe)
            apunta(PATRON_ESCRIBE, c, t.escribe = q.escribe);
    }
    if (programa != q_programa) // siempre preparado: lo mira c_UseProgram
        apunta(PROGRAMA, programa = q_programa);
    while (q_toca) {
        const int i = std::countr_zero(q_toca);
        q_toca &= q_toca - 1;
        for (int h = 0; h < 4; h++)
            if (puestas[i][h] != q_puestas[i][h]) {
                if (unidad != static_cast<GLuint>(i))
                    apunta(UNIDAD, unidad = i);
                apunta(TEXTURA, CLASES[h], puestas[i][h] = q_puestas[i][h]);
            }
        if (muestreadores[i] != q_muestreadores[i])
            apunta(MUESTREADOR, i, muestreadores[i] = q_muestreadores[i]);
    }
}
void el_de_siempre() {
    if (puesto != &t_at) {
        puesto = &t_at;
        apunta(CONJUNTO, vao);
    }
}
// Para llamar a WebGL sin pasar por la cola
void al_dia() {
    if (n > PALABRAS - SITIO)
        vacia();
    estado();
    el_de_siempre();
    if (unidad != q_unidad)
        apunta(UNIDAD, unidad = q_unidad);
    if (n)
        vacia();
}

uint8_t *reserva(Zona &z, size_t bytes, size_t alinea, size_t *desde) {
    // Múltiplo contando desde el principio del lote, que es donde empezará el búfer (v0.218.0)
    size_t a = z.ini + (z.fin - z.ini + alinea - 1) / alinea * alinea;
    if (a + bytes > z.cabe) { // un dibujo enorme: la memoria crece (no pasa con los datos de los sombreadores)
        const size_t cabe = (a + bytes) * 2;
        z.datos = static_cast<uint8_t *>(realloc(z.datos, cabe));
        z.cabe = cabe;
    }
    z.fin = a + bytes;
    *desde = a;
    return z.datos + a;
}

void rangos() {
    for (int i = 0; i < RANGOS; i++) {
        Rango &q = q_rango[i], &t = t_rango[i];
        if (!q.bufer || !q.bytes)
            continue;
        Zona *z = zona_de(q.bufer);
        if (!z) {
            if (q.bufer != t.bufer || q.desde != t.desde || q.bytes != t.bytes) {
                t = q;
                t.lote = 0;
                apunta(RANGO, i, q.bufer, q.desde, q.bytes);
            }
            continue;
        }
        if (t.lote == lote && t.bufer == q.bufer && t.bytes == q.bytes && (t.desde == q.desde || !memcmp(z->datos + t.desde, z->datos + q.desde, q.bytes))) {
            if (t.desde != q.desde && ((q.desde + q.bytes + 15) & ~size_t(15)) >= z->fin) // lo mismo que en el dibujo anterior: no ocupa
                z->fin = q.desde;
            q.desde = t.desde;
            continue;
        }
        if (q.desde < z->ini) { // de un lote ya enviado
            size_t a;
            uint8_t *d = reserva(*z, q.bytes, 256, &a);
            memcpy(d, z->datos + q.desde, q.bytes);
            q.desde = a;
        }
        t = q;
        t.lote = lote;
        apunta(RANGO, i, q.bufer, q.desde - z->ini, q.bytes);
    }
}

// Deja en el conjunto puesto los punteros que se quieren, cada uno en su sitio
void punteros(const size_t *de) {
    for (int i = 0; i < ATRIBUTOS; i++) {
        const Atributo &q = q_at.a[i];
        Atributo &t = puesto->a[i];
        if (q.puesto != t.puesto)
            apunta(q.puesto ? ATRIBUTO_SI : ATRIBUTO_NO, i);
        if (q.puesto) {
            if (!q.misma_forma(t) || t.desde != de[i] || t.lote == 0)
                apunta(q.entero ? PUNTERO_ENTERO : PUNTERO, i, q.tamano, q.tipo, q.normal, q.paso, de[i], q.bufer);
            if (q.divisor != t.divisor)
                apunta(DIVISOR, i, q.divisor);
            t = q;
            t.desde = de[i];
            t.lote = lote;
        }
        t.puesto = q.puesto;
    }
}
// Con el conjunto de su forma, si todos los vértices empiezan en el mismo número y cabe en los índices
bool por_forma(uint32_t tope, uint32_t *suma) {
    size_t de[ATRIBUTOS];
    int64_t s = -1;
    uint64_t clave = 0x9E3779B97F4A7C15ull;
    for (int i = 0; i < ATRIBUTOS; i++) {
        const Atributo &q = q_at.a[i];
        if (!q.puesto)
            continue;
        const Zona *z = zona_de(q.bufer);
        if (!z || q.divisor || !q.paso || q.desde < z->ini)
            return false;
        const size_t d = q.desde - z->ini, k = d / q.paso;
        if (s != -1 && s != static_cast<int64_t>(k))
            return false;
        s = static_cast<int64_t>(k);
        de[i] = d % q.paso;
        for (const uint64_t x : { uint64_t(i) | uint64_t(q.tamano) << 8 | uint64_t(q.tipo) << 16 | uint64_t(q.entero) << 40 | uint64_t(q.normal) << 41, uint64_t(q.paso) | uint64_t(de[i]) << 20 | uint64_t(q.bufer) << 40 })
            clave = std::rotl((clave ^ x) * 0xFF51AFD7ED558CCDull, 29);
    }
    if (s < 0 || s > tope)
        return false;
    auto it = formas.find(clave);
    if (it == formas.end()) {
        if (formas.size() >= FORMAS)
            return false;
        it = formas.emplace(clave, Forma{}).first;
        glGenVertexArrays(1, &it->second.conjunto);
    }
    if (puesto != &it->second.t) {
        puesto = &it->second.t;
        apunta(CONJUNTO, it->second.conjunto);
    }
    punteros(de); // nada, salvo la primera vez
    *suma = static_cast<uint32_t>(s);
    return true;
}

// Los punteros de los vértices, en el conjunto de siempre. Si solo cambia por dónde empiezan, y en todos el mismo número de vértices, no se tocan: se
// devuelve cuántos hay que sumar a los índices
uint32_t vertices(uint32_t tope) {
    el_de_siempre();
    size_t de[ATRIBUTOS];
    int64_t suma = -1;
    bool vale = tope > 0;
    for (int i = 0; i < ATRIBUTOS; i++) {
        const Atributo &q = q_at.a[i], &t = t_at.a[i];
        if (!q.puesto)
            continue;
        const Zona *z = zona_de(q.bufer);
        de[i] = z ? (q.desde >= z->ini ? q.desde - z->ini : q.desde % (q.paso ? q.paso : 1)) : q.desde;
        if (!vale)
            continue;
        if (!t.puesto || !q.misma_forma(t) || q.divisor != t.divisor || (z && t.lote != lote) || de[i] < t.desde) {
            vale = false;
            continue;
        }
        const size_t d = de[i] - t.desde;
        if (!d && (suma == 0 || suma == -1)) {
            suma = 0;
            continue;
        }
        if (q.divisor || !q.paso || d % q.paso || (suma != -1 && suma != static_cast<int64_t>(d / q.paso)))
            vale = false;
        else
            suma = static_cast<int64_t>(d / q.paso);
    }
    if (vale && suma >= 0 && suma <= tope) {
        for (int i = 0; i < ATRIBUTOS; i++)
            if (!q_at.a[i].puesto && t_at.a[i].puesto) {
                t_at.a[i].puesto = false;
                apunta(ATRIBUTO_NO, i);
            }
        return static_cast<uint32_t>(suma);
    }
    for (Atributo &t : t_at.a)
        if (t.lote != lote)
            t.lote = 0; // de otro lote: el puntero se vuelve a poner
    punteros(de);
    return 0;
}

void canales() {
    const auto it = programas.find(programa);
    if (it == programas.end())
        return;
    for (Muestra &m : it->second.muestras) {
        // La textura de su clase (v0.94.1): en la misma unidad puede haber quedado puesta otra de 2D
        const auto tt = texturas.find(puestas[m.unidad][m.hueco]);
        static const GLint propio[4] = { GL_RED, GL_GREEN, GL_BLUE, GL_ALPHA };
        const GLint *c = tt == texturas.end() ? propio : tt->second.canales;
        if (!cambia(m.puesto, c, sizeof m.puesto))
            continue;
        GLuint v[4];
        for (int i = 0; i < 4; i++)
            v[i] = c[i] == GL_ZERO ? 4 : c[i] == GL_ONE ? 5 : c[i] - GL_RED;
        if (n > PALABRAS - 64)
            avisa("cola llena");
        apunta(CANALES, m.donde, v[0], v[1], v[2], v[3]);
    }
}

void hecho() {
    for (int i = 0; i < cuantas_zonas; i++)
        zonas[i].usado = zonas[i].fin;
    pv_gl.dibujos++;
    en_cola++;
}
void prepara_dibujo() {
    if (n > PALABRAS - SITIO || en_cola >= DIBUJOS_POR_LOTE)
        vacia();
    estado();
    canales();
}

template <typename I>
uint32_t mayor(const I *i, GLsizei cuantos) {
    I m = 0;
    for (GLsizei k = 0; k < cuantos; k++)
        m = std::max(m, i[k]);
    return m;
}
void dibuja(GLenum modo, GLsizei cuantos, GLenum tipo, size_t desde, GLsizei veces) {
    if (cuantos <= 0 || veces <= 0)
        return;
    prepara_dibujo();
    const uint32_t antes = n;
    rangos();
    Zona *z = zona_de(q_at.indices);
    const auto p = programas.find(programa);
    uint32_t tope = 0;
    if (z && desde >= z->ini && (p == programas.end() || !p->second.numera)) {
        if (tipo == GL_UNSIGNED_INT)
            tope = 0x7FFFFFFF;
        else if (const uint32_t m = mayor(reinterpret_cast<const uint16_t *>(z->datos + desde), cuantos); m < 0xFFFE)
            tope = 0xFFFE - m;
    }
    uint32_t suma = 0;
    if (!por_forma(tope, &suma))
        suma = vertices(tope);
    if (suma) {
        if (tipo == GL_UNSIGNED_INT)
            for (GLsizei k = 0; k < cuantos; k++)
                reinterpret_cast<uint32_t *>(z->datos + desde)[k] += suma;
        else
            for (GLsizei k = 0; k < cuantos; k++)
                reinterpret_cast<uint16_t *>(z->datos + desde)[k] += static_cast<uint16_t>(suma);
    }
    if (puesto->indices != q_at.indices) {
        apunta(INDICES, puesto->indices = q_at.indices);
        if (puesto == &t_at)
            indices_de_vao[vao] = q_at.indices;
    }
    const size_t de = z ? desde - z->ini : desde;
    const uint32_t cada = tipo == GL_UNSIGNED_INT ? 4 : tipo == GL_UNSIGNED_SHORT ? 2 : 1;
    if (veces == 1 && modo == GL_TRIANGLES && n == antes && ultimo != NADA && ultimo + 5 == n && datos[ultimo + 2] % 3 == 0 && datos[ultimo + 1] == modo && datos[ultimo + 3] == tipo
        && datos[ultimo + 4] + datos[ultimo + 2] * cada == de) {
        datos[ultimo + 2] += cuantos; // sigue al anterior con el mismo estado: el mismo dibujo
        pv_gl.unidos++;
    } else if (veces == 1) {
        ultimo = n;
        apunta(DIBUJA, modo, cuantos, tipo, de);
    } else
        apunta(DIBUJA_VECES, modo, cuantos, tipo, de, veces);
    hecho();
}
} // namespace cola

extern "C" {
// El sitio de los datos de un dibujo en su búfer (RingBuffer de Vita3K)
void *pv_gl_reserva(unsigned bufer, unsigned destino, size_t bytes, size_t alinea, size_t *desde) {
    cola::Zona *z = cola::zona_de(bufer);
    if (!z) {
        if (cola::cuantas_zonas == static_cast<int>(std::size(cola::zonas)))
            return nullptr;
        z = &cola::zonas[cola::cuantas_zonas++];
        z->bufer = bufer;
        z->cabe = destino == GL_ARRAY_BUFFER ? 8 << 20 : destino == GL_ELEMENT_ARRAY_BUFFER ? 1 << 20 : destino == GL_UNIFORM_BUFFER ? 256 << 10 : 3 << 20;
        z->datos = static_cast<uint8_t *>(malloc(z->cabe));
        // WebGL decide si un búfer es de índices la primera vez que se enlaza
        cola::al_dia();
        glBindBuffer(bufer_web(destino), bufer);
        if (destino == GL_ELEMENT_ARRAY_BUFFER)
            glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, indices_de_vao[vao]);
        else
            bufers[bufer_web(destino)] = cola::NADA;
    }
    return cola::reserva(*z, bytes, alinea, desde);
}
// Entre dibujo y dibujo: cuando una memoria va por la mitad, se vuelve a empezar
void pv_gl_dibujo_hecho() {
    using namespace cola;
    bool llena = false;
    for (int i = 0; i < cuantas_zonas; i++)
        llena |= zonas[i].fin > zonas[i].cabe / 2;
    if (!llena)
        return;
    vacia();
    std::vector<uint8_t> guarda[RANGOS];
    for (int i = 0; i < RANGOS; i++)
        if (const Zona *z = zona_de(q_rango[i].bufer))
            guarda[i].assign(z->datos + q_rango[i].desde, z->datos + q_rango[i].desde + q_rango[i].bytes);
    for (int i = 0; i < cuantas_zonas; i++)
        zonas[i].ini = zonas[i].usado = zonas[i].fin = 0;
    for (int i = 0; i < RANGOS; i++)
        if (Zona *z = zona_de(q_rango[i].bufer))
            memcpy(reserva(*z, guarda[i].size(), 256, &q_rango[i].desde), guarda[i].data(), guarda[i].size());
}
void pv_gl_vacia() { cola::al_dia(); }
}

// ------------------------------------------------------------------ lo que se apunta
static void c_Enable(GLenum c) {
    const int i = cola::cual(c);
    if (i >= 0)
        cola::q_cap[i] = true;
    else
        encendido[c] = true;
}
static void c_Disable(GLenum c) {
    const int i = cola::cual(c);
    if (i >= 0)
        cola::q_cap[i] = false;
    else
        encendido[c] = false;
}
static GLboolean c_IsEnabled(GLenum c) {
    const int i = cola::cual(c);
    return i >= 0 ? cola::q_cap[i] : encendido[c];
}
static void c_Viewport(GLint x, GLint y, GLsizei a, GLsizei b) {
    const GLint v[4] = { x, y, a, b };
    memcpy(cola::q_vista, v, sizeof v);
}
static void c_Scissor(GLint x, GLint y, GLsizei a, GLsizei b) {
    const GLint v[4] = { x, y, a, b };
    memcpy(cola::q_recorte, v, sizeof v);
}
static void c_ColorMask(GLboolean r, GLboolean g, GLboolean b, GLboolean a) {
    const GLboolean m[4] = { r, g, b, a };
    memcpy(cola::q_mascara, m, 4);
}
static void c_DepthMask(GLboolean z) { cola::q_mascara_z = z; }
static void c_DepthFunc(GLenum f) { cola::quiere.z_func = f; }
static void c_CullFace(GLenum c) { cola::quiere.cara = c; }
static void c_FrontFace(GLenum c) { cola::quiere.frente = c; }
static void c_PolygonOffset(GLfloat f, GLfloat u) {
    cola::quiere.desplazar[0] = f;
    cola::quiere.desplazar[1] = u;
}
static void c_BlendFuncSeparate(GLenum a, GLenum b, GLenum c, GLenum d) {
    const GLuint v[4] = { a, b, c, d };
    memcpy(cola::quiere.mezcla, v, sizeof v);
}
static void c_BlendFunc(GLenum a, GLenum b) { c_BlendFuncSeparate(a, b, a, b); }
static void c_BlendEquationSeparate(GLenum a, GLenum b) {
    cola::quiere.ecuacion[0] = a;
    cola::quiere.ecuacion[1] = b;
}
static void c_BlendEquation(GLenum a) { c_BlendEquationSeparate(a, a); }
static void c_StencilFuncSeparate(GLenum c, GLenum f, GLint r, GLuint m) {
    const GLuint v[3] = { f, static_cast<GLuint>(r), m };
    for (int i = 0; i < 2; i++)
        if (c == GL_FRONT_AND_BACK || c == static_cast<GLenum>(i ? GL_BACK : GL_FRONT))
            memcpy(cola::quiere.patron[i].func, v, sizeof v);
}
static void c_StencilOpSeparate(GLenum c, GLenum a, GLenum b, GLenum d) {
    const GLuint v[3] = { a, b, d };
    for (int i = 0; i < 2; i++)
        if (c == GL_FRONT_AND_BACK || c == static_cast<GLenum>(i ? GL_BACK : GL_FRONT))
            memcpy(cola::quiere.patron[i].op, v, sizeof v);
}
static void c_StencilMaskSeparate(GLenum c, GLuint m) {
    for (int i = 0; i < 2; i++)
        if (c == GL_FRONT_AND_BACK || c == static_cast<GLenum>(i ? GL_BACK : GL_FRONT))
            cola::quiere.patron[i].escribe = m;
}
static void c_StencilMask(GLuint m) { c_StencilMaskSeparate(GL_FRONT_AND_BACK, m); }
static void c_StencilFunc(GLenum f, GLint r, GLuint m) { c_StencilFuncSeparate(GL_FRONT_AND_BACK, f, r, m); }
static void c_StencilOp(GLenum a, GLenum b, GLenum c) { c_StencilOpSeparate(GL_FRONT_AND_BACK, a, b, c); }
static void c_ActiveTexture(GLenum u) { cola::q_unidad = u - GL_TEXTURE0; }
static void c_BindTexture(GLenum d, GLuint t) {
    cola::q_puestas[cola::q_unidad][hueco(d)] = t;
    cola::q_toca |= 1u << cola::q_unidad;
    if (t) {
        Textura &x = texturas[t];
        if (!x.destino)
            x.destino = d;
    }
}
static void c_BindSampler(GLuint u, GLuint s) {
    cola::q_muestreadores[u] = s;
    cola::q_toca |= 1u << u;
}
static void c_UseProgram(GLuint p) {
    cola::q_programa = p;
    if (p && !programas[p].preparado) {
        cola::al_dia();
        prepara(p);
    }
}
static void c_BindBuffer(GLenum d, GLuint b) {
    d = bufer_web(d);
    if (d == GL_ARRAY_BUFFER)
        cola::q_array = b;
    else if (d == GL_ELEMENT_ARRAY_BUFFER)
        cola::q_at.indices = b;
    else if (d == GL_UNIFORM_BUFFER)
        cola::q_uniforme = b;
    else {
        cola::al_dia();
        w_BindBuffer(d, b);
    }
}
static void c_BindBufferRange(GLenum d, GLuint i, GLuint b, GLintptr o, GLsizeiptr t) {
    if (bufer_web(d) != GL_UNIFORM_BUFFER || i >= static_cast<GLuint>(cola::RANGOS)) {
        cola::al_dia();
        w_BindBufferRange(d, i, b, o, t);
        return;
    }
    cola::q_uniforme = b;
    if (t > 0)
        cola::q_rango[i] = { b, static_cast<size_t>(o), static_cast<size_t>((t + 15) & ~15), 0 };
}
// Un búfer que no es de la cola: se enlaza de verdad
static void enlaza(GLenum d) {
    cola::al_dia();
    d = bufer_web(d);
    if (d == GL_ARRAY_BUFFER)
        w_BindBuffer(d, cola::q_array);
    else if (d == GL_UNIFORM_BUFFER)
        w_BindBuffer(d, cola::q_uniforme);
    else if (d == GL_ELEMENT_ARRAY_BUFFER) {
        w_BindBuffer(d, cola::q_at.indices);
        cola::t_at.indices = cola::q_at.indices;
    }
}
static void c_BufferData(GLenum d, GLsizeiptr t, const void *p, GLenum u) {
    enlaza(d);
    w_BufferData(d, t, p, u);
}
static void c_BufferSubData(GLenum d, GLintptr o, GLsizeiptr t, const void *p) {
    enlaza(d);
    w_BufferSubData(d, o, t, p);
}
static void c_BufferStorage(GLenum d, GLsizeiptr t, const void *p, GLbitfield b) {
    enlaza(d);
    w_BufferStorage(d, t, p, b);
}
static void *c_MapBufferRange(GLenum d, GLintptr o, GLsizeiptr t, GLbitfield a) {
    enlaza(d);
    return w_MapBufferRange(d, o, t, a);
}
static GLboolean c_UnmapBuffer(GLenum d) {
    enlaza(d);
    return w_UnmapBuffer(d);
}
static void c_GetBufferSubData(GLenum d, GLintptr o, GLsizeiptr t, void *p) {
    enlaza(d);
    w_GetBufferSubData(d, o, t, p);
}
static void c_DeleteBuffers(GLsizei n, const GLuint *b) {
    cola::al_dia();
    w_DeleteBuffers(n, b);
    for (GLsizei i = 0; i < n; i++) {
        // Su memoria, con él: solo hay sitio para las de un contexto de la consola
        if (cola::Zona *z = b[i] ? cola::zona_de(b[i]) : nullptr) {
            free(z->datos);
            *z = cola::zonas[--cola::cuantas_zonas];
            cola::zonas[cola::cuantas_zonas] = {};
        }
        for (GLuint *q : { &cola::q_array, &cola::q_uniforme, &cola::q_at.indices, &cola::t_at.indices })
            if (*q == b[i])
                *q = 0;
        for (cola::Rango &r : cola::q_rango)
            if (r.bufer == b[i])
                r = {};
        for (cola::Rango &r : cola::t_rango)
            if (r.bufer == b[i])
                r = {};
    }
}
static void c_BindVertexArray(GLuint v) {
    if (v == vao)
        return;
    cola::al_dia();
    cola::de_vao[vao] = { cola::q_at, cola::t_at };
    w_BindVertexArray(v);
    const auto it = cola::de_vao.find(v);
    if (it == cola::de_vao.end())
        cola::q_at = cola::t_at = {};
    else
        std::tie(cola::q_at, cola::t_at) = it->second;
}
static void c_DeleteVertexArrays(GLsizei n, const GLuint *v) {
    cola::al_dia();
    for (GLsizei i = 0; i < n; i++) {
        if (v[i] == vao) {
            const auto it = cola::de_vao.find(0);
            if (it == cola::de_vao.end())
                cola::q_at = cola::t_at = {};
            else
                std::tie(cola::q_at, cola::t_at) = it->second;
        }
        cola::de_vao.erase(v[i]);
    }
    w_DeleteVertexArrays(n, v);
}
static void puntero(GLuint i, GLint t, GLenum tipo, GLboolean normal, bool entero, GLsizei paso, const void *p) {
    if (i >= static_cast<GLuint>(cola::ATRIBUTOS)) {
        avisa("atributo de más", i);
        return;
    }
    cola::Atributo &a = cola::q_at.a[i];
    a.bufer = cola::q_array;
    a.tamano = t;
    a.tipo = tipo;
    a.normal = normal;
    a.entero = entero;
    a.paso = paso;
    a.desde = reinterpret_cast<size_t>(p);
}
static void c_VertexAttribPointer(GLuint i, GLint t, GLenum tipo, GLboolean normal, GLsizei paso, const void *p) { puntero(i, t, tipo, normal ? 1 : 0, false, paso, p); }
static void c_VertexAttribIPointer(GLuint i, GLint t, GLenum tipo, GLsizei paso, const void *p) { puntero(i, t, tipo, 0, true, paso, p); }
static void c_EnableVertexAttribArray(GLuint i) {
    if (i < static_cast<GLuint>(cola::ATRIBUTOS))
        cola::q_at.a[i].puesto = true;
}
static void c_DisableVertexAttribArray(GLuint i) {
    if (i < static_cast<GLuint>(cola::ATRIBUTOS))
        cola::q_at.a[i].puesto = false;
}
static void c_VertexAttribDivisor(GLuint i, GLuint d) {
    if (i < static_cast<GLuint>(cola::ATRIBUTOS))
        cola::q_at.a[i].divisor = d;
}
template <typename T>
static void constante(cola::Orden o, GLuint i, const T *v) {
    if (cola::n > cola::PALABRAS - cola::SITIO)
        cola::vacia();
    cola::apunta(o, i, v[0], v[1], v[2], v[3]);
}
static void c_VertexAttrib4fv(GLuint i, const GLfloat *v) { constante(cola::CONSTANTE, i, v); }
static void c_VertexAttribI4iv(GLuint i, const GLint *v) { constante(cola::CONSTANTE_ENTERA, i, v); }
static void c_VertexAttribI4uiv(GLuint i, const GLuint *v) { constante(cola::CONSTANTE_NATURAL, i, v); }
static void c_DrawElements(GLenum m, GLsizei n, GLenum t, const void *i) { cola::dibuja(m, n, t, reinterpret_cast<size_t>(i), 1); }
static void c_DrawElementsBaseVertex(GLenum m, GLsizei n, GLenum t, const void *i, GLint base) {
    if (base)
        avisa("vértice de partida", base);
    c_DrawElements(m, n, t, i);
}
static void c_DrawElementsInstancedBaseVertex(GLenum m, GLsizei n, GLenum t, const void *i, GLsizei veces, GLint base) {
    if (base)
        avisa("vértice de partida", base);
    cola::dibuja(m, n, t, reinterpret_cast<size_t>(i), veces);
}
static void c_DrawArrays(GLenum m, GLint p, GLsizei n) {
    cola::prepara_dibujo();
    cola::rangos();
    cola::vertices(0);
    cola::apunta(cola::DIBUJA_SUELTO, m, p, n);
    cola::hecho();
}
static void c_MultiDrawArrays(GLenum m, const GLint *p, const GLsizei *n, GLsizei veces) {
    for (GLsizei i = 0; i < veces; i++)
        c_DrawArrays(m, p[i], n[i]);
}
static void c_DeleteTextures(GLsizei n, const GLuint *t) {
    cola::al_dia();
    w_DeleteTextures(n, t);
    cola::q_puestas = puestas;
}
static void c_DeleteProgram(GLuint p) {
    cola::al_dia();
    w_DeleteProgram(p);
    if (cola::q_programa == p)
        cola::q_programa = 0;
}
// Vita3K repite los ajustes de una textura cada vez que la pone: los que ya tiene no vacían la cola
static void c_TexParameteri(GLenum d, GLenum n, GLint v) {
    Textura &t = texturas[cola::q_puestas[cola::q_unidad][hueco(d)]];
    switch (n) {
    case GL_TEXTURE_SWIZZLE_R:
    case GL_TEXTURE_SWIZZLE_G:
    case GL_TEXTURE_SWIZZLE_B:
    case GL_TEXTURE_SWIZZLE_A: t.canales[n - GL_TEXTURE_SWIZZLE_R] = v; return; // lo mira cada dibujo
    case TEXTURE_SRGB_DECODE: t.srgb = v; return;
    case TEXTURE_LOD_BIAS: return;
    case GL_TEXTURE_WRAP_S: if (t.s == envoltura(v)) return; break;
    case GL_TEXTURE_WRAP_T: if (t.t == envoltura(v)) return; break;
    case GL_TEXTURE_MIN_FILTER: if (t.min == v) return; break;
    case GL_TEXTURE_MAG_FILTER: if (t.mag == v) return; break;
    case GL_TEXTURE_MAX_LEVEL: if (t.max_nivel == v) return; break;
    case GL_TEXTURE_MIN_LOD: if (t.lod_min == v) return; break;
    default: break;
    }
    cola::al_dia();
    w_TexParameteri(d, n, v);
}
static void c_TexParameterf(GLenum d, GLenum n, GLfloat v) {
    if (n == TEXTURE_LOD_BIAS || (n == GL_TEXTURE_MAX_ANISOTROPY_EXT && texturas[cola::q_puestas[cola::q_unidad][hueco(d)]].aniso == v))
        return;
    cola::al_dia();
    w_TexParameterf(d, n, v);
}
static void c_TexParameteriv(GLenum d, GLenum n, const GLint *v) {
    if (n == TEXTURE_SWIZZLE_RGBA)
        memcpy(texturas[cola::q_puestas[cola::q_unidad][hueco(d)]].canales, v, 4 * sizeof(GLint));
    else if (n != TEXTURE_BORDER_COLOR)
        c_TexParameteri(d, n, *v);
}
static void c_GetIntegerv(GLenum n, GLint *v) {
    switch (n) {
    case GL_ACTIVE_TEXTURE: *v = static_cast<GLint>(GL_TEXTURE0 + cola::q_unidad); return;
    case GL_CURRENT_PROGRAM: *v = static_cast<GLint>(cola::q_programa); return;
    case GL_TEXTURE_BINDING_2D: *v = static_cast<GLint>(cola::q_puestas[cola::q_unidad][0]); return;
    case GL_TEXTURE_BINDING_CUBE_MAP: *v = static_cast<GLint>(cola::q_puestas[cola::q_unidad][1]); return;
    case GL_TEXTURE_BINDING_2D_ARRAY: *v = static_cast<GLint>(cola::q_puestas[cola::q_unidad][2]); return;
    case GL_SAMPLER_BINDING: *v = static_cast<GLint>(cola::q_muestreadores[cola::q_unidad]); return;
    case GL_ARRAY_BUFFER_BINDING: *v = static_cast<GLint>(cola::q_array); return;
    case GL_ELEMENT_ARRAY_BUFFER_BINDING: *v = static_cast<GLint>(cola::q_at.indices); return;
    case GL_UNIFORM_BUFFER_BINDING: *v = static_cast<GLint>(cola::q_uniforme); return;
    case GL_VIEWPORT: memcpy(v, cola::q_vista, sizeof cola::q_vista); return;
    case GL_SCISSOR_BOX: memcpy(v, cola::q_recorte, sizeof cola::q_recorte); return;
    case GL_BLEND_SRC_RGB: *v = cola::quiere.mezcla[0]; return;
    case GL_BLEND_DST_RGB: *v = cola::quiere.mezcla[1]; return;
    case GL_BLEND_SRC_ALPHA: *v = cola::quiere.mezcla[2]; return;
    case GL_BLEND_DST_ALPHA: *v = cola::quiere.mezcla[3]; return;
    case GL_BLEND_EQUATION_RGB: *v = cola::quiere.ecuacion[0]; return;
    case GL_BLEND_EQUATION_ALPHA: *v = cola::quiere.ecuacion[1]; return;
    case GL_DEPTH_FUNC: *v = cola::quiere.z_func; return;
    case GL_CULL_FACE_MODE: *v = cola::quiere.cara; return;
    case GL_FRONT_FACE: *v = cola::quiere.frente; return;
    default: cola::al_dia(); w_GetIntegerv(n, v);
    }
}
static void c_GetBooleanv(GLenum n, GLboolean *v) {
    if (n == GL_COLOR_WRITEMASK)
        memcpy(v, cola::q_mascara, 4);
    else if (n == GL_DEPTH_WRITEMASK)
        *v = cola::q_mascara_z;
    else {
        cola::al_dia();
        w_GetBooleanv(n, v);
    }
}

// Todo lo demás: antes, el estado al día y la cola vacía
template <auto F>
struct Directa;
template <typename R, typename... A, R (*F)(A...)>
struct Directa<F> {
    static R f(A... a) {
        cola::al_dia();
        return F(a...);
    }
};
