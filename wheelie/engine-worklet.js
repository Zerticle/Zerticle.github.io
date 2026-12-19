// Engine sound, built the way a real engine makes it: each cylinder firing
// sends a pressure pulse down the exhaust. The pulse is a short burst
// (mostly a thump, partly hiss), it rings in the header pipe (a tuned
// delay with damping), then a muffler rounds it off. A bike's character
// comes from its firing order (one, two uneven or four even bangs per
// two crank turns), the length of its pipe and how much its muffler
// lets through.
// Copyright (c) 2026. All rights reserved.

class EngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 1100, minValue: 0, maxValue: 20000, automationRate: 'k-rate' },
      { name: 'gas', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'cut', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },   // 1 = limiter cutting
      { name: 'run', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }
  constructor(opts) {
    super();
    this.ph = 0; this.e = 0; this.jit = 1; this.t = 0;
    this.rpm = 1100; this.gas = 0; this.run = 0;
    this.buf = new Float32Array(8192); this.w = 0; this.lpLoop = 0;
    this.m1 = 0; this.m2 = 0; this.dcx = 0; this.dcy = 0; this.mk = 0; this.cg = 1;
    this.seed = 22222;
    this.cfg = null;
    if (opts && opts.processorOptions && opts.processorOptions.cfg) this.setCfg(opts.processorOptions.cfg);
    this.port.onmessage = (e) => { if (e.data && e.data.cfg) this.setCfg(e.data.cfg); };
  }
  setCfg(c) { this.cfg = c; this.redline = c.redline || 10000; }
  rand() {   // xorshift, -1..1
    let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x | 0;
    return ((x >>> 0) / 4294967296) * 2 - 1;
  }
  process(inputs, outputs, params) {
    const out = outputs[0][0], c = this.cfg;
    if (!c || !out) return true;
    const sr = sampleRate, n = out.length;
    const tRpm = params.rpm[0], tGas = params.gas[0], cut = params.cut[0], tRun = params.run[0];
    const decay = Math.exp(-1 / (sr * c.decay / 1000));
    const D = Math.min(this.buf.length - 1, Math.max(1, Math.round(sr * c.pipe / 1000)));
    const mask = this.buf.length - 1;
    // limiter style: rough ones drop random bangs and crack the rest; a soft one
    // (a high-revving multi) keeps every bang and just ducks fast, so it stays a clean tone
    const soft = c.cutLevel != null, cutTo = cut > 0.5 ? (soft ? c.cutLevel : 1) : 1;
    const cgK = 1 - Math.exp(-1 / (sr * 0.0015));
    const dcP = c.dc || 0.995;   // a higher cutoff stops the low thump when bangs drop out
    for (let i = 0; i < n; i++) {
      // smooth the controls so the sound never steps
      this.rpm += (tRpm - this.rpm) * 0.004;
      this.gas += (tGas - this.gas) * 0.003;
      this.run += (tRun - this.run) * 0.002;
      const rf = Math.min(1.1, this.rpm / this.redline);
      // crank: one cycle = two turns. Lumpy cams make the idle lope a little.
      const prev = this.ph;
      this.ph += this.rpm / 120 / sr * this.jit;
      if (this.ph >= 1) {
        this.ph -= 1;
        const idle = Math.max(0, 1 - rf / 0.35);
        this.jit = 1 + c.lope * idle * this.rand();
      }
      for (let k = 0; k < c.fires.length; k++) {
        const f = c.fires[k][0];
        const crossed = prev <= this.ph ? (prev < f && this.ph >= f) : (prev < f || this.ph >= f);
        if (!crossed) continue;
        // on the limiter it misfires: some bangs go missing, the rest crack
        if (!soft && cut > 0.5 && this.rand() > -0.8) continue;
        const load = 0.32 + 0.68 * this.gas;
        this.e += c.fires[k][1] * load * (0.75 + 0.25 * rf) * (0.92 + 0.08 * this.rand()) * (cut > 0.5 && !soft ? (c.cutCrack != null ? c.cutCrack : 1.8) : 1);
      }
      // the bang: a thump with some hiss in it
      const exc = this.e * ((1 - c.noise) + c.noise * this.rand());
      this.e *= decay;
      // header pipe: the pulse bounces back and forth, losing its edge each trip
      const back = this.buf[(this.w - D) & mask];
      this.lpLoop += c.damp * (back - this.lpLoop);
      const y = exc + c.fb * this.lpLoop;
      this.buf[this.w] = y; this.w = (this.w + 1) & mask;
      // muffler: opens up with the throttle and the revs
      const fc = c.muffler * (0.6 + 0.5 * this.gas + 0.4 * rf);
      const a = 1 - Math.exp(-2 * Math.PI * fc / sr);
      this.m1 += a * (y - this.m1);
      this.m2 += a * (this.m1 - this.m2);
      let v = this.m2 * (1 - c.raw) + y * c.raw;
      // valvetrain clatter and, for the four, the high whine of the engine
      this.mk = 0.7 * this.mk + 0.3 * this.rand();
      v += (this.rand() - this.mk) * c.mech * (0.2 + rf);
      if (c.whine) { this.t += this.rpm / 60 * c.whineMult / sr; if (this.t > 1) this.t -= 1; v += Math.sin(2 * Math.PI * this.t) * c.whine * rf * rf; }
      // block DC (the bangs all push one way)
      this.dcy = v - this.dcx + dcP * this.dcy; this.dcx = v;
      this.cg += (cutTo - this.cg) * cgK;
      out[i] = this.dcy * c.gain * this.run * this.cg;
    }
    return true;
  }
}
registerProcessor('engine', EngineProcessor);
