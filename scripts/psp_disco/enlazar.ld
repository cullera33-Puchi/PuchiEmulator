/* Programa de PSP sin reubicar, en la memoria de usuario */
OUTPUT_ARCH(mips)
ENTRY(inicio)
PHDRS { todo PT_LOAD FLAGS(7); }
SECTIONS {
	. = 0x08804000;
	.text : { *(.text .text.*) } :todo
	.lib.ent.top : { *(.lib.ent.top) } :todo
	.lib.stub : { stubs_desde = .; *(.lib.stub) stubs_hasta = .; } :todo
	.rodata.sceNid : { *(.rodata.sceNid) } :todo
	.sceStub.text : { *(.sceStub.text) } :todo
	.rodata.sceModuleInfo : { KEEP(*(.rodata.sceModuleInfo)) } :todo
	.rodata : { *(.rodata .rodata.*) } :todo
	.data : { *(.data .data.* .sdata .sdata.*) } :todo
	.bss : { *(.bss .bss.* .sbss .sbss.* COMMON) } :todo
	/DISCARD/ : { *(.reginfo .MIPS.* .pdr .comment .gnu.* .note.*) }
}
