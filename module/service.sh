#!/system/bin/sh
# Helios Kernel Extension — late_start boot service
# Applies saved settings after boot completes, with bootloop guard for OC/voltage/EEM.

MODDIR="${0%/*}"
CTL="$MODDIR/bin/heliosctl"

[ -f "$CTL" ] || exit 0

# Wait for Android boot completion (timeout ~180s to avoid hanging forever).
_wait=0
while [ "$(getprop sys.boot_completed 2>/dev/null)" != "1" ] && [ $_wait -lt 90 ]; do
    sleep 2
    _wait=$(( _wait + 1 ))
done

# A timeout is not proof of boot completion. Fail closed rather than applying
# saved settings into a partially initialized kernel.
if [ "$(getprop sys.boot_completed 2>/dev/null)" != "1" ]; then
    echo "Helios: boot completion not confirmed; skipped boot apply" >&2
    exit 0
fi

# Give MediaTek/Samsung init services a few seconds to settle sysfs/procfs & modules
sleep 5

# heliosctl repeats the completion check immediately before any writer runs.
# Safe settings are gated by apply_safe_on_boot; OC/volt/EEM by apply_oc_on_boot + guard.
# Built-in helioz_limits, helioz_mm and kswapd affinity are deliberate runtime-only
# exclusions: this service never restores or maintains their live values.
if ! /system/bin/sh "$CTL" boot-apply </dev/null >/dev/null 2>&1; then
    echo "Helios: boot apply failed or was blocked; see boot_notice/daemon log" >&2
    exit 1
fi

# Clear only an ordinary incomplete-boot count after 90s. A latched notice is
# deliberately left intact by boot-mark-ok and cannot be re-armed by this timer.
(
    sleep 90
    /system/bin/sh "$CTL" boot-mark-ok </dev/null >/dev/null 2>&1
) </dev/null >/dev/null 2>&1 &

exit 0
