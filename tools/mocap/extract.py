# One averaged walk cycle from CMU captures, in the game's conventions:
# x the figure's left, y up, z forward; phase 0 when the LEFT ankle is
# furthest forward (the heel strike), one full stride to 1.
#
#   (download subject 35 from mocap.cs.cmu.edu: 35.asf, 35_01.amc ... 35_12.amc)
#   python3 extract.py tools/mocap 35.asf 35_*.amc        -> walk_avg.npz
#   python3 gen.py tools/mocap 35.asf src/walkcycle.js
import sys, os, json, glob, numpy as np
sys.path.insert(0, sys.argv[1])
from amc import Skeleton, read_amc, fk
sk = Skeleton(sys.argv[2])
N = 64
# (a run's strides are shorter, and its trials too: CYC=min,max frames a
# stride, WIN the half-width of the search for the furthest-forward ankle,
# TRIM the share cut off each end of a trial, OUT the averaged file)
CMIN, CMAX = map(int, os.environ.get('CYC', '90,180').split(','))
WIN = int(os.environ.get('WIN', '40'))
TRIM = float(os.environ.get('TRIM', '0.12'))
OUT = os.environ.get('OUT', 'walk_avg.npz')

def ypr(R):
    # R = Ry(yaw) Rx(pitch) Rz(roll)  (three.js 'YXZ')
    pitch = np.arcsin(np.clip(-R[1, 2], -1, 1))
    yaw = np.arctan2(R[0, 2], R[2, 2])
    roll = np.arctan2(R[1, 0], R[1, 1])
    return yaw, pitch, roll

def smooth(a, k=5):
    ker = np.ones(k) / k
    return np.convolve(np.pad(a, (k // 2, k // 2), mode='edge'), ker, mode='valid')

cycles = {}
meta = []
for amc in sys.argv[3:]:
    F = read_amc(amc)
    G, P = zip(*[fk(sk, fr) for fr in F])
    n = len(F); t = np.arange(n) / 120.0
    root = np.array([p['root'] for p in P])
    # trim the start and the stop: keep the steady middle
    a0, a1 = int(n * TRIM), int(n * (1 - TRIM))
    A = np.polyfit(t[a0:a1], root[a0:a1, 0], 1); B = np.polyfit(t[a0:a1], root[a0:a1, 2], 1)
    vel = np.array([A[0], 0, B[0]]); speed = np.linalg.norm(vel)
    f = vel / speed; u = np.array([0, 1.0, 0]); l = np.cross(u, f)
    Bm = np.stack([l, u, f], 1)          # world <- walk frame
    O = np.stack([np.polyval(A, t), np.zeros(n), np.polyval(B, t)], 1)
    floor = np.percentile(np.r_[[p['ltibia'][1] for p in P], [p['rtibia'][1] for p in P]], 3)
    rel = lambda w: (np.asarray(w) - O) @ Bm   # into the walk frame (rows)
    ch = {}
    for side, s in (('l', 1), ('r', -1)):
        ank = rel([p[s and side + 'tibia'] for p in P])
        ball = rel([p[side + 'foot'] for p in P])
        ch[side + 'ank'] = ank
        d = ball - ank
        ch[side + 'pitch'] = np.arctan2(-d[:, 1], d[:, 2])   # toe down positive
        # arm: the upper arm's direction in the chest's frame, the elbow's bend
        hum = np.array([G_[side + 'humerus'] @ (sk.bones[side + 'humerus']['dir']) for G_ in G])
        rad = np.array([G_[side + 'radius'] @ (sk.bones[side + 'radius']['dir']) for G_ in G])
        thx = [G_['thorax'] for G_ in G]
        hl = np.array([T.T @ h for T, h in zip(thx, hum)])
        ch[side + 'swing'] = np.arctan2(hl[:, 2], -hl[:, 1])        # forward positive
        ch[side + 'abd'] = np.arctan2(hl[:, 0] * s, -hl[:, 1])
        ch[side + 'elbow'] = np.arccos(np.clip(np.sum(hum * rad, 1), -1, 1))
    rp = rel(root)
    ch['px'], ch['py'], ch['pz'] = rp[:, 0], rp[:, 1], rp[:, 2]
    pel = np.array([ypr(Bm.T @ g['root']) for g in G])
    ch['pyaw'], ch['ppitch'], ch['proll'] = pel[:, 0], pel[:, 1], pel[:, 2]
    # the hips' line, for its obliquity and turn, independent of the root's axes
    hipL, hipR = rel([p['lhipjoint'] for p in P]), rel([p['rhipjoint'] for p in P])
    hv = hipL - hipR
    ch['hipyaw'] = np.arctan2(-hv[:, 2], hv[:, 0]); ch['hiproll'] = np.arctan2(hv[:, 1], hv[:, 0])
    ch['hipmid'] = (hipL + hipR) / 2
    th = np.array([ypr(g['root'].T @ g['thorax']) for g in G])
    ch['cyaw'], ch['cpitch'], ch['croll'] = th[:, 0], th[:, 1], th[:, 2]
    # the shoulders' line in the walk frame (what one sees)
    shL, shR = rel([p['lclavicle'] for p in P]), rel([p['rclavicle'] for p in P])
    sv = shL - shR
    ch['shyaw'] = np.arctan2(-sv[:, 2], sv[:, 0]); ch['shroll'] = np.arctan2(sv[:, 1], sv[:, 0])
    hd = np.array([ypr(g['thorax'].T @ g['head']) for g in G])
    ch['hyaw'], ch['hpitch'], ch['hroll'] = hd[:, 0], hd[:, 1], hd[:, 2]
    # heel strikes: the left ankle furthest forward
    z = smooth(ch['lank'][:, 2], 9)
    pk = [i for i in range(a0, a1) if z[i] == z[max(0, i - WIN):i + WIN + 1].max()]
    pk = [i for k, i in enumerate(pk) if k == 0 or i - pk[k - 1] > CMIN * 0.6]
    hipH = np.median(rp[:, 1]) - floor
    meta.append(dict(file=amc.split('/')[-1], speed=speed, hip=hipH, cycles=len(pk) - 1, T=float(np.mean(np.diff(pk)) / 120) if len(pk) > 1 else None))
    for a, b in zip(pk[:-1], pk[1:]):
        if not CMIN < b - a < CMAX: continue
        q = np.linspace(a, b, N, endpoint=False)
        for k, v in ch.items():
            v = np.asarray(v)
            if v.ndim == 1:
                cycles.setdefault(k, []).append(np.interp(q, np.arange(n), v))
            else:
                cycles.setdefault(k, []).append(np.stack([np.interp(q, np.arange(n), v[:, j]) for j in range(3)], 1))
        cycles.setdefault('_T', []).append((b - a) / 120)
        cycles.setdefault('_v', []).append(speed)
        cycles.setdefault('_hip', []).append(hipH)
        cycles.setdefault('_floor', []).append(floor)
for m in meta: print(m)
avg = {k: np.mean(v, 0) for k, v in cycles.items()}
avg['_n'] = np.array(len(cycles['_T']))
print('cycles', len(cycles['_T']), 'T %.3f' % avg['_T'], 'v %.2f' % avg['_v'], 'hip %.3f' % avg['_hip'], 'stride %.2f' % (avg['_T'] * avg['_v']))
np.savez(sys.argv[1] + '/' + OUT, **{k: v for k, v in avg.items()})
