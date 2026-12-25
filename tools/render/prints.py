import asyncio, math
from playwright.async_api import async_playwright
css='<style>'+''.join(f"@font-face{{font-family:{n};src:url(http://localhost:8123/tex/{n}.ttf)}}" for n in ('familjen','limelight','righteous','shrikhand','yellowtail','michroma'))+'body{margin:0}svg{display:block}text{font-family:familjen;font-weight:600}</style>'
KN=['Drive','Bass','Mid','Treble','Presence']
def ticks(x,y,r,l,c,w,nums=0):
    o=''
    for i in range(11):
        a=math.radians(-135+27*i); s,k=math.sin(a),-math.cos(a); L=l*(1.35 if i%5==0 else 1)
        o+=f'<path d="M{x+r*s} {y+r*k}L{x+(r+L)*s} {y+(r+L)*k}" stroke="{c}" stroke-width="{w}" stroke-linecap="round"/>'
    return o
def panel(bg,ink,line):
    W,H=2680,680; o=f'<rect width="{W}" height="{H}" fill="{bg}"/><rect x="26" y="26" width="{W-52}" height="{H-52}" rx="16" fill="none" stroke="{line}" stroke-width="6"/>'
    for i,n in enumerate(KN):
        x=W/2+(i-2)*440; o+=ticks(x,322,148,22,ink,7)+f'<text x="{x}" y="112" font-size="98" text-anchor="middle" fill="{ink}">{n}</text>'
    o+=f'<text x="140" y="112" font-size="74" text-anchor="middle" fill="{ink}">In</text><text x="{W-140}" y="112" font-size="74" text-anchor="middle" fill="{ink}">On</text>'
    return W,H,o
def eq():
    W,H=1360,1720; o='<rect width="1360" height="1720" fill="#5fa39b"/>'
    for i in range(6):
        q=''.join(f"{'M' if x<0 else 'L'}{x} {1190+i*86+(92-i*14)*math.sin(x/(108+i*28)+i*.7):.1f}" for x in range(-8,1372,8))
        o+=f'<path d="{q}V1730H-8z" fill="#1d5a60" opacity=".24"/>'+(f'<path d="{q}" fill="none" stroke="#f0e6cd" stroke-width="16"/>' if i==1 else '')
    o+='<rect x="70" y="80" width="1220" height="830" rx="26" fill="#121617"/>'
    for i,n in enumerate(['62','125','250','500','1k','2k','4k','8k']):
        x=155+i*150
        for k in range(9): o+=f'<path d="M{x-46} {170+k*65}h92" stroke="#e9e2cf" stroke-width="{5 if k==4 else 2.5}" opacity="{.9 if k==4 else .38}"/>'
        o+=f'<text x="{x}" y="790" font-size="58" text-anchor="middle" fill="#f0e8d4">{n}</text>'
    o+='<text x="680" y="1065" font-size="122" text-anchor="middle" fill="#0f1b1c" style="font-family:righteous;font-weight:400">10 Band Graphic</text>'
    return W,H,o
def delay():
    W,H=880,1720; o='<rect width="880" height="1720" fill="#c2402b"/>'
    for i in range(6,-1,-1): o+=f'<circle cx="{70+i*150}" cy="1400" r="{178-i*18}" fill="{"none" if i else "#f0b445"}" stroke="{"#5e160c" if i else "#f0b445"}" stroke-width="{26-i*3.4}" opacity="{1-i*.11}"/>'
    for x,n in ((165,'Time'),(440,'Feedback'),(715,'Mix')): o+=ticks(x,330,116,17,'#fff0d6',6)+f'<text x="{x}" y="150" font-size="60" text-anchor="middle" fill="#fff0d6">{n}</text>'
    for y,t in ((800,'Simple'),(935,'Delay')): o+=f'<text x="446" y="{y+6}" font-size="150" text-anchor="middle" fill="#5e160c" style="font-family:shrikhand;font-weight:400">{t}</text><text x="438" y="{y-4}" font-size="150" text-anchor="middle" fill="#fff0d6" style="font-family:shrikhand;font-weight:400">{t}</text>'
    return W,H,o
def reverb():
    W,H=880,1720; o='<rect width="880" height="1720" fill="#dccfae"/>'
    for i in range(1,8): o+=f'<ellipse cx="440" cy="1400" rx="{i*92}" ry="{i*46}" fill="none" stroke="{"#1f5c62" if i%3==0 else "#b5642b"}" stroke-width="{24-i*2.2}"/>'
    for x,n in ((235,'Decay'),(645,'Mix')): o+=ticks(x,330,116,17,'#1b1b19',6)+f'<text x="{x}" y="150" font-size="60" text-anchor="middle" fill="#1b1b19">{n}</text>'
    o+='<text x="440" y="885" font-size="190" text-anchor="middle" fill="#174e54" style="font-family:limelight;font-weight:400">Plate</text>'
    return W,H,o
def meter():
    W,H=1040,560; o='<defs><radialGradient id="g" cx=".5" cy="1" r="1"><stop stop-color="#ffeeb8"/><stop offset="1" stop-color="#e3c27c"/></radialGradient></defs><rect width="1040" height="560" fill="url(#g)"/>'
    P=lambda v,r:(520+r*math.sin(math.radians(-56+v*11.2)),620-r*math.cos(math.radians(-56+v*11.2)))
    arc=lambda a,b,r,c,w:'<path d="M{:.1f} {:.1f}A{r} {r} 0 0 1 {:.1f} {:.1f}" fill="none" stroke="{c}" stroke-width="{w}"/>'.format(*P(a,r),*P(b,r),r=r,c=c,w=w)
    o+=arc(0,2,400,'#2f7d4c',26)+arc(0,10,384,'#1a1510',5)
    for v in range(0,41):
        q=v/4; a,b=P(q,384),P(q,384+(44 if v%8==0 else 32 if v%4==0 else 18)); o+=f'<path d="M{a[0]:.1f} {a[1]:.1f}L{b[0]:.1f} {b[1]:.1f}" stroke="#1a1510" stroke-width="{6 if v%4==0 else 3}"/>'
        if v%8==0: t=P(q,478); o+=f'<text x="{t[0]:.1f}" y="{t[1]+20:.1f}" font-size="62" text-anchor="middle" fill="#1a1510">{int(q)}</text>'
    o+='<text x="520" y="390" font-size="58" text-anchor="middle" fill="#1a1510">dB apart</text>'
    return W,H,o
J={'p_brit':panel('#c79f4b','#17110a','#17110a'),'p_us':panel('#16181a','#e9edec','#8a9294'),'p_essex':panel('#7d2f20','#f4e3c6','#d8a868'),'p_cali':panel('#b9bdbc','#111','#111'),'eq':eq(),'delay':delay(),'reverb':reverb(),'meter':meter()}
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--no-proxy-server'])
    for n,(w,h,o) in J.items():
      pg=await b.new_page(viewport={'width':w,'height':h}); await pg.goto('http://localhost:8123/'); await pg.set_content(css+f'<svg width="{w}" height="{h}">{o}</svg>'); await pg.evaluate('document.fonts.ready'); await pg.wait_for_timeout(300); await pg.screenshot(path=f'tex/{n}.png'); await pg.close()
    await b.close()
asyncio.run(main())
