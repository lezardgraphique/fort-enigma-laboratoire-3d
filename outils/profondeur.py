# Cartes de profondeur des décors (Depth Anything V2 small, ONNX) pour l'effet 2,5D.
# Blanc = proche, noir = lointain. Sortie : petites images en niveaux de gris.
import sys, os, cv2, numpy as np, onnxruntime as ort
modele, src, dst = sys.argv[1:4]
os.makedirs(dst, exist_ok=True)
s = ort.InferenceSession(modele, providers=["CPUExecutionProvider"])
nom = s.get_inputs()[0].name
moy = np.array([0.485,0.456,0.406],np.float32); ec = np.array([0.229,0.224,0.225],np.float32)
for f in sorted(os.listdir(src)):
    if not f.endswith('.webp'): continue
    img = cv2.imread(os.path.join(src,f)); h,w = img.shape[:2]
    x = cv2.resize(cv2.cvtColor(img,cv2.COLOR_BGR2RGB),(518,518),interpolation=cv2.INTER_AREA).astype(np.float32)/255
    x = ((x-moy)/ec).transpose(2,0,1)[None]
    d = s.run(None,{nom:x})[0][0]
    lo,hi = np.percentile(d,1),np.percentile(d,99.5)
    d = np.clip((d-lo)/(hi-lo+1e-6),0,1)
    W = 768 if w>=h else int(768*w/h); H = int(W*h/w)
    d = cv2.resize(d,(W,H),interpolation=cv2.INTER_CUBIC)
    # guidage par l'image : contours nets là où l'image en a, puis lissage
    g = cv2.cvtColor(cv2.resize(img,(W,H),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2GRAY)
    d8 = (d*255).astype(np.uint8)
    d8 = cv2.bilateralFilter(d8,9,40,7)
    d8 = cv2.GaussianBlur(d8,(0,0),2.2)
    cv2.imwrite(os.path.join(dst,f), d8, [cv2.IMWRITE_WEBP_QUALITY, 82])
    print(f, os.path.getsize(os.path.join(dst,f))//1024,'Ko', flush=True)
