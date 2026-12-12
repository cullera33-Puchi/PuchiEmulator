# Prueba de viabilidad de Saturn (12/12/2026): construye un disco de prueba propio (.iso) con el
# programa de scripts/saturn_prueba.s en el IP y un sistema de ficheros ISO 9660 mínimo con un primer
# fichero, para arrancarlo con la BIOS emulada de Yabause y medir los ms por fotograma.
# Necesita el ensamblador de SH (paquete binutils-sh4-linux-gnu).
# Uso: python3 scripts/saturn_prueba.py salida.iso figuras lado esclavo(0/1) sonido(0/1)
# Variables: REALISTA=1 (el maestro hace VM vueltas por imagen y espera; el esclavo, VS por aviso)
import random, struct, subprocess, sys, os, tempfile
fuente = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'saturn_prueba.s')
dir_ = tempfile.mkdtemp()
salida, n, lado, esclavo, sonido = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])

def cmd(ctrl, pmod=0, colr=0, srca=0, size=0, xy=(0,)*8):
    b = struct.pack('>HHHHHH8hHH', ctrl, 0, pmod, colr, srca, size, *xy, 0, 0)
    assert len(b) == 32
    return b

random.seed(7)
ordenes = [cmd(0x0009, xy=(0, 0, 0, 0, 319, 223, 0, 0)), cmd(0x000A, xy=(0,) * 8)]
cuerpo = []
for i in range(n):
    x, y = random.randrange(0, 320 - lado), random.randrange(0, 224 - lado)
    d = random.randrange(-6, 7)
    xy = (x + d, y, x + lado, y + d, x + lado - d, y + lado, x, y + lado - d)
    if i % 2 == 0:
        color = 0x8000 | random.randrange(0, 0x8000)
        cuerpo.append(('pol', cmd(0x0004, 0x00C0, color, 0, 0, xy)))
    else:
        cuerpo.append(('tex', xy))
total = len(ordenes) + len(cuerpo) + 1
textura_dir = (total * 32 + 7) // 8 * 8
for tipo, dato in cuerpo:
    if tipo == 'pol':
        ordenes.append(dato)
    else:  # sprite deformado con textura RGB de 16 x 16
        ordenes.append(cmd(0x0002, 0x00E8, 0, textura_dir // 8, (16 // 8) << 8 | 16, dato))
ordenes.append(cmd(0x8000))
lista = b''.join(ordenes)
lista += b'\0' * (textura_dir - len(lista))
for yy in range(16):
    for xx in range(16):
        lista += struct.pack('>H', 0x8000 | ((xx * 2) << 10) | ((yy * 2) << 5) | ((xx ^ yy) & 1) * 31)
open(os.path.join(dir_, 'lista.bin'), 'wb').write(lista)

subprocess.check_call(['sh4-linux-gnu-as', '--isa=sh2', '-big', '--defsym', f'ESCLAVO={esclavo}', '--defsym', f'SONIDO={sonido}', '--defsym', f'REALISTA={int(os.environ.get("REALISTA", "0"))}', '--defsym', f'VUELTAS_M={os.environ.get("VM", "48")}', '--defsym', f'VUELTAS_S={os.environ.get("VS", "40")}',
                       '-I', dir_, fuente, '-o', os.path.join(dir_, 'prueba.o')])
subprocess.check_call(['sh4-linux-gnu-ld', '-EB', '-Ttext=0x06002E00', '--oformat', 'binary',
                       os.path.join(dir_, 'prueba.o'), '-o', os.path.join(dir_, 'prueba.bin')])
codigo = open(os.path.join(dir_, 'prueba.bin'), 'rb').read()

ip = bytearray(0xE00)
def pon(off, txt): ip[off:off + len(txt)] = txt.encode('ascii')
pon(0x00, 'SEGA SEGASATURN ')
pon(0x10, 'SEGA TP PUCHI   ')
pon(0x20, 'T-00000   ')
pon(0x2A, 'V1.000')
pon(0x30, '20261212')
pon(0x38, 'CD-1/1  ')
pon(0x40, 'JTUE      ')
pon(0x50, 'J               ')
pon(0x60, 'PRUEBA DE RENDIMIENTO'.ljust(112))
ip += codigo
ip += b'\0' * ((-len(ip)) % 2048)
struct.pack_into('>IIIIII', ip, 0xE0, len(ip), 0, 0, 0, 0x06070000, 2048)

def ambos32(v): return struct.pack('<I', v) + struct.pack('>I', v)
def ambos16(v): return struct.pack('<H', v) + struct.pack('>H', v)
def registro(nombre, lba, tam, dirflag):
    cuerpo = bytes([0]) + ambos32(lba) + ambos32(tam) + bytes([126, 12, 12, 0, 0, 0, 0]) + bytes([2 if dirflag else 0, 0, 0]) + ambos16(1) + bytes([len(nombre)]) + nombre
    if len(nombre) % 2 == 0: cuerpo += b'\0'
    return bytes([len(cuerpo) + 1]) + cuerpo

sec_ip = len(ip) // 2048
assert sec_ip <= 16, 'el IP no cabe en la zona de sistema'
sectores = 20
raiz = registro(b'\0', 18, 2048, True) + registro(b'\1', 18, 2048, True) + registro(b'0.BIN;1', 19, 2048, False)
pvd = bytearray(2048)
pvd[0] = 1; pvd[1:6] = b'CD001'; pvd[6] = 1
pvd[8:40] = b' ' * 32; pvd[40:72] = b'PRUEBA'.ljust(32)
pvd[80:88] = ambos32(sectores)
pvd[120:124] = ambos16(1); pvd[124:128] = ambos16(1); pvd[128:132] = ambos16(2048)
pvd[156:156 + 34] = registro(b'\0', 18, 2048, True)
pvd[881] = 1
term = bytearray(2048); term[0] = 255; term[1:6] = b'CD001'; term[6] = 1
disco = bytes(ip) + b'\0' * (16 * 2048 - len(ip)) + bytes(pvd) + bytes(term) + raiz.ljust(2048, b'\0') + b'\0' * 2048
assert len(disco) == sectores * 2048
open(salida, 'wb').write(disco)
print(f'{salida}: {len(disco)} bytes, IP {len(ip)} bytes, programa {len(codigo)} bytes, {n} figuras de {lado}')
