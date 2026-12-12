ENTRY(_start)
PHDRS { text PT_LOAD; }
SECTIONS
{
  . = 0x00100000;
  .text : { *(.text) } :text
  /DISCARD/ : { *(.reginfo) *(.MIPS.abiflags) *(.pdr) *(.gnu.attributes) *(.MIPS.options) *(.data) *(.bss) }
}
