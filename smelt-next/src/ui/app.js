/**
 * Smelt Next — Main Application Bootstrap & Orchestrator
 */
import { globalEventBus } from '../core/event-bus.js';
import { QueueStore } from '../core/queue-store.js';
import { ForgeService } from '../services/forge-service.js';
import { DownloadService } from '../services/download-service.js';
import { MusicService } from '../services/music-service.js';
import { DropzoneView } from './dropzone-view.js';
import { QueueView } from './queue-view.js';
import { ConsoleView } from './console-view.js';
import { InspectorView } from './inspector-view.js';
import { LOG_LEVEL } from '../core/constants.js';

const PREFS_STORAGE_KEY = 'smelt-next-prefs-v2';
const PREFS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

class SmeltNextApplication {
  constructor() {
    this.bus = globalEventBus;
    this.queue = new QueueStore(this.bus);
    this.downloadService = new DownloadService(this.bus);
    this.forgeService = new ForgeService(this.bus, this.queue);
    this.musicService = new MusicService();

    this.shellColors = [
      { id: 'aqua-blue', name: 'Aqua Blue (3DS)' },
      { id: 'cosmo-black', name: 'Cosmo Black (3DS)' },
      { id: 'flame-red', name: 'Flame Red (3DS)' },
      { id: 'pearl-pink', name: 'Pearl Pink (3DS)' },
      { id: 'ice-white', name: 'Ice White (3DS)' },
      { id: 'cobalt-blue', name: 'Cobalt Blue (3DS)' },
      { id: 'midnight-purple', name: 'Midnight Purple (3DS)' },
      { id: 'cerulean-blue', name: 'Cerulean Blue (3DS)' },
      { id: 'xl-blue', name: 'Blue / Black (3DS XL)' },
      { id: 'xl-red', name: 'Red / Black (3DS XL)' },
      { id: 'xl-silver', name: 'Silver / Black (3DS XL)' },
      { id: 'xl-white', name: 'Pure White (3DS XL)' },
      { id: 'xl-pink', name: 'Pink / White (3DS XL)' },
      { id: 'xl-mint', name: 'Mint / White (3DS XL)' },
      { id: 'xl-orange', name: 'Orange / Black (3DS XL)' }
    ];
    this.bgThemes = [
      { id: 'studio-grid', name: 'Studio Grid' },
      { id: 'eshop-mint', name: 'eShop Mint' },
      { id: 'streetpass-sunset', name: 'StreetPass Sunset' },
      { id: 'galaxy-night', name: 'Galaxy Night' },
      { id: 'gold-coins', name: 'Gold Coins' }
    ];
    this.uiThemes = [
      { id: 'holo-cyan', name: 'Holo Cyan (Dark)' },
      { id: 'daylight-clean', name: 'eShop Daylight (Light)' },
      { id: 'solarized-amber', name: 'Warm Obsidian (Dark)' },
      { id: 'mint-breeze', name: 'Mint Breeze (Light)' },
      { id: 'famicom-plum', name: 'Velvet Plum (Dark)' },
      { id: 'warm-paper', name: 'Solarized Paper (Light)' }
    ];

    this.initPreferences();
    this.initViews();
    this.initHardwareHUD();
    this.wireEvents();
    this.initEulaGate();
  }

  runBootSequence(durationMs = 1450, statusText = 'BOOTING') {
    const topBoot = document.getElementById('top-boot-overlay');
    const bottomBoot = document.getElementById('bottom-boot-overlay');
    const statusEl = bottomBoot?.querySelector('.boot-status-text');
    const stageEl = document.getElementById('top-boot-stage');
    if (statusEl) statusEl.textContent = statusText;
    if (stageEl) stageEl.textContent = 'INITIALIZING WEBCRYPTO…';

    [topBoot, bottomBoot].forEach((overlay) => {
      if (!overlay) return;
      overlay.classList.add('active', 'instant');
      overlay.classList.remove('boot-running');
      void overlay.offsetWidth;
      overlay.classList.add('boot-running');
    });

    clearTimeout(this._stageTimer1);
    clearTimeout(this._stageTimer2);
    clearTimeout(this._bootTimer);

    this._stageTimer1 = setTimeout(() => {
      if (stageEl) stageEl.textContent = 'LOADING SEEDDB & KEYS…';
    }, Math.round(durationMs * 0.36));

    this._stageTimer2 = setTimeout(() => {
      if (stageEl) stageEl.textContent = 'SYSTEM READY';
      if (statusEl) statusEl.textContent = 'READY';
    }, Math.round(durationMs * 0.72));

    this._bootTimer = setTimeout(() => {
      topBoot?.classList.remove('instant', 'active', 'boot-running');
      bottomBoot?.classList.remove('instant', 'active', 'boot-running');
    }, durationMs);
  }

  initEulaGate() {
    const eulaOverlay = document.getElementById('eula-overlay');
    const eulaCheckbox = document.getElementById('eula-checkbox');
    const eulaAgreeBtn = document.getElementById('eula-agree-btn');
    const eulaDisagreeBtn = document.getElementById('eula-disagree-btn');
    const eulaContent = document.getElementById('eula-content');
    const eulaCheckboxContainer = document.getElementById('eula-checkbox-container');
    const consoleStage = document.querySelector('.console-stage');
    const inspectorModal = document.getElementById('inspector-modal');

    if (!eulaOverlay) {
      this.eulaAccepted = true;
      this.runBootSequence(1450, 'BOOTING');
      return;
    }

    // Always show EULA on startup; keep background controls inert until acceptance
    this.eulaAccepted = false;
    [consoleStage, inspectorModal].forEach((el) => {
      if (!el) return;
      el.inert = true;
      el.setAttribute('aria-hidden', 'true');
    });
    eulaOverlay.style.display = 'flex';
    if (eulaContent) {
      eulaContent.setAttribute('tabindex', '-1');
      eulaContent.focus({ preventScroll: true });
    } else {
      eulaOverlay.setAttribute('tabindex', '-1');
      eulaOverlay.focus({ preventScroll: true });
    }

    // Keep Tab focus inside the modal until accepted
    const trapFocus = (e) => {
      if (this.eulaAccepted || e.key !== 'Tab') return;
      const focusables = Array.from(
        eulaOverlay.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === first || !eulaOverlay.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !eulaOverlay.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', trapFocus);

    if (eulaContent && eulaCheckboxContainer && eulaCheckbox) {
      const checkScroll = () => {
        if (eulaContent.scrollTop + eulaContent.clientHeight >= eulaContent.scrollHeight - 50) {
          eulaCheckbox.disabled = false;
          eulaCheckboxContainer.style.opacity = '1';
          eulaCheckboxContainer.style.pointerEvents = 'auto';
        }
      };
      eulaContent.addEventListener('scroll', checkScroll);
      setTimeout(checkScroll, 100);
    }

    if (eulaCheckbox && eulaAgreeBtn) {
      eulaCheckbox.addEventListener('change', (e) => {
        eulaAgreeBtn.disabled = !e.target.checked;
      });
    }

    if (eulaAgreeBtn) {
      eulaAgreeBtn.addEventListener('click', () => {
        if (!eulaCheckbox?.checked) return;
        this.eulaAccepted = true;
        document.removeEventListener('keydown', trapFocus);
        eulaOverlay.style.display = 'none';
        [consoleStage, inspectorModal].forEach((el) => {
          if (!el) return;
          el.inert = false;
          el.removeAttribute('aria-hidden');
        });
        const initialControl = document.getElementById('btn-load-cards') || document.getElementById('btn-hw-power');
        initialControl?.focus({ preventScroll: true });
        this.musicService.playPowerSound(true);
        this.runBootSequence(1450, 'BOOTING');
      });
    }

    if (eulaDisagreeBtn) {
      eulaDisagreeBtn.addEventListener('click', () => {
        window.location.href = 'about:blank';
      });
    }
  }

  savePreferences() {
    try {
      const payload = {
        shell: this.shellColors[this.shellIndex].id,
        bg: this.bgThemes[this.bgIndex].id,
        uiTheme: this.uiThemes[this.uiIndex].id,
        volume: Number(this.musicService.volume.toFixed(3)),
        expiresAt: Date.now() + PREFS_TTL_MS
      };
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }

  syncVolumeThumb() {
    const track = document.querySelector('.vol-slider .edge-track');
    const thumb = document.querySelector('.vol-slider .edge-thumb');
    if (!track || !thumb) return;
    const maxTop = Math.max(1, (track.clientHeight || 58) - (thumb.offsetHeight || 15));
    const ratio = 1 - Math.max(0, Math.min(1, this.musicService.volume));
    thumb.style.top = `${Math.round(ratio * maxTop)}px`;
  }

  initPreferences() {
    const root = document.documentElement;
    let cached = null;
    try {
      const raw = localStorage.getItem(PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.expiresAt === 'number' && Date.now() < parsed.expiresAt) {
          cached = parsed;
        } else {
          localStorage.removeItem(PREFS_STORAGE_KEY);
        }
      }
    } catch {
      try {
        localStorage.removeItem(PREFS_STORAGE_KEY);
      } catch {
        // Ignore blocked browser storage
      }
    }

    const savedShell = cached?.shell || 'aqua-blue';
    const savedBg = cached?.bg || 'eshop-mint';
    const savedUi = cached?.uiTheme || 'daylight-clean';
    const savedVol = typeof cached?.volume === 'number' ? cached.volume : 0.45;

    this.shellIndex = Math.max(0, this.shellColors.findIndex(s => s.id === savedShell));
    this.bgIndex = Math.max(0, this.bgThemes.findIndex(b => b.id === savedBg));
    this.uiIndex = Math.max(0, this.uiThemes.findIndex(u => u.id === savedUi));

    root.setAttribute('data-shell', this.shellColors[this.shellIndex].id);
    root.setAttribute('data-bg', this.bgThemes[this.bgIndex].id);
    root.setAttribute('data-ui-theme', this.uiThemes[this.uiIndex].id);

    this.musicService.setVolume(savedVol);
    requestAnimationFrame(() => this.syncVolumeThumb());
  }

  initViews() {
    // Dropzone View
    this.dropzoneView = new DropzoneView(
      this.bus,
      document.getElementById('dropzone'),
      document.getElementById('file-input')
    );

    // Queue View
    this.queueView = new QueueView(this.bus, this.queue, {
      list: document.getElementById('queue-list'),
      empty: document.getElementById('empty-queue'),
      forgeAllBtn: document.getElementById('btn-forge-all'),
      clearAllBtn: document.getElementById('btn-clear-all'),
      formatSelect: document.getElementById('select-format'),
      autoDownloadCheck: document.getElementById('check-auto-download'),
      addFileInput: document.getElementById('queue-file-input'),
      panel: document.getElementById('view-queue')
    });

    // Console & Telemetry View
    this.consoleView = new ConsoleView(this.bus, {
      container: document.getElementById('console-output'),
      speed: document.getElementById('hud-speed'),
      eta: document.getElementById('hud-eta'),
      task: document.querySelector('.touch-tab-title'),
      clearBtn: document.getElementById('btn-clear-console'),
      exportBtn: document.getElementById('btn-export-console')
    });

    // Inspector View
    this.inspectorView = new InspectorView(
      this.bus,
      document.getElementById('inspector-modal')
    );
  }

  initHardwareHUD() {
    const hasCrypto = typeof window !== 'undefined' && window.crypto && window.crypto.subtle;
    const threads = navigator.hardwareConcurrency || 4;
    const level = hasCrypto ? LOG_LEVEL.SUCCESS : LOG_LEVEL.WARN;
    const msg = hasCrypto
      ? `WebCrypto AES online · ${threads} cores · seeddb bundled`
      : `WebCrypto unavailable — decryption disabled in this browser`;
    this.bus.emit('log', { level, text: msg });
  }

  wireEvents() {
    // 1. Files Ingested from Dropzone, File Picker, or Queue Panel
    this.bus.on('files:ingested', (files) => {
      if (!files || files.length === 0) return;

      const anim = document.getElementById('cartridge-anim');
      const viewDropzone = document.getElementById('view-dropzone');
      const viewQueue = document.getElementById('view-queue');
      const isAlreadyInQueue = viewQueue?.classList.contains('active');

      const processIngestedFiles = () => {
        for (const file of files) {
          if (file.name.toLowerCase().includes('seeddb')) {
            file.arrayBuffer().then((buf) => {
              this.forgeService.loadSeedDB(buf);
            });
          } else {
            const item = this.queue.addItem(file);
            this.forgeService.analyzeROM(item);
          }
        }
      };

      if (isAlreadyInQueue) {
        // In Queue mode: add files instantly without cartridge animation
        this.bus.emit('log', { level: LOG_LEVEL.INFO, text: `Queued ${files.length} ROM file(s).` });
        processIngestedFiles();
      } else if (anim && viewDropzone && viewQueue) {
        // Enqueue immediately so a second drop during animation never discards the first selection
        processIngestedFiles();

        // Trigger realistic cartridge insertion animation and delay only the view swap
        this.cancelCartridgeInsertion();
        anim.classList.remove('animate');
        void anim.offsetWidth; // Force reflow
        anim.classList.add('animate');

        const swapTimer = setTimeout(() => {
          viewDropzone.classList.remove('active');
          viewQueue.classList.add('active');
        }, 1750);

        const doneTimer = setTimeout(() => {
          anim.classList.remove('animate');
        }, 2700);

        this._insertionTimers = [swapTimer, doneTimer];
      } else {
        processIngestedFiles();
      }
    });

    this.cancelCartridgeInsertion = () => {
      if (Array.isArray(this._insertionTimers)) {
        this._insertionTimers.forEach((t) => clearTimeout(t));
      }
      this._insertionTimers = [];
      document.getElementById('cartridge-anim')?.classList.remove('animate');
    };

    this.bus.on('queue:cleared', () => {
      this.cancelCartridgeInsertion();
    });

    document.getElementById('btn-load-cards')?.addEventListener('click', () => {
      document.getElementById('file-input')?.click();
    });
    document.getElementById('btn-add-roms')?.addEventListener('click', () => {
      document.getElementById('queue-file-input')?.click();
    });

    // 2. Batch Forge Request
    this.bus.on('batch:request-start', ({ outputFormat }) => {
      this.forgeService.startBatchForge({ outputFormat });
    });

    // 3. Single Forge Request
    this.bus.on('request:forge-single', ({ id, options }) => {
      this.forgeService.processSingleItem(id, options);
    });

    // 4. Download Request
    this.bus.on('request:download', ({ blob, filename, userInitiated }) => {
      this.downloadService.downloadBlob(blob, filename, userInitiated);
    });

    // 5. Automatic Download upon forge completion if enabled
    this.bus.on('forge:item-completed', ({ resultBlob, finalFilename }) => {
      const autoDownloadCheck = document.getElementById('check-auto-download');
      if (autoDownloadCheck && autoDownloadCheck.checked && resultBlob && finalFilename) {
        this.downloadService.downloadBlob(resultBlob, finalFilename);
      }
    });

    // 6. Clock Initialization & Telemetry
    const clockEl = document.getElementById('sys-clock');
    const updateClock = () => {
      if (clockEl) {
        clockEl.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }
    };
    updateClock();
    setInterval(updateClock, 1000);

    const threadsEl = document.getElementById('hud-threads');
    if (threadsEl) {
      const cores = navigator.hardwareConcurrency || 4;
      threadsEl.textContent = `${cores}-Core`;
    }

    // 7. Eject & View Toggle
    const toggleToDropzone = () => {
      const viewDropzone = document.getElementById('view-dropzone');
      const viewQueue = document.getElementById('view-queue');
      if (viewDropzone && viewQueue) {
        viewQueue.classList.remove('active');
        viewDropzone.classList.add('active');
        this.bus.emit('log', { level: LOG_LEVEL.INFO, text: 'Card tray ejected. Switched to Dropzone.' });
      }
    };

    const toggleToQueue = () => {
      const viewDropzone = document.getElementById('view-dropzone');
      const viewQueue = document.getElementById('view-queue');
      if (viewDropzone && viewQueue) {
        viewDropzone.classList.remove('active');
        viewQueue.classList.add('active');
        this.bus.emit('log', { level: LOG_LEVEL.INFO, text: 'Switched to ROM Queue.' });
      }
    };

    document.getElementById('btn-eject-top')?.addEventListener('click', toggleToDropzone);

    // 8. Hardware & Strip Button Bindings
    const handleForgeAll = () => {
      this.musicService.playClick('button');
      document.getElementById('btn-forge-all')?.click();
    };
    const handleClearQueue = () => {
      this.musicService.playClick('button');
      document.getElementById('btn-clear-all')?.click();
      this.bus.emit('log', { level: LOG_LEVEL.INFO, text: 'HOME pressed: Cleared Active Queue.' });
    };
    const handleCycleFormat = () => {
      this.musicService.playClick('button');
      const select = document.getElementById('select-format');
      if (select) {
        select.selectedIndex = (select.selectedIndex + 1) % select.options.length;
        this.bus.emit('log', {
          level: LOG_LEVEL.INFO,
          text: `Select pressed: Output format set to ${select.options[select.selectedIndex].text}`
        });
      }
    };

    // A Button -> Cycle High-Contrast UI Theme
    document.getElementById('btn-hw-a')?.addEventListener('click', () => {
      this.musicService.playClick('abxy');
      this.uiIndex = (this.uiIndex + 1) % this.uiThemes.length;
      const theme = this.uiThemes[this.uiIndex];
      document.documentElement.setAttribute('data-ui-theme', theme.id);
      this.savePreferences();
      this.bus.emit('log', { level: LOG_LEVEL.INFO, text: `UI Theme: ${theme.name}` });
    });

    // B Button -> Cycle Background Design
    document.getElementById('btn-hw-b')?.addEventListener('click', () => {
      this.musicService.playClick('abxy');
      this.bgIndex = (this.bgIndex + 1) % this.bgThemes.length;
      const bg = this.bgThemes[this.bgIndex];
      document.documentElement.setAttribute('data-bg', bg.id);
      this.savePreferences();
      this.bus.emit('log', { level: LOG_LEVEL.INFO, text: `Background: ${bg.name}` });
    });

    // X Button -> Cycle Official 3DS / 3DS XL Shell Colors
    document.getElementById('btn-hw-x')?.addEventListener('click', () => {
      this.musicService.playClick('abxy');
      this.shellIndex = (this.shellIndex + 1) % this.shellColors.length;
      const shell = this.shellColors[this.shellIndex];
      document.documentElement.setAttribute('data-shell', shell.id);
      this.savePreferences();
      this.bus.emit('log', { level: LOG_LEVEL.INFO, text: `Shell color: ${shell.name}` });
    });

    // Y Button -> Cycle Ambient Music Tracks (turns OFF after last track)
    document.getElementById('btn-hw-y')?.addEventListener('click', () => {
      this.musicService.playClick('abxy');
      const { playing, trackName } = this.musicService.cycleTrack();
      const pct = Math.round(this.musicService.volume * 100);
      this.bus.emit('log', {
        level: LOG_LEVEL.INFO,
        text: playing
          ? `Music: ${trackName} (VOL ${pct}% — slide VOL. to adjust).`
          : 'Music: OFF.'
      });
    });

    // Select -> Cycle Format, HOME -> Clear Queue, Forge All / Console Start -> Forge All
    document.getElementById('btn-hw-select')?.addEventListener('click', handleCycleFormat);
    document.getElementById('btn-hw-home')?.addEventListener('click', handleClearQueue);
    document.getElementById('btn-hw-start')?.addEventListener('click', handleForgeAll);
    document.getElementById('btn-touch-start')?.addEventListener('click', handleForgeAll);

    // Touch Clear Log & Export Log
    document.getElementById('btn-touch-clear-log')?.addEventListener('click', () => {
      this.musicService.playClick('button');
      document.getElementById('btn-clear-console')?.click();
      this.bus.emit('log', { level: LOG_LEVEL.INFO, text: 'Console output cleared.' });
    });
    document.getElementById('btn-touch-export-log')?.addEventListener('click', () => {
      this.musicService.playClick('button');
      document.getElementById('btn-export-console')?.click();
      this.bus.emit('log', { level: LOG_LEVEL.INFO, text: 'Console logs exported to disk.' });
    });

    // Hardware LED State Sync + Smoothed Organic Randomness Engine
    const chassis = document.querySelector('.n3ds-chassis');
    const wifiLed = document.querySelector('.led-pip.wifi');
    const hingeLed = document.querySelector('.hinge-led');
    let ledFlashTimer = null;
    let flickerTimer = null;
    let wifiTarget = 0.85;
    let wifiGlow = 0.85;
    let hingeTarget = 0.85;
    let hingeGlow = 0.85;

    const blipWifi = (peak = 1.0) => {
      if (chassis?.classList.contains('is-sleeping')) return;
      wifiTarget = Math.max(wifiTarget, peak);
    };

    const tickSmoothLeds = () => {
      const isSleeping = chassis?.classList.contains('is-sleeping');
      if (isSleeping) {
        wifiTarget = 0;
        hingeTarget = 0;
      }

      wifiGlow += (wifiTarget - wifiGlow) * (isSleeping ? 0.22 : 0.18);
      hingeGlow += (hingeTarget - hingeGlow) * (isSleeping ? 0.22 : 0.11);

      if (wifiLed) {
        if (isSleeping && wifiGlow < 0.03) {
          wifiLed.style.opacity = '';
          wifiLed.style.background = '';
          wifiLed.style.boxShadow = '';
        } else if (!isSleeping) {
          const r = Math.round(58 + wifiGlow * 197);
          const g = Math.round(38 + wifiGlow * 186);
          const b = Math.round(8 + wifiGlow * 62);
          wifiLed.style.opacity = (0.35 + wifiGlow * 0.65).toFixed(3);
          wifiLed.style.background = `rgb(${r}, ${g}, ${b})`;
          wifiLed.style.boxShadow = wifiGlow > 0.25
            ? `0 0 ${(3 + wifiGlow * 11).toFixed(1)}px ${(wifiGlow * 1.5).toFixed(1)}px rgba(253, 224, 71, ${(wifiGlow * 0.92).toFixed(2)})`
            : 'none';
        }
      }

      if (hingeLed) {
        const hasStateAnim = chassis?.classList.contains('is-forging') ||
          chassis?.classList.contains('is-analyzing') ||
          chassis?.classList.contains('is-done') ||
          chassis?.classList.contains('is-error');
        if (isSleeping || hasStateAnim) {
          hingeLed.style.opacity = '';
          hingeLed.style.background = '';
          hingeLed.style.boxShadow = '';
        } else {
          const r = Math.round(14 + hingeGlow * 76);
          const g = Math.round(62 + hingeGlow * 193);
          const b = Math.round(32 + hingeGlow * 118);
          hingeLed.style.opacity = (0.45 + hingeGlow * 0.55).toFixed(3);
          hingeLed.style.background = `rgb(${r}, ${g}, ${b})`;
          hingeLed.style.boxShadow = hingeGlow > 0.28
            ? `0 0 ${(2 + hingeGlow * 12).toFixed(1)}px rgba(61, 255, 136, ${(hingeGlow * 0.9).toFixed(2)}), inset 0 1px 1px rgba(255,255,255,0.5)`
            : 'inset 0 1px 1px rgba(0,0,0,0.5)';
        }
      }

      requestAnimationFrame(tickSmoothLeds);
    };
    requestAnimationFrame(tickSmoothLeds);

    const scheduleLedFlicker = () => {
      clearTimeout(flickerTimer);
      const isSleeping = chassis?.classList.contains('is-sleeping');
      const isBusy = chassis?.classList.contains('is-forging') || chassis?.classList.contains('is-analyzing');

      if (!isSleeping) {
        if (isBusy) {
          // High-contrast smoothed I/O surges while analyzing or forging
          wifiTarget = Math.random() < 0.55 ? 0.9 + Math.random() * 0.1 : 0.06 + Math.random() * 0.18;
          hingeTarget = 0.25 + Math.random() * 0.75;
          flickerTimer = setTimeout(scheduleLedFlicker, 95 + Math.random() * 140);
          return;
        }

        // Idle: smooth high-contrast organic standby flicker & breath
        const roll = Math.random();
        wifiTarget = roll < 0.42 ? 0.94 + Math.random() * 0.06 : 0.08 + Math.random() * 0.22;
        hingeTarget = roll < 0.35 ? 0.22 + Math.random() * 0.2 : 0.85 + Math.random() * 0.15;
      }
      flickerTimer = setTimeout(scheduleLedFlicker, 550 + Math.random() * 1450);
    };
    scheduleLedFlicker();

    const flashLedState = (cls, ms = 2400) => {
      if (!chassis || chassis.classList.contains('is-sleeping')) return;
      chassis.classList.remove('is-done', 'is-error');
      void chassis.offsetWidth;
      chassis.classList.add(cls);
      clearTimeout(ledFlashTimer);
      ledFlashTimer = setTimeout(() => chassis.classList.remove(cls), ms);
    };

    this.bus.on('queue:updated', (items) => {
      if (!chassis || chassis.classList.contains('is-sleeping')) return;
      const isForging = items.some((i) => i.status === 'forging');
      const isAnalyzing = items.some((i) => i.status === 'analyzing');
      const wasBusy = chassis.classList.contains('is-forging') || chassis.classList.contains('is-analyzing');
      chassis.classList.toggle('is-forging', isForging);
      chassis.classList.toggle('is-analyzing', !isForging && isAnalyzing);
      if (!isForging && !isAnalyzing) {
        wifiTarget = 0.8;
        hingeTarget = 0.85;
      } else if (!wasBusy) {
        scheduleLedFlicker();
      }
    });
    this.bus.on('telemetry:progress', () => {
      blipWifi(0.85 + Math.random() * 0.15);
    });
    this.bus.on('batch:completed', () => flashLedState('is-done', 2600));
    this.bus.on('log', ({ level }) => {
      if (level === LOG_LEVEL.ERROR) flashLedState('is-error', 2200);
      else blipWifi(0.95);
    });

    // POWER Button (Loading screen first on wake — all LEDs off when powered down)
    document.getElementById('btn-hw-power')?.addEventListener('click', () => {
      const topScreen = document.getElementById('screen-top');
      const bottomScreen = document.getElementById('screen-bottom');
      const topBoot = document.getElementById('top-boot-overlay');
      const bottomBoot = document.getElementById('bottom-boot-overlay');
      const wasSleeping = topScreen?.classList.contains('screen-sleep');

      clearTimeout(this._powerTimer);
      if (wasSleeping) {
        chassis?.classList.remove('is-sleeping');
        wifiLed?.classList.remove('is-dim', 'is-bright');
        scheduleLedFlicker();
        topBoot?.classList.add('active', 'instant');
        bottomBoot?.classList.add('active', 'instant');
        requestAnimationFrame(() => {
          topScreen?.classList.remove('screen-sleep', 'screen-powering-off');
          bottomScreen?.classList.remove('screen-sleep', 'screen-powering-off');
          this.musicService.playPowerSound(true);
          this.runBootSequence(1150, 'WAKING');
        });
        this.bus.emit('log', { level: LOG_LEVEL.INFO, text: 'Console woke from Sleep Mode.' });
      } else {
        if (this.musicService.isPlaying) {
          this.musicService.stop();
          this.musicService.trackIndex = -1;
        }
        this.musicService.playPowerSound(false);
        chassis?.classList.remove('is-forging', 'is-analyzing', 'is-done', 'is-error');
        chassis?.classList.add('is-sleeping');
        topScreen?.classList.add('screen-powering-off');
        bottomScreen?.classList.add('screen-powering-off');
        this._powerTimer = setTimeout(() => {
          topScreen?.classList.remove('screen-powering-off');
          bottomScreen?.classList.remove('screen-powering-off');
          topScreen?.classList.add('screen-sleep');
          bottomScreen?.classList.add('screen-sleep');
        }, 420);
        this.bus.emit('log', { level: LOG_LEVEL.INFO, text: 'Console entered Sleep Mode (press POWER to wake).' });
      }
    });

    // D-Pad Scroll & Tactile Press Handlers
    const queueList = document.getElementById('queue-list');
    const consoleOutput = document.getElementById('console-output');
    const dpadWell = document.querySelector('.d-pad-well');

    [
      { id: 'dpad-up', cls: 'press-up', dy: -60 },
      { id: 'dpad-down', cls: 'press-down', dy: 60 },
      { id: 'dpad-left', cls: 'press-left', dy: 0 },
      { id: 'dpad-right', cls: 'press-right', dy: 0 }
    ].forEach(({ id, cls, dy }) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener('pointerdown', () => {
        dpadWell?.classList.add(cls);
        this.musicService.playClick('dpad');
      });
      const clear = () => dpadWell?.classList.remove(cls);
      btn.addEventListener('pointerup', clear);
      btn.addEventListener('pointerleave', clear);
      btn.addEventListener('pointercancel', clear);
      if (dy !== 0) {
        btn.addEventListener('click', () => {
          queueList?.scrollBy({ top: dy, behavior: 'smooth' });
          consoleOutput?.scrollBy({ top: dy, behavior: 'smooth' });
        });
      }
    });

    // 9. Movable Circle Pad & C-Stick
    this.bindAnalogStick(
      document.querySelector('.circle-pad'),
      document.querySelector('.circle-pad-disc'),
      11,
      (_nx, ny) => {
        if (Math.abs(ny) > 0.35) {
          queueList?.scrollBy({ top: ny * 8 });
          consoleOutput?.scrollBy({ top: ny * 8 });
        }
      }
    );
    this.bindAnalogStick(
      document.querySelector('.c-stick-unit'),
      document.querySelector('.c-stick-nub'),
      4.5
    );

    // 10. Interactive VOL. & 3D Edge Sliders (VOL. persists to cache; dragging to OFF mutes)
    this.bindEdgeSlider(document.querySelector('.vol-slider'), (ratio) => {
      const vol = ratio >= 0.88 ? 0 : Math.max(0, 1 - ratio);
      this.musicService.setVolume(vol);
      this.musicService.playSliderTick();
      this.savePreferences();
    });
    this.bindEdgeSlider(document.querySelector('.depth-slider'), (ratio) => {
      const led = document.querySelector('.depth-led');
      const isOff = ratio > 0.82;
      if (led) led.classList.toggle('off', isOff);
      const depth = isOff ? 0 : Math.max(0, Math.min(1, 1 - ratio / 0.82));
      document.documentElement.style.setProperty('--depth-3d', depth.toFixed(2));
      this.musicService.playSliderTick();
    });
  }

  /**
   * Make a 3DS analog stick (Circle Pad or C-Stick) draggable with circular clamping and spring-back.
   */
  bindAnalogStick(wellEl, knobEl, maxRadius, onHoldMove) {
    if (!wellEl || !knobEl) return;

    let dragging = false;
    let rafId = null;
    let currentNx = 0;
    let currentNy = 0;

    const tick = () => {
      if (!dragging) return;
      if (onHoldMove) onHoldMove(currentNx, currentNy);
      rafId = requestAnimationFrame(tick);
    };

    const updateFromPointer = (clientX, clientY) => {
      const rect = wellEl.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }
      currentNx = dx / maxRadius;
      currentNy = dy / maxRadius;
      knobEl.style.transition = 'none';
      knobEl.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    };

    const release = () => {
      if (!dragging) return;
      dragging = false;
      currentNx = 0;
      currentNy = 0;
      if (rafId) cancelAnimationFrame(rafId);
      knobEl.classList.remove('is-dragging');
      knobEl.style.transition = 'transform 0.18s cubic-bezier(0.22, 1, 0.36, 1)';
      knobEl.style.transform = 'translate(0px, 0px)';
    };

    wellEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      dragging = true;
      knobEl.classList.add('is-dragging');
      wellEl.setPointerCapture(e.pointerId);
      updateFromPointer(e.clientX, e.clientY);
      if (onHoldMove) {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(tick);
      }
    });

    wellEl.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      updateFromPointer(e.clientX, e.clientY);
    });

    wellEl.addEventListener('pointerup', release);
    wellEl.addEventListener('pointercancel', release);
  }

  /**
   * Make an edge slider (VOL. / 3D) draggable along its track.
   */
  bindEdgeSlider(sliderEl, onChange) {
    if (!sliderEl) return;
    const track = sliderEl.querySelector('.edge-track');
    const thumb = sliderEl.querySelector('.edge-thumb');
    if (!track || !thumb) return;

    let dragging = false;

    const updateFromY = (clientY) => {
      const rect = track.getBoundingClientRect();
      const maxTop = Math.max(1, track.clientHeight - thumb.offsetHeight);
      const raw = clientY - rect.top - thumb.offsetHeight / 2;
      const clamped = Math.max(0, Math.min(maxTop, raw));
      thumb.style.top = `${clamped}px`;
      if (onChange) onChange(clamped / maxTop);
    };

    track.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      dragging = true;
      track.setPointerCapture(e.pointerId);
      updateFromY(e.clientY);
    });

    track.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      updateFromY(e.clientY);
    });

    const stop = () => { dragging = false; };
    track.addEventListener('pointerup', stop);
    track.addEventListener('pointercancel', stop);
  }
}

// Bootstrap Application
document.addEventListener('DOMContentLoaded', () => {
  window.smeltApp = new SmeltNextApplication();
});
