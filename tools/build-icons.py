# Builds web/icons-fluent.txt and web/icons-emoji.txt, the icon collections (deck-rs/src/iconpack.rs).
# Run it in a folder holding these npm packages, unpacked (the folder names below), only to update them:
#   @iconify-json/fluent 1.2.63            -> fluent-1.2.63/package
#   @iconify-json/fluent-emoji-flat 1.2.6  -> fluent-emoji-flat-1.2.6/package
#   cldr-annotations-full 49.1.0           -> cldr/package
#   python -I build-icons.py <output folder>
# Korean search words for the outline icons are in icon-words-ko.txt beside this file.
import json,re,sys,collections
sys.stdout.reconfigure(encoding='utf-8')
out=sys.argv[1]
ko={}
import os
for l in open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'icon-words-ko.txt'),encoding='utf-8'):
    p=l.rstrip('\n').split('\t')
    if len(p)==2 and p[1].strip() not in('','-'): ko[p[0].strip()]=[x.strip() for x in p[1].split(',') if x.strip()]
I=json.load(open('fluent-1.2.63/package/icons.json',encoding='utf-8'))['icons']
S=collections.defaultdict(lambda:collections.defaultdict(dict))
for n in I:
    m=re.match(r'(.+)-(\d+)-(regular|filled)$',n)
    if m: S[m[1]][m[3]][int(m[2])]=n
def pick(v):  # the 24 px drawing, else the nearest bigger, else the biggest
    if 24 in v: return 24
    big=[s for s in v if s>24]; return min(big) if big else max(v)
def path(n):
    b=I[n]['body']
    ps=re.findall(r'<path\b([^>]*)/>',b)
    if re.sub(r'<path\b[^>]*/>','',b).strip(): return None
    d=[]
    for a in ps:
        if re.sub(r'\s*(fill="currentColor"|d="[^"]*")','',a).strip(): return None
        d.append(re.search(r'\bd="([^"]*)"',a)[1])
    return ' '.join(d) if len(d)==1 or all(x[0] in 'Mm' for x in d) else None
skip=0; rows=[]
for name in sorted(S):
    if re.search(r'-(ltr|rtl)$',name) and name.endswith('rtl'): continue
    if re.match(r'xbox|surface-(hub|earbuds)|store-microsoft',name): continue  # products' marks
    cols=[]
    for st in('regular','filled'):
        v=S[name][st]
        if not v: cols+=['','']; continue
        s=pick(v); p=path(v[s])
        if p is None: skip+=1; cols+=['','']
        else: cols+=[str(I[v[s]].get('width',s)),p.replace(' m',' m')]
    if not cols[1] and not cols[3]: continue
    kw=[]
    for t in name.split('-'):
        for k in ko.get(t,[]):
            if k not in kw: kw.append(k)
    rows.append('\t'.join([name,','.join(kw)]+cols))
open(out+'/icons-fluent.txt','w',encoding='utf-8',newline='\n').write('\n'.join(rows)+'\n')
print('fluent',len(rows),'regular',sum(bool(r.split('\t')[3]) for r in rows),'filled',sum(bool(r.split('\t')[5]) for r in rows),'skipped',skip,'no korean',sum(not r.split('\t')[1] for r in rows))
E=json.load(open('fluent-emoji-flat-1.2.6/package/icons.json',encoding='utf-8'))['icons']
ch=json.load(open('fluent-emoji-flat-1.2.6/package/chars.json',encoding='utf-8'))
meta=json.load(open('fluent-emoji-flat-1.2.6/package/metadata.json',encoding='utf-8'))
cat={n:c for c,ns in meta.get('categories',{}).items() for n in ns}
print(list(meta.get('categories',{})))
order={n:i for i,n in enumerate(n for ns in meta.get('categories',{}).values() for n in ns)}
byname=collections.defaultdict(list)
for c,n in ch.items(): byname[n].append(c)
A={l:json.load(open(f'cldr/package/annotations/{l}/annotations.json',encoding='utf-8'))['annotations']['annotations'] for l in('ko','en')}
def ann(l,n):
    for c in byname.get(n,[]):
        s=''.join(chr(int(x,16)) for x in c.split('-'))
        for k in(s,s.replace('\ufe0f',''),s+'\ufe0f'):
            if k in A[l]: return A[l][k].get('tts',[])+A[l][k].get('default',[])
    return []
tone=re.compile(r'-(light|medium-light|medium|medium-dark|dark)$')
rows=[];noko=0
for n in sorted(E,key=lambda n:(order.get(n,9e9),n)):
    if tone.search(n): continue
    b=E[n]['body']
    if '\t' in b or '\n' in b: b=re.sub(r'\s+',' ',b)
    for i in re.findall(r'id="([^"]+)"',b): b=b.replace(f'id="{i}"',f'id="{n}-{i}"').replace(f'#{i})',f'#{n}-{i})').replace(f' href="#{i}"',f' xlink:href="#{n}-{i}"')  # Safari 9 knows only xlink:href
    k=[]
    for w in ann('ko',n)+ann('en',n):
        if w not in k: k.append(w.replace('\t',' '))
    noko+=not ann('ko',n)
    rows.append('\t'.join([n,','.join(k),str(E[n].get('width',32)),b]))
open(out+'/icons-emoji.txt','w',encoding='utf-8',newline='\n').write('\n'.join(rows)+'\n')
print('emoji',len(rows),'no korean',noko); print(rows[5][:200])
