// Lecteur d'un iPhone ou iPad branché en USB : nom, modèle, iOS, charge et santé de la batterie.
// Lecture seule. Passe par le cadre MobileDevice de macOS (celui qu'utilise le Finder) ; l'appareil
// doit être déverrouillé au moins une fois et avoir répondu « Se fier à cet ordinateur ».
// Sortie : une ligne JSON. Aucun appareil : {"devices":[]}.
#include <stdio.h>
#include <string.h>
#include <dlfcn.h>
#include <CoreFoundation/CoreFoundation.h>

typedef void *AMDeviceRef;
struct am_note { AMDeviceRef dev; unsigned int msg; void *sub; };
typedef void (*note_cb)(struct am_note *, void *);

static int (*Subscribe)(note_cb, unsigned, unsigned, void *, void **);
static int (*Connect)(AMDeviceRef), (*Disconnect)(AMDeviceRef), (*IsPaired)(AMDeviceRef), (*Validate)(AMDeviceRef);
static int (*StartSession)(AMDeviceRef), (*StopSession)(AMDeviceRef), (*IfaceType)(AMDeviceRef);
static CFTypeRef (*CopyValue)(AMDeviceRef, CFStringRef, CFStringRef);
static int (*StartService)(AMDeviceRef, CFStringRef, CFDictionaryRef, void **);
static int (*SendMsg)(void *, CFPropertyListRef, CFPropertyListFormat);
static int (*RecvMsg)(void *, CFPropertyListRef *, CFPropertyListFormat *);
static void (*Invalidate)(void *);

static AMDeviceRef found = NULL;

static void on_note(struct am_note *n, void *ctx) {
    (void)ctx;
    if (n->msg == 1 && !found && (!IfaceType || IfaceType(n->dev) == 1)) {   // 1 = branché en USB
        found = n->dev;
        CFRunLoopStop(CFRunLoopGetCurrent());
    }
}

static void put_str(const char *k, CFTypeRef v, int *first) {
    char buf[256];
    if (!v || CFGetTypeID(v) != CFStringGetTypeID() || !CFStringGetCString(v, buf, sizeof buf, kCFStringEncodingUTF8)) return;
    printf("%s\"%s\":\"", *first ? "" : ",", k);
    for (char *c = buf; *c; c++) { if (*c == '"' || *c == '\\') putchar('\\'); if ((unsigned char)*c >= 0x20) putchar(*c); }
    putchar('"'); *first = 0;
}
static void put_num(const char *k, CFTypeRef v, int *first) {
    long long x;
    if (!v) return;
    if (CFGetTypeID(v) == CFBooleanGetTypeID()) { printf("%s\"%s\":%s", *first ? "" : ",", k, CFBooleanGetValue(v) ? "true" : "false"); *first = 0; return; }
    if (CFGetTypeID(v) != CFNumberGetTypeID() || !CFNumberGetValue(v, kCFNumberLongLongType, &x)) return;
    printf("%s\"%s\":%lld", *first ? "" : ",", k, x); *first = 0;
}

int main(void) {
    void *h = dlopen("/System/Library/PrivateFrameworks/MobileDevice.framework/MobileDevice", RTLD_NOW);
    if (!h) { puts("{\"devices\":[],\"error\":\"MobileDevice indisponible\"}"); return 0; }
    Subscribe = dlsym(h, "AMDeviceNotificationSubscribe"); Connect = dlsym(h, "AMDeviceConnect");
    Disconnect = dlsym(h, "AMDeviceDisconnect"); IsPaired = dlsym(h, "AMDeviceIsPaired");
    Validate = dlsym(h, "AMDeviceValidatePairing"); StartSession = dlsym(h, "AMDeviceStartSession");
    StopSession = dlsym(h, "AMDeviceStopSession"); CopyValue = dlsym(h, "AMDeviceCopyValue");
    IfaceType = dlsym(h, "AMDeviceGetInterfaceType"); StartService = dlsym(h, "AMDeviceSecureStartService");
    SendMsg = dlsym(h, "AMDServiceConnectionSendMessage"); RecvMsg = dlsym(h, "AMDServiceConnectionReceiveMessage");
    Invalidate = dlsym(h, "AMDServiceConnectionInvalidate");
    if (!Subscribe || !Connect || !CopyValue || !StartSession) { puts("{\"devices\":[],\"error\":\"MobileDevice incomplet\"}"); return 0; }

    void *sub = NULL;
    Subscribe(on_note, 0, 0, NULL, &sub);
    CFRunLoopRunInMode(kCFRunLoopDefaultMode, 2.5, false);
    if (!found) { puts("{\"devices\":[]}"); return 0; }

    if (Connect(found) != 0) { puts("{\"devices\":[{\"state\":\"locked\"}]}"); return 0; }
    if (!IsPaired(found) || Validate(found) != 0) { Disconnect(found); puts("{\"devices\":[{\"state\":\"untrusted\"}]}"); return 0; }
    if (StartSession(found) != 0) { Disconnect(found); puts("{\"devices\":[{\"state\":\"locked\"}]}"); return 0; }

    int first = 1;
    printf("{\"devices\":[{");
    printf("\"state\":\"ok\""); first = 0;
    put_str("name", CopyValue(found, NULL, CFSTR("DeviceName")), &first);
    put_str("product", CopyValue(found, NULL, CFSTR("ProductType")), &first);
    put_str("class", CopyValue(found, NULL, CFSTR("DeviceClass")), &first);
    put_str("ios", CopyValue(found, NULL, CFSTR("ProductVersion")), &first);
    put_num("level", CopyValue(found, CFSTR("com.apple.mobile.battery"), CFSTR("BatteryCurrentCapacity")), &first);
    put_num("charging", CopyValue(found, CFSTR("com.apple.mobile.battery"), CFSTR("BatteryIsCharging")), &first);
    put_num("external", CopyValue(found, CFSTR("com.apple.mobile.battery"), CFSTR("ExternalConnected")), &first);
    put_num("full", CopyValue(found, CFSTR("com.apple.mobile.battery"), CFSTR("FullyCharged")), &first);

    // santé : registre de la batterie, via le service de diagnostic (comme coconutBattery)
    void *conn = NULL;
    if (StartService && SendMsg && RecvMsg && StartService(found, CFSTR("com.apple.mobile.diagnostics_relay"), NULL, &conn) == 0 && conn) {
        const void *k[] = {CFSTR("Request"), CFSTR("EntryClass")};
        const void *v[] = {CFSTR("IORegistry"), CFSTR("IOPMPowerSource")};
        CFDictionaryRef req = CFDictionaryCreate(NULL, k, v, 2, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
        CFPropertyListRef reply = NULL; CFPropertyListFormat fmt;
        if (SendMsg(conn, req, kCFPropertyListXMLFormat_v1_0) == 0 && RecvMsg(conn, &reply, &fmt) == 0 && reply
            && CFGetTypeID(reply) == CFDictionaryGetTypeID()) {
            CFTypeRef diag = CFDictionaryGetValue(reply, CFSTR("Diagnostics"));
            CFTypeRef reg = diag && CFGetTypeID(diag) == CFDictionaryGetTypeID() ? CFDictionaryGetValue(diag, CFSTR("IORegistry")) : NULL;
            if (reg && CFGetTypeID(reg) == CFDictionaryGetTypeID()) {
                put_num("design_mah", CFDictionaryGetValue(reg, CFSTR("DesignCapacity")), &first);
                put_num("raw_max_mah", CFDictionaryGetValue(reg, CFSTR("AppleRawMaxCapacity")), &first);
                put_num("nominal_mah", CFDictionaryGetValue(reg, CFSTR("NominalChargeCapacity")), &first);
                put_num("cycles", CFDictionaryGetValue(reg, CFSTR("CycleCount")), &first);
                put_num("temp_centi", CFDictionaryGetValue(reg, CFSTR("Temperature")), &first);
                put_num("voltage_mv", CFDictionaryGetValue(reg, CFSTR("Voltage")), &first);
                put_num("current_ma", CFDictionaryGetValue(reg, CFSTR("InstantAmperage")), &first);
            }
        }
        const void *gk[] = {CFSTR("Request")}; const void *gv[] = {CFSTR("Goodbye")};
        CFDictionaryRef bye = CFDictionaryCreate(NULL, gk, gv, 1, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
        SendMsg(conn, bye, kCFPropertyListXMLFormat_v1_0);
        if (Invalidate) Invalidate(conn);
    }
    printf("}]}\n");
    StopSession(found); Disconnect(found);
    return 0;
}
