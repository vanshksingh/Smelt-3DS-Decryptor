/**
 * Smelt-Next — Ambient Handheld-Inspired Web Audio Synthesizer
 * Generates 4 selectable ambient tracks plus tactile UI sound effects,
 * all scaled live by the hardware VOL. slider.
 */
export class MusicService {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.isPlaying = false;
    this.volume = 0.45; // Default 45%
    this.timerId = null;
    this.step = 0;
    this._lastTickTime = 0;
    this.trackIndex = -1; // -1 = OFF, 0..3 = active track

    this.tracks = [
      {
        name: 'eShop Breeze',
        tempoMs: 650,
        wave: 'sine',
        leadWave: 'triangle',
        chords: [
          [261.63, 329.63, 392.00, 493.88],
          [220.00, 261.63, 329.63, 392.00],
          [174.61, 220.00, 261.63, 329.63],
          [196.00, 246.94, 293.66, 392.00]
        ],
        melody: [523.25, 659.25, 587.33, 493.88, 523.25, 783.99, 659.25, 587.33]
      },
      {
        name: 'Starlight Menu',
        tempoMs: 720,
        wave: 'sine',
        leadWave: 'sine',
        chords: [
          [293.66, 369.99, 440.00, 554.37],
          [246.94, 293.66, 369.99, 440.00],
          [196.00, 246.94, 293.66, 369.99],
          [220.00, 277.18, 329.63, 440.00]
        ],
        melody: [587.33, 739.99, 880.00, 659.25, 587.33, 830.61, 739.99, 659.25]
      },
      {
        name: 'Midnight Lounge',
        tempoMs: 680,
        wave: 'triangle',
        leadWave: 'sine',
        chords: [
          [174.61, 220.00, 261.63, 329.63],
          [164.81, 196.00, 246.94, 293.66],
          [146.83, 174.61, 220.00, 261.63],
          [130.81, 164.81, 196.00, 246.94]
        ],
        melody: [440.00, 523.25, 493.88, 392.00, 349.23, 440.00, 392.00, 329.63]
      },
      {
        name: 'Retro Chime',
        tempoMs: 460,
        wave: 'triangle',
        leadWave: 'square',
        chords: [
          [261.63, 329.63, 392.00],
          [196.00, 246.94, 293.66],
          [220.00, 261.63, 329.63],
          [174.61, 220.00, 261.63]
        ],
        melody: [523.25, 587.33, 659.25, 783.99, 659.25, 783.99, 880.00, 783.99]
      }
    ];
  }

  _ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume * 0.45;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return true;
  }

  setVolume(level) {
    this.volume = level <= 0.05 ? 0 : Math.max(0, Math.min(1, level));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume * 0.45, this.ctx.currentTime, 0.04);
    }
  }

  /**
   * Cycles through all tracks and turns music OFF after the last track.
   * Returns { playing: boolean, trackName: string | null }.
   */
  cycleTrack() {
    const next = this.trackIndex + 1;
    if (next >= this.tracks.length) {
      this.trackIndex = -1;
      this.stop();
      return { playing: false, trackName: null };
    }
    this.trackIndex = next;
    this.start();
    return { playing: true, trackName: this.tracks[this.trackIndex].name };
  }

  start() {
    if (this.trackIndex < 0) this.trackIndex = 0;
    if (!this._ensureContext()) return;
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    this.isPlaying = true;
    this.step = 0;
    const track = this.tracks[this.trackIndex];
    this._scheduleStep();
    this.timerId = setInterval(() => this._scheduleStep(), track.tempoMs);
  }

  stop() {
    this.isPlaying = false;
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  _scheduleStep() {
    if (!this.isPlaying || !this.ctx || !this.masterGain || this.volume <= 0) return;
    const track = this.tracks[this.trackIndex] || this.tracks[0];
    const now = this.ctx.currentTime;

    if (this.step % 4 === 0) {
      const chord = track.chords[(this.step / 4) % track.chords.length];
      chord.forEach((freq) => this._playTone(freq, track.wave, now, 2.2, 0.13));
    }

    const note = track.melody[this.step % track.melody.length];
    if (this.step % 2 === 0 || this.step % 8 === 5) {
      const gain = track.leadWave === 'square' ? 0.05 : 0.12;
      this._playTone(note, track.leadWave, now + 0.02, 0.48, gain);
    }

    this.step += 1;
  }

  _playTone(freq, type, startTime, duration, peakGain) {
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.05);
  }

  /**
   * Tactile mechanical button click / UI chime (respects current VOL. slider).
   */
  playClick(kind = 'button') {
    if (this.volume <= 0.01 || !this._ensureContext()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    if (kind === 'abxy') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.035);
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.18, now + 0.005);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.06);
    } else if (kind === 'dpad') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.03);
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.16, now + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.045);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.035);
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.2, now + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.05);
    }
  }

  /**
   * Subtle slider detent tick while dragging VOL. / 3D sliders.
   */
  playSliderTick() {
    if (this.volume <= 0.01) return;
    const t = performance.now();
    if (t - this._lastTickTime < 75) return;
    this._lastTickTime = t;
    if (!this._ensureContext()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, now);
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.08, now + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.025);
  }

  /**
   * Boot / Wake ascending chime or Power-Off descending chime.
   */
  playPowerSound(isOn) {
    if (this.volume <= 0.01 || !this._ensureContext()) return;
    const now = this.ctx.currentTime;
    const notes = isOn ? [523.25, 659.25, 783.99, 1046.5] : [392.0, 293.66, 220.0];
    notes.forEach((freq, idx) => {
      this._playTone(freq, 'triangle', now + idx * 0.075, 0.26, 0.2);
    });
  }
}
