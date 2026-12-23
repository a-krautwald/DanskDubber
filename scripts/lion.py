"""Draws the lion: the wallpaper tile (src/lion.svg) and the medallion mark (src/art/lion-mark.svg)."""
import math
def mane(cx,cy,rx,ry,n,depth,rot=0):
    pts=[]
    for i in range(n):
        a=2*math.pi*i/n+rot; b=2*math.pi*(i+.55)/n+rot; c=2*math.pi*(i+1)/n+rot
        pts.append((a,b,c))
    P=lambda a,k:(cx+rx*k*math.cos(a),cy+ry*k*math.sin(a))
    x,y=P(pts[0][0],1); d=f"M{x:.1f} {y:.1f}"
    for a,b,c in pts:
        q=P(a+(b-a)*.35,1+depth*.9); t=P(b+.10,1+depth); r=P(c-.02,1+depth*.25); e=P(c,1)
        d+=f"Q{q[0]:.1f} {q[1]:.1f} {t[0]:.1f} {t[1]:.1f}Q{r[0]:.1f} {r[1]:.1f} {e[0]:.1f} {e[1]:.1f}"
    return d+"Z"
def lion(f,b):
    cut=f'fill="none" stroke="{b}" stroke-linecap="round" stroke-linejoin="round"'
    return f'''<g fill="{f}">
<path d="M206 100C232 104 244 84 232 64C224 50 228 38 240 32" fill="none" stroke="{f}" stroke-width="6.5" stroke-linecap="round"/>
<path d="M236 38C226 30 228 14 244 4C244 12 250 14 256 12C254 18 258 22 264 22C256 36 246 42 236 38Z"/>
<path d="M150 118C168 114 180 124 176 140C172 154 160 158 158 168L157 180L134 180C129 180 129 173 135 171L142 170C141 158 144 146 146 138Z"/>
<path d="M96 88C118 76 140 88 164 82C190 77 210 88 211 110C211 122 205 128 196 130C176 124 150 136 122 138C98 140 82 128 84 108Z"/>
<path d="M170 100C184 88 212 94 212 116C212 130 202 138 200 150C198 160 205 166 205 175L204 180L180 180C175 180 175 173 181 171L188 170C188 158 183 150 177 141C167 129 162 110 170 100Z" stroke="{b}" stroke-width="2.2"/>
<path d="M98 122C112 116 126 124 123 142C121 156 118 162 119 172L119 180L95 180C90 180 90 173 96 171L102 170C103 156 97 144 93 134Z" stroke="{b}" stroke-width="2.2"/>
<path d="M104 106C92 122 72 128 56 118C50 113 42 111 37 116C32 122 36 131 44 131C62 142 92 142 112 126Z" stroke="{b}" stroke-width="2.2"/>
<path d="{mane(92,86,36,42,17,.27,.1)}" stroke="{b}" stroke-width="1.6"/>
<path d="M80 46C64 44 55 53 54 63C52 68 44 71 43 77C42 82 46 84 51 84C49 88 53 90 57 90C57 97 65 100 74 97C88 98 98 84 97 68C96 54 90 47 80 46Z" stroke="{b}" stroke-width="2.4"/>
<path d="M88 47C96 41 104 47 102 56C98 62 92 60 89 56Z" stroke="{b}" stroke-width="1.8"/>
<g transform="translate(16.500 11.500) scale(.86 .84)"><path d="M59 45C58 36 55 28 50 20C57 23 62 27 65 31C67 23 70 17 75 11C79 17 82 23 83 31C87 27 92 24 99 21C94 29 91 37 91 46C80 41 69 41 59 45Z" stroke="{b}" stroke-width="1.6"/>
<circle cx="49.500" cy="18" r="3.300"/><circle cx="100" cy="19" r="3.300"/><path d="M73.200 10V6H69.500V2.500H73.200V-1H76.800V2.500H80.500V6H76.800V10Z"/>
<path d="M61 40C71 36.500 80 36.500 90 41" {cut} stroke-width="2"/></g>
<path d="M62 64C66 60 71 61 74 64C70 67 65 67 62 64Z" fill="{b}"/><path d="M58 60C64 55 71 56 76 60" {cut} stroke-width="2"/>
<path d="M44 76C48 73 51 74 52 78" {cut} stroke-width="2"/><path d="M50 84.500C57 86 63 84 67 79" {cut} stroke-width="2"/><path d="M68 72C66 76 66 80 69 84" {cut} stroke-width="1.500"/>
<g {cut} stroke-width="2"><path d="M104 62C112 68 114 78 111 88"/><path d="M100 82C106 90 106 100 100 108"/><path d="M86 102C90 108 88 114 84 118"/><path d="M114 58C122 66 124 78 121 88"/><path d="M112 98C114 106 111 112 106 116"/><path d="M74 102C74 108 72 112 69 114"/></g>
<g {cut} stroke-width="1.600"><path d="M98 180V175M104 180V175M183 180V175M189 180V175M137 180V175M143 180V175"/><path d="M40 122H46M41 127H48"/></g>
<path d="M26 186L49 6" stroke="{b}" stroke-width="7.500"/><path d="M26 186L48.700 8" stroke="{f}" stroke-width="4"/>
<path d="M36 131C31 124 34 115 42 113L47 130Z"/>
<path d="M47.500 17L46 28L34 26.500L33 33L45 34.500" fill="none"/><path d="M46.800 -8L52.300 -7.300L51 2.500L60 3.700L59.300 9.200L50.300 8L48.500 22L43 21.300L44.800 7.300L35.800 6.100L36.500 .6L45.500 1.800Z" stroke="{b}" stroke-width="1"/>
<path d="M44.500 30C32 24 22 38 8 31C0 28 -8 31 -14 36L-5 45L-17 52C-6 52 2 56 10 58C22 60 30 50 41 55Z"/>
<path d="M42.500 38C31 33 22 45 9 40C3 38 -1 39 -5 41M41.500 46.500C31 42 22 53 9 49" {cut} stroke-width="1.800"/>
</g>'''
W,H=420,300
def tile(f,b,s=.62):
    L=lion(f,b)
    g=lambda x,y:f'<g transform="translate({x} {y}) scale({s})">{L}</g>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">{g(30,18)}{g(30+W/2,18+H/2)}</svg>'
if __name__=='__main__':
    open('src/lion.svg','w').write(tile('#1f362e','#14211d'))
    open('src/art/lion-mark.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -14 280 206">{lion("#2a1508","#b98348")}</svg>')
