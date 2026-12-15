# Cartes des lumières (lanternes, fenêtres, torches) pour le scintillement du moteur de décor.
# Fond noir (invisible en mode ADD), petites taches lumineuses floutées.
import sys, os, cv2, numpy as np
src, dst = sys.argv[1:3]; os.makedirs(dst, exist_ok=True)
for f in sorted(os.listdir(src)):
    if not f.endswith('.webp'): continue
    img = cv2.imread(os.path.join(src,f)); h,w = img.shape[:2]
    q = cv2.resize(img,(w//2,h//2),interpolation=cv2.INTER_AREA)
    g = cv2.cvtColor(q,cv2.COLOR_BGR2GRAY)
    th = cv2.morphologyEx(g, cv2.MORPH_TOPHAT, cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(15,15)))
    b,gg,r = [c.astype(np.int16) for c in cv2.split(q)]
    chaud = (r - b > 45) & (r > 170)                # lumière de flamme : orangée, pas le ciel ni la lune
    m = ((th > 50) & (g > 160) & chaud).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((2,2),np.uint8))
    if m.mean() < 0.0004: continue           # décor sans lumières notables : pas de carte
    lum = cv2.bitwise_and(q,q,mask=m*255)
    lum = cv2.addWeighted(cv2.GaussianBlur(lum,(0,0),3),0.7,cv2.GaussianBlur(lum,(0,0),9),0.6,0)
    lum = cv2.resize(lum,(w//4,h//4),interpolation=cv2.INTER_AREA)
    cv2.imwrite(os.path.join(dst,f), lum, [cv2.IMWRITE_WEBP_QUALITY, 70])
