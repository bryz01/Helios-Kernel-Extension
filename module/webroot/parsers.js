/* Helios Kernel Extension — kernel sysfs/procfs telemetry parsers (shared with unit tests) */
(function (root) {
  'use strict';

  function parseCpuOcStatus(raw) {
    const clusters = {};
    if (!raw) return clusters;
    let cur = null;
    for (const line of String(raw).split('\n')) {
      const mHead = line.match(/^(little|big)\s+\(([^)]+)\):\s*(.*)$/);
      if (mHead) {
        cur = {
          name: mHead[1],
          cpus: mHead[2],
          stockKhz: mHead[1] === 'little' ? 2000000 : 2200000,
          maxKhz: 3500000,
          stockUv: mHead[1] === 'little' ? 812500 : 762500,
          maxUv: 1200000,
          setKhz: null,
          setUv: 0,
          csramMhz: null,
          csramUv: null,
          row: null,
          measuredKhz: null,
          pllKhz: null,
          railName: null,
          railUv: null,
          topLoadKhz: null,
          topLoadSetKhz: null,
          topLoadAge: null,
          pausedMsg: '',
          limitNote: '',
          cpufreqCur: null,
          cpufreqMin: null,
          cpufreqMax: null,
          scalingMax: null,
          allMax: null,
          lastErr: 0,
          freqRewrites: 0,
          voltRewrites: 0,
          notTaken: '',
          thermLine: '',
          whoLines: [],
          table: [],
          note: mHead[3]
        };
        const sm = mHead[3].match(/stock (\d+) kHz, up to (\d+) kHz/);
        if (sm) {
          cur.stockKhz = Number(sm[1]);
          cur.maxKhz = Number(sm[2]);
        }
        clusters[cur.name] = cur;
        continue;
      }
      if (!cur) continue;
      const t = line.trim();
      let m;
      if ((m = t.match(/^voltage: (\d+) uV at boot, up to (\d+) uV accepted/))) {
        cur.stockUv = Number(m[1]);
        cur.maxUv = Number(m[2]);
      } else if ((m = t.match(/^top row set to: (\d+) kHz, (?:at least (\d+) uV|voltage left)/))) {
        cur.setKhz = Number(m[1]);
        cur.setUv = m[2] ? Number(m[2]) : 0;
      } else if ((m = t.match(/^stock row for now, (.*)$/))) {
        cur.pausedMsg = m[1];
      } else if ((m = t.match(/^csram row 0: (\d+) MHz, (\d+) uV/))) {
        cur.csramMhz = Number(m[1]);
        cur.csramUv = Number(m[2]);
      } else if ((m = t.match(/^now: row (\d+) asked for(?:, cores measured at about (\d+) kHz)?(?:, pll (\d+) kHz)?(?:[^,]*,\s*(vproc\d+)\s+(\d+) uV)?/))) {
        cur.row = Number(m[1]);
        if (m[2]) cur.measuredKhz = Number(m[2]);
        if (m[3]) cur.pllKhz = Number(m[3]);
        if (m[4]) {
          cur.railName = m[4];
          cur.railUv = Number(m[5]);
        }
      } else if ((m = t.match(/^top row under load: about (\d+) kHz with (\d+) kHz set, (\d+) s ago/))) {
        cur.topLoadKhz = Number(m[1]);
        cur.topLoadSetKhz = Number(m[2]);
        cur.topLoadAge = Number(m[3]);
      } else if ((m = t.match(/^firmware heat control: (.*)$/))) {
        cur.thermLine = m[1];
      } else if ((m = t.match(/^cpufreq: (\d+) kHz, limits (\d+) - (\d+) kHz/))) {
        cur.cpufreqCur = Number(m[1]);
        cur.cpufreqMin = Number(m[2]);
        cur.cpufreqMax = Number(m[3]);
      } else if ((m = t.match(/^highest frequency allowed: scaling_max_freq says (-?\d+) kHz, all requests together (-?\d+) kHz/))) {
        cur.scalingMax = Number(m[1]);
        cur.allMax = Number(m[2]);
      } else if ((m = t.match(/^note: a limit of .*$/))) {
        cur.limitNote = t;
      } else if ((m = t.match(/^\d+ kHz at most was asked for/))) {
        cur.whoLines.push(t);
      } else if ((m = t.match(/^last request: (-?\d+); firmware values replaced: frequency (\d+) times, voltage (\d+) times/))) {
        cur.lastErr = Number(m[1]);
        cur.freqRewrites = Number(m[2]);
        cur.voltRewrites = Number(m[3]);
      } else if ((m = t.match(/^not taken: (.*)$/))) {
        cur.notTaken = m[1];
      } else if ((m = t.match(/^table kHz\/uV:\s*(.*)$/))) {
        cur.table = m[1].trim().split(/\s+/).map((pair) => {
          const [f, u] = pair.split('/');
          return { khz: Number(f), uv: Number(u) };
        }).filter((r) => r.khz > 0);
      }
    }
    return clusters;
  }

  function parseEem(eemObj) {
    const offsets = {};
    const clamps = {};
    const tables = {};
    let ipiRet = null;
    if (eemObj && eemObj.offset_raw) {
      for (const line of String(eemObj.offset_raw).split('\n')) {
        const m = line.match(/^bank (\d+):\s*req_offset=(-?\d+)\s+hw_offset=(-?\d+)\s+ipi_ret=(\d+)/);
        if (m) offsets[Number(m[1])] = { req: Number(m[2]), hw: Number(m[3]), ipi: Number(m[4]) };
      }
    }
    if (eemObj && eemObj.clamp_raw) {
      for (const line of String(eemObj.clamp_raw).split('\n')) {
        const m = line.match(/^bank (\d+):\s*req_clamp=(-?\d+)\s+hw_clamp=(-?\d+)\s+ipi_ret=(\d+)/);
        if (m) clamps[Number(m[1])] = { req: Number(m[2]), hw: Number(m[3]), ipi: Number(m[4]) };
      }
    }
    if (eemObj && eemObj.cur_volt_raw) {
      let bank = null;
      for (const line of String(eemObj.cur_volt_raw).split('\n')) {
        let m;
        if ((m = line.match(/^id:(\d+),\s*DVFS_TABLE/))) {
          bank = Number(m[1]);
          tables[bank] = [];
        } else if ((m = line.match(/^\[(\d+)\],freq\s*=\s*\[(\d+)\],\s*eem\s*=\s*\[([0-9a-fA-F]+)\],\s*pmic\s*=\s*\[([0-9a-fA-F]+)\]/))) {
          if (bank !== null) {
            tables[bank].push({ idx: Number(m[1]), freqMhz: Number(m[2]), eemHex: m[3], pmicHex: m[4] });
          }
        } else if ((m = line.match(/^ipi_ret:(-?\d+)/))) {
          ipiRet = Number(m[1]);
        }
      }
    }
    const bankIds = Array.from(
      new Set([...Object.keys(offsets), ...Object.keys(clamps), ...Object.keys(tables)].map(Number))
    ).sort((a, b) => a - b);
    return { offsets, clamps, tables, ipiRet, bankIds };
  }

  function parseGpuStatus(gpuObj) {
    const out = {
      topKhz: 1100000, topMv: '', baseKhz: 1100000, baseMv: '',
      minKhz: 1100000, maxKhz: 2000000, minUv: 856250, maxUv: 1100000,
      nowRow: null, nowKhz: null, nowMv: '', powerState: 'off',
      ceilingRow: 0, limiterName: 'no limit',
      onMs: 0, topMs: 0, topCount: 0, refusedMsg: '',
      fmeterFreq: null, con1Freq: null, reguVolt: null, reguVsram: null,
      avs: '--', aging: '--', gpm: '--', oppNum: '--', oppRows: [], limitRows: []
    };
    if (!gpuObj) return out;
    for (const line of String(gpuObj.oc_status_raw || '').split('\n')) {
      let m;
      if ((m = line.match(/^top row: (\d+) kHz, ([\d.]+) mV \(without oc_khz and oc_uv: (\d+) kHz, ([\d.]+) mV\)/))) {
        out.topKhz = Number(m[1]); out.topMv = m[2]; out.baseKhz = Number(m[3]); out.baseMv = m[4];
      } else if ((m = line.match(/^accepted: oc_khz (\d+) to (\d+), oc_uv (\d+) to (\d+)/))) {
        out.minKhz = Number(m[1]); out.maxKhz = Number(m[2]); out.minUv = Number(m[3]); out.maxUv = Number(m[4]);
      } else if ((m = line.match(/^now: row (-?\d+), (\d+) kHz, ([\d.]+) mV, GPU (on|off)/))) {
        out.nowRow = Number(m[1]); out.nowKhz = Number(m[2]); out.nowMv = m[3]; out.powerState = m[4];
      } else if ((m = line.match(/^highest row allowed: (-?\d+) \(([^)]+)\)/))) {
        out.ceilingRow = Number(m[1]); out.limiterName = m[2];
      } else if ((m = line.match(/^since the last change: GPU on (\d+) ms, on the top row (\d+) ms, went there (\d+) times/))) {
        out.onMs = Number(m[1]); out.topMs = Number(m[2]); out.topCount = Number(m[3]);
      } else if ((m = line.match(/^the PLL did not take.*$/i))) {
        out.refusedMsg = line.trim();
      }
    }
    for (const line of String(gpuObj.gpufreq_status_raw || '').split('\n')) {
      let m;
      if ((m = line.match(/FmeterFreq:\s*(\d+),\s*Con1Freq:\s*(\d+),\s*ReguVolt:\s*(\d+),\s*ReguVsram:\s*(\d+)/))) {
        out.fmeterFreq = Number(m[1]);
        out.con1Freq = Number(m[2]);
        out.reguVolt = (Number(m[3]) / 100).toFixed(2);
        out.reguVsram = (Number(m[4]) / 100).toFixed(2);
      } else if ((m = line.match(/WorkingOPPNum:\s*(\d+)/))) {
        out.oppNum = m[1];
      } else if ((m = line.match(/Aging:\s*(\w+),\s*AVS:\s*(\w+).*GPM1\.0:\s*(\w+)/))) {
        out.aging = m[1]; out.avs = m[2]; out.gpm = m[3];
      }
    }
    for (const line of String(gpuObj.opp_table_raw || '').split('\n')) {
      const m = line.match(/^\[\s*(\d+)\]\s*freq:\s*(\d+),\s*volt:\s*(\d+),\s*vsram:\s*(\d+),\s*posdiv:\s*(\d+),\s*vaging:\s*(-?\d+),\s*power:\s*(\d+)/);
      if (m) out.oppRows.push({
        idx: Number(m[1]), freq: Number(m[2]), volt: Number(m[3]),
        vsram: Number(m[4]), posdiv: Number(m[5]), vaging: Number(m[6]), power: Number(m[7])
      });
    }
    for (const line of String(gpuObj.limit_table_raw || '').split('\n')) {
      const m = line.trim().match(/^(\d+)\s+(\S+)\s+(\d+)\s+(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)$/);
      if (m) out.limitRows.push({
        id: Number(m[1]), name: m[2], prio: Number(m[3]),
        ceiling: Number(m[4]), floor: Number(m[5]), cEn: Number(m[6]), fEn: Number(m[7])
      });
    }
    return out;
  }

  const api = { parseCpuOcStatus, parseEem, parseGpuStatus };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HeliosParsers = api;
})(typeof window !== 'undefined' ? window : globalThis);
