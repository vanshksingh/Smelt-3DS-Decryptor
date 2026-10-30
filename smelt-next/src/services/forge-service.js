/**
 * Smelt Next — Web Worker Orchestration & RPC Service
 */
import { ROM_STATUS, LOG_LEVEL } from '../core/constants.js';

export class ForgeService {
  constructor(eventBus, queueStore) {
    this.bus = eventBus;
    this.queue = queueStore;
    this.worker = null;
    this.isProcessingBatch = false;
    this.activeRequests = new Set();
    this.initWorker();
    this.loadBundledSeedDB();
  }

  async loadBundledSeedDB() {
    try {
      const response = await fetch(new URL('assets/seeddb.bin', window.location.href));
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const buffer = await response.arrayBuffer();
      this.loadSeedDB(buffer);
    } catch (err) {
      this.bus.emit('log', {
        level: LOG_LEVEL.WARN,
        text: `Bundled seeddb.bin could not be loaded (${err.message}). Seed-crypto titles may fail.`
      });
    }
  }

  initWorker() {
    try {
      if (this.worker) {
        this.worker.terminate();
      }
      this.worker = new Worker(new URL('../workers/decrypt.worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => this.handleWorkerMessage(e.data);
      this.worker.onerror = (err) => {
        this.handleFatalWorkerError(err?.message || 'Worker thread crashed');
      };
      this.worker.onmessageerror = () => {
        this.handleFatalWorkerError('Worker message serialization failed');
      };
    } catch (err) {
      this.handleFatalWorkerError(`Failed to initialize Web Worker: ${err.message}`);
    }
  }

  handleFatalWorkerError(reason) {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // Ignore terminate errors
      }
      this.worker = null;
    }

    for (const fileId of this.activeRequests) {
      this.queue.updateItem(fileId, {
        status: ROM_STATUS.ERROR,
        errorMessage: reason
      });
    }
    this.activeRequests.clear();

    this.bus.emit('log', { level: LOG_LEVEL.ERROR, text: `Worker thread error: ${reason}` });

    if (this.isProcessingBatch) {
      this.isProcessingBatch = false;
      this.bus.emit('batch:completed');
    }
  }

  handleWorkerMessage(data) {
    const { type, fileId, analysis, percent, speedMBs, etaSeconds, text, level, resultBlob, finalFilename, error, count } = data;

    switch (type) {
      case 'SEEDDB_LOADED':
        this.bus.emit('log', { level: LOG_LEVEL.SUCCESS, text: `SeedDB ready! Loaded ${count} title seeds.` });
        break;

      case 'ANALYSIS_COMPLETE':
        this.activeRequests.delete(fileId);
        if (analysis?.status === 'invalid') {
          this.queue.updateItem(fileId, {
            analysis,
            status: ROM_STATUS.ERROR,
            errorMessage: analysis.message || 'Invalid ROM container'
          });
          this.bus.emit('log', {
            level: LOG_LEVEL.ERROR,
            text: `Rejected [${analysis.fileName || 'ROM'}]: ${analysis.message || 'invalid container'}`
          });
          break;
        }
        this.queue.updateItem(fileId, {
          analysis,
          status: ROM_STATUS.READY
        });
        this.bus.emit('log', {
          level: LOG_LEVEL.INFO,
          text: `Analyzed [${analysis.fileName}]: ${analysis.analysisState?.toUpperCase()} · ${analysis.titleId || 'Unknown ID'}`
        });
        break;

      case 'LOG':
        this.bus.emit('log', { level: level || LOG_LEVEL.INFO, text });
        break;

      case 'PROGRESS':
        this.queue.updateItem(fileId, {
          progress: percent,
          speedMBs
        });
        this.bus.emit('telemetry:progress', {
          fileId,
          percent,
          speedMBs,
          etaSeconds
        });
        
        // Pedometer hook
        const stepsEl = document.getElementById('hud-steps');
        if (stepsEl && percent % 5 === 0) { // update periodically
            const mb = data.processedBytes ? Math.floor(data.processedBytes / (1024 * 1024)) : 0;
            stepsEl.textContent = `${mb} MB`;
        }
        
        break;

      case 'PROCESS_COMPLETE': {
        this.activeRequests.delete(fileId);
        const updated = this.queue.updateItem(fileId, {
          status: ROM_STATUS.COMPLETED,
          progress: 100,
          resultBlob,
          finalFilename
        });
        if (updated) {
          this.bus.emit('forge:item-completed', { fileId, resultBlob, finalFilename });
        }
        this.processNextInBatch();
        break;
      }

      case 'PROCESS_ERROR':
        this.activeRequests.delete(fileId);
        this.queue.updateItem(fileId, {
          status: ROM_STATUS.ERROR,
          errorMessage: error
        });
        this.bus.emit('log', { level: LOG_LEVEL.ERROR, text: `Failed forging ROM: ${error}` });
        this.processNextInBatch();
        break;
    }
  }

  analyzeROM(item) {
    if (!this.worker) this.initWorker();
    if (!this.worker) return;
    this.activeRequests.add(item.id);
    this.queue.updateItem(item.id, { status: ROM_STATUS.ANALYZING });

    this.worker.postMessage({
      type: 'ANALYZE_FILE',
      payload: {
        fileId: item.id,
        file: item.file
      }
    });
  }

  loadSeedDB(buffer) {
    if (!this.worker) this.initWorker();
    this.worker.postMessage({
      type: 'LOAD_SEEDDB',
      payload: { buffer }
    });
  }

  startBatchForge(options = {}) {
    if (this.queue.getAll().length === 0) {
      this.bus.emit('log', { level: LOG_LEVEL.WARN, text: 'Batch queue is empty. Ingest 3DS ROMs first.' });
      return;
    }

    if (!this.queue.hasPending()) {
      this.queue.resetAllForReforge();
    }

    this.batchOptions = options;
    this.isProcessingBatch = true;
    this.bus.emit('batch:started');
    this.processNextInBatch();
  }

  processSingleItem(id, options = {}) {
    const item = this.queue.getItem(id);
    if (!item || !item.file) return;

    if (!this.worker) this.initWorker();
    if (!this.worker) return;

    this.activeRequests.add(id);
    this.queue.updateItem(id, {
      status: ROM_STATUS.FORGING,
      progress: 0,
      speedMBs: 0
    });

    this.bus.emit('log', { level: LOG_LEVEL.INFO, text: `Dispatching "${item.name}" to hardware stream worker...` });

    this.worker.postMessage({
      type: 'PROCESS_ROM',
      payload: {
        fileId: item.id,
        file: item.file,
        options: {
          outputFormat: options.outputFormat || 'same',
          suffix: options.suffix || '_decrypted'
        }
      }
    });
  }

  processNextInBatch() {
    if (!this.isProcessingBatch) return;

    const next = this.queue.getNextPending();
    if (!next) {
      this.isProcessingBatch = false;
      this.bus.emit('batch:completed');
      this.bus.emit('log', { level: LOG_LEVEL.SUCCESS, text: 'All batch queue operations finished!' });
      return;
    }

    this.processSingleItem(next.id, this.batchOptions);
  }
}
