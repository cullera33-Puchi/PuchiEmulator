// PuchiEmulator: la PSP va sin red (GPLv2, como PPSSPP). Lo que PPSSPP pide al sistema para sus partidas en red
#include <cstdint>
#include <pthread.h>
#include <string>
#include <vector>

struct aemu_postoffice_sock_addr;
struct aemu_postoffice_sock6_addr;

extern "C"
{
int pthread_setname_np(pthread_t, const char *) { return 0; }
int native_connect_tcp_sock(const aemu_postoffice_sock_addr *, const aemu_postoffice_sock_addr *, const aemu_postoffice_sock6_addr *,
	const aemu_postoffice_sock6_addr *, bool (*)(void *), void *) { return -1; }
int native_close_tcp_sock(int) { return 0; }
int native_send(int, const char *, int) { return -1; }
int native_recv(int, char *, int) { return -1; }
int native_peek(int, char *, int) { return -1; }
bool native_send_buf_not_full(int) { return false; }
bool native_hung_up(int) { return true; }
void native_wait(int, bool, int) {}
}

namespace aemu_postoffice_server
{
enum class AddrFamily { IPV4, IPV6, UNKNOWN };
void native_close(int) {}
int native_recv(int, void *, int) { return -1; }
int native_send(int, void *, int) { return -1; }
int native_get_last_socket_error() { return 0; }
bool native_error_is_would_block(int) { return false; }
bool native_error_is_no_mem(int) { return false; }
bool native_error_is_emfile(int) { return false; }
bool native_error_is_accept_transient(int) { return false; }
int native_tcp_listen(std::string, uint16_t) { return -1; }
int native_accept(int, std::string *, uint16_t *) { return -1; }
void native_wait_multiple(const std::vector<int> &, const std::vector<int> &, int) {}
AddrFamily get_addr_family(std::string) { return AddrFamily::UNKNOWN; }
uint32_t native_parse_ipv4(std::string) { return 0; }
AddrFamily get_ip6_bytes(const std::string &, uint8_t *) { return AddrFamily::UNKNOWN; }
}
