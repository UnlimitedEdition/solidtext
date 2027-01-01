# Builds hard/tasks.json. Every check is computed here from the task text, not from a model.
import json, math, os
H=os.path.dirname(os.path.abspath(__file__)); T=[]
c=lambda d:math.cos(math.radians(d)); s=lambda d:math.sin(math.radians(d))
def rot(x,z,d): return (x*c(d)+z*s(d), -x*s(d)+z*c(d))   # about +Y
def task(id,param,kind,a,b,text,checks):
    T.append(dict(id=id,tags=['hard'],param=dict(name=param,kind=kind,default=a,changed=b),text=text,checks=dict(default=checks(a),changed=checks(b))))
def box(p): return [[min(q[i] for q in p) for i in range(3)],[max(q[i] for q in p) for i in range(3)]]

def h01(h):
    q=c(45); R=120; I=[];E=[]
    for a in (0,90,200): I+= [[28.5*c(a),h/2,28.5*s(a)],[600,h+28.5*c(a),28.5*s(a)],[1200+28.5*c(a),h+28.5*s(a),500]]
    for r in (R-28.5,R+28.5):
        I.append([R-r*q,h-R+r*q,0]); I.append([1200-R+r*q,h,R-r*q])
    E=[[0,h/2,0],[600,h,0],[1200,h,500],[R-R*q,h-R+R*q,0],[1200-R+R*q,h,R-R*q],[0,h,0],[1200,h,0],[33,h/2,0],[600,h/2,0]]
    return dict(bounds=[[-30,0,-30],[1230,h+30,800]],inside=I,empty=E)
task('h01-pipe-run','rise','length',900,1300,'One continuous hollow pipe with outer radius 30 mm and inner radius 27 mm. Its centre line starts at the origin, goes up along Y to height "rise", then along +X for 1200 mm, then along +Z for 800 mm. In other words the centre line follows the corner points (0, 0, 0), (0, rise, 0), (1200, rise, 0), (1200, rise, 800), but both corners are rounded with a centre-line bend radius of 120 mm. Both ends are cut square and open, so the bore runs all the way through. The parameter "rise" (default 900 mm) changes the height.',h01)

def h02(n):
    I=[[0,50,0],[-495,50,-195],[0,1780,0],[-485,900,-185],[485,900,185],[0,900,-197],[-497,900,0],[497,1500,100]];E=[[0,900,197],[0,900,-190],[-490,1000.5,0]]
    ys=[100+1660*k/(n+1) for k in range(1,n+1)]
    for y in ys: I+=[[0,y,0],[-480,y+2,150],[480,y-2,-150]]; E+=[[0,y+9,0],[0,y-9,100]]
    E+=[[0,(ys[0]+ys[1])/2,0],[0,(ys[-1]+1760)/2,0]]
    E=[p for p in E if p!=[-490,1000.5,0]]
    return dict(bounds=[[-500,0,-200],[500,1800,200]],inside=I,empty=E)
task('h02-display-case','shelves','count',3,5,'A glass display case, 1000 mm wide along X, 400 mm deep along Z and 1800 mm high, origin on the floor at the centre of the footprint. A solid base 100 mm high and a solid top panel 40 mm thick (from Y = 1760 to 1800) both cover the full width and depth. Four square corner posts, 30 by 30 mm, run from the base to the top panel, flush with the outer corners. Glass panes 6 mm thick close the back (Z = -200 to -194, between the posts) and the left and right sides (outer faces at X = -500 and X = +500, between the posts). The front is open. Inside there are "shelves" glass shelves, each 8 mm thick, spanning X = -494 to +494 and Z = -194 to +190, with their mid-planes evenly spaced: shelf k (k = 1 to shelves) is centred at Y = 100 + 1660 * k / (shelves + 1). The glass should look transparent. The parameter "shelves" (default 3) changes the number of shelves.',h02)

def h03(n):
    I=[];E=[]
    for r in (0,n//2,n-1):
        top=(r+1)*400; z=-r*800
        for i in (0,24,49):
            x=(i-24.5)*500; I+=[[x+190,top+430,z-350],[x-190,top+700,z-570]]; E+=[[x,top+300,z-350],[x+250,top+430,z-350],[x,top+700,z-500]]
        I.append([0.5,top-5,z-400]); E.append([0.5,top+5,z-50])
    return dict(bounds=[[-12500,0,-800*n],[12500,400*n+830,0]],inside=I,empty=E)
task('h03-grandstand','rows','count',20,26,'A grandstand with "rows" rows of 50 seats. Row r (r = 0 for the front row) stands on a solid step that is 25000 mm wide along X (centred), 800 mm deep, reaching from Z = -800 * r back to Z = -800 * (r + 1), and solid from the ground Y = 0 up to Y = 400 * (r + 1). On each step there are 50 seats with centres 500 mm apart along X, symmetric about X = 0. Every seat has a pan 420 mm wide, 40 mm thick and 400 mm deep and a backrest 420 mm wide, 420 mm high and 40 mm thick. Relative to the top of its step and the front edge of its step, the pan occupies heights 410 to 450 mm and lies 150 to 550 mm behind the front edge; the backrest occupies heights 410 to 830 mm and lies 550 to 590 mm behind the front edge. Seats face +Z. The seats need no legs. The origin is on the ground at the middle of the front edge. The parameter "rows" (default 20, giving 1000 seats) changes the number of rows.',h03)

def h04(n):
    I=[[20*c(a),15,20*s(a)] for a in (5,130)]+[[195*c(a),15,195*s(a)] for a in (0,75,211)];E=[[0,15,0],[0,15,8]]
    for k in range(1,n+1):
        for j in range(6*k):
            a=60*j/k; E.append([40*k*c(a),15,40*k*s(a)])
            if j%k==0: I.append([(40*k+20)*c(a+7/k),15,(40*k+20)*s(a+7/k)])
    for k in range(n+1,5): I.append([40*k,15,0])
    return dict(bounds=[[-200,0,-200],[200,30,200]],inside=I,empty=E)
task('h04-tube-sheet','rings','count',3,4,'A round tube sheet: a disc of radius 200 mm and thickness 30 mm, lying flat with its bottom face on Y = 0 and its axis on the Y axis. Through holes of radius 10 mm, parallel to Y, are arranged as one central hole plus "rings" concentric rings. Ring k (k = 1 to rings) has 6 * k holes evenly spaced on a circle of radius 40 * k mm, and the first hole of every ring lies on the +X axis. With the default of 3 rings there are 37 holes in total. The parameter "rings" (default 3) changes the number of rings.',h04)

def h05(n):
    P=[[0,0,80],[0,n*180+900,-80],[80,0,0],[-80,0,0]];I=[[60,n*90,0],[0,n*180+880,0]];E=[[120,n*180+500,0]]
    for k in range(n):
        for x in (0,900):
            for z in (-130,130): X,Z=rot(x,z,22.5*k); P.append([X,(k+1)*180,Z])
        for x,z in ((870,0),(500,100),(500,-100)): X,Z=rot(x,z,22.5*k); I.append([X,(k+1)*180-20,Z])
        X,Z=rot(700,0,22.5*k); E+=[[X,(k+1)*180+10,Z],[X,(k+1)*180-60,Z]]
    return dict(bounds=box(P),inside=I,empty=E)
task('h05-spiral-stairs','steps','count',16,20,'A spiral staircase around the Y axis, standing on Y = 0. A solid round central column has radius 80 mm and runs from Y = 0 to Y = 180 * steps + 900. Each tread is a flat box 40 mm thick, 260 mm wide, reaching 900 mm out from the axis (from radius 0 to 900 along its own length). The first tread points along +X with its top at Y = 180. Every next tread has its top 180 mm higher and is turned a further 22.5 degrees counter-clockwise as seen from above (from +X towards -Z). The parameter "steps" (default 16) changes the number of treads.',h05)

def h06(n):
    L=n*1000;I=[[500,40,0],[L-300,1040,30],[500,5,35]];E=[[500,540,40],[500,200,0]]
    for k in range(n+1): I.append([k*1000+(20 if k<n else -20),300,20])
    for k in range(n):
        up=k%2==0
        for t in (0.25,0.75):
            y=40+1000*(t if up else 1-t); I+=[[k*1000+1000*t,y,0],[k*1000+1000*t,y,18]]; E.append([k*1000+1000*t,1080-y,0])
    return dict(bounds=[[-30,0,-40],[L+30,1080,40]],inside=I,empty=E)
task('h06-truss','panels','count',6,9,'A flat truss along X, centred on Z = 0, made of "panels" panels, each 1000 mm long. Bottom chord: a square bar 80 by 80 mm from X = 0 to X = 1000 * panels with its centre line at Y = 40. Top chord: the same bar with its centre line at Y = 1040. Verticals: square bars 60 by 60 mm at X = 0, 1000, 2000 and so on up to 1000 * panels (each centred on that X), running from the bottom chord centre line to the top chord centre line. Diagonals: one round bar of radius 25 mm in each panel. In panels 0, 2, 4, ... it runs from the bottom chord centre line at the left end of the panel to the top chord centre line at the right end; in panels 1, 3, 5, ... from the top chord centre line at the left end to the bottom chord centre line at the right end. The diagonals end exactly at those centre-line points. The parameter "panels" (default 6) changes the number of panels.',h06)

def h07(w):
    I=[[0,720,0],[w/2-5,705,345],[w/2-180-5,735,-250],[w/2-70,300,320],[-w/2+70,300,-320],[0,190,0],[w/2-45,182,295],[-w/2+45,198,-295]];E=[[w/2-150,720,-250],[w/2-150,705,-230],[0,690,0],[0,210,0],[0,170,0],[w/2-20,190,0],[300,400,0]]
    (I if w>=1500 else E).extend([[0,400,320],[0,600,-320]])
    return dict(bounds=[[-w/2,0,-350],[w/2,740,350]],inside=I,empty=E)
task('h07-edit-desk','width','length',1200,1600,'Change an existing model. The starting program is a desk; its complete source is in the file start/h07-edit-desk next to this task list. Keep everything that is not mentioned and make these four changes. (1) The top becomes 40 mm thick instead of 30 mm, but the total height stays 740 mm, so the legs become shorter and still touch the top. (2) Add a lower shelf 20 mm thick, from Y = 180 to Y = 200, reaching from X = -(width / 2 - 40) to +(width / 2 - 40) and from Z = -300 to +300. (3) When "width" is at least 1500 mm, add two more legs of the same section and height as the others, at X = 0 and at the same two Z positions as the existing legs; below 1500 mm they must not exist. (4) Drill a cable hole of radius 30 mm straight down through the top, centred at X = width / 2 - 150, Z = -250. The parameter "width" (default 1200 mm) still changes the width.',h07)

def h08(n):
    I=[];E=[]
    for k in range(n):
        x=(k-(n-1)/2)*2000
        I+=[[x+700,1000,0],[x-520,300,90],[x,2020,-90],[x+520*c(45),1500+520*c(45),0],[x-470,1950,0],[x,2900,0],[x+990,2900,-90]]
        E+=[[x,20,0],[x+480,700,0],[x-480,1450,0],[x,1980,0],[x+480*c(45),1500+480*c(45),0],[x-480*c(70),1500+480*s(70),90]]
    return dict(bounds=[[-1000*n,0,-100],[1000*n,3000,100]],inside=I,empty=E)
task('h08-arched-wall','openings','count',2,3,'A wall 200 mm thick (centred on Z = 0) and 3000 mm high, standing on Y = 0, made of "openings" bays side by side along X, each 2000 mm wide, so the wall is 2000 * openings wide and centred on X = 0. In the middle of every bay is an arched doorway that goes through the full thickness: 1000 mm wide with straight vertical sides from the floor up to Y = 1500, closed above by a half circle of radius 500 mm, so its highest point is at Y = 2000. The parameter "openings" (default 2) changes the number of bays.',h08)

def h09(n):
    I=[[80,10,0],[0,10,25]];E=[[0,10,0],[0,10,13]]
    for k in range(n):
        a=360*k/n; I+=[[108*c(a),10,108*s(a)]]; E.append([107*c(a+180/n),10,107*s(a+180/n)])
    for k in range(6): a=60*k; E+=[[60*c(a),10,60*s(a)],[72*c(a),5,72*s(a)]]; I.append([60*c(a+30),10,60*s(a+30)])
    return dict(bounds=[[-112,0,-112],[112,20,112]],inside=I,empty=E)
task('h09-gear','teeth','count',24,36,'A simple spur gear lying flat, axis on the Y axis, bottom face on Y = 0, 20 mm thick. The body is a disc of radius 100 mm with a central bore of radius 15 mm and six round lightening holes of radius 14 mm, evenly spaced on a circle of radius 60 mm, the first on the +X axis; all holes go right through. Around it are "teeth" evenly spaced straight teeth, the first centred on the +X axis. Each tooth is a block as thick as the gear, 8 mm wide, reaching radially from radius 95 mm to radius 112 mm. The parameter "teeth" (default 24) changes the number of teeth.',h09)

def h10(n):
    Z=(n-1)*600; L=math.hypot(3000,2000); u=(3000/L,-2000/L); v=(-u[1],u[0]); P=[[0,2100,-30],[0,2100,Z+30]]
    for m in (1,-1):
        for a in (0,L):
            for b in (-80,80): P.append([m*(u[0]*a+v[0]*b),2000+u[1]*a+v[1]*b,-30])
    P+=[[3000,-80,-30],[-3000,-80,Z+30]]
    I=[[20,1950,Z/2+150],[0,2080,-20]];E=[[1500,1000,300],[0,1000,0],[300,1950,300]]
    for k in (0,n//2,n-1):
        z=600*k
        for m in (1,-1):
            for t in (0.2,0.5,0.9):
                x,y=3000*t,2000-2000*t; I+=[[m*x,y,z],[m*(x+v[0]*70),y+v[1]*70,z+20],[m*(x-v[0]*70),y-v[1]*70,z-20]]
            E.append([m*(1500+v[0]*90),1000+v[1]*90,z])
        I.append([1000,60,z]);E.append([1000,90,z])
    return dict(bounds=box(P),inside=I,empty=E)
task('h10-roof-trusses','frames','count',7,11,'A gabled roof structure made of "frames" identical triangular frames standing 600 mm apart along Z, the first centred on Z = 0 and the others towards +Z. All frame timbers are 60 mm thick in Z (30 mm to each side of the frame plane) and 160 mm deep. Each frame has two rafters and a tie beam. A rafter is a straight box whose centre line runs from the eave point (3000, 0) to the ridge point (0, 2000) in X, Y, with square-cut ends exactly at those two points; the other rafter is its mirror image, from (-3000, 0) to (0, 2000). The tie beam is a horizontal box from X = -3000 to X = 3000 with its centre line on Y = 0. A ridge beam, 60 mm wide in X and 200 mm high, centred on X = 0 and Y = 2000, runs from Z = -30 to Z = 600 * (frames - 1) + 30. The parameter "frames" (default 7) changes the number of frames.',h10)
json.dump(dict(tolerance=json.load(open(os.path.join(H,'..','tasks.json')))['tolerance'],tasks=T),open(os.path.join(H,'tasks.json'),'w'),indent=1)
print(len(T),[sum(len(x['checks'][k][j]) for k in('default','changed') for j in('inside','empty')) for x in T])
