import sys, subprocess, numpy as np
def load(p):
    raw = subprocess.run(['ffmpeg','-v','error','-i',p,'-ac','1','-ar','22050','-f','f32le','-'],capture_output=True).stdout
    return np.frombuffer(raw, np.float32)
for p in sys.argv[1:]:
    x = load(p); sr=22050; hop=int(sr*0.03); w=1024
    fr=[x[i:i+w]*np.hanning(w) for i in range(0,len(x)-w,hop)]
    if not fr: print(p,'short'); continue
    S=np.abs(np.fft.rfft(fr,axis=1)); f=np.fft.rfftfreq(w,1/sr)
    rms=20*np.log10(np.sqrt((np.array(fr)**2).mean(1))+1e-9)
    loud=rms>rms.max()-25
    pk=f[S.argmax(1)]; cen=(S*f).sum(1)/(S.sum(1)+1e-9)
    on=np.sum(np.diff(rms)>6)
    idx=np.where(loud)[0]
    seq=' '.join(f'{int(pk[i])}' for i in idx[::max(1,len(idx)//8)])
    print(p.split('/')[-1], f'loud {len(idx)*0.03:.2f}s onsets {on} centroid {int(cen[idx[0]])}->{int(cen[idx[-1]])} peakHz: {seq}')
