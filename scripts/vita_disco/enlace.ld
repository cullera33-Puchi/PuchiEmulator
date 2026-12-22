/* Dos segmentos, como los programas de la consola: código (y las listas de importaciones) y datos */
OUTPUT_ARCH(arm)
ENTRY(_start)
PHDRS { codigo PT_LOAD FLAGS(5); datos PT_LOAD FLAGS(6); }
SECTIONS
{
  . = 0x81000000;
  .text : ALIGN(16) { KEEP(*(.text.inicio)) *(.text .text.* .gnu.linkonce.t.*) *(.glue_7 .glue_7t .v7_veneer) } :codigo
  .rodata : ALIGN(16) { *(.rodata .rodata.*) } :codigo
  .ARM.extab : { *(.ARM.extab*) } :codigo
  .ARM.exidx : { *(.ARM.exidx*) } :codigo
  . = ALIGN(0x10000);
  .data : ALIGN(16) { *(.data .data.*) } :datos
  .bss : ALIGN(16) { *(.bss .bss.*) *(COMMON) } :datos
  /DISCARD/ : { *(.ARM.attributes) *(.comment) *(.note*) }
}
