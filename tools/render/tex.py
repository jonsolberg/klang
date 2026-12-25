import numpy as np
from PIL import Image, ImageFilter
R=np.random.default_rng(4)
def save(a,n): Image.fromarray(np.clip(a,0,255).astype('uint8')).save(f'tex/{n}.png')
def noise(h,w,sy,sx):
    a=Image.fromarray((R.random((max(2,h//sy+1),max(2,w//sx+1)))*255).astype('uint8')).resize((w,h),Image.BICUBIC); return np.asarray(a,float)/255
# floor: oak boards, 4096x2048 = 24 x 12 dm
W,H=4096,2048; fl=np.zeros((H,W,3)); bh=np.ones((H,W)); n=8; ph=H//n
for i in range(n):
    x=-R.integers(0,1400)
    while x<W:
        L=int(R.integers(1300,2300)); a,b=max(0,x),min(W,x+L)
        if b>a:
            w=b-a; base=np.array([128,80,43])*(R.uniform(.78,1.14)); g=noise(ph,w,3,260)*.5+noise(ph,w,7,520)*.35+noise(ph,w,2,60)*.15
            yy=np.linspace(-1,1,ph)[:,None]; xx=np.linspace(0,1,w)[None]; c=R.uniform(-.6,.6); rings=np.sin((np.abs(yy-c)*(7+4*np.cos(xx*3+R.uniform(0,6)))+noise(ph,w,60,500)*3)*4.2)
            t=.66+.42*g+.07*rings; pores=(noise(ph,w,2,45)>.8)*.13; col=base*(t-pores)[...,None]; col[...,2]*=.96
            fl[i*ph:(i+1)*ph,a:b]=col; bh[i*ph:(i+1)*ph,a:b]=.8+.2*g-pores
            bh[i*ph:(i+1)*ph,a:a+4]=0; fl[i*ph:(i+1)*ph,a:a+4]*=.25
        x+=L
    bh[i*ph:i*ph+4]=0; fl[i*ph:i*ph+4]*=.25
save(fl,'floor'); save(bh*255,'floor_b')
# cloths, 512 px tiles
def weave(c1,c2,p=8,n=512):
    y,x=np.mgrid[0:n,0:n]; over=((x//p+y//p)%2)==0; u=(x%p+.5)/p*2-1; v=(y%p+.5)/p*2-1
    h=np.where(over,1-v**2*.75,(1-u**2*.75)*.85); c=np.where(over[...,None],np.array(c1),np.array(c2))*(.45+.6*h)[...,None]*(1+.16*(R.random((n,n))-.5))[...,None]; return c,h*255
for k,a,b in (('brit',(150,128,106),(86,72,60)),('us',(176,182,180),(92,98,100)),('cali',(104,105,108),(50,51,54))):
    c,h=weave(a,b); 
    if k=='us':
        y,x=np.mgrid[0:512,0:512]; c[(x//4)%8==0]=c[(x//4)%8==0]*.5+90
    save(c,'cloth_'+k); save(h,'cloth_'+k+'_b')
c,h=weave((118,60,38),(78,38,25)); y,x=np.mgrid[0:512,0:512]
d1=np.minimum((x+2*y*.5)%128,128-(x+y)%128); d2=np.minimum((x-y)%128,128-(x-y)%128); m=(np.minimum(d1,d2)<6); c[m]=np.array([205,160,98])*(.6+.4*h[m]/255)[:,None]; h[m]=255
save(c,'cloth_essex'); save(h,'cloth_essex_b')
# rug tile: knotted yarn
T=384; k=4; g=T//k; Y,X=np.mgrid[0:g,0:g]; d=np.abs(X-g/2+.5)+np.abs(Y-g/2+.5); d2=np.minimum(np.minimum(X+Y,X+g-Y),np.minimum(g-X+Y,2*g-X-Y)); p=np.zeros((g,g,3)); p[:]=(92,24,32)
for r,c in ((44,(196,170,120)),(41,(24,58,66)),(27,(196,170,120)),(24,(158,84,42)),(12,(196,170,120)),(9,(92,24,32))): p[d<r]=c
p[d2<9]=(196,170,120); p[d2<6]=(24,58,66)
p=np.tile(p,(3,3,1))*(1+.34*(R.random((g*3,g*3,1))-.5))*(.82+.36*noise(g*3,g*3,3,70))[...,None]
b=p.repeat(k,0).repeat(k,1); n=b.shape[0]; y,x=np.mgrid[0:n,0:n]; kn=(1-((x%k-1.5)/2.4)**2*.8)*(1-(((y+(x//k%2)*2)%k-1.5)/2.4)**2*.9); b*=(.42+.7*kn)[...,None]*(1+.2*(R.random((n,n,1))-.5)); Image.fromarray(np.clip(b*.86,0,255).astype('uint8')).filter(ImageFilter.GaussianBlur(.6)).save('rug.png')
# what the chrome sees: a dim room, a softbox up to the left, a window to the right, a dark floor
W,H=1024,512; v,u=np.mgrid[0:H,0:W]; el=90-(v+.5)/H*180; az=(u+.5)/W
b=np.interp(el,[-90,-35,-8,4,30,90],[.05,.10,.16,.34,.42,.55]); im=np.stack([b*1.0,b*.98,b*.95],-1)
soft=lambda x,a,c,s: 1/(1+np.exp(-(x-a)/s))/(1+np.exp((x-c)/s))
for a0,a1,s0,e0,e1,s1,c in ((.80,.94,.004,22,62,1.2,(6.5,6,5.2)),(.565,.60,.003,-30,55,1.5,(2.2,2.7,3.2)),(.68,.79,.006,66,84,1.5,(3,2.9,2.7)),(.70,.86,.01,-62,-48,2,(.9,.45,.25))): im+=(soft(az,a0,a1,s0)*soft(el,e0,e1,s1))[...,None]*np.array(c)
np.save('tex/env.npy',im.astype('float32'))
