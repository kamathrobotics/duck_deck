"""Bundle Pollen's MJCF visuals as indexed triangle buffers for offline use."""
import base64, json, struct, subprocess, xml.etree.ElementTree as ET
from math import cos, pi
from pathlib import Path
# The export from the final production CAD, read from git so that the checkout does not matter.
def source(path):
    return subprocess.check_output(['git','-C','upstream/microduck_rl','show','5cb94acc:src/mjlab_microduck/robot/microduck/'+path])
root=ET.fromstring(source('robot_walk.xml'))
def nums(s): return list(map(float,s.split()))
def pose(n):return [nums(n.get('pos','0 0 0')),nums(n.get('quat','1 0 0 0'))]
colors={m.get('name'):nums(m.get('rgba'))[:3] for m in root.findall('.//material')}
meshes={}
def pack(name,data=None):
    if name in meshes:return
    data=data or source('assets/'+name+'.stl')
    points={}
    indices=bytearray()
    for tri in struct.iter_unpack('<12x9f2x',data[84:]):
        for i in range(0,9,3):
            key=tuple(round(x*200000) for x in tri[i:i+3])
            indices.extend(struct.pack('<I',points.setdefault(key,len(points))))
    vertices=b''.join(struct.pack('<hhh',*p) for p in points)
    meshes[name]=[base64.b64encode(x).decode() for x in (vertices,indices)]
# The board on the right side of the neck motors. The CAD export leaves it out and Pollen publishes no
# mesh of it, so its outline is estimated from video of a real duck, with the 20 mm motor width as the
# scale. Millimetres, in the neck body's frame: x across the motors, y along the neck (pivots at 0 and
# -50), z out through the motors, whose face is at 26.
def stl(triangles):
    return bytes(80)+struct.pack('<I',len(triangles))+b''.join(
        struct.pack('<12x9f2x',*(c/1000 for p in t for c in p)) for t in triangles)
def slab(a,b,low,high,z0,z1):
    """A piece from x=a to x=b between the y edges low(x) and high(x), from z0 to z1, without its two ends."""
    quads=[]
    for z in (z0,z1):
        quads.append([(a,low(a),z),(b,low(b),z),(b,high(b),z),(a,high(a),z)][::1 if z==z1 else -1])
    for edge,turn in ((low,1),(high,-1)):
        quads.append([(a,edge(a),z0),(b,edge(b),z0),(b,edge(b),z1),(a,edge(a),z1)][::turn])
    return [t for q in quads for t in ([q[0],q[1],q[2]],[q[0],q[2],q[3]])]
def end_wall(x,y0,y1,z0,z1):
    q=[(x,y0,z0),(x,y1,z0),(x,y1,z1),(x,y0,z1)]
    return [[q[0],q[1],q[2]],[q[0],q[2],q[3]]]
def drilled(a,b,low,high,holes,z0,z1):
    """As slab, with a round 2.5 mm screw hole at each of holes."""
    r=1.25
    half=lambda x,hx:max(r*r-(x-hx)**2,0)**.5
    cuts={a,b,*(a+i/4 for i in range(int((b-a)*4)+1)),*(hx+r*cos(k*pi/12) for hx,_ in holes for k in range(13))}
    xs=sorted({round(x,4) for x in cuts if a<=x<=b})
    out=[]
    for p,q in zip(xs,xs[1:]):
        bottom=low
        for hx,hy in sorted(holes,key=lambda h:h[1]):
            if abs((p+q)/2-hx)<r:
                out+=slab(p,q,bottom,lambda x:hy-half(x,hx),z0,z1)
                bottom=lambda x,hx=hx,hy=hy:hy+half(x,hx)
        out+=slab(p,q,bottom,high,z0,z1)
    return out
def neck_board():
    # About 21 mm from the middle to each end, with a round bite for the pivot. The back edge (+x) has a
    # wide part for six pads and the front edge a small bump, both with angled corners.
    end=lambda x:min(20.5,25-max(56-x*x,0)**.5)
    board=[]
    def piece(a,b,up,down):
        board.extend(drilled(a,b,lambda x:-25-up(x),lambda x:-25+down(x),holes,26,27.2))
    holes=[(x,y) for x in (-8,8) for y in (-27.5,-22.5)]     # where the neck plate's holes are
    board+=drilled(-10,9,lambda x:-25-end(x),lambda x:-25+end(x),holes,26,27.2)
    corner=lambda x:max(0,10.5-x)*4/3
    for a,b in ((9,10.5),(10.5,13.4)):piece(a,b,lambda x:11+corner(x),lambda x:9+corner(x))
    slope=lambda x:(x+11)*3/4 if x>-11 else (x+11)*3/2
    for a,b in ((-11.5,-11),(-11,-10)):piece(a,b,lambda x:4.5+slope(x),lambda x:5.5+slope(x))
    board+=end_wall(13.4,-36,-16,26,27.2)+end_wall(-11.5,-28.75,-20.25,26,27.2)
    board+=end_wall(9,-45.5,-38,26,27.2)+end_wall(9,-14,-4.5,26,27.2)
    board+=end_wall(-10,-45.5,-30.25,26,27.2)+end_wall(-10,-18.75,-4.5,26,27.2)
    return board
def neck_board_metal():
    metal=[]
    def block(x,y,half,top):
        a,b=x-half,x+half
        metal.extend(slab(a,b,lambda _:y-half,lambda _:y+half,27.2,top)+end_wall(a,y-half,y+half,27.2,top)+end_wall(b,y-half,y+half,27.2,top))
    # Pads, by column: x, then the distances from the middle, towards the body positive.
    for x,column in ((-8.6,(-18.5,-16,-13.5,13.5,16,18.5)),(7.6,(-18.5,-16,-13.5,13.5,16,18.5)),
                     (11.9,(-8,-5.5,-3,3,5.5,8))):
        for d in column:block(x,-25+d,.75,27.4)
    return metal
# The boards in the two thighs, on the motor faces that the rigidity plate leaves free (z=28). No video
# shows them, because the thigh shell covers them: the four screw holes are where the plate's are, and
# the outline is a guess that joins them. Millimetres in the left thigh's frame; the right one mirrors it.
def knee_board():
    top=lambda x:10-max(x-27,0)*6/19
    holes=[(22.4,8),(22.4,-8),(27.8,.4),(43.8,.4)]
    board=[]
    for a,b,low in ((9,26,-10),(26,27,-14),(27,45.3,-14)):board+=drilled(a,b,lambda _,low=low:low,top,holes,28,29.2)
    return board+end_wall(9,-10,10,28,29.2)+end_wall(26,-14,-10,28,29.2)+end_wall(45.3,-14,top(45.3),28,29.2)
def mirrored(triangles):return [[(x,-y,z) for x,y,z in reversed(t)] for t in triangles]
def add(parts,name,mesh):
    pack(name,stl(mesh))
    parts.append([name,[[0,0,0],[1,0,0,0]],[.5,.5,.5]])
def body(n):
    parts=[]
    for g in n.findall('geom[@class="visual"]'):
        name=g.get('mesh')
        pack(name)
        parts.append([name,pose(g),colors[g.get('material')]])
    shown={g.get('mesh') for g in n.findall('geom[@class="visual"]')}
    if 'neck' in shown:
        data=stl(neck_board()+neck_board_metal())
        Path('neck_link_pcb.stl').write_bytes(data)
        pack('neck_link_pcb',data);parts.append(['neck_link_pcb',[[0,0,0],[1,0,0,0]],[.5,.5,.5]])
    for side,flip in (('left',list),('right',mirrored)):
        if 'upper_leg_rigidity_plate_'+side in shown:
            add(parts,'knee_link_pcb_'+side,flip(knee_board()))
    j=n.find('joint')
    return dict(name=n.get('name'),pose=pose(n),joint=j.get('name') if j is not None else None,
        sites={s.get('name'):pose(s) for s in n.findall('site')},parts=parts,children=list(map(body,n.findall('body'))))
tree=body(root.find('worldbody/body'))
Path('model.js').write_text('const duckModel='+json.dumps([tree,meshes],separators=(',',':')))
print(len(meshes),'meshes')

# The daemon's alpha model includes the mouth hinge and both IMU mounts.
alpha=ET.parse('upstream/microduck/kinematics/assets/alpha/robot_walk.xml')
def frame_tree(n):
    j=n.find('joint')
    if j is not None:
        assert nums(j.get('axis'))==[0,0,1] and nums(j.get('pos','0 0 0'))==[0,0,0]
    return dict(name=n.get('name'),pose=pose(n),joint=j.get('name') if j is not None else None,
        sites={s.get('name'):pose(s) for s in n.findall('site') if s.get('name') in ('imu','imu_head')},
        children=list(map(frame_tree,n.findall('body'))))
with open('model.js','a') as out:
    out.write(';\nconst frameModel='+json.dumps(frame_tree(alpha.find('worldbody/body'))))
