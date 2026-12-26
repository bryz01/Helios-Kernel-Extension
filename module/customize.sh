#!/system/bin/sh
# Helios Kernel Extension — KernelSU / BakaSU / Magisk / APatch installer

SKIPUNZIP=0

ui_print "***********************************************"
ui_print "       Helios Kernel Extension  v1.4.0         "
ui_print "  SM-A075F / MT6789 (HeliosKernel WebUI Tuner) "
ui_print "***********************************************"

# Warn if non-arm64
if [ "$ARCH" != "arm64" ]; then
    ui_print "! Warning: detected ARCH=$ARCH (expected arm64)"
fi

KERN="$(uname -r 2>/dev/null || echo unknown)"
ui_print "- Kernel: $KERN"
case "$KERN" in
    *HeliosKernel*|*helios*|*Helios*)
        ui_print "- HeliosKernel detected."
        ;;
    *)
        ui_print "! Note: kernel name does not contain 'HeliosKernel'."
        ui_print "  Missing nodes will be safely disabled in WebUI."
        ;;
esac

# Set executable permissions for module scripts & CLI ONLY
# (Do NOT touch webroot permissions/SELinux context — KSU sets them automatically)
set_perm "$MODPATH/bin/heliosctl" 0 0 0755
set_perm "$MODPATH/bin/memreport.sh" 0 0 0755
set_perm "$MODPATH/service.sh" 0 0 0755
set_perm "$MODPATH/action.sh" 0 0 0755
set_perm "$MODPATH/uninstall.sh" 0 0 0755

# Preserve existing user configuration across module updates
CONFIG_DIR="/data/adb/helios_ext"
mkdir -p "$CONFIG_DIR"
chmod 700 "$CONFIG_DIR"
if [ ! -f "$CONFIG_DIR/config.conf" ]; then
    /system/bin/sh "$MODPATH/bin/heliosctl" export-config >/dev/null 2>&1 || true
    ui_print "- Created default config in $CONFIG_DIR/config.conf"
else
    ui_print "- Preserved existing config in $CONFIG_DIR/config.conf"
fi

# Installation and update are explicit safety boundaries. Keep all saved tuning
# values, but require a fresh opt-in before anything is applied automatically.
if /system/bin/sh "$MODPATH/bin/heliosctl" disarm-boot >/dev/null 2>&1; then
    ui_print "- Automatic boot apply disarmed; saved tuning values preserved."
else
    ui_print "! ERROR: could not disarm automatic boot apply; installation aborted."
    exit 1
fi

# Live capability probe
ui_print "- Probing HeliosKernel interfaces:"
[ -d /sys/module/helioz_cpu_oc/parameters ] \
    && ui_print "  [OK] CPU OC (helioz_cpu_oc)" \
    || ui_print "  [--] CPU OC not present"
[ -r /sys/module/mtk_gpufreq_mt6789/parameters/volt_offset_steps ] \
    && ui_print "  [OK] GPU Volt/OC (mtk_gpufreq_mt6789)" \
    || ui_print "  [--] GPU tunable params not present (stock module?)"
[ -r /proc/eem/eem_offset ] \
    && ui_print "  [OK] EEM (/proc/eem via cpuhvfs.ko)" \
    || ui_print "  [--] /proc/eem not present (cpuhvfs.ko not loaded)"
[ -r /sys/module/thermal_interface/parameters/ttj_floor_mc ] \
    && ui_print "  [OK] Thermal Floor (ttj_floor_mc)" \
    || ui_print "  [--] ttj_floor_mc not present"
[ -r /sys/module/cpufreq_limit/parameters/thermal_ceiling_mc ] \
    && ui_print "  [OK] CPU Thermal Ceiling (cpufreq_limit)" \
    || ui_print "  [--] cpufreq_limit not loaded"
[ -d /sys/module/helioz_limits/parameters ] \
    && ui_print "  [OK] Built-in Helioz Limits (runtime only; no boot apply)" \
    || ui_print "  [--] Built-in helioz_limits not present"
[ -d /sys/module/helioz_mm/parameters ] \
    && ui_print "  [OK] Built-in Memory switches (runtime only; no boot apply)" \
    || ui_print "  [--] Built-in helioz_mm not present"
if command -v taskset >/dev/null 2>&1 || [ -x /system/bin/taskset ]; then
    ui_print "  [OK] taskset found (kswapd affinity is probed live in WebUI)"
else
    ui_print "  [--] taskset not found; kswapd affinity control unavailable"
fi
[ -r "$MODPATH/bin/memreport.sh" ] \
    && ui_print "  [OK] Read-only memreport bundled (explicit generation; review privacy)" \
    || ui_print "  [!!] Bundled memreport.sh missing"
[ -r /proc/sys/net/ipv4/tcp_congestion_control ] \
    && ui_print "  [OK] TCP Congestion ($(cat /proc/sys/net/ipv4/tcp_congestion_control 2>/dev/null))" \
    || ui_print "  [--] TCP sysctl unreadable"

ui_print "-----------------------------------------------"
ui_print "- Automatic boot apply is OFF until you explicitly re-enable it."
ui_print "- Memory/kswapd changes are runtime-only and are never boot-applied."
ui_print "- Global reset uses Helios Y/N/FF; the dedicated stock profile uses N/Y/3F."
ui_print "- Generate memreport only on demand; review app/device data before sharing."
ui_print "- Open WebUI in KernelSU/BakaSU/KsuWebUI to review values and tune."
ui_print "***********************************************"
