/* Helios Kernel Extension — validated, portable CPU/GPU/EEM/thermal presets */
(function (root) {
  'use strict';

  const FORMAT = 'helios-tuning-preset';
  const COLLECTION_FORMAT = 'helios-tuning-preset-collection';
  const VERSION = 2;
  // Keep the original storage keys so v1 libraries remain available after upgrade.
  const STORAGE_KEY = 'helios_tuning_presets_v1';
  const ACTIVE_KEY = 'helios_last_tuning_preset_v1';
  const MAX_NAME = 48;
  const MAX_DESCRIPTION = 180;
  const EEM_BANK_NAMES = ['Little (A55)', 'Big (A76)', 'DET_B', 'DET_CCI'];

  const FIELDS = [
    { key: 'cpuLittleMHz', label: 'Little CPU top clock', unit: 'MHz', group: 'cpu', min: 0, nonzeroMin: 2000, max: 3500, step: 25, help: '0 = stock (2000 MHz); custom range 2000–3500 MHz.' },
    { key: 'cpuBigMHz', label: 'Big CPU top clock', unit: 'MHz', group: 'cpu', min: 0, nonzeroMin: 2200, max: 3500, step: 25, help: '0 = stock (2200 MHz); custom range 2200–3500 MHz.' },
    { key: 'cpuLittleMv', label: 'Little row-0 voltage floor', unit: 'mV', group: 'cpu', min: 0, nonzeroMin: 812.5, max: 1200, step: 6.25, help: '0 = automatic. Nonzero values raise row 0 only; use EEM to undervolt.' },
    { key: 'cpuBigMv', label: 'Big row-0 voltage floor', unit: 'mV', group: 'cpu', min: 0, nonzeroMin: 762.5, max: 1200, step: 6.25, help: '0 = automatic. Nonzero values raise row 0 only; use EEM to undervolt.' },
    { key: 'gpuOffsetSteps', label: 'GPU global voltage offset', unit: 'steps', group: 'gpu', min: -20, max: 32, step: 1, integer: true, help: 'Negative = undervolt. Each step is 6.25 mV across all GPU rows.' },
    { key: 'gpuMHz', label: 'GPU top clock', unit: 'MHz', group: 'gpu', min: 0, nonzeroMin: 1100, max: 2000, step: 5, help: '0 = stock (1100 MHz); custom range 1100–2000 MHz.' },
    { key: 'gpuMv', label: 'GPU top-row voltage', unit: 'mV', group: 'gpu', min: 0, nonzeroMin: 550, max: 1100, step: 6.25, help: '0 = row default. The kernel can enforce a higher row-specific minimum.' }
  ];

  for (let bank = 0; bank < 4; bank++) {
    FIELDS.push({
      key: `eemOffset${bank}`, label: `Bank ${bank} · ${EEM_BANK_NAMES[bank]} offset`,
      unit: 'steps', group: 'eem', bank, kind: 'offset', min: -30, max: 70, step: 1, integer: true,
      help: 'Negative = undervolt; positive = raise voltage. 6.25 mV/step; requires cpuhvfs.ko.'
    });
  }
  for (let bank = 0; bank < 4; bank++) {
    FIELDS.push({
      key: `eemClamp${bank}`, label: `Bank ${bank} · ${EEM_BANK_NAMES[bank]} clamp`,
      unit: 'steps', group: 'eem', bank, kind: 'clamp', min: -30, max: 70, step: 1, integer: true,
      help: 'Limits firmware voltage adjustment for this bank. 6.25 mV/step; requires cpuhvfs.ko.'
    });
  }
  FIELDS.push({
    key: 'ttjFloorC', label: 'TTJ thermal floor', unit: '°C', group: 'thermal',
    min: 0, nonzeroMin: 60, max: 110, step: 1, integer: true,
    help: '0 = stock behavior; otherwise 60–110 °C. Verify CPU/GPU temperatures after applying.'
  });

  const FIELD_MAP = {};
  FIELDS.forEach((field) => { FIELD_MAP[field.key] = field; });
  const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

  function makeId() {
    return 'preset-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
  }

  function stockValues() {
    const values = {};
    FIELDS.forEach((field) => { values[field.key] = 0; });
    return values;
  }

  function copyValues(values) {
    const out = {};
    FIELDS.forEach((field) => { out[field.key] = Number(values[field.key]) || 0; });
    return out;
  }

  function validateValues(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { ok: false, message: 'Preset values must be a JSON object.' };
    }
    const unknown = Object.keys(input).filter((key) => !FIELD_MAP[key]);
    if (unknown.length) return { ok: false, message: `Unknown preset value: ${unknown[0]}` };

    const values = {};
    for (const field of FIELDS) {
      if (!hasOwn(input, field.key)) return { ok: false, message: `Missing preset value: ${field.key}` };
      const raw = input[field.key];
      if (raw === '' || raw == null || (typeof raw === 'string' && !raw.trim()) || (typeof raw !== 'number' && typeof raw !== 'string')) {
        return { ok: false, message: `${field.label} must be a number.` };
      }
      const value = Number(raw);
      if (!Number.isFinite(value)) return { ok: false, message: `${field.label} must be a finite number.` };
      if (field.integer && !Number.isInteger(value)) return { ok: false, message: `${field.label} must be a whole number.` };
      if (value < field.min || value > field.max) {
        return { ok: false, message: `${field.label} must be within ${field.min}..${field.max} ${field.unit}.` };
      }
      if (field.nonzeroMin != null && value !== 0 && value < field.nonzeroMin) {
        return { ok: false, message: `${field.label} must be 0 or at least ${field.nonzeroMin} ${field.unit}.` };
      }
      values[field.key] = value;
    }
    return { ok: true, values };
  }

  function sourceValues(raw) {
    if (raw && raw.preset && typeof raw.preset === 'object') return raw.preset.values;
    return raw ? raw.values : null;
  }

  function detectVersion(raw, options) {
    const opts = options || {};
    if (opts.version != null) return Number(opts.version);
    if (raw && raw.version != null) return Number(raw.version);
    const values = sourceValues(raw);
    if (values && (hasOwn(values, 'cpuLittleEem') || hasOwn(values, 'cpuBigEem'))) return 1;
    return VERSION;
  }

  function migrateValues(input, version) {
    if (version >= 2 || !input || typeof input !== 'object' || Array.isArray(input)) return input;
    const values = Object.assign({}, input);
    if (hasOwn(values, 'cpuLittleEem')) {
      if (!hasOwn(values, 'eemOffset0')) values.eemOffset0 = values.cpuLittleEem;
      delete values.cpuLittleEem;
    }
    if (hasOwn(values, 'cpuBigEem')) {
      if (!hasOwn(values, 'eemOffset1')) values.eemOffset1 = values.cpuBigEem;
      delete values.cpuBigEem;
    }
    // Only newly introduced controls may be defaulted. Missing original v1
    // values must still fail validation instead of silently becoming stock.
    const originalV1Keys = new Set([
      'cpuLittleMHz', 'cpuBigMHz', 'cpuLittleMv', 'cpuBigMv',
      'eemOffset0', 'eemOffset1', 'gpuOffsetSteps', 'gpuMHz', 'gpuMv'
    ]);
    FIELDS.forEach((field) => {
      if (!originalV1Keys.has(field.key) && !hasOwn(values, field.key)) values[field.key] = 0;
    });
    return values;
  }

  function normalizePreset(raw, options) {
    const opts = options || {};
    const source = raw && raw.preset && typeof raw.preset === 'object' ? raw.preset : raw;
    if (!source || typeof source !== 'object' || Array.isArray(source)) {
      return { ok: false, message: 'Preset must be a JSON object.' };
    }
    if (raw && raw.format && raw.format !== FORMAT) {
      return { ok: false, message: `Unsupported preset format: ${raw.format}` };
    }
    const version = detectVersion(raw, opts);
    if (!Number.isInteger(version) || version < 1) return { ok: false, message: 'Invalid preset schema version.' };
    if (version > VERSION) return { ok: false, message: `Preset version ${version} is newer than this app supports.` };
    const name = String(source.name == null ? '' : source.name).trim();
    const description = String(source.description == null ? '' : source.description).trim();
    if (!name) return { ok: false, message: 'Preset name is required.' };
    if (name.length > MAX_NAME) return { ok: false, message: `Preset name must be ${MAX_NAME} characters or fewer.` };
    if (description.length > MAX_DESCRIPTION) return { ok: false, message: `Description must be ${MAX_DESCRIPTION} characters or fewer.` };
    const checked = validateValues(migrateValues(source.values, version));
    if (!checked.ok) return checked;
    const sourceId = typeof source.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(source.id) ? source.id : makeId();
    const preset = {
      id: opts.id || sourceId,
      name,
      description,
      builtIn: !!opts.builtIn,
      values: checked.values
    };
    // Keep the review marker when an already-migrated library is reloaded or
    // exported. Saving an edited recipe omits it because review is complete.
    if (version < 2 || source.migratedFromVersion === 1) preset.migratedFromVersion = 1;
    return { ok: true, migrated: version < 2, preset };
  }

  function defineBuiltIn(raw, id) {
    const result = normalizePreset(raw, { id, builtIn: true, version: VERSION });
    if (!result.ok) throw new Error(result.message);
    return result.preset;
  }

  function starterValues(overrides) {
    // New controls stay at stock/automatic so the original starter behavior is preserved.
    return Object.assign(stockValues(), overrides);
  }

  const BUILT_IN_PRESETS = [
    defineBuiltIn({
      name: 'Preset A',
      description: 'CPU OC + GPU UV: +100 MHz per CPU cluster and −12.5 mV GPU offset. EEM banks and TTJ floor stay stock.',
      values: starterValues({ cpuLittleMHz: 2100, cpuBigMHz: 2300, gpuOffsetSteps: -2 })
    }, 'starter-a'),
    defineBuiltIn({
      name: 'Preset B',
      description: 'GPU OC + CPU UV: GPU 1200 MHz at 900 mV and −12.5 mV EEM offset on banks 0/1. Other banks and TTJ floor stay stock.',
      values: starterValues({ eemOffset0: -2, eemOffset1: -2, gpuMHz: 1200, gpuMv: 900 })
    }, 'starter-b')
  ];

  function numberOrZero(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  }

  function mvFromUv(value) {
    return Math.round((numberOrZero(value) / 1000) * 100) / 100;
  }

  function eemFromStatus(status, bank, kind) {
    const saved = status && status.config && status.config.saved ? status.config.saved : {};
    const savedValue = saved[`eem_${kind}_${bank}`];
    if (savedValue !== '' && savedValue != null && Number.isFinite(Number(savedValue))) return Number(savedValue);
    const rawKey = kind === 'clamp' ? 'clamp_raw' : 'offset_raw';
    const requestKey = kind === 'clamp' ? 'req_clamp' : 'req_offset';
    const raw = status && status.eem && status.eem[rawKey] ? String(status.eem[rawKey]) : '';
    const match = raw.match(new RegExp('^bank ' + bank + ':\\s*' + requestKey + '=(-?\\d+)', 'm'));
    return match ? Number(match[1]) : 0;
  }

  function thermalFloorFromStatus(status) {
    const source = status || {};
    const saved = source.config && source.config.saved ? source.config.saved : {};
    let mc = source.thermal ? source.thermal.ttj_floor_mc : null;
    if ((mc == null || mc === '') && saved) mc = saved.ttj_floor_mc;
    return Math.round(numberOrZero(mc) / 1000);
  }

  function fromStatus(status) {
    const source = status || {};
    const cpu = source.cpu_oc || {};
    const gpu = source.gpu || {};
    const values = stockValues();
    Object.assign(values, {
      cpuLittleMHz: Math.round(numberOrZero(cpu.little_khz) / 1000),
      cpuBigMHz: Math.round(numberOrZero(cpu.big_khz) / 1000),
      cpuLittleMv: mvFromUv(cpu.little_uv),
      cpuBigMv: mvFromUv(cpu.big_uv),
      gpuOffsetSteps: numberOrZero(gpu.volt_offset_steps),
      gpuMHz: Math.round(numberOrZero(gpu.oc_khz) / 1000),
      gpuMv: mvFromUv(gpu.oc_uv),
      ttjFloorC: thermalFloorFromStatus(source)
    });
    for (let bank = 0; bank < 4; bank++) {
      values[`eemOffset${bank}`] = eemFromStatus(source, bank, 'offset');
      values[`eemClamp${bank}`] = eemFromStatus(source, bank, 'clamp');
    }
    return values;
  }

  function toCommandArgs(preset) {
    const checked = validateValues(preset && preset.values);
    if (!checked.ok) throw new Error(checked.message);
    const v = checked.values;
    const args = [
      `cpu_little_khz=${Math.round(v.cpuLittleMHz * 1000)}`,
      `cpu_big_khz=${Math.round(v.cpuBigMHz * 1000)}`,
      `cpu_little_uv=${Math.round(v.cpuLittleMv * 1000)}`,
      `cpu_big_uv=${Math.round(v.cpuBigMv * 1000)}`
    ];
    // Clamps are written before offsets, matching the boot-apply safety order.
    for (let bank = 0; bank < 4; bank++) args.push(`eem_clamp_${bank}=${v[`eemClamp${bank}`]}`);
    for (let bank = 0; bank < 4; bank++) args.push(`eem_offset_${bank}=${v[`eemOffset${bank}`]}`);
    args.push(
      `gpu_volt_steps=${v.gpuOffsetSteps}`,
      `gpu_oc_khz=${Math.round(v.gpuMHz * 1000)}`,
      `gpu_oc_uv=${Math.round(v.gpuMv * 1000)}`,
      `ttj_floor_mc=${Math.round(v.ttjFloorC * 1000)}`
    );
    return args;
  }

  function portablePreset(preset) {
    const result = normalizePreset(preset, { id: preset && preset.id, builtIn: false });
    if (!result.ok) throw new Error(result.message);
    const portable = { id: result.preset.id, name: result.preset.name, description: result.preset.description, values: result.preset.values };
    if (result.preset.migratedFromVersion) portable.migratedFromVersion = result.preset.migratedFromVersion;
    return portable;
  }

  function exportPayload(input) {
    const many = Array.isArray(input);
    const presets = many ? input : [input];
    if (!presets.length || presets.some((preset) => !preset)) throw new Error('No valid preset was supplied for export.');
    const portable = presets.map(portablePreset);
    return many ? { format: COLLECTION_FORMAT, version: VERSION, presets: portable } : { format: FORMAT, version: VERSION, preset: portable[0] };
  }

  function parseImport(text) {
    if (typeof text !== 'string' || !text.trim()) throw new Error('Paste preset JSON or choose a .json file first.');
    if (text.length > 262144) throw new Error('Preset import is too large (256 KB maximum).');
    let data;
    try { data = JSON.parse(text); } catch (error) { throw new Error(`Invalid JSON: ${error.message}`); }
    const importVersion = data && !Array.isArray(data) && data.version != null ? Number(data.version) : null;
    if (importVersion != null && (!Number.isInteger(importVersion) || importVersion < 1)) throw new Error('Invalid preset schema version.');
    if (importVersion != null && importVersion > VERSION) throw new Error(`Preset version ${importVersion} is newer than this app supports.`);
    let rawPresets;
    if (Array.isArray(data)) rawPresets = data;
    else if (data && data.format === COLLECTION_FORMAT) rawPresets = data.presets;
    else if (data && Array.isArray(data.presets)) rawPresets = data.presets;
    else rawPresets = [data];
    if (!Array.isArray(rawPresets) || !rawPresets.length) throw new Error('No presets found in this JSON file.');
    if (rawPresets.length > 50) throw new Error('Import at most 50 presets at once.');
    return rawPresets.map((raw) => {
      const result = normalizePreset(raw, { id: makeId(), builtIn: false, version: importVersion == null ? undefined : importVersion });
      if (!result.ok) throw new Error(result.message);
      result.preset.builtIn = false;
      if (result.migrated) result.preset.migratedFromVersion = 1;
      return result.preset;
    });
  }

  const api = {
    FORMAT, COLLECTION_FORMAT, VERSION, STORAGE_KEY, ACTIVE_KEY,
    MAX_NAME, MAX_DESCRIPTION, EEM_BANK_NAMES, FIELDS, FIELD_MAP, BUILT_IN_PRESETS,
    makeId, stockValues, copyValues, validateValues, normalizePreset,
    fromStatus, toCommandArgs, exportPayload, parseImport
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HeliosPresets = api;
})(typeof window !== 'undefined' ? window : globalThis);
