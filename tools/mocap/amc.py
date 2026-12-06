# ASF/AMC reader and forward kinematics (CMU motion capture), in metres,
# Y up. FK: L = C * M * C^-1 per bone; global G = G_parent * L; the bone's
# end = start + G (dir * length).
import numpy as np, re

def rot(axis, deg):
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    if axis == 'x': return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
    if axis == 'y': return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])

def euler(vals, order):
    # 'XYZ' in ASF: rotate about x first, then y, then z: R = Rz Ry Rx
    R = np.eye(3)
    for ax, v in zip(order.lower(), vals):
        R = rot(ax, v) @ R
    return R

class Skeleton:
    def __init__(self, path):
        txt = open(path).read()
        self.scale = 0.0254 / float(re.search(r'length\s+([\d.]+)', txt).group(1))
        self.bones = {}
        for blk in re.findall(r'begin(.*?)end', txt.split(':bonedata')[1].split(':hierarchy')[0], re.S):
            d = {}
            for line in blk.strip().splitlines():
                t = line.split()
                if not t: continue
                d[t[0]] = t[1:]
            name = d['name'][0]
            dirv = np.array(list(map(float, d['direction'])))
            ax = d['axis']
            C = euler(list(map(float, ax[:3])), ax[3])
            dofs = [x.lower() for x in d.get('dof', [])]
            self.bones[name] = dict(dir=dirv, len=float(d['length'][0]) * self.scale, C=C, Ci=C.T, dofs=dofs)
        hier = txt.split(':hierarchy')[1]
        hier = hier.split('begin')[1].split('end')[0]
        self.children = {}
        self.parent = {}
        for line in hier.strip().splitlines():
            t = line.split()
            if not t: continue
            self.children[t[0]] = t[1:]
            for c in t[1:]: self.parent[c] = t[0]
        self.order = []
        def visit(n):
            for c in self.children.get(n, []):
                self.order.append(c); visit(c)
        visit('root')

def read_amc(path):
    frames, cur = [], None
    for line in open(path):
        line = line.strip()
        if not line or line[0] in '#:': continue
        t = line.split()
        if len(t) == 1 and t[0].isdigit():
            cur = {}; frames.append(cur); continue
        cur[t[0]] = list(map(float, t[1:]))
    return frames

def fk(sk, fr):
    """Global rotation and end position of every bone, and the root."""
    r = fr['root']
    pos = {'root': np.array(r[:3]) * sk.scale}
    G = {'root': euler(r[3:6], 'XYZ')}
    for b in sk.order:
        B = sk.bones[b]
        vals = fr.get(b, [])
        M = np.eye(3)
        if B['dofs']:
            ang = {ax: 0.0 for ax in 'xyz'}
            for dof, v in zip(B['dofs'], vals): ang[dof[1]] = v
            M = euler([ang['x'], ang['y'], ang['z']], 'XYZ')
        p = sk.parent[b]
        G[b] = G[p] @ B['C'] @ M @ B['Ci']
        pos[b] = pos[p] + G[b] @ (B['dir'] * B['len'])
    return G, pos
