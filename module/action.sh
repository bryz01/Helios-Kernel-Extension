#!/system/bin/sh
# Helios Kernel Extension — Manager Action button handler (KSU / BakaSU / Magisk / APatch)

MODDIR="${0%/*}"
CTL="$MODDIR/bin/heliosctl"

if [ -f "$CTL" ]; then
    /system/bin/sh "$CTL" summary
else
    echo "Error: heliosctl not found at $CTL"
    exit 1
fi
