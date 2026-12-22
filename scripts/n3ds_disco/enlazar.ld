ENTRY(_start)
PHDRS { code PT_LOAD FLAGS(5); rodata PT_LOAD FLAGS(4); data PT_LOAD FLAGS(6); }
SECTIONS {
  . = 0x00100000;
  .text : { KEEP(*(.text.inicio)) *(.text*) *(.glue*) . = ALIGN(4096); } :code
  .rodata : { *(.rodata*) *(.ARM.ex*) KEEP(*(.init_array*)) . = ALIGN(4096); } :rodata
  .data : { *(.data*) __tdata_lma = .; *(.tdata*) __tdata_lma_end = .; . = ALIGN(4096); } :data
  .bss : { __bss_start = .; *(.bss*) *(COMMON) . = ALIGN(8); __tls_start = .; *(.tbss*) . = ALIGN(8); __tls_end = .; . = ALIGN(4096); __bss_end = .; } :data
  __tdata_align = ABSOLUTE(8);
}
