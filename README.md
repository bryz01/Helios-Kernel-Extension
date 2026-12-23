# Helios Kernel Extension

A **KernelSU / BakaSU / Magisk / APatch module with an offline-first WebUI** built specifically from analyzing [`bryz01/A075f-Kernel-u1`](https://github.com/bryz01/A075f-Kernel-u1/tree/arena/a17dd934-a075f-kernel-u1) (`arena/a17dd934-a075f-kernel-u1`, **HeliosKernel 5.10.233**, Galaxy A07 / SM-A075F / MT6789).

The thermal and `helioz_limits` behavior in this extension is aligned to the supplied kernel branch at commit [`5cd8c3f520729af8ffb578652af45c2b3c4826d9`](https://github.com/bryz01/A075f-Kernel-u1/tree/5cd8c3f520729af8ffb578652af45c2b3c4826d9), using its C sources, Kconfig/defconfig, and README as authority.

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
| **Thermal Floor (TTJ)** | `/sys/module/thermal_interface/parameters/ttj_floor_mc` | `0` (stock) or `60000..110000 m°C` (default `85000`) | `thermal_interface.ko` |
| **GPU Thermal Ceiling** | `/sys/module/mtk_gpufreq_mt6789/parameters/thermal_ceiling_mc` | `0` (stock) or `60000..110000 m°C` (default `85000`, 2 °C hyst) | `mtk_gpufreq_mt6789.ko` |
| **CPU SSRM Thermal Ceiling** | `/sys/module/cpufreq_limit/parameters/thermal_ceiling_mc` | `0` (stock) or `60000..110000 m°C` (default `85000`, 2 °C hyst) | `cpufreq_limit.ko` |
| **Built-in Limits under Load** | `/sys/module/helioz_limits/parameters/{ttj_mc,hold_budget,freq_limits}` | Stock `0 / Y / Y`; runtime-only CLI & WebUI controls | Kernel image |
| **Built-in Limits Status** | `/sys/module/helioz_limits/parameters/status` | Read-only raw firmware targets/budgets, trips, sensors, and frequency limits | Kernel image |
| **Thermal Maintain Daemon** | `bin/heliosctl daemon-loop` (PID + log + safety cutoff) | Optional, configurable `5–120s` & `90–98 °C` cutoff w/ 2 °C hyst | Module |
| **Adjustable TCP & QDisc** | `/proc/sys/net/ipv4/tcp_congestion_control`, `default_qdisc`, `tcp_fastopen`, `tcp_ecn`, `tcp_mtu_probing`, `tcp_slow_start_after_idle`, `tcp_tw_reuse` | Dynamically reads `tcp_available_congestion_control` (`bbr`, `cubic`, `reno`) | Kernel image |
| **Helios 4GB VM Profile** | `/proc/sys/vm/{swappiness,page-cluster,dirty_background_ratio,dirty_ratio,vfs_cache_pressure}` | Helios defaults: `100 / 0 / 5 / 15`, `vfs_cache_pressure` `10..500` | Kernel image |
| **Drop Page/Slab Caches** | `/proc/sys/vm/drop_caches` | `sync` + write `3`, reports available RAM delta (MB) | Kernel image |
| **Battery & Power Telemetry** | `/sys/class/power_supply/battery/{capacity,temp,voltage_now,current_now,status,health,cycle_count}` | Read-only live `%`, `°C`, `mV`, `mA`, `W`, health & cycles | Kernel image |
| **Live CPU Freqs & Governors** | `/sys/devices/system/cpu/cpufreq/policy*`, `/proc/loadavg` | Live cluster frequencies & validated governor switcher (`set-gov`) | Kernel image |
| **Storage I/O Scheduler** | `/sys/block/{mmcblk0,sda,vda}/queue/{scheduler,read_ahead_kb}` | Auto-detected block queue; validated scheduler & `64..2048 KB` read-ahead | Kernel image |
| **Diagnostics & Filtered `dmesg`** | `bin/heliosctl diag-report`, `bin/heliosctl dmesg-filter` | README debug dump bundle & last 50 HeliosKernel `dmesg` lines | Module |

> **Stock A07 firmware note:** `cpuhvfs.ko` (`/proc/eem`) and `cpufreq_limit.ko` are not shipped in stock Galaxy A07 `vendor_dlkm`. The rebuilt-module thermal/OC rows require their matching rebuilt `.ko` files; stock modules retain stock behavior. The WebUI detects every interface independently and stays usable when one is absent. To add `cpuhvfs.ko`, see `tools/vendor_modules.py swap --add cpuhvfs` in the kernel repository. The separate built-in `helioz_limits` interface is part of the supplied kernel image and works with stock modules.
>
> **Thermal range note:** all three rebuilt-module controls—`thermal_interface/ttj_floor_mc`, `mtk_gpufreq_mt6789/thermal_ceiling_mc`, and `cpufreq_limit/thermal_ceiling_mc`—accept `0` or `60000..110000 m°C` and have source default `85000`. This extension does not rebuild or modify `.ko` binaries. Higher temperature limits can increase heat, so monitor temperatures and keep the maintain-daemon safety cutoff enabled when appropriate.

### Built-in Limits under Load (runtime only)

These controls are distinct from the three rebuilt-module thermal controls above. They are available only when the running kernel image exposes `/sys/module/helioz_limits/parameters/`; the extension probes each node independently.

| Parameter | Stock | Behavior |
|---|---|---|
| `ttj_mc` | `0` | `0` restores the latest values supplied by other writers. A nonzero value accepts `60000` through the kernel-reported maximum (up to `110000 m°C`), raises lower firmware targets, and raises eligible noncritical SoC trip points. |
| `hold_budget` | `Y` | While TTJ is raised, `Y` holds power budgets at their pre-heat-service values. `N` leaves budgets to the heat service, which may lower frequency. |
| `freq_limits` | `Y` | `Y` honors aggregated lower-maximum requests. `N` ignores battery, thermal-service, power-saving, and `scaling_max_freq` requests; those requests count again with `Y`. CPU OC's own rewrite/suspend cap still applies. |
| `status` | Read-only | Raw firmware targets/budgets and replacements, raised trips, current/peak sensors, firmware OPP/frequency limits, requested versus effective cpufreq maxima, accepted TTJ range, and untouched reset/power-off temperatures. |

The supplied defconfig has `CONFIG_HELIOZ_LIMITS=y`, boot TTJ `0`, and frequency limits enabled. The `110000 m°C` ceiling retains a `3500 m°C` margin below the `113500 m°C` hardware reset/critical power-off. Kconfig or a lower critical trip can reduce the runtime maximum; the CLI and WebUI honor the maximum reported by `status`. Critical trips and the hardware reset are never overwritten.

**Warnings from the supplied kernel documentation:** higher TTJ values can make the phone and battery hotter and accelerate SoC wear by an unknown amount; more heat does not guarantee more speed. With `freq_limits=N`, a weak, cold, old, or nearly empty battery may shut down under load. Whether real firmware follows targets above 95 °C remains unverified on hardware. No kernel compilation, flashing, physical-device validation, or Android WebView validation is claimed here.

**No silent persistence:** the extension does not save these four values in `config.conf`, include them in portable tuning presets, or re-apply them from `service.sh`/boot-apply. Each WebUI write requires an explicit Apply action. The kernel's own defconfig/command-line boot options are separate. An explicit **Reset to Stock** restores `ttj_mc=0`, `hold_budget=Y`, and `freq_limits=Y` when those nodes are writable.

---

## WebUI Highlights

* **Zero external CDN / 100% offline** — instant load inside KernelSU, BakaSU, APatch, MMRL, or KsuWebUIStandalone WebView.
* **Simple, readable interface** — solid cards, a restrained crimson accent, larger system-font body text, clearer heading hierarchy, tabular numeric readouts, visible keyboard focus, and reduced default motion. Light theme and `prefers-reduced-motion` are supported.
* **Optional Appearance controls** (`Settings` tab) — artwork, glass blur, particles, parallax, and tilt are off by default. The existing local controls remain available for users who want optional visual effects; **Use Simple Look** restores the quiet default.
* **Responsive Mobile & Desktop Shell** — eight readable navigation destinations with a swipeable mobile rail and full desktop sidebar, wrapped card headers, a compact status header, sticky chrome, and scroll-to-top on tab changes. Horizontal overflow protection uses `overflow-x: clip` where supported so sticky navigation keeps working.
* **Dedicated CPU/GPU/EEM/Thermal Presets Tab** — includes **Preset A** (CPU overclock + GPU undervolt) and **Preset B** (GPU overclock + CPU EEM undervolt), plus custom Create, Capture Current, Edit, Duplicate, Delete, Import, and Export actions. The editor exposes all four EEM offset/clamp banks and the TTJ floor. Presets are validated, stored locally, and portable as JSON; importing never applies them automatically.
* **Guarded Preset Apply** — confirms before writing, preflights all 16 values and required kernel nodes, transitions through stock clocks → voltage/EEM → thermal → requested clocks, and returns clocks to stock if a write fails. EEM changes require `cpuhvfs.ko`; missing interfaces are reported clearly. Reset to Stock clears all four EEM banks.
* **Header Quick Presets** — one-tap `Stock`, `Cool`, `Helios`, and `Bench` preset buttons directly on the compact overview header.
* **Interactive Preview Mode** when opened in a desktop browser without `window.ksu` (with toggles for `cpuhvfs.ko`, `cpufreq_limit.ko`, built-in `helioz_limits`, and firmware heat-control availability). Preview data is simulated, not device validation.
* **EEM Tab**: reads `eem_cur_volt` *before* `eem_offset` / `eem_setclamp` so MCUPM `hw_offset` / `hw_clamp` are always fresh, cross-references actual `helioz_cpu_oc` `table kHz/uV`, flags values above MediaTek's `+30` step cap, and includes an interactive **P ∝ V² dynamic power calculator**.
* **Safety First**:
  * **Apply-on-Boot is OFF by default**, split between *Safe* (TCP/QDisc/VM/Thermal) and *Risky* (CPU/GPU OC, Voltage, EEM). Installation and updates explicitly disarm both groups while preserving saved tuning values.
  * **Confirmed boot completion is mandatory**: neither group is applied unless `sys.boot_completed=1`; a service wait timeout skips application instead of falling through.
  * **Bootloop Guard fails closed**: after two incomplete boots, the next incomplete-boot attempt skips OC/voltage/EEM, writes a persistent notice, and turns risky apply-on-boot OFF. The 90-second callback cannot clear a latched notice or re-arm the saved OC.
  * **Explicit recovery never silently re-arms OC**: **Reset Guard & Disarm OC** clears the latch but leaves risky apply-on-boot OFF; **Disarm All Boot Apply** also disables safe boot apply and the thermal daemon. Saved values remain available for review and manual re-enabling.
  * **Writer failures are not ignored**: boot application stops at the failed OC/EEM stage, returns CPU/GPU clocks toward stock without erasing saved values, latches the guard, and reports that voltage/EEM readback still needs verification. Config persistence failures are returned to the caller as errors.
  * **Thermal Maintain Safety Cutoff** temporarily drops the three rebuilt-module thermal floor/ceilings to `0` (stock) if `soc_max` reaches the configured cutoff, with 2 °C hysteresis before restoring. It does not alter built-in `helioz_limits`.
  * **Runtime-only built-in limits:** `helioz_limits` is excluded from safe/risky boot-apply, the maintain daemon, saved configuration, and portable presets; heat and weak-battery warnings are shown beside its explicit WebUI controls.
  * Clear human-readable decoding for kernel write errors (`-ERANGE`, `-EBUSY`, `-EREMOTEIO`, `-EAGAIN`, `-EOPNOTSUPP`, `-ENODEV`, `-EINVAL`).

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
sh "$CTL" set-thermal cpu_ceiling_mc 110000
sh "$CTL" set-helioz-limits ttj_mc 0          # runtime only; restore firmware targets
sh "$CTL" set-helioz-limits hold_budget Y     # runtime only; stock
sh "$CTL" set-helioz-limits freq_limits Y     # runtime only; stock
sh "$CTL" helioz-limits-status                # read-only raw kernel report
sh "$CTL" set-net tcp_congestion bbr
sh "$CTL" restore-vm
sh "$CTL" reset-boot-guard   # clear latch; risky apply-on-boot stays OFF
sh "$CTL" disarm-boot        # disable all automatic boot apply + thermal daemon
sh "$CTL" reset-stock
```

Persistent config lives in `/data/adb/helios_ext/config.conf` and saved tuning values survive module updates. Built-in `helioz_limits` values are deliberately **not** part of that persistent config. As a safety boundary, every install/update runs `disarm-boot`: automatic safe/risky boot apply and the thermal daemon are turned OFF and must be explicitly re-enabled after reviewing the saved values. A guard reset likewise never re-enables risky boot apply by itself. Uninstalling the module stops the daemon and removes `/data/adb/helios_ext`.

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

Overclocking, raising voltage (especially `eem_offset > +30` steps or `oc_uv` / `big_uv` near max), or raising thermal ceilings above `85 °C` increases heat, power draw, and silicon wear. Built-in `ttj_mc` also overrides lower firmware heat targets, and `freq_limits=N` can remove weak-battery protection under load. Start from stock (`ttj_mc=0`, `hold_budget=Y`, `freq_limits=Y`), adjust only with explicit runtime actions, monitor readback/temperatures, and stress-test before ever enabling **Apply OC / Voltage / EEM on Boot**.
