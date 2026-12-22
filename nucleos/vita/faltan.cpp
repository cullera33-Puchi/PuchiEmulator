// Funciones de la consola que no se compilan: la red cifrada (SceHttp y SceSsl, que piden OpenSSL) y los ganchos de taiHEN.
// Si un juego las llama, el registro lo dice.
#include <module/module.h>

LIBRARY_INIT(taihen) {}
EXPORT(int, module_get_by_name_nid) {
    return UNIMPLEMENTED();
}
EXPORT(int, module_get_export_func) {
    return UNIMPLEMENTED();
}
EXPORT(int, module_get_import_func) {
    return UNIMPLEMENTED();
}
EXPORT(int, module_get_offset) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpAbortRequest) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpAbortRequestForce) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpAbortWaitRequest) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpAddCookie) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpAddRequestHeader) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpAddRequestHeaderRaw) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpAuthCacheFlush) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpCookieExport) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpCookieFlush) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpCookieImport) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpCreateConnection) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpCreateConnectionWithURL) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpCreateEpoll) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpCreateRequest) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpCreateRequest2) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpCreateRequestWithURL) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpCreateRequestWithURL2) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpCreateTemplate) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpDeleteConnection) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpDeleteRequest) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpDeleteTemplate) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpDestroyEpoll) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpGetAcceptEncodingGZIPEnabled) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpGetAllResponseHeaders) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpGetAuthEnabled) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpGetAutoRedirect) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpGetCookie) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpGetCookieEnabled) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpGetCookieStats) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpGetEpoll) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpGetEpollId) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpGetIcmOption) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpGetLastErrno) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpGetMemoryPoolStats) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpGetNonblock) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpGetResponseContentLength) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpGetStatusCode) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpInit) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpParseResponseHeader) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpParseStatusLine) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpReadData) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpRedirectCacheFlush) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpRemoveRequestHeader) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpRequestGetAllHeaders) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSendRequest) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetAcceptEncodingGZIPEnabled) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetAuthEnabled) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetAuthInfoCallback) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetAutoRedirect) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetConnectTimeOut) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetCookieEnabled) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetCookieMaxNum) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetCookieMaxNumPerDomain) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetCookieMaxSize) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetCookieRecvCallback) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetCookieSendCallback) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetCookieTotalMaxSize) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetDefaultAcceptEncodingGZIPEnabled) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetEpoll) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetEpollId) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetIcmOption) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetInflateGZIPEnabled) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetNonblock) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetRecvTimeOut) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetRedirectCallback) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetRequestContentLength) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetResolveRetry) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetResolveTimeOut) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetResponseHeaderMaxSize) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSetSendTimeOut) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpSslIsCtxCreated) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpTerm) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpUnsetEpoll) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpUriBuild) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpUriEscape) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpUriMerge) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpUriParse) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpUriSweepPath) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpUriUnescape) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpWaitRequest) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpWaitRequestCB) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpsDisableOption) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpsDisableOption2) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpsDisableOptionPrivate) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpsEnableOption) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpsEnableOption2) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpsEnableOptionPrivate) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpsFreeCaList) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpsGetCaList) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpsGetSslError) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpsLoadCert) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpsSetSslCallback) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceHttpsUnloadCert) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceSslFreeSslCertName) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceSslGetIssuerName) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceSslGetMemoryPoolStats) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceSslGetNameEntryCount) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceSslGetNameEntryInfo) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceSslGetNotAfter) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceSslGetNotBefore) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceSslGetSerialNumber) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceSslGetSubjectName) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceSslInit) {
    return UNIMPLEMENTED();
}
EXPORT(int, sceSslTerm) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiGetModuleExportFunc) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiGetModuleInfo) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiGetModuleInfoForKernel) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiHookFunctionExportForKernel) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiHookFunctionExportForUser) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiHookFunctionImportForKernel) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiHookFunctionImportForUser) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiHookFunctionOffsetForKernel) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiHookFunctionOffsetForUser) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiHookRelease) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiHookReleaseForKernel) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiInjectAbs) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiInjectAbsForKernel) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiInjectDataForKernel) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiInjectDataForUser) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiInjectRelease) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiInjectReleaseForKernel) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiLoadKernelModule) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiLoadPluginsForTitleForKernel) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiLoadStartKernelModuleForUser) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiLoadStartModuleForPidForUser) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiMemcpyKernelToUser) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiMemcpyUserToKernel) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiReloadConfig) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiReloadConfigForKernel) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiStartKernelModuleForUser) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiStopKernelModuleForUser) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiStopUnloadKernelModuleForUser) {
    return UNIMPLEMENTED();
}
EXPORT(int, taiUnloadKernelModule) {
    return UNIMPLEMENTED();
}

// Vita3K mira el tipo de su motor de Vulkan, que aquí no está
extern const void *const tipo_vkstate[] __asm__("_ZTIN8renderer6vulkan7VKStateE");
const void *const tipo_vkstate[] = { nullptr, "VKState", nullptr };
extern const void *const tipo_vkcontext[] __asm__("_ZTIN8renderer6vulkan9VKContextE");
const void *const tipo_vkcontext[] = { nullptr, "VKContext", nullptr };
