# Helios Kernel Extension

A **KernelSU / BakaSU / Magisk / APatch module with an offline-first WebUI** built specifically from analyzing [`bryz01/A075f-Kernel-u1`](https://github.com/bryz01/A075f-Kernel-u1/tree/arena/a17dd934-a075f-kernel-u1) (`arena/a17dd934-a075f-kernel-u1`, **HeliosKernel 5.10.233**, Galaxy A07 / SM-A075F / MT6789).

---

## What It Controls

| Feature | Kernel Node(s) | Range / Default | Lives In |
|---|---|---|---|
| **CPU Overclock (top row)** | `/sys/module/helioz_cpu_oc/parameters/{little_khz,big_khz}` | `0` (stock 2.0 / 2.2 GHz) or up to `3500000 kHz` | Kernel image |
| **CPU Top-Row Voltage** | `/sys/module/helioz_cpu_oc/parameters/{little_uv,big_uv}` | `0` (auto) or `boot_uv..min(boot_uv+437500, 1200000) µV` | Kernel image |
| **CPU Clock Guard & Log** | `/sys/module/helioz_cpu_oc/parameters/{check,status,log}` | `Y` (default) / `N` | Kernel image |
| **CPU EEM Steps** | `/proc/eem/eem_offset` | `<bank> <-30..70>` (`6.25 mV/step`, `-187.5..+437.5 mV`) | `cpuhvfs.ko` |
| **CPU EEM Clamp** | `/proc/eem/eem_setclamp` | `<bank> <-30..70>` (`6.25 mV/step`) | `cpuhvfs.ko` |
| **CPU EEM Telemetry** | `/proc/eem/eem_cur_volt`, `eem_disable`, `eem_sn_disable` | Read-only (refreshes MCUPM first) | `cpuhvfs.ko` |
| **GPU Voltage Offset** | `/sys/module/mtk_gpufreq_mt6789/parameters/volt_offset_steps` | `-20..32` (`-125..+200 mV`, clamped `550..1100 mV`) | `mtk_gpufreq_mt6789.ko` |
| **GPU Top-Row OC & Voltage** | `/sys/module/mtk_gpufreq_mt6789/parameters/{oc_khz,oc_uv,oc_status}` | `0` or `1100..2000 MHz`, `own..1100 mV` | `mtk_gpufreq_mt6789.ko` |
| **GPU Hardware Telemetry** | `/proc/gpufreqv2/{gpufreq_status,gpu_working_opp_table,limit_table}` | Read-only | `mtk_gpufreq_mt6789.ko` |
| **Portable CPU/GPU/EEM/Thermal Presets** | WebUI library + `bin/heliosctl apply-tuning-preset` | 16 validated values, including all 4 EEM offsets/clamps and TTJ floor; guarded stock-clock transition | Module / WebUI |
| **Thermal Floor (TTJ)** | `/sys/module/thermal_interface/parameters/ttj_floor_mc` | `0` (stock) or `60000..95000 m°C` (default `85000`) | `thermal_interface.ko` |
| **GPU Thermal Ceiling** | `/sys/module/mtk_gpufreq_mt6789/parameters/thermal_ceiling_mc` | `0` (stock) or `60000..95000 m°C` (default `85000`, 2 °C hyst) | `mtk_gpufreq_mt6789.ko` |
| **CPU SSRM Thermal Ceiling** | `/sys/module/cpufreq_limit/parameters/thermal_ceiling_mc` | `0` (stock) or `60000..95000 m°C` (default `85000`, 2 °C hyst) | `cpufreq_limit.ko` |
| **Thermal Maintain Daemon** | `bin/heliosctl daemon-loop` (PID + log + safety cutoff) | Optional, configurable `5–120s` & `90–98 °C` cutoff w/ 2 °C hyst | Module |
| **Adjustable TCP & QDisc** | `/proc/sys/net/ipv4/tcp_congestion_control`, `default_qdisc`, `tcp_fastopen`, `tcp_ecn`, `tcp_mtu_probing`, `tcp_slow_start_after_idle`, `tcp_tw_reuse` | Dynamically reads `tcp_available_congestion_control` (`bbr`, `cubic`, `reno`) | Kernel image |
| **Helios 4GB VM Profile** | `/proc/sys/vm/{swappiness,page-cluster,dirty_background_ratio,dirty_ratio,vfs_cache_pressure}` | Helios defaults: `100 / 0 / 5 / 15`, `vfs_cache_pressure` `10..500` | Kernel image |
| **Drop Page/Slab Caches** | `/proc/sys/vm/drop_caches` | `sync` + write `3`, reports available RAM delta (MB) | Kernel image |
| **Battery & Power Telemetry** | `/sys/class/power_supply/battery/{capacity,temp,voltage_now,current_now,status,health,cycle_count}` | Read-only live `%`, `°C`, `mV`, `mA`, `W`, health & cycles | Kernel image |
| **Live CPU Freqs & Governors** | `/sys/devices/system/cpu/cpufreq/policy*`, `/proc/loadavg` | Live cluster frequencies & validated governor switcher (`set-gov`) | Kernel image |
| **Storage I/O Scheduler** | `/sys/block/{mmcblk0,sda,vda}/queue/{scheduler,read_ahead_kb}` | Auto-detected block queue; validated scheduler & `64..2048 KB` read-ahead | Kernel image |
| **Diagnostics & Filtered `dmesg`** | `bin/heliosctl diag-report`, `bin/heliosctl dmesg-filter` | README debug dump bundle & last 50 HeliosKernel `dmesg` lines | Module |

> **Stock A07 firmware note:** `cpuhvfs.ko` (`/proc/eem`) and `cpufreq_limit.ko` are not shipped in stock Galaxy A07 `vendor_dlkm`. The WebUI detects their presence automatically and stays fully usable when absent. To add `cpuhvfs.ko`, see `tools/vendor_modules.py swap --add cpuhvfs` in the kernel repository.

---

## WebUI Highlights

* **Zero external CDN / 100% offline** — instant load inside KernelSU, BakaSU, APatch, MMRL, or KsuWebUIStandalone WebView.
* **Crimson-Ember Obsidian Glassmorphism** — features the cropped custom hero artwork (`webroot/hero.jpg`) as both a live-blurred ambient backdrop and main interactive hero showcase with rain/ember canvas particles, pointer parallax, 3D tilt, specular glass sheen, ripple buttons, pulsing live status dots, and `prefers-reduced-motion` support (plus light theme toggle).
* **Live Blur, Artwork & Animation Studio** (`Config` tab) — a persistent master switch plus live backdrop, hero artwork, and card/chip glass blur controls. Hero status chips, top-bar status/actions, and navigation use the live glass blur; animated artwork, brightness, rain/ember particles, and 3D tilt/sheen remain configurable. Reduced-motion preferences are respected.
* **Responsive Mobile & Desktop Shell** — eight clearly spaced navigation destinations, ellipsized long headers, wrapped card headers, a dedicated mobile hero layout, sticky top bar/sidebar, and scroll-to-top on tab changes. Horizontal overflow protection uses `overflow-x: clip` where supported so sticky navigation keeps working.
* **Dedicated CPU/GPU/EEM/Thermal Presets Tab** — includes **Preset A** (CPU overclock + GPU undervolt) and **Preset B** (GPU overclock + CPU EEM undervolt), plus custom Create, Capture Current, Edit, Duplicate, Delete, Import, and Export actions. The editor exposes all four EEM offset/clamp banks and the TTJ floor. Presets are validated, stored locally, and portable as JSON; importing never applies them automatically.
* **Guarded Preset Apply** — confirms before writing, preflights all 16 values and required kernel nodes, transitions through stock clocks → voltage/EEM → thermal → requested clocks, and returns clocks to stock if a write fails. EEM changes require `cpuhvfs.ko`; missing interfaces are reported clearly. Reset to Stock clears all four EEM banks.
* **Hero Quick Presets** — one-tap `Stock`, `Cool`, `Helios`, and `Bench` preset buttons directly on the main hero showcase card.
* **Interactive Preview Mode** when opened in a desktop browser without `window.ksu` (with toggles to preview missing `cpuhvfs.ko` / loaded `cpufreq_limit.ko`).
* **EEM Tab**: reads `eem_cur_volt` *before* `eem_offset` / `eem_setclamp` so MCUPM `hw_offset` / `hw_clamp` are always fresh, cross-references actual `helioz_cpu_oc` `table kHz/uV`, flags values above MediaTek's `+30` step cap, and includes an interactive **P ∝ V² dynamic power calculator**.
* **Safety First**:
  * **Apply-on-Boot is OFF by default**, split between *Safe* (TCP/QDisc/VM/Thermal) and *Risky* (CPU/GPU OC, Voltage, EEM). Installation and updates explicitly disarm both groups while preserving saved tuning values.
  * **Confirmed boot completion is mandatory**: neither group is applied unless `sys.boot_completed=1`; a service wait timeout skips application instead of falling through.
  * **Bootloop Guard fails closed**: after two incomplete boots, the next incomplete-boot attempt skips OC/voltage/EEM, writes a persistent notice, and turns risky apply-on-boot OFF. The 90-second callback cannot clear a latched notice or re-arm the saved OC.
  * **Explicit recovery never silently re-arms OC**: **Reset Guard & Disarm OC** clears the latch but leaves risky apply-on-boot OFF; **Disarm All Boot Apply** also disables safe boot apply and the thermal daemon. Saved values remain available for review and manual re-enabling.
  * **Writer failures are not ignored**: boot application stops at the failed OC/EEM stage, returns CPU/GPU clocks toward stock without erasing saved values, latches the guard, and reports that voltage/EEM readback still needs verification. Config persistence failures are returned to the caller as errors.
  * **Thermal Maintain Safety Cutoff** temporarily drops thermal floor & ceilings to `0` (stock) if `soc_max` reaches the configured cutoff, with 2 °C hysteresis before restoring.
  * Clear human-readable decoding for kernel write errors (`-ERANGE`, `-EBUSY`, `-EREMOTEIO`, `-EAGAIN`, `-EOPNOTSUPP`, `-EINVAL`).

### Preset JSON & Apply Behavior

Exports use `format: "helios-tuning-preset"` and `version: 2`. Each recipe contains a name, optional description, and 16 values: little/big CPU clock and row-0 voltage floor (4), GPU global offset, top clock, and top-row voltage (3), four EEM offsets, four EEM clamps, and the TTJ thermal floor. Clocks are expressed in MHz, row/GPU voltages in mV, EEM values in steps, and TTJ floor in °C; the WebUI converts them to the kernel's kHz/µV/m°C units. Single presets and collections up to 50 recipes can be imported (256 KB maximum).

Version-1 JSON and existing local libraries remain supported. `cpuLittleEem` / `cpuBigEem` migrate to `eemOffset0` / `eemOffset1`; only the newly introduced banks, clamps, and TTJ floor default to `0`. Missing original values are rejected rather than silently zeroed. Migrated recipes carry a visible **review required** marker in the library, editor, apply confirmation, and portable JSON until they are edited and saved, so new zero defaults are never presented as reviewed tuning.

The starter recipes are conservative **examples, not guaranteed-stable values** for every chip. Preset A uses +100 MHz per CPU cluster and a −2-step (−12.5 mV) GPU offset. Preset B uses GPU 1200 MHz at 900 mV and −2 EEM steps (−12.5 mV) per CPU cluster. Duplicate and adjust them in small steps, then verify kernel readback and stress-test before enabling apply-on-boot.

---

## Build, Test & Preview

```sh
# Run unit & mock sysfs/procfs integration tests
sh tests/test_heliosctl.sh

# Build flashable module zip -> dist/Helios-Kernel-Extension-v1.3.0.zip
sh build.sh

# Live preview the WebUI in a desktop browser (Preview Mode)
node preview-server.mjs
```

---

## Installation

1. Flash `dist/Helios-Kernel-Extension-v1.3.0.zip` in **KernelSU / BakaSU**, **APatch**, or **Magisk**.
2. Reboot.
3. Open **WebUI** from the module card in KernelSU / BakaSU (or **KsuWebUIStandalone / MMRL** on Magisk).
4. Tap **Action** in the manager at any time to print a live CLI summary.

### CLI Usage (root shell)

```sh
CTL=/data/adb/modules/helios_kernel_ext/bin/heliosctl

sh "$CTL" summary
sh "$CTL" status
sh "$CTL" set-eem offset 0 -8
sh "$CTL" set-gpu volt_offset_steps -6
sh "$CTL" set-thermal ttj_floor_mc 85000
sh "$CTL" set-net tcp_congestion bbr
sh "$CTL" restore-vm
sh "$CTL" reset-boot-guard   # clear latch; risky apply-on-boot stays OFF
sh "$CTL" disarm-boot        # disable all automatic boot apply + thermal daemon
sh "$CTL" reset-stock
```

Persistent config lives in `/data/adb/helios_ext/config.conf` and saved tuning values survive module updates. As a safety boundary, every install/update runs `disarm-boot`: automatic safe/risky boot apply and the thermal daemon are turned OFF and must be explicitly re-enabled after reviewing the saved values. A guard reset likewise never re-enables risky boot apply by itself. Uninstalling the module stops the daemon and removes `/data/adb/helios_ext`.

---

## Repository Structure

```
├── module/
│   ├── module.prop            # Module metadata (id=helios_kernel_ext)
│   ├── customize.sh           # Installer with live HeliosKernel interface probe
│   ├── service.sh             # Boot service with 90s bootloop guard
│   ├── action.sh              # Manager Action button live summary
│   ├── uninstall.sh           # Clean daemon stop & config cleanup
│   ├── bin/heliosctl          # Pure POSIX sh control, JSON telemetry & daemon CLI
│   └── webroot/               # Offline-ready WebUI (HTML/CSS/JS/SVG)
├── tests/test_heliosctl.sh    # End-to-end mock sysfs/procfs + parser test suite
├── preview-server.mjs         # Zero-dependency preview server for desktop UI testing
└── build.sh                   # Syntax validator + flashable zip packager
```

---

## Disclaimer

Overclocking, raising voltage (especially `eem_offset > +30` steps or `oc_uv` / `big_uv` near max), or raising thermal ceilings above `85 °C` increases heat, power draw, and silicon wear. Start from stock, adjust in small steps, and stress-test before ever enabling **Apply OC / Voltage / EEM on Boot**.
