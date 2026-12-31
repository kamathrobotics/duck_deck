"""Generate offline assets for a module worker. Run after installing the pinned npm dependencies."""
import base64,json,os,subprocess,sys,xml.etree.ElementTree as ET
from pathlib import Path
from urllib.request import urlopen
npm=Path(os.environ.get('NODE_PATH','node_modules')).resolve()
# --worker-only keeps the assets already in physics.js and only rebuilds the worker code.
if '--worker-only' in sys.argv:
    assets=json.loads(Path('physics.js').read_text().split('\nconst physicsAssets=',1)[1].strip().removesuffix(';'))
else:
    rev='a0d6bdcb515a73dbcae72ef6b5d281f18cf5da7d'
    url='https://huggingface.co/spaces/pollen-robotics/microduck-simulator/resolve/'+rev+'/app/public/'
    def asset(name):
        if 'SIM_CACHE' in os.environ:
            return (Path(os.environ['SIM_CACHE'])/Path(name).name).read_bytes()
        return urlopen(url+name).read()
    def enc(data):return base64.b64encode(data).decode()
    root=ET.fromstring(asset('robot/mjlab/robot_allcollisions.xml'))
    for b in root.iter('body'):
        for g in b.findall('geom[@class="visual"]'):b.remove(g)
    used={g.get('mesh') for g in root.findall('.//geom[@mesh]')}
    meshes={}
    for a in root.findall('asset'):
        for m in a.findall('mesh'):
            f=m.get('file')
            if m.get('name',Path(f).stem) not in used:a.remove(m)
            else: meshes[f]=enc(asset('robot/mjlab/meshes/'+f))
    ET.SubElement(root,'option',timestep='0.005')
    ET.SubElement(root.find('worldbody'),'geom',name='floor',type='plane',size='0 0 0.05')
    assert [j.get('name') for j in root.findall('.//body/joint')]==[a.get('joint') for a in root.findall('actuator/position')]
    assets=dict(meshes=meshes,xml=ET.tostring(root,encoding='unicode'),
        mj=enc((npm/'@mujoco/mujoco/mujoco.wasm').read_bytes()),
        ort=enc((npm/'onnxruntime-web/dist/ort-wasm-simd-threaded.wasm').read_bytes()),
        # The robot's own walk policy (Apache-2.0), pinned to the commit of set v11.
        walk=enc((Path(os.environ['SIM_CACHE'])/'velstand.onnx').read_bytes() if 'SIM_CACHE' in os.environ else urlopen(
            'https://huggingface.co/pollen-robotics/microduck-policies/resolve/df9dd1a8dc0d266234776c71637a34a3da255644/velstand.onnx').read()),stand=enc(asset('policies/BEST_alpha_stand.onnx')))
    # The robot's pick-up detector, from the robot's repository (Apache-2.0).
    assets['pickup']=enc(subprocess.check_output(['git','-C','upstream/microduck','show','HEAD:duck-control/models/pickup_detector.onnx']))
    for name,file in dict(sit='BEST_alpha_sitstand',ground_pick='alpha_ground_pick',kick_left='ball_kick_left',kick_right='ball_kick_right',roulade='roulade').items():
        assets[name]=enc(asset('policies/'+file+'.onnx'))
worker=subprocess.check_output([npm/'.bin/esbuild','physics-worker.js','--bundle','--format=iife','--define:import.meta.url=self.location.href','--minify','--external:node:*','--external:module','--alias:onnxruntime-web/dist/ort.wasm.bundle.min.mjs='+str(npm/'onnxruntime-web/dist/ort.wasm.bundle.min.mjs')],text=True)
Path('physics.js').write_text('const workerCode='+json.dumps(worker)+';\nconst physicsAssets='+json.dumps(assets)+';\n')
