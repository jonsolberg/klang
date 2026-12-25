import bpy, sys, math, json, random
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view as w2c
T=__import__('os').path.abspath('tex')+'/'
a=sys.argv; what,quality,out=a[1],a[2],a[3]
bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene; C=S.collection
S.render.engine='CYCLES'; cy=S.cycles; cy.device='CPU'; cy.samples={'lo':24,'mid':64,'hi':128}[quality]; cy.use_adaptive_sampling=True; cy.adaptive_threshold=.02; cy.use_denoising=True; cy.max_bounces=6; cy.caustics_reflective=cy.caustics_refractive=False
S.render.use_persistent_data=True
S.view_settings.view_transform='AgX'
try: S.view_settings.look='AgX - Medium High Contrast'
except Exception as e: print(e)
# ---- materials
def mat(name,col=(.5,.5,.5),rough=.5,metal=0,coat=0,img=None,scale=None,bump=None,noise=None,emit=0,spec=.5,rot=0,ctype='UV'):
    m=bpy.data.materials.new(name); m.use_nodes=True; n,l=m.node_tree.nodes,m.node_tree.links; b=n['Principled BSDF']
    b.inputs['Base Color'].default_value=(*col,1); b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal; b.inputs['Coat Weight'].default_value=coat; b.inputs['Coat Roughness'].default_value=.12; b.inputs['Specular IOR Level'].default_value=spec
    if emit: b.inputs['Emission Color'].default_value=(*col,1); b.inputs['Emission Strength'].default_value=emit
    tc=n.new('ShaderNodeTexCoord'); mp=n.new('ShaderNodeMapping'); l.new(tc.outputs[ctype],mp.inputs[0])
    if scale: mp.inputs['Scale'].default_value=(*scale,1)
    if img:
        t=n.new('ShaderNodeTexImage'); t.image=bpy.data.images.load(T+img+'.png'); l.new(mp.outputs[0],t.inputs[0]); l.new(t.outputs[0],b.inputs['Base Color'])
    h=None
    if bump:
        t=n.new('ShaderNodeTexImage'); t.image=bpy.data.images.load(T+bump[0]+'.png'); t.image.colorspace_settings.name='Non-Color'; l.new(mp.outputs[0],t.inputs[0]); h=(t.outputs[0],bump[1],bump[2])
    if noise:  # scale, strength, distance, kind
        if noise[3]=='voronoi': t=n.new('ShaderNodeTexVoronoi'); t.feature='SMOOTH_F1'; k=t.outputs['Distance']
        else: t=n.new('ShaderNodeTexNoise'); t.inputs['Detail'].default_value=6; k=t.outputs[0]
        t.inputs['Scale'].default_value=noise[0]; l.new(tc.outputs['Object'],t.inputs['Vector']); h=(k,noise[1],noise[2])
    if h:
        q=n.new('ShaderNodeBump'); q.inputs['Strength'].default_value=h[1]; q.inputs['Distance'].default_value=h[2]; l.new(h[0],q.inputs['Height']); l.new(q.outputs[0],b.inputs['Normal'])
    return m
def add(o,m=None):
    if o.name not in C.objects: C.objects.link(o)
    if m: o.data.materials.clear(); o.data.materials.append(m)
    return o
def smooth(o):
    for p in o.data.polygons: p.use_smooth=True
def apply(o):
    bpy.context.view_layer.objects.active=o; o.select_set(True)
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
    o.select_set(False)
def box(x,y,z,w,d,h,m,bev=.05,seg=4,cut=None):
    """centre x, front y, bottom z"""
    bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y+d/2,z+h/2)); o=bpy.context.object; o.scale=(w,d,h); bpy.ops.object.transform_apply(location=False,scale=True)
    if cut:
        for c in cut:
            bpy.ops.mesh.primitive_cube_add(size=1,location=(c[0],y+c[4]/2-.5,c[1]+c[3]/2)); k=bpy.context.object; k.scale=(c[2],c[4]+1,c[3]); bpy.ops.object.transform_apply(location=False,scale=True)
            q=o.modifiers.new('c','BOOLEAN'); q.object=k; q.solver='EXACT'; apply(o); bpy.data.objects.remove(k)
    if bev: q=o.modifiers.new('b','BEVEL'); q.width=bev; q.segments=seg; q.limit_method='ANGLE'; q.harden_normals=False; apply(o)
    smooth(o); q=o.modifiers.new('w','WEIGHTED_NORMAL'); q.keep_sharp=False
    return add(o,m)
def plane(x,y,z,w,h,m,uv=None):
    me=bpy.data.meshes.new('p'); me.from_pydata([(x-w/2,y,z),(x+w/2,y,z),(x+w/2,y,z+h),(x-w/2,y,z+h)],[],[(0,1,2,3)]); u=me.uv_layers.new(); U,V=uv or (1,1)
    for i,c in enumerate([(0,0),(U,0),(U,V),(0,V)]): u.data[i].uv=c
    return add(bpy.data.objects.new('p',me),m)
def lathe(x,y,z,prof,m,seg=64,knurl=None):
    """turned part with its axis towards the camera: prof = [(radius, out)]"""
    v,f=[],[]
    for r,o in prof:
        for i in range(seg):
            t=2*math.pi*i/seg; rr=r*(1-(knurl if (knurl and i%2 and r>.6*max(p[0] for p in prof)) else 0)); v.append((x+rr*math.cos(t),y-o,z+rr*math.sin(t)))
    n=len(prof)
    for k in range(n-1):
        for i in range(seg): j=(i+1)%seg; f.append((k*seg+i,k*seg+j,(k+1)*seg+j,(k+1)*seg+i))
    f.append(tuple((n-1)*seg+i for i in range(seg)))
    me=bpy.data.meshes.new('l'); me.from_pydata(v,[],f); me.validate(); o=bpy.data.objects.new('l',me); add(o,m); smooth(o)
    q=o.modifiers.new('e','EDGE_SPLIT'); q.split_angle=math.radians(32); return o
def tube(pts,r,m,closed=False,smoothit=True,flat=None):
    c=bpy.data.curves.new('t','CURVE'); c.dimensions='3D'; c.bevel_depth=r; c.bevel_resolution=5; c.resolution_u=16
    s=c.splines.new('BEZIER'); s.bezier_points.add(len(pts)-1)
    for p,q in zip(s.bezier_points,pts): p.co=q; p.handle_left_type=p.handle_right_type='AUTO' if smoothit else 'VECTOR'
    s.use_cyclic_u=closed; o=bpy.data.objects.new('t',c); add(o,m)
    if flat: o.scale=flat
    return o
def rrect(x,y,z,w,h,rad,r,m):
    p=[]
    for cx,cz,a0 in ((x+w/2-rad,z+h-rad,0),(x-w/2+rad,z+h-rad,90),(x-w/2+rad,z+rad,180),(x+w/2-rad,z+rad,270)):
        for i in range(7): t=math.radians(a0+15*i); p.append((cx+rad*math.cos(t),y,cz+rad*math.sin(t)))
    c=bpy.data.curves.new('r','CURVE'); c.dimensions='3D'; c.bevel_depth=r; c.bevel_resolution=4; s=c.splines.new('POLY'); s.points.add(len(p)-1)
    for q,v in zip(s.points,p): q.co=(*v,1)
    s.use_cyclic_u=True; return add(bpy.data.objects.new('r',c),m)
def text(s,font,x,y,z,size,m,ext=.03,bev=.008,align='LEFT'):
    c=bpy.data.curves.new('x','FONT'); c.body=s; c.font=bpy.data.fonts.load(T+font+'.ttf'); c.size=size; c.extrude=ext; c.bevel_depth=bev; c.bevel_resolution=3; c.align_x=align; c.resolution_u=16
    o=bpy.data.objects.new('x',c); o.location=(x,y,z); o.rotation_euler=(math.pi/2,0,0); return add(o,m)
def shape(poly,y,depth,m,bev=.12):
    c=bpy.data.curves.new('s','CURVE'); c.dimensions='2D'; c.fill_mode='BOTH'; c.extrude=depth/2-bev; c.bevel_depth=bev; c.bevel_resolution=6; s=c.splines.new('BEZIER'); s.bezier_points.add(len(poly)-1)
    for p,q in zip(s.bezier_points,poly): p.co=(q[0],q[1],0); p.handle_left_type=p.handle_right_type='AUTO'
    s.use_cyclic_u=True; o=bpy.data.objects.new('s',c); o.rotation_euler=(math.pi/2,0,0); o.location=(0,y,0); return add(o,m)
def area(loc,to,size,power,col=(1,1,1),sy=None):
    l=bpy.data.lights.new('a','AREA'); l.energy=power; l.size=size; l.color=col
    if sy: l.shape='RECTANGLE'; l.size_y=sy
    o=bpy.data.objects.new('a',l); o.location=loc; o.rotation_euler=(Vector(to)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); C.objects.link(o); return o
CHROME=mat('chrome',(.78,.79,.8),.16,1); STEEL=mat('steel',(.55,.56,.57),.32,1); BLACK=mat('black',(.012,.012,.013),.38); RUB=mat('rub',(.01,.01,.01),.8); HOLE=mat('hole',(.001,.001,.001),1); CREAM=mat('cream',(.78,.68,.47),.32,coat=.3)
W=bpy.data.worlds.new('w'); S.world=W; W.use_nodes=True
def world(c,s): W.node_tree.nodes['Background'].inputs[0].default_value=(*c,1); W.node_tree.nodes['Background'].inputs[1].default_value=s
cam=bpy.data.objects.new('cam',bpy.data.cameras.new('cam')); C.objects.link(cam); S.camera=cam
P={}
def mark(k,co): bpy.context.view_layer.update(); v=w2c(S,cam,Vector(co)); P[k]=(round(v.x*100,3),round((1-v.y)*100,3))
def screw(x,y,z,r=.06,m=STEEL):
    lathe(x,y,z,[(r,0),(r,.02),(r*.8,.035),(0.001,.04)],m,24); t=random.uniform(0,3)
    for k in (0,math.pi/2):
        o=box(0,0,0,r*1.2,.01,r*.24,HOLE,0); o.location=(x,y-.041,z); o.rotation_euler=(0,t+k,0)
CABLES=what=='cables'
if CABLES: what='brit2204'
if what in ('brit2204','plexi','us','essex','cali'):
    L=dict(brit2204=('brit','Brit 2204','yellowtail',.92,(.8,.77,.68),.3,0,1.55),plexi=('brit','Brit Plexi Brt','yellowtail',.92,(.8,.77,.68),.3,0,1.55),us=('us','US Deluxe Nrm','yellowtail',.86,(.82,.82,.8),.28,0,1.6),essex=('essex','Essex A30','limelight',.66,(.83,.62,.3),.25,1,1.6),cali=('cali','Cali Rectifire','michroma',.44,(.82,.82,.8),.28,0,2.2))[what]
    look=L[0]; AX=-2.3
    tolex=mat('tolex',(.016,.016,.017),.5,noise=(34,.42,.016,'voronoi'),spec=.45)
    cloth=mat('cloth',rough=.9,img='cloth_'+look,scale=(.42,.42) if look!='essex' else (.5,.5),bump=('cloth_'+look+'_b',.7,.02),spec=.2)
    panel=mat('panel',rough=.36,metal=.55 if look in('brit','cali') else .15,img='p_'+look,coat=.15)
    pipe={'brit':mat('pg',(.72,.6,.36),.4),'us':mat('pw',(.8,.8,.77),.35),'essex':mat('pe',(.62,.42,.17),.28,1),'cali':mat('pc',(.03,.03,.03),.35)}[look]
    corner=CHROME if look in('cali','us') else mat('cor',(.02,.02,.021),.27,coat=.2)
    def cabinet(z,h,d,holes):
        body=box(AX,0,z,7.6,d,h,tolex,.2,6,cut=holes); vs=[body.matrix_world@v.co for v in body.data.vertices]; y0=min(q.y for q in vs)
        rad=min(v.x for v in vs if v.y<y0+1e-4)-(AX-3.8); print('rounding',round(rad,3))   # what the bevel really became
        # corner protectors: a shell in the shape of the cabinet itself, cut round, so it wraps front, side and top
        e=.032
        for sx in(-1,1):
            for sz in(0,1):
                c=box(AX,-e,z-e,7.6+2*e,d+2*e,h+2*e,corner,rad+e,10); c.modifiers.clear(); cx,cz=AX+sx*3.8,z+(h if sz else 0)
                bpy.ops.mesh.primitive_uv_sphere_add(segments=96,ring_count=48,radius=.54,location=(cx,0,cz)); k=bpy.context.object
                q=c.modifiers.new('i','BOOLEAN'); q.operation='INTERSECT'; q.object=k; q.solver='EXACT'; apply(c); bpy.data.objects.remove(k)
                q=c.modifiers.new('b','BEVEL'); q.width=.012; q.segments=3; q.limit_method='ANGLE'; q.angle_limit=math.radians(40); smooth(c); w=c.modifiers.new('w','WEIGHTED_NORMAL'); w.keep_sharp=False
                screw(cx-sx*.22,-e,cz-(1 if sz else -1)*.22,.058)
    # cab 6.0 high on feet, head 3.4 on top
    for sx in(-1,1):
        for y in(.4,2.9): box(AX+sx*3,y,0,.5,.5,.17,RUB,.04)
    cabinet(.15,6.0,3.5,[(AX,.58,6.8,5.14,.28)]); plane(AX,.2,.5,7,5.3,cloth,(7,5.3)); rrect(AX,.02,.6,6.76,5.1,.1,.055,pipe)
    z=6.17; cabinet(z,3.4,2.5,[(AX,z+2.2,6.8,.86,.24),(AX,z+.28,6.8,1.78,.16)])
    if look=='cali':
        tread=mat('tread',(.42,.43,.44),.3,1,noise=(90,.05,.01,'noise')); plane(AX,.17,z+2.1,7,1.1,tread)
        for i in range(34):
            for j in range(5):
                o=lathe(AX-3.3+i*.2+(j%2)*.1,.17,z+2.3+j*.18,[(.05,0),(.045,.02),(.001,.03)],tread,12); o.data.transform(__import__('mathutils').Matrix.Identity(4))
        box(AX-.25-1.35,.1,z+2.33,3.75,.05,.6,BLACK,.02)
    else: plane(AX,.17,z+2.1,7,1.1,cloth,(7,1.1))
    rrect(AX,.02,z+2.22,6.76,.82,.1,.05,pipe)
    if look=='essex': box(AX-1.35,.08,z+2.31,3.7,.06,.63,mat('pl',(.05,.018,.01),.3,coat=.5),.03); rrect(AX-1.35,.08,z+2.35,3.6,.55,.05,.015,pipe)
    lg=mat('logo',L[4],L[5],L[6]); text(L[1],L[2],AX-3.05,.06 if look not in('us','brit') else .1,z+(2.42 if L[2]=='yellowtail' else 2.42 if look=='essex' else 2.48),L[3],lg,.035,.01)
    # control panel
    pz=z+.32; plane(AX,.1,pz,6.7,1.7,panel); K=[]
    kn=mat('kn',(.011,.011,.012),.34,coat=.2); cap=mat('cap',(.72,.72,.71) if look!='brit' else (.76,.62,.36),.26,1)
    for i in range(5):
        x=AX+(i-2)*1.1; zk=pz+1.7-322/400
        lathe(x,.1,zk,[(.33,0),(.33,.05),(.3,.09),(.285,.1),(.275,.33),(.25,.36),(.22,.36)],kn,72,.07); lathe(x,.1,zk,[(.225,.355),(.225,.372),(.21,.38),(.001,.38)],cap,64)
        mark(f'k{i}',(x,-.28,zk)); mark(f'v{i}',(x,.1,pz+.24))
    lathe(AX-3,.1,pz+1.02,[(.2,0),(.2,.05),(.15,.08),(.1,.08),(.1,.0)],CHROME,6 and 36); lathe(AX-3,.1,pz+1.02,[(.1,.03),(.001,.03)],HOLE)
    lathe(AX-3,.1,pz+.5,[(.2,0),(.2,.05),(.15,.08),(.1,.08),(.1,.0)],CHROME,36); lathe(AX-3,.1,pz+.5,[(.1,.03),(.001,.03)],HOLE)
    lathe(AX+3,.1,pz+1.05,[(.2,0),(.2,.07),(.16,.1),(.15,.1)],CHROME,36); lathe(AX+3,.1,pz+1.05,[(.15,.09),(.12,.16),(.06,.2),(.001,.21)],mat('jewel',(1,.012,.004),.15,emit=.9),8)
    box(AX+3,.04,pz+.24,.27,.06,.52,CHROME,.02); o=box(AX+3,-.05,pz+.3,.19,.1,.4,BLACK,.03); o.rotation_euler=(.18,0,0)
    # handle
    hz=z+3.4; tube([(AX-1.25,1.2,hz+.06),(AX-.95,1.2,hz+.3),(AX,1.2,hz+.38),(AX+.95,1.2,hz+.3),(AX+1.25,1.2,hz+.06)],.12,mat('strap',(.014,.014,.014),.55,noise=(34,.4,.016,'voronoi')))
    for sx in(-1,1): box(AX+sx*1.3,.95,hz-.02,.55,.5,.13,CHROME,.05)
    # ---- the room
    wall=mat('wall',(.028,.12,.135),.75,noise=(2.4,.12,.05,'noise')); plane(0,4.6,0,60,20,wall)
    box(0,4.42,0,60,.2,1.25,mat('skirt',(.72,.66,.54),.45),.05)
    me=bpy.data.meshes.new('f'); me.from_pydata([(-30,-16,0),(30,-16,0),(30,5,0),(-30,5,0)],[],[(0,1,2,3)]); u=me.uv_layers.new()
    for i,c in enumerate([(0,0),(60/24,0),(60/24,21/12),(0,21/12)]): u.data[i].uv=c
    add(bpy.data.objects.new('f',me),mat('floor',rough=.42,img='floor',bump=('floor_b',.35,.03),coat=.12))
    # ---- the guitar, hanging on the wall
    GX,GZ=4.6,1.75; pts=[(.0,0),(-1.05,.12),(-1.62,.75),(-1.55,1.55),(-1.2,2.2),(-1.22,2.75),(-1.5,3.45),(-1.18,3.95),(-.78,3.6),(-.42,3.3),(.3,3.22),(.62,3.3),(1.05,3.72),(1.3,3.5),(1.22,2.9),(1.15,2.3),(1.42,1.6),(1.6,.95),(1.15,.2)]
    gy=3.9
    burst=mat('burst',(.6,.3,.05),.16,coat=1); nt=burst.node_tree; n,l=nt.nodes,nt.links; gr=n.new('ShaderNodeTexGradient'); gr.gradient_type='SPHERICAL'; tc=n.new('ShaderNodeTexCoord'); mp=n.new('ShaderNodeMapping'); mp.inputs['Location'].default_value=(-GX*.42,-(GZ+1.75)*.36,0); mp.inputs['Scale'].default_value=(.42,.36,.42); l.new(tc.outputs['Object'],mp.inputs[0]); l.new(mp.outputs[0],gr.inputs[0]); cr=n.new('ShaderNodeValToRGB'); e=cr.color_ramp.elements; e[0].position=.12; e[0].color=(.012,.006,.003,1); e[1].position=.62; e[1].color=(.75,.36,.05,1); q=e.new(.32); q.color=(.28,.05,.01,1); l.new(gr.outputs[0],cr.inputs[0]); l.new(cr.outputs[0],n['Principled BSDF'].inputs['Base Color'])
    shape([(GX+x,GZ+zz) for x,zz in pts],gy,.42,burst,.1); f=gy-.21
    shape([(GX+x,GZ+zz) for x,zz in [(-.2,1.1),(-.75,1.35),(-.95,2.0),(-.8,2.75),(-.95,3.2),(-.6,3.2),(-.3,3.12),(.32,3.05),(.7,3.05),(.85,2.7),(.72,2.1),(.75,1.5),(.35,1.05)]],f-.012,.03,mat('guard',(.75,.7,.58),.25,coat=.4),.008)
    neck=mat('neck',(.45,.24,.09),.3,coat=.5); fb=mat('fb',(.035,.016,.009),.42)
    x12=lambda nn:(GZ+1.0)+6.3*2**(-nn/12); top=x12(0)
    box(GX,f-.1,GZ+2.75,.54,.3,top-GZ-2.7,neck,.06); box(GX,f-.16,GZ+2.62,.54,.08,top-GZ-2.62,fb,.015)
    for i in range(1,23): box(GX,f-.185,x12(i),.53,.03,.022,STEEL,0)
    box(GX,f-.2,top,.54,.06,.05,CREAM,.01)
    for i in(3,5,7,9,12,15,17,19):
        for dx in ((-.13,.13) if i==12 else (0,)): lathe(GX+dx,f-.16,(x12(i)+x12(i-1))/2,[(.045,0),(.045,.004),(.001,.005)],CREAM,20)
    shape([(GX+x,top+zz) for x,zz in [(-.27,0),(-.42,.35),(-.4,1.1),(-.3,1.5),(0,1.42),(.3,1.5),(.4,1.1),(.42,.35),(.27,0)]],f+.02,.16,neck,.03)
    for i in range(6):
        sx=-1 if i<3 else 1; zt=top+.4+(i%3)*.33; lathe(GX+sx*.24,f-.06,zt,[(.07,0),(.07,.02),(.035,.03),(.035,.16),(.03,.17),(.001,.17)],CHROME,24); box(GX+sx*.55,f,zt-.07,.2,.08,.14,CREAM,.03); tube([(GX+sx*.4,f+.04,zt),(GX+sx*.5,f+.04,zt)],.025,CHROME)
        k=(i if i<3 else 8-i); xs=-.2+.08*k; zt2=zt
        tube([(GX+xs*1.15,f-.13,GZ+1.0),(GX+xs*.95,f-.25,top),(GX+sx*.21,f-.15,zt)],.0085+.0028*(5-k),STEEL,smoothit=False)
    for zz in(1.45,2.2):
        box(GX,f-.09,GZ+zz,.86,.1,.4,CHROME,.07); box(GX,f-.1,GZ+zz+.07,.7,.06,.26,BLACK,.05)
        for i in range(6): lathe(GX-.2+.08*i,f-.1,GZ+zz+.2,[(.025,0),(.02,.012),(.001,.014)],CHROME,14)
    box(GX,f-.1,GZ+.88,.72,.12,.22,CHROME,.03); box(GX,f-.08,GZ+.5,.62,.1,.12,CHROME,.04)
    for x,zz in((.85,1.25),(1.1,.85),(.75,.62)): lathe(GX+x,f,GZ+zz,[(.15,0),(.15,.04),(.12,.06),(.115,.2),(.1,.22),(.001,.22)],BLACK,40,.05)
    box(GX,3.95,top-.12,.95,.7,.12,BLACK,.04); 
    for s in(-1,1): box(GX+s*.42,3.62,top-.16,.12,.3,.24,RUB,.05)
    # ---- cables: guitar to the floor, floor to the amp's input, amp to cab
    if CABLES:
        for o in bpy.data.objects:
            if o.type in('MESH','CURVE','FONT'): o.is_shadow_catcher=True
        S.render.film_transparent=True; S.render.image_settings.color_mode='RGBA'
        cb=mat('cb',(.013,.013,.014),.42,spec=.5); jx,jz=AX-3,pz+1.02
        lathe(jx,.02,jz,[(.13,0),(.13,.1),(.15,.12),(.15,.5),(.12,.56),(.075,.6),(.07,.85),(.05,.87)],CHROME,40)
        tube([(jx,-.75,jz),(jx-.02,-1.0,jz-.06),(jx-.06,-1.16,jz-.5),(jx-.16,-.95,jz-2.2),(jx-.02,-.62,jz-4.4),(jx+.1,-.58,.95),(jx+.14,-.68,.4),(jx+.2,-.95,.16),(jx+.28,-1.5,.09),(jx+.3,-2.6,.09),(jx+.2,-5,.075),(jx+.65,-9,.075),(jx+1.1,-14,.075),(jx+1.4,-20,.075)],.07,cb)
        gx,gz=GX+1.5,GZ+.62
        o=lathe(0,0,0,[(.19,0),(.19,.035),(.15,.05),(.135,.055),(.135,.42),(.115,.45),(.075,.47),(.065,.62)],CHROME,40); o.rotation_euler=(0,0,math.pi/2); o.location=(gx-.02,gy,gz)
        tube([(gx+.55,gy,gz),(gx+.78,gy-.02,gz-.1),(gx+.86,gy+.05,gz-.7),(gx+.84,gy+.02,1.1),(gx+.8,gy-.1,.45),(gx+.76,gy-.32,.16),(gx+.66,gy-.8,.09),(gx+.3,gy-2.2,.09),(gx-.35,gy-4.5,.075),(gx+.1,-5,.075),(gx+.3,-9,.075),(gx+.25,-14,.075),(gx+.2,-20,.075)],.07,cb)
        tube([(AX+3.3,2.75,z+1.3),(AX+3.95,2.85,z+1.15),(AX+4.28,2.95,z+.35),(AX+4.24,3.3,z-.9),(AX+3.9,3.62,z-1.5),(AX+3.4,3.7,z-1.6)],.09,cb)
    # ---- light and camera
    world((.35,.5,.6),.2)
    area((-9,-13,15),(-1.5,0,5),5,2700,(1,.88,.72)); area((13,-12,8),(2,2,4),7,650,(.62,.8,1)); area((1.0,1.2,14.5),(1.2,4.6,5.5),2.4,420,(1,.8,.55)); area((-2,-22,4),(-2,0,4),8,620,(1,.95,.88),3)
    cam.location=(0,-60,4.95); cam.rotation_euler=(math.pi/2,0,0); cam.data.lens=90; cam.data.sensor_width=36
    S.render.resolution_x,S.render.resolution_y=2200,1180
    if quality=='lo': S.render.resolution_percentage=40
    if len(a)>4 and a[4]=='crop': S.render.use_border=S.render.use_crop_to_border=True; S.render.border_min_x,S.render.border_max_x,S.render.border_min_y,S.render.border_max_y=.2,.608,.0,1.0
    mark('amp0',(AX-3.8,0,9.57)); mark('amp1',(AX+3.8,0,.15)); mark('badge',(AX+3.2,0,.8)); mark('tag',(AX+3.2,0,z+2.63))
def uvfront(o,x0,z0,w,h):
    me=o.data; u=me.uv_layers.active or me.uv_layers.new(); M=o.matrix_world
    for lp in me.loops: q=M@me.vertices[lp.vertex_index].co; u.data[lp.index].uv=((q.x-x0)/w,(q.z-z0)/h)
def stage(w,h,ppu,catch=True):
    S.render.film_transparent=True; S.render.image_settings.color_mode='RGBA'
    cam.location=(0,-20,0); cam.rotation_euler=(math.pi/2,0,0); cam.data.type='ORTHO'; cam.data.ortho_scale=max(w,h); S.render.resolution_x,S.render.resolution_y=int(w*ppu),int(h*ppu)
    if catch: o=plane(0,0,-10,30,20,mat('c',(.06,.03,.03),1)); o.is_shadow_catcher=True
    world((.85,.86,.88),.25); area((-5,-6.5,7),(0,0,0),3.2,900,(1,.9,.78)); area((7,-5,-1),(0,0,0),3,170,(.72,.85,1),7); area((0,-4.5,9),(0,0,0),7,330,(1,.96,.9),1.5); area((-8,-9,-3),(0,0,0),1.2,90,(1,1,1),8)
def room():
    """Only the metal and the lacquer see this room; the light on the pedals stays as it is."""
    import numpy as np
    e=np.load(T+'env.npy')[::-1]; h,w=e.shape[:2]; im=bpy.data.images.new('env',w,h,float_buffer=True,is_data=True); im.pixels.foreach_set(np.dstack([e,np.ones((h,w),'float32')]).ravel()); im.update()
    n,l=W.node_tree.nodes,W.node_tree.links; bg=n['Background']; t=n.new('ShaderNodeTexEnvironment'); t.image=im; b2=n.new('ShaderNodeBackground'); l.new(t.outputs[0],b2.inputs[0]); lp=n.new('ShaderNodeLightPath'); mx=n.new('ShaderNodeMixShader'); l.new(lp.outputs['Is Glossy Ray'],mx.inputs[0]); l.new(bg.outputs[0],mx.inputs[1]); l.new(b2.outputs[0],mx.inputs[2]); l.new(mx.outputs[0],n['World Output'].inputs[0])
def hexnut(x,y,z,r0,h,m,hole,ch=.035,turn=0):
    """A nut with rounded corners: a hexagon met by a cone, as on a real one."""
    n,seg=5,180; v,f=[],[]; ap=r0*math.cos(math.pi/6)
    def R(t): return ap/math.cos((t-turn+math.pi/6)%(math.pi/3)-math.pi/6)
    rows=[(lambda t:R(t),0),(lambda t:R(t),lambda t:h-.012-ch*max(0,(R(t)-r0*.93)/(r0*.07))),(lambda t:min(R(t)-.012,r0*.93),h),(lambda t:hole+.03,h),(lambda t:hole,h-.02),(lambda t:hole,0)]
    for rr,hh in rows:
        for i in range(seg): t=2*math.pi*i/seg; q=rr(t); o=hh(t) if callable(hh) else hh; v.append((x+q*math.cos(t),y-o,z+q*math.sin(t)))
    for k in range(len(rows)-1):
        for i in range(seg): j=(i+1)%seg; f.append((k*seg+i,k*seg+j,(k+1)*seg+j,(k+1)*seg+i))
    me=bpy.data.meshes.new('nut'); me.from_pydata(v,[],f); o=add(bpy.data.objects.new('nut',me),m); smooth(o); q=o.modifiers.new('e','EDGE_SPLIT'); q.split_angle=math.radians(24)
def foot(x,z):
    turned=mat('turned',(.62,.62,.61),.26,1); nut=mat('nut',(.72,.72,.71),.2,1,noise=(9,.05,.02,'noise')); ch=mat('ch',(.86,.86,.87),.045,1); thr=mat('thr',(.5,.5,.5),.3,1)
    # washer, turned on a lathe: fine rings and a sunk middle
    prof=[(.318,0),(.318,.022),(.312,.032),(.304,.036)]; r=.304
    while r>.27: prof+=[(r-.004,.031),(r-.008,.036)]; r-=.008
    lathe(x,D,z,prof+[(.25,.03)],turned,128)
    hexnut(x,D-.03,z,.315,.12,nut,.2,turn=math.radians(11))
    # threaded collar
    prof=[(.2,.0)]; o=.1
    while o<.235: prof+=[(.2,o),(.187,o+.011)]; o+=.022
    lathe(x,D,z,prof+[(.195,.245),(.187,.255),(.168,.256),(.166,.2)],thr,96); lathe(x,D,z,[(.168,.21),(.001,.21)],HOLE,48)
    # the button: straight sides, a soft edge and a domed top
    prof=[(.157,.2),(.157,.40),(.1565,.415)]
    for k in range(1,9): t=k/8*math.radians(62); prof.append((.127+.0295*math.cos(t),.415+.0295*math.sin(t)))
    r1,o1=prof[-1]
    for k in range(1,15): q=1-k/14; prof.append((max(.0008,r1*q),o1+.038*(1-q*q)))
    lathe(x,D,z,prof,ch,128)
def led(x,z): lathe(x,D,z,[(.095,0),(.095,.03),(.075,.05),(.06,.05)],CHROME,40); lathe(x,D,z,[(.06,.03),(.055,.08),(.035,.11),(.001,.12)],mat('led',(.9,.004,.001),.12,emit=.75),32)
def jack(sx,x,z):
    o=lathe(0,0,0,[(.17,0),(.17,.06),(.12,.07),(.12,.14),(.07,.14),(.07,.02),(.001,.02)],CHROME,6); o.rotation_euler=(0,0,sx*math.pi/2); o.location=(x,-.5,z)
if what in('eq','delay','reverb'):
    w={'eq':3.4}.get(what,2.2); h=4.3; dp=.95; stage(w+.7,h+.7,220); room(); D=-dp
    if len(a)>4 and a[4]=='foot': S.render.use_border=S.render.use_crop_to_border=True; S.render.border_min_x,S.render.border_max_x,S.render.border_min_y,S.render.border_max_y=.2,.8,.08,.46; S.render.resolution_percentage=200
    paint=mat('paint',rough=.33,img=what,coat=.55,noise=(55,.05,.01,'noise'))
    cut=[(-1.7+(155+i*150)/400,h/2-.425-1.30,.075,1.3,.35) for i in range(8)] if what=='eq' else None
    b=box(0,-dp,-h/2,w,dp-.03,h,paint,.11,8,cut); uvfront(b,-w/2,-h/2,w,h); box(0,-.05,-h/2+.03,w-.06,.05,h-.06,BLACK,.02)
    if what=='eq':
        box(0,-.55,-h/2+1.9,3.0,.1,2.2,HOLE,0)
        for i in range(8): mark(f'k{i}',(-1.7+(155+i*150)/400,D,h/2-(170+4*65)/400)); mark(f'v{i}',(-1.7+(155+i*150)/400,D,h/2-2.13))
        mark('step',(-1.7,D,h/2-(170+5*65)/400))
        for sx in(-1,1):
            for zz in(h/2-.3,h/2-2.17): screw(sx*1.42,D,zz,.05)
    else:
        xs=[165,440,715] if what=='delay' else [235,645]; ck=mat('ck',(.012,.012,.013),.3,coat=.4) if what=='reverb' else mat('ck2',(.74,.66,.5),.3,coat=.4); tp=mat('tp',(.72,.72,.71),.24,1) if what=='reverb' else ck
        for i,x in enumerate(xs):
            X=-w/2+x/400; zk=h/2-330/400; lathe(X,D,zk,[(.27,0),(.27,.05),(.245,.08),(.225,.42),(.2,.46),(.17,.46)],ck,64,.06); lathe(X,D,zk,[(.175,.455),(.175,.47),(.16,.48),(.001,.48)],tp,64); mark(f'k{i}',(X,D-.48,zk)); mark(f'v{i}',(X,D,h/2-1.43))
    foot(0,h/2-3.5); led(0,h/2-2.88)
    for sx in(-1,1): jack(sx,sx*w/2,h/2-2.95)
if what in('plugl','plugr'):
    stage(.9,1.1,300); sx=1 if what=='plugl' else -1   # plugl goes into a jack on its right
    nk=mat('nk',(.6,.6,.6),.36,1); q=lathe(0,0,0,[(.085,0),(.085,.13),(.075,.14)],CHROME,32); q.rotation_euler=(0,0,sx*math.pi/2); q.location=(sx*.1,-.5,.12)
    box(-sx*.02,-.66,-.13,.26,.32,.46,nk,.09,8); lathe(-sx*.02,-.655,.12,[(.05,0),(.045,.008),(.001,.01)],STEEL,24)
    o=lathe(0,0,0,[(.085,0),(.08,.04),(.07,.1),(.068,.2),(.056,.24)],BLACK,32); o.rotation_euler=(-math.pi/2,0,0); o.rotation_euler=(math.pi/2,0,0); o.location=(-sx*.02,-.5,-.12)
    bpy.context.view_layer.update()
if what=='cap':
    stage(.44,.3,400,False); cc=mat('cc',(.72,.65,.5),.32,coat=.4); box(0,-.4,-.115,.36,.4,.23,cc,.045,6)
    for k in(-.07,.07): box(0,-.405,k-.008,.3,.03,.016,HOLE,0)
    box(0,-.408,-.016,.34,.03,.032,mat('ln',(.55,.04,.02),.5),0)
if what=='meter':
    stage(3.8,2.75,260); box(0,-.42,-1.25,3.6,.42,2.5,mat('bz',(.02,.02,.021),.3,coat=.4),.07,8,[(0,-.62,3.1,1.62,.2)]); D=-.42
    plane(0,-.24,-.63,3.12,1.68,mat('face',rough=.6,img='meter')); lt=bpy.data.lights.new('b','AREA'); lt.energy=2.2; lt.size=2.6; lt.color=(1,.75,.42); o=bpy.data.objects.new('b',lt); o.location=(0,-.38,.95); o.rotation_euler=(.5,0,0); C.objects.link(o)
    for sx in(-1,1): screw(sx*1.5,D,-.94,.075)
    lathe(0,D,-.94,[(.15,0),(.15,.03),(.13,.05),(.001,.055)],CHROME,48); box(0,D-.06,-.955,.22,.02,.03,HOLE,0)
    mark('f0',(-1.55,-.24,1.0)); mark('f1',(1.55,-.24,-.62)); mark('pivot',(0,-.24,-.63-.18))
json.dump(P,open(out+'.json','w')); S.render.filepath=out+'.png'; bpy.ops.render.render(write_still=True)
