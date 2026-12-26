#!/bin/sh
# End-to-end mock sysfs/procfs test suite for Helios Kernel Extension
set -eu

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CTL="$REPO_ROOT/module/bin/heliosctl"
MOCK="$(mktemp -d)"
PASS=0
FAIL=0

cleanup() {
    rm -rf "$MOCK"
}
trap cleanup EXIT

ok() { PASS=$((PASS + 1)); printf '  [PASS] %s\n' "$1"; }
fail() { FAIL=$((FAIL + 1)); printf '  [FAIL] %s\n' "$1"; }

assert_json_ok() {
    _label="$1"
    _out="$2"
    _want_ok="$3"
    if printf '%s' "$_out" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['ok'] is ${_want_ok}" 2>/dev/null; then
        ok "$_label"
    else
        fail "$_label (got: $_out)"
    fi
}

assert_file_eq() {
    _label="$1"
    _path="$2"
    _want="$3"
    _got="$(cat "$_path" 2>/dev/null || printf '<MISSING>')"
    if [ "$_got" = "$_want" ]; then
        ok "$_label"
    else
        fail "$_label (expected '$_want', got '$_got')"
    fi
}

assert_file_match() {
    _label="$1"
    _path="$2"
    _regex="$3"
    if grep -Eq "$_regex" "$_path" 2>/dev/null; then
        ok "$_label"
    else
        fail "$_label (expected /$_regex/ in $_path, got: $(cat "$_path" 2>/dev/null || printf '<MISSING>'))"
    fi
}

assert_saved_eq() {
    _label="$1"
    _key="$2"
    _want="$3"
    _json="$(run_ctl export-config)"
    if printf '%s' "$_json" | python3 -c 'import json,sys; d=json.load(sys.stdin); assert str(d["saved"].get(sys.argv[1], "")) == sys.argv[2]' "$_key" "$_want" 2>/dev/null; then
        ok "$_label"
    else
        fail "$_label (config: $_json)"
    fi
}

echo "== 1. Syntax checks =="
for f in "$CTL" "$REPO_ROOT/module/bin/memreport.sh" "$REPO_ROOT/module/customize.sh" "$REPO_ROOT/module/service.sh" "$REPO_ROOT/module/action.sh" "$REPO_ROOT/module/uninstall.sh"; do
    if sh -n "$f"; then ok "sh -n $(basename "$f")"; else fail "sh -n $(basename "$f")"; fi
done
for f in "$REPO_ROOT/module/webroot/parsers.js" "$REPO_ROOT/module/webroot/presets.js" "$REPO_ROOT/module/webroot/bridge.js" "$REPO_ROOT/module/webroot/app.js"; do
    if node --check "$f"; then ok "node --check $(basename "$f")"; else fail "node --check $(basename "$f")"; fi
done

echo "== 2. Setup mock HeliosKernel sysfs/procfs =="
mkdir -p \
    "$MOCK/sys/module/helioz_cpu_oc/parameters" \
    "$MOCK/sys/module/mtk_gpufreq_mt6789/parameters" \
    "$MOCK/sys/module/cpufreq_limit/parameters" \
    "$MOCK/sys/module/helioz_limits/parameters" \
    "$MOCK/sys/module/helioz_mm/parameters" \
    "$MOCK/sys/module/thermal_interface/parameters" \
    "$MOCK/sys/kernel/thermal" \
    "$MOCK/sys/kernel/gpu" \
    "$MOCK/sys/class/thermal/thermal_zone0" \
    "$MOCK/sys/class/thermal/thermal_zone1" \
    "$MOCK/sys/block/zram0" \
    "$MOCK/sys/block/mmcblk0/queue" \
    "$MOCK/sys/class/power_supply/battery" \
    "$MOCK/sys/devices/system/cpu/cpufreq/policy0" \
    "$MOCK/sys/devices/system/cpu/cpufreq/policy6" \
    "$MOCK/proc/eem" \
    "$MOCK/proc/gpufreqv2" \
    "$MOCK/proc/61" \
    "$MOCK/proc/62" \
    "$MOCK/bin" \
    "$MOCK/proc/sys/net/ipv4" \
    "$MOCK/proc/sys/net/core" \
    "$MOCK/proc/sys/vm" \
    "$MOCK/prop" \
    "$MOCK/data/adb/helios_ext"

# Android property mirror used by boot_completed() in the mock root.
printf '1\n' > "$MOCK/prop/sys.boot_completed"
printf '5.10.233-HeliosKernel\n' > "$MOCK/uname_r"
printf 'Permissive\n' > "$MOCK/selinux"
printf 'ro.product.model=SM-A075F\nro.product.device=a07\nro.build.version.release=15\n' > "$MOCK/build.prop"
printf '1234.56 4567.89\n' > "$MOCK/proc/uptime"
printf 'MemTotal:        3742848 kB\nMemAvailable:    1800000 kB\nSwapTotal:       4194304 kB\nSwapFree:        3200000 kB\n' > "$MOCK/proc/meminfo"
printf 'lzo-rle [lz4] lz4hc\n' > "$MOCK/sys/block/zram0/comp_algorithm"

# CPU OC
printf '0\n' > "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz"
printf '0\n' > "$MOCK/sys/module/helioz_cpu_oc/parameters/big_khz"
printf '0\n' > "$MOCK/sys/module/helioz_cpu_oc/parameters/little_uv"
printf '0\n' > "$MOCK/sys/module/helioz_cpu_oc/parameters/big_uv"
printf 'Y\n' > "$MOCK/sys/module/helioz_cpu_oc/parameters/check"
cat > "$MOCK/sys/module/helioz_cpu_oc/parameters/status" <<'EOF'
little (cpu 0-5): stock 2000000 kHz, up to 3500000 kHz accepted
  voltage: 812500 uV at boot, up to 1200000 uV accepted
  top row set to: 2000000 kHz, voltage left to the firmware
  csram row 0: 2000 MHz, 812500 uV (word 0x00123456, hw state 0x0)
  now: row 0 asked for, cores measured at about 1995000 kHz, pll 2000000 kHz (0x83000000 0x80100000), vproc11 812500 uV
  top row under load: about 1998000 kHz with 2000000 kHz set, 1 s ago
  firmware heat control: limit -1, running 2000000, row limit -1, hottest core 51000; target 95000, power budget 4200
  cpufreq: 2000000 kHz, limits 500000 - 2000000 kHz
  highest frequency allowed: scaling_max_freq says 2000000 kHz, all requests together 2000000 kHz
  last request: 0; firmware values replaced: frequency 0 times, voltage 0 times
  table kHz/uV: 2000000/812500 1900000/787500
big (cpu 6-7): stock 2200000 kHz, up to 3500000 kHz accepted
  voltage: 762500 uV at boot, up to 1200000 uV accepted
  top row set to: 2200000 kHz, voltage left to the firmware
  csram row 0: 2200 MHz, 762500 uV (word 0x00123457, hw state 0x0)
  now: row 1 asked for, cores measured at about 2099000 kHz, pll 2100000 kHz (0x83000000 0x80120000), vproc12 743750 uV
  last request: 0; firmware values replaced: frequency 0 times, voltage 0 times
  table kHz/uV: 2200000/762500 2100000/743750
EOF
printf '5 s ago: quote "test" and \\backslash\\ line\n1 s ago: clean line\n' > "$MOCK/sys/module/helioz_cpu_oc/parameters/log"

# EEM
cat > "$MOCK/proc/eem/eem_cur_volt" <<'EOF'
id:0, DVFS_TABLE
[0],freq = [2000], eem = [5c], pmic = [42]
[1],freq = [1900], eem = [58], pmic = [3e]
id:1, DVFS_TABLE
[0],freq = [2200], eem = [52], pmic = [3a]
ipi_ret:0
EOF
printf 'bank 0: req_offset=0 hw_offset=0 ipi_ret=0\nbank 1: req_offset=0 hw_offset=0 ipi_ret=0\nbank 2: req_offset=0 hw_offset=0 ipi_ret=0\nbank 3: req_offset=0 hw_offset=0 ipi_ret=0\n' > "$MOCK/proc/eem/eem_offset"
printf 'bank 0: req_clamp=0 hw_clamp=0 ipi_ret=0\nbank 1: req_clamp=0 hw_clamp=0 ipi_ret=0\nbank 2: req_clamp=0 hw_clamp=0 ipi_ret=0\nbank 3: req_clamp=0 hw_clamp=0 ipi_ret=0\n' > "$MOCK/proc/eem/eem_setclamp"
printf 'eemsn_disable:0\n' > "$MOCK/proc/eem/eem_disable"
printf 'sn_disable:0\n' > "$MOCK/proc/eem/eem_sn_disable"

# GPU
printf '0\n' > "$MOCK/sys/module/mtk_gpufreq_mt6789/parameters/volt_offset_steps"
printf '0\n' > "$MOCK/sys/module/mtk_gpufreq_mt6789/parameters/oc_khz"
printf '0\n' > "$MOCK/sys/module/mtk_gpufreq_mt6789/parameters/oc_uv"
printf '85000\n' > "$MOCK/sys/module/mtk_gpufreq_mt6789/parameters/thermal_ceiling_mc"
cat > "$MOCK/sys/module/mtk_gpufreq_mt6789/parameters/oc_status" <<'EOF'
top row: 1100000 kHz, 856.25 mV (without oc_khz and oc_uv: 1100000 kHz, 856.25 mV)
accepted: oc_khz 1100000 to 2000000, oc_uv 856250 to 1100000
now: row 32, 700000 kHz, 662.50 mV, GPU off
highest row allowed: 0 (no limit)
since the last change: GPU on 1000 ms, on the top row 250 ms, went there 12 times
EOF
printf '[GPU-REALOPP]   FmeterFreq: 1098000, Con1Freq: 1100000, ReguVolt: 85625, ReguVsram: 90625\n[GPU-Segment]   SegmentID: 1, WorkingOPPNum: 45, SignedOPPNum: 45\n[Common-Status] Aging: Enable, AVS: Enable, StressTest: Disable, GPM1.0: Disable\n' > "$MOCK/proc/gpufreqv2/gpufreq_status"
printf '[00] freq: 1100000, volt: 85625, vsram: 90625, posdiv: 1, vaging: 0, power: 1480\n' > "$MOCK/proc/gpufreqv2/gpu_working_opp_table"
printf '   0         SEGMENT           9          0         44           1           1\n' > "$MOCK/proc/gpufreqv2/limit_table"
printf '1100\n' > "$MOCK/sys/kernel/gpu/gpu_clock"

# Thermal
printf '85000\n' > "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc"
printf '85000\n' > "$MOCK/sys/module/cpufreq_limit/parameters/thermal_ceiling_mc"

# Built-in kernel-image helioz_limits (stock defaults from the supplied defconfig).
printf '0\n' > "$MOCK/sys/module/helioz_limits/parameters/ttj_mc"
printf 'Y\n' > "$MOCK/sys/module/helioz_limits/parameters/hold_budget"
printf 'Y\n' > "$MOCK/sys/module/helioz_limits/parameters/freq_limits"
cat > "$MOCK/sys/module/helioz_limits/parameters/status" <<'EOF'
heat: the firmware gets a target of 110000 mC or more (ttj_mc)
  target of the firmware in mC, cpu/gpu/apu: 110000 110000 110000; before the heat service started: 95000 95000 95000
  power budget, cpu/gpu/apu: unset unset unset; before the heat service started: unset unset unset
  trip point 0 of gpu2: 110000 mC, was 85000 mC
  hottest sensor now, in mC: little 91000 big 93000 gpu 90000; highest since ttj_mc was set: 93000
frequency limits: honored (freq_limits is Y)
  cpu 0-5: nobody asks for less than 2000000 kHz
  cpu 6-7: 900000 kHz at most is asked for, cpufreq goes up to 2200000 kHz
ttj_mc takes 60000 to 110000 mC. Not touched: the hardware reset at 113500 mC, the power-off of the kernel at 113500 mC
EOF
chmod 0444 "$MOCK/sys/module/helioz_limits/parameters/status"

# Built-in Memory interface and two mock kswapd threads. The fake taskset only
# edits this fixture; it can never change a real host process's affinity.
printf 'Y\n' > "$MOCK/sys/module/helioz_mm/parameters/swapin_cma"
printf 'N\n' > "$MOCK/sys/module/helioz_mm/parameters/lowfile_dump"
for p in 61 62; do
    if [ "$p" = 61 ]; then name=kswapd0; else name=kswapd1; fi
    printf '%s\n' "$name" > "$MOCK/proc/$p/comm"
    printf 'Name:\t%s\nCpus_allowed_list:\t0-7\n' "$name" > "$MOCK/proc/$p/status"
    printf '/\n' > "$MOCK/proc/$p/cpuset"
    printf '%s (%s) S 2 0 0 0 -1 2129984 0 0 0 0 1234 567890 0 0 20 0 1 0 5 0 0\n' "$p" "$name" > "$MOCK/proc/$p/stat"
done
cat > "$MOCK/bin/taskset" <<'EOF'
#!/bin/sh
[ "$1" = "-p" ] || exit 2
mask="$2"
pid="$3"
printf '%s %s %s\n' "$1" "$mask" "$pid" >> "$HELIOS_SYS_ROOT/taskset.calls"
if [ -f "$HELIOS_SYS_ROOT/taskset.fail" ]; then
    failure="$(cat "$HELIOS_SYS_ROOT/taskset.fail")"
    if [ "$failure" = all ] || [ "$failure" = "$pid" ]; then
        echo "injected taskset failure for $pid" >&2
        exit 1
    fi
fi
if [ -f "$HELIOS_SYS_ROOT/taskset.ignore" ]; then
    echo "injected successful no-op for $pid"
    exit 0
fi
mask="$(printf '%s' "$mask" | tr 'a-f' 'A-F')"
case "$mask" in
    FF) cpus=0-7 ;;
    3F) cpus=0-5 ;;
    F) cpus=0-3 ;;
    5) cpus=0,2 ;;
    1) cpus=0 ;;
    80) cpus=7 ;;
    *) echo "unsupported mock mask: $mask" >&2; exit 22 ;;
esac
sed -i "s/^Cpus_allowed_list:.*/Cpus_allowed_list:\\t$cpus/" "$HELIOS_SYS_ROOT/proc/$pid/status"
printf 'pid %s new affinity mask: %s\n' "$pid" "$mask"
EOF
chmod +x "$MOCK/bin/taskset"

printf '85000, 85000, 85000\n' > "$MOCK/sys/kernel/thermal/ttj"
printf '95000, 95000, 95000\n' > "$MOCK/sys/kernel/thermal/max_ttj"
printf '85000\n' > "$MOCK/sys/kernel/thermal/min_ttj"
printf '0,0,0,2000000,2200000,0,2000000,2100000,0,50000,52000,0\n' > "$MOCK/sys/kernel/thermal/cpu_info"
printf '48000,1100000,1100000\n' > "$MOCK/sys/kernel/thermal/gpu_info"
printf '0\n' > "$MOCK/sys/kernel/thermal/is_cpu_limit"
printf '0\n' > "$MOCK/sys/kernel/thermal/is_gpu_limit"
printf '48000,49000,50000,51000,49000,48000,52000,53000\n' > "$MOCK/sys/kernel/thermal/cpu_temp"
printf '45000\n' > "$MOCK/sys/kernel/thermal/target_tpcb"
printf 'soc_max\n' > "$MOCK/sys/class/thermal/thermal_zone0/type"
printf '52000\n' > "$MOCK/sys/class/thermal/thermal_zone0/temp"
printf 'battery\n' > "$MOCK/sys/class/thermal/thermal_zone1/type"
printf '33000\n' > "$MOCK/sys/class/thermal/thermal_zone1/temp"

# Net & VM
printf 'bbr\n' > "$MOCK/proc/sys/net/ipv4/tcp_congestion_control"
printf 'reno cubic bbr\n' > "$MOCK/proc/sys/net/ipv4/tcp_available_congestion_control"
printf 'fq\n' > "$MOCK/proc/sys/net/core/default_qdisc"
printf '3\n' > "$MOCK/proc/sys/net/ipv4/tcp_fastopen"
printf '0\n' > "$MOCK/proc/sys/net/ipv4/tcp_ecn"
printf '1\n' > "$MOCK/proc/sys/net/ipv4/tcp_mtu_probing"
printf '0\n' > "$MOCK/proc/sys/net/ipv4/tcp_slow_start_after_idle"
printf '2\n' > "$MOCK/proc/sys/net/ipv4/tcp_tw_reuse"
printf '4096\t131072\t6291456\n' > "$MOCK/proc/sys/net/ipv4/tcp_rmem"
printf '4096\t16384\t4194304\n' > "$MOCK/proc/sys/net/ipv4/tcp_wmem"
printf '60\n' > "$MOCK/proc/sys/vm/swappiness"
printf '3\n' > "$MOCK/proc/sys/vm/page-cluster"
printf '10\n' > "$MOCK/proc/sys/vm/dirty_background_ratio"
printf '20\n' > "$MOCK/proc/sys/vm/dirty_ratio"
printf '100\n' > "$MOCK/proc/sys/vm/vfs_cache_pressure"
printf '0\n' > "$MOCK/proc/sys/vm/drop_caches"
printf '1.25 1.40 1.15 2/412 5123\n' > "$MOCK/proc/loadavg"

# Battery, cpufreq, storage I/O & dmesg
printf '82\n' > "$MOCK/sys/class/power_supply/battery/capacity"
printf '334\n' > "$MOCK/sys/class/power_supply/battery/temp"
printf '4128000\n' > "$MOCK/sys/class/power_supply/battery/voltage_now"
printf -- '-512000\n' > "$MOCK/sys/class/power_supply/battery/current_now"
printf 'Discharging\n' > "$MOCK/sys/class/power_supply/battery/status"
printf 'Good\n' > "$MOCK/sys/class/power_supply/battery/health"
printf '47\n' > "$MOCK/sys/class/power_supply/battery/cycle_count"

for p in 0 6; do
    _pd="$MOCK/sys/devices/system/cpu/cpufreq/policy${p}"
    printf '0 1 2 3 4 5\n' > "$_pd/related_cpus"
    printf '1500000\n' > "$_pd/scaling_cur_freq"
    printf '500000\n' > "$_pd/scaling_min_freq"
    printf '2000000\n' > "$_pd/scaling_max_freq"
    printf '2000000\n' > "$_pd/cpuinfo_max_freq"
    printf 'schedutil\n' > "$_pd/scaling_governor"
    printf 'schedutil performance powersave\n' > "$_pd/scaling_available_governors"
done
printf '6 7\n' > "$MOCK/sys/devices/system/cpu/cpufreq/policy6/related_cpus"
printf '2200000\n' > "$MOCK/sys/devices/system/cpu/cpufreq/policy6/scaling_max_freq"
printf '2200000\n' > "$MOCK/sys/devices/system/cpu/cpufreq/policy6/cpuinfo_max_freq"

printf 'none [mq-deadline] bfq kyber\n' > "$MOCK/sys/block/mmcblk0/queue/scheduler"
printf '128\n' > "$MOCK/sys/block/mmcblk0/queue/read_ahead_kb"
cat > "$MOCK/dmesg" <<'EOF'
[    1.000] random unrelated kernel message
[    4.182] helioz_cpu_oc: little (cpu 0-5) stock 2000000 kHz
[   12.044] gpufreq: volt_offset_steps=0
[   14.891] [thermal_ttj] ttj_floor_mc=85000
[   15.001] alloc stall: 300 ms free 12000 kB cma 4000 kB
[   16.001] low file detected: page cache below 300 MB
[   17.001] cma: reserved: alloc failed
EOF

run_ctl() { HELIOS_SYS_ROOT="$MOCK" HELIOS_TASKSET="${HELIOS_TASKSET-$MOCK/bin/taskset}" sh "$CTL" "$@"; }

echo "== 3. Status JSON escaping & structure =="
STATUS_JSON="$(run_ctl status)"
assert_json_ok "status valid JSON with quotes & backslashes" "$STATUS_JSON" "True"
if printf '%s' "$STATUS_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['device']['is_helios'] is True and '\\\\backslash\\\\' in d['cpu_oc']['log_raw'] and '\"test\"' in d['cpu_oc']['log_raw'] and d['eem']['available'] is True" 2>/dev/null; then
    ok "status decodes escaped quotes, backslashes, Helios detection"
else
    fail "status field verification failed"
fi
if printf '%s' "$STATUS_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); h=d['helioz_limits']; assert h['available'] is True and h['ttj_mc']=='0' and h['hold_budget']=='Y' and h['freq_limits']=='Y' and h['ttj_max_mc']=='110000' and h['heat_state']=='available' and h['status_available'] is True and 'hardware reset at 113500 mC' in h['status_raw']" 2>/dev/null; then
    ok "status exposes stock helioz_limits defaults, dynamic range and raw read-only report"
else
    fail "helioz_limits status telemetry missing or incorrect"
fi
if printf '%s' "$STATUS_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); m=d['memory']; assert m['helioz_mm_available'] is True and m['swapin_cma']=='Y' and m['lowfile_dump']=='N' and m['kswapd_available'] is True and m['kswapd_read_complete'] is True and m['taskset_available'] is True and m['kswapd_mask']=='FF' and m['kswapd_cpus_allowed']=='0-7' and len(m['kswapd_threads'])==2 and m['memreport_available'] is True and m['defaults']=={'swapin_cma':'Y','lowfile_dump':'N','kswapd_mask':'FF'} and m['stock_defaults']=={'swapin_cma':'N','lowfile_dump':'Y','kswapd_mask':'3F'}" 2>/dev/null; then
    ok "status exposes independent helioz_mm, kswapd, taskset, memreport and both default profiles"
else
    fail "Memory status telemetry missing or incorrect"
fi

echo "== 4. CPU OC / Voltage writes & bounds =="
assert_json_ok "cpu little_khz 2400000" "$(run_ctl set-cpu-oc little_khz 2400000)" "True"
assert_file_eq "little_khz written" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "2400000"
assert_json_ok "cpu big_khz >3.5GHz rejected" "$(run_ctl set-cpu-oc big_khz 3600000 || true)" "False"
assert_json_ok "cpu big_uv 900000" "$(run_ctl set-cpu-oc big_uv 900000)" "True"
assert_json_ok "cpu big_uv >1.2V rejected" "$(run_ctl set-cpu-oc big_uv 1250000 || true)" "False"
assert_json_ok "cpu check N" "$(run_ctl set-cpu-oc check N)" "True"
assert_file_eq "cpu check written Y/N" "$MOCK/sys/module/helioz_cpu_oc/parameters/check" "N"

echo "== 5. EEM offset & clamp exact single-space format =="
assert_json_ok "eem offset bank 0 -12" "$(run_ctl set-eem offset 0 -12)" "True"
assert_file_eq "eem_offset format '0 -12'" "$MOCK/proc/eem/eem_offset" "0 -12"
assert_json_ok "eem offset bank 1 +35 (Helios extended range)" "$(run_ctl set-eem offset 1 35)" "True"
assert_file_eq "eem_offset format '1 35'" "$MOCK/proc/eem/eem_offset" "1 35"
assert_json_ok "eem offset -31 rejected" "$(run_ctl set-eem offset 0 -31 || true)" "False"
assert_json_ok "eem offset +71 rejected" "$(run_ctl set-eem offset 0 71 || true)" "False"
assert_json_ok "eem bad bank rejected" "$(run_ctl set-eem offset 5 0 || true)" "False"
assert_json_ok "eem clamp bank 0 20" "$(run_ctl set-eem clamp 0 20)" "True"
assert_file_eq "eem_setclamp format '0 20'" "$MOCK/proc/eem/eem_setclamp" "0 20"

echo "== 6. GPU voltage & OC =="
assert_json_ok "gpu volt_offset_steps -8" "$(run_ctl set-gpu volt_offset_steps -8)" "True"
assert_file_eq "volt_offset_steps written" "$MOCK/sys/module/mtk_gpufreq_mt6789/parameters/volt_offset_steps" "-8"
assert_json_ok "gpu volt_offset_steps -21 rejected" "$(run_ctl set-gpu volt_offset_steps -21 || true)" "False"
assert_json_ok "gpu volt_offset_steps +33 rejected" "$(run_ctl set-gpu volt_offset_steps 33 || true)" "False"
assert_json_ok "gpu oc_khz 1250000" "$(run_ctl set-gpu oc_khz 1250000)" "True"
assert_json_ok "gpu oc_khz 2100000 rejected" "$(run_ctl set-gpu oc_khz 2100000 || true)" "False"
assert_json_ok "gpu oc_uv 950000" "$(run_ctl set-gpu oc_uv 950000)" "True"
assert_json_ok "gpu oc_uv 1150000 rejected" "$(run_ctl set-gpu oc_uv 1150000 || true)" "False"

echo "== 7. Thermal floor, ceiling & maintain hysteresis =="
assert_json_ok "ttj_floor_mc 88000" "$(run_ctl set-thermal ttj_floor_mc 88000)" "True"
assert_json_ok "ttj_floor_mc 55000 rejected" "$(run_ctl set-thermal ttj_floor_mc 55000 || true)" "False"
assert_json_ok "gpu_ceiling_mc 90000" "$(run_ctl set-thermal gpu_ceiling_mc 90000)" "True"
assert_json_ok "cpu_ceiling_mc 0 (stock)" "$(run_ctl set-thermal cpu_ceiling_mc 0)" "True"

TTJ_MAX_JSON="$(run_ctl set-thermal ttj_floor_mc 110000)"
assert_json_ok "ttj_floor_mc accepts 110000 boundary" "$TTJ_MAX_JSON" "True"
assert_file_eq "ttj_floor_mc 110000 reaches thermal_interface node" "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc" "110000"
TTJ_OVER_JSON="$(run_ctl set-thermal ttj_floor_mc 110001 || true)"
assert_json_ok "ttj_floor_mc rejects 110001" "$TTJ_OVER_JSON" "False"
if printf '%s' "$TTJ_OVER_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['code']==22 and '60000..110000' in d['message']" 2>/dev/null; then
    ok "ttj_floor_mc rejection documents the 110000 maximum"
else
    fail "ttj_floor_mc rejection has wrong error: $TTJ_OVER_JSON"
fi
assert_file_eq "rejected ttj_floor_mc leaves prior value unchanged" "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc" "110000"
GPU_MAX_JSON="$(run_ctl set-thermal gpu_ceiling_mc 110000)"
assert_json_ok "gpu_ceiling_mc accepts 110000 boundary" "$GPU_MAX_JSON" "True"
assert_file_eq "gpu_ceiling_mc 110000 reaches mtk_gpufreq node" "$MOCK/sys/module/mtk_gpufreq_mt6789/parameters/thermal_ceiling_mc" "110000"
GPU_OVER_JSON="$(run_ctl set-thermal gpu_ceiling_mc 110001 || true)"
assert_json_ok "gpu_ceiling_mc rejects 110001" "$GPU_OVER_JSON" "False"
if printf '%s' "$GPU_OVER_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['code']==22 and '60000..110000' in d['message']" 2>/dev/null; then
    ok "gpu_ceiling_mc rejection documents the 110000 maximum"
else
    fail "gpu_ceiling_mc rejection has wrong error: $GPU_OVER_JSON"
fi
CPU_MAX_JSON="$(run_ctl set-thermal cpu_ceiling_mc 110000)"
assert_json_ok "CPU SSRM ceiling accepts the source-backed 110000 boundary" "$CPU_MAX_JSON" "True"
assert_file_eq "CPU SSRM 110000 reaches cpufreq_limit node" "$MOCK/sys/module/cpufreq_limit/parameters/thermal_ceiling_mc" "110000"
CPU_OVER_JSON="$(run_ctl set-thermal cpu_ceiling_mc 110001 || true)"
assert_json_ok "CPU SSRM ceiling rejects 110001" "$CPU_OVER_JSON" "False"
if printf '%s' "$CPU_OVER_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['code']==22 and '60000..110000' in d['message']" 2>/dev/null; then
    ok "CPU SSRM rejection documents the aligned 110000 maximum"
else
    fail "CPU SSRM rejection has wrong error: $CPU_OVER_JSON"
fi
assert_json_ok "CPU SSRM ceiling rejects below 60000" "$(run_ctl set-thermal cpu_ceiling_mc 59000 || true)" "False"
assert_file_eq "rejected CPU SSRM writes leave 110000 unchanged" "$MOCK/sys/module/cpufreq_limit/parameters/thermal_ceiling_mc" "110000"
# Restore the values used by the original drift/hysteresis assertions.
run_ctl set-thermal ttj_floor_mc 88000 >/dev/null
run_ctl set-thermal gpu_ceiling_mc 90000 >/dev/null
run_ctl set-thermal cpu_ceiling_mc 0 >/dev/null

# Drift re-apply
printf '72000\n' > "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc"
run_ctl daemon-tick >/dev/null
assert_file_eq "daemon-tick re-applies drifted ttj_floor_mc" "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc" "88000"
# Safety cutoff + hysteresis
run_ctl set-config thermal_safety_cutoff_mc 95000 >/dev/null
printf '96000\n' > "$MOCK/sys/class/thermal/thermal_zone0/temp"
run_ctl daemon-tick >/dev/null
assert_file_eq "safety cutoff drops ttj_floor_mc to 0" "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc" "0"
printf '94000\n' > "$MOCK/sys/class/thermal/thermal_zone0/temp"
run_ctl daemon-tick >/dev/null
assert_file_eq "hysteresis holds cutoff at 94 C" "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc" "0"
printf '92500\n' > "$MOCK/sys/class/thermal/thermal_zone0/temp"
run_ctl daemon-tick >/dev/null
assert_file_eq "cutoff clears <= 93 C & restores 88000" "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc" "88000"
run_ctl set-thermal ttj_floor_mc 110000 >/dev/null
printf '72000\n' > "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc"
run_ctl daemon-tick >/dev/null
assert_file_eq "daemon re-applies valid 110000 TTJ floor" "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc" "110000"
run_ctl set-thermal ttj_floor_mc 88000 >/dev/null
sed -i 's/^cpu_thermal_ceiling_mc=.*/cpu_thermal_ceiling_mc=110000/' "$MOCK/data/adb/helios_ext/config.conf"
printf '85000\n' > "$MOCK/sys/module/cpufreq_limit/parameters/thermal_ceiling_mc"
run_ctl daemon-tick >/dev/null
assert_file_eq "daemon re-applies valid 110000 CPU SSRM ceiling" "$MOCK/sys/module/cpufreq_limit/parameters/thermal_ceiling_mc" "110000"
sed -i 's/^cpu_thermal_ceiling_mc=.*/cpu_thermal_ceiling_mc=110001/' "$MOCK/data/adb/helios_ext/config.conf"
printf '85000\n' > "$MOCK/sys/module/cpufreq_limit/parameters/thermal_ceiling_mc"
run_ctl daemon-tick >/dev/null
assert_file_eq "daemon rejects out-of-range 110001 CPU SSRM ceiling" "$MOCK/sys/module/cpufreq_limit/parameters/thermal_ceiling_mc" "85000"
run_ctl set-thermal cpu_ceiling_mc 0 >/dev/null

echo "== 7b. Built-in helioz_limits runtime interface =="
HL_DIR="$MOCK/sys/module/helioz_limits/parameters"
HL_RAW_JSON="$(run_ctl helioz-limits-status)"
assert_json_ok "helioz-limits-status reads raw status" "$HL_RAW_JSON" "True"
if printf '%s' "$HL_RAW_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['read_only'] is True and d['status'].startswith('heat:') and 'ttj_mc takes 60000 to 110000 mC' in d['status']" 2>/dev/null; then
    ok "raw status is complete and explicitly read-only"
else
    fail "raw helioz_limits status payload incorrect: $HL_RAW_JSON"
fi
HL_STATUS_WRITE="$(run_ctl set-helioz-limits status 0 || true)"
assert_json_ok "status cannot be written through setter" "$HL_STATUS_WRITE" "False"
if printf '%s' "$HL_STATUS_WRITE" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['code']==13 and 'read-only' in d['message']" 2>/dev/null; then
    ok "read-only status rejection uses permission error"
else
    fail "read-only status rejection incorrect: $HL_STATUS_WRITE"
fi

HL_TTJ_JSON="$(run_ctl set-helioz-limits ttj_mc 105000)"
assert_json_ok "helioz ttj_mc accepts 105000" "$HL_TTJ_JSON" "True"
assert_file_eq "helioz ttj_mc reaches its own node" "$HL_DIR/ttj_mc" "105000"
if printf '%s' "$HL_TTJ_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); m=d['message']; assert d['applied']=='105000' and 'Runtime only' in m and 'not saved or re-applied at boot' in m and 'accelerated-wear' in m and 'above 95 °C is unverified' in m" 2>/dev/null; then
    ok "TTJ success returns runtime, heat, wear and hardware-verification warnings"
else
    fail "TTJ warning payload incorrect: $HL_TTJ_JSON"
fi
assert_json_ok "helioz ttj_mc rejects 59000" "$(run_ctl set-helioz-limits ttj_mc 59000 || true)" "False"
assert_json_ok "helioz ttj_mc rejects 110001" "$(run_ctl set-helioz-limits ttj_mc 110001 || true)" "False"
assert_file_eq "rejected TTJ values leave prior value unchanged" "$HL_DIR/ttj_mc" "105000"
assert_json_ok "helioz hold_budget accepts N" "$(run_ctl set-helioz-limits hold_budget N)" "True"
assert_file_eq "hold_budget N reaches independent node" "$HL_DIR/hold_budget" "N"
assert_json_ok "helioz hold_budget rejects invalid boolean" "$(run_ctl set-helioz-limits hold_budget maybe || true)" "False"
assert_file_eq "invalid hold_budget leaves N unchanged" "$HL_DIR/hold_budget" "N"
HL_FREQ_JSON="$(run_ctl set-helioz-limits freq_limits N)"
assert_json_ok "helioz freq_limits accepts N" "$HL_FREQ_JSON" "True"
assert_file_eq "freq_limits N reaches independent node" "$HL_DIR/freq_limits" "N"
if printf '%s' "$HL_FREQ_JSON" | python3 -c "import json,sys; m=json.load(sys.stdin)['message']; assert 'weak, cold, old, or nearly empty battery' in m and 'shut down under load' in m and \"CPU OC's own cap remains\" in m" 2>/dev/null; then
    ok "freq_limits=N returns weak-battery shutdown and CPU-OC-cap warnings"
else
    fail "freq_limits warning payload incorrect: $HL_FREQ_JSON"
fi
HL_CONFIG_JSON="$(run_ctl export-config)"
if printf '%s' "$HL_CONFIG_JSON" | python3 -c "import json,sys; s=json.load(sys.stdin)['saved']; assert not {'ttj_mc','hold_budget','freq_limits','helioz_limits'} & set(s)" 2>/dev/null; then
    ok "helioz_limits values are absent from persistent config"
else
    fail "helioz_limits leaked into persistent config: $HL_CONFIG_JSON"
fi

# Neither safe boot-apply nor the module thermal daemon may alter runtime-only values.
run_ctl disarm-boot >/dev/null
run_ctl set-config apply_safe_on_boot 1 >/dev/null
run_ctl boot-apply >/dev/null
assert_file_eq "boot-apply does not reset runtime ttj_mc" "$HL_DIR/ttj_mc" "105000"
assert_file_eq "boot-apply does not reset runtime hold_budget" "$HL_DIR/hold_budget" "N"
assert_file_eq "boot-apply does not reset runtime freq_limits" "$HL_DIR/freq_limits" "N"
run_ctl set-config thermal_safety_cutoff_mc 95000 >/dev/null
printf '96000\n' > "$MOCK/sys/class/thermal/thermal_zone0/temp"
run_ctl daemon-tick >/dev/null
assert_file_eq "thermal safety cutoff leaves built-in ttj_mc untouched" "$HL_DIR/ttj_mc" "105000"
assert_file_eq "thermal safety cutoff leaves built-in freq_limits untouched" "$HL_DIR/freq_limits" "N"
printf '52000\n' > "$MOCK/sys/class/thermal/thermal_zone0/temp"
run_ctl set-config thermal_safety_cutoff_mc 0 >/dev/null

# The effective maximum can be lower than the defconfig ceiling.
sed -i 's/ttj_mc takes 60000 to 110000 mC/ttj_mc takes 60000 to 100000 mC/' "$HL_DIR/status"
HL_LIMITED_STATUS="$(run_ctl status thermal)"
if printf '%s' "$HL_LIMITED_STATUS" | python3 -c "import json,sys; h=json.load(sys.stdin)['helioz_limits']; assert h['ttj_max_mc']=='100000' and h['heat_state']=='available'" 2>/dev/null; then
    ok "telemetry honors lower kernel-reported TTJ maximum"
else
    fail "lower kernel-reported TTJ maximum not parsed: $HL_LIMITED_STATUS"
fi
HL_LIMITED_OVER="$(run_ctl set-helioz-limits ttj_mc 100001 || true)"
assert_json_ok "TTJ write above reported maximum is rejected" "$HL_LIMITED_OVER" "False"
if printf '%s' "$HL_LIMITED_OVER" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['code']==22 and '60000..100000' in d['message']" 2>/dev/null; then
    ok "TTJ rejection reports the effective 100000 maximum"
else
    fail "effective-maximum rejection incorrect: $HL_LIMITED_OVER"
fi
assert_json_ok "TTJ write at reported maximum is accepted" "$(run_ctl set-helioz-limits ttj_mc 100000)" "True"
assert_file_eq "effective-maximum boundary reaches node" "$HL_DIR/ttj_mc" "100000"
sed -i 's/ttj_mc takes 60000 to 100000 mC/ttj_mc takes 60000 to 110000 mC/' "$HL_DIR/status"

run_ctl reset-stock >/dev/null
assert_file_eq "explicit reset restores helioz ttj_mc=0" "$HL_DIR/ttj_mc" "0"
assert_file_eq "explicit reset restores hold_budget=Y" "$HL_DIR/hold_budget" "Y"
assert_file_eq "explicit reset restores freq_limits=Y" "$HL_DIR/freq_limits" "Y"
mv "$HL_DIR/freq_limits" "$HL_DIR/freq_limits.off"
mkdir "$HL_DIR/freq_limits"
HL_RESET_FAILURE="$(run_ctl reset-stock || true)"
assert_json_ok "explicit reset reports a failed helioz_limits restoration" "$HL_RESET_FAILURE" "False"
rmdir "$HL_DIR/freq_limits"
mv "$HL_DIR/freq_limits.off" "$HL_DIR/freq_limits"
assert_file_eq "failed reset still restores independent TTJ node" "$HL_DIR/ttj_mc" "0"
assert_file_eq "failed reset still restores independent budget node" "$HL_DIR/hold_budget" "Y"

mv "$HL_DIR" "$HL_DIR.off"
HL_MISSING_RAW="$(run_ctl helioz-limits-status || true)"
assert_json_ok "raw status reports missing interface" "$HL_MISSING_RAW" "False"
HL_MISSING_WRITE="$(run_ctl set-helioz-limits freq_limits N || true)"
assert_json_ok "writer reports missing built-in interface" "$HL_MISSING_WRITE" "False"
if printf '%s' "$HL_MISSING_WRITE" | python3 -c "import json,sys; assert json.load(sys.stdin)['code']==127" 2>/dev/null; then
    ok "missing helioz_limits interface returns availability error 127"
else
    fail "missing interface error incorrect: $HL_MISSING_WRITE"
fi
HL_MISSING_STATUS="$(run_ctl status thermal)"
if printf '%s' "$HL_MISSING_STATUS" | python3 -c "import json,sys; h=json.load(sys.stdin)['helioz_limits']; assert h['available'] is False and h['status_available'] is False and h['ttj_available'] is False" 2>/dev/null; then
    ok "telemetry reports built-in interface absent without affecting module thermal data"
else
    fail "missing-interface telemetry incorrect: $HL_MISSING_STATUS"
fi
mv "$HL_DIR.off" "$HL_DIR"

mv "$HL_DIR/freq_limits" "$HL_DIR/freq_limits.off"
assert_json_ok "hold_budget remains writable when freq_limits is absent" "$(run_ctl set-helioz-limits hold_budget Y)" "True"
assert_json_ok "missing freq_limits node is rejected independently" "$(run_ctl set-helioz-limits freq_limits Y || true)" "False"
HL_PARTIAL_STATUS="$(run_ctl status thermal)"
if printf '%s' "$HL_PARTIAL_STATUS" | python3 -c "import json,sys; h=json.load(sys.stdin)['helioz_limits']; assert h['available'] is True and h['hold_budget_available'] is True and h['freq_limits_available'] is False" 2>/dev/null; then
    ok "telemetry tracks each helioz_limits node independently"
else
    fail "partial-interface telemetry incorrect: $HL_PARTIAL_STATUS"
fi
mv "$HL_DIR/freq_limits.off" "$HL_DIR/freq_limits"
run_ctl disarm-boot >/dev/null

echo "== 7c. Built-in Memory, kswapd affinity & read-only memreport =="
MM_DIR="$MOCK/sys/module/helioz_mm/parameters"
MEM_STATUS_JSON="$(run_ctl status memory)"
if printf '%s' "$MEM_STATUS_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); m=d['memory']; assert d['scope']=='memory' and d['thermal'] is None and d['vm']['mem_total_kb']=='3742848' and m['swapin_cma']=='Y' and m['lowfile_dump']=='N' and m['kswapd_mask']=='FF' and len(m['kswapd_threads'])==2" 2>/dev/null; then
    ok "memory scope returns Memory and VM telemetry without thermal payload"
else
    fail "memory scoped status incorrect: $MEM_STATUS_JSON"
fi
MEM_COMMAND_JSON="$(run_ctl memory-status)"
assert_json_ok "memory-status command emits valid JSON" "$MEM_COMMAND_JSON" "True"

SWAP_STOCK_JSON="$(run_ctl set-helioz-mm swapin_cma N)"
assert_json_ok "swapin_cma accepts stock-kernel N" "$SWAP_STOCK_JSON" "True"
assert_file_eq "swapin_cma N reaches its independent node" "$MM_DIR/swapin_cma" "N"
if printf '%s' "$SWAP_STOCK_JSON" | python3 -c "import json,sys; m=json.load(sys.stdin)['message']; assert 'Runtime only' in m and 'Stock-kernel behavior' in m and 'already there remain' in m" 2>/dev/null; then
    ok "swapin_cma=N explains stock behavior and existing CMA pages"
else
    fail "swapin_cma warning payload incorrect: $SWAP_STOCK_JSON"
fi
assert_json_ok "swapin_cma rejects invalid boolean" "$(run_ctl set-helioz-mm swapin_cma maybe || true)" "False"
assert_file_eq "invalid swapin_cma leaves prior value unchanged" "$MM_DIR/swapin_cma" "N"
LOWFILE_JSON="$(run_ctl set-helioz-mm lowfile_dump Y)"
assert_json_ok "lowfile_dump accepts stock-kernel Y" "$LOWFILE_JSON" "True"
assert_file_eq "lowfile_dump Y reaches its independent node" "$MM_DIR/lowfile_dump" "Y"
if printf '%s' "$LOWFILE_JSON" | python3 -c "import json,sys; m=json.load(sys.stdin)['message']; assert '300 MB' in m and 'one line per process' in m and 'during reclaim' in m and '10 s' in m" 2>/dev/null; then
    ok "lowfile_dump=Y warns about per-process reclaim-time dump overhead"
else
    fail "lowfile_dump warning payload incorrect: $LOWFILE_JSON"
fi
mv "$MM_DIR/swapin_cma" "$MM_DIR/swapin_cma.off"
MISSING_MM_JSON="$(run_ctl set-helioz-mm swapin_cma Y || true)"
mv "$MM_DIR/swapin_cma.off" "$MM_DIR/swapin_cma"
assert_json_ok "missing independent helioz_mm node is returned" "$MISSING_MM_JSON" "False"
if printf '%s' "$MISSING_MM_JSON" | python3 -c "import json,sys; assert json.load(sys.stdin)['code']==127" 2>/dev/null; then
    ok "missing helioz_mm writer returns availability error 127"
else
    fail "missing helioz_mm writer error incorrect: $MISSING_MM_JSON"
fi
mv "$MM_DIR/lowfile_dump" "$MM_DIR/lowfile_dump.off"
mkdir "$MM_DIR/lowfile_dump"
REJECTED_MM_JSON="$(run_ctl set-helioz-mm lowfile_dump N || true)"
rmdir "$MM_DIR/lowfile_dump"
mv "$MM_DIR/lowfile_dump.off" "$MM_DIR/lowfile_dump"
assert_json_ok "rejected helioz_mm write is returned" "$REJECTED_MM_JSON" "False"
assert_file_eq "rejected lowfile_dump write preserves prior readback" "$MM_DIR/lowfile_dump" "Y"

KS_STOCK_JSON="$(run_ctl set-kswapd-cpus 0x3f)"
assert_json_ok "kswapd accepts 0x3f and canonicalizes it" "$KS_STOCK_JSON" "True"
assert_file_match "kswapd0 readback uses stock CPUs 0-5" "$MOCK/proc/61/status" '^Cpus_allowed_list:[[:space:]]*0-5$'
assert_file_match "kswapd1 readback uses stock CPUs 0-5" "$MOCK/proc/62/status" '^Cpus_allowed_list:[[:space:]]*0-5$'
if printf '%s' "$KS_STOCK_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['applied']=='3F' and 'Updated 2 kswapd thread(s)' in d['message'] and 'Cortex-A55' in d['message']" 2>/dev/null; then
    ok "kswapd success reports canonical mask, every thread and stock core meaning"
else
    fail "kswapd stock payload incorrect: $KS_STOCK_JSON"
fi
KS_CUSTOM_JSON="$(run_ctl set-kswapd-cpus 5)"
assert_json_ok "kswapd accepts a custom hexadecimal mask" "$KS_CUSTOM_JSON" "True"
assert_file_match "custom mask readback preserves noncontiguous CPUs" "$MOCK/proc/61/status" '^Cpus_allowed_list:[[:space:]]*0,2$'
KS_MIXED_JSON="$(run_ctl memory-status)"
if printf '%s' "$KS_MIXED_JSON" | python3 -c "import json,sys; m=json.load(sys.stdin)['memory']; assert m['kswapd_mask']=='5' and m['kswapd_cpus_allowed']=='0,2'" 2>/dev/null; then
    ok "telemetry converts noncontiguous CPU lists back to a mask"
else
    fail "custom mask telemetry incorrect: $KS_MIXED_JSON"
fi
KS_HELIOS_JSON="$(run_ctl set-kswapd-cpus FF)"
assert_json_ok "kswapd accepts Helios FF mask" "$KS_HELIOS_JSON" "True"
if printf '%s' "$KS_HELIOS_JSON" | python3 -c "import json,sys; m=json.load(sys.stdin)['message']; assert 'all eight cores' in m and 'increase power' in m and 'unverified' in m and 'Runtime only until reboot' in m" 2>/dev/null; then
    ok "kswapd=FF returns fast-core power and unverified-impact warnings"
else
    fail "kswapd Helios warning payload incorrect: $KS_HELIOS_JSON"
fi
for bad_mask in 0 100 GG -1 ''; do
    assert_json_ok "invalid kswapd mask '$bad_mask' rejected" "$(run_ctl set-kswapd-cpus "$bad_mask" || true)" "False"
done
assert_file_match "invalid masks leave kswapd0 at FF" "$MOCK/proc/61/status" '^Cpus_allowed_list:[[:space:]]*0-7$'
MISSING_TASKSET_JSON="$(HELIOS_SYS_ROOT="$MOCK" HELIOS_TASKSET='' sh "$CTL" set-kswapd-cpus 3F || true)"
assert_json_ok "missing taskset fails closed" "$MISSING_TASKSET_JSON" "False"
if printf '%s' "$MISSING_TASKSET_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['code']==127 and 'not changed' in d['message']" 2>/dev/null; then
    ok "missing taskset returns availability error and says no change"
else
    fail "missing taskset payload incorrect: $MISSING_TASKSET_JSON"
fi
: > "$MOCK/taskset.ignore"
KS_NOOP_JSON="$(run_ctl set-kswapd-cpus 3F || true)"
rm -f "$MOCK/taskset.ignore"
assert_json_ok "successful taskset no-op is rejected by readback" "$KS_NOOP_JSON" "False"
if printf '%s' "$KS_NOOP_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['code']==1 and 'readback' in d['message'] and d['applied']=='FF'" 2>/dev/null; then
    ok "affinity mismatch reports actual and requested masks"
else
    fail "affinity no-op payload incorrect: $KS_NOOP_JSON"
fi
printf 'all\n' > "$MOCK/taskset.fail"
KS_FAIL_JSON="$(run_ctl set-kswapd-cpus 3F || true)"
rm -f "$MOCK/taskset.fail"
assert_json_ok "taskset tool failure is returned" "$KS_FAIL_JSON" "False"
assert_file_match "failed first taskset leaves kswapd0 unchanged" "$MOCK/proc/61/status" '^Cpus_allowed_list:[[:space:]]*0-7$'
printf '62\n' > "$MOCK/taskset.fail"
KS_PARTIAL_JSON="$(run_ctl set-kswapd-cpus 3F || true)"
rm -f "$MOCK/taskset.fail"
assert_json_ok "per-PID failure after an earlier success is returned" "$KS_PARTIAL_JSON" "False"
if printf '%s' "$KS_PARTIAL_JSON" | python3 -c "import json,sys; m=json.load(sys.stdin)['message']; assert '1 earlier thread(s) may already have changed' in m and 'Verify every kswapd thread' in m" 2>/dev/null; then
    ok "partial affinity update explicitly warns about earlier changed threads"
else
    fail "partial affinity payload incorrect: $KS_PARTIAL_JSON"
fi
assert_file_match "partial update records actual kswapd0 change" "$MOCK/proc/61/status" '^Cpus_allowed_list:[[:space:]]*0-5$'
assert_file_match "partial update leaves failed kswapd1 unchanged" "$MOCK/proc/62/status" '^Cpus_allowed_list:[[:space:]]*0-7$'
run_ctl set-kswapd-cpus FF >/dev/null
mv "$MOCK/proc/62/status" "$MOCK/proc/62/status.off"
KS_PREFLIGHT_JSON="$(run_ctl set-kswapd-cpus 3F || true)"
assert_json_ok "unreadable second thread fails during preflight" "$KS_PREFLIGHT_JSON" "False"
assert_file_match "preflight failure attempts no kswapd0 write" "$MOCK/proc/61/status" '^Cpus_allowed_list:[[:space:]]*0-7$'
mv "$MOCK/proc/62/status.off" "$MOCK/proc/62/status"
sed -i 's/^Cpus_allowed_list:.*/Cpus_allowed_list:\t0-5/' "$MOCK/proc/61/status"
MIXED_STATUS_JSON="$(run_ctl memory-status)"
if printf '%s' "$MIXED_STATUS_JSON" | python3 -c "import json,sys; m=json.load(sys.stdin)['memory']; assert m['kswapd_read_complete'] is True and m['kswapd_mask']=='' and len(m['kswapd_threads'])==2 and m['kswapd_threads'][0]['cpus_allowed_mask']=='3F' and m['kswapd_threads'][1]['cpus_allowed_mask']=='FF'" 2>/dev/null; then
    ok "telemetry preserves per-thread values when affinity is mixed"
else
    fail "mixed affinity telemetry incorrect: $MIXED_STATUS_JSON"
fi
run_ctl set-kswapd-cpus FF >/dev/null

STOCK_PROFILE_JSON="$(run_ctl restore-memory stock)"
assert_json_ok "dedicated stock-kernel Memory profile applies N/Y/3F" "$STOCK_PROFILE_JSON" "True"
assert_file_eq "stock profile sets swapin_cma=N" "$MM_DIR/swapin_cma" "N"
assert_file_eq "stock profile sets lowfile_dump=Y" "$MM_DIR/lowfile_dump" "Y"
assert_file_match "stock profile sets kswapd0=3F" "$MOCK/proc/61/status" '^Cpus_allowed_list:[[:space:]]*0-5$'
assert_file_match "stock profile sets kswapd1=3F" "$MOCK/proc/62/status" '^Cpus_allowed_list:[[:space:]]*0-5$'
assert_json_ok "restore-memory rejects a missing profile with JSON" "$(run_ctl restore-memory || true)" "False"
assert_json_ok "restore-memory rejects an invalid mode with JSON" "$(run_ctl restore-memory helios bogus || true)" "False"
assert_json_ok "restore-memory rejects extra arguments with JSON" "$(run_ctl restore-memory helios required extra || true)" "False"
HELIOS_PROFILE_JSON="$(run_ctl restore-memory helios)"
assert_json_ok "dedicated Helios Memory profile applies Y/N/FF" "$HELIOS_PROFILE_JSON" "True"
assert_file_eq "Helios profile sets swapin_cma=Y" "$MM_DIR/swapin_cma" "Y"
assert_file_eq "Helios profile sets lowfile_dump=N" "$MM_DIR/lowfile_dump" "N"
assert_file_match "Helios profile sets kswapd0=FF" "$MOCK/proc/61/status" '^Cpus_allowed_list:[[:space:]]*0-7$'
MEM_CONFIG_JSON="$(run_ctl export-config)"
if printf '%s' "$MEM_CONFIG_JSON" | python3 -c "import json,sys; s=json.load(sys.stdin)['saved']; assert not {'swapin_cma','lowfile_dump','kswapd_mask','helioz_mm','memory'} & set(s)" 2>/dev/null; then
    ok "Memory values are absent from persistent config"
else
    fail "Memory values leaked into persistent config: $MEM_CONFIG_JSON"
fi

# Runtime-only exclusion covers boot-apply, daemon maintenance and the old
# quick Stock preset. The explicit global reset intentionally uses Y/N/FF.
run_ctl restore-memory stock >/dev/null
run_ctl set-config apply_safe_on_boot 1 >/dev/null
run_ctl boot-apply >/dev/null
run_ctl daemon-tick >/dev/null
assert_file_eq "boot-apply and daemon leave swapin_cma untouched" "$MM_DIR/swapin_cma" "N"
assert_file_eq "boot-apply and daemon leave lowfile_dump untouched" "$MM_DIR/lowfile_dump" "Y"
assert_file_match "boot-apply and daemon leave kswapd affinity untouched" "$MOCK/proc/61/status" '^Cpus_allowed_list:[[:space:]]*0-5$'
run_ctl apply-preset stock >/dev/null
assert_file_eq "quick Stock preset preserves swapin_cma" "$MM_DIR/swapin_cma" "N"
assert_file_eq "quick Stock preset preserves lowfile_dump" "$MM_DIR/lowfile_dump" "Y"
assert_file_match "quick Stock preset preserves kswapd affinity" "$MOCK/proc/61/status" '^Cpus_allowed_list:[[:space:]]*0-5$'
GLOBAL_RESET_JSON="$(run_ctl reset-stock)"
assert_json_ok "global reset applies selected Helios Memory defaults" "$GLOBAL_RESET_JSON" "True"
assert_file_eq "global reset sets swapin_cma=Y" "$MM_DIR/swapin_cma" "Y"
assert_file_eq "global reset sets lowfile_dump=N" "$MM_DIR/lowfile_dump" "N"
assert_file_match "global reset sets kswapd=FF" "$MOCK/proc/61/status" '^Cpus_allowed_list:[[:space:]]*0-7$'
if printf '%s' "$GLOBAL_RESET_JSON" | python3 -c "import json,sys; m=json.load(sys.stdin)['message']; assert 'Y/N/FF' in m and 'not stock Android N/Y/3F' in m and 'Readback verified for every available Memory component' in m" 2>/dev/null; then
    ok "global reset message distinguishes Helios defaults and confirms readback"
else
    fail "global reset Memory message incorrect: $GLOBAL_RESET_JSON"
fi

mv "$MM_DIR/swapin_cma" "$MM_DIR/swapin_cma.off"
OPTIONAL_PARTIAL_JSON="$(run_ctl reset-stock)"
assert_json_ok "global reset reports an optional missing-node skip" "$OPTIONAL_PARTIAL_JSON" "True"
assert_file_eq "optional partial reset still applies lowfile_dump=N" "$MM_DIR/lowfile_dump" "N"
assert_file_match "optional partial reset still applies kswapd=FF" "$MOCK/proc/61/status" '^Cpus_allowed_list:[[:space:]]*0-7$'
if printf '%s' "$OPTIONAL_PARTIAL_JSON" | python3 -c "import json,sys; m=json.load(sys.stdin)['message']; assert '1 unavailable Memory component(s) were skipped' in m and 'verify memory-status' in m" 2>/dev/null; then
    ok "optional partial reset names the skipped component count"
else
    fail "optional partial reset message incorrect: $OPTIONAL_PARTIAL_JSON"
fi
mv "$MM_DIR/swapin_cma.off" "$MM_DIR/swapin_cma"
run_ctl restore-memory helios >/dev/null
mv "$MM_DIR/lowfile_dump" "$MM_DIR/lowfile_dump.off"
mkdir "$MM_DIR/lowfile_dump"
REJECTED_RESET_JSON="$(run_ctl reset-stock || true)"
rmdir "$MM_DIR/lowfile_dump"
mv "$MM_DIR/lowfile_dump.off" "$MM_DIR/lowfile_dump"
assert_json_ok "global reset fails when an existing Memory node rejects writing" "$REJECTED_RESET_JSON" "False"
if printf '%s' "$REJECTED_RESET_JSON" | python3 -c "import json,sys; m=json.load(sys.stdin)['message']; assert 'completed only partially' in m and 'Memory could not be restored to Helios defaults Y/N/FF' in m" 2>/dev/null; then
    ok "rejected Memory reset write returns an explicit partial-failure error"
else
    fail "rejected Memory reset error incorrect: $REJECTED_RESET_JSON"
fi
run_ctl restore-memory helios >/dev/null

mv "$MM_DIR/swapin_cma" "$MM_DIR/swapin_cma.off"
PARTIAL_PROFILE_JSON="$(run_ctl restore-memory stock || true)"
assert_json_ok "dedicated profile reports a missing required component" "$PARTIAL_PROFILE_JSON" "False"
assert_file_eq "partial profile still applies independent lowfile_dump" "$MM_DIR/lowfile_dump" "Y"
assert_file_match "partial profile still applies independent kswapd mask" "$MOCK/proc/61/status" '^Cpus_allowed_list:[[:space:]]*0-5$'
mv "$MM_DIR/swapin_cma.off" "$MM_DIR/swapin_cma"
run_ctl restore-memory helios >/dev/null
mv "$MM_DIR" "$MM_DIR.off"
mv "$MOCK/proc/61/comm" "$MOCK/proc/61/comm.off"
mv "$MOCK/proc/62/comm" "$MOCK/proc/62/comm.off"
OPTIONAL_RESET_JSON="$(run_ctl reset-stock)"
assert_json_ok "general reset skips cleanly when all optional Memory controls are absent" "$OPTIONAL_RESET_JSON" "True"
if printf '%s' "$OPTIONAL_RESET_JSON" | python3 -c "import json,sys; m=json.load(sys.stdin)['message']; assert 'No Memory interfaces were present; Memory restoration was skipped' in m" 2>/dev/null; then
    ok "no-interface global reset explicitly reports the Memory skip"
else
    fail "no-interface global reset message incorrect: $OPTIONAL_RESET_JSON"
fi
NO_MEMORY_PROFILE_JSON="$(run_ctl restore-memory helios || true)"
assert_json_ok "dedicated profile fails when no Memory controls exist" "$NO_MEMORY_PROFILE_JSON" "False"
if printf '%s' "$NO_MEMORY_PROFILE_JSON" | python3 -c "import json,sys; assert json.load(sys.stdin)['code']==127" 2>/dev/null; then
    ok "missing dedicated Memory profile returns availability error 127"
else
    fail "missing Memory profile error incorrect: $NO_MEMORY_PROFILE_JSON"
fi
mv "$MM_DIR.off" "$MM_DIR"
mv "$MOCK/proc/61/comm.off" "$MOCK/proc/61/comm"
mv "$MOCK/proc/62/comm.off" "$MOCK/proc/62/comm"
run_ctl restore-memory helios >/dev/null

MEMREPORT_JSON="$(run_ctl memreport)"
assert_json_ok "bundled memreport returns valid JSON" "$MEMREPORT_JSON" "True"
if printf '%s' "$MEMREPORT_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); r=d['report']; assert d['read_only'] is True and 'app/package names' in d['privacy_warning'] and 'Review before sharing' in d['privacy_warning'] and 'memreport 1' in r and 'swapin_cma Y' in r and 'lowfile_dump N' in r and 'kswapd0 pid 61 cpus 0-7' in r" 2>/dev/null; then
    ok "memreport includes live Memory/kswapd data and explicit privacy warning"
else
    fail "memreport payload incorrect: $MEMREPORT_JSON"
fi
assert_file_eq "memreport does not change swapin_cma" "$MM_DIR/swapin_cma" "Y"
assert_file_eq "memreport does not change lowfile_dump" "$MM_DIR/lowfile_dump" "N"
MISSING_REPORT_JSON="$(HELIOS_SYS_ROOT="$MOCK" HELIOS_TASKSET="$MOCK/bin/taskset" HELIOS_MEMREPORT_SCRIPT="$MOCK/absent-memreport" sh "$CTL" memreport || true)"
assert_json_ok "missing bundled memreport fails cleanly" "$MISSING_REPORT_JSON" "False"
if printf '%s' "$MISSING_REPORT_JSON" | python3 -c "import json,sys; assert json.load(sys.stdin)['code']==127" 2>/dev/null; then
    ok "missing memreport returns availability error 127"
else
    fail "missing memreport error incorrect: $MISSING_REPORT_JSON"
fi
run_ctl disarm-boot >/dev/null

echo "== 8. TCP & VM controls =="
assert_json_ok "tcp cubic" "$(run_ctl set-net tcp_congestion cubic)" "True"
assert_file_eq "tcp written cubic" "$MOCK/proc/sys/net/ipv4/tcp_congestion_control" "cubic"
assert_json_ok "tcp invalid rejected" "$(run_ctl set-net tcp_congestion bogus || true)" "False"
assert_json_ok "tcp bbr" "$(run_ctl set-net tcp_congestion bbr)" "True"
assert_json_ok "default_qdisc fq_codel" "$(run_ctl set-net default_qdisc fq_codel)" "True"
assert_json_ok "restore-vm Helios 4GB defaults" "$(run_ctl restore-vm)" "True"
assert_file_eq "vm swappiness 100" "$MOCK/proc/sys/vm/swappiness" "100"
assert_file_eq "vm page-cluster 0" "$MOCK/proc/sys/vm/page-cluster" "0"
assert_file_eq "vm dirty_bg 5" "$MOCK/proc/sys/vm/dirty_background_ratio" "5"
assert_file_eq "vm dirty_ratio 15" "$MOCK/proc/sys/vm/dirty_ratio" "15"

echo "== 9. Boot completion, latched guard & explicit disarm =="
# Start with a known configuration and a cleared guard.
run_ctl reset-boot-guard >/dev/null
run_ctl reset-stock >/dev/null
run_ctl set-cpu-oc little_khz 2400000 >/dev/null
run_ctl set-cpu-oc big_khz 2500000 >/dev/null
run_ctl set-gpu oc_khz 1250000 >/dev/null

# Neither safe nor risky writers may run before Android confirms boot completion.
run_ctl set-config apply_safe_on_boot 1 >/dev/null
run_ctl set-config apply_oc_on_boot 1 >/dev/null
run_ctl set-gov 0 performance >/dev/null
printf 'schedutil\n' > "$MOCK/sys/devices/system/cpu/cpufreq/policy0/scaling_governor"
printf '0\n' > "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz"
printf '0\n' > "$MOCK/prop/sys.boot_completed"
if run_ctl boot-apply >/dev/null 2>&1; then
    fail "incomplete boot is rejected"
else
    ok "incomplete boot is rejected"
fi
assert_file_eq "incomplete boot does not apply safe settings" "$MOCK/sys/devices/system/cpu/cpufreq/policy0/scaling_governor" "schedutil"
assert_file_eq "incomplete boot does not apply OC" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "0"
assert_file_eq "incomplete boot does not increment guard" "$MOCK/data/adb/helios_ext/boot_guard" "0"
printf '1\n' > "$MOCK/prop/sys.boot_completed"
run_ctl set-config apply_safe_on_boot 0 >/dev/null

# Two incomplete boots may apply while the stability window is pending; the
# next incomplete boot must trip and latch rather than apply a third time.
printf '0\n' > "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz"
run_ctl boot-apply >/dev/null
assert_file_eq "boot-apply 1 sets guard=1" "$MOCK/data/adb/helios_ext/boot_guard" "1"
assert_file_eq "boot-apply 1 applies saved little clock" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "2400000"
printf '0\n' > "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz"
run_ctl boot-apply >/dev/null
assert_file_eq "boot-apply 2 sets guard=2" "$MOCK/data/adb/helios_ext/boot_guard" "2"
printf '0\n' > "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz"
run_ctl boot-apply >/dev/null
assert_file_eq "boot-apply 3 skips OC after guard trip" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "0"
assert_file_eq "guard trip leaves counter latched" "$MOCK/data/adb/helios_ext/boot_guard" "2"
assert_saved_eq "guard trip disarms risky boot apply" "apply_oc_on_boot" "0"
if [ -s "$MOCK/data/adb/helios_ext/boot_notice" ]; then ok "guard trip creates a persistent notice"; else fail "guard trip notice missing"; fi

# The delayed callback must not clear a real trip or re-arm the saved OC.
run_ctl boot-mark-ok >/dev/null
assert_file_eq "boot-mark-ok cannot clear a latched trip" "$MOCK/data/adb/helios_ext/boot_guard" "2"
assert_saved_eq "boot-mark-ok cannot re-arm risky boot apply" "apply_oc_on_boot" "0"
REARM_JSON="$(run_ctl set-config apply_oc_on_boot 1 || true)"
assert_json_ok "latched guard rejects direct re-arm" "$REARM_JSON" "False"
assert_saved_eq "rejected re-arm leaves flag off" "apply_oc_on_boot" "0"
BATCH_REARM_JSON="$(run_ctl set-config-batch thermal_maintain_interval=30 apply_oc_on_boot=1 || true)"
assert_json_ok "latched guard rejects batch re-arm before writes" "$BATCH_REARM_JSON" "False"
assert_saved_eq "batch re-arm does not change interval" "thermal_maintain_interval" "15"

# Explicit reset clears the latch but deliberately leaves risky boot apply OFF;
# saved tuning survives for review and a separate manual opt-in.
run_ctl reset-boot-guard >/dev/null
assert_file_eq "reset-boot-guard zeroes counter" "$MOCK/data/adb/helios_ext/boot_guard" "0"
assert_saved_eq "reset-boot-guard keeps risky boot apply off" "apply_oc_on_boot" "0"
assert_saved_eq "reset-boot-guard preserves saved little clock" "cpu_little_khz" "2400000"
if [ ! -e "$MOCK/data/adb/helios_ext/boot_notice" ]; then ok "reset-boot-guard clears latched notice"; else fail "reset-boot-guard left notice"; fi
printf '0\n' > "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz"
run_ctl boot-apply >/dev/null
assert_file_eq "reset alone does not re-apply saved OC" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "0"
run_ctl set-config apply_oc_on_boot 1 >/dev/null
assert_saved_eq "manual opt-in works after explicit reset" "apply_oc_on_boot" "1"
run_ctl reset-boot-guard >/dev/null

# A partial OC/EEM application must fail, roll live clocks toward stock, latch,
# and preserve the saved recipe instead of logging success or erasing it.
run_ctl reset-stock >/dev/null
run_ctl set-cpu-oc little_khz 2400000 >/dev/null
run_ctl set-cpu-oc big_khz 2500000 >/dev/null
run_ctl set-gpu oc_khz 1250000 >/dev/null
run_ctl set-eem offset 0 -2 >/dev/null
run_ctl set-config apply_oc_on_boot 1 >/dev/null
mv "$MOCK/proc/eem/eem_offset" "$MOCK/proc/eem/eem_offset.off"
mkdir "$MOCK/proc/eem/eem_offset"
if run_ctl boot-apply >/dev/null 2>&1; then
    fail "EEM writer failure fails boot apply"
else
    ok "EEM writer failure fails boot apply"
fi
assert_file_eq "writer failure rolls little clock to stock" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "0"
assert_file_eq "writer failure rolls big clock to stock" "$MOCK/sys/module/helioz_cpu_oc/parameters/big_khz" "0"
assert_file_eq "writer failure rolls GPU clock to stock" "$MOCK/sys/module/mtk_gpufreq_mt6789/parameters/oc_khz" "0"
assert_saved_eq "writer failure disarms risky boot apply" "apply_oc_on_boot" "0"
assert_saved_eq "writer failure preserves saved little clock" "cpu_little_khz" "2400000"
assert_saved_eq "writer failure preserves saved big clock" "cpu_big_khz" "2500000"
assert_saved_eq "writer failure preserves saved GPU clock" "gpu_oc_khz" "1250000"
assert_file_eq "writer failure latches guard" "$MOCK/data/adb/helios_ext/boot_guard" "2"
if grep -q 'eem_offset_0' "$MOCK/data/adb/helios_ext/boot_notice"; then ok "writer failure identifies failed EEM stage"; else fail "writer failure notice lacks failed stage"; fi
rmdir "$MOCK/proc/eem/eem_offset"
mv "$MOCK/proc/eem/eem_offset.off" "$MOCK/proc/eem/eem_offset"
run_ctl reset-boot-guard >/dev/null
run_ctl reset-stock >/dev/null

# Installation/update uses the same disarm operation and preserves tuning values.
run_ctl set-cpu-oc little_khz 2300000 >/dev/null
run_ctl set-config apply_safe_on_boot 1 >/dev/null
run_ctl set-config apply_oc_on_boot 1 >/dev/null
sed -i 's/^thermal_maintain_enabled=.*/thermal_maintain_enabled=1/' "$MOCK/data/adb/helios_ext/config.conf"
run_ctl disarm-boot >/dev/null
assert_saved_eq "update disarm turns safe boot apply off" "apply_safe_on_boot" "0"
assert_saved_eq "update disarm turns risky boot apply off" "apply_oc_on_boot" "0"
assert_saved_eq "update disarm turns thermal daemon off" "thermal_maintain_enabled" "0"
assert_saved_eq "update disarm preserves saved tuning" "cpu_little_khz" "2300000"

# Execute the real installer logic with only absolute paths redirected to the
# mock root; this covers the update path, not just the disarm command itself.
run_ctl set-config apply_safe_on_boot 1 >/dev/null
run_ctl set-config apply_oc_on_boot 1 >/dev/null
sed -i 's/^thermal_maintain_enabled=.*/thermal_maintain_enabled=1/' "$MOCK/data/adb/helios_ext/config.conf"
mkdir -p "$MOCK/installer-bin"
cat > "$MOCK/installer-bin/ui_print" <<'EOF'
#!/bin/sh
printf '%s\n' "$*"
EOF
cat > "$MOCK/installer-bin/set_perm" <<'EOF'
#!/bin/sh
exit 0
EOF
chmod +x "$MOCK/installer-bin/ui_print" "$MOCK/installer-bin/set_perm"
sed -e 's#/system/bin/sh#sh#g' -e "s#/data/adb/helios_ext#$MOCK/data/adb/helios_ext#g" \
    "$REPO_ROOT/module/customize.sh" > "$MOCK/customize-test.sh"
if (PATH="$MOCK/installer-bin:$PATH" HELIOS_SYS_ROOT="$MOCK" MODPATH="$REPO_ROOT/module" ARCH=arm64 \
    sh "$MOCK/customize-test.sh" >"$MOCK/installer.log" 2>&1); then
    ok "installer update completes with mock root"
else
    fail "installer update failed: $(cat "$MOCK/installer.log")"
fi
assert_saved_eq "installer update turns safe boot apply off" "apply_safe_on_boot" "0"
assert_saved_eq "installer update turns risky boot apply off" "apply_oc_on_boot" "0"
assert_saved_eq "installer update turns thermal daemon off" "thermal_maintain_enabled" "0"
assert_saved_eq "installer update preserves saved tuning" "cpu_little_khz" "2300000"

# Exercise service.sh's timeout path with fake property/sleep commands. The
# CLI also checks completion, so the expected clean exit proves the service did
# not fall through and invoke boot-apply after its wait expired.
run_ctl reset-boot-guard >/dev/null
run_ctl reset-stock >/dev/null
run_ctl set-cpu-oc little_khz 2400000 >/dev/null
run_ctl set-config apply_safe_on_boot 1 >/dev/null
run_ctl set-config apply_oc_on_boot 1 >/dev/null
run_ctl set-gov 0 performance >/dev/null
printf 'schedutil\n' > "$MOCK/sys/devices/system/cpu/cpufreq/policy0/scaling_governor"
printf '0\n' > "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz"
printf '0\n' > "$MOCK/prop/sys.boot_completed"
mkdir -p "$MOCK/service-root/bin" "$MOCK/service-bin"
ln -s "$CTL" "$MOCK/service-root/bin/heliosctl"
sed 's#/system/bin/sh#sh#g' "$REPO_ROOT/module/service.sh" > "$MOCK/service-root/service.sh"
cat > "$MOCK/service-bin/getprop" <<'EOF'
#!/bin/sh
[ "$1" = "sys.boot_completed" ] || exit 0
cat "$HELIOS_SYS_ROOT/prop/sys.boot_completed"
EOF
cat > "$MOCK/service-bin/sleep" <<'EOF'
#!/bin/sh
exit 0
EOF
chmod +x "$MOCK/service-bin/getprop" "$MOCK/service-bin/sleep"
if (PATH="$MOCK/service-bin:$PATH" HELIOS_SYS_ROOT="$MOCK" \
    sh "$MOCK/service-root/service.sh" >"$MOCK/service.log" 2>&1); then
    ok "service timeout exits without applying settings"
else
    fail "service timeout fell through to boot apply: $(cat "$MOCK/service.log")"
fi
assert_file_eq "service timeout leaves safe settings untouched" "$MOCK/sys/devices/system/cpu/cpufreq/policy0/scaling_governor" "schedutil"
assert_file_eq "service timeout leaves OC untouched" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "0"
assert_file_eq "service timeout leaves guard untouched" "$MOCK/data/adb/helios_ext/boot_guard" "0"
printf '1\n' > "$MOCK/prop/sys.boot_completed"
run_ctl reset-boot-guard >/dev/null
run_ctl reset-stock >/dev/null

# Fault-inject config persistence separately from kernel-node writes.
mv "$MOCK/data/adb/helios_ext/config.conf" "$MOCK/data/adb/helios_ext/config.conf.good"
mkdir "$MOCK/data/adb/helios_ext/config.conf"
PERSIST_JSON="$(run_ctl set-cpu-oc little_khz 2400000 || true)"
assert_json_ok "config persistence failure is returned by CPU writer" "$PERSIST_JSON" "False"
assert_file_eq "persistence failure does not hide the live kernel write" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "2400000"
printf '0\n' > "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz"
if run_ctl boot-apply >/dev/null 2>&1; then
    fail "boot apply fails closed when config is unavailable"
else
    ok "boot apply fails closed when config is unavailable"
fi
assert_file_eq "unavailable config prevents OC application" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "0"
rmdir "$MOCK/data/adb/helios_ext/config.conf"
mv "$MOCK/data/adb/helios_ext/config.conf.good" "$MOCK/data/adb/helios_ext/config.conf"
run_ctl set-cpu-oc little_khz 0 >/dev/null
run_ctl reset-stock >/dev/null

echo "== 10. Reset to stock & missing /proc/eem =="
run_ctl set-eem offset 2 4 >/dev/null
run_ctl set-eem clamp 3 -1 >/dev/null
assert_json_ok "reset-stock" "$(run_ctl reset-stock)" "True"
assert_file_eq "reset-stock zeroes gpu oc_khz" "$MOCK/sys/module/mtk_gpufreq_mt6789/parameters/oc_khz" "0"
assert_file_eq "reset-stock clears EEM bank 3 offset" "$MOCK/proc/eem/eem_offset" "3 0"
assert_file_eq "reset-stock clears EEM bank 3 clamp" "$MOCK/proc/eem/eem_setclamp" "3 0"
RESET_CONFIG="$(run_ctl export-config)"
if printf '%s' "$RESET_CONFIG" | python3 -c "import json,sys; s=json.load(sys.stdin)['saved']; assert all(s['eem_offset_'+str(i)]=='0' and s['eem_clamp_'+str(i)]=='0' for i in range(4))" 2>/dev/null; then
    ok "reset-stock clears persisted EEM controls on all four banks"
else
    fail "reset-stock left persisted EEM values: $RESET_CONFIG"
fi
rm -rf "$MOCK/proc/eem"
MISSING_STATUS="$(run_ctl status)"
if printf '%s' "$MISSING_STATUS" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['eem']['available'] is False" 2>/dev/null; then
    ok "status gracefully handles absent /proc/eem"
else
    fail "absent /proc/eem broke status JSON"
fi

echo "== 11. JS telemetry parsers unit tests =="
node -e "
const P = require('$REPO_ROOT/module/webroot/parsers.js');
const assert = require('assert');
const cpu = P.parseCpuOcStatus(\`little (cpu 0-5): stock 2000000 kHz, up to 3500000 kHz accepted
  voltage: 812500 uV at boot, up to 1200000 uV accepted
  top row set to: 2400000 kHz, at least 900000 uV
  csram row 0: 2400 MHz, 900000 uV (word 0x1, hw state 0x0)
  now: row 0 asked for, cores measured at about 2390000 kHz, pll 2400000 kHz (0x1 0x2), vproc11 900000 uV
  last request: 0; firmware values replaced: frequency 2 times, voltage 1 times
  table kHz/uV: 2400000/900000 1900000/787500\`);
assert.strictEqual(cpu.little.setKhz, 2400000);
assert.strictEqual(cpu.little.setUv, 900000);
assert.strictEqual(cpu.little.railName, 'vproc11');
assert.strictEqual(cpu.little.table.length, 2);

const eem = P.parseEem({
  offset_raw: 'bank 0: req_offset=-12 hw_offset=-12 ipi_ret=0\nbank 1: req_offset=35 hw_offset=30 ipi_ret=0',
  clamp_raw: 'bank 0: req_clamp=20 hw_clamp=20 ipi_ret=0',
  cur_volt_raw: 'id:0, DVFS_TABLE\n[0],freq = [2000], eem = [5c], pmic = [42]\nipi_ret:0'
});
assert.strictEqual(eem.offsets[0].req, -12);
assert.strictEqual(eem.offsets[1].hw, 30);
assert.strictEqual(eem.tables[0][0].pmicHex, '42');
assert.strictEqual(eem.ipiRet, 0);

const gpu = P.parseGpuStatus({
  oc_status_raw: 'top row: 1200000 kHz, 900.00 mV (without oc_khz and oc_uv: 1100000 kHz, 856.25 mV)\naccepted: oc_khz 1100000 to 2000000, oc_uv 856250 to 1100000\nnow: row 0, 1200000 kHz, 900.00 mV, GPU on\nhighest row allowed: 0 (no limit)\nsince the last change: GPU on 1000 ms, on the top row 500 ms, went there 4 times',
  gpufreq_status_raw: '[GPU-REALOPP]   FmeterFreq: 1199000, Con1Freq: 1200000, ReguVolt: 90000, ReguVsram: 95000\n[Common-Status] Aging: Enable, AVS: Enable, StressTest: Disable, GPM1.0: Disable',
  opp_table_raw: '[00] freq: 1200000, volt: 90000, vsram: 95000, posdiv: 1, vaging: 0, power: 1620',
  limit_table_raw: '   2      THERMAL_AP           7         -1         -1           1           1'
});
assert.strictEqual(gpu.topKhz, 1200000);
assert.strictEqual(gpu.topMs, 500);
assert.strictEqual(gpu.reguVolt, '900.00');
assert.strictEqual(gpu.oppRows[0].power, 1620);
assert.strictEqual(gpu.limitRows[0].name, 'THERMAL_AP');
console.log('  [PASS] parsers.js assertions passed');
" && PASS=$((PASS + 1)) || fail "parsers.js unit tests"

echo "== 11b. Preview boot-guard state machine =="
if node -e '
const assert = require("assert");
global.window = global;
require(process.argv[1]);
const bridge = global.HeliosBridge;
(async () => {
  let r = await bridge.call("set-cpu-oc", "little_khz", "2400000");
  assert.strictEqual(r.ok, true);
  r = await bridge.call("set-config", "apply_oc_on_boot", "1");
  assert.strictEqual(r.ok, true);
  await bridge.call("boot-apply");
  await bridge.call("boot-apply");
  await bridge.call("boot-apply");
  let s = await bridge.call("status");
  assert.strictEqual(s.config.boot_guard_count, 2);
  assert(s.config.boot_notice);
  assert.strictEqual(s.config.apply_oc_on_boot, false);
  await bridge.call("boot-mark-ok");
  s = await bridge.call("status");
  assert.strictEqual(s.config.boot_guard_count, 2);
  assert(s.config.boot_notice);
  r = await bridge.call("set-config", "apply_oc_on_boot", "1");
  assert.strictEqual(r.ok, false);
  await bridge.call("reset-boot-guard");
  s = await bridge.call("status");
  assert.strictEqual(s.config.boot_guard_count, 0);
  assert.strictEqual(s.config.boot_notice, "");
  assert.strictEqual(s.config.apply_oc_on_boot, false);
  assert.strictEqual(s.config.saved.cpu_little_khz, "2400000");
  await bridge.call("set-config", "thermal_maintain_interval", "30");
  r = await bridge.call("set-config-batch", "thermal_maintain_interval=45", "thermal_safety_cutoff_mc=1");
  assert.strictEqual(r.ok, false);
  s = await bridge.call("status");
  assert.strictEqual(s.config.saved.thermal_maintain_interval, "30");
  await bridge.call("set-config", "apply_safe_on_boot", "1");
  await bridge.call("disarm-boot");
  s = await bridge.call("status");
  assert.strictEqual(s.config.apply_safe_on_boot, false);
  assert.strictEqual(s.config.apply_oc_on_boot, false);
})().catch((error) => { console.error(error); process.exit(1); });
' "$REPO_ROOT/module/webroot/bridge.js"; then
    ok "Preview latch, timed callback, reset and disarm match CLI semantics"
else
    fail "Preview boot-guard state machine"
fi

echo "== 11c. Preview thermal boundaries match the CLI =="
if node -e '
const assert = require("assert");
global.window = global;
require(process.argv[1]);
const bridge = global.HeliosBridge;
(async () => {
  let r = await bridge.call("set-thermal", "ttj_floor_mc", "110000");
  assert.strictEqual(r.ok, true);
  r = await bridge.call("set-thermal", "ttj_floor_mc", "110001");
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 22);
  assert(r.message.includes("60000..110000"));
  let s = await bridge.call("status");
  assert.strictEqual(s.thermal.ttj_floor_mc, "110000");
  r = await bridge.call("set-thermal", "gpu_ceiling_mc", "110000");
  assert.strictEqual(r.ok, true);
  r = await bridge.call("set-thermal", "gpu_ceiling_mc", "110001");
  assert.strictEqual(r.ok, false);
  bridge.setSimFlags({ cpuLimitLoaded: true });
  r = await bridge.call("set-thermal", "cpu_ceiling_mc", "110000");
  assert.strictEqual(r.ok, true);
  r = await bridge.call("set-thermal", "cpu_ceiling_mc", "110001");
  assert.strictEqual(r.ok, false);
  assert(r.message.includes("60000..110000"));
  s = await bridge.call("status");
  assert.strictEqual(s.thermal.cpu_ceiling_mc, "110000");
  const pairs = [
    "cpu_little_khz=0", "cpu_big_khz=0", "cpu_little_uv=0", "cpu_big_uv=0",
    "eem_clamp_0=0", "eem_clamp_1=0", "eem_clamp_2=0", "eem_clamp_3=0",
    "eem_offset_0=0", "eem_offset_1=0", "eem_offset_2=0", "eem_offset_3=0",
    "gpu_volt_steps=0", "gpu_oc_khz=0", "gpu_oc_uv=0", "ttj_floor_mc=110000"
  ];
  r = await bridge.call("apply-tuning-preset", ...pairs);
  assert.strictEqual(r.ok, true);
  pairs[pairs.length - 1] = "ttj_floor_mc=110001";
  r = await bridge.call("apply-tuning-preset", ...pairs);
  assert.strictEqual(r.ok, false);
  s = await bridge.call("status");
  assert.strictEqual(s.thermal.ttj_floor_mc, "110000");
})().catch((error) => { console.error(error); process.exit(1); });
' "$REPO_ROOT/module/webroot/bridge.js"; then
    ok "Preview accepts 110000 for all three module thermal controls and rejects 110001"
else
    fail "Preview thermal boundary validation"
fi

echo "== 11d. Preview built-in helioz_limits parity & availability =="
if node -e '
const assert = require("assert");
global.window = global;
require(process.argv[1]);
const bridge = global.HeliosBridge;
(async () => {
  let s = await bridge.call("status");
  assert.strictEqual(s.helioz_limits.available, true);
  assert.strictEqual(s.helioz_limits.ttj_mc, "0");
  assert.strictEqual(s.helioz_limits.hold_budget, "Y");
  assert.strictEqual(s.helioz_limits.freq_limits, "Y");
  assert.strictEqual(s.helioz_limits.heat_state, "available");
  assert(s.helioz_limits.status_raw.includes("hardware reset at 113500 mC"));

  let r = await bridge.call("set-helioz-limits", "ttj_mc", "105000");
  assert.strictEqual(r.ok, true);
  assert(r.message.includes("Runtime only") && r.message.includes("accelerated-wear"));
  r = await bridge.call("set-helioz-limits", "ttj_mc", "110001");
  assert.strictEqual(r.ok, false);
  r = await bridge.call("set-helioz-limits", "hold_budget", "N");
  assert.strictEqual(r.ok, true);
  r = await bridge.call("set-helioz-limits", "freq_limits", "N");
  assert.strictEqual(r.ok, true);
  assert(r.message.includes("weak, cold, old, or nearly empty battery"));
  r = await bridge.call("helioz-limits-status");
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.read_only, true);
  assert(r.status.includes("frequency limits: ignored"));
  r = await bridge.call("set-helioz-limits", "status", "0");
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 13);

  const cfg = await bridge.call("export-config");
  for (const key of ["ttj_mc", "hold_budget", "freq_limits", "helioz_limits"]) assert(!(key in cfg.saved));
  await bridge.call("set-config", "apply_safe_on_boot", "1");
  await bridge.call("boot-apply");
  await bridge.call("daemon-tick");
  s = await bridge.call("status");
  assert.strictEqual(s.helioz_limits.ttj_mc, "105000");
  assert.strictEqual(s.helioz_limits.hold_budget, "N");
  assert.strictEqual(s.helioz_limits.freq_limits, "N");

  bridge.setSimFlags({ heliozTtjMaxMc: 100000 });
  r = await bridge.call("set-helioz-limits", "ttj_mc", "100001");
  assert.strictEqual(r.ok, false);
  assert(r.message.includes("60000..100000"));
  r = await bridge.call("set-helioz-limits", "ttj_mc", "100000");
  assert.strictEqual(r.ok, true);
  s = await bridge.call("status");
  assert.strictEqual(s.helioz_limits.ttj_max_mc, "100000");

  await bridge.call("reset-stock");
  s = await bridge.call("status");
  assert.strictEqual(s.helioz_limits.ttj_mc, "0");
  assert.strictEqual(s.helioz_limits.hold_budget, "Y");
  assert.strictEqual(s.helioz_limits.freq_limits, "Y");

  bridge.setSimFlags({ heliozHeatAvailable: false });
  r = await bridge.call("set-helioz-limits", "ttj_mc", "95000");
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 19);
  assert(r.message.includes("ENODEV"));
  r = await bridge.call("set-helioz-limits", "ttj_mc", "0");
  assert.strictEqual(r.ok, true);
  r = await bridge.call("set-helioz-limits", "hold_budget", "N");
  assert.strictEqual(r.ok, true);
  r = await bridge.call("set-helioz-limits", "freq_limits", "N");
  assert.strictEqual(r.ok, true);
  s = await bridge.call("status");
  assert.strictEqual(s.helioz_limits.heat_state, "unavailable");
  assert(s.helioz_limits.status_raw.includes("heat control of the firmware was not found"));

  bridge.setSimFlags({ heliozHeatAvailable: true, heliozLimitsLoaded: false });
  s = await bridge.call("status");
  assert.strictEqual(s.helioz_limits.available, false);
  r = await bridge.call("set-helioz-limits", "freq_limits", "Y");
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 127);
  r = await bridge.call("helioz-limits-status");
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 127);

  bridge.setSimFlags({ heliozLimitsLoaded: true, heliozTtjMaxMc: 110000 });
  await bridge.call("reset-stock");
  s = await bridge.call("status");
  assert.strictEqual(s.helioz_limits.ttj_mc, "0");
  assert.strictEqual(s.helioz_limits.hold_budget, "Y");
  assert.strictEqual(s.helioz_limits.freq_limits, "Y");
})().catch((error) => { console.error(error); process.exit(1); });
' "$REPO_ROOT/module/webroot/bridge.js"; then
    ok "Preview helioz_limits defaults, warnings, range, ENODEV, raw status and runtime-only behavior"
else
    fail "Preview helioz_limits parity"
fi

echo "== 11e. Preview Memory parity, resets & privacy =="
if node - "$REPO_ROOT/module/webroot/bridge.js" <<'NODE'
const assert = require('assert');
global.window = global;
require(process.argv[2]);
const bridge = global.HeliosBridge;
(async () => {
  let s = await bridge.call('status', 'memory');
  assert.strictEqual(s.scope, 'memory');
  assert.strictEqual(s.thermal, null);
  assert.strictEqual(s.helioz_limits, null);
  assert(s.vm && s.memory);
  assert.strictEqual(s.memory.swapin_cma, 'Y');
  assert.strictEqual(s.memory.lowfile_dump, 'N');
  assert.strictEqual(s.memory.kswapd_mask, 'FF');
  assert.strictEqual(s.memory.kswapd_cpus_allowed, '0-7');
  assert.strictEqual(s.memory.taskset_available, true);
  assert.strictEqual(s.memory.memreport_available, true);
  assert.deepStrictEqual(s.memory.defaults, { swapin_cma: 'Y', lowfile_dump: 'N', kswapd_mask: 'FF' });
  assert.deepStrictEqual(s.memory.stock_defaults, { swapin_cma: 'N', lowfile_dump: 'Y', kswapd_mask: '3F' });

  let r = await bridge.call('set-helioz-mm', 'swapin_cma', 'N');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.applied, 'N');
  assert(r.message.includes('Runtime only') && r.message.includes('already there remain'));
  r = await bridge.call('set-helioz-mm', 'swapin_cma', 'maybe');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 22);
  r = await bridge.call('set-helioz-mm', 'lowfile_dump', 'Y');
  assert.strictEqual(r.ok, true);
  assert(r.message.includes('300 MB') && r.message.includes('one line per process') && r.message.includes('10 s'));

  r = await bridge.call('set-kswapd-cpus', '0x3f');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.applied, '3F');
  s = await bridge.call('memory-status');
  assert.strictEqual(s.memory.kswapd_cpus_allowed, '0-5');
  r = await bridge.call('set-kswapd-cpus', '5');
  assert.strictEqual(r.ok, true);
  s = await bridge.call('memory-status');
  assert.strictEqual(s.memory.kswapd_mask, '5');
  assert.strictEqual(s.memory.kswapd_cpus_allowed, '0,2');
  for (const bad of ['0', '100', 'GG', '-1', '']) {
    r = await bridge.call('set-kswapd-cpus', bad);
    assert.strictEqual(r.ok, false, `invalid mask ${bad}`);
    assert.strictEqual(r.code, 22);
  }
  bridge.setSimFlags({ tasksetLoaded: false });
  r = await bridge.call('set-kswapd-cpus', '3F');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 127);
  s = await bridge.call('memory-status');
  assert.strictEqual(s.memory.kswapd_mask, '5');
  bridge.setSimFlags({ tasksetLoaded: true });

  r = await bridge.call('restore-memory', 'stock');
  assert.strictEqual(r.ok, true);
  s = await bridge.call('memory-status');
  assert.strictEqual(s.memory.swapin_cma, 'N');
  assert.strictEqual(s.memory.lowfile_dump, 'Y');
  assert.strictEqual(s.memory.kswapd_mask, '3F');
  r = await bridge.call('restore-memory', 'helios');
  assert.strictEqual(r.ok, true);
  s = await bridge.call('memory-status');
  assert.strictEqual(s.memory.swapin_cma, 'Y');
  assert.strictEqual(s.memory.lowfile_dump, 'N');
  assert.strictEqual(s.memory.kswapd_mask, 'FF');
  for (const args of [[], ['helios', 'bogus'], ['helios', 'required', 'extra']]) {
    r = await bridge.call('restore-memory', ...args);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 22);
  }

  bridge.setSimFlags({ swapinCmaWritable: false });
  s = await bridge.call('memory-status');
  assert.strictEqual(s.memory.swapin_cma_available, true);
  assert.strictEqual(s.memory.swapin_cma_writable, false);
  const readOnlyValue = s.memory.swapin_cma;
  r = await bridge.call('set-helioz-mm', 'swapin_cma', readOnlyValue === 'Y' ? 'N' : 'Y');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 13);
  s = await bridge.call('memory-status');
  assert.strictEqual(s.memory.swapin_cma, readOnlyValue);
  r = await bridge.call('restore-memory', 'stock', 'required');
  assert.strictEqual(r.ok, false);
  r = await bridge.call('reset-stock');
  assert.strictEqual(r.ok, false, 'existing read-only node must not be skipped by global reset');
  bridge.setSimFlags({ swapinCmaWritable: true });
  await bridge.call('restore-memory', 'helios', 'required');

  const exported = await bridge.call('export-config');
  const saved = exported.saved || {};
  for (const key of ['swapin_cma', 'lowfile_dump', 'kswapd_mask', 'helioz_mm', 'memory']) {
    assert(!(key in saved), `runtime Memory key persisted: ${key}`);
  }
  await bridge.call('restore-memory', 'stock');
  await bridge.call('set-config', 'apply_safe_on_boot', '1');
  await bridge.call('boot-apply');
  await bridge.call('daemon-tick');
  s = await bridge.call('memory-status');
  assert.strictEqual(s.memory.swapin_cma, 'N');
  assert.strictEqual(s.memory.lowfile_dump, 'Y');
  assert.strictEqual(s.memory.kswapd_mask, '3F');
  await bridge.call('apply-preset', 'stock');
  s = await bridge.call('memory-status');
  assert.strictEqual(s.memory.swapin_cma, 'N');
  assert.strictEqual(s.memory.lowfile_dump, 'Y');
  assert.strictEqual(s.memory.kswapd_mask, '3F');
  r = await bridge.call('reset-stock');
  assert.strictEqual(r.ok, true);
  assert(r.message.includes('Y/N/FF') && r.message.includes('not stock Android N/Y/3F'));
  s = await bridge.call('memory-status');
  assert.strictEqual(s.memory.swapin_cma, 'Y');
  assert.strictEqual(s.memory.lowfile_dump, 'N');
  assert.strictEqual(s.memory.kswapd_mask, 'FF');

  bridge.setSimFlags({ swapinCmaLoaded: false });
  r = await bridge.call('reset-stock');
  assert.strictEqual(r.ok, true);
  assert(r.message.includes('1 unavailable Memory component(s) were skipped'));
  r = await bridge.call('restore-memory', 'stock', 'required');
  assert.strictEqual(r.ok, false);
  s = await bridge.call('memory-status');
  assert.strictEqual(s.memory.lowfile_dump, 'Y');
  assert.strictEqual(s.memory.kswapd_mask, '3F');
  bridge.setSimFlags({ swapinCmaLoaded: true, tasksetLoaded: false });
  r = await bridge.call('reset-stock');
  assert.strictEqual(r.ok, false);
  assert(r.message.includes('completed only partially'));
  bridge.setSimFlags({ tasksetLoaded: true, heliozMmLoaded: false, kswapdLoaded: false });
  r = await bridge.call('reset-stock');
  assert.strictEqual(r.ok, true);
  assert(r.message.includes('No Memory interfaces were present; Memory restoration was skipped'));
  r = await bridge.call('restore-memory', 'helios', 'required');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 127);

  bridge.setSimFlags({ heliozMmLoaded: true, kswapdLoaded: true });
  await bridge.call('restore-memory', 'helios', 'required');
  r = await bridge.call('memreport');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.read_only, true);
  assert(r.privacy_warning.includes('app/package names') && r.privacy_warning.includes('Review before sharing'));
  assert(r.report.includes('Preview simulation') && r.report.includes('swapin_cma Y') && r.report.includes('lowfile_dump N'));
  bridge.setSimFlags({ memreportLoaded: false });
  r = await bridge.call('memreport');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 127);
  console.log('PASS Preview Memory assertions');
})().catch((error) => { console.error(error); process.exit(1); });
NODE
then
    ok "Preview Memory defaults, writers, masks, runtime exclusion, resets and report privacy"
else
    fail "Preview Memory parity"
fi

echo "== 12. New module features (battery, cpufreq, storage, vfs, drop-caches, diag, dmesg) =="
if printf '%s' "$STATUS_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['battery']['capacity']=='82' and d['battery']['health']=='Good' and len(d['cpufreq']['policies'])==2 and d['cpufreq']['loadavg']=='1.25 1.40 1.15' and d['storage']['device']=='mmcblk0' and d['storage']['scheduler']=='mq-deadline' and d['vm']['vfs_cache_pressure']=='100'" 2>/dev/null; then
    ok "status includes battery, cpufreq, storage, vfs_cache_pressure"
else
    fail "status missing new telemetry fields"
fi
assert_json_ok "set-gov 0 performance" "$(run_ctl set-gov 0 performance)" "True"
assert_file_eq "policy0 governor written" "$MOCK/sys/devices/system/cpu/cpufreq/policy0/scaling_governor" "performance"
assert_json_ok "set-gov invalid rejected" "$(run_ctl set-gov 0 bogus || true)" "False"
assert_json_ok "set-gov bad policy rejected" "$(run_ctl set-gov 9 schedutil || true)" "False"

assert_json_ok "set-io scheduler bfq" "$(run_ctl set-io scheduler bfq)" "True"
assert_file_eq "io scheduler written bfq" "$MOCK/sys/block/mmcblk0/queue/scheduler" "bfq"
assert_json_ok "set-io invalid scheduler rejected" "$(run_ctl set-io scheduler bogus || true)" "False"
assert_json_ok "set-io read_ahead_kb 512" "$(run_ctl set-io read_ahead_kb 512)" "True"
assert_file_eq "io read_ahead_kb written 512" "$MOCK/sys/block/mmcblk0/queue/read_ahead_kb" "512"
assert_json_ok "set-io read_ahead_kb out-of-range rejected" "$(run_ctl set-io read_ahead_kb 4096 || true)" "False"

assert_json_ok "set-vm vfs_cache_pressure 50" "$(run_ctl set-vm vfs_cache_pressure 50)" "True"
assert_file_eq "vfs_cache_pressure written 50" "$MOCK/proc/sys/vm/vfs_cache_pressure" "50"
assert_json_ok "set-vm vfs_cache_pressure 5 rejected" "$(run_ctl set-vm vfs_cache_pressure 5 || true)" "False"
assert_json_ok "drop-caches" "$(run_ctl drop-caches)" "True"
assert_file_eq "drop_caches received 3" "$MOCK/proc/sys/vm/drop_caches" "3"

DIAG_JSON="$(run_ctl diag-report)"
if printf '%s' "$DIAG_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['ok'] is True and 'helioz_cpu_oc/status' in d['report'] and 'mtk_gpufreq_mt6789/oc_status' in d['report'] and '--- Memory' in d['report'] and 'swapin_cma: Y' in d['report'] and 'lowfile_dump: N' in d['report'] and 'mask=FF' in d['report']" 2>/dev/null; then
    ok "diag-report emits valid bundle"
else
    fail "diag-report failed"
fi

DMESG_JSON="$(run_ctl dmesg-filter)"
if printf '%s' "$DMESG_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['ok'] is True and 'helioz_cpu_oc' in d['log'] and 'thermal_ttj' in d['log'] and 'alloc stall' in d['log'] and 'low file detected' in d['log'] and 'cma: reserved: alloc failed' in d['log'] and 'unrelated' not in d['log']" 2>/dev/null; then
    ok "dmesg-filter isolates HeliosKernel lines"
else
    fail "dmesg-filter failed"
fi

run_ctl summary > "$MOCK/summary.txt"
assert_file_match "summary includes live Memory switches" "$MOCK/summary.txt" '^Memory[[:space:]]*: swapin_cma=Y lowfile_dump=N \(runtime only\)$'
assert_file_match "summary includes per-thread kswapd affinity" "$MOCK/summary.txt" '^kswapd[[:space:]]*: .*pid=61 cpus=0-7 mask=FF.*pid=62 cpus=0-7 mask=FF'

echo "== 13. Scoped status, batched writers & single-shell run-refresh =="
# Recreate /proc/eem (removed in Section 10) to test scoped EEM reads
mkdir -p "$MOCK/proc/eem"
printf 'BIG: 825000\n' > "$MOCK/proc/eem/eem_cur_volt"
printf '0 0\n' > "$MOCK/proc/eem/eem_offset"
printf '0 0\n' > "$MOCK/proc/eem/eem_setclamp"
OV_JSON="$(run_ctl status overview)"
if printf '%s' "$OV_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['ok'] is True and d['scope']=='overview' and d['eem']['cur_volt_raw']=='' and d['gpu']['opp_table_raw']=='' and d['gpu']['limit_table_raw']=='' and d['gpu']['gpufreq_status_raw']=='' and d['cpu_oc']['log_raw']=='' and d['helioz_limits']['ttj_max_mc']=='110000' and 'hardware reset at 113500 mC' in d['helioz_limits']['status_raw']" 2>/dev/null; then
    ok "status overview skips heavy logs but retains raw helioz_limits status and range"
else
    fail "status overview scoped telemetry incorrect"
fi
EEM_JSON="$(run_ctl status eem)"
if printf '%s' "$EEM_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['ok'] is True and d['scope']=='eem' and len(d['eem']['cur_volt_raw'])>0 and len(d['eem']['offset_raw'])>0" 2>/dev/null; then
    ok "status eem returns MCUPM cur_volt_raw & offset_raw"
else
    fail "status eem missing EEM payloads"
fi
GPU_JSON="$(run_ctl status gpu)"
if printf '%s' "$GPU_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['ok'] is True and d['scope']=='gpu' and len(d['gpu']['opp_table_raw'])>0 and len(d['gpu']['limit_table_raw'])>0 and len(d['gpu']['gpufreq_status_raw'])>0" 2>/dev/null; then
    ok "status gpu returns opp_table, limit_table & gpufreq_status"
else
    fail "status gpu missing GPU tables"
fi

assert_json_ok "set-vm-all 60 0 10 20 80" "$(run_ctl set-vm-all 60 0 10 20 80)" "True"
assert_file_eq "vm-all swappiness" "$MOCK/proc/sys/vm/swappiness" "60"
assert_file_eq "vm-all page_cluster" "$MOCK/proc/sys/vm/page-cluster" "0"
assert_file_eq "vm-all dirty_bg" "$MOCK/proc/sys/vm/dirty_background_ratio" "10"
assert_file_eq "vm-all dirty_ratio" "$MOCK/proc/sys/vm/dirty_ratio" "20"
assert_file_eq "vm-all vfs_cache_pressure" "$MOCK/proc/sys/vm/vfs_cache_pressure" "80"
# Restore vfs_cache_pressure=50 expected by trailing boot-apply assertion
run_ctl set-vm vfs_cache_pressure 50 >/dev/null

assert_json_ok "set-config-batch" "$(run_ctl set-config-batch thermal_maintain_interval=30 thermal_safety_cutoff_mc=95000)" "True"
RR_JSON="$(run_ctl run-refresh overview set-net tcp_congestion bbr)"
if printf '%s' "$RR_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['result']['ok'] is True and d['status']['ok'] is True and d['status']['scope']=='overview' and d['status']['eem']['cur_volt_raw']=='' and d['status']['network']['tcp_congestion']=='bbr' and d['status']['config']['saved']['thermal_maintain_interval']=='30' and isinstance(d['cmd_ms'], int) and isinstance(d['status']['timings_ms']['total'], int)" 2>/dev/null; then
    ok "run-refresh executes command + returns scoped status + timings_ms in 1 call"
else
    fail "run-refresh returned invalid payload: $RR_JSON"
fi

EEM_FAST_JSON="$(run_ctl status eem_fast)"
if printf '%s' "$EEM_FAST_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['ok'] is True and d['scope']=='eem_fast' and d['eem']['cur_volt_raw']=='' and len(d['eem']['offset_raw'])>0 and d['thermal'] is None and d['battery'] is None and isinstance(d['timings_ms']['total'], int)" 2>/dev/null; then
    ok "status eem_fast skips MCUPM eem_cur_volt, thermal_zones & battery"
else
    fail "status eem_fast failed: $EEM_FAST_JSON"
fi

BENCH_JSON="$(run_ctl bench)"
if printf '%s' "$BENCH_JSON" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['ok'] is True and 'Helios Latency Profile' in d['report'] and 'thermal_zones' in d['report'] and 'skipped' in d['report']" 2>/dev/null; then
    ok "bench emits per-subsystem latency profile"
else
    fail "bench failed: $BENCH_JSON"
fi


# Verify safe boot persistence restores governor, scheduler, read_ahead_kb & vfs_cache_pressure
run_ctl set-config apply_safe_on_boot 1 >/dev/null
printf 'schedutil\n' > "$MOCK/sys/devices/system/cpu/cpufreq/policy0/scaling_governor"
printf 'none [mq-deadline] bfq kyber\n' > "$MOCK/sys/block/mmcblk0/queue/scheduler"
printf '128\n' > "$MOCK/sys/block/mmcblk0/queue/read_ahead_kb"
printf '100\n' > "$MOCK/proc/sys/vm/vfs_cache_pressure"
run_ctl boot-apply
assert_file_eq "boot-apply restores policy0 governor" "$MOCK/sys/devices/system/cpu/cpufreq/policy0/scaling_governor" "performance"
assert_file_eq "boot-apply restores io scheduler" "$MOCK/sys/block/mmcblk0/queue/scheduler" "bfq"
assert_file_eq "boot-apply restores read_ahead_kb" "$MOCK/sys/block/mmcblk0/queue/read_ahead_kb" "512"
assert_file_eq "boot-apply restores vfs_cache_pressure" "$MOCK/proc/sys/vm/vfs_cache_pressure" "50"

echo "== 14. Portable preset schema, starters & JSON round-trip =="
node -e '
const assert = require("assert");
const PS = require(process.argv[1]);
const a = PS.BUILT_IN_PRESETS[0];
const b = PS.BUILT_IN_PRESETS[1];
assert.strictEqual(PS.VERSION, 2);
assert.strictEqual(PS.FIELDS.length, 16);
assert.strictEqual(PS.BUILT_IN_PRESETS.length, 2);
assert(a.values.gpuOffsetSteps < 0 && a.values.cpuLittleMHz > 2000 && a.values.cpuBigMHz > 2200);
assert(b.values.gpuMHz > 1100 && b.values.eemOffset0 < 0 && b.values.eemOffset1 < 0);
for (const key of ["eemOffset0", "eemOffset1", "eemOffset2", "eemOffset3", "eemClamp0", "eemClamp1", "eemClamp2", "eemClamp3", "ttjFloorC"]) {
  assert.strictEqual(a.values[key], 0, `starter A must preserve stock ${key}`);
}
for (const key of ["eemOffset2", "eemOffset3", "eemClamp0", "eemClamp1", "eemClamp2", "eemClamp3", "ttjFloorC"]) {
  assert.strictEqual(b.values[key], 0, `starter B must preserve stock ${key}`);
}
const args = PS.toCommandArgs(b);
assert.strictEqual(args.length, 16);
assert(args.includes("eem_offset_0=-2") && args.includes("eem_offset_1=-2"));
assert(args.includes("eem_clamp_3=0") && args.includes("eem_offset_3=0") && args.includes("ttj_floor_mc=0"));
assert(args.includes("gpu_oc_khz=1200000") && args.includes("gpu_oc_uv=900000"));
const exportedA = PS.exportPayload(a);
assert.strictEqual(exportedA.version, 2);
const imported = PS.parseImport(JSON.stringify(exportedA));
assert.strictEqual(imported.length, 1);
assert.strictEqual(imported[0].name, "Preset A");
assert.strictEqual(imported[0].builtIn, false);
assert.notStrictEqual(imported[0].id, a.id);
assert.deepStrictEqual(imported[0].values, a.values);
const legacy = { format: PS.FORMAT, version: 1, preset: { name: "Legacy", values: {
  cpuLittleMHz: 2100, cpuBigMHz: 2300, cpuLittleMv: 0, cpuBigMv: 0,
  cpuLittleEem: -2, cpuBigEem: -3, gpuOffsetSteps: -2, gpuMHz: 1200, gpuMv: 900
} } };
const migrated = PS.parseImport(JSON.stringify(legacy))[0];
assert.strictEqual(migrated.migratedFromVersion, 1);
assert.strictEqual(migrated.values.eemOffset0, -2);
assert.strictEqual(migrated.values.eemOffset1, -3);
for (const key of ["eemOffset2", "eemOffset3", "eemClamp0", "eemClamp1", "eemClamp2", "eemClamp3", "ttjFloorC"]) {
  assert.strictEqual(migrated.values[key], 0, `migration must default ${key}`);
}
assert.strictEqual(PS.normalizePreset(migrated).preset.migratedFromVersion, 1, "review marker survives reload");
assert.strictEqual(PS.exportPayload(migrated).preset.migratedFromVersion, 1, "review marker travels with portable export");
assert.strictEqual(PS.parseImport(JSON.stringify(PS.exportPayload(migrated)))[0].migratedFromVersion, 1, "review marker survives export/import");
const directLegacyExport = PS.exportPayload(legacy.preset);
assert.strictEqual(directLegacyExport.version, 2);
assert.strictEqual(directLegacyExport.preset.values.eemOffset1, -3);
assert.strictEqual(directLegacyExport.preset.migratedFromVersion, 1);
assert.throws(() => PS.parseImport(JSON.stringify({ format: PS.FORMAT, version: 1, preset: { name: "Bad", values: {} } })), /Missing preset value/);
const invalid = PS.copyValues(a.values);
invalid.gpuOffsetSteps = -21;
assert.strictEqual(PS.validateValues(invalid).ok, false);
invalid.gpuOffsetSteps = 0; invalid.eemClamp2 = 71;
assert.strictEqual(PS.validateValues(invalid).ok, false);
invalid.eemClamp2 = 0; invalid.ttjFloorC = 59;
assert.strictEqual(PS.validateValues(invalid).ok, false);
invalid.ttjFloorC = 110;
assert.strictEqual(PS.validateValues(invalid).ok, true);
assert(PS.toCommandArgs({ values: invalid }).includes("ttj_floor_mc=110000"));
invalid.ttjFloorC = 111;
assert.strictEqual(PS.validateValues(invalid).ok, false);
const runtimeOnly = PS.copyValues(a.values);
runtimeOnly.heliozTtjMc = 105000;
assert.strictEqual(PS.validateValues(runtimeOnly).ok, false, "runtime-only helioz_limits must not enter portable presets");
const current = PS.fromStatus({
  cpu_oc: { little_khz: "2100000", big_khz: "0", little_uv: "812500", big_uv: "0" },
  gpu: { volt_offset_steps: "-2", oc_khz: "1200000", oc_uv: "900000" },
  eem: {
    offset_raw: "bank 0: req_offset=-2 hw_offset=-2 ipi_ret=0\nbank 1: req_offset=-3 hw_offset=-3 ipi_ret=0\nbank 2: req_offset=4 hw_offset=4 ipi_ret=0\nbank 3: req_offset=5 hw_offset=5 ipi_ret=0",
    clamp_raw: "bank 0: req_clamp=-4 hw_clamp=-4 ipi_ret=0\nbank 1: req_clamp=-3 hw_clamp=-3 ipi_ret=0\nbank 2: req_clamp=-2 hw_clamp=-2 ipi_ret=0\nbank 3: req_clamp=2 hw_clamp=2 ipi_ret=0"
  },
  thermal: { ttj_floor_mc: "78000" },
  config: { saved: {} }
});
assert.strictEqual(current.cpuLittleMHz, 2100);
assert.strictEqual(current.eemOffset1, -3);
assert.strictEqual(current.eemOffset3, 5);
assert.strictEqual(current.eemClamp3, 2);
assert.strictEqual(current.ttjFloorC, 78);
assert.strictEqual(current.gpuMv, 900);
assert.strictEqual(PS.toCommandArgs({ values: current }).length, 16);
console.log("  [PASS] preset schema v2, migration, starters & JSON round-trip assertions passed");
' "$REPO_ROOT/module/webroot/presets.js" && PASS=$((PASS + 1)) || fail "preset schema unit tests"

echo "== 14b. Thermal slider and quick-preset ranges =="
if node -e '
const assert = require("assert");
const fs = require("fs");
const html = fs.readFileSync(process.argv[1], "utf8");
function slider(id, expected) {
  const tag = html.match(new RegExp("<input[^>]*id=\\\"" + id + "\\\"[^>]*>"));
  assert(tag, `Missing slider ${id}`);
  const max = tag[0].match(/\bmax=\"([^\"]+)\"/);
  assert(max, `Missing max for ${id}`);
  assert.strictEqual(max[1], String(expected), `${id} maximum`);
}
slider("ttjFloorSlider", 110);
slider("gpuCeilSlider", 110);
slider("cpuCeilSlider", 110);
slider("hlTtjSlider", 110);
assert(html.includes("data-therm-preset=\"ttj_floor_mc:110000\""));
assert(html.includes("data-therm-preset=\"gpu_ceiling_mc:110000\""));
assert(html.includes("data-therm-preset=\"cpu_ceiling_mc:110000\""));
assert(html.includes("data-hl-ttj=\"0\"") && html.includes("data-hl-ttj=\"110000\""));
assert(html.includes("ttj_mc=0</code>, <code>hold_budget=Y</code>, <code>freq_limits=Y</code>"));
assert(html.includes("Weak battery:") && html.includes("Heat / wear:"));
assert(html.includes("runtime only") && html.includes("Raw kernel status (read-only)"));
console.log("  [PASS] all module sliders and built-in TTJ reach 110 C; stock defaults and warnings are visible");
' "$REPO_ROOT/module/webroot/index.html"; then
    PASS=$((PASS + 1))
else
    fail "thermal slider range markup"
fi

echo "== 15. Guarded CPU/GPU/EEM/thermal preset batch writer =="
run_ctl reset-stock >/dev/null
apply_preset_a() {
    run_ctl apply-tuning-preset \
        cpu_little_khz=2100000 cpu_big_khz=2300000 \
        cpu_little_uv=0 cpu_big_uv=0 \
        eem_clamp_0=0 eem_clamp_1=0 eem_clamp_2=0 eem_clamp_3=0 \
        eem_offset_0=0 eem_offset_1=0 eem_offset_2=0 eem_offset_3=0 \
        gpu_volt_steps=-2 gpu_oc_khz=0 gpu_oc_uv=0 ttj_floor_mc=0
}
apply_preset_b() {
    run_ctl apply-tuning-preset \
        cpu_little_khz=0 cpu_big_khz=0 \
        cpu_little_uv=0 cpu_big_uv=0 \
        eem_clamp_0=0 eem_clamp_1=0 eem_clamp_2=0 eem_clamp_3=0 \
        eem_offset_0=-2 eem_offset_1=-2 eem_offset_2=0 eem_offset_3=0 \
        gpu_volt_steps=0 gpu_oc_khz=1200000 gpu_oc_uv=900000 ttj_floor_mc=0
}
apply_preset_all_banks() {
    run_ctl apply-tuning-preset \
        cpu_little_khz=0 cpu_big_khz=0 cpu_little_uv=0 cpu_big_uv=0 \
        eem_clamp_0=-4 eem_clamp_1=-3 eem_clamp_2=-2 eem_clamp_3=-1 \
        eem_offset_0=-2 eem_offset_1=-3 eem_offset_2=4 eem_offset_3=5 \
        gpu_volt_steps=1 gpu_oc_khz=0 gpu_oc_uv=0 ttj_floor_mc=78000
}
apply_preset_thermal() {
    run_ctl apply-tuning-preset \
        cpu_little_khz=0 cpu_big_khz=0 cpu_little_uv=0 cpu_big_uv=0 \
        eem_clamp_0=0 eem_clamp_1=0 eem_clamp_2=0 eem_clamp_3=0 \
        eem_offset_0=0 eem_offset_1=0 eem_offset_2=0 eem_offset_3=0 \
        gpu_volt_steps=0 gpu_oc_khz=0 gpu_oc_uv=0 ttj_floor_mc=78000
}
apply_preset_ttj_boundary() {
    run_ctl apply-tuning-preset \
        cpu_little_khz=0 cpu_big_khz=0 cpu_little_uv=0 cpu_big_uv=0 \
        eem_clamp_0=0 eem_clamp_1=0 eem_clamp_2=0 eem_clamp_3=0 \
        eem_offset_0=0 eem_offset_1=0 eem_offset_2=0 eem_offset_3=0 \
        gpu_volt_steps=0 gpu_oc_khz=0 gpu_oc_uv=0 ttj_floor_mc="$1"
}
assert_json_ok "preset A CPU OC + GPU UV accepted" "$(apply_preset_a)" "True"
assert_file_eq "preset A little CPU clock" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "2100000"
assert_file_eq "preset A big CPU clock" "$MOCK/sys/module/helioz_cpu_oc/parameters/big_khz" "2300000"
assert_file_eq "preset A GPU undervolt" "$MOCK/sys/module/mtk_gpufreq_mt6789/parameters/volt_offset_steps" "-2"
assert_file_eq "preset A leaves GPU clock at stock" "$MOCK/sys/module/mtk_gpufreq_mt6789/parameters/oc_khz" "0"
A_CONFIG="$(run_ctl export-config)"
if printf '%s' "$A_CONFIG" | python3 -c "import json,sys; d=json.load(sys.stdin); s=d['saved']; assert s['cpu_little_khz']=='2100000' and s['cpu_big_khz']=='2300000' and s['gpu_volt_steps']=='-2' and s['eem_offset_0']=='0' and s['eem_offset_3']=='0' and s['eem_clamp_2']=='0' and s['ttj_floor_mc']=='0'" 2>/dev/null; then
    ok "preset A persists all CPU/GPU/EEM targets"
else
    fail "preset A config persistence failed: $A_CONFIG"
fi
RR_PRESET="$(run_ctl run-refresh presets apply-tuning-preset \
    cpu_little_khz=2100000 cpu_big_khz=2300000 cpu_little_uv=0 cpu_big_uv=0 \
    eem_clamp_0=0 eem_clamp_1=0 eem_clamp_2=0 eem_clamp_3=0 \
    eem_offset_0=0 eem_offset_1=0 eem_offset_2=0 eem_offset_3=0 \
    gpu_volt_steps=-2 gpu_oc_khz=0 gpu_oc_uv=0 ttj_floor_mc=0)"
if printf '%s' "$RR_PRESET" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['result']['ok'] is True and d['status']['ok'] is True and d['status']['scope']=='presets' and d['status']['config']['saved']['gpu_volt_steps']=='-2'" 2>/dev/null; then
    ok "run-refresh applies a preset and returns scoped readback in one call"
else
    fail "preset run-refresh failed: $RR_PRESET"
fi
assert_json_ok "preset B GPU OC + CPU UV accepted" "$(apply_preset_b)" "True"
assert_file_eq "preset B little CPU returns to stock" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "0"
assert_file_eq "preset B big CPU returns to stock" "$MOCK/sys/module/helioz_cpu_oc/parameters/big_khz" "0"
assert_file_eq "preset B GPU OC clock" "$MOCK/sys/module/mtk_gpufreq_mt6789/parameters/oc_khz" "1200000"
assert_file_eq "preset B GPU top voltage" "$MOCK/sys/module/mtk_gpufreq_mt6789/parameters/oc_uv" "900000"
B_CONFIG="$(run_ctl export-config)"
if printf '%s' "$B_CONFIG" | python3 -c "import json,sys; d=json.load(sys.stdin); s=d['saved']; assert s['eem_offset_0']=='-2' and s['eem_offset_1']=='-2' and s['gpu_oc_khz']=='1200000' and s['gpu_oc_uv']=='900000'" 2>/dev/null; then
    ok "preset B persists both CPU EEM undervolts and GPU OC"
else
    fail "preset B config persistence failed: $B_CONFIG"
fi
assert_json_ok "all four EEM banks, clamps and TTJ floor accepted" "$(apply_preset_all_banks)" "True"
assert_file_eq "bank 3 EEM offset uses exact kernel write format" "$MOCK/proc/eem/eem_offset" "3 5"
assert_file_eq "bank 3 EEM clamp uses exact kernel write format" "$MOCK/proc/eem/eem_setclamp" "3 -1"
assert_file_eq "preset TTJ floor reaches thermal node" "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc" "78000"
ALL_BANKS_CONFIG="$(run_ctl export-config)"
if printf '%s' "$ALL_BANKS_CONFIG" | python3 -c "import json,sys; d=json.load(sys.stdin); s=d['saved']; assert [s['eem_offset_'+str(i)] for i in range(4)]==['-2','-3','4','5'] and [s['eem_clamp_'+str(i)] for i in range(4)]==['-4','-3','-2','-1'] and s['ttj_floor_mc']=='78000'" 2>/dev/null; then
    ok "all EEM offset/clamp banks and TTJ floor persist"
else
    fail "all-bank config persistence failed: $ALL_BANKS_CONFIG"
fi
run_ctl set-cpu-oc little_khz 2400000 >/dev/null
INVALID_PRESET="$(run_ctl apply-tuning-preset \
    cpu_little_khz=2100000 cpu_big_khz=2300000 cpu_little_uv=0 cpu_big_uv=0 \
    eem_clamp_0=0 eem_clamp_1=0 eem_clamp_2=0 eem_clamp_3=0 \
    eem_offset_0=0 eem_offset_1=0 eem_offset_2=0 eem_offset_3=0 \
    gpu_volt_steps=-21 gpu_oc_khz=0 gpu_oc_uv=0 ttj_floor_mc=0 || true)"
assert_json_ok "invalid preset value rejected" "$INVALID_PRESET" "False"
assert_file_eq "invalid preset cannot reset clocks during preflight" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "2400000"
TTJ_PRESET_MAX="$(apply_preset_ttj_boundary 110000)"
assert_json_ok "preset batch accepts TTJ 110000 boundary" "$TTJ_PRESET_MAX" "True"
assert_file_eq "preset batch writes TTJ 110000" "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc" "110000"
run_ctl set-cpu-oc little_khz 2400000 >/dev/null
TTJ_PRESET_OVER="$(apply_preset_ttj_boundary 110001 || true)"
assert_json_ok "preset batch rejects TTJ 110001" "$TTJ_PRESET_OVER" "False"
assert_file_eq "invalid TTJ preset cannot reset clocks during preflight" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "2400000"
assert_file_eq "invalid TTJ preset leaves prior thermal value unchanged" "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc" "110000"
MISSING_KEY="$(run_ctl apply-tuning-preset cpu_little_khz=0 cpu_big_khz=0 cpu_little_uv=0 cpu_big_uv=0 eem_offset_0=0 eem_offset_1=0 gpu_volt_steps=0 gpu_oc_khz=0 || true)"
assert_json_ok "incomplete preset rejected" "$MISSING_KEY" "False"
# Force a write-time (not preflight) thermal failure and verify clock recovery.
run_ctl set-cpu-oc little_khz 2400000 >/dev/null
run_ctl set-cpu-oc big_khz 2500000 >/dev/null
run_ctl set-gpu oc_khz 1250000 >/dev/null
mv "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc" "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc.off"
mkdir "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc"
THERMAL_WRITE_FAILURE="$(apply_preset_a || true)"
assert_json_ok "thermal-stage write failure rejected" "$THERMAL_WRITE_FAILURE" "False"
if printf '%s' "$THERMAL_WRITE_FAILURE" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['target']=='preset.ttj_floor_mc' and 'stock' in d['message'] and 'thermal' in d['message']" 2>/dev/null; then
    ok "thermal-stage failure identifies target and readback recovery"
else
    fail "thermal-stage failure returned unexpected payload: $THERMAL_WRITE_FAILURE"
fi
assert_file_eq "thermal failure returns little CPU clock to stock" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "0"
assert_file_eq "thermal failure returns big CPU clock to stock" "$MOCK/sys/module/helioz_cpu_oc/parameters/big_khz" "0"
assert_file_eq "thermal failure returns GPU clock to stock" "$MOCK/sys/module/mtk_gpufreq_mt6789/parameters/oc_khz" "0"
rmdir "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc"
mv "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc.off" "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc"
rm -rf "$MOCK/proc/eem"
assert_json_ok "zero EEM targets allow firmware without cpuhvfs" "$(apply_preset_a)" "True"
run_ctl set-cpu-oc little_khz 2400000 >/dev/null
MISSING_EEM="$(apply_preset_b || true)"
assert_json_ok "nonzero CPU UV rejected when EEM is missing" "$MISSING_EEM" "False"
assert_file_eq "missing EEM fails before clock transition" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "2400000"
mv "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc" "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc.off"
assert_json_ok "zero TTJ target allows firmware without thermal node" "$(apply_preset_a)" "True"
run_ctl set-cpu-oc little_khz 2400000 >/dev/null
MISSING_THERMAL="$(apply_preset_thermal || true)"
assert_json_ok "nonzero TTJ floor rejected when thermal node is missing" "$MISSING_THERMAL" "False"
assert_file_eq "missing TTJ node fails before clock transition" "$MOCK/sys/module/helioz_cpu_oc/parameters/little_khz" "2400000"
mv "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc.off" "$MOCK/sys/module/thermal_interface/parameters/ttj_floor_mc"

echo "== 16. Upstream memreport fixture suite =="
if sh "$REPO_ROOT/tests/memreport_test/run.sh" > "$MOCK/memreport-upstream.log" 2>&1; then
    ok "upstream memreport fixtures pass under all available shells"
else
    fail "upstream memreport fixtures failed: $(cat "$MOCK/memreport-upstream.log")"
fi

echo ""
echo "Results: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
