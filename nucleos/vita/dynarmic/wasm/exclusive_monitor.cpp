/* PuchiEmulator: dynarmic en WebAssembly.
 * SPDX-License-Identifier: GPL-2.0-or-later
 *
 * El monitor de accesos exclusivos de la interfaz, para quien lo cree. Este
 * motor no lo usa: con un solo hilo, la reserva va en cada instancia.
 */

#include "dynarmic/interface/exclusive_monitor.h"

#include <algorithm>

namespace Dynarmic {

void SpinLock::Lock() {}
void SpinLock::Unlock() {}

ExclusiveMonitor::ExclusiveMonitor(std::size_t processor_count)
        : exclusive_addresses(processor_count, INVALID_EXCLUSIVE_ADDRESS), exclusive_values(processor_count) {}

std::size_t ExclusiveMonitor::GetProcessorCount() const {
    return exclusive_addresses.size();
}

void ExclusiveMonitor::Lock() {}
void ExclusiveMonitor::Unlock() {}

bool ExclusiveMonitor::CheckAndClear(std::size_t processor_id, VAddr address) {
    const VAddr dir = address & RESERVATION_GRANULE_MASK;
    if (exclusive_addresses[processor_id] != dir)
        return false;
    std::replace(exclusive_addresses.begin(), exclusive_addresses.end(), dir, VAddr{INVALID_EXCLUSIVE_ADDRESS});
    return true;
}

void ExclusiveMonitor::Clear() {
    std::fill(exclusive_addresses.begin(), exclusive_addresses.end(), INVALID_EXCLUSIVE_ADDRESS);
}

void ExclusiveMonitor::ClearProcessor(std::size_t processor_id) {
    exclusive_addresses[processor_id] = INVALID_EXCLUSIVE_ADDRESS;
}

}  // namespace Dynarmic
