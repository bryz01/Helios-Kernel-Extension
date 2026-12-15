#!/system/bin/sh
# Helios Kernel Extension — uninstall cleanup

MODDIR="${0%/*}"
CTL="$MODDIR/bin/heliosctl"

if [ -f "$CTL" ]; then
    /system/bin/sh "$CTL" daemon-stop >/dev/null 2>&1 || true
fi

# Clean up runtime PID/log files; keep config cleanup clean on uninstall
rm -rf /data/adb/helios_ext 2>/dev/null || true
