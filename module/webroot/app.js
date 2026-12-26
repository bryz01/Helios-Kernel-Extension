/* Helios Kernel Extension — WebUI Controller */
(function () {
  'use strict';

  const bridge = window.HeliosBridge;
  const P = window.HeliosParsers;
  const PS = window.HeliosPresets;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const BANK_NAMES = {
    0: 'Bank 0 · Little (A55)',
    1: 'Bank 1 · Big (A76)',
    2: 'Bank 2 · DET_B',
    3: 'Bank 3 · CCI'
  };
  const TCP_META = {
    bbr: 'Bottleneck BW & RTT · Helios default',
    cubic: 'Classic loss-based TCP',
    reno: 'Legacy AIMD fallback',
    westwood: 'Lossy wireless links',
    htcp: 'High-speed long-RTT',
    vegas: 'Delay-based control'
  };
  const IO_META = {
    'none': 'Direct pass-through (lowest CPU)',
    'mq-deadline': 'Latency-balanced multi-queue',
    'bfq': 'Budget Fair Queue (interactive)',
    'kyber': 'Latency-target NVMe/flash'
  };
  const VISUAL_DEFAULTS = {
    liveBlur: false,
    bgBlur: 18,
    heroBlur: 4,
    cardBlur: 16,
    dim: 52,
    particles: false,
    tilt: false,
    backdrop: false
  };
  const TAB_TITLES = {
    overview: ['Overview', 'SM-A075F · MT6789 · HeliosKernel'],
    cpu: ['CPU OC & Voltage', 'helioz_cpu_oc · live freqs & governors'],
    eem: ['EEM Steps & Curves', 'cpuhvfs.ko · 6.25 mV/step · banks 0..3'],
    gpu: ['GPU Voltage & OC', 'mtk_gpufreq_mt6789 · Mali-G57'],
    presets: ['CPU, GPU, EEM & Thermal Presets', 'All EEM banks · TTJ floor · import & export'],
    thermal: ['Thermal Control', 'ttj_floor_mc, ceilings & maintain daemon'],
    memory: ['Memory & Reclaim', 'helioz_mm · kswapd affinity · read-only memreport'],
    network: ['Network, I/O & VM', 'TCP, qdisc, block scheduler & RAM'],
    settings: ['Settings', 'Appearance, boot guard & diagnostics']
  };

  let state = {
    status: null,
    tab: 'overview',
    selectedBank: 0,
    tempHistory: [],
    pollMs: 5000,
    pollTimer: null,
    refreshInFlight: false,
    cmdInFlight: false,
    lastUserActionTs: 0,
    lastScopeFetched: {},
    gpuOppOpen: false,
    gpuLimOpen: false,
    dirtySliders: new Set(),
    visual: Object.assign({}, VISUAL_DEFAULTS),
    customPresets: [],
    selectedPresetId: 'starter-a',
    activePresetId: null,
    presetView: 'library',
    editingPresetId: null,
    presetConfirmation: null,
    presetTransferMode: 'export'
  };

  /* ---------------- Optional Appearance & Live Blur ---------------- */
  function loadVisual() {
    try {
      state.visual = Object.assign({}, VISUAL_DEFAULTS, JSON.parse(localStorage.getItem('helios_visual_v4') || '{}'));
    } catch (_) {
      state.visual = Object.assign({}, VISUAL_DEFAULTS);
    }
    applyVisual();
  }

  function saveVisual() {
    try { localStorage.setItem('helios_visual_v4', JSON.stringify(state.visual)); } catch (_) {}
    applyVisual();
  }

  function applyVisual() {
    const r = document.documentElement.style;
    const liveBlur = state.visual.liveBlur !== false;
    const bgBlur = liveBlur ? Number(state.visual.bgBlur) || 0 : 0;
    const heroBlur = liveBlur ? Number(state.visual.heroBlur) || 0 : 0;
    const cardBlur = liveBlur ? Number(state.visual.cardBlur) || 0 : 0;
    r.setProperty('--bg-blur', `${bgBlur}px`);
    r.setProperty('--hero-blur', `${heroBlur}px`);
    r.setProperty('--hero-scale', (1.04 + heroBlur * 0.006).toFixed(3));
    r.setProperty('--card-blur', `${cardBlur}px`);
    r.setProperty('--chrome-blur', `${cardBlur}px`);
    r.setProperty('--bg-brightness', (state.visual.dim / 100).toFixed(2));
    document.documentElement.dataset.cardBlur = cardBlur > 0 ? 'on' : 'off';
    document.documentElement.dataset.liveBlur = liveBlur ? 'on' : 'off';
    const amb = $('ambientBg');
    if (amb) amb.classList.toggle('disabled', !state.visual.backdrop);
    const canvas = $('heroFxCanvas');
    if (canvas) canvas.style.opacity = state.visual.particles ? '1' : '0';

    if ($('fxBgBlurSlider')) { $('fxBgBlurSlider').value = state.visual.bgBlur; $('fxBgBlurVal').textContent = `${state.visual.bgBlur} px`; }
    if ($('fxHeroBlurSlider')) { $('fxHeroBlurSlider').value = state.visual.heroBlur; $('fxHeroBlurVal').textContent = `${state.visual.heroBlur} px`; }
    if ($('fxCardBlurSlider')) { $('fxCardBlurSlider').value = state.visual.cardBlur; $('fxCardBlurVal').textContent = `${state.visual.cardBlur} px`; }
    if ($('fxDimSlider')) { $('fxDimSlider').value = state.visual.dim; $('fxDimVal').textContent = `${state.visual.dim}%`; }
    if ($('fxLiveBlurToggle')) $('fxLiveBlurToggle').checked = liveBlur;
    if ($('fxParticlesToggle')) $('fxParticlesToggle').checked = !!state.visual.particles;
    if ($('fxTiltToggle')) $('fxTiltToggle').checked = !!state.visual.tilt;
    if ($('fxBackdropToggle')) $('fxBackdropToggle').checked = !!state.visual.backdrop;

    if (!state.visual.tilt) {
      const hero = $('heroBanner');
      if (hero) {
        hero.style.transform = '';
        hero.style.setProperty('--hpx', '0px');
        hero.style.setProperty('--hpy', '0px');
      }
    }
  }

  /* ---------------- Hero Rain & Ember Canvas Engine ---------------- */
  function initHeroFX() {
    const canvas = $('heroFxCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let W = 1, H = 1, lastTs = 0;
    const embers = [];
    const rain = [];

    function makeSprite(hue) {
      const c = document.createElement('canvas');
      c.width = c.height = 32;
      const gctx = c.getContext('2d');
      const g = gctx.createRadialGradient(16, 16, 0, 16, 16, 16);
      g.addColorStop(0, `hsla(${hue},96%,74%,1)`);
      g.addColorStop(0.4, `hsla(${hue},92%,54%,0.42)`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      gctx.fillStyle = g;
      gctx.fillRect(0, 0, 32, 32);
      return c;
    }
    const spriteCrimson = makeSprite(350);
    const spriteAmber = makeSprite(32);

    function resize() {
      const rect = canvas.parentElement.getBoundingClientRect();
      W = Math.max(1, Math.floor(rect.width));
      H = Math.max(1, Math.floor(rect.height));
      canvas.width = W;
      canvas.height = H;
    }

    function seed() {
      embers.length = 0;
      rain.length = 0;
      for (let i = 0; i < 22; i++) {
        embers.push({
          x: Math.random() * W,
          y: Math.random() * H,
          vx: (Math.random() - 0.3) * 0.65,
          vy: -(0.5 + Math.random() * 1.25),
          s: 10 + Math.random() * 14,
          a: 0.38 + Math.random() * 0.55,
          sprite: Math.random() > 0.35 ? spriteCrimson : spriteAmber,
          ph: Math.random() * Math.PI * 2
        });
      }
      for (let i = 0; i < 26; i++) {
        rain.push({
          x: Math.random() * W,
          y: Math.random() * H,
          len: 10 + Math.random() * 18,
          vy: 8 + Math.random() * 7.5,
          vx: -1.4 - Math.random() * 0.6
        });
      }
    }

    function tick(ts) {
      requestAnimationFrame(tick);
      if (document.hidden || state.tab !== 'overview' || !state.visual.particles) return;
      if (ts - lastTs < 33) return; // cap at ~30 FPS for mobile GPU headroom
      lastTs = ts;
      ctx.clearRect(0, 0, W, H);

      ctx.strokeStyle = 'rgba(216,230,255,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < rain.length; i++) {
        const d = rain[i];
        d.x += d.vx; d.y += d.vy;
        if (d.y > H + d.len) { d.y = -d.len; d.x = Math.random() * (W + 80); }
        if (d.x < -20) d.x = W + 10;
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x + d.vx * 1.8, d.y + d.len);
      }
      ctx.stroke();

      for (let i = 0; i < embers.length; i++) {
        const e = embers[i];
        e.ph += 0.05;
        e.x += e.vx + Math.sin(e.ph) * 0.4;
        e.y += e.vy;
        if (e.y < -16) { e.y = H + 8; e.x = Math.random() * W; }
        if (e.x < -16) e.x = W + 8;
        if (e.x > W + 16) e.x = -8;
        ctx.globalAlpha = e.a * (0.62 + 0.38 * Math.sin(e.ph * 1.4));
        ctx.drawImage(e.sprite, e.x - e.s * 0.5, e.y - e.s * 0.5, e.s, e.s);
      }
      ctx.globalAlpha = 1;
    }

    resize();
    seed();
    window.addEventListener('resize', resize);
    requestAnimationFrame(tick);
  }

  /* ---------------- Interactive Tilt, Sheen, Parallax & Ripples ---------------- */
  function initInteractions() {
    const ambImg = $('ambientImg');
    const hero = $('heroBanner');
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finePointer = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

    if (!reduced && finePointer) {
      document.addEventListener('pointermove', (ev) => {
        if (!state.visual.tilt) return;
        const nx = (ev.clientX / Math.max(1, window.innerWidth)) - 0.5;
        const ny = (ev.clientY / Math.max(1, window.innerHeight)) - 0.5;
        if (ambImg && state.visual.backdrop) {
          ambImg.style.setProperty('--px', `${(-nx * 18).toFixed(1)}px`);
          ambImg.style.setProperty('--py', `${(-ny * 14).toFixed(1)}px`);
        }
        const card = ev.target.closest('.card, .stat-card, .hero-banner');
        if (card) {
          const r = card.getBoundingClientRect();
          card.style.setProperty('--mx', `${(ev.clientX - r.left).toFixed(0)}px`);
          card.style.setProperty('--my', `${(ev.clientY - r.top).toFixed(0)}px`);
        }
        if (hero && state.tab === 'overview') {
          const hr = hero.getBoundingClientRect();
          if (ev.clientX >= hr.left && ev.clientX <= hr.right && ev.clientY >= hr.top && ev.clientY <= hr.bottom) {
            const hx = ((ev.clientX - hr.left) / hr.width) - 0.5;
            const hy = ((ev.clientY - hr.top) / hr.height) - 0.5;
            hero.style.setProperty('--hpx', `${(-hx * 12).toFixed(1)}px`);
            hero.style.setProperty('--hpy', `${(-hy * 8).toFixed(1)}px`);
            hero.style.transform = `perspective(1100px) rotateX(${(-hy * 2.1).toFixed(2)}deg) rotateY(${(hx * 2.6).toFixed(2)}deg)`;
          } else {
            hero.style.transform = '';
            hero.style.setProperty('--hpx', '0px');
            hero.style.setProperty('--hpy', '0px');
          }
        }
      }, { passive: true });
    }

    document.addEventListener('pointerdown', (ev) => {
      if (!state.visual.liveBlur) return;
      const btn = ev.target.closest('.btn, .nav-item, .hero-mode-btn, .algo-card, .gov-chip');
      if (!btn || btn.disabled) return;
      const r = btn.getBoundingClientRect();
      const wave = document.createElement('span');
      wave.className = 'ripple-wave';
      const size = Math.max(r.width, r.height);
      wave.style.width = wave.style.height = `${size}px`;
      wave.style.left = `${ev.clientX - r.left - size / 2}px`;
      wave.style.top = `${ev.clientY - r.top - size / 2}px`;
      btn.appendChild(wave);
      setTimeout(() => wave.remove(), 520);
    });
  }

  /* ---------------- UI Helpers ---------------- */
  function toast(msg, kind = 'info') {
    const el = document.createElement('div');
    el.className = `toast ${kind === 'ok' ? 'ok' : kind === 'err' ? 'err' : ''}`;
    el.textContent = msg;
    $('toastStack').appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, 3200);
  }

  function scopeForTab(tab) {
    if (tab === 'eem') return 'eem_fast';
    if (tab === 'cpu' || tab === 'gpu' || tab === 'presets' || tab === 'thermal' || tab === 'memory' || tab === 'network' || tab === 'settings') return tab;
    return 'overview';
  }

  function mergeStatus(prev, next) {
    if (!prev || !prev.ok) return next;
    const merged = Object.assign({}, prev, next);
    if (!next.thermal && prev.thermal) merged.thermal = prev.thermal;
    if (!next.battery && prev.battery) merged.battery = prev.battery;
    if (!next.storage && prev.storage) merged.storage = prev.storage;
    if (!next.network && prev.network) merged.network = prev.network;
    if (!next.vm && prev.vm) merged.vm = prev.vm;
    if (!next.helioz_limits && prev.helioz_limits) merged.helioz_limits = prev.helioz_limits;
    if (!next.memory && prev.memory) merged.memory = prev.memory;
    if (next.eem && prev.eem) {
      merged.eem = Object.assign({}, prev.eem, next.eem);
      if (!next.eem.cur_volt_raw && prev.eem.cur_volt_raw) merged.eem.cur_volt_raw = prev.eem.cur_volt_raw;
      if (!next.eem.offset_raw && prev.eem.offset_raw) merged.eem.offset_raw = prev.eem.offset_raw;
      if (!next.eem.clamp_raw && prev.eem.clamp_raw) merged.eem.clamp_raw = prev.eem.clamp_raw;
    }
    if (next.gpu && prev.gpu) {
      merged.gpu = Object.assign({}, prev.gpu, next.gpu);
      if (!next.gpu.opp_table_raw && prev.gpu.opp_table_raw) merged.gpu.opp_table_raw = prev.gpu.opp_table_raw;
      if (!next.gpu.limit_table_raw && prev.gpu.limit_table_raw) merged.gpu.limit_table_raw = prev.gpu.limit_table_raw;
      if (!next.gpu.gpufreq_status_raw && prev.gpu.gpufreq_status_raw) merged.gpu.gpufreq_status_raw = prev.gpu.gpufreq_status_raw;
    }
    if (next.cpu_oc && prev.cpu_oc) {
      merged.cpu_oc = Object.assign({}, prev.cpu_oc, next.cpu_oc);
      if (!next.cpu_oc.status_raw && prev.cpu_oc.status_raw) merged.cpu_oc.status_raw = prev.cpu_oc.status_raw;
      if (!next.cpu_oc.log_raw && prev.cpu_oc.log_raw) merged.cpu_oc.log_raw = prev.cpu_oc.log_raw;
    }
    return merged;
  }

  function applyStatus(s, scope) {
    state.status = mergeStatus(state.status, s);
    if (scope) state.lastScopeFetched[scope] = Date.now();
    const eff = state.status;
    const socC = eff.thermal ? Number(eff.thermal.soc_max_mc) / 1000 : 0;
    if (s.thermal && socC > 0) {
      state.tempHistory.push(socC);
      if (state.tempHistory.length > 36) state.tempHistory.shift();
    }
    renderHeaderAndBanners(eff);
    renderActiveTab(eff);
  }

  function tempColor(c) {
    if (c >= 84) return '#fb7185';
    if (c >= 72) return '#fbbf24';
    if (c >= 56) return '#38bdf8';
    return '#10b981';
  }
  function fmtMhz(khz) { const n = Number(khz); return !n ? 'Stock' : `${Math.round(n / 1000)} MHz`; }
  function fmtMv(uv) { const n = Number(uv); return !n ? 'Auto' : `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)} mV`; }
  function fmtUptime(s) {
    const n = Number(s) || 0;
    const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60);
    return h > 0 ? `${h}h ${m}m` : `${m}m ${n % 60}s`;
  }
  function switchTab(tab) {
    state.tab = tab;
    state.lastUserActionTs = Date.now();
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
    // A route change is a new workspace; never leave the user halfway down the
    // previous tab's long preset editor or telemetry page.
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    const [title, sub] = TAB_TITLES[tab] || TAB_TITLES.overview;
    $('pageTitle').textContent = title;
    $('pageTitle').title = title;
    $('pageSub').textContent = state.status ? `${state.status.device.model} · ${state.status.device.kernel}` : sub;
    $('pageSub').title = $('pageSub').textContent;
    if (state.status) renderActiveTab(state.status);
    // Lazily fetch cached RAM-only scope when switching tabs (NEVER auto-triggers MCUPM IPI!)
    const sc = scopeForTab(tab);
    if (sc === 'eem_fast' || sc === 'gpu' || sc === 'cpu' || sc === 'presets' || sc === 'memory') {
      const age = Date.now() - (state.lastScopeFetched[sc] || 0);
      if (age > 6000) refresh(true, false, sc);
    }
  }

  async function execAndRefresh(cmd, ...args) {
    state.lastUserActionTs = Date.now();
    state.cmdInFlight = true;
    const btn = $('btnRefresh');
    btn.classList.add('spinning');
    const activeEl = document.activeElement;
    const targetBtn = activeEl && activeEl.tagName === 'BUTTON' && activeEl.id !== 'btnRefresh' ? activeEl : null;
    const prevBtnText = targetBtn ? targetBtn.textContent : '';
    if (targetBtn) {
      targetBtn.classList.add('is-applying');
      if (targetBtn.id && targetBtn.id.startsWith('btnApply')) targetBtn.textContent = 'Applying…';
    }
    try {
      // CRITICAL: on EEM tab use eem_fast so Apply Offset/Clamp does NOT add a 2nd 2000ms MCUPM IPI read!
      const scope = scopeForTab(state.tab);
      const { result: res, status } = await bridge.callWithStatus(scope, cmd, ...args);
      const memoryCommand = ['set-helioz-mm', 'set-kswapd-cpus', 'restore-memory', 'reset-stock'].includes(cmd);
      if (memoryCommand && res && res.message) $('memoryActionStatus').textContent = res.message;
      // A completed write/profile/reset is authoritative, even on partial
      // failure. Never let an older dirty select hide the actual readback.
      if (memoryCommand && res) memoryUi.forceSync = true;
      if (res && res.ok) {
        // Full helioz_limits warnings stay beside the controls; a multi-line
        // kernel warning toast must not cover the next Apply button on mobile.
        let successMessage = res.message || `${cmd} applied`;
        if (cmd === 'set-helioz-limits') {
          successMessage = `${(res.target || 'helioz_limits').replace('helioz_limits.', '')} applied · runtime only; review the warnings in this card.`;
        } else if (cmd === 'set-helioz-mm') {
          successMessage = `${(res.target || 'helioz_mm').replace('helioz_mm.', '')} applied · runtime only; review the Memory warnings below.`;
        } else if (cmd === 'set-kswapd-cpus') {
          successMessage = `kswapd mask ${res.applied || 'updated'} applied · runtime only until reboot; verify every thread below.`;
        } else if (cmd === 'restore-memory') {
          successMessage = `${args[0] === 'stock' ? 'Stock-kernel' : 'Helios'} Memory profile applied · runtime only; verify readback below.`;
        } else if (cmd === 'reset-stock') {
          const resetMessage = String(res.message || '');
          if (resetMessage.includes('No Memory interfaces were present')) successMessage = 'Tuning reset · Memory interfaces absent; restoration skipped.';
          else if (resetMessage.includes('unavailable Memory component(s) were skipped')) successMessage = 'Tuning reset · some Memory components skipped; verify Memory readback.';
          else successMessage = 'Tuning reset · Memory readback verified at Helios Y/N/FF.';
        }
        toast(successMessage, 'ok');
        state.dirtySliders.clear();
        if (status && status.ok) {
          applyStatus(status, scope);
        } else {
          await refresh(true, true, scope);
        }
      } else {
        // Read back the real state after a rejected write (notably a latched
        // boot-guard toggle), rather than leaving the checkbox visually armed.
        if (status && status.ok) applyStatus(status, scope);
        if (memoryCommand) toast('Memory action failed; open Memory for the full result and verify readback.', 'err');
        else toast((res && res.message) || `Failed: ${cmd}`, 'err');
      }
      return res;
    } finally {
      state.cmdInFlight = false;
      state.lastUserActionTs = Date.now();
      if (targetBtn) {
        targetBtn.classList.remove('is-applying');
        if (targetBtn.id && targetBtn.id.startsWith('btnApply')) targetBtn.textContent = prevBtnText;
      }
      setTimeout(() => btn.classList.remove('spinning'), 160);
    }
  }

  async function applyHeroPreset(preset) {
    document.querySelectorAll('.hero-mode-btn').forEach((b) => b.classList.toggle('active-glow', b.dataset.preset === preset));
    await execAndRefresh('apply-preset', preset);
  }

  /* ---------------- Polling & Render ---------------- */
  async function refresh(silent = false, force = false, scopeOverride = null) {
    if (state.refreshInFlight && !force) return;
    if (silent && !force && (state.cmdInFlight || (Date.now() - state.lastUserActionTs < 2500))) return;
    state.refreshInFlight = true;
    const scope = scopeOverride || scopeForTab(state.tab);
    const btn = $('btnRefresh');
    if (!silent) btn.classList.add('spinning');
    try {
      const s = await bridge.call('status', scope);
      if (!s || !s.ok) {
        if (!silent) toast((s && s.message) || 'Failed to read telemetry', 'err');
        return;
      }
      applyStatus(s, scope);
    } catch (e) {
      if (!silent) toast(`Telemetry error: ${e.message || e}`, 'err');
    } finally {
      state.refreshInFlight = false;
      if (!silent) setTimeout(() => btn.classList.remove('spinning'), 200);
    }
  }

  function renderActiveTab(s) {
    if (state.tab === 'overview') renderOverview(s);
    else if (state.tab === 'cpu') renderCpu(s);
    else if (state.tab === 'eem') renderEem(s);
    else if (state.tab === 'gpu') renderGpu(s);
    else if (state.tab === 'presets') renderPresets(s);
    else if (state.tab === 'thermal') renderThermal(s);
    else if (state.tab === 'memory') renderMemoryStatus(s.memory);
    else if (state.tab === 'network') renderNetwork(s);
    else if (state.tab === 'settings') renderSettings(s);
  }

  function renderAll(s) {
    renderHeaderAndBanners(s);
    renderActiveTab(s);
  }

  function renderHeaderAndBanners(s) {
    const live = bridge.isRootLive();
    $('previewBanner').classList.toggle('hidden', live);
    const badge = $('modeBadge');
    const info = bridge.getLastExecInfo ? bridge.getLastExecInfo() : { totalMs: 0, scriptMs: 0, cmdMs: 0 };
    const msTag = info.totalMs > 0
      ? (info.scriptMs > 0 ? ` · ${info.totalMs}ms (sh ${info.scriptMs}ms)` : ` · ${info.totalMs}ms`)
      : '';
    badge.className = `pill ${live ? (info.totalMs >= 1500 ? 'pill-amber' : 'pill-emerald') : 'pill-amber'}`;
    badge.title = info.timings
      ? `Tap to run latency profile · cmd ${info.cmdMs || 0}ms, dev ${info.timings.dev}ms, cpu ${info.timings.cpu_oc}ms, eem ${info.timings.eem}ms, gpu ${info.timings.gpu}ms, therm ${info.timings.thermal}ms, batt ${info.timings.battery}ms`
      : 'Tap to run latency profile';
    badge.style.cursor = 'pointer';
    badge.innerHTML = `<i class="live-dot"></i><span class="mode-label">${live ? 'Live Root' : 'Preview'}</span>${msTag ? `<span class="mode-timing">${msTag}</span>` : ''}`;
    $('pageSub').textContent = `${s.device.model} · ${s.device.kernel}`;
    $('pageSub').title = $('pageSub').textContent;
    badge.title = `${live ? 'Live Root' : 'Preview'}${msTag} · ${badge.title}`;
    const hasNotice = !!s.config.boot_notice;
    $('bootNoticeBanner').classList.toggle('hidden', !hasNotice);
    if (hasNotice) $('bootNoticeText').textContent = s.config.boot_notice;
  }

  function renderOverview(s) {
    const socC = Number(s.thermal.soc_max_mc) / 1000;
    const gpuParsed = P.parseGpuStatus(s.gpu);
    const cpuParsed = P.parseCpuOcStatus(s.cpu_oc.status_raw);
    const b = s.battery || {};
    const hl = s.helioz_limits || {};

    // Hero tags
    $('heroKernelTag').textContent = s.device.kernel;
    $('heroKernelTag').title = s.device.kernel;
    $('heroTempTag').textContent = socC > 0 ? `${socC.toFixed(1)} °C` : '-- °C';
    $('heroTempTag').style.color = socC > 0 ? tempColor(socC) : '';
    const battW = b.available ? ((Math.abs(Number(b.current_ua) || 0) * (Number(b.voltage_uv) || 0)) / 1e12).toFixed(2) : null;
    $('heroSubtitle').textContent = `${s.device.model} · SoC ${socC > 0 ? socC.toFixed(1) + '°C' : '--'}${b.available ? ` · ${b.capacity}% (${battW}W)` : ''} · ${String(s.network.tcp_congestion || '').toUpperCase()} / ${s.network.default_qdisc}`;

    // Hero 4 stat tiles
    const bigMhz = Number(s.cpu_oc.big_khz) || (cpuParsed.big ? cpuParsed.big.stockKhz : 2200000);
    const gpuMhz = Number(s.gpu.oc_khz) || gpuParsed.topKhz || 1100000;
    $('overviewHero').innerHTML = [
      { label: 'SoC Max', val: socC > 0 ? `${socC.toFixed(1)}°C` : '--', sub: `Floor ${Number(s.thermal.ttj_floor_mc) ? Math.round(s.thermal.ttj_floor_mc / 1000) + '°C' : 'Stock'}`, accent: tempColor(socC) },
      { label: 'Big / Little', val: `${Math.round(bigMhz / 1000)} / ${Math.round((Number(s.cpu_oc.little_khz) || 2000000) / 1000)}`, sub: `MHz · L ${fmtMv(s.cpu_oc.little_uv)} B ${fmtMv(s.cpu_oc.big_uv)}`, accent: '#fb7185' },
      { label: 'GPU Top Row', val: `${Math.round(gpuMhz / 1000)} MHz`, sub: `${Number(s.gpu.volt_offset_steps) >= 0 ? '+' : ''}${s.gpu.volt_offset_steps} steps · ${gpuParsed.topMv || '--'} mV`, accent: '#fbbf24' },
      { label: 'Battery & TCP', val: b.available ? `${b.capacity}%` : String(s.network.tcp_congestion).toUpperCase(), sub: b.available ? `${(Number(b.temp_dc) / 10).toFixed(1)}°C · ${b.status}` : `qdisc: ${s.network.default_qdisc}`, accent: '#38bdf8' }
    ].map((x) => `<div class="stat-card" style="--accent:${x.accent}"><span class="stat-label">${esc(x.label)}</span><span class="stat-value">${esc(x.val)}</span><span class="stat-sub">${esc(x.sub)}</span></div>`).join('');

    // Live SoC temp chart
    $('overviewSocLabel').textContent = socC > 0 ? `${socC.toFixed(1)} °C` : '-- °C';
    $('overviewSocLabel').style.color = tempColor(socC);
    const h = state.tempHistory;
    if (h.length > 1) {
      const pts = h.map((v, i) => `${((i / Math.max(1, h.length - 1)) * 280).toFixed(1)},${(96 - Math.max(0, Math.min(1, (v - 25) / 70)) * 84).toFixed(1)}`).join(' ');
      const areaPts = `0,104 ${pts} 280,104`;
      $('overviewTempChart').innerHTML = `<svg viewBox="0 0 280 108" preserveAspectRatio="none">
        <defs><linearGradient id="tgGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${tempColor(socC)}" stop-opacity="0.4"/><stop offset="100%" stop-color="${tempColor(socC)}" stop-opacity="0.0"/></linearGradient></defs>
        <polygon fill="url(#tgGrad)" points="${areaPts}"/>
        <polyline fill="none" stroke="${tempColor(socC)}" stroke-width="2.4" points="${pts}"/>
      </svg>`;
    } else {
      $('overviewTempChart').innerHTML = `<div class="tiny muted" style="padding:18px">Sampling temperature trend…</div>`;
    }
    $('overviewLimitRow').innerHTML = `
      <span>CPU limit: <strong class="${s.thermal.is_cpu_limit === '1' ? 'text-danger' : 'text-emerald'}">${s.thermal.is_cpu_limit === '1' ? 'ACTIVE' : 'OK'}</strong></span>
      <span>GPU limit: <strong class="${s.thermal.is_gpu_limit === '1' ? 'text-danger' : 'text-emerald'}">${s.thermal.is_gpu_limit === '1' ? 'ACTIVE' : 'OK'}</strong></span>
      <span>Maintain: <strong>${s.thermal.maintain.running ? 'ON' : 'OFF'}</strong></span>`;

    // Battery & Power card
    if (b.available) {
      const charging = /charg/i.test(b.status || '') && !/discharg/i.test(b.status || '');
      $('battStatusPill').textContent = b.status || 'Present';
      $('battStatusPill').className = `pill ${charging ? 'pill-emerald' : 'pill-amber'}`;
      const cap = Math.max(0, Math.min(100, Number(b.capacity) || 0));
      const vMv = Math.round((Number(b.voltage_uv) || 0) / 1000);
      const curMa = Math.round((Number(b.current_ua) || 0) / 1000);
      $('batteryStats').innerHTML = `
        <div><span>Level / Temp</span><strong>${cap}% · ${(Number(b.temp_dc) / 10).toFixed(1)} °C</strong></div>
        <div><span>Voltage / Power</span><strong>${vMv} mV · ${battW} W</strong></div>
        <div><span>Current</span><strong>${curMa >= 0 ? '+' : ''}${curMa} mA</strong></div>
        <div><span>Health / Cycles</span><strong>${esc(b.health || '--')} · ${esc(b.cycle_count || '--')}</strong></div>`;
      $('battBar').innerHTML = `<div class="bar-item"><div class="bar-meta"><span>Battery Charge</span><span>${cap}%</span></div><div class="bar-track"><div class="bar-fill" style="width:${cap}%;background:${cap < 20 ? 'linear-gradient(90deg,#be123c,#fb7185)' : 'linear-gradient(90deg,#10b981,#38bdf8)'}"></div></div></div>`;
    } else {
      $('battStatusPill').textContent = 'Unavailable';
      $('battStatusPill').className = 'pill pill-muted';
      $('batteryStats').innerHTML = `<div><span>Status</span><strong>No battery sysfs node</strong></div>`;
      $('battBar').innerHTML = '';
    }

    // Feature Matrix. Memory rows describe live runtime state, not persistence.
    const mm = s.memory || {};
    const affinityKnown = mm.kswapd_available === true && mm.kswapd_read_complete === true;
    const matrix = [
      ['CPU OC (helioz_cpu_oc)', '/sys/module/helioz_cpu_oc/*', s.cpu_oc.available === true, s.cpu_oc.available === true, 'baseCpu'],
      ['GPU OC & Voltage', '/sys/module/mtk_gpufreq_mt6789/*', s.gpu.available === true, s.gpu.available === true, 'baseGpu'],
      ['EEM Steps (cpuhvfs)', '/proc/eem/*', s.eem.available === true, s.eem.available === true, 'baseEem'],
      ['Thermal Floor (ttj)', 'thermal_interface/ttj_floor_mc', s.thermal.ttj_floor_available === true, s.thermal.ttj_floor_available === true, 'baseThermal'],
      ['CPU SSRM Ceiling', 'cpufreq_limit/thermal_ceiling_mc', s.thermal.cpu_ceiling_available === true, s.thermal.cpu_ceiling_available === true, 'baseCpuLimit'],
      ['Built-in Limits under Load', 'helioz_limits/* (runtime only)', hl.available === true, hl.available === true, 'baseLimits'],
      ['Storage I/O Queue', s.storage && s.storage.available ? `/sys/block/${s.storage.device}/queue` : '/sys/block/*/queue', !!(s.storage && s.storage.available), !!(s.storage && s.storage.available), 'baseStorage'],
      ['CMA swap-in (runtime)', 'helioz_mm/swapin_cma', mm.swapin_cma_available === true, mm.swapin_cma === 'Y', 'mmSwapin'],
      ['Low-file dump (runtime)', 'helioz_mm/lowfile_dump', mm.lowfile_dump_available === true, mm.lowfile_dump === 'Y', 'mmLowfile'],
      ['kswapd all-core FF (runtime)', 'taskset · per-thread readback', affinityKnown, mm.kswapd_mask === 'FF', 'kswapdHelios']
    ];
    $('featureMatrix').innerHTML = matrix.map(([n, p, available, active, key]) => `
      <div class="matrix-row" data-check="${esc(key)}" data-available="${available}" data-active="${Boolean(available && active)}">
        <div><strong>${esc(n)}</strong><span class="sub">${esc(p)}</span></div>
        <span class="pill matrix-state ${available && active ? 'pill-emerald' : (available || key.startsWith('base') ? 'pill-muted' : 'pill-amber')}">${!available ? (key.startsWith('base') ? 'Absent' : 'Unavailable') : (active ? 'Active' : 'Off')}</span>
      </div>`).join('');
    applyMemoryToMatrix();

    // Device & Memory Snapshot
    const loadStr = s.cpufreq && s.cpufreq.loadavg ? s.cpufreq.loadavg : '--';
    $('loadavgTag').textContent = `Load: ${loadStr}`;
    $('selinuxBadge').textContent = s.device.selinux || '--';
    $('deviceSnapshot').innerHTML = `
      <div><span>Device / OS</span><strong>${esc(s.device.model)} · Android ${esc(s.device.android)}</strong></div>
      <div><span>Root Manager</span><strong>${esc(s.device.root_manager)}</strong></div>
      <div><span>Uptime</span><strong>${fmtUptime(s.device.uptime_s)}</strong></div>
      <div><span>ZRAM Algo</span><strong>${esc(s.vm.zram_comp || '--')}</strong></div>`;
    const mTot = Number(s.vm.mem_total_kb) || 1;
    const mUsed = Math.max(0, mTot - (Number(s.vm.mem_avail_kb) || 0));
    const mPct = Math.min(100, Math.round((mUsed / mTot) * 100));
    const swTot = Number(s.vm.swap_total_kb) || 0;
    const swUsed = Math.max(0, swTot - (Number(s.vm.swap_free_kb) || 0));
    const swPct = swTot > 0 ? Math.min(100, Math.round((swUsed / swTot) * 100)) : 0;
    $('memBars').innerHTML = `
      <div class="bar-item"><div class="bar-meta"><span>RAM</span><span>${Math.round(mUsed / 1024)} / ${Math.round(mTot / 1024)} MB (${mPct}%)</span></div><div class="bar-track"><div class="bar-fill" style="width:${mPct}%"></div></div></div>
      <div class="bar-item"><div class="bar-meta"><span>ZRAM / Swap</span><span>${Math.round(swUsed / 1024)} / ${Math.round(swTot / 1024)} MB (${swPct}%)</span></div><div class="bar-track"><div class="bar-fill" style="width:${swPct}%;background:linear-gradient(90deg,#38bdf8,#818cf8)"></div></div></div>`;
  }

  function renderCpu(s) {
    $('cpuUnavailable').classList.toggle('hidden', !!s.cpu_oc.available);

    // Live CPU Policies & Governors
    const pols = (s.cpufreq && s.cpufreq.policies) || [];
    $('cpuLoadBadge').textContent = `Load: ${s.cpufreq && s.cpufreq.loadavg ? s.cpufreq.loadavg.split(' ')[0] : '--'}`;
    $('cpuPolicyCards').innerHTML = pols.length ? pols.map((p) => {
      const curMhz = Math.round((Number(p.cur_khz) || 0) / 1000);
      const maxMhz = Math.max(1, Math.round((Number(p.max_khz) || 1) / 1000));
      const pct = Math.max(4, Math.min(100, Math.round((curMhz / maxMhz) * 100)));
      const govs = String(p.available_governors || '').split(/\s+/).filter(Boolean);
      const label = p.id === 0 ? 'Little Cluster (cpu0–5)' : (p.id === 6 ? 'Big Cluster (cpu6–7)' : p.name);
      return `<div class="policy-card">
        <div class="policy-head">
          <div><strong class="small">${esc(label)}</strong><div class="tiny mono muted">${esc(p.name)} · ${Math.round((Number(p.min_khz) || 0) / 1000)}–${maxMhz} MHz</div></div>
          <span class="pill pill-cyan mono">${curMhz} MHz</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
        <div class="gov-chips">${govs.map((g) => `<button class="gov-chip ${g === p.governor ? 'active' : ''}" data-gov-id="${p.id}" data-gov="${esc(g)}">${esc(g)}</button>`).join('')}</div>
      </div>`;
    }).join('') : '<p class="muted tiny">No cpufreq policies found.</p>';

    $('cpuPolicyCards').querySelectorAll('.gov-chip').forEach((btn) => {
      btn.addEventListener('click', () => execAndRefresh('set-gov', btn.dataset.govId, btn.dataset.gov));
    });

    $('cpuCheckToggle').checked = s.cpu_oc.check === 'Y';
    $('cpuOcLog').textContent = s.cpu_oc.log_raw || '(log empty)';

    const parsed = P.parseCpuOcStatus(s.cpu_oc.status_raw);
    ['little', 'big'].forEach((cl) => {
      const info = parsed[cl] || { stockKhz: cl === 'little' ? 2000000 : 2200000, stockUv: cl === 'little' ? 812500 : 762500, table: [] };
      const curK = Number(s.cpu_oc[`${cl}_khz`]) || 0;
      const curU = Number(s.cpu_oc[`${cl}_uv`]) || 0;
      $(`${cl}StatePill`).textContent = curK > 0 || curU > 0 ? 'Custom' : 'Stock';
      $(`${cl}StatePill`).className = `pill ${curK > 0 || curU > 0 ? 'pill-amber' : 'pill-cyan'}`;

      $(`${cl}Telemetry`).innerHTML = `
        <div class="t-box"><span>Measured</span><strong>${info.measuredKhz ? Math.round(info.measuredKhz / 1000) + ' MHz' : '--'}</strong></div>
        <div class="t-box"><span>Rail (${esc(info.railName || 'vproc')})</span><strong>${info.railUv ? Math.round(info.railUv / 1000) + ' mV' : '--'}</strong></div>
        <div class="t-box"><span>Row 0 Set</span><strong>${info.csramMhz || Math.round((curK || info.stockKhz) / 1000)} MHz</strong></div>`;

      const kSlider = $(`${cl}KhzSlider`);
      if (!state.dirtySliders.has(`${cl}_khz`)) {
        kSlider.value = curK > 0 ? Math.round(curK / 1000) : Math.round(info.stockKhz / 1000);
        $(`${cl}KhzReadout`).textContent = curK > 0 ? `${Math.round(curK / 1000)} MHz` : `0 (Stock ${Math.round(info.stockKhz / 1000)})`;
        $(`${cl}KhzWarn`).classList.toggle('hidden', Number(kSlider.value) <= 2500);
      }
      const uSlider = $(`${cl}UvSlider`);
      uSlider.min = info.stockUv;
      uSlider.max = info.maxUv || 1200000;
      if (!state.dirtySliders.has(`${cl}_uv`)) {
        uSlider.value = curU > 0 ? curU : info.stockUv;
        $(`${cl}UvReadout`).textContent = curU > 0 ? fmtMv(curU) : '0 (Auto)';
      }
      $(`${cl}UvRange`).textContent = `Stock ${Math.round(info.stockUv / 1000)} mV · max ${Math.round((info.maxUv || 1200000) / 1000)} mV · raises row 0 only.`;

      $(`${cl}Details`).innerHTML = info.table.length
        ? `<div class="table-scroll"><table class="data-table"><thead><tr><th>Row</th><th>kHz</th><th>uV</th><th>mV</th></tr></thead><tbody>${info.table.map((r, idx) => `<tr class="${idx === 0 ? 'row-highlight' : ''}"><td>${idx}</td><td>${r.khz}</td><td>${r.uv}</td><td>${(r.uv / 1000).toFixed(1)}</td></tr>`).join('')}</tbody></table></div>
           <p class="tiny muted mt-sm">FW rewrites: freq ${info.freqRewrites || 0}× · volt ${info.voltRewrites || 0}× · last err: ${info.lastErr || 0}</p>`
        : '<div class="tiny muted">No OPP table parsed.</div>';
    });
  }

  function renderEem(s) {
    const eem = s.eem;
    $('eemUnavailable').classList.toggle('hidden', !!eem.available);
    $('eemTopBar').classList.toggle('hidden', !eem.available);
    $('eemBankCards').classList.toggle('hidden', !eem.available);
    $('eemTableCard').classList.toggle('hidden', !eem.available);
    if (!eem.available) return;

    const p = P.parseEem(eem);
    $('eemStatusBadges').innerHTML = `
      <span class="pill pill-emerald">cpuhvfs live</span>
      <span class="pill pill-muted">${esc(eem.eem_disable_raw || 'disable:0')}</span>`;
    $('eemIpiBadge').textContent = `ipi_ret: ${p.ipiRet == null ? '--' : p.ipiRet}`;

    const banks = p.bankIds.length ? p.bankIds : [0, 1, 2, 3];
    if (!banks.includes(state.selectedBank)) state.selectedBank = banks[0];
    $('eemBankSelector').innerHTML = banks.map((b) => `<button class="chip-tab ${b === state.selectedBank ? 'active' : ''}" data-bank="${b}">${esc(BANK_NAMES[b] || 'Bank ' + b)}</button>`).join('');
    $('eemBankSelector').querySelectorAll('[data-bank]').forEach((btn) => {
      btn.addEventListener('click', () => { state.dirtySliders.delete('eem'); state.selectedBank = Number(btn.dataset.bank); renderEem(state.status); });
    });

    const bId = state.selectedBank;
    const off = p.offsets[bId] || { req: 0, hw: 0, ipi: 0 };
    const clm = p.clamps[bId] || { req: 0, hw: 0, ipi: 0 };
    // Avoid blowing away an in-progress slider drag during background polling
    if (state.dirtySliders.has('eem') && $('eemOffLiveSlider') && $('eemClmLiveSlider')) {
      updateEemCalc();
      return;
    }
    $('eemBankCards').innerHTML = `
      <div class="card">
        <div class="card-head">
          <div><h2>${esc(BANK_NAMES[bId] || 'Bank ' + bId)} — Offset</h2><span class="muted small">req: ${off.req} · hw: ${off.hw} · ipi_ret: ${off.ipi}</span></div>
          <span class="pill ${off.req > 30 ? 'pill-danger' : 'pill-amber'}">${off.req >= 0 ? '+' : ''}${(off.req * 6.25).toFixed(2)} mV</span>
        </div>
        <div class="control-group">
          <div class="control-label"><span><code>eem_offset</code> (-30..+70 steps)</span><strong id="eemOffLiveLabel" class="mono text-amber">${off.req} steps (${(off.req * 6.25).toFixed(2)} mV)</strong></div>
          <input type="range" id="eemOffLiveSlider" min="-30" max="70" step="1" value="${off.req}">
          <div class="stepper-row">
            <button class="btn btn-sm btn-ghost" data-eem-off-d="-4">-4</button>
            <button class="btn btn-sm btn-ghost" data-eem-off-d="0">0</button>
            <button class="btn btn-sm btn-ghost" data-eem-off-d="4">+4</button>
            <button class="btn btn-sm btn-primary" id="btnApplyEemOffLive">Apply Offset</button>
          </div>
          ${off.req > 30 ? '<div class="inline-danger">Above +30 steps (+187.5 mV): MCUPM may cap hw_offset. Check readback!</div>' : ''}
        </div>
      </div>
      <div class="card">
        <div class="card-head">
          <div><h2>${esc(BANK_NAMES[bId] || 'Bank ' + bId)} — Clamp</h2><span class="muted small">req: ${clm.req} · hw: ${clm.hw} · ipi_ret: ${clm.ipi}</span></div>
          <span class="pill pill-cyan">${clm.req >= 0 ? '+' : ''}${(clm.req * 6.25).toFixed(2)} mV</span>
        </div>
        <div class="control-group">
          <div class="control-label"><span><code>eem_setclamp</code> (-30..+70 steps)</span><strong id="eemClmLiveLabel" class="mono text-cyan">${clm.req} steps (${(clm.req * 6.25).toFixed(2)} mV)</strong></div>
          <input type="range" id="eemClmLiveSlider" min="-30" max="70" step="1" value="${clm.req}">
          <div class="stepper-row">
            <button class="btn btn-sm btn-ghost" data-eem-clm-d="-4">-4</button>
            <button class="btn btn-sm btn-ghost" data-eem-clm-d="0">0</button>
            <button class="btn btn-sm btn-ghost" data-eem-clm-d="4">+4</button>
            <button class="btn btn-sm btn-primary" id="btnApplyEemClmLive">Apply Clamp</button>
          </div>
        </div>
      </div>`;

    const os = $('eemOffLiveSlider'), ol = $('eemOffLiveLabel');
    os.addEventListener('input', () => { state.dirtySliders.add('eem'); ol.textContent = `${os.value} steps (${(Number(os.value) * 6.25).toFixed(2)} mV)`; });
    $('btnApplyEemOffLive').addEventListener('click', () => execAndRefresh('set-eem', 'offset', String(bId), os.value));
    $('eemBankCards').querySelectorAll('[data-eem-off-d]').forEach((x) => {
      x.addEventListener('click', () => { const d = Number(x.dataset.eemOffD); os.value = d === 0 ? 0 : Math.max(-30, Math.min(70, Number(os.value) + d)); os.dispatchEvent(new Event('input')); });
    });

    const cs = $('eemClmLiveSlider'), cl = $('eemClmLiveLabel');
    cs.addEventListener('input', () => { state.dirtySliders.add('eem'); cl.textContent = `${cs.value} steps (${(Number(cs.value) * 6.25).toFixed(2)} mV)`; });
    $('btnApplyEemClmLive').addEventListener('click', () => execAndRefresh('set-eem', 'setclamp', String(bId), cs.value));
    $('eemBankCards').querySelectorAll('[data-eem-clm-d]').forEach((x) => {
      x.addEventListener('click', () => { const d = Number(x.dataset.eemClmD); cs.value = d === 0 ? 0 : Math.max(-30, Math.min(70, Number(cs.value) + d)); cs.dispatchEvent(new Event('input')); });
    });

    const rows = p.tables[bId] || [];
    $('eemDvfsTables').innerHTML = rows.length
      ? `<div class="table-scroll"><table class="data-table"><thead><tr><th>Row</th><th>Freq (MHz)</th><th>EEM (hex)</th><th>PMIC (hex)</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${r.idx}</td><td>${r.freqMhz}</td><td>0x${esc(r.eemHex)}</td><td>0x${esc(r.pmicHex)}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="muted tiny">No DVFS table rows for this bank.</p>';

    updateEemCalc();
  }

  function updateEemCalc() {
    const baseMv = Number($('calcBaseSelect').value) || 812.5;
    const steps = Number($('calcStepsSlider').value) || 0;
    const deltaMv = steps * 6.25;
    const nextMv = baseMv + deltaMv;
    const pwrPct = (Math.pow(Math.max(1, nextMv) / baseMv, 2) - 1) * 100;
    $('calcBaseUv').textContent = `${baseMv.toFixed(2)} mV`;
    $('calcStepsLabel').textContent = `${steps >= 0 ? '+' : ''}${steps} (${deltaMv >= 0 ? '+' : ''}${deltaMv.toFixed(2)} mV)`;
    $('calcResult').innerHTML = `
      <div class="t-box"><span>Target mV</span><strong>${nextMv.toFixed(1)} mV</strong></div>
      <div class="t-box"><span>Delta</span><strong class="${deltaMv < 0 ? 'text-emerald' : deltaMv > 187.5 ? 'text-danger' : 'text-amber'}">${deltaMv >= 0 ? '+' : ''}${deltaMv.toFixed(1)} mV</strong></div>
      <div class="t-box"><span>Est. P ∝ V²</span><strong class="${pwrPct > 0 ? 'text-danger' : 'text-emerald'}">${pwrPct >= 0 ? '+' : ''}${pwrPct.toFixed(1)}%</strong></div>`;
  }

  function renderGpu(s) {
    $('gpuUnavailable').classList.toggle('hidden', !!s.gpu.available);
    const g = P.parseGpuStatus(s.gpu);
    $('gpuRefusedBanner').classList.toggle('hidden', !g.refusedMsg);
    if (g.refusedMsg) $('gpuRefusedBanner').textContent = g.refusedMsg;

    const steps = Number(s.gpu.volt_offset_steps) || 0;
    $('gpuStepsPill').textContent = `${steps >= 0 ? '+' : ''}${steps} steps`;
    if (!state.dirtySliders.has('gpu_steps')) {
      $('gpuStepsSlider').value = steps;
      $('gpuStepsReadout').textContent = `${steps >= 0 ? '+' : ''}${steps} (${(steps * 6.25).toFixed(2)} mV)`;
    }
    const ocK = Number(s.gpu.oc_khz) || 0;
    const ocU = Number(s.gpu.oc_uv) || 0;
    if (!state.dirtySliders.has('gpu_khz')) {
      $('gpuKhzSlider').value = ocK > 0 ? Math.round(ocK / 1000) : Math.round(g.baseKhz / 1000);
      $('gpuKhzReadout').textContent = ocK > 0 ? `${Math.round(ocK / 1000)} MHz` : `0 (${Math.round(g.baseKhz / 1000)} MHz)`;
      $('gpuKhzWarn').classList.toggle('hidden', Number($('gpuKhzSlider').value) <= 1212);
    }
    if (!state.dirtySliders.has('gpu_uv')) {
      $('gpuUvSlider').min = g.minUv || 800000;
      $('gpuUvSlider').max = g.maxUv || 1100000;
      $('gpuUvSlider').value = ocU > 0 ? ocU : (g.minUv || 900000);
      $('gpuUvReadout').textContent = ocU > 0 ? fmtMv(ocU) : '0 (Row own)';
    }

    $('gpuPowerPill').textContent = `GPU ${g.powerState}`;
    $('gpuPowerPill').className = `pill ${g.powerState === 'on' ? 'pill-emerald' : 'pill-muted'}`;
    const topPct = g.onMs > 0 ? Math.min(100, Math.round((g.topMs / g.onMs) * 100)) : 0;
    $('gpuTopSharePill').textContent = `Top: ${topPct}%`;
    $('gpuTelemetry').innerHTML = `
      <div><span>Top Row</span><strong>${Math.round(g.topKhz / 1000)} MHz · ${esc(g.topMv || '--')} mV</strong></div>
      <div><span>Live Clock</span><strong>${g.nowKhz ? Math.round(g.nowKhz / 1000) + ' MHz' : '--'} · ${esc(g.nowMv || '--')} mV</strong></div>
      <div><span>Limiter</span><strong>Row ${g.ceilingRow} (${esc(g.limiterName)})</strong></div>
      <div><span>Top Hits</span><strong>${g.topCount}× (${Math.round(g.topMs / 1000)}s / ${Math.round(g.onMs / 1000)}s)</strong></div>`;
    $('gpuUsageBar').innerHTML = `<div class="bar-item"><div class="bar-meta"><span>Top-Row Residency</span><span>${topPct}%</span></div><div class="bar-track"><div class="bar-fill" style="width:${topPct}%"></div></div></div>`;
    $('gpuHwStatus').innerHTML = `
      <div><span>Fmeter / Con1</span><strong>${g.fmeterFreq ? Math.round(g.fmeterFreq / 1000) : '--'} / ${g.con1Freq ? Math.round(g.con1Freq / 1000) : '--'} MHz</strong></div>
      <div><span>Regu Vgpu / Vsram</span><strong>${esc(g.reguVolt || '--')} / ${esc(g.reguVsram || '--')} mV</strong></div>
      <div><span>AVS / Aging</span><strong>${esc(g.avs)} / ${esc(g.aging)}</strong></div>
      <div><span>OPPs / GPM1.0</span><strong>${esc(g.oppNum)} / ${esc(g.gpm)}</strong></div>`;

    $('gpuOppWrap').classList.toggle('hidden', !state.gpuOppOpen);
    $('gpuLimWrap').classList.toggle('hidden', !state.gpuLimOpen);
    if (state.gpuOppOpen) {
      $('gpuOppWrap').innerHTML = `<div class="table-scroll"><table class="data-table"><thead><tr><th>Row</th><th>kHz</th><th>Vgpu</th><th>Vsram</th><th>Power</th></tr></thead><tbody>${g.oppRows.map((r, i) => `<tr class="${i === 0 ? 'row-highlight' : ''}"><td>${r.idx}</td><td>${r.freq}</td><td>${(r.volt / 100).toFixed(1)}</td><td>${(r.vsram / 100).toFixed(1)}</td><td>${r.power}</td></tr>`).join('')}</tbody></table></div>`;
    }
    if (state.gpuLimOpen) {
      $('gpuLimWrap').innerHTML = `<div class="table-scroll mt-sm"><table class="data-table"><thead><tr><th>ID</th><th>Name</th><th>Prio</th><th>Ceil</th><th>Floor</th></tr></thead><tbody>${g.limitRows.map((r) => `<tr><td>${r.id}</td><td>${esc(r.name)}</td><td>${r.prio}</td><td>${r.ceiling}</td><td>${r.floor}</td></tr>`).join('')}</tbody></table></div>`;
    }
  }

  function renderHeliozLimits(hl) {
    if (!hl) return;
    const available = hl.available === true;
    $('heliozAvailability').textContent = available ? 'Available · runtime only' : 'Absent';
    $('heliozAvailability').className = `pill ${available ? 'pill-emerald' : 'pill-muted'}`;
    $('heliozUnavailable').classList.toggle('hidden', available);
    $('heliozControls').classList.toggle('hidden', !available);
    if (!available) {
      $('hlStatusBox').textContent = 'Built-in helioz_limits interface unavailable.';
      return;
    }

    const ttjAvailable = hl.ttj_available === true;
    const heatAvailable = hl.heat_state === 'available';
    const maxMc = Math.max(60000, Math.min(110000, Number(hl.ttj_max_mc) || 110000));
    const maxC = Math.round(maxMc / 1000);
    const ttj = Number(hl.ttj_mc) || 0;
    $('hlTtjSlider').max = String(maxC);
    $('hlTtjMaxLabel').textContent = `${maxC} °C`;
    if (!state.dirtySliders.has('hl_ttj_mc')) {
      $('hlTtjSlider').value = String(ttj > 0 ? Math.min(maxC, Math.round(ttj / 1000)) : Math.min(85, maxC));
      $('hlTtjReadout').textContent = ttj > 0 ? `${Math.round(ttj / 1000)} °C` : '0 (Stock)';
    }
    $('hlTtjSlider').disabled = !ttjAvailable || !heatAvailable;
    $('btnApplyHlTtj').disabled = !ttjAvailable || !heatAvailable;
    document.querySelectorAll('[data-hl-ttj]').forEach((button) => {
      const value = Number(button.dataset.hlTtj);
      button.disabled = !ttjAvailable || (value > 0 && (!heatAvailable || value > maxMc));
    });
    const heatText = hl.heat_state === 'unavailable'
      ? 'Firmware heat control is unavailable: nonzero TTJ writes will fail; Stock (0), hold_budget, and freq_limits remain independent.'
      : hl.heat_state === 'available' ? 'Firmware heat control is available.' : 'Firmware heat control state is not yet reported.';
    $('hlHeatState').textContent = heatText;

    const holdAvailable = hl.hold_budget_available === true;
    const freqAvailable = hl.freq_limits_available === true;
    const holdSelect = $('hlHoldBudgetSelect');
    const freqSelect = $('hlFreqLimitsSelect');
    if (!state.dirtySliders.has('hl_hold_budget') && (hl.hold_budget === 'Y' || hl.hold_budget === 'N')) holdSelect.value = hl.hold_budget;
    if (!state.dirtySliders.has('hl_freq_limits') && (hl.freq_limits === 'Y' || hl.freq_limits === 'N')) freqSelect.value = hl.freq_limits;
    holdSelect.disabled = !holdAvailable;
    freqSelect.disabled = !freqAvailable;
    document.querySelectorAll('[data-hl-flag]').forEach((button) => {
      button.disabled = button.dataset.hlFlag === 'hold_budget' ? !holdAvailable : !freqAvailable;
    });

    const statusAvailable = hl.status_available === true;
    $('btnRefreshHlStatus').disabled = !statusAvailable;
    $('hlStatusBox').textContent = statusAvailable
      ? (hl.status_raw || 'The kernel returned an empty status report.')
      : 'Read-only status node unavailable.';
  }

  function renderThermal(s) {
    const th = s.thermal;
    renderHeliozLimits(s.helioz_limits);
    const socC = Number(th.soc_max_mc) / 1000;
    const col = tempColor(socC);
    const C = 2 * Math.PI * 48;
    const dash = (Math.max(0, Math.min(1, (socC - 25) / 70)) * C * 0.75).toFixed(1);
    $('thermalGauge').innerHTML = `<svg viewBox="0 0 120 120" width="132" height="132">
      <circle cx="60" cy="60" r="48" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="11" stroke-dasharray="${(C * 0.75).toFixed(1)} ${C.toFixed(1)}" stroke-linecap="round" transform="rotate(135 60 60)"/>
      <circle cx="60" cy="60" r="48" fill="none" stroke="${col}" stroke-width="11" stroke-dasharray="${dash} ${C.toFixed(1)}" stroke-linecap="round" transform="rotate(135 60 60)"/>
      <text x="60" y="59" text-anchor="middle" fill="currentColor" font-family="ui-monospace,monospace" font-size="18" font-weight="800">${socC > 0 ? socC.toFixed(1) : '--'}°</text>
      <text x="60" y="76" text-anchor="middle" fill="#b0bccf" font-size="10">SoC Max</text></svg>`;

    $('cpuLimitBadge').textContent = th.is_cpu_limit === '1' ? 'CPU Throttled' : 'CPU OK';
    $('cpuLimitBadge').className = `pill ${th.is_cpu_limit === '1' ? 'pill-danger' : 'pill-emerald'}`;
    $('gpuLimitBadge').textContent = th.is_gpu_limit === '1' ? 'GPU Throttled' : 'GPU OK';
    $('gpuLimitBadge').className = `pill ${th.is_gpu_limit === '1' ? 'pill-danger' : 'pill-emerald'}`;

    $('thermalReadouts').innerHTML = `
      <div><span>TTJ</span><strong>${esc(th.ttj || '--')}</strong></div>
      <div><span>min / max TTJ</span><strong>${esc(th.min_ttj || '--')} / ${esc(th.max_ttj || '--')}</strong></div>
      <div><span>target_tpcb</span><strong>${esc(th.target_tpcb || '--')}</strong></div>
      <div><span>SoC Max</span><strong>${th.soc_max_mc} m°C</strong></div>`;

    const cores = String(th.cpu_temp || '').split(',').map((x) => Number(x.trim())).filter((n) => n > 0);
    $('cpuCoreTempBars').innerHTML = cores.map((mc, i) => `<div class="core-bar"><span>CPU${i}</span><strong style="color:${tempColor(mc / 1000)}">${(mc / 1000).toFixed(1)}°</strong></div>`).join('');

    [
      ['ttjFloor', 'ttj_floor_mc'],
      ['gpuCeil', 'gpu_ceiling_mc'],
      ['cpuCeil', 'cpu_ceiling_mc']
    ].forEach(([pfx, key]) => {
      if (state.dirtySliders.has(key)) return;
      const v = Number(th[key]) || 0;
      $(`${pfx}Slider`).value = v > 0 ? Math.round(v / 1000) : 85;
      $(`${pfx}Readout`).textContent = v > 0 ? `${Math.round(v / 1000)} °C` : '0 (Stock)';
    });

    $('daemonStatusPill').textContent = th.maintain.running ? `Running (${th.maintain.pid || 'PID'})` : 'Stopped';
    $('daemonStatusPill').className = `pill ${th.maintain.running ? 'pill-emerald' : 'pill-muted'}`;
    $('daemonEnableToggle').checked = !!th.maintain.enabled;
    $('daemonIntervalSelect').value = String(th.maintain.interval || 15);
    $('daemonCutoffSelect').value = String(th.maintain.safety_cutoff_mc || 0);

    const zones = th.zones || [];
    $('thermalZonesList').innerHTML = zones.map((z) => {
      const c = Number(z.temp_mc) / 1000;
      return `<div class="zone-tile"><span>${esc(z.type || z.zone)}</span><strong style="color:${tempColor(c)}">${c.toFixed(1)} °C</strong></div>`;
    }).join('');
  }

  function renderNetwork(s) {
    const net = s.network;
    $('tcpActivePill').textContent = net.tcp_congestion;
    $('bbrHint').classList.toggle('hidden', net.tcp_congestion !== 'bbr' || net.default_qdisc === 'fq');
    const tcpList = String(net.tcp_available || '').split(/\s+/).filter(Boolean);
    $('tcpAlgoGrid').innerHTML = tcpList.map((a) => `<button class="algo-card ${a === net.tcp_congestion ? 'active' : ''}" data-tcp="${esc(a)}"><strong>${esc(a)}</strong><span>${esc(TCP_META[a] || 'Congestion control')}</span></button>`).join('');
    $('tcpAlgoGrid').querySelectorAll('[data-tcp]').forEach((b) => b.addEventListener('click', () => execAndRefresh('set-net', 'tcp_congestion', b.dataset.tcp)));

    $('qdiscActivePill').textContent = net.default_qdisc;
    $('qdiscGrid').querySelectorAll('[data-qdisc]').forEach((b) => b.classList.toggle('active', b.dataset.qdisc === net.default_qdisc));

    // Storage I/O Scheduler & Read-Ahead
    const st = s.storage || {};
    if (st.available) {
      $('ioDevLabel').innerHTML = `Active queue: <code>/sys/block/${esc(st.device)}/queue</code>`;
      $('ioSchedPill').textContent = `${st.device} · ${st.scheduler}`;
      const scheds = String(st.available_schedulers || '').split(/\s+/).filter(Boolean);
      $('ioSchedGrid').innerHTML = scheds.map((sc) => `<button class="algo-card ${sc === st.scheduler ? 'active' : ''}" data-io-sched="${esc(sc)}"><strong>${esc(sc)}</strong><span>${esc(IO_META[sc] || 'Block I/O scheduler')}</span></button>`).join('');
      $('ioSchedGrid').querySelectorAll('[data-io-sched]').forEach((b) => b.addEventListener('click', () => execAndRefresh('set-io', 'scheduler', b.dataset.ioSched)));
      if (!state.dirtySliders.has('io_ra')) {
        $('ioRaSlider').value = st.read_ahead_kb || 512;
        $('ioRaVal').textContent = `${st.read_ahead_kb || 512} KB`;
      }
    } else {
      $('ioSchedPill').textContent = 'Unavailable';
      $('ioSchedGrid').innerHTML = '<p class="muted tiny">No block queue exposed.</p>';
    }

    document.querySelectorAll('[data-net-sel]').forEach((sel) => {
      const k = sel.dataset.netSel;
      if (net[k] != null) sel.value = String(net[k]);
    });
    $('tcpBuffers').innerHTML = `
      <div><span>tcp_rmem</span><strong>${esc(net.tcp_rmem || '--').replace(/\t/g, ' / ')}</strong></div>
      <div><span>tcp_wmem</span><strong>${esc(net.tcp_wmem || '--').replace(/\t/g, ' / ')}</strong></div>`;

    const vm = s.vm;
    if (!state.dirtySliders.has('vm')) {
      $('vmSwapSlider').value = vm.swappiness; $('vmSwapVal').textContent = vm.swappiness;
      $('vmPcSlider').value = vm.page_cluster; $('vmPcVal').textContent = vm.page_cluster;
      $('vmDbgSlider').value = vm.dirty_background_ratio; $('vmDbgVal').textContent = `${vm.dirty_background_ratio}%`;
      $('vmDrSlider').value = vm.dirty_ratio; $('vmDrVal').textContent = `${vm.dirty_ratio}%`;
      const vfs = vm.vfs_cache_pressure != null ? vm.vfs_cache_pressure : 100;
      $('vmVfsSlider').value = vfs; $('vmVfsVal').textContent = vfs;
    }
  }

  function renderSettings(s) {
    $('cfgSafeBoot').checked = !!s.config.apply_safe_on_boot;
    $('cfgOcBoot').checked = !!s.config.apply_oc_on_boot;
    const guardCount = Number(s.config.boot_guard_count) || 0;
    const guardLatched = !!s.config.boot_notice;
    const guardBlocked = guardLatched || guardCount >= 2;
    $('bootGuardPill').textContent = guardLatched ? 'Guard: LATCHED' : `Guard: ${guardCount} / 2`;
    $('bootGuardPill').className = `pill ${guardBlocked ? 'pill-danger' : 'pill-emerald'}`;
    $('cfgOcBoot').title = guardBlocked ? 'Reset the guard before re-enabling risky boot apply.' : '';
  }

  /* ---------------- Portable CPU / GPU Presets ---------------- */
  function loadPresetStore() {
    let stored = [];
    try {
      const parsed = JSON.parse(localStorage.getItem(PS.STORAGE_KEY) || '[]');
      if (Array.isArray(parsed)) stored = parsed;
    } catch (_) {
      toast('Saved preset data was invalid; built-in starters are still available.', 'err');
    }
    const seenIds = new Set();
    let migrated = false;
    state.customPresets = [];
    stored.slice(0, 50).forEach((raw) => {
      const result = PS.normalizePreset(raw, { builtIn: false });
      if (!result.ok) return;
      result.preset.builtIn = false;
      if (result.migrated) {
        result.preset.migratedFromVersion = 1;
        migrated = true;
      }
      if (seenIds.has(result.preset.id)) result.preset.id = PS.makeId();
      seenIds.add(result.preset.id);
      state.customPresets.push(result.preset);
    });
    if (migrated) {
      try { localStorage.setItem(PS.STORAGE_KEY, JSON.stringify(state.customPresets)); } catch (_) {}
    }
    try { state.activePresetId = localStorage.getItem(PS.ACTIVE_KEY) || null; } catch (_) { state.activePresetId = null; }
    if (state.activePresetId && !findPreset(state.activePresetId)) state.activePresetId = null;
    state.selectedPresetId = state.activePresetId || 'starter-a';
  }

  function saveCustomPresets() {
    try {
      localStorage.setItem(PS.STORAGE_KEY, JSON.stringify(state.customPresets));
      return true;
    } catch (_) {
      toast('WebView storage is unavailable; this preset is kept for the current session only.', 'err');
      return false;
    }
  }

  function allPresets() { return PS.BUILT_IN_PRESETS.concat(state.customPresets); }
  function findPreset(id) { return allPresets().find((preset) => preset.id === id) || null; }

  function uniqueNameWithSet(base, used) {
    const clean = String(base || 'My preset').trim().slice(0, PS.MAX_NAME) || 'My preset';
    if (!used.has(clean.toLowerCase())) return clean;
    let index = 2;
    while (true) {
      const suffix = ` ${index}`;
      const candidate = clean.slice(0, PS.MAX_NAME - suffix.length) + suffix;
      if (!used.has(candidate.toLowerCase())) return candidate;
      index++;
    }
  }

  function uniquePresetName(base, ignoreId) {
    const used = new Set(allPresets()
      .filter((preset) => preset.id !== ignoreId)
      .map((preset) => preset.name.toLowerCase()));
    return uniqueNameWithSet(base, used);
  }

  function setPresetView(view) {
    state.presetView = view;
    $('presetLibraryView').classList.toggle('hidden', view !== 'library');
    $('presetEditorView').classList.toggle('hidden', view !== 'editor');
    $('presetTransferView').classList.toggle('hidden', view !== 'transfer');
    if (view !== 'library') {
      state.presetConfirmation = null;
      renderPresetConfirmation();
    }
  }

  function signedNumber(value) {
    const number = Number(value) || 0;
    const rounded = Math.round(number * 100) / 100;
    return `${rounded > 0 ? '+' : ''}${rounded}`;
  }

  function presetModePill(label, modes, tone) {
    return `<span class="pill pill-${tone}">${esc(label)} ${esc(modes.length ? modes.join(' + ') : 'stock')}</span>`;
  }

  function renderPresetCard(preset) {
    const v = preset.values;
    const cpuModes = [];
    const gpuModes = [];
    if (v.cpuLittleMHz > 0 || v.cpuBigMHz > 0) cpuModes.push('OC');
    const eemOffsets = [v.eemOffset0, v.eemOffset1, v.eemOffset2, v.eemOffset3];
    if (eemOffsets.some((value) => value < 0)) cpuModes.push('UV');
    else if (eemOffsets.some((value) => value > 0) || v.cpuLittleMv > 0 || v.cpuBigMv > 0) cpuModes.push('+V');
    if (v.gpuMHz > 0) gpuModes.push('OC');
    if (v.gpuOffsetSteps < 0) gpuModes.push('UV');
    else if (v.gpuOffsetSteps > 0 || v.gpuMv > 0) gpuModes.push('+V');
    const avatar = preset.id === 'starter-a' ? 'A' : preset.id === 'starter-b' ? 'B' : (preset.name.trim().charAt(0).toUpperCase() || 'P');
    const selected = state.selectedPresetId === preset.id;
    const lastApplied = state.activePresetId === preset.id;
    const littleClock = v.cpuLittleMHz > 0 ? `${v.cpuLittleMHz} MHz` : 'Stock · 2000 MHz';
    const bigClock = v.cpuBigMHz > 0 ? `${v.cpuBigMHz} MHz` : 'Stock · 2200 MHz';
    const gpuClock = v.gpuMHz > 0 ? `${v.gpuMHz} MHz` : 'Stock · 1100 MHz';
    return `<article class="preset-card ${selected ? 'selected' : ''}" data-preset-id="${esc(preset.id)}">
      <div class="preset-card-header">
        <span class="preset-avatar" aria-hidden="true">${esc(avatar)}</span>
        <div class="preset-card-title"><h3>${esc(preset.name)}</h3><p>${esc(preset.description || 'Custom CPU/GPU tuning recipe.')}</p></div>
      </div>
      <div class="preset-card-badges">
        <span class="pill pill-muted">${preset.builtIn ? 'Starter' : 'Custom'}</span>
        ${presetModePill('CPU', cpuModes, cpuModes.includes('UV') ? 'emerald' : 'crimson')}
        ${presetModePill('GPU', gpuModes, gpuModes.includes('UV') ? 'emerald' : 'amber')}
        ${v.ttjFloorC > 0 ? `<span class="pill pill-cyan">TTJ ${v.ttjFloorC} °C</span>` : ''}
        ${preset.migratedFromVersion ? '<span class="pill pill-amber">Migrated · review</span>' : ''}
        ${lastApplied ? '<span class="pill pill-emerald">Last applied</span>' : ''}
      </div>
      <div class="preset-values">
        <div class="preset-value"><span>CPU clocks</span><strong>${esc(littleClock)} / ${esc(bigClock)}</strong><small>Little / big · row floors ${v.cpuLittleMv || 'auto'} / ${v.cpuBigMv || 'auto'} mV</small></div>
        <div class="preset-value"><span>EEM offsets · banks 0–3</span><strong>${eemOffsets.map((value) => esc(signedNumber(value))).join(' · ')}</strong><small>Clamps ${[v.eemClamp0, v.eemClamp1, v.eemClamp2, v.eemClamp3].map((value) => esc(signedNumber(value))).join(' · ')} steps</small></div>
        <div class="preset-value"><span>GPU</span><strong>${esc(gpuClock)} · ${esc(signedNumber(v.gpuOffsetSteps))} steps</strong><small>Top-row ${v.gpuMv > 0 ? esc(v.gpuMv + ' mV') : 'default'} · ${esc(signedNumber(v.gpuOffsetSteps * 6.25))} mV global</small></div>
        <div class="preset-value"><span>TTJ thermal floor</span><strong>${v.ttjFloorC > 0 ? `${v.ttjFloorC} °C` : 'Stock / automatic'}</strong><small>Review temperatures after every apply</small></div>
      </div>
      <p class="preset-card-footnote">0 clock/EEM/floor = stock or automatic · negative EEM/GPU steps = undervolt · 16 values total</p>
      <div class="preset-card-actions">
        <button class="btn btn-primary preset-apply-btn" data-preset-action="apply" data-preset-id="${esc(preset.id)}" aria-label="Apply ${esc(preset.name)}">Apply</button>
        <button class="btn btn-ghost" data-preset-action="edit" data-preset-id="${esc(preset.id)}">${preset.builtIn ? 'Duplicate' : 'Edit'}</button>
        <button class="btn btn-ghost" data-preset-action="export" data-preset-id="${esc(preset.id)}">Export</button>
        ${preset.builtIn ? '' : `<button class="btn btn-danger" data-preset-action="delete" data-preset-id="${esc(preset.id)}">Delete</button>`}
      </div>
    </article>`;
  }

  function renderPresetLibrary() {
    if (state.selectedPresetId && !findPreset(state.selectedPresetId)) state.selectedPresetId = 'starter-a';
    $('builtInPresetGrid').innerHTML = PS.BUILT_IN_PRESETS.map(renderPresetCard).join('');
    $('customPresetGrid').innerHTML = state.customPresets.map(renderPresetCard).join('');
    $('customPresetCount').textContent = `${state.customPresets.length} saved`;
    $('presetCountPill').textContent = `${PS.BUILT_IN_PRESETS.length} starters${state.customPresets.length ? ` · ${state.customPresets.length} saved` : ''}`;
    $('emptyCustomPresets').classList.toggle('hidden', state.customPresets.length > 0);
    const migrated = state.customPresets.filter((preset) => preset.migratedFromVersion);
    $('presetMigrationNotice').classList.toggle('hidden', migrated.length === 0);
    $('presetMigrationText').textContent = migrated.length
      ? `${migrated.length} saved preset${migrated.length === 1 ? '' : 's'} came from schema v1. New EEM banks/clamps and TTJ floor are 0 until you review them; open Edit or Apply to inspect the full recipe.`
      : '';
  }

  function updatePresetAvailability(s) {
    const box = $('presetAvailability');
    const notes = [];
    if (!s || !s.cpu_oc || !s.cpu_oc.available) notes.push('helioz_cpu_oc is not detected; CPU clock/row-voltage values cannot be applied.');
    if (!s || !s.gpu || !s.gpu.available) notes.push('The Helios GPU interface is not detected; GPU values cannot be applied.');
    if (!s || !s.eem || !s.eem.available) notes.push('cpuhvfs.ko is not detected; EEM offsets and clamps cannot be applied. Thermal and other available interfaces are still checked independently.');
    if (!s || !s.thermal || !s.thermal.ttj_floor_available) notes.push('ttj_floor_mc is not detected; presets with a nonzero TTJ floor cannot be applied.');
    box.textContent = notes.join(' ');
    box.classList.toggle('hidden', notes.length === 0);
  }

  function renderPresets(s) {
    updatePresetAvailability(s);
    if (state.presetView === 'library') renderPresetLibrary();
    renderPresetConfirmation();
  }

  function renderPresetConfirmation() {
    const bar = $('presetConfirmBar');
    const confirmation = state.presetConfirmation;
    const preset = confirmation ? findPreset(confirmation.id) : null;
    if (!confirmation || !preset || state.presetView !== 'library') {
      bar.classList.add('hidden');
      return;
    }
    const deleting = confirmation.action === 'delete';
    $('presetConfirmTitle').textContent = deleting ? `Delete “${preset.name}”?` : `Apply “${preset.name}”?`;
    $('presetConfirmText').textContent = deleting
      ? 'This removes the saved recipe from this WebView. It does not change current kernel values.'
      : `All ${PS.FIELDS.length} CPU/GPU/EEM/thermal values will be written${preset.migratedFromVersion ? ', including migrated and newly added controls. Review every EEM clamp/offset and the TTJ floor before continuing' : ''}. Clocks briefly return to stock during the voltage transition. Verify readback and temperatures afterward.`;
    const button = $('btnConfirmPreset');
    button.textContent = deleting ? 'Confirm delete' : 'Confirm apply';
    button.className = `btn btn-sm ${deleting ? 'btn-danger' : 'btn-primary'}`;
    bar.classList.remove('hidden');
  }

  function requestPresetConfirmation(action, id) {
    const preset = findPreset(id);
    if (!preset) return;
    state.selectedPresetId = id;
    state.presetConfirmation = { action, id };
    setPresetView('library');
    renderPresetLibrary();
    renderPresetConfirmation();
    $('presetConfirmBar').scrollIntoView({ block: 'nearest' });
  }

  function showPresetEditorError(message) {
    const box = $('presetEditorError');
    box.textContent = message || '';
    box.classList.toggle('hidden', !message);
  }

  function presetFieldHtml(field, values) {
    const range = field.nonzeroMin != null ? `0 or ${field.nonzeroMin}–${field.max}` : `${field.min}–${field.max}`;
    const label = field.group === 'eem' ? `${field.kind === 'offset' ? 'Offset' : 'Clamp'} · bank ${field.bank}` : field.label;
    return `<label class="preset-number-field" for="preset-field-${field.key}">
      <span class="preset-number-head">${esc(label)}<span>${esc(range)}</span></span>
      <span class="preset-number-wrap">
        <input id="preset-field-${field.key}" data-preset-field="${field.key}" type="number" inputmode="${field.integer ? 'numeric' : 'decimal'}" min="${field.min}" max="${field.max}" step="${field.step}" value="${esc(values[field.key])}" title="${esc(field.help)}">
        <span>${esc(field.unit)}</span>
      </span>
      ${field.group === 'eem' ? '' : `<small>${esc(field.help)}</small>`}
    </label>`;
  }

  function renderPresetFields(values) {
    const containers = { cpu: 'cpuPresetFields', gpu: 'gpuPresetFields', thermal: 'thermalPresetFields' };
    PS.FIELDS.filter((field) => field.group !== 'eem').forEach((field) => {
      $(containers[field.group]).insertAdjacentHTML('beforeend', presetFieldHtml(field, values));
    });
    PS.EEM_BANK_NAMES.forEach((bankName, bank) => {
      const fields = PS.FIELDS.filter((field) => field.group === 'eem' && field.bank === bank);
      $('eemPresetFields').insertAdjacentHTML('beforeend', `<section class="eem-preset-bank">
        <div class="eem-preset-bank-head"><span>Bank ${bank}</span><strong>${esc(bankName)}</strong></div>
        ${fields.map((field) => presetFieldHtml(field, values)).join('')}
      </section>`);
    });
  }

  function openPresetEditor(id) {
    const existing = id ? findPreset(id) : null;
    let values = PS.stockValues();
    let name = uniquePresetName('My preset');
    let description = '';
    let editingId = null;
    let title = 'Create preset';
    if (existing) {
      values = PS.copyValues(existing.values);
      description = existing.description;
      if (existing.builtIn) {
        name = uniquePresetName(`${existing.name} copy`);
        title = 'Duplicate starter';
      } else {
        name = existing.name;
        editingId = existing.id;
        title = 'Edit preset';
      }
    }
    state.editingPresetId = editingId;
    state.selectedPresetId = existing ? existing.id : state.selectedPresetId;
    $('presetEditorTitle').textContent = title;
    $('presetNameInput').value = name;
    $('presetDescriptionInput').value = description;
    $('btnSavePreset').textContent = editingId ? 'Save changes' : 'Save preset';
    $('cpuPresetFields').innerHTML = '';
    $('gpuPresetFields').innerHTML = '';
    $('eemPresetFields').innerHTML = '';
    $('thermalPresetFields').innerHTML = '';
    renderPresetFields(values);
    $('presetEditorMigration').classList.toggle('hidden', !existing || !existing.migratedFromVersion);
    showPresetEditorError('');
    setPresetView('editor');
  }

  function captureCurrentPresetValues() {
    if (!state.status) return toast('Telemetry is still loading; try again in a moment.', 'err');
    const values = PS.fromStatus(state.status);
    $('cpuPresetFields').innerHTML = '';
    $('gpuPresetFields').innerHTML = '';
    $('eemPresetFields').innerHTML = '';
    $('thermalPresetFields').innerHTML = '';
    renderPresetFields(values);
    const checked = PS.validateValues(values);
    showPresetEditorError(checked.ok ? '' : `Captured values need review: ${checked.message}`);
    toast(checked.ok ? 'Current values captured; review before saving.' : 'Current values captured, but one value needs review.', checked.ok ? 'ok' : 'err');
  }

  function savePresetFromEditor() {
    const values = {};
    PS.FIELDS.forEach((field) => {
      const input = $(`preset-field-${field.key}`);
      values[field.key] = input ? input.value : '';
    });
    const result = PS.normalizePreset({
      name: $('presetNameInput').value,
      description: $('presetDescriptionInput').value,
      values
    }, { id: state.editingPresetId || PS.makeId(), builtIn: false });
    if (!result.ok) return showPresetEditorError(result.message);
    const duplicate = allPresets().some((preset) => preset.id !== state.editingPresetId && preset.name.toLowerCase() === result.preset.name.toLowerCase());
    if (duplicate) return showPresetEditorError('Another preset already uses this name.');
    if (!state.editingPresetId && state.customPresets.length >= 50) return showPresetEditorError('The library is full (50 custom presets maximum).');
    if (state.editingPresetId) {
      const index = state.customPresets.findIndex((preset) => preset.id === state.editingPresetId);
      if (index < 0) return showPresetEditorError('This custom preset no longer exists.');
      state.customPresets[index] = result.preset;
    } else {
      state.customPresets.push(result.preset);
    }
    saveCustomPresets();
    state.selectedPresetId = result.preset.id;
    state.editingPresetId = null;
    setPresetView('library');
    renderPresetLibrary();
    toast(`Preset “${result.preset.name}” saved. It has not been applied.`, 'ok');
  }

  function openPresetExport(id) {
    state.presetTransferMode = 'export';
    if (id && findPreset(id)) state.selectedPresetId = id;
    setPresetView('transfer');
    $('presetTransferTitle').textContent = 'Export preset';
    $('presetTransferDescription').textContent = 'Download a portable recipe or copy its validated JSON. Exporting never applies tuning.';
    $('presetExportOptions').classList.remove('hidden');
    $('presetImportOptions').classList.add('hidden');
    $('btnRunPresetImport').classList.add('hidden');
    const select = $('presetExportSelect');
    select.innerHTML = allPresets().map((preset) => `<option value="${esc(preset.id)}">${esc(preset.name)}${preset.builtIn ? ' · Starter' : ' · Custom'}</option>`).join('');
    select.value = findPreset(state.selectedPresetId) ? state.selectedPresetId : 'starter-a';
    $('presetJsonBox').readOnly = true;
    updatePresetExportText();
  }

  function updatePresetExportText() {
    if (state.presetTransferMode !== 'export') return;
    const preset = findPreset($('presetExportSelect').value);
    if (!preset) return;
    state.selectedPresetId = preset.id;
    try {
      $('presetJsonBox').value = JSON.stringify(PS.exportPayload(preset), null, 2);
    } catch (error) {
      $('presetJsonBox').value = '';
      toast(`Export failed: ${error.message}`, 'err');
    }
  }

  function openPresetImport() {
    state.presetTransferMode = 'import';
    setPresetView('transfer');
    $('presetTransferTitle').textContent = 'Import preset';
    $('presetTransferDescription').textContent = 'Choose a .json file or paste its contents. Imports are saved as custom presets and are never applied automatically.';
    $('presetExportOptions').classList.add('hidden');
    $('presetImportOptions').classList.remove('hidden');
    $('btnRunPresetImport').classList.remove('hidden');
    $('presetFileInput').value = '';
    $('presetJsonBox').readOnly = false;
    $('presetJsonBox').value = '';
  }

  function downloadPresetJson() {
    const text = $('presetJsonBox').value;
    const preset = findPreset($('presetExportSelect').value);
    if (!text || !preset) return toast('There is no preset JSON to download.', 'err');
    try {
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const safeName = preset.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'helios-preset';
      link.href = url;
      link.download = `${safeName}.helios.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Download requested. If WebView blocks it, use Copy JSON below.', 'ok');
    } catch (_) {
      toast('Download is blocked in this WebView; use Copy JSON instead.', 'err');
    }
  }

  const memoryUi = {
    editing: { swapin_cma: false, lowfile_dump: false, kswapd: false },
    last: null,
    report: '',
    generating: false,
    forceSync: false
  };

  function memoryStatusLabel(ok, available, unavailableText = 'Unavailable', writable = true) {
    if (!available) return unavailableText;
    if (!writable) return 'Read-only';
    return ok ? 'OK' : 'Read error';
  }

  function setPill(id, text, good, warn = false) {
    const pill = $(id);
    if (!pill) return;
    pill.textContent = text;
    pill.classList.toggle('pill-emerald', Boolean(good));
    pill.classList.toggle('pill-amber', Boolean(warn));
    pill.classList.toggle('pill-muted', !good && !warn);
  }

  function syncMemoryDirtyFlags() {
    const m = memoryUi.last || {};
    const canonicalMask = $('kswapdMaskInput').value.trim().replace(/^0x/i, '').replace(/^0+(?=[0-9a-fA-F])/, '').toUpperCase();
    memoryUi.editing.swapin_cma = document.activeElement === $('mmSwapinSelect') || Boolean(m.swapin_cma_available && $('mmSwapinSelect').value !== m.swapin_cma);
    memoryUi.editing.lowfile_dump = document.activeElement === $('mmLowfileSelect') || Boolean(m.lowfile_dump_available && $('mmLowfileSelect').value !== m.lowfile_dump);
    memoryUi.editing.kswapd = document.activeElement === $('kswapdMaskInput') || Boolean(m.kswapd_mask && canonicalMask !== m.kswapd_mask);
  }

  function updateMatrixRow(key, available, active) {
    const row = document.querySelector(`.matrix-row[data-check="${key}"]`);
    if (!row) return;
    row.dataset.available = String(Boolean(available));
    row.dataset.active = String(Boolean(available && active));
    const pill = row.querySelector('.matrix-state');
    if (pill) {
      pill.textContent = !available ? 'Unavailable' : (active ? 'Active' : 'Off');
      pill.className = `pill matrix-state ${available && active ? 'pill-emerald' : (available ? 'pill-muted' : 'pill-amber')}`;
    }
  }

  function applyMemoryToMatrix() {
    const m = state.status.memory;
    if (!m) return;
    updateMatrixRow('mmSwapin', m.swapin_cma_available, m.swapin_cma === 'Y');
    updateMatrixRow('mmLowfile', m.lowfile_dump_available, m.lowfile_dump === 'Y');
    updateMatrixRow('kswapdHelios', m.kswapd_available && m.kswapd_read_complete, m.kswapd_mask === 'FF');
    const rows = Array.from(document.querySelectorAll('#featureMatrix .matrix-row'));
    const active = rows.filter((row) => row.dataset.available !== 'false' && row.dataset.active === 'true').length;
    const unavailable = rows.filter((row) => row.dataset.available === 'false').length;
    $('matrixSummary').textContent = `${active}/${rows.length} active${unavailable ? ` · ${unavailable} unavailable` : ''}`;
  }

  function renderMemoryStatus(m) {
    if (!m) return;
    memoryUi.last = m;
    const forceSync = memoryUi.forceSync;
    memoryUi.forceSync = false;
    if (forceSync) {
      memoryUi.editing.swapin_cma = false;
      memoryUi.editing.lowfile_dump = false;
      memoryUi.editing.kswapd = false;
    } else {
      syncMemoryDirtyFlags();
    }
    const swapAvailable = Boolean(m.swapin_cma_available);
    const lowfileAvailable = Boolean(m.lowfile_dump_available);
    const mmAvailable = Boolean(m.helioz_mm_available);
    const affinityAvailable = Boolean(m.kswapd_available);
    const affinityComplete = Boolean(m.kswapd_read_complete);
    const maskAvailable = affinityAvailable && affinityComplete && Boolean(m.kswapd_mask);
    const tasksetAvailable = Boolean(m.taskset_available);
    const reportAvailable = Boolean(m.memreport_available);

    $('memorySummary').innerHTML = [
      ['Helios swapin_cma default', 'Y', 'Kernel change; new swap-in may use CMA'],
      ['Stock swapin_cma default', m.stock_defaults ? m.stock_defaults.swapin_cma : 'N', 'Does not move existing CMA pages'],
      ['Helios lowfile_dump default', 'N', 'Per-process reclaim dumping off'],
      ['Stock lowfile_dump default', m.stock_defaults ? m.stock_defaults.lowfile_dump : 'Y', 'Can print every process during reclaim'],
      ['Helios kswapd default', 'FF · CPUs 0-7', 'All eight cores; power/scheduling impact unverified'],
      ['Stock kswapd default', '3F · CPUs 0-5', 'Six Cortex-A55 cores']
    ].map(([label, value, note]) => `<div><span>${esc(label)}</span><strong>${esc(value)}</strong><p class="muted tiny">${esc(note)}</p></div>`).join('');

    setPill('memoryAvailability', mmAvailable || affinityAvailable || reportAvailable ? 'Available interfaces shown' : 'No Memory interfaces', mmAvailable || affinityAvailable || reportAvailable);
    $('memoryUnavailable').classList.toggle('hidden', mmAvailable);
    setPill('heliozMmAvailability', mmAvailable ? (swapAvailable && lowfileAvailable ? '2 nodes found' : 'Partial interface') : 'helioz_mm absent', mmAvailable, mmAvailable && (!swapAvailable || !lowfileAvailable));
    const swapValid = m.swapin_cma === 'Y' || m.swapin_cma === 'N';
    const lowfileValid = m.lowfile_dump === 'Y' || m.lowfile_dump === 'N';
    const swapWritable = m.swapin_cma_writable === true;
    const lowfileWritable = m.lowfile_dump_writable === true;
    setPill('mmSwapinState', memoryStatusLabel(swapValid, swapAvailable, 'Node absent', swapWritable), swapAvailable && swapWritable && swapValid, swapAvailable && (!swapWritable || !swapValid));
    setPill('mmLowfileState', memoryStatusLabel(lowfileValid, lowfileAvailable, 'Node absent', lowfileWritable), lowfileAvailable && lowfileWritable && lowfileValid, lowfileAvailable && (!lowfileWritable || !lowfileValid));
    $('mmSwapinSelect').disabled = !swapAvailable || !swapWritable;
    $('mmLowfileSelect').disabled = !lowfileAvailable || !lowfileWritable;
    document.querySelectorAll('[data-mm-flag]').forEach((button) => {
      button.disabled = button.dataset.mmFlag === 'swapin_cma' ? (!swapAvailable || !swapWritable) : (!lowfileAvailable || !lowfileWritable);
    });
    if ((forceSync || !memoryUi.editing.swapin_cma) && swapAvailable) $('mmSwapinSelect').value = m.swapin_cma === 'N' ? 'N' : 'Y';
    if ((forceSync || !memoryUi.editing.lowfile_dump) && lowfileAvailable) $('mmLowfileSelect').value = m.lowfile_dump === 'Y' ? 'Y' : 'N';

    setPill('kswapdAvailability', !affinityAvailable ? 'kswapd not found' : (!affinityComplete ? 'Partial thread read' : (!tasksetAvailable ? 'Read-only · taskset absent' : 'Live affinity')), affinityAvailable && affinityComplete && tasksetAvailable, affinityAvailable && (!affinityComplete || !tasksetAvailable));
    $('kswapdMaskInput').disabled = !affinityComplete || !tasksetAvailable;
    $('btnApplyKswapd').disabled = !affinityComplete || !tasksetAvailable;
    document.querySelectorAll('[data-kswapd-preset]').forEach((button) => { button.disabled = !affinityComplete || !tasksetAvailable; });
    if ((forceSync || !memoryUi.editing.kswapd) && maskAvailable) $('kswapdMaskInput').value = m.kswapd_mask;
    const threads = Array.isArray(m.kswapd_threads) ? m.kswapd_threads : [];
    let threadMarkup = threads.length ? threads.map((thread) => `<div class="memory-thread-row"><span><strong>${esc(thread.name || 'kswapd')}</strong> <code>PID ${esc(thread.pid || '?')}</code></span><span>CPUs <strong>${esc(thread.cpus_allowed || 'unknown')}</strong></span><span>mask <code>${esc(thread.cpus_allowed_mask || '?')}</code></span></div>`).join('') : '<p class="muted small">No readable kswapd threads.</p>';
    if (affinityAvailable && !affinityComplete) threadMarkup += '<p class="inline-warn">Only some kswapd threads could be read. Apply is disabled; no common mask is assumed. Verify every thread before retrying.</p>';
    $('kswapdThreads').innerHTML = threadMarkup;

    setPill('memreportAvailability', reportAvailable ? 'Read-only · explicit generation' : 'Script absent', reportAvailable);
    $('btnGenerateMemreport').disabled = !reportAvailable || memoryUi.generating;
    applyMemoryToMatrix();
  }

  async function applyMemoryFlag(flag) {
    const select = flag === 'swapin_cma' ? $('mmSwapinSelect') : $('mmLowfileSelect');
    await execAndRefresh('set-helioz-mm', flag, select.value);
  }

  async function applyKswapdMask() {
    const raw = $('kswapdMaskInput').value.trim();
    const res = await execAndRefresh('set-kswapd-cpus', raw);
    if (res && res.ok) $('kswapdMaskInput').value = res.applied || raw;
  }

  async function restoreMemoryProfile(profile) {
    const button = profile === 'helios' ? $('btnMemoryHelios') : $('btnMemoryStock');
    if (button.disabled) return;
    button.disabled = true;
    try {
      await execAndRefresh('restore-memory', profile, 'required');
    } finally {
      button.disabled = false;
    }
  }

  async function generateMemreport() {
    if (memoryUi.generating) return;
    const m = memoryUi.last || state.status.memory || {};
    if (!m.memreport_available) return toast('The bundled memreport script is unavailable.', 'err');
    memoryUi.generating = true;
    $('btnGenerateMemreport').disabled = true;
    $('memreportStatus').textContent = 'Generating read-only report… this can take up to 60 seconds. No background collection started.';
    try {
      const res = await bridge.call('memreport');
      if (!res.ok) {
        $('memreportStatus').textContent = `Report failed: ${res.message || 'unknown error'}`;
        toast('Report generation failed; see the report status for details.', 'err');
        return;
      }
      memoryUi.report = String(res.report || '');
      $('memreportBox').value = memoryUi.report;
      $('memreportStatus').textContent = `Read-only report generated (${memoryUi.report.length.toLocaleString()} characters). ${res.privacy_warning || 'Review before sharing.'}`;
      toast('Report generated · review before sharing.', 'ok');
    } finally {
      memoryUi.generating = false;
      $('btnGenerateMemreport').disabled = !(memoryUi.last && memoryUi.last.memreport_available);
    }
  }

  async function copyMemreport() {
    const box = $('memreportBox');
    if (!box.value) return toast('Generate a report before copying.', 'err');
    let copied = false;
    try {
      await navigator.clipboard.writeText(box.value);
      copied = true;
    } catch (_) {
      try { box.focus(); box.select(); copied = document.execCommand('copy'); } catch (__) { copied = false; }
    }
    toast(copied ? 'Report copied. Check that you intended to share its contents.' : 'Clipboard blocked; select the report and copy manually.', copied ? 'ok' : 'err');
  }

  function downloadMemreport() {
    const box = $('memreportBox');
    if (!box.value) return toast('Generate a report before downloading.', 'err');
    try {
      const blob = new Blob([box.value], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `helios-memreport-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Download requested. If WebView blocks it, use Copy report.', 'ok');
    } catch (_) {
      toast('Download is blocked in this WebView; use Copy report instead.', 'err');
    }
  }

  function clearMemreport() {
    memoryUi.report = '';
    $('memreportBox').value = '';
    $('memreportStatus').textContent = 'Report cleared from this page. No data was uploaded or shared.';
    toast('Report cleared locally.', 'ok');
  }

  function bindMemoryEvents() {
    const mmSwap = $('mmSwapinSelect'), mmLow = $('mmLowfileSelect'), kMask = $('kswapdMaskInput');
    mmSwap.addEventListener('focus', () => { memoryUi.editing.swapin_cma = true; });
    mmLow.addEventListener('focus', () => { memoryUi.editing.lowfile_dump = true; });
    kMask.addEventListener('focus', () => { memoryUi.editing.kswapd = true; });
    mmSwap.addEventListener('change', () => { memoryUi.editing.swapin_cma = true; });
    mmLow.addEventListener('change', () => { memoryUi.editing.lowfile_dump = true; });
    kMask.addEventListener('input', () => { memoryUi.editing.kswapd = true; });
    document.querySelectorAll('[data-mm-flag]').forEach((button) => button.addEventListener('click', () => applyMemoryFlag(button.dataset.mmFlag)));
    document.querySelectorAll('[data-kswapd-preset]').forEach((button) => button.addEventListener('click', () => {
      kMask.value = button.dataset.kswapdPreset;
      memoryUi.editing.kswapd = true;
    }));
    $('btnApplyKswapd').addEventListener('click', applyKswapdMask);
    $('btnMemoryHelios').addEventListener('click', () => restoreMemoryProfile('helios'));
    $('btnMemoryStock').addEventListener('click', () => restoreMemoryProfile('stock'));
    $('btnGenerateMemreport').addEventListener('click', generateMemreport);
    $('btnCopyMemreport').addEventListener('click', copyMemreport);
    $('btnDownloadMemreport').addEventListener('click', downloadMemreport);
    $('btnClearMemreport').addEventListener('click', clearMemreport);
  }

  async function copyPresetJson() {
    const box = $('presetJsonBox');
    if (!box.value) return toast('There is no preset JSON to copy.', 'err');
    let copied = false;
    try {
      await navigator.clipboard.writeText(box.value);
      copied = true;
    } catch (_) {
      try {
        box.focus();
        box.select();
        copied = document.execCommand('copy');
      } catch (__) { copied = false; }
    }
    toast(copied ? 'Preset JSON copied.' : 'Clipboard blocked; select the JSON and copy it manually.', copied ? 'ok' : 'err');
  }

  function runPresetImport() {
    try {
      const imported = PS.parseImport($('presetJsonBox').value);
      const migratedCount = imported.filter((preset) => preset.migratedFromVersion).length;
      if (state.customPresets.length + imported.length > 50) throw new Error('The library can hold at most 50 custom presets.');
      const used = new Set(allPresets().map((preset) => preset.name.toLowerCase()));
      imported.forEach((preset) => {
        preset.name = uniqueNameWithSet(preset.name, used);
        used.add(preset.name.toLowerCase());
        preset.builtIn = false;
      });
      state.customPresets = state.customPresets.concat(imported);
      saveCustomPresets();
      state.selectedPresetId = imported[0].id;
      setPresetView('library');
      renderPresetLibrary();
      toast(`${imported.length} preset${imported.length === 1 ? '' : 's'} imported and saved. Nothing was applied.${migratedCount ? ` Review ${migratedCount} migrated preset${migratedCount === 1 ? '' : 's'} before applying.` : ''}`, migratedCount ? 'err' : 'ok');
    } catch (error) {
      toast(`Import failed: ${error.message}`, 'err');
    }
  }

  function presetApplyProblem(preset, s) {
    const v = preset.values;
    const eemValues = [v.eemOffset0, v.eemOffset1, v.eemOffset2, v.eemOffset3, v.eemClamp0, v.eemClamp1, v.eemClamp2, v.eemClamp3];
    if (eemValues.some((value) => value !== 0) && (!s || !s.eem || !s.eem.available)) {
      return `${preset.name} uses EEM offsets or clamps, but cpuhvfs.ko (/proc/eem) is unavailable.`;
    }
    const cpuOc = [v.cpuLittleMHz, v.cpuBigMHz, v.cpuLittleMv, v.cpuBigMv].some((value) => value !== 0);
    if (cpuOc && (!s || !s.cpu_oc || !s.cpu_oc.available)) return `${preset.name} needs the unavailable helioz_cpu_oc interface.`;
    const gpuOc = [v.gpuOffsetSteps, v.gpuMHz, v.gpuMv].some((value) => value !== 0);
    if (gpuOc && (!s || !s.gpu || !s.gpu.available)) return `${preset.name} needs the unavailable Helios GPU interface.`;
    if (v.ttjFloorC !== 0 && (!s || !s.thermal || !s.thermal.ttj_floor_available)) return `${preset.name} needs the unavailable ttj_floor_mc thermal interface.`;
    if (!s) return 'Telemetry is still loading; try again in a moment.';
    return '';
  }

  async function executePreset(id) {
    const preset = findPreset(id);
    if (!preset || state.cmdInFlight) return;
    const problem = presetApplyProblem(preset, state.status);
    if (problem) {
      state.presetConfirmation = null;
      renderPresetConfirmation();
      return toast(problem, 'err');
    }
    let args;
    try { args = PS.toCommandArgs(preset); } catch (error) { return toast(error.message, 'err'); }
    state.selectedPresetId = id;
    const result = await execAndRefresh('apply-tuning-preset', ...args);
    state.presetConfirmation = null;
    if (result && result.ok) {
      state.activePresetId = id;
      try { localStorage.setItem(PS.ACTIVE_KEY, id); } catch (_) {}
    }
    setPresetView('library');
    renderPresetLibrary();
    renderPresetConfirmation();
  }

  function confirmPresetAction() {
    const confirmation = state.presetConfirmation;
    if (!confirmation) return;
    if (confirmation.action === 'apply') return executePreset(confirmation.id);
    if (confirmation.action === 'delete') {
      const preset = findPreset(confirmation.id);
      if (!preset || preset.builtIn) return;
      state.customPresets = state.customPresets.filter((item) => item.id !== preset.id);
      if (state.activePresetId === preset.id) {
        state.activePresetId = null;
        try { localStorage.removeItem(PS.ACTIVE_KEY); } catch (_) {}
      }
      if (state.selectedPresetId === preset.id) state.selectedPresetId = 'starter-a';
      state.presetConfirmation = null;
      saveCustomPresets();
      renderPresetLibrary();
      renderPresetConfirmation();
      toast(`Preset “${preset.name}” deleted. Kernel values were not changed.`, 'ok');
    }
  }

  function handlePresetAction(action, id) {
    state.selectedPresetId = id;
    if (action === 'apply' || action === 'delete') requestPresetConfirmation(action, id);
    else if (action === 'edit') openPresetEditor(id);
    else if (action === 'export') openPresetExport(id);
  }

  /* ---------------- Event Binding ---------------- */
  function bindEvents() {
    document.querySelectorAll('.nav-item').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    document.querySelectorAll('[data-tab-jump]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tabJump)));
    $('btnRefresh').addEventListener('click', () => refresh(false, true));
    $('btnTheme').addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem('helios_theme', next); } catch (_) {}
    });

    // Preview mode toggles
    $('simToggleEem').addEventListener('change', (e) => { bridge.setSimFlags({ eemLoaded: e.target.checked }); refresh(true); });
    $('simToggleCpuLimit').addEventListener('change', (e) => { bridge.setSimFlags({ cpuLimitLoaded: e.target.checked }); refresh(true); });
    $('simToggleHeliozLimits').addEventListener('change', (e) => { bridge.setSimFlags({ heliozLimitsLoaded: e.target.checked }); refresh(true); });
    $('simToggleHeliozHeat').addEventListener('change', (e) => { bridge.setSimFlags({ heliozHeatAvailable: e.target.checked }); refresh(true); });
    $('simToggleHeliozMm').addEventListener('change', (e) => { bridge.setSimFlags({ heliozMmLoaded: e.target.checked }); refresh(true, true); });
    $('simToggleKswapd').addEventListener('change', (e) => { bridge.setSimFlags({ kswapdLoaded: e.target.checked }); refresh(true, true); });
    bindMemoryEvents();
    $('btnClearBootGuardBanner').addEventListener('click', () => execAndRefresh('reset-boot-guard'));

    // Hero preset buttons & quick RAM drop
    document.querySelectorAll('.hero-mode-btn').forEach((b) => b.addEventListener('click', () => applyHeroPreset(b.dataset.preset)));
    $('btnQuickDropCaches').addEventListener('click', () => execAndRefresh('drop-caches'));

    // Portable tuning preset library, editor & JSON transfer
    $('btnCreatePreset').addEventListener('click', () => openPresetEditor());
    $('btnEmptyCreatePreset').addEventListener('click', () => openPresetEditor());
    $('btnImportPreset').addEventListener('click', openPresetImport);
    $('btnExportPreset').addEventListener('click', () => openPresetExport(state.selectedPresetId));
    ['builtInPresetGrid', 'customPresetGrid'].forEach((id) => {
      $(id).addEventListener('click', (event) => {
        const action = event.target.closest('[data-preset-action]');
        if (action) return handlePresetAction(action.dataset.presetAction, action.dataset.presetId);
        const card = event.target.closest('.preset-card');
        if (card) {
          state.selectedPresetId = card.dataset.presetId;
          document.querySelectorAll('.preset-card').forEach((item) => item.classList.toggle('selected', item === card));
        }
      });
    });
    $('btnConfirmPreset').addEventListener('click', confirmPresetAction);
    $('btnCancelPreset').addEventListener('click', () => { state.presetConfirmation = null; renderPresetConfirmation(); });
    $('btnClosePresetEditor').addEventListener('click', () => { setPresetView('library'); renderPresetLibrary(); });
    $('btnCancelPresetEditor').addEventListener('click', () => { setPresetView('library'); renderPresetLibrary(); });
    $('btnCaptureCurrent').addEventListener('click', captureCurrentPresetValues);
    $('btnSavePreset').addEventListener('click', savePresetFromEditor);
    $('presetEditorView').addEventListener('input', () => showPresetEditorError(''));
    $('btnClosePresetTransfer').addEventListener('click', () => { setPresetView('library'); renderPresetLibrary(); });
    $('btnPresetTransferBack').addEventListener('click', () => { setPresetView('library'); renderPresetLibrary(); });
    $('presetExportSelect').addEventListener('change', updatePresetExportText);
    $('btnDownloadPreset').addEventListener('click', downloadPresetJson);
    $('btnCopyPreset').addEventListener('click', copyPresetJson);
    $('btnRunPresetImport').addEventListener('click', runPresetImport);
    $('presetFileInput').addEventListener('change', (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      if (file.size > 262144) return toast('Preset file is too large (256 KB maximum).', 'err');
      const reader = new FileReader();
      reader.onload = () => {
        $('presetJsonBox').value = typeof reader.result === 'string' ? reader.result : '';
        toast('File loaded. Review the JSON, then tap Import & save.', 'ok');
      };
      reader.onerror = () => toast('Could not read that preset file.', 'err');
      reader.readAsText(file);
    });

    // CPU OC & voltage
    $('cpuCheckToggle').addEventListener('change', (e) => execAndRefresh('set-cpu-oc', 'check', e.target.checked ? 'Y' : 'N'));
    ['little', 'big'].forEach((cl) => {
      const ks = $(`${cl}KhzSlider`), us = $(`${cl}UvSlider`);
      ks.addEventListener('input', () => {
        state.dirtySliders.add(`${cl}_khz`);
        $(`${cl}KhzReadout`).textContent = `${ks.value} MHz`;
        $(`${cl}KhzWarn`).classList.toggle('hidden', Number(ks.value) <= 2500);
      });
      us.addEventListener('input', () => {
        state.dirtySliders.add(`${cl}_uv`);
        $(`${cl}UvReadout`).textContent = fmtMv(us.value);
      });
      $(`btnApply${cl[0].toUpperCase()}${cl.slice(1)}Khz`).addEventListener('click', () => execAndRefresh('set-cpu-oc', `${cl}_khz`, String(Number(ks.value) * 1000)));
      $(`btnApply${cl[0].toUpperCase()}${cl.slice(1)}Uv`).addEventListener('click', () => execAndRefresh('set-cpu-oc', `${cl}_uv`, String(us.value)));
    });
    document.querySelectorAll('[data-cpu-step]').forEach((b) => {
      b.addEventListener('click', () => {
        const [param, rawDelta] = b.dataset.cpuStep.split(':');
        const delta = Number(rawDelta);
        if (delta === 0) return execAndRefresh('set-cpu-oc', param, '0');
        const isKhz = param.endsWith('_khz');
        const cl = param.startsWith('little') ? 'little' : 'big';
        const sl = $(isKhz ? `${cl}KhzSlider` : `${cl}UvSlider`);
        const next = isKhz ? Number(sl.value) + delta / 1000 : Number(sl.value) + delta;
        sl.value = Math.max(Number(sl.min), Math.min(Number(sl.max), next));
        sl.dispatchEvent(new Event('input'));
      });
    });

    // EEM Refresh & Estimator
    $('btnRefreshEem').addEventListener('click', async () => {
      const b = $('btnRefreshEem');
      const prev = b.textContent;
      b.classList.add('is-applying');
      b.textContent = 'Querying MCUPM…';
      try {
        state.dirtySliders.delete('eem');
        await refresh(false, true, 'eem');
      } finally {
        b.classList.remove('is-applying');
        b.textContent = prev;
      }
    });
    $('calcBaseSelect').addEventListener('change', updateEemCalc);
    $('calcStepsSlider').addEventListener('input', updateEemCalc);

    // GPU
    $('gpuStepsSlider').addEventListener('input', (e) => {
      state.dirtySliders.add('gpu_steps');
      $('gpuStepsReadout').textContent = `${Number(e.target.value) >= 0 ? '+' : ''}${e.target.value} (${(Number(e.target.value) * 6.25).toFixed(2)} mV)`;
    });
    $('gpuKhzSlider').addEventListener('input', (e) => {
      state.dirtySliders.add('gpu_khz');
      $('gpuKhzReadout').textContent = `${e.target.value} MHz`;
      $('gpuKhzWarn').classList.toggle('hidden', Number(e.target.value) <= 1212);
    });
    $('gpuUvSlider').addEventListener('input', (e) => {
      state.dirtySliders.add('gpu_uv');
      $('gpuUvReadout').textContent = fmtMv(e.target.value);
    });
    $('btnApplyGpuSteps').addEventListener('click', () => execAndRefresh('set-gpu', 'volt_offset_steps', $('gpuStepsSlider').value));
    $('btnApplyGpuKhz').addEventListener('click', () => execAndRefresh('set-gpu', 'oc_khz', String(Number($('gpuKhzSlider').value) * 1000)));
    $('btnApplyGpuUv').addEventListener('click', () => execAndRefresh('set-gpu', 'oc_uv', $('gpuUvSlider').value));
    document.querySelectorAll('[data-gpu-step]').forEach((b) => {
      b.addEventListener('click', () => {
        const [param, rawVal] = b.dataset.gpuStep.split(':');
        const v = Number(rawVal);
        if (v === 0) return execAndRefresh('set-gpu', param, '0');
        if (param === 'oc_uv' && v >= 800000) return execAndRefresh('set-gpu', 'oc_uv', String(v));
        const sl = $(param === 'volt_offset_steps' ? 'gpuStepsSlider' : param === 'oc_khz' ? 'gpuKhzSlider' : 'gpuUvSlider');
        sl.value = Math.max(Number(sl.min), Math.min(Number(sl.max), Number(sl.value) + (param === 'oc_khz' ? v / 1000 : v)));
        sl.dispatchEvent(new Event('input'));
      });
    });
    $('btnToggleGpuOpp').addEventListener('click', () => { state.gpuOppOpen = !state.gpuOppOpen; if (state.status) renderGpu(state.status); });
    $('btnToggleGpuLim').addEventListener('click', () => { state.gpuLimOpen = !state.gpuLimOpen; if (state.status) renderGpu(state.status); });

    // Thermal & Daemon
    [['ttjFloor', 'ttj_floor_mc'], ['gpuCeil', 'gpu_ceiling_mc'], ['cpuCeil', 'cpu_ceiling_mc']].forEach(([pfx, key]) => {
      $(`${pfx}Slider`).addEventListener('input', (e) => { state.dirtySliders.add(key); $(`${pfx}Readout`).textContent = `${e.target.value} °C`; });
    });
    $('btnApplyTtjFloor').addEventListener('click', () => execAndRefresh('set-thermal', 'ttj_floor_mc', String(Number($('ttjFloorSlider').value) * 1000)));
    $('btnApplyGpuCeil').addEventListener('click', () => execAndRefresh('set-thermal', 'gpu_ceiling_mc', String(Number($('gpuCeilSlider').value) * 1000)));
    $('btnApplyCpuCeil').addEventListener('click', () => execAndRefresh('set-thermal', 'cpu_ceiling_mc', String(Number($('cpuCeilSlider').value) * 1000)));
    document.querySelectorAll('[data-therm-preset]').forEach((b) => {
      b.addEventListener('click', () => { const [k, v] = b.dataset.thermPreset.split(':'); execAndRefresh('set-thermal', k, v); });
    });

    // Built-in helioz_limits: explicit runtime writes only, never boot persistence.
    $('hlTtjSlider').addEventListener('input', (e) => {
      state.dirtySliders.add('hl_ttj_mc');
      $('hlTtjReadout').textContent = `${e.target.value} °C`;
    });
    $('btnApplyHlTtj').addEventListener('click', () => execAndRefresh('set-helioz-limits', 'ttj_mc', String(Number($('hlTtjSlider').value) * 1000)));
    document.querySelectorAll('[data-hl-ttj]').forEach((button) => {
      button.addEventListener('click', () => execAndRefresh('set-helioz-limits', 'ttj_mc', button.dataset.hlTtj));
    });
    [['hlHoldBudgetSelect', 'hl_hold_budget'], ['hlFreqLimitsSelect', 'hl_freq_limits']].forEach(([id, key]) => {
      $(id).addEventListener('change', () => state.dirtySliders.add(key));
    });
    document.querySelectorAll('[data-hl-flag]').forEach((button) => {
      button.addEventListener('click', () => {
        const param = button.dataset.hlFlag;
        const select = param === 'hold_budget' ? $('hlHoldBudgetSelect') : $('hlFreqLimitsSelect');
        execAndRefresh('set-helioz-limits', param, select.value);
      });
    });
    $('btnRefreshHlStatus').addEventListener('click', async () => {
      const result = await bridge.call('helioz-limits-status');
      if (result && result.ok) {
        $('hlStatusBox').textContent = result.status || 'The kernel returned an empty status report.';
        toast('Read-only helioz_limits status refreshed', 'ok');
      } else {
        toast((result && result.message) || 'Failed to read helioz_limits status', 'err');
      }
    });
    $('daemonEnableToggle').addEventListener('change', (e) => execAndRefresh('set-config', 'thermal_maintain_enabled', e.target.checked ? '1' : '0'));
    $('btnSaveDaemonCfg').addEventListener('click', () => execAndRefresh(
      'set-config-batch',
      `thermal_maintain_interval=${$('daemonIntervalSelect').value}`,
      `thermal_safety_cutoff_mc=${$('daemonCutoffSelect').value}`
    ));
    $('btnDaemonTick').addEventListener('click', () => execAndRefresh('daemon-tick'));
    $('btnViewDaemonLog').addEventListener('click', async () => {
      const r = await bridge.call('daemon-log');
      const box = $('daemonLogBox');
      box.classList.remove('hidden');
      box.textContent = (r && r.log) || '(empty)';
    });

    // Network, Storage I/O & VM
    $('qdiscGrid').querySelectorAll('[data-qdisc]').forEach((b) => b.addEventListener('click', () => execAndRefresh('set-net', 'default_qdisc', b.dataset.qdisc)));
    document.querySelectorAll('[data-net-sel]').forEach((sel) => sel.addEventListener('change', () => execAndRefresh('set-net', sel.dataset.netSel, sel.value)));
    $('ioRaSlider').addEventListener('input', (e) => { state.dirtySliders.add('io_ra'); $('ioRaVal').textContent = `${e.target.value} KB`; });
    document.querySelectorAll('[data-io-ra]').forEach((b) => b.addEventListener('click', () => { $('ioRaSlider').value = b.dataset.ioRa; $('ioRaVal').textContent = `${b.dataset.ioRa} KB`; execAndRefresh('set-io', 'read_ahead_kb', b.dataset.ioRa); }));
    $('btnApplyIoRa').addEventListener('click', () => execAndRefresh('set-io', 'read_ahead_kb', $('ioRaSlider').value));

    [['vmSwapSlider', 'vmSwapVal', ''], ['vmPcSlider', 'vmPcVal', ''], ['vmDbgSlider', 'vmDbgVal', '%'], ['vmDrSlider', 'vmDrVal', '%'], ['vmVfsSlider', 'vmVfsVal', '']].forEach(([sId, vId, suf]) => {
      $(sId).addEventListener('input', (e) => { state.dirtySliders.add('vm'); $(vId).textContent = `${e.target.value}${suf}`; });
    });
    $('btnRestoreVm').addEventListener('click', () => execAndRefresh('restore-vm'));
    $('btnDropCaches').addEventListener('click', () => execAndRefresh('drop-caches'));
    $('btnApplyVm').addEventListener('click', () => execAndRefresh(
      'set-vm-all',
      $('vmSwapSlider').value,
      $('vmPcSlider').value,
      $('vmDbgSlider').value,
      $('vmDrSlider').value,
      $('vmVfsSlider').value
    ));

    // Optional Appearance controls
    $('fxLiveBlurToggle').addEventListener('change', (e) => { state.visual.liveBlur = e.target.checked; saveVisual(); });
    $('fxBgBlurSlider').addEventListener('input', (e) => { state.visual.bgBlur = Number(e.target.value); saveVisual(); });
    $('fxHeroBlurSlider').addEventListener('input', (e) => { state.visual.heroBlur = Number(e.target.value); saveVisual(); });
    $('fxCardBlurSlider').addEventListener('input', (e) => { state.visual.cardBlur = Number(e.target.value); saveVisual(); });
    $('fxDimSlider').addEventListener('input', (e) => { state.visual.dim = Number(e.target.value); saveVisual(); });
    $('fxParticlesToggle').addEventListener('change', (e) => { state.visual.particles = e.target.checked; saveVisual(); });
    $('fxTiltToggle').addEventListener('change', (e) => { state.visual.tilt = e.target.checked; saveVisual(); });
    $('fxBackdropToggle').addEventListener('change', (e) => { state.visual.backdrop = e.target.checked; saveVisual(); });
    $('btnResetVisuals').addEventListener('click', () => { state.visual = Object.assign({}, VISUAL_DEFAULTS); saveVisual(); toast('Simple look restored', 'ok'); });

    // Config, Boot Guard & Diagnostics
    $('cfgSafeBoot').addEventListener('change', (e) => execAndRefresh('set-config', 'apply_safe_on_boot', e.target.checked ? '1' : '0'));
    $('cfgOcBoot').addEventListener('change', (e) => execAndRefresh('set-config', 'apply_oc_on_boot', e.target.checked ? '1' : '0'));
    $('btnResetGuard').addEventListener('click', () => execAndRefresh('reset-boot-guard'));
    $('btnDisarmBoot').addEventListener('click', () => execAndRefresh('disarm-boot'));
    $('btnResetAllStock').addEventListener('click', () => execAndRefresh('reset-stock'));
    $('pollIntervalSelect').addEventListener('change', (e) => { state.pollMs = Number(e.target.value); restartPolling(); });
    $('btnExportCfg').addEventListener('click', async () => {
      const r = await bridge.call('export-config');
      $('cfgJsonBox').value = JSON.stringify(r, null, 2);
      toast('Config exported', 'ok');
    });
    $('btnImportCfg').addEventListener('click', async () => {
      try {
        const obj = JSON.parse($('cfgJsonBox').value || '{}');
        const saved = obj.saved || obj;
        const allowed = ['apply_safe_on_boot', 'apply_oc_on_boot', 'thermal_maintain_enabled', 'thermal_maintain_interval', 'thermal_safety_cutoff_mc'];
        const pairs = Object.entries(saved)
          .filter(([k]) => allowed.includes(k))
          .map(([k, v]) => `${k}=${String(v)}`);
        if (pairs.length === 0) return toast('No importable config flags found', 'err');
        await execAndRefresh('set-config-batch', ...pairs);
      } catch (e) { toast(`Invalid JSON: ${e.message}`, 'err'); }
    });
    $('btnGenDiag').addEventListener('click', async () => {
      const r = await bridge.call('diag-report');
      $('diagBox').textContent = (r && r.report) || (r && r.message) || '(empty)';
      toast('Diagnostic report ready', r && r.ok ? 'ok' : 'err');
    });
    const runBench = async () => {
      const b = $('btnRunBench');
      if (b) { b.classList.add('is-applying'); b.textContent = 'Profiling…'; }
      try {
        const r = await bridge.call('bench');
        const info = bridge.getLastExecInfo ? bridge.getLastExecInfo() : { totalMs: 0 };
        const hdr = `Last bridge round-trip: ${info.totalMs} ms\n`;
        $('diagBox').textContent = hdr + ((r && r.report) || (r && r.message) || '(empty)');
        toast('Latency profile ready', r && r.ok ? 'ok' : 'err');
      } finally {
        if (b) { b.classList.remove('is-applying'); b.textContent = 'Profile Latency'; }
      }
    };
    $('btnRunBench').addEventListener('click', runBench);
    $('modeBadge').addEventListener('click', () => {
      switchTab('settings');
      setTimeout(() => { runBench(); $('diagBox').scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 60);
    });
    $('btnCopyDiag').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText($('diagBox').textContent); toast('Copied to clipboard', 'ok'); }
      catch (_) { toast('Clipboard blocked in WebView', 'err'); }
    });
    $('btnReadDmesg').addEventListener('click', async () => {
      const r = await bridge.call('dmesg-filter');
      $('diagBox').textContent = (r && r.log) || (r && r.message) || '(no matching lines)';
    });
  }

  function restartPolling() {
    if (state.pollTimer) { clearTimeout(state.pollTimer); state.pollTimer = null; }
    if (state.pollMs <= 0) return;
    const schedule = () => {
      state.pollTimer = setTimeout(async () => {
        if (!document.hidden && !state.cmdInFlight && !state.refreshInFlight) {
          await refresh(true);
        }
        if (state.pollMs > 0) schedule();
      }, state.pollMs);
    };
    schedule();
  }

  /* ---------------- Boot ---------------- */
  try {
    const t = localStorage.getItem('helios_theme');
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  } catch (_) {}
  loadVisual();
  loadPresetStore();
  bindEvents();
  initInteractions();
  initHeroFX();
  switchTab('overview');
  refresh(false).finally(() => restartPolling());
})();
