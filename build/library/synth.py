"""Instruments and effects behind Cutline's built-in music and sounds (everything is computed here, nothing is sampled)."""
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

SR = 44100
rng = np.random.default_rng(7)
NOTE = {n: i for i, n in enumerate("C C# D D# E F F# G G# A A# B".split())}
def hz(m): return 440.0 * 2 ** ((m - 69) / 12)
def midi(name):  # "A#3" -> 58
    return NOTE[name[:-1]] + 12 * (int(name[-1]) + 1)
def tt(d): return np.arange(int(d * SR)) / SR
def filt(x, kind, f, order=2):
    return sosfilt(butter(order, np.clip(np.atleast_1d(f), 20, SR * .45) if kind == "bandpass" else min(max(f, 20), SR * .45), kind, fs=SR, output="sos"), x, axis=0)
def lp(x, f, o=2): return filt(x, "lowpass", f, o)
def hp(x, f, o=2): return filt(x, "highpass", f, o)
def bp(x, a, b, o=2): return filt(x, "bandpass", [a, b], o)
def noise(n): return rng.standard_normal(n)
def edge(x, a=.004, r=.02):
    n, A, R = len(x), int(a * SR), int(r * SR); e = np.ones(n)
    if A: e[:min(A, n)] = np.linspace(0, 1, A)[:n]
    if R: e[-min(R, n):] *= np.linspace(1, 0, R)[-min(R, n):]
    return x * e
def sweep_lp(x, f0, f1, blocks=64):  # a filter that opens or closes, done in overlapping pieces
    n = len(x); fs = np.geomspace(f0, f1, blocks); out = np.zeros(n); w = n // blocks + 1
    layers = {}
    pos = np.linspace(0, blocks - 1, n); i0 = np.floor(pos).astype(int); fr = pos - i0
    for b in range(blocks):
        use = (i0 == b) | (i0 == b - 1)
        if not use.any(): continue
        a, z = np.argmax(use), n - np.argmax(use[::-1]); pre = max(0, a - 2000)
        y = lp(x[pre:z], fs[b])[a - pre:]
        g = np.where(i0[a:z] == b, 1 - fr[a:z], fr[a:z]); out[a:z] += y * g
    return out

# ---- instruments: f(midi note, seconds, velocity) -> mono ----
def rhodes(m, d, v=1):
    t = tt(d + .5); f = hz(m); dec = np.exp(-t * (1.1 + f / 900))
    mod = np.sin(2*np.pi*f*t) * 1.3 * v * np.exp(-t * 3) + np.sin(2*np.pi*f*14*t) * .16 * v * np.exp(-t * 14)
    x = np.sin(2*np.pi*f*t + mod) * dec + .22*np.sin(2*np.pi*2*f*t) * dec**2
    return edge(x * (1 + .12*np.sin(2*np.pi*4.6*t)), .003, .4) * v * .5
def piano(m, d, v=1, felt=True):
    t = tt(d + 1.0); f = hz(m); x = np.zeros_like(t); B = 3e-4
    for k in range(1, 12 if felt else 18):
        fk = f * k * np.sqrt(1 + B*k*k)
        if fk > 9000: break
        amp = np.exp(-k * (.62 if felt else .38)) * (1 + .3*np.sin(k*2.1))
        x += amp * (np.sin(2*np.pi*fk*t) + .6*np.sin(2*np.pi*fk*1.0009*t + k)) * np.exp(-t * (.7 + .33*k + f/700))
    thump = lp(noise(len(t)), 500 if felt else 1200) * np.exp(-t * 60) * .25
    off = np.where(t < d, 1, np.exp(-(t - d) * 6))
    return edge((x + thump) * off, .004, .3) * v * .55
def pluck(m, d, v=1, bright=2600):
    t = tt(d + .4); f = hz(m)
    x = sum(np.sin(2*np.pi*f*k*t + k) / k * np.exp(-t * (3 + 2.2*k)) for k in range(1, 14) if f*k < 12000)
    return edge(lp(x, bright), .002, .2) * v * .5
def guitar(m, d, v=1):  # Karplus-Strong string
    f = hz(m); n = int((d + .6) * SR); N = max(2, int(SR / f)); y = np.zeros(n); buf = lp(noise(N), 4200) ; buf -= buf.mean(); damp = .4985 if m < 60 else .4965
    y[:N] = buf
    for a in range(N, n, N):  # block at a time: each period is the last one, slightly smoothed
        z = min(n, a + N); prev = y[a - N:z - N]; prev1 = np.concatenate([[y[a - N - 1] if a - N > 0 else 0], prev[:-1]]); y[a:z] = damp * (prev + prev1)
    return edge(y / (np.abs(y).max() + 1e-9), .001, .15) * v * .45
def saws(m, d, v=1, n=5, spread=.012, cut=2200):
    t = tt(d); f = hz(m); x = np.zeros_like(t)
    for i in range(n):
        ff = f * (1 + spread * (i/(n-1) - .5) * 2 if n > 1 else 1); ph = (ff*t + rng.random()) % 1; x += 2*ph - 1
    return lp(x / n, cut, 4) * v
def pad(m, d, v=1, cut=1100):
    x = saws(m, d + 1.2, 1, 6, .009, cut); a = min(d*.45, 1.4); return edge(x, a, 1.2) * v * .5
def strings(m, d, v=1):
    t = tt(d + .7); f = hz(m); vib = .0035*np.sin(2*np.pi*5.4*t)*np.minimum(1, t/.6); x = np.zeros_like(t)
    for i in range(4):
        ph = np.cumsum(f*(1 + vib + (i-1.5)*.0028))/SR + rng.random(); x += 2*(ph % 1) - 1
    return edge(lp(hp(x/4, 160), 3000), .18, .6) * v * .6
def bell(m, d, v=1):
    t = tt(d + 1.4); f = hz(m)
    return edge(sum(a*np.sin(2*np.pi*f*r*t)*np.exp(-t*q) for r, a, q in [(1,1,2.2),(2.01,.5,3),(2.76,.35,4.5),(5.4,.18,8)]), .002, .6) * v * .4
def bass(m, d, v=1, drive=1.4):
    t = tt(d); f = hz(m); x = np.sin(2*np.pi*f*t) + .28*np.sin(2*np.pi*2*f*t) + .1*np.sin(2*np.pi*3*f*t)
    return edge(np.tanh(x*drive)*np.exp(-t*.7), .006, .05) * v * .6
def sbass(m, d, v=1, cut=700):
    x = saws(m, d, 1, 2, .004, cut) + .7*np.sin(2*np.pi*hz(m)*tt(d)); return edge(np.tanh(x*1.5), .004, .03) * v * .5
def lead(m, d, v=1, cut=3500):
    t = tt(d + .1); f = hz(m)*(1 + .004*np.sin(2*np.pi*5.5*t)*np.minimum(1, t*3)); ph = np.cumsum(f)/SR
    x = np.sign(np.sin(2*np.pi*ph))*.5 + (2*(ph % 1) - 1)*.5; return edge(lp(x, cut), .01, .08) * v * .35
def cowbell(m, d, v=1):
    t = tt(.38); f = hz(m); x = np.sign(np.sin(2*np.pi*f*t)) + .8*np.sign(np.sin(2*np.pi*f*1.503*t)); return edge(np.tanh(bp(x, f*.9, f*5)*1.6)*np.exp(-t*9), .001, .05) * v * .45
def choir(m, d, v=1):
    x = saws(m, d + .9, 1, 5, .007, 5000); y = bp(x, 500, 900) + .7*bp(x, 1000, 1400) + .2*bp(x, 2400, 3000); return edge(y, .5, .9) * v * 1.1

# ---- drums ----
def kick(v=1, soft=False, long=False):
    t = tt(.9 if long else .4); f = 46 + (90 if soft else 150)*np.exp(-t*(28 if soft else 38)); x = np.sin(2*np.pi*np.cumsum(f)/SR)*np.exp(-t*(4 if long else 8.5))
    return edge(np.tanh(x*(1.2 if soft else 2)) + (0 if soft else hp(noise(len(t)), 2000)*np.exp(-t*300)*.25), .001, .05)*v*.95
def snare(v=1, soft=False):
    t = tt(.3); x = np.sin(2*np.pi*(185 + 60*np.exp(-t*40))*t)*np.exp(-t*22)*.6 + bp(noise(len(t)), 900, 5200 if soft else 9500)*np.exp(-t*(17 if soft else 14))*.8
    return edge(x, .001, .05)*v*.6
def clap(v=1):
    t = tt(.32); e = sum(np.where(t >= o, np.exp(-(t-o)*(90 if o < .03 else 16)), 0) for o in (0, .011, .022, .032)); return edge(bp(noise(len(t)), 900, 4200)*e, .001, .05)*v*.55
def rim(v=1): t = tt(.09); return edge((np.sin(2*np.pi*1700*t) + .6*np.sin(2*np.pi*820*t))*np.exp(-t*70), .0005, .02)*v*.35
def hat(v=1, open_=False, soft=False):
    t = tt(.32 if open_ else .07); return edge(filt(noise(len(t)), "highpass", 5200 if soft else 7200, 4)*np.exp(-t*(11 if open_ else 65)), .0005, .02)*v*.3
def shaker(v=1): t = tt(.11); return edge(bp(noise(len(t)), 4500, 11000)*np.sin(np.pi*np.minimum(1, t/.1))**2, .01, .02)*v*.22
def tom(m, v=1): t = tt(.8); f = hz(m)*(1 + .6*np.exp(-t*22)); return edge(np.tanh(1.4*np.sin(2*np.pi*np.cumsum(f)/SR))*np.exp(-t*5.5) + lp(noise(len(t)), 900)*np.exp(-t*35)*.4, .001, .1)*v*.85
def crash(v=1): t = tt(2.6); return edge(hp(noise(len(t)), 3800)*np.exp(-t*1.9), .002, .5)*v*.28

# ---- effects ----
def room(sec=1.8, bright=5000, pre=.015):
    t = tt(sec); ir = np.stack([lp(noise(len(t)), bright), lp(noise(len(t)), bright)], 1)*np.exp(-t*6.9/sec)[:, None]
    ir = np.vstack([np.zeros((int(pre*SR), 2)), ir]); return ir/np.sqrt((ir**2).sum(0))
def reverb(x, ir, mix):
    y = np.stack([fftconvolve(x[:, c], ir[:, c])[:len(x)] for c in (0, 1)], 1); return x + hp(y, 180)*mix
def echo(x, sec, fb=.4, mix=.3, taps=5):
    y = np.zeros_like(x); n = int(sec*SR)
    for k in range(1, taps + 1):
        if n*k < len(x): y[n*k:] += lp(x[:-n*k], 5200/k**.6)[:, ::-1 if k % 2 else 1]*fb**(k-1)
    return x + hp(y, 250)*mix

class Song:
    """A timeline in beats with named tracks; every track has its own level, place and effects."""
    def __init__(s, bpm, bars, swing=0, tail=3.0, beats=4):
        s.bpm, s.bars, s.beats, s.swing = bpm, bars, beats, swing; s.b = 60/bpm
        s.n = int((bars*beats*s.b + tail)*SR); s.tr = {}; s.kicks = []
    def at(s, beat):
        e = beat*4; i = int(round(e)); 
        return (beat + (s.swing/4 if abs(e - i) < 1e-6 and i % 2 else 0) + (s.swing/2 if abs(e - i) < 1e-6 and i % 4 == 2 and s.swing else 0))*s.b
    def put(s, name, beat, x, pan=0, human=.004):
        a = s.tr.setdefault(name, np.zeros((s.n, 2))); i = max(0, int((s.at(beat) + (rng.normal(0, human) if human else 0))*SR)); z = min(s.n, i + len(x))
        if i >= s.n: return
        l, r = np.cos((pan+1)*np.pi/4)*1.414, np.sin((pan+1)*np.pi/4)*1.414; a[i:z, 0] += x[:z-i]*l; a[i:z, 1] += x[:z-i]*r
        if name == "kick": s.kicks.append(i)
    def duck(s, name, depth=.6, rel=.28):
        g = np.ones(s.n); k = 1 - depth*np.exp(-tt(rel*2.5)/rel*2.2)
        for i in s.kicks: z = min(s.n, i + len(k)); g[i:z] = np.minimum(g[i:z], k[:z-i])
        if name in s.tr: s.tr[name] *= g[:, None]
    def fx(s, name, f):
        if name in s.tr: s.tr[name] = f(s.tr[name])
    def mix(s, levels, fade=2.5):
        out = sum(s.tr[k]*levels.get(k, 1) for k in s.tr); out = hp(out, 28); n = int(fade*SR); out[-n:] *= np.cos(np.linspace(0, np.pi/2, n))[:, None]**1.5
        rms = np.sqrt((out**2).mean()); out *= .16/rms; return np.tanh(out*1.05)*.95
