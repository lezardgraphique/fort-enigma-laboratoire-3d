# Étalonnage "fantasy semi-réaliste" précalculé : tout est cuit dans l'image,
# rien n'est calculé par la carte graphique du joueur.
import sys, os, cv2, numpy as np
src, dst = sys.argv[1], sys.argv[2]
os.makedirs(dst, exist_ok=True)
NUIT = ('nuit','nocturne','crypte','pirate','manoir','neon')
def lut_s(force):
    x = np.arange(256)/255.0
    y = x + force*(x - x**2)*(2*x - 1)*-1  # courbe en S douce
    y = 0.5 + (x-0.5)*(1+force) ; y = np.clip(y,0,1)
    # S filmique : contraste au milieu, pieds et épaules adoucis
    s = 1/(1+np.exp(-(x-0.5)*(4+6*force))); s=(s-s.min())/(s.max()-s.min())
    return np.clip(255*(0.55*s+0.45*x),0,255).astype(np.uint8)
for f in sorted(os.listdir(src)):
    if not f.endswith('.webp'): continue
    img = cv2.imread(os.path.join(src,f), cv2.IMREAD_COLOR)
    h, w = img.shape[:2]; nuit = any(k in f for k in NUIT)
    # 1) Micro-contraste (matière de la pierre, du bois, des tissus)
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB); L,A,B = cv2.split(lab)
    L = cv2.createCLAHE(clipLimit=1.4, tileGridSize=(8,8)).apply(L)
    L = cv2.LUT(L, lut_s(0.35))
    img = cv2.cvtColor(cv2.merge([L,A,B]), cv2.COLOR_LAB2BGR)
    # 2) Netteté de détail (rayon court) + clarté (rayon large)
    fin = cv2.GaussianBlur(img,(0,0),1.1); img = cv2.addWeighted(img,1.25,fin,-0.25,0)
    lg = cv2.resize(img,(w//4,h//4),interpolation=cv2.INTER_AREA)
    lg = cv2.resize(cv2.GaussianBlur(lg,(0,0),6),(w,h),interpolation=cv2.INTER_LINEAR)
    img = cv2.addWeighted(img,1.12,lg,-0.12,0)
    # 3) Virage partiel : ombres froides, lumières chaudes (rendu cinéma)
    g = cv2.cvtColor(img,cv2.COLOR_BGR2GRAY).astype(np.float32)/255
    om = (1-g)**2; lu = g**2
    f32 = img.astype(np.float32)
    f32 += om[...,None]*np.array([9,3,-3],np.float32)      # B,G,R : ombres bleutées
    f32 += lu[...,None]*np.array([-7,2,9],np.float32)     # lumières dorées
    img = np.clip(f32,0,255).astype(np.uint8)
    # 4) Halo des lumières (lanternes, fenêtres, lune) calculé au quart
    q = cv2.resize(img,(w//4,h//4),interpolation=cv2.INTER_AREA)
    gq = cv2.cvtColor(q,cv2.COLOR_BGR2GRAY)
    # seules les petites sources (lanternes, fenêtres) brillent : le ciel clair
    # et les grandes zones lumineuses sont exclues par un chapeau haut-de-forme
    th = cv2.morphologyEx(gq, cv2.MORPH_TOPHAT, cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(15,15)))
    m = ((th > (38 if nuit else 55)) & (gq > (120 if nuit else 170))).astype(np.uint8)*255
    lum = cv2.bitwise_and(q,q,mask=m)
    halo = cv2.GaussianBlur(lum,(0,0),5) ; halo2 = cv2.GaussianBlur(lum,(0,0),16)
    halo = cv2.addWeighted(halo,0.55,halo2,0.45,0)
    halo = cv2.resize(halo,(w,h),interpolation=cv2.INTER_LINEAR)
    halo = cv2.multiply(halo, np.full_like(halo,(205,225,255)), scale=1/255)  # teinte chaude
    img = cv2.add(img, cv2.convertScaleAbs(halo, alpha=1.1 if nuit else 0.6))
    # 5) Vignettage doux et ciel qui s'assombrit vers les bords
    yy,xx = np.mgrid[0:h,0:w].astype(np.float32)
    d = np.sqrt(((xx-w/2)/(w*0.62))**2+((yy-h*0.45)/(h*0.66))**2)
    v = np.clip(1-0.32*np.clip(d-0.55,0,1)**1.5*2.2,0.6,1)
    img = (img.astype(np.float32)*v[...,None]).astype(np.uint8)
    cv2.imwrite(os.path.join(dst,f), img, [cv2.IMWRITE_WEBP_QUALITY, 72])
    print(f, os.path.getsize(os.path.join(src,f))//1024, '->', os.path.getsize(os.path.join(dst,f))//1024, 'Ko')
