/* Helios Kernel Extension — KernelSU / BakaSU / Magisk WebUI bridge + Preview simulator */
(function (global) {
  'use strict';

  const HELIOS_CTL = '/data/adb/modules/helios_kernel_ext/bin/heliosctl';
  let cbSeq = 0;

  function hasKsu() {
    return typeof global.ksu !== 'undefined' && global.ksu && typeof global.ksu.exec === 'function';
  }

  function shellQuote(arg) {
    const s = String(arg);
    return "'" + s.replace(/'/g, "'\\''") + "'";
  }

  function execRaw(command, timeoutMs) {
    const timeout = Number(timeoutMs) > 0 ? Number(timeoutMs) : 12000;
    return new Promise((resolve) => {
      if (!hasKsu()) {
        resolve({ errno: 127, stdout: '', stderr: 'No window.ksu bridge available' });
        return;
      }
      const cbName = '__helios_cb_' + Date.now() + '_' + (cbSeq++);
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        delete global[cbName];
        resolve({ errno: 124, stdout: '', stderr: `Command timed out after ${Math.round(timeout / 1000)}s` });
      }, timeout);

      global[cbName] = function (errno, stdout, stderr) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        delete global[cbName];
        resolve({
          errno: Number(errno) || 0,
          stdout: typeof stdout === 'string' ? stdout : String(stdout || ''),
          stderr: typeof stderr === 'string' ? stderr : String(stderr || '')
        });
      };

      try {
        const optsJson = '{}';
        if (global.ksu.exec.length === 1) {
          // Rare synchronous fallback
          const out = global.ksu.exec(command);
          global[cbName](0, out, '');
        } else {
          global.ksu.exec(command, optsJson, cbName);
        }
      } catch (e) {
        clearTimeout(timer);
        delete global[cbName];
        resolve({ errno: 1, stdout: '', stderr: String(e && e.message ? e.message : e) });
      }
    });
  }

  // --- Interactive Preview Mode Simulator (matching exact HeliosKernel source formats) ---
  const sim = {
    eemLoaded: true,
    cpuLimitLoaded: false,
    heliozLimitsLoaded: true,
    heliozHeatAvailable: true,
    heliozMmLoaded: true,
    hmSwapinLoaded: true,
    hmLowfileLoaded: true,
    hmSwapinWritable: true,
    hmLowfileWritable: true,
    hmSwapinCma: 'Y',
    hmLowfileDump: 'N',
    kswapdLoaded: true,
    kswapdMask: 'FF',
    tasksetLoaded: true,
    memreportLoaded: true,
    hlTtjMaxMc: 110000,
    hlTtjMc: 0,
    hlHoldBudget: 'Y',
    hlFreqLimits: 'Y',
    tick: 0,
    littleKhz: 0,
    bigKhz: 0,
    littleUv: 0,
    bigUv: 0,
    cpuCheck: 'Y',
    eemOffset: [0, 0, 0, 0],
    eemClamp: [0, 0, 0, 0],
    gpuSteps: 0,
    gpuOcKhz: 0,
    gpuOcUv: 0,
    ttjFloorMc: 85000,
    gpuCeilMc: 85000,
    cpuCeilMc: 85000,
    maintainEnabled: false,
    maintainInterval: 15,
    safetyCutoffMc: 0,
    tcpCong: 'bbr',
    qdisc: 'fq',
    tfo: '3',
    ecn: '0',
    mtuProbe: '1',
    ssai: '0',
    twReuse: '2',
    swappiness: 100,
    pageCluster: 0,
    dirtyBg: 5,
    dirtyRatio: 15,
    vfsPressure: 100,
    gov0: 'schedutil',
    gov6: 'schedutil',
    ioSched: 'mq-deadline',
    ioReadAhead: 512,
    safeBoot: false,
    ocBoot: false,
    bootGuard: 0,
    bootNotice: '',
    daemonLog: ['[12:00:01] Thermal maintain daemon initialized (preview)'],
    cpuLog: ['18 s ago: initialized preview telemetry (HeliosKernel 5.10.233)']
  };

  function simStepVolt(baseUv, steps) {
    return Math.round(baseUv + steps * 6250);
  }

  function buildSimHeliozStatus(socMc, littleEffKhz, bigEffKhz) {
    if (!sim.heliozLimitsLoaded) return '';
    const heat = sim.heliozHeatAvailable
      ? [
          `heat: the firmware ${sim.hlTtjMc ? `gets a target of ${sim.hlTtjMc} mC or more` : 'is left at its own target'} (ttj_mc=${sim.hlTtjMc})`,
          `  target of the firmware in mC, cpu/gpu/apu: ${sim.hlTtjMc || 95000} ${sim.hlTtjMc || 85000} ${sim.hlTtjMc || 95000}; before the heat service started: 95000 95000 95000`,
          `  power budget, cpu/gpu/apu: ${sim.hlHoldBudget === 'Y' && sim.hlTtjMc ? 'unset unset unset' : '4200 4200 4200'}; hold_budget=${sim.hlHoldBudget}`,
          `  trip point 0 of gpu2: ${sim.hlTtjMc || 85000} mC, was 85000 mC`,
          `  hottest sensor now, in mC: little ${socMc - 1800} big ${socMc} gpu ${socMc - 3200}; highest since ttj_mc was set: ${socMc}`
        ].join('\n')
      : 'heat: the heat control of the firmware was not found, ttj_mc is not available';
    return [
      heat,
      `frequency limits: ${sim.hlFreqLimits === 'N' ? 'ignored (freq_limits is N)' : 'honored (freq_limits is Y)'}`,
      `  cpu 0-5: cpufreq goes up to ${littleEffKhz} kHz`,
      `  cpu 6-7: cpufreq goes up to ${bigEffKhz} kHz`,
      `ttj_mc takes 60000 to ${sim.hlTtjMaxMc} mC. Not touched: the hardware reset at 113500 mC, the power-off of the kernel at 113500 mC`
    ].join('\n');
  }

  function normalizeSimCpuMask(raw) {
    let value = String(raw).replace(/^0[xX]/, '');
    if (!/^[0-9a-fA-F]+$/.test(value)) return null;
    value = value.replace(/^0+(?=[0-9a-fA-F])/, '');
    if (value.length > 2 || !/[1-9a-fA-F]/.test(value)) return null;
    return value.toUpperCase();
  }

  function simCpuList(mask) {
    const value = Number.parseInt(mask, 16);
    const ranges = [];
    let start = -1;
    for (let cpu = 0; cpu <= 8; cpu++) {
      const enabled = cpu < 8 && (value & (1 << cpu)) !== 0;
      if (enabled && start < 0) start = cpu;
      if (!enabled && start >= 0) {
        ranges.push(start === cpu - 1 ? String(start) : `${start}-${cpu - 1}`);
        start = -1;
      }
    }
    return ranges.join(',');
  }

  function buildSimMemory() {
    const swapAvailable = sim.heliozMmLoaded && sim.hmSwapinLoaded;
    const lowfileAvailable = sim.heliozMmLoaded && sim.hmLowfileLoaded;
    const mmAvailable = swapAvailable || lowfileAvailable;
    const cpus = sim.kswapdLoaded ? simCpuList(sim.kswapdMask) : '';
    return {
      available: mmAvailable || sim.kswapdLoaded || sim.memreportLoaded,
      helioz_mm_available: mmAvailable,
      swapin_cma_available: swapAvailable,
      swapin_cma: swapAvailable ? sim.hmSwapinCma : '',
      swapin_cma_writable: swapAvailable && sim.hmSwapinWritable,
      lowfile_dump_available: lowfileAvailable,
      lowfile_dump: lowfileAvailable ? sim.hmLowfileDump : '',
      lowfile_dump_writable: lowfileAvailable && sim.hmLowfileWritable,
      kswapd_available: sim.kswapdLoaded,
      kswapd_read_complete: sim.kswapdLoaded,
      taskset_available: sim.tasksetLoaded,
      kswapd_mask: sim.kswapdLoaded ? sim.kswapdMask : '',
      kswapd_cpus_allowed: cpus,
      kswapd_threads: sim.kswapdLoaded ? [{
        pid: '61', name: 'kswapd0', cpus_allowed: cpus,
        cpus_allowed_mask: sim.kswapdMask, cpuset: '/'
      }] : [],
      memreport_available: sim.memreportLoaded,
      defaults: { swapin_cma: 'Y', lowfile_dump: 'N', kswapd_mask: 'FF' },
      stock_defaults: { swapin_cma: 'N', lowfile_dump: 'Y', kswapd_mask: '3F' }
    };
  }

  function simRestoreMemory(profile, mode = 'required') {
    if (!['helios', 'stock'].includes(profile)) {
      return { ok: false, target: 'memory', requested: String(profile || ''), applied: '', code: 22, message: 'Expected: restore-memory helios|stock [required|optional].' };
    }
    if (!['required', 'optional'].includes(mode)) {
      return { ok: false, target: `memory.${profile}`, requested: mode, applied: '', code: 22, message: 'Restore mode must be required or optional.' };
    }
    const values = profile === 'helios' ? ['Y', 'N', 'FF'] : ['N', 'Y', '3F'];
    const swapAvailable = sim.heliozMmLoaded && sim.hmSwapinLoaded;
    const lowfileAvailable = sim.heliozMmLoaded && sim.hmLowfileLoaded;
    let failed = 0, missing = 0, attempted = 0;
    if (swapAvailable) {
      attempted++;
      if (sim.hmSwapinWritable) sim.hmSwapinCma = values[0];
      else failed++;
    } else missing++;
    if (lowfileAvailable) {
      attempted++;
      if (sim.hmLowfileWritable) sim.hmLowfileDump = values[1];
      else failed++;
    } else missing++;
    if (sim.kswapdLoaded) {
      attempted++;
      if (sim.tasksetLoaded) sim.kswapdMask = values[2];
      else failed++;
    } else missing++;
    if (mode === 'required') failed += missing;
    const requested = values.join('/');
    if (attempted === 0) {
      if (mode === 'optional') {
        return { ok: true, target: `memory.${profile}`, requested, applied: 'skipped', code: 0, message: 'No optional Memory controls are present; skipped without changing other tuning.' };
      }
      return { ok: false, target: `memory.${profile}`, requested, applied: '', code: 127, message: 'No Memory controls are available; nothing was changed.' };
    }
    if (failed > 0) {
      return { ok: false, target: `memory.${profile}`, requested, applied: '', code: 1, message: `${failed} of 3 Memory components failed or were unavailable (${missing} absent). Available writes were attempted; verify every value in Memory status. Nothing was saved.` };
    }
    let message = profile === 'helios'
      ? 'Applied Helios Memory defaults: swapin_cma=Y, lowfile_dump=N, kswapd=FF. Runtime only; CMA migration and fast-core power/scheduling effects are unverified.'
      : 'Applied stock-kernel Memory behavior: swapin_cma=N, lowfile_dump=Y, kswapd=3F. Runtime only; lowfile_dump=Y can print memory and every process during reclaim.';
    if (missing > 0) message += ` ${missing} unavailable component(s) were skipped.`;
    return { ok: true, target: `memory.${profile}`, requested, applied: requested, code: 0, message };
  }

  function buildSimStatus(scope = 'full') {
    sim.tick++;
    const wave = Math.round(Math.sin(sim.tick / 2.2) * 3800 + Math.cos(sim.tick / 3.7) * 1600);
    const socMc = 48500 + wave + (sim.bigKhz > 2200000 ? 6000 : 0) + (sim.gpuOcKhz > 1100000 ? 4000 : 0);
    const littleEffKhz = sim.littleKhz || 2000000;
    const bigEffKhz = sim.bigKhz || 2200000;
    const littleBaseUv = 812500 + sim.eemOffset[0] * 6250;
    const bigBaseUv = 762500 + sim.eemOffset[1] * 6250;
    const littleRow0Uv = Math.max(littleBaseUv, sim.littleUv || 0);
    const bigRow0Uv = Math.max(bigBaseUv, sim.bigUv || 0);

    const littleTable = [
      [littleEffKhz, littleRow0Uv], [1900000, 787500 + sim.eemOffset[0] * 6250],
      [1800000, 762500 + sim.eemOffset[0] * 6250], [1600000, 718750 + sim.eemOffset[0] * 6250],
      [1400000, 681250 + sim.eemOffset[0] * 6250], [1200000, 643750 + sim.eemOffset[0] * 6250],
      [900000, 600000 + sim.eemOffset[0] * 6250], [500000, 562500 + sim.eemOffset[0] * 6250]
    ];
    const bigTable = [
      [bigEffKhz, bigRow0Uv], [2100000, 743750 + sim.eemOffset[1] * 6250],
      [2000000, 718750 + sim.eemOffset[1] * 6250], [1800000, 687500 + sim.eemOffset[1] * 6250],
      [1600000, 650000 + sim.eemOffset[1] * 6250], [1300000, 612500 + sim.eemOffset[1] * 6250],
      [1000000, 581250 + sim.eemOffset[1] * 6250], [650000, 550000 + sim.eemOffset[1] * 6250]
    ];

    const cpuStatusRaw = [
      `little (cpu 0-5): stock 2000000 kHz, up to 3500000 kHz accepted`,
      `  voltage: 812500 uV at boot, up to 1200000 uV accepted`,
      sim.littleUv ? `  top row set to: ${littleEffKhz} kHz, at least ${sim.littleUv} uV` : `  top row set to: ${littleEffKhz} kHz, voltage left to the firmware`,
      `  csram row 0: ${Math.floor(littleEffKhz / 1000)} MHz, ${littleRow0Uv} uV (word 0x00130${(littleRow0Uv/1000).toFixed(0)}, hw state 0x0)`,
      `  now: row 0 asked for, cores measured at about ${littleEffKhz - 4000} kHz, pll ${littleEffKhz} kHz (0x83000000 0x80100000), vproc11 ${littleRow0Uv} uV`,
      `  top row under load: about ${littleEffKhz - 3000} kHz with ${littleEffKhz} kHz set, 1 s ago`,
      `  firmware heat control: limit -1, running ${littleEffKhz}, row limit -1, hottest core ${socMc - 1800}; target 95000, power budget 4200`,
      `  cpufreq: ${littleEffKhz} kHz, limits 500000 - ${littleEffKhz} kHz`,
      `  highest frequency allowed: scaling_max_freq says ${littleEffKhz} kHz, all requests together ${littleEffKhz} kHz`,
      `  last request: 0; firmware values replaced: frequency 0 times, voltage 0 times`,
      `  table kHz/uV: ${littleTable.map(([f, u]) => `${f}/${Math.max(500000, Math.round(u))}`).join(' ')}`,
      `big (cpu 6-7): stock 2200000 kHz, up to 3500000 kHz accepted`,
      `  voltage: 762500 uV at boot, up to 1200000 uV accepted`,
      sim.bigUv ? `  top row set to: ${bigEffKhz} kHz, at least ${sim.bigUv} uV` : `  top row set to: ${bigEffKhz} kHz, voltage left to the firmware`,
      `  csram row 0: ${Math.floor(bigEffKhz / 1000)} MHz, ${bigRow0Uv} uV (word 0x00140${(bigRow0Uv/1000).toFixed(0)}, hw state 0x0)`,
      `  now: row 1 asked for, cores measured at about 2096000 kHz, pll 2100000 kHz (0x83000000 0x80120000), vproc12 ${bigBaseUv - 18750} uV`,
      `  top row under load: about ${bigEffKhz - 5000} kHz with ${bigEffKhz} kHz set, 2 s ago`,
      `  firmware heat control: limit -1, running 2100000, row limit -1, hottest core ${socMc}; target 95000, power budget 4200`,
      `  cpufreq: 2100000 kHz, limits 650000 - ${bigEffKhz} kHz`,
      `  highest frequency allowed: scaling_max_freq says ${bigEffKhz} kHz, all requests together ${bigEffKhz} kHz`,
      `  last request: 0; firmware values replaced: frequency 0 times, voltage 0 times`,
      `  table kHz/uV: ${bigTable.map(([f, u]) => `${f}/${Math.max(500000, Math.round(u))}`).join(' ')}`
    ].join('\n');

    const gpuBaseMv100 = Math.max(55000, Math.min(110000, 85625 + sim.gpuSteps * 625));
    const gpuTopMv100 = sim.gpuOcUv ? Math.max(gpuBaseMv100, Math.round(sim.gpuOcUv / 10)) : gpuBaseMv100;
    const gpuTopKhz = sim.gpuOcKhz || 1100000;
    const gpuStatusRaw = [
      `top row: ${gpuTopKhz} kHz, ${(gpuTopMv100 / 100).toFixed(2)} mV (without oc_khz and oc_uv: 1100000 kHz, ${(gpuBaseMv100 / 100).toFixed(2)} mV)`,
      `accepted: oc_khz 1100000 to 2000000, oc_uv ${gpuBaseMv100 * 10} to 1100000`,
      `now: row ${sim.tick % 3 === 0 ? 0 : 18}, ${sim.tick % 3 === 0 ? gpuTopKhz : 875000} kHz, ${sim.tick % 3 === 0 ? (gpuTopMv100 / 100).toFixed(2) : (Math.max(55000, 74375 + sim.gpuSteps * 625) / 100).toFixed(2)} mV, GPU ${sim.tick % 4 === 0 ? 'off' : 'on'}`,
      `highest row allowed: 0 (no limit)`,
      `since the last change: GPU on 48200 ms, on the top row 15430 ms, went there 412 times`
    ].join('\n');

    const gpuFreqTableRows = [
      [gpuTopKhz, gpuTopMv100, Math.max(75000, Math.min(gpuTopMv100 + 5000, 110000)), 1, 0, Math.round(1480 * (gpuTopKhz / 1100000) * Math.pow(gpuTopMv100 / 85625, 2))],
      [1050000, 82500 + sim.gpuSteps * 625, 87500, 1, 0, 1290],
      [1000000, 79375 + sim.gpuSteps * 625, 85000, 1, 0, 1120],
      [950000, 76875 + sim.gpuSteps * 625, 85000, 1, 0, 995],
      [875000, 73125 + sim.gpuSteps * 625, 80000, 1, 0, 820],
      [750000, 68125 + sim.gpuSteps * 625, 75000, 2, 0, 620],
      [600000, 63125 + sim.gpuSteps * 625, 75000, 2, 0, 445],
      [480000, 59375 + sim.gpuSteps * 625, 75000, 2, 0, 315],
      [390000, 56250 + sim.gpuSteps * 625, 75000, 2, 0, 240]
    ];

    const gpuOppRaw = gpuFreqTableRows.map((r, i) => {
      const v = Math.max(55000, Math.min(110000, r[1]));
      const vs = Math.max(v, Math.min(110000, r[2]));
      return `[${String(i).padStart(2, '0')}] freq: ${r[0]}, volt: ${v}, vsram: ${vs}, posdiv: ${r[3]}, vaging: ${r[4]}, power: ${r[5]}`;
    }).join('\n');

    const gpufreqStatusRaw = [
      `[GPUFREQ-DEBUG] Current Status of GPUFREQ`,
      `[GPU-OPP]       Index: 0, Freq: ${gpuTopKhz}, Volt: ${gpuTopMv100}, Vsram: ${Math.min(110000, gpuTopMv100 + 5000)}`,
      `[GPU-REALOPP]   FmeterFreq: ${gpuTopKhz - 1200}, Con1Freq: ${gpuTopKhz}, ReguVolt: ${gpuTopMv100}, ReguVsram: ${Math.min(110000, gpuTopMv100 + 5000)}`,
      `[GPU-Power]     PowerCount: 1, CG: 1, MTCMOS: 1, BUCK: 1`,
      `[GPU-Segment]   SegmentID: 1, WorkingOPPNum: 45, SignedOPPNum: 45`,
      `[GPU-LimitC]    CeilingIndex: 0, Limiter: 12, Priority: 0`,
      `[Common-Status] Dual Buck: False, GPUEB Support: Off`,
      `[Common-Status] Aging: Enable, AVS: Enable, StressTest: Disable, GPM1.0: Disable`
    ].join('\n');

    const limitTableRaw = [
      `[id]          [name]  [priority]  [ceiling]    [floor]  [c_enable]  [f_enable]`,
      `   0         SEGMENT           9          0         44           1           1`,
      `   1           DEBUG           8         -1         -1           1           1`,
      `   2      THERMAL_AP           7         -1         -1           1           1`,
      `   3      THERMAL_EB           7         -1         -1           1           1`,
      `   4         PBM_BATT          6         -1         -1           1           1`
    ].join('\n');

    const eemCurVoltRaw = sim.eemLoaded ? [
      `id:0, DVFS_TABLE`,
      ...littleTable.map(([f, u], i) => `[${i}],freq = [${Math.round(f / 1000)}], eem = [${(0x40 + (7 - i) * 4 + sim.eemOffset[0]).toString(16)}], pmic = [${Math.max(0x10, Math.round((u - 400000) / 6250)).toString(16)}]`),
      `id:1, DVFS_TABLE`,
      ...bigTable.map(([f, u], i) => `[${i}],freq = [${Math.round(f / 1000)}], eem = [${(0x3a + (7 - i) * 4 + sim.eemOffset[1]).toString(16)}], pmic = [${Math.max(0x10, Math.round((u - 400000) / 6250)).toString(16)}]`),
      `ipi_ret:0`
    ].join('\n') : '';

    const eemOffsetRaw = sim.eemLoaded
      ? [0, 1, 2, 3].map((b) => `bank ${b}: req_offset=${sim.eemOffset[b]} hw_offset=${Math.min(30, sim.eemOffset[b])} ipi_ret=0`).join('\n')
      : '';
    const eemClampRaw = sim.eemLoaded
      ? [0, 1, 2, 3].map((b) => `bank ${b}: req_clamp=${sim.eemClamp[b]} hw_clamp=${sim.eemClamp[b]} ipi_ret=0`).join('\n')
      : '';

    const effTtj = sim.ttjFloorMc > 0 ? Math.max(85000, sim.ttjFloorMc) : 78000;
    const cpuTemps = [socMc - 2600, socMc - 2400, socMc - 2100, socMc - 1900, socMc - 2200, socMc - 2500, socMc - 300, socMc];

    const status = {
      ok: true,
      mock: true,
      scope,
      device: {
        kernel: '5.10.233-HeliosKernel',
        is_helios: true,
        model: 'SM-A075F',
        device: 'a07',
        android: '15',
        root_manager: 'Preview (Simulated)',
        selinux: 'Permissive',
        uptime_s: 1240 + sim.tick * 3
      },
      cpu_oc: {
        available: true,
        little_khz: String(sim.littleKhz),
        big_khz: String(sim.bigKhz),
        little_uv: String(sim.littleUv),
        big_uv: String(sim.bigUv),
        check: sim.cpuCheck,
        status_raw: cpuStatusRaw,
        log_raw: sim.cpuLog.slice(-16).join('\n')
      },
      cpufreq: {
        loadavg: `${(1.18 + (sim.tick % 5) * 0.14).toFixed(2)} 1.32 1.09`,
        policies: [
          {
            id: 0,
            name: 'policy0',
            cpus: '0 1 2 3 4 5',
            cur_khz: String(Math.round(littleEffKhz * (sim.gov0 === 'performance' ? 1 : (0.72 + (sim.tick % 3) * 0.11)))),
            min_khz: '500000',
            max_khz: String(littleEffKhz),
            hw_max_khz: String(littleEffKhz),
            governor: sim.gov0,
            available_governors: 'schedutil performance powersave ondemand'
          },
          {
            id: 6,
            name: 'policy6',
            cpus: '6 7',
            cur_khz: String(Math.round(bigEffKhz * (sim.gov6 === 'performance' ? 1 : (0.68 + (sim.tick % 4) * 0.1)))),
            min_khz: '650000',
            max_khz: String(bigEffKhz),
            hw_max_khz: String(bigEffKhz),
            governor: sim.gov6,
            available_governors: 'schedutil performance powersave ondemand'
          }
        ]
      },
      battery: {
        available: true,
        capacity: '82',
        temp_dc: String(334 + (sim.tick % 4) * 2),
        voltage_uv: '4128000',
        current_ua: String(sim.tick % 3 === 0 ? -485000 : -612000),
        status: 'Discharging',
        health: 'Good',
        cycle_count: '47'
      },
      storage: {
        available: true,
        device: 'mmcblk0',
        scheduler: sim.ioSched,
        available_schedulers: 'none mq-deadline bfq kyber',
        read_ahead_kb: String(sim.ioReadAhead)
      },
      eem: {
        available: sim.eemLoaded,
        has_offset: sim.eemLoaded,
        has_clamp: sim.eemLoaded,
        has_cur_volt: sim.eemLoaded,
        min_steps: -30,
        max_steps: 70,
        mtk_max_steps: 30,
        step_mv: 6.25,
        cur_volt_raw: eemCurVoltRaw,
        offset_raw: eemOffsetRaw,
        clamp_raw: eemClampRaw,
        eem_disable_raw: sim.eemLoaded ? 'eemsn_disable:0' : '',
        eem_sn_disable_raw: sim.eemLoaded ? 'sn_disable:0' : '',
        saved_offsets: sim.eemOffset.map(String),
        saved_clamps: sim.eemClamp.map(String)
      },
      gpu: {
        available: true,
        has_oc: true,
        volt_offset_steps: String(sim.gpuSteps),
        oc_khz: String(sim.gpuOcKhz),
        oc_uv: String(sim.gpuOcUv),
        min_steps: -20,
        max_steps: 32,
        step_mv: 6.25,
        max_khz: 2000000,
        max_uv: 1100000,
        oc_status_raw: gpuStatusRaw,
        gpufreq_status_raw: gpufreqStatusRaw,
        opp_table_raw: gpuOppRaw,
        limit_table_raw: limitTableRaw,
        gpu_clock_raw: String(Math.round(gpuTopKhz / 1000))
      },
      thermal: {
        ttj_floor_available: true,
        ttj_floor_mc: String(sim.ttjFloorMc),
        gpu_ceiling_available: true,
        gpu_ceiling_mc: String(sim.gpuCeilMc),
        cpu_ceiling_available: sim.cpuLimitLoaded,
        cpu_ceiling_mc: sim.cpuLimitLoaded ? String(sim.cpuCeilMc) : '',
        soc_max_mc: String(socMc),
        ttj: `${effTtj}, ${effTtj}, ${effTtj}`,
        max_ttj: '95000, 95000, 95000',
        min_ttj: String(Math.max(63000, sim.ttjFloorMc || 0)),
        cpu_info: `0,0,0,${littleEffKhz},${bigEffKhz},0,${littleEffKhz},2100000,0,${socMc - 1800},${socMc},0`,
        gpu_info: `${socMc - 3200},${gpuTopKhz},${gpuTopKhz}`,
        is_cpu_limit: socMc >= (sim.ttjFloorMc || 85000) ? '1' : '0',
        is_gpu_limit: socMc >= (sim.gpuCeilMc || 85000) ? '1' : '0',
        cpu_temp: cpuTemps.join(','),
        target_tpcb: '45000',
        maintain: {
          enabled: sim.maintainEnabled,
          running: sim.maintainEnabled,
          pid: sim.maintainEnabled ? '4182' : '',
          interval: String(sim.maintainInterval),
          safety_cutoff_mc: String(sim.safetyCutoffMc),
          state: `time=12:04:${String(sim.tick % 60).padStart(2, '0')} soc_mc=${socMc} action=ok`
        },
        zones: [
          { zone: 'thermal_zone0', type: 'soc_max', temp_mc: socMc },
          { zone: 'thermal_zone1', type: 'cpu_big_0', temp_mc: socMc - 200 },
          { zone: 'thermal_zone2', type: 'cpu_little_0', temp_mc: socMc - 1900 },
          { zone: 'thermal_zone3', type: 'gpu_core', temp_mc: socMc - 3200 },
          { zone: 'thermal_zone4', type: 'ap_ntc', temp_mc: 36400 + Math.round(wave / 6) },
          { zone: 'thermal_zone5', type: 'battery', temp_mc: 33200 }
        ]
      },
      helioz_limits: {
        available: sim.heliozLimitsLoaded,
        ttj_available: sim.heliozLimitsLoaded,
        ttj_mc: sim.heliozLimitsLoaded ? String(sim.hlTtjMc) : '',
        ttj_min_mc: 60000,
        ttj_max_mc: sim.heliozLimitsLoaded ? String(sim.hlTtjMaxMc) : '',
        heat_state: !sim.heliozLimitsLoaded ? 'unknown' : (sim.heliozHeatAvailable ? 'available' : 'unavailable'),
        hold_budget_available: sim.heliozLimitsLoaded,
        hold_budget: sim.heliozLimitsLoaded ? sim.hlHoldBudget : '',
        freq_limits_available: sim.heliozLimitsLoaded,
        freq_limits: sim.heliozLimitsLoaded ? sim.hlFreqLimits : '',
        status_available: sim.heliozLimitsLoaded,
        status_raw: buildSimHeliozStatus(socMc, littleEffKhz, bigEffKhz)
      },
      memory: buildSimMemory(),
      network: {
        tcp_congestion: sim.tcpCong,
        tcp_available: 'reno cubic bbr',
        default_qdisc: sim.qdisc,
        tcp_fastopen: sim.tfo,
        tcp_ecn: sim.ecn,
        tcp_mtu_probing: sim.mtuProbe,
        tcp_slow_start_after_idle: sim.ssai,
        tcp_tw_reuse: sim.twReuse,
        tcp_rmem: '4096\t131072\t6291456',
        tcp_wmem: '4096\t16384\t4194304'
      },
      vm: {
        swappiness: String(sim.swappiness),
        page_cluster: String(sim.pageCluster),
        dirty_background_ratio: String(sim.dirtyBg),
        dirty_ratio: String(sim.dirtyRatio),
        vfs_cache_pressure: String(sim.vfsPressure),
        defaults: { swappiness: 100, page_cluster: 0, dirty_background_ratio: 5, dirty_ratio: 15 },
        mem_total_kb: '3742848',
        mem_avail_kb: String(1684200 + (sim.tick % 5) * 18000),
        swap_total_kb: '4194304',
        swap_free_kb: String(3142000 - (sim.tick % 4) * 12000),
        zram_comp: 'lzo-rle [lz4] lz4hc'
      },
      config: {
        apply_safe_on_boot: sim.safeBoot,
        apply_oc_on_boot: sim.ocBoot,
        boot_guard_count: sim.bootGuard,
        boot_notice: sim.bootNotice,
        saved: {
          apply_safe_on_boot: sim.safeBoot ? '1' : '0',
          apply_oc_on_boot: sim.ocBoot ? '1' : '0',
          cpu_little_khz: String(sim.littleKhz),
          cpu_big_khz: String(sim.bigKhz),
          cpu_little_uv: String(sim.littleUv),
          cpu_big_uv: String(sim.bigUv),
          cpu_oc_check: sim.cpuCheck,
          eem_offset_0: String(sim.eemOffset[0]),
          eem_offset_1: String(sim.eemOffset[1]),
          eem_offset_2: String(sim.eemOffset[2]),
          eem_offset_3: String(sim.eemOffset[3]),
          eem_clamp_0: String(sim.eemClamp[0]),
          eem_clamp_1: String(sim.eemClamp[1]),
          eem_clamp_2: String(sim.eemClamp[2]),
          eem_clamp_3: String(sim.eemClamp[3]),
          gpu_volt_steps: String(sim.gpuSteps),
          gpu_oc_khz: String(sim.gpuOcKhz),
          gpu_oc_uv: String(sim.gpuOcUv),
          ttj_floor_mc: String(sim.ttjFloorMc),
          gpu_thermal_ceiling_mc: String(sim.gpuCeilMc),
          cpu_thermal_ceiling_mc: String(sim.cpuCeilMc),
          thermal_maintain_enabled: sim.maintainEnabled ? '1' : '0',
          thermal_maintain_interval: String(sim.maintainInterval),
          thermal_safety_cutoff_mc: String(sim.safetyCutoffMc),
          tcp_congestion: sim.tcpCong,
          tcp_qdisc: sim.qdisc,
          tcp_fastopen: sim.tfo,
          tcp_ecn: sim.ecn,
          tcp_mtu_probing: sim.mtuProbe,
          tcp_slow_start_after_idle: sim.ssai,
          tcp_tw_reuse: sim.twReuse,
          vm_swappiness: String(sim.swappiness),
          vm_page_cluster: String(sim.pageCluster),
          vm_dirty_background_ratio: String(sim.dirtyBg),
          vm_dirty_ratio: String(sim.dirtyRatio),
          vm_vfs_cache_pressure: String(sim.vfsPressure),
          io_scheduler: sim.ioSched,
          io_read_ahead_kb: String(sim.ioReadAhead),
          cpu_gov_0: sim.gov0,
          cpu_gov_6: sim.gov6
        }
      }
    };

    // Match heliosctl's scoped payloads so Preview exercises the same merge
    // paths and avoids pretending that heavy reads occurred on light refreshes.
    if (!['overview', 'thermal', 'full'].includes(scope)) {
      status.thermal = null;
      status.helioz_limits = null;
    }
    if (!['overview', 'memory', 'full'].includes(scope)) status.memory = null;
    if (!['overview', 'full'].includes(scope)) status.battery = null;
    if (!['overview', 'network', 'memory', 'full'].includes(scope)) {
      status.storage = null;
      status.network = null;
      status.vm = null;
    }
    if (scope === 'overview') {
      status.cpu_oc.log_raw = '';
      status.eem.cur_volt_raw = '';
      status.gpu.opp_table_raw = '';
      status.gpu.limit_table_raw = '';
      status.gpu.gpufreq_status_raw = '';
    }
    if (scope === 'eem_fast') status.eem.cur_volt_raw = '';
    return status;
  }

  function simConfigError(key, value) {
    const v = String(value);
    switch (key) {
      case 'apply_safe_on_boot':
      case 'apply_oc_on_boot':
      case 'thermal_maintain_enabled':
        return v === '0' || v === '1' ? '' : 'Must be 0 or 1.';
      case 'thermal_maintain_interval': {
        if (!/^\d+$/.test(v)) return 'Must be integer seconds (5..120).';
        const n = Number(v);
        return Number.isSafeInteger(n) && n >= 5 && n <= 120 ? '' : 'Must be 5..120 seconds.';
      }
      case 'thermal_safety_cutoff_mc': {
        if (!/^\d+$/.test(v)) return 'Must be 0 (disabled) or 85000..105000 mC.';
        const n = Number(v);
        return Number.isSafeInteger(n) && (n === 0 || (n >= 85000 && n <= 105000)) ? '' : 'Must be 0 or 85000..105000 mC.';
      }
      default:
        return 'Unknown config key.';
    }
  }

  function simExec(cmd, args) {
    const [a0, a1, a2] = args;
    switch (cmd) {
      case 'status':
        return buildSimStatus(a0 || 'full');
      case 'set-cpu-oc': {
        const n = Number(a1);
        if (a0 === 'little_khz') {
          if (n !== 0 && (n < 2000000 || n > 3500000)) return { ok: false, code: 34, message: 'Out of range (0 or 2000000..3500000 kHz).' };
          sim.littleKhz = n;
          sim.cpuLog.push(`0 s ago: little: top row set to ${n || 2000000} kHz`);
        } else if (a0 === 'big_khz') {
          if (n !== 0 && (n < 2200000 || n > 3500000)) return { ok: false, code: 34, message: 'Out of range (0 or 2200000..3500000 kHz).' };
          sim.bigKhz = n;
          sim.cpuLog.push(`0 s ago: big: top row set to ${n || 2200000} kHz`);
        } else if (a0 === 'little_uv') sim.littleUv = n;
        else if (a0 === 'big_uv') sim.bigUv = n;
        else if (a0 === 'check') sim.cpuCheck = a1 === 'Y' ? 'Y' : 'N';
        return { ok: true, target: `cpu_oc.${a0}`, applied: String(a1), code: 0, message: `Simulated cpu_oc.${a0}=${a1}` };
      }
      case 'set-eem': {
        if (!sim.eemLoaded) return { ok: false, code: 127, message: 'Node not present: /proc/eem (cpuhvfs.ko not loaded)' };
        const bank = Number(a1), steps = Number(a2);
        if (steps < -30 || steps > 70) return { ok: false, code: 22, message: 'Steps out of kernel range (-30..70).' };
        if (a0 === 'offset') sim.eemOffset[bank] = steps;
        else sim.eemClamp[bank] = steps;
        const note = steps > 30 ? ' (preview caps simulated hw_offset at 30 to illustrate MCUPM check)' : '';
        return { ok: true, target: `eem.${a0}.${bank}`, applied: String(steps), code: 0, message: `Simulated bank ${bank} ${a0}=${steps} steps${note}` };
      }
      case 'set-gpu': {
        const n = Number(a1);
        if (a0 === 'volt_offset_steps') sim.gpuSteps = n;
        else if (a0 === 'oc_khz') sim.gpuOcKhz = n;
        else if (a0 === 'oc_uv') sim.gpuOcUv = n;
        return { ok: true, target: `gpu.${a0}`, applied: String(a1), code: 0, message: `Simulated gpu.${a0}=${a1}` };
      }
      case 'set-thermal': {
        const thermalKeys = ['ttj_floor_mc', 'gpu_ceiling_mc', 'cpu_ceiling_mc'];
        if (!thermalKeys.includes(a0)) return { ok: false, code: 22, message: 'Unknown thermal parameter.' };
        const max = 110000;
        const raw = String(a1);
        const n = Number(raw);
        if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n) || !(n === 0 || (n >= 60000 && n <= max))) {
          return { ok: false, code: 22, message: `Must be 0 (stock) or 60000..${max} mC.` };
        }
        if (a0 === 'ttj_floor_mc') sim.ttjFloorMc = n;
        else if (a0 === 'gpu_ceiling_mc') sim.gpuCeilMc = n;
        else {
          if (!sim.cpuLimitLoaded) return { ok: false, code: 127, message: 'cpufreq_limit.ko not loaded.' };
          sim.cpuCeilMc = n;
        }
        return { ok: true, target: `thermal.${a0}`, applied: String(a1), code: 0, message: `Simulated thermal.${a0}=${a1}` };
      }
      case 'helioz-limits-status': {
        if (!sim.heliozLimitsLoaded) return { ok: false, code: 127, message: 'Built-in helioz_limits status is unavailable in this Preview profile.' };
        const status = buildSimStatus().helioz_limits.status_raw;
        return { ok: true, target: 'helioz_limits.status', read_only: true, status };
      }
      case 'set-helioz-limits': {
        if (args.length !== 2) return { ok: false, code: 22, message: 'Expected ttj_mc|hold_budget|freq_limits and one value.' };
        if (a0 === 'status') return { ok: false, code: 13, message: 'status is read-only. Use helioz-limits-status to read it.' };
        if (!['ttj_mc', 'hold_budget', 'freq_limits'].includes(a0)) return { ok: false, code: 22, message: 'Unknown helioz_limits parameter.' };
        if (!sim.heliozLimitsLoaded) return { ok: false, code: 127, message: 'Built-in helioz_limits is unavailable in this Preview profile.' };
        let value;
        if (a0 === 'ttj_mc') {
          const raw = String(a1);
          const n = Number(raw);
          if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n) || !(n === 0 || (n >= 60000 && n <= sim.hlTtjMaxMc))) {
            return { ok: false, code: 22, message: `Must be 0 or 60000..${sim.hlTtjMaxMc} mC.` };
          }
          if (n !== 0 && !sim.heliozHeatAvailable) return { ok: false, code: 19, message: 'Firmware heat control is unavailable (-ENODEV). Zero still restores stock; freq_limits and hold_budget remain independent.' };
          value = n;
          sim.hlTtjMc = n;
        } else {
          const raw = String(a1).toLowerCase();
          if (['y', '1', 'true'].includes(raw)) value = 'Y';
          else if (['n', '0', 'false'].includes(raw)) value = 'N';
          else return { ok: false, code: 22, message: 'Expected Y or N.' };
          if (a0 === 'hold_budget') sim.hlHoldBudget = value;
          else sim.hlFreqLimits = value;
        }
        let message = 'Runtime only; not saved or re-applied at boot.';
        if (sim.hlTtjMc > 0) message += ' Higher TTJ limits increase heat and accelerated-wear risk; real-firmware response above 95 °C is unverified.';
        if (sim.hlFreqLimits === 'N') message += ' Aggregated cpufreq maximum requests are ignored (CPU OC’s own cap remains); a weak, cold, old, or nearly empty battery may shut down under load.';
        if (a0 === 'hold_budget' && value === 'N') message += ' Firmware may lower power budgets and frequency while TTJ is raised.';
        if (a0 === 'ttj_mc' && value === 0) message += ' Latest firmware-supplied targets were restored.';
        return { ok: true, target: `helioz_limits.${a0}`, requested: String(a1), applied: String(value), code: 0, message };
      }
      case 'memory-status':
      case 'helioz-mm-status':
        return { ok: true, target: 'memory', memory: buildSimMemory() };
      case 'set-helioz-mm': {
        if (args.length !== 2) return { ok: false, code: 22, message: 'Expected swapin_cma|lowfile_dump and Y or N.' };
        if (!['swapin_cma', 'lowfile_dump'].includes(a0)) return { ok: false, code: 22, message: 'Unknown helioz_mm parameter (swapin_cma|lowfile_dump).' };
        const available = a0 === 'swapin_cma'
          ? sim.heliozMmLoaded && sim.hmSwapinLoaded
          : sim.heliozMmLoaded && sim.hmLowfileLoaded;
        const writable = a0 === 'swapin_cma' ? sim.hmSwapinWritable : sim.hmLowfileWritable;
        if (!available) return { ok: false, code: 127, message: `Built-in helioz_mm.${a0} is unavailable in this Preview profile.` };
        if (!writable) return { ok: false, code: 13, message: `Built-in helioz_mm.${a0} is read-only; its value was not changed.` };
        const raw = String(a1).toLowerCase();
        let value;
        if (['y', '1', 'true'].includes(raw)) value = 'Y';
        else if (['n', '0', 'false'].includes(raw)) value = 'N';
        else return { ok: false, code: 22, message: 'Expected Y or N.' };
        if (a0 === 'swapin_cma') sim.hmSwapinCma = value;
        else sim.hmLowfileDump = value;
        let message = 'Runtime only; not saved or re-applied at boot.';
        if (a0 === 'swapin_cma') {
          message += value === 'Y'
            ? ' Swap-in may use CMA pages (Helios default). When a reserved-area owner takes its pages, more migration can take longer; day-of-use impact is unverified.'
            : ' Stock-kernel behavior: new swap-in pages avoid CMA. Pages already there remain until reclaimed or moved.';
        } else {
          message += value === 'Y'
            ? ' Stock-kernel behavior: below a 300 MB page cache, memory state and one line per process may be printed during reclaim at most once per 10 s, adding overhead when memory is already tight.'
            : ' Helios default: low-page-cache dumps are off; the kernel-panic dump is unchanged.';
        }
        return { ok: true, target: `helioz_mm.${a0}`, requested: value, applied: value, code: 0, message };
      }
      case 'set-kswapd-cpus': {
        if (args.length !== 1) return { ok: false, code: 22, message: 'Expected one hexadecimal CPU mask: 3F or FF.' };
        const mask = normalizeSimCpuMask(a0);
        if (!mask) return { ok: false, code: 22, message: 'Must be a nonzero hexadecimal mask from 1 through FF for CPUs 0..7 (for example 3F or 0xFF).' };
        if (!sim.tasksetLoaded) return { ok: false, code: 127, message: 'taskset is unavailable; kswapd affinity was not changed.' };
        if (!sim.kswapdLoaded) return { ok: false, code: 127, message: 'No readable kswapd thread was found; affinity was not changed.' };
        sim.kswapdMask = mask;
        let message = `Runtime only until reboot; not saved or re-applied at boot. Updated 1 kswapd thread(s) to mask ${mask}.`;
        if (mask === 'FF') message += ' Helios default: all eight cores. kswapd may share Cortex-A76 cores with foreground apps and increase power; scheduling and day-of-use impact are unverified.';
        else if (mask === '3F') message += ' Stock-kernel mask: six Cortex-A55 cores (CPUs 0..5).';
        else if (Number.parseInt(mask, 16) >= 0x40) message += ' This mask includes Cortex-A76 CPUs 6..7; kswapd may share fast cores with foreground apps and increase power.';
        return { ok: true, target: 'kswapd', requested: mask, applied: mask, code: 0, message };
      }
      case 'restore-memory':
        if (args.length < 1 || args.length > 2) return { ok: false, target: 'memory', requested: a0 || '', applied: '', code: 22, message: 'Expected: restore-memory helios|stock [required|optional].' };
        return simRestoreMemory(a0, a1 || 'required');
      case 'memreport': {
        if (!sim.memreportLoaded) return { ok: false, code: 127, message: 'Bundled read-only memreport.sh is unavailable in this Preview profile.' };
        const s = buildSimStatus();
        const m = s.memory;
        const totalMb = Math.round((Number(s.vm.mem_total_kb) || 0) / 1024);
        const availMb = Math.round((Number(s.vm.mem_avail_kb) || 0) / 1024);
        const swapTotalMb = Math.round((Number(s.vm.swap_total_kb) || 0) / 1024);
        const swapUsedMb = Math.max(0, swapTotalMb - Math.round((Number(s.vm.swap_free_kb) || 0) / 1024));
        const threads = m.kswapd_threads.length
          ? m.kswapd_threads.map((t) => `${t.name} pid ${t.pid} cpus ${t.cpus_allowed} cpuset ${t.cpuset} cpu_time 0 s`).join('\n')
          : 'none of kswapd0 is running';
        return {
          ok: true,
          target: 'memreport',
          read_only: true,
          privacy_warning: 'Contains app/package names, device properties, and recent low-memory-killer kills. Review before sharing.',
          report: [
            'memreport 1 (Preview simulation — not device data)',
            `kernel: ${s.device.kernel}`,
            `device: ${s.device.model} (simulated)`,
            '',
            '== summary ==',
            `RAM                  ${totalMb} MB, available ${availMb} MB`,
            `swap                 ${swapUsedMb} MB used of ${swapTotalMb} MB (simulated)`,
            '',
            '== kernel switches ==',
            `swapin_cma ${m.swapin_cma_available ? m.swapin_cma : 'not there'}`,
            `lowfile_dump ${m.lowfile_dump_available ? m.lowfile_dump : 'not there'}`,
            '',
            '== kernel threads and lmkd ==',
            threads,
            '',
            '== programs with the most memory (simulated privacy example) ==',
            '150000 100000 50000 905 2000 com.example.app'
          ].join('\n')
        };
      }
      case 'set-net': {
        if (a0 === 'tcp_congestion') sim.tcpCong = a1;
        else if (a0 === 'default_qdisc') sim.qdisc = a1;
        else if (a0 === 'tcp_fastopen') sim.tfo = a1;
        else if (a0 === 'tcp_ecn') sim.ecn = a1;
        else if (a0 === 'tcp_mtu_probing') sim.mtuProbe = a1;
        else if (a0 === 'tcp_slow_start_after_idle') sim.ssai = a1;
        else if (a0 === 'tcp_tw_reuse') sim.twReuse = a1;
        return { ok: true, target: `net.${a0}`, applied: String(a1), code: 0, message: `Simulated net.${a0}=${a1}` };
      }
      case 'set-vm': {
        const n = Number(a1);
        if (a0 === 'swappiness') sim.swappiness = n;
        else if (a0 === 'page_cluster') sim.pageCluster = n;
        else if (a0 === 'dirty_background_ratio') sim.dirtyBg = n;
        else if (a0 === 'dirty_ratio') sim.dirtyRatio = n;
        else if (a0 === 'vfs_cache_pressure') sim.vfsPressure = n;
        return { ok: true, target: `vm.${a0}`, applied: String(a1), code: 0, message: `Simulated vm.${a0}=${a1}` };
      }
      case 'set-gov': {
        if (String(a0) === '0') sim.gov0 = a1;
        else if (String(a0) === '6') sim.gov6 = a1;
        return { ok: true, target: `cpufreq.gov.${a0}`, applied: a1, code: 0, message: `Simulated policy${a0} governor=${a1}` };
      }
      case 'set-io': {
        if (a0 === 'scheduler') sim.ioSched = a1;
        else if (a0 === 'read_ahead_kb') sim.ioReadAhead = Number(a1);
        return { ok: true, target: `io.${a0}`, applied: String(a1), code: 0, message: `Simulated mmcblk0 ${a0}=${a1}` };
      }
      case 'drop-caches':
        return { ok: true, target: 'vm.drop_caches', applied: 'freed_318MB', code: 0, message: 'Caches dropped (preview). Available RAM delta: +318 MB.' };
      case 'diag-report': {
        const s = buildSimStatus();
        return {
          ok: true,
          report: [
            '=== HeliosKernel Diagnostic Bundle (Preview) ===',
            `Kernel: ${s.device.kernel}`,
            `Model: ${s.device.model} (${s.device.device})`,
            `TCP/QDisc: ${s.network.tcp_congestion} / ${s.network.default_qdisc}`,
            `Thermal: ttj=${s.thermal.ttj_floor_mc} gpu=${s.thermal.gpu_ceiling_mc} cpu=${s.thermal.cpu_ceiling_mc || 'N/A'}`,
            '--- helioz_limits (runtime only; not boot-applied) ---',
            `ttj_mc=${s.helioz_limits.ttj_mc || 'N/A'} hold_budget=${s.helioz_limits.hold_budget || 'N/A'} freq_limits=${s.helioz_limits.freq_limits || 'N/A'}`,
            s.helioz_limits.status_raw || 'N/A',
            '--- helioz_cpu_oc/status ---',
            s.cpu_oc.status_raw,
            '--- mtk_gpufreq_mt6789/oc_status ---',
            s.gpu.oc_status_raw,
            '--- /proc/eem ---',
            s.eem.available ? `${s.eem.cur_volt_raw}\n${s.eem.offset_raw}\n${s.eem.clamp_raw}` : 'N/A (cpuhvfs.ko not loaded)'
          ].join('\n')
        };
      }
      case 'dmesg-filter':
        return {
          ok: true,
          log: [
            '[    4.182] helioz_cpu_oc: little (cpu 0-5) stock 2000000 kHz, big (cpu 6-7) stock 2200000 kHz',
            '[   12.044] gpufreq: volt_offset_steps=0 oc_khz=0 oc_uv=0, top row: 1100000 KHz, Vgpu: 85625',
            '[   14.891] [thermal_ttj] ttj_floor_mc=85000 (cpu=85000 gpu=85000 min=85000)',
            '[   15.020] GPU thermal gate bypass=1 (soc_max=48500 mC, ret=0, ceiling=85000 mC)',
            sim.eemLoaded ? '[   16.310] eem_offset bank=0 offset=0 ipi_ret=0' : '[   16.310] cpuhvfs: module not loaded (cpudvfs lite active)'
          ].join('\n')
        };
      case 'set-config': {
        const validationError = simConfigError(a0, a1);
        if (validationError) return { ok: false, target: `config.${a0}`, requested: String(a1), applied: '', code: 22, message: validationError };
        if (a0 === 'apply_safe_on_boot') sim.safeBoot = a1 === '1';
        else if (a0 === 'apply_oc_on_boot') {
          if (a1 === '1' && (sim.bootNotice || sim.bootGuard >= 2)) {
            return { ok: false, target: `config.${a0}`, applied: sim.ocBoot ? '1' : '0', code: 1, message: 'Boot guard is latched. Use Reset Boot Guard first; risky apply-on-boot stays OFF.' };
          }
          sim.ocBoot = a1 === '1';
        } else if (a0 === 'thermal_maintain_enabled') {
          sim.maintainEnabled = a1 === '1';
          sim.daemonLog.push(`[preview] Daemon ${sim.maintainEnabled ? 'started' : 'stopped'}`);
        } else if (a0 === 'thermal_maintain_interval') sim.maintainInterval = Number(a1);
        else if (a0 === 'thermal_safety_cutoff_mc') sim.safetyCutoffMc = Number(a1);
        return { ok: true, target: `config.${a0}`, applied: String(a1), code: 0, message: `Saved ${a0}=${a1}` };
      }
      case 'restore-vm':
        sim.swappiness = 100; sim.pageCluster = 0; sim.dirtyBg = 5; sim.dirtyRatio = 15;
        return { ok: true, message: 'Restored HeliosKernel 4GB VM defaults (100/0/5/15).' };
      case 'reset-boot-guard':
        sim.bootGuard = 0;
        sim.bootNotice = '';
        sim.ocBoot = false;
        return { ok: true, message: 'Boot guard reset; OC/voltage/EEM apply-on-boot is OFF. Review settings before re-enabling it.' };
      case 'disarm-boot':
        sim.safeBoot = false;
        sim.ocBoot = false;
        sim.maintainEnabled = false;
        sim.bootGuard = 0;
        sim.bootNotice = '';
        return { ok: true, message: 'Preview boot apply and thermal daemon disarmed; saved tuning values were preserved.' };
      case 'boot-apply':
        if (sim.ocBoot) {
          if (sim.bootNotice || sim.bootGuard >= 2) {
            sim.bootGuard = 2;
            sim.ocBoot = false;
            sim.bootNotice = 'Boot guard LATCHED. Risky apply-on-boot is OFF; reset the guard before deliberately re-enabling it.';
          } else {
            sim.bootGuard += 1;
          }
        }
        return { ok: true, message: sim.bootNotice || `Preview boot apply complete (guard ${sim.bootGuard}/2).` };
      case 'boot-mark-ok':
        if (sim.bootNotice) {
          sim.ocBoot = false;
          return { ok: true, message: 'Latched boot guard left intact; risky apply-on-boot remains OFF.' };
        }
        sim.bootGuard = 0;
        return { ok: true, message: 'Ordinary incomplete-boot count cleared after the stability window.' };
      case 'reset-stock':
        sim.littleKhz = 0; sim.bigKhz = 0; sim.littleUv = 0; sim.bigUv = 0; sim.cpuCheck = 'Y';
        sim.eemOffset = [0, 0, 0, 0]; sim.eemClamp = [0, 0, 0, 0];
        sim.gpuSteps = 0; sim.gpuOcKhz = 0; sim.gpuOcUv = 0;
        sim.ttjFloorMc = 0; sim.gpuCeilMc = 0; sim.cpuCeilMc = 0;
        sim.hlTtjMc = 0; sim.hlHoldBudget = 'Y'; sim.hlFreqLimits = 'Y';
        sim.maintainEnabled = false; sim.ocBoot = false;
        const memoryReset = simRestoreMemory('helios', 'optional');
        if (!memoryReset.ok) return { ok: false, target: 'reset_all_stock', requested: 'stock', applied: '', code: 1, message: 'Reset completed only partially; Memory could not be restored to Helios defaults Y/N/FF. Verify every live node.' };
        const memoryMissing = (sim.heliozMmLoaded && sim.hmSwapinLoaded ? 0 : 1) + (sim.heliozMmLoaded && sim.hmLowfileLoaded ? 0 : 1) + (sim.kswapdLoaded ? 0 : 1);
        const memoryAttempted = 3 - memoryMissing;
        let memoryResetMessage = 'CPU/GPU/EEM/module thermal nodes reset to 0; helioz_limits restored to 0/Y/Y. Memory runtime controls reset to Helios defaults Y/N/FF where available (not stock Android N/Y/3F).';
        if (memoryAttempted === 0) memoryResetMessage += ' No Memory interfaces were present; Memory restoration was skipped.';
        else if (memoryMissing > 0) memoryResetMessage += ` ${memoryMissing} unavailable Memory component(s) were skipped; verify memory-status.`;
        else memoryResetMessage += ' Readback verified for every available Memory component.';
        return { ok: true, target: 'reset_all_stock', requested: 'stock', applied: 'stock', code: 0, message: memoryResetMessage };
      case 'apply-tuning-preset': {
        const required = [
          'cpu_little_khz', 'cpu_big_khz', 'cpu_little_uv', 'cpu_big_uv',
          'eem_clamp_0', 'eem_clamp_1', 'eem_clamp_2', 'eem_clamp_3',
          'eem_offset_0', 'eem_offset_1', 'eem_offset_2', 'eem_offset_3',
          'gpu_volt_steps', 'gpu_oc_khz', 'gpu_oc_uv', 'ttj_floor_mc'
        ];
        if (args.length !== 16) return { ok: false, code: 22, message: 'Expected all 16 CPU/GPU/EEM/thermal tuning key=value pairs.' };
        const values = {};
        for (const pair of args) {
          const text = String(pair);
          const split = text.indexOf('=');
          if (split <= 0) return { ok: false, code: 22, message: `Invalid tuning pair: ${text}` };
          const key = text.slice(0, split);
          const raw = text.slice(split + 1);
          if (!required.includes(key)) return { ok: false, code: 22, message: `Unknown tuning key: ${key}` };
          if (Object.prototype.hasOwnProperty.call(values, key)) return { ok: false, code: 22, message: `Duplicate tuning key: ${key}` };
          if (!/^-?\d+$/.test(raw)) return { ok: false, code: 22, message: `Invalid integer for ${key}.` };
          const value = Number(raw);
          if (!Number.isSafeInteger(value)) return { ok: false, code: 22, message: `Value is too large for ${key}.` };
          let valid = false;
          switch (key) {
            case 'cpu_little_khz': valid = value === 0 || (value >= 2000000 && value <= 3500000); break;
            case 'cpu_big_khz': valid = value === 0 || (value >= 2200000 && value <= 3500000); break;
            case 'cpu_little_uv': valid = value === 0 || (value >= 812500 && value <= 1200000); break;
            case 'cpu_big_uv': valid = value === 0 || (value >= 762500 && value <= 1200000); break;
            case 'eem_offset_0': case 'eem_offset_1': case 'eem_offset_2': case 'eem_offset_3':
            case 'eem_clamp_0': case 'eem_clamp_1': case 'eem_clamp_2': case 'eem_clamp_3':
              valid = value >= -30 && value <= 70; break;
            case 'gpu_volt_steps': valid = value >= -20 && value <= 32; break;
            case 'gpu_oc_khz': valid = value === 0 || (value >= 1100000 && value <= 2000000); break;
            case 'gpu_oc_uv': valid = value === 0 || (value >= 550000 && value <= 1100000); break;
            case 'ttj_floor_mc': valid = value === 0 || (value >= 60000 && value <= 110000); break;
          }
          if (!valid) return { ok: false, code: 22, message: `Value out of range for ${key}: ${value}` };
          values[key] = value;
        }
        for (const key of required) {
          if (!Object.prototype.hasOwnProperty.call(values, key)) return { ok: false, code: 22, message: `Missing required tuning key: ${key}` };
        }
        const usesEem = required.filter((key) => key.startsWith('eem_')).some((key) => values[key] !== 0);
        if (usesEem && !sim.eemLoaded) {
          return { ok: false, code: 127, message: 'This preset uses EEM offsets or clamps, but cpuhvfs.ko is not loaded.' };
        }
        // Match the root writer's stock-clock transition, then commit the full recipe.
        sim.littleKhz = 0; sim.bigKhz = 0; sim.gpuOcKhz = 0;
        sim.littleKhz = values.cpu_little_khz;
        sim.bigKhz = values.cpu_big_khz;
        sim.littleUv = values.cpu_little_uv;
        sim.bigUv = values.cpu_big_uv;
        for (let bank = 0; bank < 4; bank++) {
          sim.eemOffset[bank] = values[`eem_offset_${bank}`];
          sim.eemClamp[bank] = values[`eem_clamp_${bank}`];
        }
        sim.gpuSteps = values.gpu_volt_steps;
        sim.gpuOcKhz = values.gpu_oc_khz;
        sim.gpuOcUv = values.gpu_oc_uv;
        sim.ttjFloorMc = values.ttj_floor_mc;
        sim.cpuLog.push('0 s ago: applied 16-value tuning preset (preview)');
        return { ok: true, target: 'preset.cpu_gpu', applied: '16_values', code: 0, message: 'Applied all 16 tuning values (preview). Clocks transitioned through stock; verify EEM/thermal readback and temperatures.' };
      }
      case 'apply-preset':
        if (a0 === 'stock') {
          sim.littleKhz = 0; sim.bigKhz = 0; sim.littleUv = 0; sim.bigUv = 0;
          sim.eemOffset = [0, 0, 0, 0]; sim.eemClamp = [0, 0, 0, 0];
          sim.gpuSteps = 0; sim.gpuOcKhz = 0; sim.gpuOcUv = 0;
          sim.ttjFloorMc = 0; sim.gpuCeilMc = 0; sim.cpuCeilMc = 0;
          sim.hlTtjMc = 0; sim.hlHoldBudget = 'Y'; sim.hlFreqLimits = 'Y';
          return { ok: true, message: 'Applied Stock preset, including helioz_limits 0/Y/Y.' };
        } else if (a0 === 'cool') {
          sim.ttjFloorMc = 75000; sim.gpuCeilMc = 75000; sim.tcpCong = 'bbr'; sim.qdisc = 'fq';
          return { ok: true, message: 'Applied Cool preset (75 °C, BBR/fq).' };
        } else if (a0 === 'helios') {
          sim.ttjFloorMc = 85000; sim.gpuCeilMc = 85000; sim.tcpCong = 'bbr'; sim.qdisc = 'fq';
          sim.swappiness = 100; sim.pageCluster = 0; sim.dirtyBg = 5; sim.dirtyRatio = 15;
          return { ok: true, message: 'Applied Helios preset (85 °C, BBR/fq, 4GB VM).' };
        } else if (a0 === 'perf') {
          sim.ttjFloorMc = 90000; sim.gpuCeilMc = 90000; sim.gov0 = 'performance'; sim.gov6 = 'performance'; sim.tcpCong = 'bbr';
          return { ok: true, message: 'Applied Bench preset (90 °C, performance gov, BBR).' };
        }
        return { ok: false, message: `Unknown preset: ${a0}` };
      case 'set-vm-all':
        sim.swappiness = Number(a0);
        sim.pageCluster = Number(a1);
        sim.dirtyBg = Number(a2);
        sim.dirtyRatio = Number(args[3]);
        sim.vfsPressure = Number(args[4]);
        return { ok: true, message: `Applied VM values (${a0}/${a1}/${a2}/${args[3]}, vfs=${args[4]}).` };
      case 'set-config-batch': {
        const pairs = args.map((kv) => {
          const text = String(kv);
          const i = text.indexOf('=');
          return i > 0 ? [text.slice(0, i), text.slice(i + 1)] : null;
        });
        if (pairs.some((pair) => !pair)) return { ok: false, code: 22, message: 'Expected key=value pairs.' };
        for (const [key, value] of pairs) {
          const validationError = simConfigError(key, value);
          if (validationError) return { ok: false, target: `config.${key}`, requested: value, applied: '', code: 22, message: validationError };
        }
        // Preflight the risky re-arm before changing any Preview flag.
        if (pairs.some(([key, value]) => key === 'apply_oc_on_boot' && value === '1' && (sim.bootNotice || sim.bootGuard >= 2))) {
          return { ok: false, code: 1, message: 'Boot guard is latched; import was not applied. Reset the guard first.' };
        }
        let cnt = 0;
        for (const [key, value] of pairs) {
          const result = simExec('set-config', [key, value]);
          if (!result.ok) return result;
          cnt++;
        }
        return { ok: true, message: `Saved ${cnt} setting(s).` };
      }
      case 'daemon-tick':
        sim.daemonLog.push(`[preview] Tick ok (ttj=${sim.ttjFloorMc}, gpu_ceil=${sim.gpuCeilMc})`);
        return { ok: true, message: 'Tick complete.' };
      case 'daemon-log':
        return { ok: true, log: sim.daemonLog.slice(-20).join('\n') };
      case 'export-config':
        return buildSimStatus().config;
      case 'bench':
        return {
          ok: true,
          report: [
            '=== Helios Latency Profile (Preview) ===',
            'dev_cache: 0 ms (rootmgr=Preview, model=SM-A075F)',
            'cpu_oc (status+log): 0 ms',
            'cpufreq (policies): 0 ms',
            'eem_fast (cached RAM): 0 ms',
            'gpu (full tables): 0 ms',
            'battery: 0 ms',
            'storage: 0 ms',
            'net+vm: 0 ms',
            'thermal_zones (12 zones): 0 ms',
            "eem_cur_volt: skipped (pass 'bench full' to probe MCUPM IPI)"
          ].join('\n')
        };
      default:
        return { ok: false, message: `Unknown preview command: ${cmd}` };
    }
  }

  let lastExecMs = 0;
  let lastExecInfo = { totalMs: 0, scriptMs: 0, cmdMs: 0, timings: null };

  function recordTiming(totalMs, parsed) {
    lastExecMs = Math.round(totalMs);
    const st = parsed && parsed.status ? parsed.status : parsed;
    const t = st && st.timings_ms ? st.timings_ms : null;
    lastExecInfo = {
      totalMs: lastExecMs,
      scriptMs: t && typeof t.total === 'number' ? t.total : 0,
      cmdMs: parsed && typeof parsed.cmd_ms === 'number' ? parsed.cmd_ms : 0,
      timings: t
    };
  }

  async function call(cmd, ...args) {
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    if (!hasKsu()) {
      const out = simExec(cmd, args);
      recordTiming(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0, out);
      return out;
    }
    const line = ['/system/bin/sh', shellQuote(HELIOS_CTL), shellQuote(cmd), ...args.map(shellQuote)].join(' ');
    // The upstream report walks procfs and reads logcat/dmesg; allow it a
    // longer explicit-generation window without weakening normal command timeouts.
    const res = await execRaw(line, cmd === 'memreport' ? 60000 : 12000);
    const elapsed = ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0;
    const text = (res.stdout || '').trim();
    try {
      const parsed = JSON.parse(text);
      recordTiming(elapsed, parsed);
      return parsed;
    } catch (_) {
      recordTiming(elapsed, null);
      return {
        ok: false,
        code: res.errno || 1,
        message: text || res.stderr || 'Failed to parse heliosctl JSON output'
      };
    }
  }

  async function callWithStatus(scope, cmd, ...args) {
    if (!hasKsu()) {
      const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const result = simExec(cmd, args);
      const status = buildSimStatus(scope || 'overview');
      recordTiming(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0, { result, cmd_ms: 0, status });
      return { result, status };
    }
    // Single root shell spawn for BOTH command execution and scoped status refresh
    const out = await call('run-refresh', scope || 'overview', cmd, ...args);
    if (out && out.result && out.status) {
      return out;
    }
    return { result: out, status: null };
  }

  function toast(msg) {
    if (hasKsu() && typeof global.ksu.toast === 'function') {
      try { global.ksu.toast(String(msg)); } catch (_) {}
    }
  }

  global.HeliosBridge = {
    isRootLive: hasKsu,
    call,
    callWithStatus,
    getLastExecMs: () => lastExecMs,
    getLastExecInfo: () => lastExecInfo,
    toast,
    setSimFlags(opts) {
      if (typeof opts.eemLoaded === 'boolean') sim.eemLoaded = opts.eemLoaded;
      if (typeof opts.cpuLimitLoaded === 'boolean') sim.cpuLimitLoaded = opts.cpuLimitLoaded;
      if (typeof opts.heliozLimitsLoaded === 'boolean') sim.heliozLimitsLoaded = opts.heliozLimitsLoaded;
      if (typeof opts.heliozHeatAvailable === 'boolean') sim.heliozHeatAvailable = opts.heliozHeatAvailable;
      if (typeof opts.heliozMmLoaded === 'boolean') sim.heliozMmLoaded = opts.heliozMmLoaded;
      if (typeof opts.swapinCmaLoaded === 'boolean') sim.hmSwapinLoaded = opts.swapinCmaLoaded;
      if (typeof opts.lowfileDumpLoaded === 'boolean') sim.hmLowfileLoaded = opts.lowfileDumpLoaded;
      if (typeof opts.swapinCmaWritable === 'boolean') sim.hmSwapinWritable = opts.swapinCmaWritable;
      if (typeof opts.lowfileDumpWritable === 'boolean') sim.hmLowfileWritable = opts.lowfileDumpWritable;
      if (typeof opts.kswapdLoaded === 'boolean') sim.kswapdLoaded = opts.kswapdLoaded;
      if (typeof opts.tasksetLoaded === 'boolean') sim.tasksetLoaded = opts.tasksetLoaded;
      if (typeof opts.memreportLoaded === 'boolean') sim.memreportLoaded = opts.memreportLoaded;
      if (Number.isSafeInteger(opts.heliozTtjMaxMc) && opts.heliozTtjMaxMc >= 60000 && opts.heliozTtjMaxMc <= 110000) sim.hlTtjMaxMc = opts.heliozTtjMaxMc;
    }
  };
})(window);
