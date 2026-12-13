// Lecteur SMART du SSD interne (NVMe) : lecture seule, sans droits administrateur.
// Utilise l'interface publique d'Apple NVMeSMARTLib (IOKit). Sortie : une ligne JSON.
#include <stdio.h>
#include <CoreFoundation/CoreFoundation.h>
#include <IOKit/IOKitLib.h>
#include <IOKit/IOCFPlugIn.h>
#include <IOKit/storage/nvme/NVMeSMARTLibExternal.h>

static double u128(const uint64_t v[2]) { return (double)v[0] + (double)v[1] * 18446744073709551616.0; }

int main(void) {
    io_iterator_t it;
    CFMutableDictionaryRef m = IOServiceMatching("IONVMeBlockDevice");
    CFDictionarySetValue(m, CFSTR("NVMe SMART Capable"), kCFBooleanTrue);
    CFMutableDictionaryRef q = CFDictionaryCreateMutable(NULL, 0, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
    CFDictionarySetValue(q, CFSTR("NVMe SMART Capable"), kCFBooleanTrue);
    CFMutableDictionaryRef match = CFDictionaryCreateMutable(NULL, 0, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
    CFDictionarySetValue(match, CFSTR(kIOPropertyMatchKey), q);
    CFRelease(m);
    if (IOServiceGetMatchingServices(kIOMainPortDefault, match, &it) != KERN_SUCCESS) { puts("{\"error\":\"no service\"}"); return 1; }
    io_object_t s = IOIteratorNext(it);
    IOObjectRelease(it);
    if (!s) { puts("{\"error\":\"no nvme\"}"); return 1; }
    IOCFPlugInInterface **plug = NULL; SInt32 score;
    if (IOCreatePlugInInterfaceForService(s, kIONVMeSMARTUserClientTypeID, kIOCFPlugInInterfaceID, &plug, &score) != KERN_SUCCESS || !plug) {
        puts("{\"error\":\"plugin\"}"); return 1; }
    IONVMeSMARTInterface **smart = NULL;
    (*plug)->QueryInterface(plug, CFUUIDGetUUIDBytes(kIONVMeSMARTInterfaceID), (LPVOID *)&smart);
    if (!smart) { puts("{\"error\":\"interface\"}"); return 1; }
    NVMeSMARTData d; memset(&d, 0, sizeof d);
    IOReturn r = (*smart)->SMARTReadData(smart, &d);
    if (r != kIOReturnSuccess) { printf("{\"error\":\"read %x\"}\n", r); return 1; }
    NVMeIdentifyControllerStruct id; memset(&id, 0, sizeof id);
    char model[41] = "", fw[9] = "";
    if ((*smart)->GetIdentifyData(smart, &id, 0) == kIOReturnSuccess) {
        memcpy(model, id.MODEL_NUMBER, 40); memcpy(fw, id.FW_REVISION, 8);
        for (int i = 39; i >= 0 && (model[i] == ' ' || !model[i]); i--) model[i] = 0;
        for (int i = 7; i >= 0 && (fw[i] == ' ' || !fw[i]); i--) fw[i] = 0;
    }
    printf("{\"model\":\"%s\",\"firmware\":\"%s\",\"critical_warning\":%u,\"temp_c\":%d,\"spare\":%u,\"spare_threshold\":%u,"
           "\"wear_pct\":%u,\"read_bytes\":%.0f,\"written_bytes\":%.0f,\"power_cycles\":%.0f,\"power_on_hours\":%.0f,"
           "\"unsafe_shutdowns\":%.0f,\"media_errors\":%.0f,\"error_log_entries\":%.0f}\n",
           model, fw, d.CRITICAL_WARNING, (int)d.TEMPERATURE - 273, d.AVAILABLE_SPARE, d.AVAILABLE_SPARE_THRESHOLD,
           d.PERCENTAGE_USED, u128(d.DATA_UNITS_READ) * 512000.0, u128(d.DATA_UNITS_WRITTEN) * 512000.0,
           u128(d.POWER_CYCLES), u128(d.POWER_ON_HOURS), u128(d.UNSAFE_SHUTDOWNS), u128(d.MEDIA_ERRORS), u128(d.NUM_ERROR_INFO_LOG_ENTRIES));
    (*smart)->Release(smart); IODestroyPlugInInterface(plug); IOObjectRelease(s);
    return 0;
}
