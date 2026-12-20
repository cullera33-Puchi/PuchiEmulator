# PuchiEmulator: envoltura de Dolphin para la app. Se añade al árbol de Dolphin con
# -DPUCHI_ARNES_DIR=<esta carpeta> (ver nucleos/compilar_gc.sh y el parche nucleos/dolphin.patch).
add_executable(dolphin main.cpp)
target_link_libraries(dolphin PRIVATE core uicommon)
target_compile_options(dolphin PRIVATE ${PUCHI_ARNES_CXX_FLAGS})
set_target_properties(dolphin PROPERTIES SUFFIX ".js")
target_link_options(dolphin PRIVATE ${PUCHI_ARNES_LINK_FLAGS})
