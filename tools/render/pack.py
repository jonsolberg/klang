import sys,os,numpy as np
from PIL import Image
o='../../img/'; os.makedirs(o,exist_ok=True)
for n in ('eq','delay','reverb','meter','plugl','plugr','cables','cap','cali','us','essex','plexi','room'):
    p=f'out/{n}.png'
    if not os.path.exists(p): print('missing',n); continue
    im=Image.open(p)
    if n in('eq','delay','reverb','meter','plugl','plugr'):   # shadows fade out before the edge
        a=np.asarray(im.convert('RGBA')).astype(float); h,w=a.shape[:2]; m=34; y,x=np.mgrid[0:h,0:w]
        d=np.minimum(np.minimum(x,w-1-x),np.minimum(y,h-1-y))/m
        solid=a[...,3]>250; f=np.clip(d,0,1); f=f*f*(3-2*f); f[solid]=1; a[...,3]*=f; im=Image.fromarray(a.astype('uint8'))
        im.save(o+n+'.webp',quality=86,method=6)
    elif n=='cables': a=np.asarray(im.convert('RGBA')).copy(); a[a[...,3]<10]=0; Image.fromarray(a).save(o+n+'.webp',quality=72,alpha_quality=55,method=6)
    elif n=='cap': im.save(o+n+'.webp',quality=88,method=6)
    else: im.convert('RGB').save(o+n+'.webp',quality=84,method=6)
Image.open('rug.png').resize((960,960),Image.LANCZOS).save(o+'rug.webp',quality=78,method=6)
