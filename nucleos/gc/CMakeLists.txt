# PuchiEmulator: envoltura de Dolphin para la app. Se añade al árbol de Dolphin con
# -DPUCHI_ARNES_DIR=<esta carpeta> (ver nucleos/compilar_gc.sh y el parche nucleos/dolphin.patch).
add_executable(dolphin main.cpp)
target_link_libraries(dolphin PRIVATE core uicommon)
target_compile_options(dolphin PRIVATE ${PUCHI_ARNES_CXX_FLAGS})
set_target_properties(dolphin PROPERTIES SUFFIX ".js")
# Con dos hilos (v0.81.14), dolphin2h: el nombre se pone al enlazar porque Emscripten crea los hilos con él
if(PUCHI_ARNES_NOMBRE)
  set_target_properties(dolphin PROPERTIES OUTPUT_NAME ${PUCHI_ARNES_NOMBRE})
  if(PUCHI_ARNES_NOMBRE STREQUAL "dolphin2h")
    # Ninguna espera sin plazo, para que el hilo muera al cerrar el juego (v0.204.0)
    target_sources(dolphin PRIVATE ../esperas.c)
    target_link_options(dolphin PRIVATE "-Wl,--wrap=emscripten_futex_wait")
  endif()
endif()
target_link_options(dolphin PRIVATE ${PUCHI_ARNES_LINK_FLAGS})
