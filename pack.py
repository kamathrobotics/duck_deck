"""Bundle Pollen's MJCF visuals as indexed triangle buffers for offline use."""
import base64, json, struct, subprocess, xml.etree.ElementTree as ET
from pathlib import Path
# The export from the final production CAD, read from git so that the checkout does not matter.
def source(path):
    return subprocess.check_output(['git','-C','upstream/microduck_rl','show','5cb94acc:src/mjlab_microduck/robot/microduck/'+path])
root=ET.fromstring(source('robot_walk.xml'))
def nums(s): return list(map(float,s.split()))
def pose(n):return [nums(n.get('pos','0 0 0')),nums(n.get('quat','1 0 0 0'))]
colors={m.get('name'):nums(m.get('rgba'))[:3] for m in root.findall('.//material')}
meshes={}
def pack(name):
    if name in meshes:return
    data=source('assets/'+name+'.stl')
    points={}
    indices=bytearray()
    for tri in struct.iter_unpack('<12x9f2x',data[84:]):
        for i in range(0,9,3):
            key=tuple(round(x*200000) for x in tri[i:i+3])
            indices.extend(struct.pack('<I',points.setdefault(key,len(points))))
    vertices=b''.join(struct.pack('<hhh',*p) for p in points)
    meshes[name]=[base64.b64encode(x).decode() for x in (vertices,indices)]
def body(n):
    parts=[]
    for g in n.findall('geom[@class="visual"]'):
        name=g.get('mesh')
        pack(name)
        parts.append([name,pose(g),colors[g.get('material')]])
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
