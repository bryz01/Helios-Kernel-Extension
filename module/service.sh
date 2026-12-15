#!/system/bin/sh
# Helios Kernel Extension — late_start boot service
# Applies saved settings after boot completes, with bootloop guard for OC/voltage/EEM.

MODDIR="${0%/*}"
CTL="$MODDIR/bin/heliosctl"

[ -f "$CTL" ] || exit 0

# Wait for Android boot completion (timeout ~180s to avoid hanging forever)
_wait=0
while [ "$(getprop sys.boot_completed 2>/dev/null)" != "1" ] && [ $_wait -lt 90 ]; do
    sleep 2
    _wait=$(( _wait + 1 ))
done

# Give MediaTek/Samsung init services a few seconds to settle sysfs/procfs & modules
sleep 5

# Apply saved settings (safe always gated by apply_safe_on_boot; OC/volt/EEM gated by apply_oc_on_boot + boot guard)
/system/bin/sh "$CTL" boot-apply </dev/null >/dev/null 2>&1

# Reset bootloop guard only after the device has stayed stable for 90s post-boot
(
    sleep 90
    /system/bin/sh "$CTL" boot-mark-ok </dev/null >/dev/null 2>&1
) </dev/null >/dev/null 2>&1 &

exit 0
