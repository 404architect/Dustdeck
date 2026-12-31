# Builds web/icons-tabler.txt and web/icons-duotone.txt, two more icon collections (deck-rs/src/iconpack.rs).
# Run it in a folder holding these npm packages, unpacked (the folder names below), only to update them:
#   @tabler/icons 3.65.0          -> tabler/package
#   @phosphor-icons/core 2.1.1    -> phosphor/package
#   python -I build-icons-more.py <output folder>
# Company and product marks are left out. Korean search words come from icon-words-ko.txt beside this file.
import glob,json,os,re,sys
sys.stdout.reconfigure(encoding='utf-8')
out=sys.argv[1]
ko={}
for l in open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'icon-words-ko.txt'),encoding='utf-8'):
    p=l.rstrip('\n').split('\t')
    if len(p)==2 and p[1].strip() not in('','-'): ko[p[0].strip()]=[x.strip() for x in p[1].split(',') if x.strip()]
def words(name,tags):
    w=[]
    for t in name.split('-'):
        for k in ko.get(t,[]):
            if k not in w: w.append(k)
    n=len(w)
    for t in tags:
        t=re.sub(r'[\t\n,*]+',' ',str(t)).strip().lower()
        if len(t)>1 and t not in w and t not in name.replace('-',' '): w.append(t)
    return ','.join(w),n
def brand(name): return re.match(r'(brand|xbox|playstation)-',name) or '-logo' in name or re.search(r'lego|michelin|airpod|nintendo|pacman|pokeball|olympic',name)
base=lambda f,cut:os.path.basename(f)[:-cut]
# one path out of a drawing whose parts are all alike; None when a part is filled, tinted or not a path
def path(f):
    s=open(f,encoding='utf-8').read().split('>',1)[1]
    s=re.sub(r'<path stroke="none" d="M0 0h24v24H0z" fill="none" ?/>','',s)
    d=re.findall(r'<path d="([^"]+)" ?/>',s)
    if re.sub(r'<path d="[^"]+" ?/>','',s).replace('</svg>','').strip() or not d or not all(x[0]=='M' for x in d): return None
    return ''.join(d)
T='tabler/package/icons/'
info=json.load(open('tabler/package/icons.json',encoding='utf-8'))
line={base(f,4):path(f) for f in glob.glob(T+'outline/*.svg')}
fill={base(f,4):path(f) for f in glob.glob(T+'filled/*.svg')}
rows=[];noko=0;skip=0
for n in sorted(set(line)|set(fill)):
    if brand(n): continue
    a,b=line.get(n),fill.get(n)
    skip+=(n in line and not a)+(n in fill and not b)
    if not a and not b: continue
    w,k=words(n,info.get(n,{}).get('tags',[])); noko+=not k
    rows.append('\t'.join([n,w,'24' if a else '',a or '','24' if b else '',b or '']))
open(out+'/icons-tabler.txt','w',encoding='utf-8',newline='\n').write('\n'.join(rows)+'\n')
print('tabler',len(rows),'line',sum(bool(r.split('\t')[3]) for r in rows),'filled',sum(bool(r.split('\t')[5]) for r in rows),'skipped',skip,'no korean',noko)
js=open('phosphor/package/dist/index.mjs',encoding='utf-8').read()
tags={m[1]:re.findall(r'"([^"]+)"',m[2]) for m in re.finditer(r'name: "([^"]+)".*?tags: \[(.*?)\]',js,re.S)}
rows=[];noko=0
for f in sorted(glob.glob('phosphor/package/assets/duotone/*.svg')):
    n=base(f,12)
    if brand(n): continue
    s=open(f,encoding='utf-8').read()
    m=re.search(r'viewBox="0 0 256 256" fill="currentColor"><path d="([^"]+)" opacity="0.2"/><path d="([^"]+)"/></svg>',s)
    if not m: print('left out',n); continue
    w,k=words(n,tags.get(n,[])); noko+=not k
    rows.append('\t'.join([n,w,'256',m[1],m[2]]))
open(out+'/icons-duotone.txt','w',encoding='utf-8',newline='\n').write('\n'.join(rows)+'\n')
print('duotone',len(rows),'tagged',len(tags),'no korean',noko)
