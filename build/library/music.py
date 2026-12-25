"""Cutline's built-in music: python music.py <out folder> [name ...]. Original pieces, free to use anywhere."""
import sys, os, subprocess, wave
from synth import *

Q = {"maj7": (0,4,7,11), "m7": (0,3,7,10), "m9": (0,3,7,10,14), "maj9": (0,4,7,11,14), "7": (0,4,7,10), "9": (0,4,7,10,14), "maj": (0,4,7), "min": (0,3,7), "sus2": (0,2,7), "sus4": (0,5,7), "add9": (0,4,7,14), "madd9": (0,3,7,14), "m7b5": (0,3,6,10), "dim": (0,3,6), "5": (0,7,12)}
def ch(s):  # "D3 m9" -> notes
    r, q = s.split(); r = midi(r); return [r + x for x in Q[q]]
def bars_of(prog, bars): return [ch(prog[i % len(prog)]) for i in range(bars)]
def crackle(n, v=1):
    x = np.zeros((n, 2)); k = rng.integers(0, n, n//6500); x[k, rng.integers(0, 2, len(k))] = rng.normal(0, 1, len(k)); return (lp(x, 7000)*.5 + lp(hp(rng.standard_normal((n, 2)), 400), 3000)*.004)*v
def wow(x, depth=.0011, rate=.7):  # a worn tape's slow wobble
    t = np.arange(len(x)) + depth*SR*np.sin(2*np.pi*rate*np.arange(len(x))/SR)*(1/(2*np.pi*rate)); t = np.clip(t, 0, len(x)-1); return np.stack([np.interp(t, np.arange(len(x)), x[:, c]) for c in (0, 1)], 1)

def lofi(bpm, prog, melody, bars=24, inst=rhodes, mel=pluck, dusty=1, kp=((0, 1), (1.75, .6), (2.5, .85)), seed=1):
    global rng; s = Song(bpm, bars, swing=.16); C = bars_of(prog, bars)
    for b, c in enumerate(C):
        o = b*4; full = 2 <= b < bars-2; thin = b % 8 == 7
        for hit, v, L in ((0, .8, 2.3), (2.5, .5, 1.4)):
            for i, m in enumerate(c): s.put("keys", o+hit+i*.018, inst(m+12 if m < 53 else m, L*s.b, v*(.9 if i else 1)), (i-1.5)*.16)
        if full:
            for h, v in kp:
                if not (thin and h > 2): s.put("kick", o+h, kick(v, soft=True), 0, .003)
            for h in (1, 3): s.put("snare", o+h+.02, snare(.8, soft=True), .05)
            for h in np.arange(0, 4, .5): s.put("hat", o+h, hat(.55 + .35*(h % 1 == 0), soft=True), .25, .006)
            if b % 2: s.put("hat", o+3.75, hat(.4, soft=True), .25)
            r = c[0] - 12 if c[0] > 47 else c[0]
            for h, L, v, up in ((0, 1.4, 1, 0), (1.75, .6, .7, 0), (2.5, 1.1, .85, 7 if b % 2 else 0)): s.put("bass", o+h, bass(r - (12 if r > 43 else 0) + up, L*s.b, v))
        if b >= 4 and (b//4) % 2 == 1 or b >= bars-6:
            for h, m, L, v in melody[b % len(melody)]: s.put("mel", o+h, mel(m, L*s.b, v), -.2)
    s.fx("mel", lambda x: echo(x, s.b*.75, .45, .4)); R = room(1.6, 3800)
    for k in ("keys", "mel"): s.fx(k, lambda x: reverb(x, R, .35))
    s.fx("snare", lambda x: reverb(x, room(.6, 4000), .22)); s.fx("keys", lambda x: lp(x, 3400)); s.duck("keys", .25); s.duck("bass", .35, .15)
    s.tr["dust"] = crackle(s.n, dusty*.5); y = s.mix(dict(keys=.62, bass=.75, kick=.9, snare=.6, hat=.5, mel=.5)); return lp(wow(y), 9500)

def m(*a):  # (beat, note, beats, loudness)
    return [(h, midi(n), L, v) for h, n, L, v in a]
def rainy(): return lofi(78, ["D3 m9","G2 9","C3 maj9","A2 m7"], [m((0,"A4",.5,.8),(.75,"C5",.5,.7),(1.5,"E5",1.2,.8),(3,"D5",.7,.6)), m((0,"B4",1,.7),(1.5,"D5",.5,.7),(2,"F5",1.4,.7)), m((.5,"E5",.7,.8),(1.5,"D5",.5,.6),(2,"B4",.5,.7),(2.75,"G4",1,.7)), m((0,"A4",2,.7))])
def latebus(): return lofi(84, ["F3 maj9","E3 m7","D3 m9","C3 maj7"], [m((0,"C5",.6,.7),(1,"E5",.5,.8),(1.75,"G5",1.2,.7)), m((0,"D5",.7,.7),(1.5,"B4",1.4,.6)), m((.5,"A4",.5,.7),(1,"C5",.5,.7),(1.5,"F5",.6,.8),(2.5,"E5",1.3,.7)), m((0,"D5",.5,.6),(.75,"E5",2,.7))], mel=bell, kp=((0,1),(.75,.5),(2.25,.9)))
def papercup(): return lofi(72, ["A2 m9","D3 m9","G2 9","C3 maj9"], [m((0,"E5",1.4,.7),(2,"C5",.6,.6),(3,"B4",.6,.6)), m((0,"A4",1,.7),(1.5,"F5",.5,.7),(2.25,"E5",1.4,.7)), m((0,"D5",.5,.7),(.75,"B4",.5,.6),(1.5,"G4",1.5,.7)), m((1,"G4",.5,.6),(1.5,"B4",.5,.6),(2,"D5",1.6,.7))], inst=piano, mel=guitar, dusty=1.3)

def slowmorning():
    s = Song(66, 18, tail=4); P = bars_of(["C3 add9","A2 madd9","F2 add9","G2 sus4"], 18); tune = [("G4",0,1.5),("E5",1.5,1),("D5",2.5,1.5),("C5",0,2),("E5",2,2),("A4",0,1.5),("C5",1.5,1),("F5",2.5,1.5),("D5",0,3.5)]
    for b, c in enumerate(P):
        o = b*4
        for i, x in enumerate(c): s.put("pad", o, pad(x+12, 4*s.b, .5, 900), (i-1.5)*.35, 0)
        seq = [c[0], c[2], c[1]+12, c[2]+12, c[-1]+12, c[2]+12, c[1]+12, c[2]]
        for i, x in enumerate(seq): s.put("pno", o+i*.5, piano(x if x > 47 else x+12, 1.6*s.b, .55 + .15*(i == 0)), -.15, .012)
        if b >= 4 and b < 17:
            for n, h, L in [t for j, t in enumerate(tune) if (0,0,0,1,1,2,2,2,3)[j] == b % 4]: s.put("tune", o+h, piano(midi(n)+(12 if b >= 12 else 0), L*s.b, .8), .15, .012)
    R = room(3.6, 5500); [s.fx(k, lambda x: reverb(x, R, w)) for k, w in (("pno", .4), ("tune", .5), ("pad", .5))]; return s.mix(dict(pno=.6, tune=.7, pad=.3), 4)
def deepwater():
    s = Song(60, 18, tail=6)
    for b, c in enumerate(bars_of(["D2 sus2","A#1 maj7","F2 add9","C2 sus2"], 9)):
        o = b*8
        for i, x in enumerate(c): s.put("pad", o, pad(x+12, 8*s.b, .7, 700), (i-1)*.5, 0); s.put("ch", o+2, choir(x+24, 5*s.b, .35), (1-i)*.5, 0)
        s.put("sub", o, edge(np.sin(2*np.pi*hz(c[0]+(12 if c[0] < 34 else 0))*tt(8*s.b)), 1.5, 2)*.3, 0, 0)
        for h in (1, 3.5, 5, 6.5): s.put("bell", o+h, bell(c[rng.integers(0, len(c))]+36+12*int(rng.random() < .3), 1.5, .4*rng.uniform(.5, 1)), rng.uniform(-.7, .7))
    R = room(5, 4500); [s.fx(k, lambda x: reverb(echo(x, .75, .5, .5) if k == "bell" else x, R, .8)) for k in ("pad", "ch", "bell")]; return s.mix(dict(pad=.6, ch=.4, sub=.9, bell=.45), 6)

def goodday():
    s = Song(112, 32); 
    for b, c in enumerate(bars_of(["C3 maj","G2 maj","A2 min","F2 maj"], 32)):
        o = b*4; on = b >= 4
        for h, v, up in ((0,1,0),(1,.6,1),(1.5,.7,1),(2.5,.7,1),(3,.6,0),(3.5,.75,1)):
            for i, x in enumerate(c + [c[0]+12, c[1]+12]): s.put("gtr", o+h+(i*.012 if not up else (4-i)*.01), guitar(x+12, .8*s.b, v*.7), -.3)
        if on and b % 16 != 15:
            for h in (0, 2): s.put("kick", o+h, kick(.9))
            if b % 2: s.put("kick", o+2.5, kick(.6))
            for h in (1, 3): s.put("clap", o+h, clap(.9), .05); 
            for h in np.arange(0, 4, .5): s.put("shk", o+h, shaker(1 if h % 1 else .6), .35)
            for h, L in ((0, .9), (1.5, .4), (2, .9), (3.5, .4)): s.put("bass", o+h, bass(c[0], L*s.b, .9))
        if b >= 8 and (b//8) % 2:
            for h, n, L in [((0,"E5",.5),(.5,"G5",.5),(1,"G5",1),(2.5,"A5",.5),(3,"G5",1)), ((0,"D5",.5),(.5,"G5",1),(2,"B4",.5),(2.5,"D5",1.4)), ((0,"C5",.5),(.5,"E5",.5),(1,"E5",1),(2.5,"D5",.5),(3,"C5",1)), ((0,"A4",.5),(.5,"C5",1),(2,"F5",.7),(3,"E5",.9))][b % 4]:
                s.put("mel", o+h, bell(midi(n), L*s.b, .8), .2); s.put("mel", o+h, pluck(midi(n)-12, L*s.b, .6, 4000), .2)
    R = room(1.3, 6000); [s.fx(k, lambda x: reverb(x, R, w)) for k, w in (("gtr", .2), ("clap", .3), ("mel", .35))]; return s.mix(dict(gtr=.6, kick=.85, clap=.6, shk=.6, bass=.65, mel=.5))
def brightideas():
    s = Song(120, 32)
    for b, c in enumerate(bars_of(["D3 add9","B2 m7","G2 add9","A2 sus4"], 32)):
        o = b*4; arp = [c[0], c[2], c[1]+12, c[2], c[0]+12, c[2], c[1]+12, c[2]]*2; build = min(1, (b % 16)/8+.4)
        for i, x in enumerate(arp): s.put("arp", o+i*.25, pluck(x+12, .3*s.b, .5+.25*(i % 4 == 0), 1200+3200*build), .3*(-1)**i)
        for i, x in enumerate(c): s.put("pad", o, pad(x+12, 4*s.b, .5, 1300), (i-1.5)*.4, 0)
        if b >= 4:
            for h in range(4): s.put("kick", o+h, kick(.8)); 
            for h in (.5, 1.5, 2.5, 3.5): s.put("hat", o+h, hat(.7), .2); s.put("bass", o+h-.5, bass(c[0]-(12 if c[0] > 45 else 0), .8*s.b, .85))
        if b >= 8:
            for h in (1, 3): s.put("clap", o+h, clap(.7))
        if b >= 16 and b < 31:
            for h, n, L in [((0,"F#5",1.4),(1.5,"E5",.5),(2,"D5",1.8)), ((0,"D5",.9),(1,"F#5",.9),(2,"A5",1.8)), ((0,"B5",1.4),(1.5,"A5",.5),(2,"G5",1.8)), ((0,"E5",1),(1,"D5",1),(2,"E5",1.8))][b % 4]: s.put("mel", o+h, piano(midi(n), L*s.b, .9, False), -.1)
    s.duck("pad", .55); s.duck("arp", .25); R = room(2, 6500); [s.fx(k, lambda x: reverb(echo(x, s.b*.75, .35, .25), R, .3)) for k in ("arp", "mel", "pad")]; return s.mix(dict(arp=.55, pad=.4, kick=.75, hat=.45, bass=.65, clap=.45, mel=.7))

def firstlight():
    s = Song(80, 24, tail=5); 
    for b, c in enumerate(bars_of(["A2 min","F2 maj","C3 maj","G2 maj"], 24)):
        o = b*4; k = min(1, b/14)
        for i, x in enumerate([c[0], c[2], c[0]+12, c[1]+12, c[2]+12, c[1]+12, c[0]+12, c[2]]): s.put("pno", o+i*.5, piano(x+12, 1.5*s.b, .5+.35*k, False), -.2, .008)
        if b >= 4:
            for i, x in enumerate(c): s.put("str", o, strings(x+12, 4*s.b, .3+.5*k), (i-1)*.5, 0)
            s.put("str", o, strings(c[0]-(12 if c[0] > 40 else 0), 4*s.b, .4+.4*k), .3, 0)
        if b >= 8:
            for h, n, L in [((0,"E5",3),(3,"D5",1)), ((0,"C5",2),(2,"A4",2)), ((0,"G5",3),(3,"E5",1)), ((0,"D5",4),)][b % 4]: s.put("vln", o+h, strings(midi(n)+(12 if b >= 16 else 0), L*s.b, .5+.4*k), -.35)
        if b >= 12:
            for h, v in ((0, 1), (1.5, .6), (2, .8), (3, .6), (3.5, .7)): s.put("tom", o+h, tom(36 if h in (0, 2) else 43, v*k), rng.uniform(-.3, .3))
        if b in (12, 16, 20): s.put("crash", o, crash(1), 0, 0); s.put("tom", o, kick(1, long=True))
    R = room(3.4, 6000); [s.fx(k, lambda x: reverb(x, R, .45)) for k in list(s.tr)]; return s.mix(dict(pno=.55, str=.55, vln=.5, tom=.55, crash=.4), 4)
def bigreveal():
    s = Song(100, 28, tail=5)
    for b, c in enumerate(bars_of(["D2 min","D2 min","A#1 maj","C2 maj"], 28)):
        o = b*4; k = min(1, .35 + b/18)
        for i in range(16): s.put("ost", o+i*.25, edge(strings(c[[0,0,2,0,1,0,2,1][i % 8]]+24, .14*s.b, .6+.4*(i % 4 == 0)), .004, .25), .25, .002)
        if b >= 4:
            for h, v in ((0,1),(.75,.6),(1.5,.8),(2.5,.7),(3,.9),(3.25,.5),(3.5,.7),(3.75,.8)): s.put("tom", o+h, tom(33 if h in (0, 1.5, 3) else 40, v*k), rng.uniform(-.4, .4), .003)
        if b >= 8:
            for i, x in enumerate([c[0], c[2], c[0]+12, c[1]+12]): s.put("brass", o, edge(saws(x+12, 3.7*s.b, .8*k, 5, .008, 900+1500*k), .06, .3), (i-1.5)*.3, 0)
        if b >= 16:
            for h, n, L in [((0,"D5",2),(2,"F5",2)), ((0,"A5",3),(3,"G5",1)), ((0,"F5",2),(2,"D5",2)), ((0,"E5",2),(2,"G5",2))][b % 4]: s.put("ch", o+h, choir(midi(n), L*s.b, .9), 0, 0); s.put("ch", o+h, strings(midi(n)+12, L*s.b, .5), -.3, 0)
        if b % 8 == 0 and b: s.put("boom", o, kick(1, long=True), 0, 0); s.put("boom", o, crash(1), 0, 0)
    R = room(3.2, 5500); [s.fx(k, lambda x: reverb(x, R, .4)) for k in list(s.tr)]; return s.mix(dict(ost=.5, tom=.7, brass=.5, ch=.5, boom=.6), 4)
def faraway():
    s = Song(62, 16, tail=5)
    for b, c in enumerate(bars_of(["A2 madd9","E2 min","F2 maj7","C3 maj"], 16)):
        o = b*4; [s.put("pno", o+h, piano(x+(12 if x < 45 else 0), 2*s.b, v), -.1, .015) for h, x, v in ((0,c[0],.7),(.5,c[2],.45),(1,c[1]+12,.5),(2,c[2],.45),(2.5,c[1]+12,.5),(3,c[2]+12,.4))]
        for h, n, L in [((0,"E5",1.5),(1.5,"D5",.5),(2,"C5",2)), ((0,"B4",3),(3,"G4",1)), ((0,"A4",1.5),(1.5,"C5",.5),(2,"E5",2)), ((0,"D5",1),(1,"C5",3))][b % 4]:
            if b >= 2: s.put("tune", o+h, piano(midi(n), L*s.b, .8), .15, .015)
        if b >= 6: [s.put("cello", o, strings(x, 4*s.b, .5), .3, 0) for x in (c[0], c[2])]
    R = room(4, 4800); [s.fx(k, lambda x: reverb(x, R, .5)) for k in list(s.tr)]; return s.mix(dict(pno=.6, tune=.75, cello=.38), 5)

def wrong():
    s = Song(70, 18, tail=5)
    for b in range(18):
        o = b*4; r = midi("D2") + (1 if b % 4 == 3 else 0)
        if b % 2 == 0: s.put("dr", o, edge(saws(r, 9*s.b, .7, 6, .02, 260), 2, 2.5), 0, 0); s.put("dr", o, edge(saws(r+6+12, 9*s.b, .25, 5, .03, 500), 3, 2.5), .4, 0)
        for h, v in ((0, 1), (.33, .6)): s.put("heart", o+h, kick(.8*v, soft=True), 0, 0); s.put("heart", o+2+h, kick(.6*v, soft=True), 0, 0)
        if b >= 3 and b % 2: s.put("bell", o+rng.choice([0, 1, 2]), piano(midi(["A5","G#5","D6","D#6"][b % 4]), 2, .5), rng.uniform(-.6, .6))
        if b >= 6: 
            for i in range(8): s.put("tr", o+i*.5, edge(strings(midi("D5")+(1 if b % 4 >= 2 else 0), .1, .4+.04*i), .01, .1), (-1)**i*.5)
        if b % 6 == 5: n = int(4*s.b*SR); s.put("rise", o, sweep_lp(noise(n), 200, 5000)*np.linspace(0, 1, n)**2*.35, 0, 0)
    R = room(4.5, 3500); [s.fx(k, lambda x: reverb(x, R, .6)) for k in list(s.tr)]; return s.mix(dict(dr=.7, heart=.8, bell=.5, tr=.35, rise=.4), 5)
def countdown():
    s = Song(128, 36)
    for b, c in enumerate(bars_of(["E2 min"]*4 + ["C2 maj"]*2 + ["D2 maj"]*2, 36)):
        o = b*4; k = min(1, .3 + (b % 18)/16)
        for i in range(16): s.put("pulse", o+i*.25, sbass(c[0]+(12 if i % 8 == 6 else 0), .2*s.b, .6+.3*(i % 4 == 0), 250+1100*k), 0, 0)
        for h in range(4): s.put("tick", o+h, rim(.8 if h else 1), .3*(-1)**h, 0)
        if b >= 4: [s.put("kick", o+h, kick(.9), 0, 0) for h in ((0, 2) if b < 12 else range(4))]
        if b >= 8: [s.put("st", o+h, edge(strings(x+24, .2*s.b, .7*k), .004, .3), .3) for h in (0, .75, 1.5, 2.5, 3.25) for x in c]
        if b >= 16: [s.put("hat", o+h+.5, hat(.7, True), .2) for h in range(4)]; [s.put("snare", o+h, snare(.8)) for h in (1, 3)]
        if b % 8 == 7: [s.put("snare", o+2+i*.25, snare(.3+.08*i)) for i in range(8)]
        if b % 8 == 0 and b: s.put("cr", o, crash(.9), 0, 0)
    s.duck("pulse", .4, .12); R = room(1.8, 5000); [s.fx(k, lambda x: reverb(x, R, .3)) for k in ("st", "tick", "snare")]; return s.mix(dict(pulse=.6, tick=.6, kick=.85, st=.4, hat=.4, snare=.5, cr=.45))

def nightdrive():
    s = Song(100, 28)
    for b, c in enumerate(bars_of(["A2 min","F2 maj","G2 maj","E2 min"], 28)):
        o = b*4
        for i in range(8): s.put("bass", o+i*.5, sbass(c[0]+(12 if i % 4 == 3 else 0)-(12 if c[0] > 44 else 0), .42*s.b, .85, 600), 0, 0)
        for i, x in enumerate(c): s.put("pad", o, pad(x+12, 4*s.b, .6, 1500), (i-1)*.6, 0)
        if b >= 4:
            [s.put("kick", o+h, kick(1), 0, 0) for h in (0, 2)]; [s.put("snare", o+h, snare(1), 0, 0) for h in (1, 3)]; [s.put("hat", o+h, hat(.6), .2, 0) for h in np.arange(0, 4, .5)]
        for i in range(16):
            if b >= 8: s.put("arp", o+i*.25, pluck((c+[c[0]+12])[[0,1,2,3][i % 4]]+24, .2*s.b, .5, 3200), .5*(-1)**(i//2), 0)
        if b >= 12 and b < 27:
            for h, n, L in [((0,"E5",1.5),(1.5,"C5",.5),(2,"A4",2)), ((0,"C5",1),(1,"D5",1),(2,"E5",2)), ((0,"D5",1.5),(1.5,"B4",.5),(2,"G4",2)), ((0,"B4",3),(3,"D5",1))][b % 4]: s.put("lead", o+h, lead(midi(n), L*s.b*.95, .9), 0, 0)
    s.fx("snare", lambda x: reverb(x, room(.9, 7000), .8)); s.fx("lead", lambda x: echo(x, s.b*.75, .4, .35)); R = room(2.2, 6000); [s.fx(k, lambda x: reverb(x, R, .35)) for k in ("pad", "arp", "lead")]; s.duck("pad", .5); s.duck("bass", .4, .12)
    return s.mix(dict(bass=.6, pad=.42, kick=.9, snare=.5, hat=.35, arp=.35, lead=.55))
def lowgravity():
    s = Song(124, 36)
    for b, c in enumerate(bars_of(["F2 maj9","G2 7","A2 m7","C3 maj7"], 36)):
        o = b*4; drop = 8 <= b < 20 or b >= 24
        for h in ((0, .75, 1.5, 2.5, 3.25) if drop else (0, 2)):
            for i, x in enumerate(c): s.put("chord", o+h, edge(saws(x+12, (.55 if drop else 1.8)*s.b, .7, 6, .012, 3200 if drop else 1100), .006, .1), (i-1.5)*.35, 0)
        if drop or b >= 4: [s.put("kick", o+h, kick(1), 0, 0) for h in range(4)]
        if drop:
            [s.put("clap", o+h, clap(1), 0, 0) for h in (1, 3)]; [s.put("hat", o+h+.5, hat(.8, True), .15, 0) for h in range(4)]; [s.put("shk", o+h, shaker(.8), .4, 0) for h in np.arange(0, 4, .25)]
            for h in (.5, 1.5, 2.5, 3.5): s.put("bass", o+h, bass(c[0]-(12 if c[0] > 46 else 0)+12*(c[0] < 34), .42*s.b, 1, 2))
            for h, n, L in [((0,"A5",.5),(.75,"G5",.5),(1.5,"E5",.8),(3,"C5",.5)), ((0,"D5",.5),(.75,"E5",.5),(1.5,"G5",1.4)), ((0,"E5",.5),(.75,"G5",.5),(1.5,"A5",.8),(3,"G5",.5)), ((0,"E5",.7),(1.5,"D5",.5),(2.25,"C5",1))][b % 4]: s.put("mel", o+h, pluck(midi(n), L*s.b, .9, 6000), .1, 0)
        if b in (7, 23): n = int(4*s.b*SR); s.put("rise", o, sweep_lp(noise(n), 300, 12000)*np.linspace(0, 1, n)**2*.5, 0, 0)
    s.duck("chord", .75, .3); s.duck("bass", .4, .1); s.fx("mel", lambda x: echo(x, s.b*.75, .45, .4)); R = room(1.9, 7000); [s.fx(k, lambda x: reverb(x, R, .3)) for k in ("chord", "mel", "clap")]
    return s.mix(dict(chord=.5, kick=.95, clap=.55, hat=.42, shk=.45, bass=.7, mel=.5, rise=.4))

ALL = {  # file: (title, mood, function)
 "rainy-desk": ("Rainy Desk","Lo-fi",rainy), "late-bus": ("Late Bus","Lo-fi",latebus), "paper-cup": ("Paper Cup","Lo-fi",papercup),
 "slow-morning": ("Slow Morning","Calm",slowmorning), "deep-water": ("Deep Water","Calm",deepwater), "far-away": ("Far Away","Calm",faraway),
 "good-day": ("Good Day","Happy",goodday), "bright-ideas": ("Bright Ideas","Happy",brightideas),
 "first-light": ("First Light","Cinematic",firstlight), "big-reveal": ("Big Reveal","Cinematic",bigreveal),
 "somethings-wrong": ("Something's Wrong","Tense",wrong), "countdown": ("Countdown","Tense",countdown),
 "night-drive": ("Night Drive","Electronic",nightdrive), "low-gravity": ("Low Gravity","Electronic",lowgravity)}
def save(x, path, kbps, lufs=None):
    w = path + ".wav"; f = wave.open(w, "wb"); f.setnchannels(2); f.setsampwidth(2); f.setframerate(SR); f.writeframes((np.clip(x, -1, 1)*32767).astype("<i2").tobytes()); f.close()
    af = ["-af", f"loudnorm=I={lufs}:TP=-1.5:LRA=11", "-ar", "44100"] if lufs else []
    subprocess.run(["ffmpeg","-v","error","-y","-i",w,*af,"-map_metadata","-1","-c:a","libmp3lame","-b:a",f"{kbps}k",path], check=True); os.remove(w)
if __name__ == "__main__":
    out = sys.argv[1]; os.makedirs(out, exist_ok=True)
    for k in sys.argv[2:] or ALL: 
        x = ALL[k][2](); save(x, os.path.join(out, k + ".mp3"), 128, -16); print(k, round(len(x)/SR, 1), "s", flush=True)
