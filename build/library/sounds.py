"""Cutline's built-in sound effects: python sounds.py <out folder>. Made from scratch, free to use anywhere."""
import sys, os, json
from synth import *
from music import save
def st(x, pan=0): return np.stack([x*np.cos((pan+1)*np.pi/4)*1.414, x*np.sin((pan+1)*np.pi/4)*1.414], 1)
def wet(x, sec=1.2, mix=.35, bright=5000, tail=1.0): x = np.vstack([x, np.zeros((int(tail*SR), 2))]); return reverb(x, room(sec, bright), mix)
def tone(f, d, dec, a=1): t = tt(d); return a*np.sin(2*np.pi*f*t)*np.exp(-t*dec)
def add(*p):  # (start, sound)
    n = max(int(a*SR) + len(x) for a, x in p); o = np.zeros(n)
    for a, x in p: i = int(a*SR); o[i:i+len(x)] += x
    return o
def whoosh(d, lo, hi, peak=.55, body=.4):  # air moving past, left to right
    t = tt(d); u = t/d; e = np.where(u < peak, (u/peak)**2.2, ((1-u)/(1-peak))**1.6); n = int(peak*len(t))
    y = np.concatenate([sweep_lp(noise(n), lo*2, hi, 32), sweep_lp(noise(len(t)-n), hi, lo, 32)]); y = hp(y, lo*.5)*e; y += lp(noise(len(t)), 260)*e*body*3
    p = np.interp(u, [0, 1], [-.75, .75]); return np.stack([y*np.cos((p+1)*np.pi/4), y*np.sin((p+1)*np.pi/4)], 1)
def click(f=3200, d=.03): t = tt(d); return edge(bp(noise(len(t)), f*.6, f*1.8)*np.exp(-t*260) + np.sin(2*np.pi*f*.5*t)*np.exp(-t*320)*.5, .0003, .005)
def pop(f0=300, f1=900, d=.11): t = tt(d); f = f0 + (f1-f0)*(t/d)**.6; return edge(np.sin(2*np.pi*np.cumsum(f)/SR)*np.exp(-t*26), .001, .02)
def impact(sub=44, d=2.2): t = tt(d); return np.tanh(2*np.sin(2*np.pi*np.cumsum(sub + 120*np.exp(-t*22))/SR)*np.exp(-t*2.4)) + lp(noise(len(t)), 1800)*np.exp(-t*16)*.8
def riser(d, tonal=True):
    t = tt(d); u = t/d; y = sweep_lp(noise(len(t)), 300, 11000)*u**2*.6
    if tonal:
        f = 110*2**(u*2); y += sum((2*((np.cumsum(f*k)/SR) % 1)-1) for k in (1, 1.007, 1.5))*.16*u**1.6
    return y*np.minimum(1, (d-t)/.02)
def knock(res, d, q, v=1):  # a tiny plastic or metal part being struck: noise ringing in a few narrow bands
    t = tt(d); n = noise(len(t))*np.exp(-t*q*2.2); return edge(sum(bp(n, f*.93, f*1.07)*a for f, a in res)*4 + hp(n, 3500)*np.exp(-t*420)*.5, .0004, .008)*v
def key(v=1):
    k = rng.uniform(.88, 1.14); body = [(310*k, .5), (780*k, .7), (1900*k, 1), (3300*k, .9), (5200*k, .6)]
    return add((0, knock(body, .05, 55, v)), (rng.uniform(.07, .1), knock([(f*1.25, a) for f, a in body[1:]], .035, 80, .4*v)))
def glitch():
    o = np.zeros((int(.7*SR), 2)); i = 0
    while i < len(o) - 400:
        n = int(rng.uniform(.012, .07)*SR); n = min(n, len(o)-i); t = np.arange(n)/SR; k = rng.integers(0, 4)
        s = np.sign(np.sin(2*np.pi*rng.uniform(120, 2600)*t)) if k == 0 else np.repeat(noise(n//12+1), 12)[:n]*.7 if k == 1 else np.zeros(n) if k == 2 else np.sin(2*np.pi*rng.uniform(800, 5000)*t)
        o[i:i+n] = st(edge(s, .001, .001), rng.uniform(-.7, .7)); i += n
    return lp(o, 9000)*.6
def tape_stop():
    t = tt(1.1); f = 220*(1-t/1.1)**1.6 + 4; ph = np.cumsum(f)/SR; x = sum(((ph*r) % 1*2-1) for r in (1, 1.26, 1.5))/3; return edge(lp(x, 2500), .002, .1)
def scratch():
    t = tt(.55); sp = np.sin(2*np.pi*t*3.4)*np.exp(-t*1.2); src = bp(noise(SR), 500, 3500); p = np.cumsum(sp)*1.8 + SR*.3; return edge(np.interp(p % (SR-1), np.arange(SR), src)*np.abs(sp)**.5, .003, .05)
def bells(ns, gap, d=1.2): return add(*[(i*gap, bell(m, d, 1)) for i, m in enumerate(ns)])
def coin(): sq = lambda f, d, q: edge(np.sign(np.sin(2*np.pi*f*tt(d)))*np.exp(-tt(d)*q), .001, .02)*.4; return add((0, sq(988, .08, 4)), (.08, sq(1319, .5, 6)))
def heart(): return add(*[(b + o, kick(v, soft=True)) for b in (0, .85) for o, v in ((0, 1), (.27, .7))])
def ticks(): return add(*[(i*.5, click(2600 if i % 2 else 3300, .04)*.8 + np.pad(tone(1400 if i % 2 else 1750, .035, 120, .3), (0, int(.04*SR)-int(.035*SR)))) for i in range(6)])
def roll(): 
    hits = [(i*.045, snare(.25+.75*(i/40)**1.5)) for i in range(41)]; return add(*hits, (41*.045+.02, snare(1)*1.4), (41*.045+.02, crash(1.2)), (41*.045+.02, kick(1)))
def sparkle(): return add(*[(i*.045 + rng.uniform(0, .02), bell(int(rng.choice([84, 86, 88, 91, 93, 96, 98])), .4, rng.uniform(.4, 1))) for i in range(16)])
def shatter():
    hit = bp(noise(int(.5*SR)), 1500, 12000)*np.exp(-tt(.5)*13); crackle = hp(noise(int(1.1*SR)), 4000)*(np.repeat(rng.random(int(1.1*SR)//160+1), 160)[:int(1.1*SR)]**7)*np.exp(-tt(1.1)*3)*1.6
    bits = [(abs(rng.normal(.03, .3)), sum(tone(rng.uniform(2800, 11000)*r, .16, rng.uniform(28, 70), rng.uniform(.03, .2)) for r in (1, 1.37, 1.83))) for _ in range(110)]
    return add((0, hit), (0, lp(noise(int(.08*SR)), 900)*np.exp(-tt(.08)*50)), (.02, crackle), *bits)
def swipe(): return whoosh(.22, 900, 9000, .4, .05)
def laser(): t = tt(.35); f = 2600*np.exp(-t*9)+140; return edge(np.tanh(2*np.sin(2*np.pi*np.cumsum(f)/SR))*np.exp(-t*7), .001, .05)
def buzz(): t = tt(.5); return edge(lp(np.sign(np.sin(2*np.pi*150*t)) + np.sign(np.sin(2*np.pi*156*t)), 1800), .003, .05)*.5
def bubble(): return add((0, pop(260, 700, .09)), (.09, pop(380, 1050, .08)*.8), (.2, pop(300, 1300, .1)*.9))
def boing(): t = tt(.7); f = 190*(1 + .35*np.sin(2*np.pi*(13-7*t)*t)*np.exp(-t*3)) ; return edge(np.sin(2*np.pi*np.cumsum(f)/SR)*np.exp(-t*5) + .3*np.sin(2*np.pi*2*np.cumsum(f)/SR)*np.exp(-t*7), .002, .1)
def fanfare(): return add(*[(a, sum(edge(saws(x, d, .7, 4, .006, 3600), .012, .12) for x in c)) for a, d, c in ((0, .13, (60, 64, 67)), (.16, .13, (60, 64, 67)), (.32, .13, (60, 64, 67)), (.5, 1.1, (65, 69, 72, 77)))])
def sad(): 
    def w(m, d, bend=0): t = tt(d); f = hz(m)*(1 + .012*np.sin(2*np.pi*5.5*t)*(t > .1))*2**(-bend*(t/d)**2/12); return edge(lp(2*((np.cumsum(f)/SR) % 1)-1, 1500), .03, .08)
    return add((0, w(58, .32)), (.36, w(57, .32)), (.72, w(56, .32)), (1.08, w(55, 1.1, 2)))
ALL = [ # (file, title, group, sound)
 ("whoosh-fast","Fast whoosh","Whooshes",lambda: whoosh(.42,500,8000)), ("whoosh-soft","Soft whoosh","Whooshes",lambda: lp(whoosh(.8,250,3200,.5),3500)), ("whoosh-deep","Deep whoosh","Whooshes",lambda: whoosh(1.1,120,2200,.6,1.2)), ("swipe","Swipe","Whooshes",swipe), ("riser","Riser","Whooshes",lambda: wet(st(riser(2)),1.5,.3)), ("riser-long","Long riser","Whooshes",lambda: wet(st(riser(4)),2,.35)), ("reverse","Reverse swell","Whooshes",lambda: wet(st(crash(1)),1.5,.5)[::-1]),
 ("boom","Boom","Hits",lambda: wet(st(impact()),2.4,.5,3500,1.5)), ("impact","Cinematic hit","Hits",lambda: wet(st(add((0,impact(52,1.6)),(0,crash(1.4)),(0,tom(40,1)))),2.8,.6,5000,1.8)), ("sub-drop","Sub drop","Hits",lambda: st(edge(np.sin(2*np.pi*np.cumsum(120*np.exp(-tt(1.8)*1.6)+28)/SR)*np.exp(-tt(1.8)*1.1),.004,.3))), ("drum-roll","Drum roll","Hits",lambda: wet(st(roll()),1,.25)), ("shatter","Glass break","Hits",lambda: wet(st(shatter()),.8,.25,9000,.5)), ("punch","Thump","Hits",lambda: st(add((0,kick(1)),(0,bp(noise(int(.09*SR)),300,2500)*np.exp(-tt(.09)*45)*.9)))),
 ("pop","Pop","Clicks & pops",lambda: st(pop())), ("bubble","Bubbles","Clicks & pops",lambda: st(bubble())), ("click","Click","Clicks & pops",lambda: st(click())), ("mouse","Mouse click","Clicks & pops",lambda: st(add((0,click(3400,.02)),(.085,click(4200,.02)*.6)))), ("ticking","Clock ticking","Clicks & pops",lambda: wet(st(ticks()),.5,.15,5000,.3)),
 ("ding","Ding","Alerts",lambda: wet(st(bell(88,1,1)),1,.2)), ("success","Success","Alerts",lambda: wet(st(bells([76,79,84],.09)),1.2,.25)), ("notify","Notification","Alerts",lambda: wet(st(bells([81,88],.12,.6)),.8,.2)), ("wrong","Wrong answer","Alerts",lambda: st(add((0,buzz()[:int(.18*SR)]),(.23,buzz())))), ("coin","Coin","Alerts",lambda: st(coin())), ("sparkle","Sparkle","Alerts",lambda: wet(st(sparkle()),1.6,.4,9000)), ("fanfare","Ta-da","Alerts",lambda: wet(st(fanfare()),1.6,.35)), ("sad","Sad trombone","Alerts",lambda: wet(st(sad()),1,.2)),
 ("glitch","Glitch","Tech & funny",glitch), ("tape-stop","Tape stop","Tech & funny",lambda: st(tape_stop())), ("scratch","Record scratch","Tech & funny",lambda: st(scratch())), ("laser","Laser","Tech & funny",lambda: st(laser())), ("boing","Boing","Tech & funny",lambda: st(boing())), ("heartbeat","Heartbeat","Tech & funny",lambda: st(heart()))]
if __name__ == "__main__":
    out = sys.argv[1]; os.makedirs(out, exist_ok=True); lens = {}
    for f, title, g, fn in ALL:
        x = fn(); x = x - x.mean(0); pk = np.abs(x).max(); x = x/pk*.8; save(x, os.path.join(out, f + ".mp3"), 128); lens[f] = round(len(x)/SR, 2)
    print(len(lens), lens)
