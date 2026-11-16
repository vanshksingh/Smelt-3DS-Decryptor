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
        mode: 'arp',
        tempoMs: 340,
        chordSteps: 6,
        wave: 'sine',
        leadWave: 'sine',
        chords: [
          [311.13, 392.00, 466.16, 587.33], // Ebmaj7
          [261.63, 311.13, 392.00, 466.16], // Cm7
          [207.65, 261.63, 311.13, 392.00], // Abmaj7
          [233.08, 293.66, 349.23, 466.16]  // Bb6
        ],
        melody: [932.33, 1174.66, 1046.50, 783.99, 932.33, 1244.51]
      },
      {
        name: 'Midnight Lounge',
        mode: 'lounge',
        tempoMs: 480,
        chordSteps: 8,
        wave: 'triangle',
        leadWave: 'sine',
        chords: [
          [146.83, 174.61, 220.00, 261.63, 329.63], // Dm9
          [130.81, 164.81, 196.00, 246.94, 293.66], // Cmaj9
          [116.54, 146.83, 174.61, 220.00, 261.63], // Bbmaj9
          [110.00, 138.59, 164.81, 196.00, 246.94]  // A7sus4/A7
        ],
        bass: [73.42, 73.42, 65.41, 65.41, 58.27, 58.27, 55.00, 55.00],
        melody: [440.00, 523.25, 493.88, 392.00, 349.23, 329.63, 293.66, 329.63]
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

    if (track.mode === 'arp') {
      const stepsPerChord = track.chordSteps || 6;
      const chordIdx = Math.floor(this.step / stepsPerChord) % track.chords.length;
      const chord = track.chords[chordIdx];

      if (this.step % stepsPerChord === 0) {
        chord.forEach((freq) => this._playTone(freq * 0.5, track.wave, now, 2.2, 0.08, 0.14));
      }

      // Shimmering celestial arpeggio on every beat + octave sparkle
      const arpNote = chord[this.step % chord.length] * (this.step % 3 === 2 ? 2 : 1);
      this._playTone(arpNote, 'sine', now + 0.01, 0.55, 0.085, 0.015);
      if (this.step % 6 === 3) {
        const bell = track.melody[chordIdx % track.melody.length];
        this._playTone(bell, 'triangle', now + 0.03, 0.9, 0.045, 0.01);
      }
      this.step += 1;
      return;
    }

    if (track.mode === 'lounge') {
      const stepsPerChord = track.chordSteps || 8;
      const chordIdx = Math.floor(this.step / stepsPerChord) % track.chords.length;
      const subStep = this.step % stepsPerChord;
      const chord = track.chords[chordIdx];

      // Deep warm bass on downbeats & syncopated pickup
      if (subStep === 0 || subStep === 3 || subStep === 6) {
        const bassFreq = track.bass[chordIdx * 2 % track.bass.length];
        this._playFilteredBass(bassFreq, now, subStep === 0 ? 0.95 : 0.42, 0.16);
      }

      // Syncopated lo-fi Rhodes chord stabs
      if (subStep === 1 || subStep === 5) {
        chord.forEach((freq) => this._playTone(freq, track.wave, now, 1.35, 0.065, 0.05));
      }

      // Sparse laid-back lead phrase
      if (subStep === 2 || subStep === 4 || subStep === 7) {
        const note = track.melody[(chordIdx * 2 + subStep) % track.melody.length];
        this._playTone(note, track.leadWave, now + 0.02, 0.72, 0.095, 0.03);
      }

      this.step += 1;
      return;
    }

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

  _playFilteredBass(freq, startTime, duration, peakGain) {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, startTime);
    filter.frequency.exponentialRampToValueAtTime(140, startTime + duration);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.025);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.05);
  }

  _playTone(freq, type, startTime, duration, peakGain, attack = 0.04) {
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + attack);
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
