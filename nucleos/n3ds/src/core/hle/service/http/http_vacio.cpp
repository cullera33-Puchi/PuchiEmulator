// PuchiEmulator: el servicio de red http:C, vacío (ni red, ni OpenSSL, ni certificados de la consola)
#include <memory>
#include "common/archives.h"
#include "core/core.h"
#include "core/hle/ipc_helpers.h"
#include "core/hle/service/service.h"
#include "core/hle/service/sm/sm.h"

namespace Service::HTTP {
class HTTP_Vacio final : public ServiceFramework<HTTP_Vacio> {
public:
    HTTP_Vacio() : ServiceFramework("http:C", 32) {}

private:
    template <class Archive>
    void serialize(Archive& ar, const unsigned int) {
        ar& boost::serialization::base_object<Kernel::SessionRequestHandler>(*this);
    }
    friend class boost::serialization::access;
};
void InstallInterfaces(Core::System& system) {
    std::make_shared<HTTP_Vacio>()->InstallAsService(system.ServiceManager());
}
} // namespace Service::HTTP
BOOST_CLASS_EXPORT_KEY(Service::HTTP::HTTP_Vacio)
SERIALIZE_EXPORT_IMPL(Service::HTTP::HTTP_Vacio)
