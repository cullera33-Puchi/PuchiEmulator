// La memoria de la consola en WebAssembly (sustituye a vita3k/mem/src/mem.cpp).
//
// Vita3K reserva los 4 GB de direcciones y protege páginas con el sistema. Aquí no hay ni una cosa ni la otra:
// la memoria es una ventana de PUCHI_MASCARA + 1 bytes al final del montón, y cada dirección de la consola va
// a «dirección y máscara». Las zonas de la consola están colocadas para no pisarse dentro de la ventana
// (kernel/memory.h). Lo que el juego no toca no se escribe nunca, para que el iPhone no lo cuente.
#include <mem/functions.h>
#include <mem/ptr.h>
#include <mem/state.h>

#include <util/align.h>
#include <util/log.h>

#include <algorithm>
#include <cassert>
#include <cstring>
#include <unistd.h>

static constexpr uint32_t PAGINAS = 1u << 20; // las de los 4 GB de direcciones
static uint8_t *ventana = nullptr;
// Páginas escritas alguna vez desde que se reservó la ventana: solo esas hay que limpiar al reservarlas otra vez
static uint8_t usadas[(PUCHI_MASCARA + 1u) / GUEST_PAGE_SIZE];

extern "C" uint8_t *puchi_ventana() { return ventana; }

bool init(MemState &state, const bool) {
    state.host_page_size = GUEST_PAGE_SIZE;
    state.invalid_access_logged.clear();
    if (!ventana) {
        // Directamente del final del montón: malloc la limpiaría entera
        uint8_t *fin = static_cast<uint8_t *>(sbrk(0));
        const uintptr_t resto = reinterpret_cast<uintptr_t>(fin) & 0xFFFFu;
        if (resto)
            sbrk(0x10000 - resto);
        // Un acceso del código traducido puede salirse hasta 64 KB de la ventana, por arriba o por abajo
        sbrk(0x10000);
        void *p = sbrk(PUCHI_MASCARA + 1u);
        sbrk(0x10000);
        if (p == reinterpret_cast<void *>(-1)) {
            LOG_CRITICAL("No hay memoria para la ventana de la consola");
            return false;
        }
        ventana = static_cast<uint8_t *>(p);
    }
    state.memory = Memory(ventana, [](uint8_t *) {});
    state.alloc_table = AllocPageTable(new AllocMemPage[PAGINAS]);
    std::memset(state.alloc_table.get(), 0, sizeof(AllocMemPage) * PAGINAS);
    state.allocator.set_maximum(PAGINAS);
    state.pages = std::make_unique<std::atomic<uint8_t>[]>(PAGINAS);
    state.use_page_table = false;
    // Página nula: nunca se da al juego
    state.allocator.allocate_at(0, 1);
    state.alloc_table[0].allocated = 1;
    state.alloc_table[0].size = 1;
    // Los accesos a nulo caen en las primeras páginas de la zona de 0x80000000, que son del bloque del temporizador y nadie usa
    return true;
}

static bool guest_may(const MemState &state, uint32_t first, uint32_t end, MemPerm access) {
    const auto needed = static_cast<uint8_t>(access);
    for (uint32_t p = first; p < end; p++)
        if ((state.pages[p].load(std::memory_order_relaxed) & needed) != needed)
            return false;
    return true;
}

static void set_guest_perm(MemState &state, uint32_t first, uint32_t count, MemPerm perm) {
    for (uint32_t p = first; p < first + count; p++)
        state.pages[p].store(static_cast<uint8_t>(perm), std::memory_order_relaxed);
}

bool is_valid_addr(const MemState &state, Address addr) {
    const uint32_t p = addr / GUEST_PAGE_SIZE;
    return addr && guest_may(state, p, p + 1, MemPerm::ReadOnly);
}

static bool guest_may_len(const MemState &state, Address addr, uint32_t len, MemPerm access) {
    if (len == 0)
        return true;
    if (addr < GUEST_PAGE_SIZE)
        return false;
    const uint64_t end = static_cast<uint64_t>(addr) + len;
    if (end > (UINT64_C(1) << 32))
        return false;
    return guest_may(state, addr / GUEST_PAGE_SIZE, static_cast<uint32_t>((end + GUEST_PAGE_SIZE - 1) / GUEST_PAGE_SIZE), access);
}

bool is_valid_addr_len(const MemState &state, Address addr, uint32_t len) { return guest_may_len(state, addr, len, MemPerm::ReadOnly); }
bool is_writable_addr_len(const MemState &state, Address addr, uint32_t len) { return guest_may_len(state, addr, len, MemPerm::ReadWrite); }
uint32_t host_run_len(const MemState &, Address, uint32_t size) { return size; }

bool copy_from_guest(const MemState &state, void *dst, Address src, uint32_t size) {
    if (!is_valid_addr_len(state, src, size))
        return false;
    if (size)
        std::memcpy(dst, Ptr<const uint8_t>(src).get(state), size);
    return true;
}

bool copy_to_guest(const MemState &state, Address dst, const void *src, uint32_t size) {
    for (uint32_t hecho = 0; hecho < size;) {
        const Address addr = dst + hecho;
        const uint32_t n = std::min(size - hecho, GUEST_PAGE_SIZE - addr % GUEST_PAGE_SIZE);
        if (!is_writable_addr_len(state, addr, n))
            return false;
        std::memcpy(Ptr<uint8_t>(addr).get(state), static_cast<const uint8_t *>(src) + hecho, n);
        hecho += n;
    }
    return true;
}

int strncpy_from_guest(const MemState &state, char *dst, Address src, uint32_t max) {
    for (uint32_t hecho = 0; hecho < max;) {
        const Address addr = src + hecho;
        const uint32_t n = std::min(max - hecho, GUEST_PAGE_SIZE - addr % GUEST_PAGE_SIZE);
        if (!is_valid_addr_len(state, addr, n))
            return -1;
        std::memcpy(dst + hecho, Ptr<const char>(addr).get(state), n);
        if (const void *fin = std::memchr(dst + hecho, '\0', n))
            return static_cast<int>(static_cast<const char *>(fin) - dst);
        hecho += n;
    }
    return static_cast<int>(max);
}

bool read_guest(MemState &state, void *dst, Address src, uint32_t size) { return copy_from_guest(state, dst, src, size); }

bool write_guest(MemState &state, Address dst, const void *src, uint32_t size) {
    if (!is_valid_addr_len(state, dst, size))
        return false;
    if (size)
        std::memcpy(Ptr<uint8_t>(dst).get(state), src, size);
    return true;
}

// Sin protección de páginas: quien la pide para saber si algo ha cambiado tiene que comprobarlo de otra forma
void notify_write_access(uint8_t *) noexcept {}
bool add_protect(MemState &, Address, const uint32_t, const MemPerm, const ProtectCallback &, const ProtectResolveCallback &) { return false; }
void remove_protect(MemState &, Address, uint32_t) {}
bool is_protecting(MemState &, Address) { return false; }
void add_external_mapping(MemState &, Address, uint32_t, uint8_t *) {}
void remove_external_mapping(MemState &, uint8_t *, uint32_t) {}

static Address alloc_inner(MemState &state, uint32_t first, uint32_t count, std::string_view) {
    if (count == 0)
        return 0;
    // Dos zonas distintas de la consola no pueden caer en el mismo sitio de la ventana
    const uint32_t zona = first / ((PUCHI_MASCARA + 1u) / 2 / GUEST_PAGE_SIZE);
    const uint32_t zona_fin = (first + count - 1) / ((PUCHI_MASCARA + 1u) / 2 / GUEST_PAGE_SIZE);
    if (zona != zona_fin || (zona != 0x80000000u / ((PUCHI_MASCARA + 1u) / 2) && zona != 0x60000000u / ((PUCHI_MASCARA + 1u) / 2))) {
        LOG_ERROR("Reserva fuera de la ventana: {:#x}, {} páginas", first * GUEST_PAGE_SIZE, count);
        return 0;
    }
    if (state.allocator.allocate_at(first, count) < 0)
        return 0;
    const uint32_t base = (first * GUEST_PAGE_SIZE & PUCHI_MASCARA) / GUEST_PAGE_SIZE;
    for (uint32_t i = 0; i < count; i++) {
        uint8_t &u = usadas[base + i];
        if (u)
            std::memset(ventana + (base + i) * GUEST_PAGE_SIZE, 0, GUEST_PAGE_SIZE);
        u = 1;
    }
    AllocMemPage &page = state.alloc_table[first];
    page.allocated = 1;
    page.size = count;
    return first * GUEST_PAGE_SIZE;
}

Address alloc(MemState &state, uint32_t size, std::string_view name, uint32_t alignment) {
    const Address addr = allocate(state, user_main_memory_start, (PUCHI_MASCARA + 1u) / 2, size, alignment, name);
    if (addr)
        map_to_guest(state, addr, size, MemPerm::ReadWrite);
    return addr;
}

Address allocate_at(MemState &state, Address address, uint32_t size, std::string_view name) {
    const std::lock_guard<std::mutex> lock(state.mutex);
    return allocate_at_locked(state, address, size, name);
}

Address allocate_at_locked(MemState &state, Address address, uint32_t size, std::string_view name) {
    const uint64_t end = static_cast<uint64_t>(address) + size;
    if (end > (UINT64_C(1) << 32))
        return 0;
    const uint32_t first = address / GUEST_PAGE_SIZE;
    return alloc_inner(state, first, static_cast<uint32_t>((end + GUEST_PAGE_SIZE - 1) / GUEST_PAGE_SIZE - first), name) ? address : 0;
}

std::pair<Address, uint32_t> free_range_locked(const MemState &state, Address base, Address end) {
    const auto [first, last] = state.allocator.free_run(base / GUEST_PAGE_SIZE, end / GUEST_PAGE_SIZE + (end % GUEST_PAGE_SIZE != 0));
    return { first * GUEST_PAGE_SIZE, (last - first) * GUEST_PAGE_SIZE };
}

Address allocate(MemState &state, Address base, uint32_t range_size, uint32_t size, uint32_t alignment, std::string_view name) {
    const std::lock_guard<std::mutex> lock(state.mutex);
    const auto count = static_cast<uint32_t>(align(static_cast<uint64_t>(size), GUEST_PAGE_SIZE) / GUEST_PAGE_SIZE);
    const uint64_t first = align(static_cast<uint64_t>(base), GUEST_PAGE_SIZE) / GUEST_PAGE_SIZE;
    const uint64_t end = (static_cast<uint64_t>(base) + range_size) / GUEST_PAGE_SIZE;
    if (count == 0 || end <= first)
        return 0;
    const auto al = static_cast<uint32_t>(std::max<uint64_t>(align(static_cast<uint64_t>(alignment), GUEST_PAGE_SIZE) / GUEST_PAGE_SIZE, 1));
    const int p = state.allocator.find_aligned(static_cast<uint32_t>(first), static_cast<uint32_t>(end), count, al);
    return p < 0 ? 0 : alloc_inner(state, static_cast<uint32_t>(p), count, name);
}

static std::pair<uint32_t, uint32_t> pages_of(Address address, uint32_t size) {
    const uint32_t first = address / GUEST_PAGE_SIZE;
    return { first, static_cast<uint32_t>((static_cast<uint64_t>(address) + size + GUEST_PAGE_SIZE - 1) / GUEST_PAGE_SIZE) - first };
}

void map_to_guest(MemState &state, Address address, uint32_t size, MemPerm perm) {
    const auto [first, count] = pages_of(address, size);
    set_guest_perm(state, first, count, perm);
}

void unmap_from_guest(MemState &state, Address address, uint32_t size) {
    const auto [first, count] = pages_of(address, size);
    set_guest_perm(state, first, count, MemPerm::None);
}

void deallocate(MemState &state, Address address) {
    const std::lock_guard<std::mutex> lock(state.mutex);
    const uint32_t first = address / GUEST_PAGE_SIZE;
    AllocMemPage &page = state.alloc_table[first];
    if (!page.allocated) {
        LOG_CRITICAL("Freeing unallocated page");
        return;
    }
    page.allocated = 0;
    state.allocator.free(first, page.size);
    set_guest_perm(state, first, page.size, MemPerm::None);
}

uint32_t mem_available(MemState &state) {
    const std::lock_guard<std::mutex> lock(state.mutex);
    return state.allocator.free_slot_count(0, state.allocator.max_offset) * GUEST_PAGE_SIZE;
}

bool next_allocation(MemState &state, Address from, MemAllocation &allocation) {
    if (!state.alloc_table)
        return false;
    for (uint32_t p = from / GUEST_PAGE_SIZE + (from % GUEST_PAGE_SIZE != 0); p < PAGINAS; p++) {
        if (!state.alloc_table[p].allocated)
            continue;
        allocation.address = p * GUEST_PAGE_SIZE;
        allocation.size = state.alloc_table[p].size * GUEST_PAGE_SIZE;
        allocation.name.clear();
        return true;
    }
    return false;
}

void deinit_mem(MemState &state) {
    state.memory.reset();
    state.alloc_table.reset();
    state.allocator.reset();
    state.pages.reset();
}
