# Banco de los traductores del EE (v0.96.0) y de la VU1 (v0.97.0), sin GS ni app: lo construye compilar.sh
cmake_minimum_required(VERSION 3.18)
set(CMAKE_MODULE_PATH ${PLAY_ROOT}/deps/Dependencies/cmake-modules ${CMAKE_MODULE_PATH})
project(BancoEE)
include(Header)
add_compile_options(-msimd128)
add_link_options(-msimd128)
include_directories(${CMAKE_CURRENT_SOURCE_DIR}/../ee ${CMAKE_CURRENT_SOURCE_DIR}/../gs)
add_subdirectory(${PLAY_ROOT}/Source ${CMAKE_CURRENT_BINARY_DIR}/Source)
add_executable(banco main.cpp ../ee/EeInterprete.cpp ../ee/EeDespacho.cpp ../ee/EeTraductor.cpp ../ee/VuTraductor.cpp ../ee/IopInterprete.cpp ../ee/IopTraductor.cpp)
# vu.inc pone el TOP y el ITOP del VIF, que son privados
set_source_files_properties(main.cpp PROPERTIES COMPILE_OPTIONS -fno-access-control)
target_include_directories(banco PRIVATE ${PLAY_ROOT}/Source/app_shared ${PLAY_ROOT}/Source)
target_compile_definitions(banco PRIVATE PUCHI_EE_COMPARA=1)
target_compile_definitions(PlayCore PRIVATE PUCHI_EE_COMPARA=1)
target_link_libraries(banco PUBLIC PlayCore)
target_link_options(banco PRIVATE "--bind" "-sMODULARIZE=1" "-sEXPORT_NAME=crearBanco" "-sINVOKE_RUN=0" "-sFORCE_FILESYSTEM"
 "-sALLOW_TABLE_GROWTH" "-sALLOW_MEMORY_GROWTH" "-sINITIAL_MEMORY=402653184" "-sSTACK_SIZE=2097152" "-sWASM_BIGINT" "-sENVIRONMENT=node,shell" "-Wl,--export-dynamic"
 "-sEXPORTED_RUNTIME_METHODS=['ccall','FS','HEAP8','HEAPU8','HEAPU32','HEAP32','wasmMemory','wasmTable']"
 "-sEXPORTED_FUNCTIONS=['_main','_malloc','_free','_EmptyBlockHandler', '_MemoryUtils_GetByteProxy', '_MemoryUtils_GetHalfProxy', '_MemoryUtils_GetWordProxy', '_MemoryUtils_GetDoubleProxy', '_MemoryUtils_SetByteProxy', '_MemoryUtils_SetHalfProxy', '_MemoryUtils_SetWordProxy', '_MemoryUtils_SetDoubleProxy', '_LWL_Proxy', '_LWR_Proxy', '_LDL_Proxy', '_LDR_Proxy', '_SWL_Proxy', '_SWR_Proxy', '_SDL_Proxy', '_SDR_Proxy', '_puchi_suma_exacta', '_puchi_tlb_lee', '_puchi_tlb_escribe']"
 "--embed-file=${PLAY_ROOT}/GameConfig.xml@/usr/local/share/GameConfig.xml" "-g2")
