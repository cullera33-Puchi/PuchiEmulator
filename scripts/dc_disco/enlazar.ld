ENTRY(_inicio)
SECTIONS
{
	. = 0x8C010000;
	.text : { *(.text.inicio) *(.config) *(.text*) }
	.rodata : { *(.rodata*) }
	.data : { *(.data*) }
	. = ALIGN(32);
	__bss_start = .;
	.bss : { *(.bss*) *(COMMON) }
	. = ALIGN(32);
	_end = .;
	/DISCARD/ : { *(.comment) *(.eh_frame*) *(.note*) }
}
