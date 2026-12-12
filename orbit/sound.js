// The instrument is silent until explicitly enabled. Every voice has a scheduled release.
class Instrument {
  constructor() {
    this.on = false;
    this.context = null;
  }

  async toggle() {
    if (this.on) {
      this.on = false;
      clearInterval(this.chord);
      this.gain.gain.setTargetAtTime(0, this.context.currentTime, 0.055);

      return;
    }

    if (!this.context) {
      this.context = new AudioContext();
      this.gain = this.context.createGain();
      this.gain.connect(this.context.destination);
    }

    await this.context.resume();
    this.on = true;
    this.gain.gain.setTargetAtTime(0.32, this.context.currentTime, 0.05);

    this.sustain();
    this.chord = setInterval(() => this.sustain(), 6200);
    this.arrive(3);
  }

  sustain() {
    this.note(73.416, 0, 3, 9, 0.183);
    this.note(110, 0.06, 2, 10, 0.096);
    this.note(146.832, 0.41, 2.2, 9, 0.058);
    this.note(220.3, 0.89, 3.7, 7, 0.038);
  }

  note(hz, delay, rise, length, level, slide = 1) {
    if (!this.on) {
      return;
    }

    const ctx = this.context;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    const time = ctx.currentTime + delay;

    osc.frequency.setValueAtTime(hz, time);
    osc.frequency.exponentialRampToValueAtTime(hz * slide, time + length);
    amp.gain.setValueAtTime(0, time);
    amp.gain.linearRampToValueAtTime(level, time + rise);
    amp.gain.exponentialRampToValueAtTime(0.0001, time + length);
    osc.connect(amp);
    amp.connect(this.gain);
    osc.start(time);
    osc.stop(time + length + 0.02);
  }

  arrive(index) {
    if (!this.on) {
      return;
    }

    const hz = 220 * 2 ** ([0, 3, 5, 7, 10, 12, 15, 17][index % 8] / 12);

    this.note(hz, 0, 0.065, 2.2, 0.17);
    this.note(hz * 2.006, 0.074, 0.048, 2.9, 0.09);
    this.note(hz * 3, 0.138, 0.042, 2.7, 0.04);
  }

  collapse(count, step, delay) {
    if (!this.on) {
      return;
    }

    this.note(220, delay, 0.18, 2.72, 0.128, 0.15);
    this.note(54, delay, 0.32, 4.1, 0.25, 0.73);

    for (let i = 0; i < Math.min(count, 12); i++) {
      this.note(880 - i * 33, delay + 1.16 + i * step, 0.17, 1.54, 0.088, 0.15);
      this.note(101, delay + 2.68 + i * step, 0.03, 0.61, 0.21, 0.29);
    }
  }

  fire() {
    if (!this.on) {
      return;
    }

    this.note(194, 0, 0.014, 1.53, 0.41, 0.14);
    this.note(48, 0, 0.13, 2.25, 0.34, 0.52);

    for (const [i, f] of [220, 293.66, 329.63, 440, 493.88, 659.25, 880, 1174.66].entries()) {
      this.note(f, 0.32 + i * 0.093, 0.08, 2.2, 0.095, 1.006);
      this.note(f * 2.01, 1.04 + i * 0.093, 0.016, 1.89, 0.032);
    }
  }
}
