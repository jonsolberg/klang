"""built.json from the 3D Builds model -> tex/archtop.npz (one mesh per part and material)"""
import json,base64,sys,numpy as np
d=json.load(open(sys.argv[1])); B=lambda s,t: np.frombuffer(base64.b64decode(s),t)
lin=lambda h: np.array([(lambda c:c/12.92 if c<=.04045 else((c+.055)/1.055)**2.4)(int(h[i:i+2],16)/255) for i in(1,3,5)],'f4')
BURST='f0c046 edba42 ebb73f e8b23a e4ac35 e0a530 d99b29 d29021 ca8519 c37914 b96e0e ac5e0a 9b4a09 863609 702608 561b08 3b1408 1e110d'.split()
METAL={'bracket','strings','jack','jack_washer','strap_button','back_strap_button','tailpiece','toggle'}
def kind(n,c):
    c=c.lstrip('#').lower()
    if n=='body': return 'dark' if c=='1a0f0a' else 'lacquer'
    if n=='toggle_tip' or n.startswith('button'): return 'amber'
    if c in('1c1b19','1d1c1b','2c2c2e'): return 'dark'   # holes and gaps in the metal parts
    if n.startswith('tuner'): return 'metal'
    if n.startswith('knobs'): return 'amber'
    if n in METAL or c in('cfcabb','c9c6bd','9a9184','b8b2a2'): return 'metal'
    if n=='neck': return 'lacquer'
    if n=='fingerboard' and c=='3b221c': return 'board'
    return 'plastic'
out={}; print(len(d['bodies']))
acc={}
for b in d['bodies']:
    n=b['id'].split('#')[1]; s=d['shapes'][b['shape']]; P=B(s['positions'],'<f4').reshape(-1,3); N=B(s['normals'],'<f4').reshape(-1,3); I=B(s['indices'],'<u4').reshape(-1,3)
    M=np.array(b['matrix'],'f8').reshape(4,4); M=M.T if abs(M[3,:3]).sum()>0 else M
    W=P@M[:3,:3].T+M[:3,3]; NN=N@M[:3,:3].T
    if np.linalg.det(M[:3,:3])<0: I=I[:,::-1]
    F=s['faces']; tot=sum(f['count'] for f in F); k=3 if tot==I.size else 1
    if n in('body','neck'): print(n,tot,I.shape,M[:3,3])
    cols=[(f.get('color') or b['color']) for f in F]
    # the burst: neighbours share the colour of the line between them
    mean={}
    if n=='body':
        for f,c in zip(F,cols):
            if c[1:].lower() in BURST:
                a=f['first']//k; q=np.unique(I[a:a+f['count']//k])
                for v in q: mean.setdefault(tuple(np.round(P[v],2)),{})[c]=1
    for f,c in zip(F,cols):
        a=f['first']//k; T=I[a:a+f['count']//k]; q,inv=np.unique(T,return_inverse=True); L=lin(c)
        C=np.tile(L,(len(q),1))
        if n=='body' and c[1:].lower() in BURST: C=np.array([np.mean([lin(x) for x in mean[tuple(np.round(P[v],2))]],0) for v in q],'f4')
        g=acc.setdefault(kind(n,c),[[],[],[],[],0]); g[0].append(W[q]); g[1].append(NN[q]); g[2].append(C); g[3].append(inv.reshape(-1,3)+g[4]); g[4]+=len(q)
for k,g in acc.items():
    out[k+'_p']=np.concatenate(g[0]).astype('f4'); out[k+'_n']=np.concatenate(g[1]).astype('f2'); out[k+'_c']=np.concatenate(g[2]).astype('f2'); out[k+'_i']=np.concatenate(g[3]).astype('i4'); print(k,out[k+'_p'].shape,out[k+'_p'].min(0),out[k+'_p'].max(0))
np.savez_compressed('tex/archtop.npz',**out)
