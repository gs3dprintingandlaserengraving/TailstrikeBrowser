(()=>{
const $=s=>document.querySelector(s),R=document.documentElement;
const EXT=!!((window.chrome&&chrome.runtime&&chrome.runtime.id)||(window.gxWebOS&&window.gxWebOS.isElectron));
const sendFrames=()=>{const on=CFG.frames!==false;if(window.gxWebOS&&typeof window.gxWebOS.setFrames==="function"){window.gxWebOS.setFrames(on);return}if(window.chrome&&chrome.runtime&&chrome.runtime.id)try{Promise.resolve(chrome.runtime.sendMessage({frames:on})).catch(()=>{})}catch(x){}};
const ld=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))||d}catch(e){return d}};
const sv=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch(e){return false}};
const mkFS=()=>({Documents:{"welcome.txt":"Welcome to WebOS.\nEdit this in Notes, browse files in Files, or open the Terminal and type help."},Pictures:{},Downloads:{}});
let FS=ld("os.fs",null)||mkFS();
let CFG=Object.assign({theme:"auto",wp:0,acc:"#00d4c8"},ld("os.cfg",{}));
const WP=["radial-gradient(60% 55% at 10% 90%,rgba(0,181,168,.36),transparent 70%),radial-gradient(55% 60% at 92% 8%,rgba(0,71,171,.55),transparent 70%),linear-gradient(115deg,transparent 42%,rgba(0,170,180,.07) 50%,transparent 58%),linear-gradient(135deg,#02060b,#040a14 55%,#01040a)","radial-gradient(70% 60% at 50% 0%,rgba(37,99,235,.48),transparent 70%),radial-gradient(55% 50% at 85% 95%,rgba(29,78,216,.34),transparent 70%),linear-gradient(180deg,#030712,#050b1a 60%,#02040a)","radial-gradient(90% 45% at 50% 100%,rgba(0,245,212,.30),transparent 65%),linear-gradient(180deg,#02050a 0%,#04121b 65%,#06262a 100%)","linear-gradient(135deg,#02060d 0%,#06262f 32%,#050a18 58%,#0d2b6b 100%)","radial-gradient(50% 50% at 18% 22%,rgba(0,181,168,.24),transparent 72%),radial-gradient(50% 50% at 80% 75%,rgba(37,99,235,.28),transparent 72%),linear-gradient(160deg,#020409,#060c18 50%,#03060c)","repeating-linear-gradient(0deg,rgba(0,212,200,.045) 0 1px,transparent 1px 32px),repeating-linear-gradient(90deg,rgba(37,99,235,.055) 0 1px,transparent 1px 32px),linear-gradient(145deg,#03060c,#061121 55%,#02050a)"];
const ACC=["#00f5d4","#00b5a8","#14b8a6","#2563eb","#3b82f6","#1d4ed8"];
const saveFS=()=>sv("os.fs",FS),saveCfg=()=>sv("os.cfg",CFG);
const LV=[["net","Constellation"],["stars","Starfield"],["grid","Synthwave"],["rain","Matrix"],["aurora","Aurora"],["tunnel","Tunnel"],["hex","Hex pulse"],["lava","Liquid glow"],["fly","Fireflies"],["waves","Signal waves"],["radar","Radar rings"],["off","Still"]];
const LB=g=>LV.filter(x=>!!x[2]===g).map(([k,n])=>`<button data-l="${k}" class="${(CFG.live||"net")===k?"sel":""}">${n}</button>`).join(" ");
let syncLive=()=>{};
function applyCfg(){
 if(CFG.live&&!LV.some(x=>x[0]===CFG.live))CFG.live="net";
 if(CFG.theme==="auto")delete R.dataset.theme;else R.dataset.theme=CFG.theme;
 R.style.setProperty("--wp",WP[CFG.wp]||WP[0]);R.classList.toggle("aur",!CFG.wp);syncLive();
 R.style.setProperty("--acc",CFG.acc);
}
/* virtual file system: folders are objects, files are strings */
const isD=n=>!!n&&typeof n==="object";
const split=p=>p.split("/").filter(Boolean);
const node=p=>{let n=FS;for(const s of split(p)){if(!isD(n)||!Object.hasOwn(n,s))return;n=n[s]}return n};
const par=p=>{const a=split(p),nm=a.pop();return[node(a.join("/")),nm]};
const BAD_KEYS=new Set(["__proto__","constructor","prototype"]);
const isSafeKey=k=>!!k&&!BAD_KEYS.has(k)&&!k.includes("/")&&!k.includes("\\");
const AUDIO_EXT=/\.(mp3|wav|ogg|m4a|flac|aac)$/i;
const VIDEO_EXT=/\.(mp4|webm|mov)$/i;
const IMG_EXT=/\.(png|jpe?g|gif|webp|svg|bmp)$/i;
const IDB_PREFIX="__IDB__:";
const isIdb=v=>typeof v==="string"&&v.startsWith(IDB_PREFIX);
const parseIdb=v=>{if(!isIdb(v))return null;const rest=v.slice(IDB_PREFIX.length),ix=rest.indexOf(":");return ix<0?{id:rest,mime:"application/octet-stream"}:{id:rest.slice(0,ix),mime:rest.slice(ix+1)||"application/octet-stream"}};
const isAudioFile=(name,val)=>{if(isIdb(val))return parseIdb(val).mime.startsWith("audio/")||AUDIO_EXT.test(name);if(typeof val==="string"&&val.startsWith("data:audio/"))return true;return AUDIO_EXT.test(name)};
const isVideoFile=(name,val)=>{if(isIdb(val))return parseIdb(val).mime.startsWith("video/")||VIDEO_EXT.test(name);if(typeof val==="string"&&val.startsWith("data:video/"))return true;return VIDEO_EXT.test(name)};
const isImgFile=(name,val)=>{if(isIdb(val))return parseIdb(val).mime.startsWith("image/")||IMG_EXT.test(name);if(typeof val==="string"&&val.startsWith("data:image/"))return true;return IMG_EXT.test(name)};
const guessMime=(name,t)=>{if(t)return t;if(AUDIO_EXT.test(name))return"audio/"+(name.split(".").pop().toLowerCase().replace("mp3","mpeg").replace("m4a","mp4"));if(VIDEO_EXT.test(name))return"video/"+(name.split(".").pop().toLowerCase().replace("mov","quicktime"));if(IMG_EXT.test(name))return"image/"+(name.split(".").pop().toLowerCase().replace("jpg","jpeg"));return"application/octet-stream"};
const fileIcon=(name,val)=>isD(val)?"📁 ":isAudioFile(name,val)?"🎵 ":isVideoFile(name,val)?"🎬 ":isImgFile(name,val)?"🖼️ ":"📄 ";
let _idbP=null;
const openIDB=()=>{if(_idbP)return _idbP;_idbP=new Promise((res,rej)=>{try{const r=indexedDB.open("webos-files-db",1);r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains("blobs"))db.createObjectStore("blobs")};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}catch(e){rej(e)}});return _idbP};
const idbPut=(id,blob)=>openIDB().then(db=>new Promise((res,rej)=>{const tx=db.transaction("blobs","readwrite");tx.objectStore("blobs").put(blob,id);tx.oncomplete=()=>res(true);tx.onerror=()=>rej(tx.error)}));
const idbGet=id=>openIDB().then(db=>new Promise((res,rej)=>{const tx=db.transaction("blobs","readonly"),rq=tx.objectStore("blobs").get(id);rq.onsuccess=()=>res(rq.result||null);rq.onerror=()=>rej(rq.error)}));
const idbDel=id=>openIDB().then(db=>new Promise(res=>{const tx=db.transaction("blobs","readwrite");tx.objectStore("blobs").delete(id);tx.oncomplete=()=>res(true);tx.onerror=()=>res(false)})).catch(()=>false);
const idbClear=()=>openIDB().then(db=>new Promise(res=>{const tx=db.transaction("blobs","readwrite");tx.objectStore("blobs").clear();tx.oncomplete=()=>res(true);tx.onerror=()=>res(false)})).catch(()=>false);
const purgeIdbNode=n=>{if(isIdb(n)){idbDel(parseIdb(n).id);return}if(isD(n))Object.keys(n).forEach(k=>purgeIdbNode(n[k]))};
const collectMediaFiles=()=>{const out=[];const walk=(n,p)=>{Object.keys(n).forEach(k=>{const v=n[k],fp=p?p+"/"+k:k;if(isD(v))walk(v,fp);else if(isAudioFile(k,v)||isVideoFile(k,v)){const isV=isVideoFile(k,v);const mime=isIdb(v)?parseIdb(v).mime:guessMime(k,typeof v==="string"&&v.startsWith("data:")?v.slice(5,v.indexOf(";")):"");out.push({path:fp,name:k,mimeType:mime,isVideo:isV})}})};walk(FS,"");return out};
const broadcastMediaIndex=()=>{if(window.gxWebOS&&typeof window.gxWebOS.syncMediaIndex==="function"){window.gxWebOS.syncMediaIndex(collectMediaFiles())}};
const resolveMediaPayload=async(path)=>{const v=node(path);if(typeof v!=="string")return null;const name=split(path).pop()||"media";if(isIdb(v)){const info=parseIdb(v),blob=await idbGet(info.id);if(!blob)return null;const buf=await blob.arrayBuffer();const mime=info.mime||blob.type||guessMime(name,"");return{name,mimeType:mime,isVideo:mime.startsWith("video/")||VIDEO_EXT.test(name),buffer:buf}}if(v.startsWith("data:")){const mime=v.slice(5,v.indexOf(";"))||guessMime(name,"");return{name,mimeType:mime,isVideo:mime.startsWith("video/")||VIDEO_EXT.test(name),dataUrl:v}}return null};
const openMediaFile=async(path,opts={})=>{const p=await resolveMediaPayload(path);if(!p){toast("Media file could not be loaded");return}p.path=path;p.enqueue=Boolean(opts.enqueue);p.autoplay=opts.autoplay!==false;if(window.gxWebOS&&typeof window.gxWebOS.openInMediaPlayer==="function"){window.gxWebOS.openInMediaPlayer(p);if(!opts.enqueue)toast("Playing in Media Player");return}openApp("player",path)};

/* window manager */
const wins={};let z=10,uid=0,topId=null;
function refresh(){for(const k in wins){const on=k===topId&&!wins[k].el.classList.contains("min");wins[k].btn.classList.toggle("on",on);wins[k].el.classList.toggle("act",on)}}
function focusW(id){const w=wins[id];if(!w)return;w.el.classList.remove("min");w.el.style.zIndex=++z;topId=id;refresh()}
function closeW(id){const w=wins[id];if(!w)return;w.el.classList.add("closing");setTimeout(()=>w.el.remove(),140);snd(300,.08,"triangle");w.btn.remove();delete wins[id];if(topId===id)topId=null;refresh()}
function minW(id){const w=wins[id],el=w.el,b=w.btn.getBoundingClientRect(),r=el.getBoundingClientRect();snd(440,.05,"triangle");
 el.style.transition="transform .26s cubic-bezier(.5,0,.8,.4),opacity .26s";el.style.transformOrigin="0 0";el.style.pointerEvents="none";
 el.style.transform="translate("+(b.left+b.width/2-r.left)+"px,"+(b.top-r.top)+"px) scale(.05)";el.style.opacity="0";
 setTimeout(()=>{el.classList.add("min");el.style.transition=el.style.transform=el.style.opacity=el.style.transformOrigin=el.style.pointerEvents=""},270);
 if(topId===id)topId=null;refresh()}
function openApp(k,arg){
 const a=apps[k];if(!a)return;if(a.url){openOut(a);return}
 const id=a.multi?k+(++uid):k;
 if(wins[id]){focusW(id);return}
 const dk=$("#desk"),n=Object.keys(wins).length%6,el=document.createElement("div");
 el.className="win";
 el.style.cssText=`width:${Math.min(a.w,dk.clientWidth-10)}px;height:${Math.min(a.h,dk.clientHeight-10)}px;left:${30+n*28}px;top:${24+n*28}px`;
 el.innerHTML=`<div class="tb"><span>${a.i} <b>${a.t}</b></span><span class="ctl"><button data-a="min" aria-label="Minimize">–</button><button data-a="max" aria-label="Maximize">▢</button><button data-a="x" aria-label="Close">✕</button></span></div><div class="body"></div>`;
 dk.append(el);
 const btn=document.createElement("button");btn.className="tk";btn.textContent=a.i;btn.title=a.t;btn.setAttribute("aria-label",a.t);$("#tasks").append(btn);
 wins[id]={el,btn};snd(660,.07,"triangle");
 a.mk(el.querySelector(".body"),arg);
 el.addEventListener("pointerdown",()=>focusW(id),true);
 el.querySelector(".ctl").onclick=e=>{const t=e.target.dataset.a;if(t==="x")closeW(id);else if(t==="min")minW(id);else if(t==="max")el.classList.toggle("max")};
 btn.onclick=()=>{if(topId===id&&!el.classList.contains("min"))minW(id);else focusW(id)};
 const tb=el.querySelector(".tb");let d=null,mv=false;
 tb.onpointerdown=e=>{if(e.target.closest("button")||el.classList.contains("max"))return;d=[e.clientX-el.offsetLeft,e.clientY-el.offsetTop];mv=false;tb.setPointerCapture(e.pointerId)};
 tb.onlostpointercapture=()=>{d=null};
 tb.onpointermove=e=>{if(d){mv=true;el.style.left=Math.min($("#desk").clientWidth-60,Math.max(0,e.clientX-d[0]))+"px";el.style.top=Math.min($("#desk").clientHeight-36,Math.max(0,e.clientY-d[1]))+"px";snapPrev(e)}};
 tb.onpointerup=e=>{if(!d)return;const was=mv;d=null;mv=false;snapPrev();if(!was)return;const k=$("#desk").getBoundingClientRect(),x=e.clientX-k.left,y=e.clientY-k.top;if(y<8)el.classList.add("max");else if(x<8||x>k.width-8)Object.assign(el.style,{left:(x<8?0:k.width/2)+"px",top:"0px",width:k.width/2+"px",height:k.height+"px"})};
 tb.ondblclick=e=>{if(!e.target.closest("button"))el.classList.toggle("max")};
 focusW(id);
}

/* Browser: pages that forbid framing cannot render inside any web page */
const LINKS=[["Wikipedia","https://en.wikipedia.org"],["MDN Web Docs","https://developer.mozilla.org"],["OpenStreetMap","https://www.openstreetmap.org"],["Internet Archive","https://archive.org"],["Example Domain","https://example.com"]];
function browser(b,arg){
 b.style.cssText="display:flex;flex-direction:column;overflow:hidden";
 b.innerHTML=`<div class="bar"><button data-k="b" aria-label="Back">◀</button><button data-k="f" aria-label="Forward">▶</button><button data-k="r" aria-label="Reload">⟳</button><button data-k="h" aria-label="Home">⌂</button><input class="url" placeholder="Search or enter an address" spellcheck="false"><button data-k="o" title="Open in a real browser tab">↗</button></div><div class="home"></div><iframe class="fr" allow="fullscreen; autoplay; clipboard-write" referrerpolicy="no-referrer" title="Page"></iframe>`;
 const u=b.querySelector(".url"),fr=b.querySelector(".fr"),hm=b.querySelector(".home");
 let H=["home"],i=0;
 hm.innerHTML=`<h2>Start</h2><p class="note">Type an address, or a search term to search Wikipedia.</p>`+LINKS.map(([n,l])=>`<button class="q" data-u="${l}">${n}</button>`).join("")+`<p class="note">Sites that forbid being shown inside other pages (the X-Frame-Options header or CSP frame-ancestors) will load blank or refuse to connect. That is the site owner’s choice and a page cannot override it. Use ↗ to open those sites in a real tab.</p>`;
 const norm=s=>{s=s.trim();if(!s)return"home";if(/^[a-z][\w+.-]*:\/\//i.test(s))return s;if(/^[\w-]+(\.[\w-]+)+([\/?#].*)?$/.test(s))return"https://"+s;return"https://en.wikipedia.org/w/index.php?search="+encodeURIComponent(s)};
 const show=()=>{const h=H[i]==="home";hm.style.display=h?"block":"none";fr.style.display=h?"none":"block";u.value=h?"":H[i];if(h)fr.removeAttribute("src");else fr.src=H[i]};
 const go=s=>{H=H.slice(0,i+1);H.push(norm(s));i++;show()};
 b.querySelector(".bar").onclick=e=>{const k=e.target.dataset.k;
  if(k==="b"&&i>0){i--;show()}else if(k==="f"&&i<H.length-1){i++;show()}else if(k==="r")show();else if(k==="h")go("");else if(k==="o"&&H[i]!=="home")window.open(H[i],"_blank","noopener")};
 u.onkeydown=e=>{if(e.key==="Enter")go(u.value)};
 hm.onclick=e=>{if(e.target.dataset.u)go(e.target.dataset.u)};
 if(arg)go(arg);else show();
}

/* Files */
function files(b){
 let cwd="",sel=null;
 b.style.cssText="display:flex;flex-direction:column";
 b.innerHTML=`<div class="bar"><button data-k="up">↑ Up</button><b class="path" style="flex:1;align-self:center"></b></div><div class="list" style="flex:1;overflow:auto;padding:6px"></div><div class="bar" style="border:0;border-top:1px solid var(--bd);flex-wrap:wrap"><input class="nn" placeholder="Name" style="flex:1;min-width:90px"><button data-k="nf">New file</button><button data-k="nd">New folder</button><button data-k="rm">Delete</button><button data-k="ul">Upload</button><button data-k="ud">Upload folder</button><input type="file" class="uf" multiple hidden><input type="file" class="ud" webkitdirectory directory multiple hidden></div>`;
 const list=b.querySelector(".list"),path=b.querySelector(".path"),nn=b.querySelector(".nn");
 const ensureDir=(root,segs)=>{let cur=root;for(const s of segs){if(!isSafeKey(s))return null;if(!Object.hasOwn(cur,s)||!isD(cur[s]))cur[s]={};cur=cur[s]}return cur};
 const ingestFiles=async(fileList)=>{
  const root=node(cwd);if(!isD(root)||!fileList.length)return;
  let count=0;
  for(const f of [...fileList]){
   const rel=f.webkitRelativePath?f.webkitRelativePath.replace(/\\/g,"/"):f.name;
   const parts=rel.split("/").filter(Boolean);
   const fname=parts.pop();
   if(!isSafeKey(fname))continue;
   const dir=ensureDir(root,parts);if(!dir)continue;
   const mime=guessMime(fname,f.type);
   const isBinary=mime.startsWith("audio/")||mime.startsWith("video/")||AUDIO_EXT.test(fname)||VIDEO_EXT.test(fname)||mime.startsWith("image/")||IMG_EXT.test(fname)||f.size>250000;
   if(isBinary){
    const id="f_"+Date.now().toString(36)+"_"+Math.random().toString(36).slice(2,8);
    try{await idbPut(id,f);if(isIdb(dir[fname]))idbDel(parseIdb(dir[fname]).id);dir[fname]=IDB_PREFIX+id+":"+mime;count++}catch(err){toast("Storage error uploading "+fname)}
   }else{
    try{const txt=await f.text();if(isIdb(dir[fname]))idbDel(parseIdb(dir[fname]).id);dir[fname]=txt;count++}catch(err){}
   }
  }
  saveFS();broadcastMediaIndex();draw();
  if(count>0)toast("Uploaded "+count+" file"+(count===1?"":"s"));
 };
 b.querySelector(".uf").onchange=e=>{ingestFiles(e.target.files);e.target.value=""};
 b.querySelector(".ud").onchange=e=>{ingestFiles(e.target.files);e.target.value=""};
 const open=k=>{const d=node(cwd),p=(cwd?cwd+"/":"")+k,v=d[k];if(isD(v)){cwd=p;sel=null;draw()}else if(isAudioFile(k,v)||isVideoFile(k,v)){openMediaFile(p)}else if(isImgFile(k,v)){openApp("viewer",p)}else openApp("notes",p)};
 function draw(){
  const d=node(cwd);if(!isD(d)){cwd="";sel=null;return draw()}path.textContent="/"+cwd;list.innerHTML="";
  Object.keys(d).sort((x,y)=>isD(d[y])-isD(d[x])||x.localeCompare(y)).forEach(k=>{
   const e=document.createElement("div");e.className="li"+(k===sel?" sel":"");e.textContent=fileIcon(k,d[k])+k;
   e.onclick=()=>{if(sel===k)open(k);else{sel=k;draw()}};list.append(e)});
  if(!list.children.length)list.innerHTML='<p class="note" style="padding:8px">This folder is empty. Enter a name below or upload files/folders.</p>';
 }
 b.onclick=e=>{const k=e.target.dataset.k;if(!k)return;const d=node(cwd),nm=nn.value.trim();if(!isD(d)){cwd="";draw();return}
  if(k==="ul"){b.querySelector(".uf").click();return}
  else if(k==="ud"){b.querySelector(".ud").click();return}
  else if(k==="up"){cwd=split(cwd).slice(0,-1).join("/");sel=null}
  else if((k==="nf"||k==="nd")&&isSafeKey(nm)&&!Object.hasOwn(d,nm)){d[nm]=k==="nf"?"":{};nn.value="";saveFS();broadcastMediaIndex()}
  else if(k==="rm"&&sel){purgeIdbNode(d[sel]);delete d[sel];sel=null;saveFS();broadcastMediaIndex()}
  draw()};
 draw();
}

/* Notes */
function notes(b,path){
 b.style.cssText="display:flex;flex-direction:column";
 b.innerHTML=`<div class="bar"><input class="nm" style="flex:1;min-width:0" aria-label="File path"><button data-k="s">Save</button><span class="st" style="align-self:center;color:var(--mut)"></span></div><textarea style="flex:1;width:100%;border:0;border-radius:0;resize:none;font:13px/1.5 ui-monospace,Menlo,Consolas,monospace" aria-label="Note"></textarea>`;
 const nm=b.querySelector(".nm"),ta=b.querySelector("textarea"),st=b.querySelector(".st");
 nm.value=path||"Documents/untitled.txt";
 if(path&&typeof node(path)==="string")ta.value=node(path);
 const save=()=>{const[d,f]=par(nm.value.trim());if(!f||!isD(d)||isD(d[f])){st.textContent="Folder not found";return}d[f]=ta.value;st.textContent=saveFS()?"Saved":"Not saved: browser storage is full"};
 b.querySelector("[data-k=s]").onclick=save;
 ta.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key==="s"){e.preventDefault();save()}};
}

/* Terminal */
function term(b){
 let cwd="";const hist=[];let hi=0;
 b.innerHTML=`<div class="tout"><span class="log"></span><span class="pr"></span><input class="ti" autocomplete="off" spellcheck="false" aria-label="Command"></div>`;
 const box=b.firstChild,log=b.querySelector(".log"),pr=b.querySelector(".pr"),ti=b.querySelector(".ti");
 const res=p=>{const a=p&&p[0]==="/"?[]:split(cwd);for(const s of(p||"").split("/")){if(s==="..")a.pop();else if(s&&s!==".")a.push(s)}return a.join("/")};
 const P=()=>{pr.textContent="~/"+cwd+" $ "};
 const C={
  help:()=>"help  ls  cd  pwd  cat  echo [> file]  mkdir  touch  rm  clear  date  neofetch\nopen <app>  browse <url>  theme <auto|light|dark>",
  ls:a=>{const n=node(res(a[0]));return isD(n)?Object.keys(n).map(k=>isD(n[k])?k+"/":k).join("  ")||"(empty)":"ls: not a folder"},
  cd:a=>{const p=a[0]?res(a[0]):"";if(isD(node(p)))cwd=p;else return"cd: no such folder"},
  pwd:()=>"/"+cwd,
  cat:a=>{const n=node(res(a[0]));return typeof n==="string"?n:"cat: cannot read that"},
  echo:a=>{const i=a.indexOf(">");if(i<0)return a.join(" ");const[d,f]=par(res(a[i+1]));if(!f||!isD(d))return"echo: bad path";d[f]=a.slice(0,i).join(" ");saveFS()},
  mkdir:a=>{const[d,f]=par(res(a[0]));if(!f||!isD(d)||Object.hasOwn(d,f))return"mkdir: cannot create";d[f]={};saveFS()},
  touch:a=>{const[d,f]=par(res(a[0]));if(!f||!isD(d))return"touch: cannot create";if(!Object.hasOwn(d,f))d[f]="";saveFS()},
  rm:a=>{const[d,f]=par(res(a[0]));if(!f||!isD(d)||!Object.hasOwn(d,f))return"rm: not found";purgeIdbNode(d[f]);delete d[f];saveFS();broadcastMediaIndex()},
  clear:()=>{log.textContent=""},
  date:()=>new Date().toString(),
  wall:a=>{const k=LV.find(x=>x[0]===a[0]||x[1].toLowerCase()===String(a[0]).toLowerCase());if(!k)return"wall: "+LV.map(x=>x[0]).join(", ");CFG.live=k[0];CFG.wp=0;saveCfg();applyCfg();syncLive(true)},
  lock:()=>{lock()},
  neofetch:()=>`WebOS 1.0\nScreen: ${screen.width}×${screen.height}\nCores: ${navigator.hardwareConcurrency||"?"}\nWindows: ${Object.keys(wins).length}`,
  open:a=>Object.hasOwn(apps,a[0])&&!apps[a[0]].hide?void openApp(a[0]):"open: choose one of "+Object.keys(apps).filter(k=>!apps[k].hide).join(", "),
  browse:a=>{openApp("browser",a[0])},
  theme:a=>{if(!["auto","light","dark"].includes(a[0]))return"theme: auto, light or dark";CFG.theme=a[0];saveCfg();applyCfg()}
 };
 ti.onkeydown=e=>{
  if(e.key==="ArrowUp"&&hist.length){hi=Math.max(0,hi-1);ti.value=hist[hi];e.preventDefault()}
  else if(e.key==="ArrowDown"){hi=Math.min(hist.length,hi+1);ti.value=hist[hi]||""}
  else if(e.key==="Enter"){
   const line=ti.value.trim();log.textContent+=pr.textContent+ti.value+"\n";ti.value="";
   if(line){hist.push(line);hi=hist.length;const[c,...a]=line.split(/\s+/);
    const out=Object.hasOwn(C,c)?C[c](a):c+": command not found";if(out)log.textContent+=out+"\n"}
   P();box.scrollTop=box.scrollHeight}};
 box.onclick=()=>ti.focus();setTimeout(()=>ti.focus(),50);
 P();log.textContent="WebOS terminal. Type help for commands.\n";
}

/* Calculator (own parser, no eval) */
function ev(s){let p=0;s=s.replace(/\s/g,"");
 const num=()=>{if(s[p]==="("){p++;const v=expr();p++;return v}if(s[p]==="-"){p++;return-num()}const m=/^\d*\.?\d+/.exec(s.slice(p));if(!m)throw 0;p+=m[0].length;return+m[0]};
 const term=()=>{let v=num();while(s[p]==="*"||s[p]==="/"){const o=s[p++],r=num();v=o==="*"?v*r:v/r}return v};
 const expr=()=>{let v=term();while(s[p]==="+"||s[p]==="-"){const o=s[p++],r=term();v=o==="+"?v+r:v-r}return v};
 const v=expr();if(p<s.length||!isFinite(v))throw 0;return v}
function calc(b){
 const K=["C","(",")","÷","7","8","9","×","4","5","6","−","1","2","3","+","0",".","⌫","="];
 b.innerHTML=`<div style="padding:10px"><input class="d" readonly aria-label="Display" style="width:100%;font-size:24px;text-align:right"></div><div class="kp">${K.map(k=>`<button>${k}</button>`).join("")}</div>`;
 const d=b.querySelector(".d");
 b.querySelector(".kp").onclick=e=>{const k=e.target.textContent;if(e.target.tagName!=="BUTTON")return;
  if(k==="C")d.value="";else if(k==="⌫")d.value=d.value.slice(0,-1);
  else if(k==="="){try{d.value=String(Math.round(ev(d.value.replace(/÷/g,"/").replace(/×/g,"*").replace(/−/g,"-"))*1e10)/1e10)}catch(x){d.value="Check the expression"}}
  else d.value+=k};
}

/* Settings */
function settings(b){
 let armed=false;
 b.style.padding="14px";
 const draw=()=>{b.innerHTML=`<h3 style="margin-top:0">Theme</h3><p>${["auto","light","dark"].map(t=>`<button data-t="${t}" class="${CFG.theme===t?"sel":""}">${t[0].toUpperCase()+t.slice(1)}</button>`).join(" ")}</p><h3>Animated wallpaper</h3><p>${LB(false)}</p><h3>Wallpaper</h3>${WP.map((w,j)=>`<button class="sw ${CFG.wp===j?"sel":""}" data-w="${j}" aria-label="Wallpaper ${j+1}" style="background:${w||"linear-gradient(135deg,#3b5a9d,#8a5fb8)"}"></button>`).join("")}<h3>Accent colour</h3>${ACC.map(c=>`<button class="sw ${CFG.acc===c?"sel":""}" data-c="${c}" aria-label="Accent ${c}" style="background:${c}"></button>`).join("")}${EXT?`<h3>Websites</h3><label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" data-f="1" ${CFG.frames!==false?"checked":""}><span>Let sites that block framing load inside WebOS windows. This relaxes the framing and content-security headers for WebOS windows only. Sites can still detect embedding with scripts.</span></label>`:""}<h3>Sound</h3><p><button data-s="1" class="${CFG.sound?"sel":""}">Sound effects: ${CFG.sound?"on":"off"}</button></p><h3>Storage</h3><p class="note">Files and settings are kept in this browser’s local storage.</p><button data-r="1">${armed?"Click again to erase all data":"Reset WebOS"}</button>`};
 b.onclick=e=>{const t=e.target.closest("button");if(!t)return;const d=t.dataset;if(!d.r)armed=false;
  if(d.t)CFG.theme=d.t;else if(d.w)CFG.wp=+d.w;else if(d.c)CFG.acc=d.c;else if(d.l){CFG.live=d.l;CFG.wp=0}else if(d.s){CFG.sound=!CFG.sound;snd(880)}
  else if(d.r){if(!armed){armed=true;draw();return}armed=false;idbClear();FS=mkFS();saveFS();CFG={theme:"auto",wp:0,acc:"#00d4c8"};SC=[];sv("os.sc",SC);drawApps();broadcastMediaIndex()}
  saveCfg();applyCfg();draw()};
 b.onchange=e=>{if(e.target.dataset.f){CFG.frames=e.target.checked;saveCfg();sendFrames()}};
 draw();
}

function paint(b){
 b.style.cssText="display:flex;flex-direction:column";
 b.innerHTML=`<div class="bar"><input type="color" class="pc" value="#3a6df0" aria-label="Colour" style="padding:0;width:34px"><input type="range" class="ps" min="1" max="40" value="4" aria-label="Brush size"><button data-k="e">Eraser</button><button data-k="c">Clear</button><input class="pn" value="Pictures/drawing.png" style="flex:1;min-width:0" aria-label="Save as"><button data-k="s">Save</button></div><div style="flex:1;min-height:0"><canvas class="cv" style="height:100%"></canvas></div>`;
 const cv=b.querySelector(".cv"),g=cv.getContext("2d"),pc=b.querySelector(".pc"),ps=b.querySelector(".ps");
 cv.width=cv.clientWidth||600;cv.height=cv.clientHeight||320;g.fillStyle="#fff";g.fillRect(0,0,cv.width,cv.height);g.lineCap="round";g.lineJoin="round";
 let er=false,dr=false;
 const pt=e=>{const r=cv.getBoundingClientRect();return[(e.clientX-r.left)*cv.width/r.width,(e.clientY-r.top)*cv.height/r.height]};
 cv.onpointerdown=e=>{dr=true;cv.setPointerCapture(e.pointerId);g.strokeStyle=er?"#fff":pc.value;g.lineWidth=ps.value;g.beginPath();const[x,y]=pt(e);g.moveTo(x,y);g.lineTo(x+.01,y);g.stroke()};
 cv.onpointermove=e=>{if(!dr)return;const[x,y]=pt(e);g.lineTo(x,y);g.stroke()};
 cv.onpointerup=()=>{dr=false};
 b.querySelector(".bar").onclick=e=>{const k=e.target.dataset.k;
  if(k==="e"){er=!er;e.target.classList.toggle("sel",er)}
  else if(k==="c"){g.fillStyle="#fff";g.fillRect(0,0,cv.width,cv.height)}
  else if(k==="s"){const[d,f]=par(b.querySelector(".pn").value.trim());if(f&&isD(d)){d[f]=cv.toDataURL("image/png");e.target.textContent=saveFS()?"Saved ✓":"Storage full";setTimeout(()=>{e.target.textContent="Save"},1200)}}};
}
function viewer(b,path){
 const v=path?node(path):null;
 if(typeof v!=="string"){b.innerHTML="<p class=\"note\" style=\"padding:14px\">Open an image from Files to view it here.</p>";return}
 b.innerHTML="<div class=\"view\"><img></div>";const im=b.querySelector("img");im.alt=path;
 if(isIdb(v)){idbGet(parseIdb(v).id).then(blob=>{if(blob)im.src=URL.createObjectURL(blob)})}else{im.src=v}
}
function player(b,path){
 const v=path?node(path):null;
 if(typeof v!=="string"){b.innerHTML="<p class=\"note\" style=\"padding:14px\">Open an audio or video file from Files.</p>";return}
 const isV=isVideoFile(path,v);
 b.innerHTML=isV?'<video controls style="width:100%;height:100%;background:#000"></video>':'<div style="padding:20px;text-align:center"><p class="note"></p><audio controls style="width:100%"></audio></div>';
 const el=b.querySelector(isV?"video":"audio");
 if(!isV)b.querySelector(".note").textContent=split(path).pop()||path;
 if(isIdb(v)){idbGet(parseIdb(v).id).then(blob=>{if(blob){el.src=URL.createObjectURL(blob);el.play().catch(()=>{})}})}else{el.src=v;el.play().catch(()=>{})}
}
function openOut(a){
 if(a.m==='win'){
  if(window.chrome&&chrome.windows&&chrome.windows.create)chrome.windows.create({url:a.url,type:'popup',width:1100,height:720});
  else window.open(a.url,'_blank','popup,noopener,width=1100,height=720')}
 else window.open(a.url,'_blank','noopener')}
function scapp(b){
 b.style.padding='14px';
 const clean=s=>s.replace(/[<>&"']/g,'');
 const draw=()=>{b.innerHTML=`<h3 style='margin-top:0'>Add a shortcut</h3><p><input class='sn' placeholder='Name' style='width:100%'></p><p><input class='su' placeholder='Address, e.g. example.com' style='width:100%'></p><p><input class='si' placeholder='Emoji' maxlength='4' style='width:80px'> <select class='sm'><option value='frame'>Open in a WebOS window</option><option value='tab'>Open in its own browser tab</option><option value='win'>Open in its own app window</option></select></p><p class='note'>Sites that forbid framing cannot appear inside a WebOS window. Choose “its own browser tab” or “its own app window” for those: the site then loads as a normal page and is not embedded.</p><button data-k='add'>Add shortcut</button> <span class='er' style='color:#e5484d'></span><h3>Your shortcuts</h3>`+(SC.length?SC.map(s=>`<div class='li' style='display:flex;justify-content:space-between;align-items:center;cursor:default'><span>${s.i} ${s.n} <span class='note'>(${s.m==='tab'?'own tab':s.m==='win'?'app window':'window'})</span></span><button data-r='${s.id}'>Remove</button></div>`).join(''):`<p class='note'>None yet. Add a site above and it appears on the desktop and in the Start menu.</p>`)};
 b.onclick=e=>{const t=e.target;
  if(t.dataset.k==='add'){const q=c=>b.querySelector(c).value.trim(),er=b.querySelector('.er');let u=q('.su');if(u&&!u.includes('://'))u='https://'+u;
   try{const x=new URL(u);if(x.protocol!=='http:'&&x.protocol!=='https:')throw 0;u=x.href}catch(x){er.textContent='Enter a valid web address';return}
   SC.push({id:Date.now(),n:clean(q('.sn'))||new URL(u).hostname,u,i:clean(q('.si'))||'🔗',m:q('.sm')});sv('os.sc',SC);drawApps();draw();toast('Shortcut added')}
  else if(t.dataset.r){SC=SC.filter(s=>String(s.id)!==t.dataset.r);sv('os.sc',SC);drawApps();draw()}};
 draw();
}
const apps={
 browser:{t:"Browser",i:"🌐",w:780,h:500,multi:1,mk:browser},
 files:{t:"Files",i:"📁",w:520,h:360,mk:files},
 notes:{t:"Notes",i:"📝",w:480,h:340,multi:1,mk:notes},
 term:{t:"Terminal",i:"⌨️",w:560,h:340,multi:1,mk:term},
 calc:{t:"Calculator",i:"🧮",w:280,h:400,mk:calc},
 set:{t:"Settings",i:"⚙️",w:420,h:420,mk:settings},
 sc:{t:"Shortcuts",i:"➕",w:440,h:500,mk:scapp},
 paint:{t:"Paint",i:"🎨",w:560,h:420,multi:1,mk:paint},
 viewer:{t:"Viewer",i:"🖼️",w:480,h:380,multi:1,hide:1,mk:viewer},
 player:{t:"Player",i:"🎵",w:480,h:280,multi:1,hide:1,mk:player}
};
$("#icons").innerHTML=Object.entries(apps).filter(([,a])=>!a.hide).map(([k,a])=>`<button class="ic" data-a="${k}"><span>${a.i}</span>${a.t}</button>`).join("");
$("#menu").innerHTML=Object.entries(apps).filter(([,a])=>!a.hide).map(([k,a])=>`<button data-a="${k}">${a.i}  ${a.t}</button>`).join("");
let SC=ld('os.sc',[]);
function drawApps(){
 Object.keys(apps).filter(k=>k.startsWith('sc_')).forEach(k=>delete apps[k]);
 SC.forEach(s=>{apps['sc_'+s.id]=s.m!=='frame'?{t:s.n,i:s.i,url:s.u,m:s.m}:{t:s.n,i:s.i,w:820,h:520,mk:b=>browser(b,s.u)}});
 const L=Object.entries(apps).filter(([,a])=>!a.hide);
 $('#icons').innerHTML=L.map(([k,a])=>`<button class='ic' data-a='${k}'><span>${a.i}</span>${a.t}</button>`).join('');
 $('#menu').innerHTML='<div class="mh"><img src="'+LOGO+'" alt=""><div><b>WebOS</b><br><small>'+greet()+'</small></div></div>'+L.map(([k,a])=>`<button data-a='${k}'>${a.i}  ${a.t}</button>`).join('')+'<button data-lock="1">🔒  Lock screen</button>'}
drawApps();
addEventListener("storage",e=>{try{
 if(e.key==="os.fs")FS=JSON.parse(e.newValue)||mkFS();
 else if(e.key==="os.cfg"){CFG=Object.assign({theme:"auto",wp:0,acc:"#00d4c8"},JSON.parse(e.newValue)||{});applyCfg()}
 else if(e.key==="os.sc"){SC=JSON.parse(e.newValue)||[];drawApps()}
}catch(x){}});
const pal=$("#pal"),pq=$("#pq"),pl=$("#pl");let pi=[],pn=0;
function palItems(q){
 const t=q.trim().toLowerCase(),L=[];
 Object.entries(apps).filter(([,a])=>!a.hide).forEach(([k,a])=>{if(!t||a.t.toLowerCase().includes(t))L.push({i:a.i,t:a.t,s:"App",run:()=>openApp(k)})});
 if(t){
  const walk=(n,p)=>Object.keys(n).forEach(k=>{const f=p?p+"/"+k:k;if(isD(n[k]))walk(n[k],f);else if(k.toLowerCase().includes(t))L.push({i:"📄",t:f,s:"File",run:()=>openApp(typeof n[k]==="string"&&n[k].startsWith("data:image")?"viewer":"notes",f)})});
  walk(FS,"");
  L.push({i:"🌐",t:"Open or search “"+q.trim()+"”",s:"Browser",run:()=>openApp("browser",q.trim())})}
 return L.slice(0,8)}
function palDraw(){pl.innerHTML="";pi.forEach((x,j)=>{const e=document.createElement("div");e.className="pi"+(j===pn?" on":"");
 const a=document.createElement("span"),b=document.createElement("span"),c=document.createElement("span");a.textContent=x.i;b.textContent=x.t;b.style.flex="1";c.textContent=x.s;c.className="note";
 e.append(a,b,c);e.onclick=()=>palRun(x);pl.append(e)})}
function palClose(){pal.style.display="none";pq.value="";pq.blur()}
function palRun(x){palClose();x.run()}
function palOpen(){pq.focus()}
pq.onfocus=()=>{const d=$("#desk").getBoundingClientRect(),b=$("#sbar").getBoundingClientRect(),w=Math.min(520,d.width-16);pal.style.left=Math.max(8,Math.min(b.left-d.left,d.width-w-8))+"px";pal.style.display="block";pi=palItems(pq.value);pn=0;palDraw()};
pq.onblur=()=>{pal.style.display="none"};
pl.onmousedown=e=>e.preventDefault();
pq.oninput=()=>{pi=palItems(pq.value);pn=0;palDraw()};
pq.onkeydown=e=>{if(e.key==="ArrowDown"){pn=Math.min(pi.length-1,pn+1);palDraw();e.preventDefault()}else if(e.key==="ArrowUp"){pn=Math.max(0,pn-1);palDraw();e.preventDefault()}else if(e.key==="Enter"&&pi[pn])palRun(pi[pn]);else if(e.key==="Escape")palClose()};
let ovOn=false;
function greet(){const h=new Date().getHours();return h<5?"Burning the midnight oil":h<12?"Good morning":h<18?"Good afternoon":"Good evening"}
function live(){
 const cv=$("#bgc"),g=cv.getContext&&cv.getContext("2d");if(!g)return;
 const rm=window.matchMedia?matchMedia("(prefers-reduced-motion:reduce)"):{matches:false},TEAL="0,200,190",COB="50,120,255";
 let W=0,H=0,P=[],S=[],Q=[],F=[],mx=-1e3,my=-1e3,run=false,off=0,tk=0;
 const mode=()=>LV.some(x=>x[0]===CFG.live)?CFG.live:"net";
 const size=()=>{W=cv.width=innerWidth;H=cv.height=innerHeight;
  P=Array.from({length:Math.min(90,Math.round(W*H/16000))},()=>({x:Math.random()*W,y:Math.random()*H,vx:(Math.random()-.5)*.35,vy:(Math.random()-.5)*.35,c:Math.random()<.5?TEAL:COB}));
  S=Array.from({length:Math.min(420,Math.round(W*H/5000))},()=>({x:(Math.random()-.5)*W,y:(Math.random()-.5)*H,z:Math.random()*W+1,c:Math.random()<.6?"255,255,255":Math.random()<.5?TEAL:COB}));
  Q=Array.from({length:Math.ceil(W/16)},()=>({y:Math.random()*H,v:1.5+Math.random()*3}));
  F=Array.from({length:Math.round(W*H/22000)+8},()=>({x:Math.random()*W,y:Math.random()*H,v:.15+Math.random()*.5,r:6+Math.random()*22,p:Math.random()*6,c:Math.random()<.5?TEAL:COB}))};
 const net=()=>{
  for(const p of P){p.x+=p.vx;p.y+=p.vy;if(p.x<0||p.x>W)p.vx*=-1;if(p.y<0||p.y>H)p.vy*=-1;
   const dx=p.x-mx,dy=p.y-my,d=Math.hypot(dx,dy)||1;if(d<150){p.x+=dx/d*(150-d)*.03;p.y+=dy/d*(150-d)*.03}}
  g.lineWidth=1;
  for(let i=0;i<P.length;i++){const a=P[i];
   for(let j=i+1;j<P.length;j++){const b=P[j],d=Math.hypot(a.x-b.x,a.y-b.y);
    if(d<130){g.strokeStyle="rgba("+a.c+","+(.25*(1-d/130))+")";g.beginPath();g.moveTo(a.x,a.y);g.lineTo(b.x,b.y);g.stroke()}}
   g.fillStyle="rgba("+a.c+",.85)";g.beginPath();g.arc(a.x,a.y,1.8,0,6.283);g.fill()}};
 const stars=()=>{const cx=W/2+(mx>-1e3?(mx-W/2)*.12:0),cy=H/2+(my>-1e3?(my-H/2)*.12:0),f=W*.45;
  for(const s of S){s.z-=3;if(s.z<1)s.z=W;const a=f/(s.z+12),b=f/s.z;
   g.strokeStyle="rgba("+s.c+","+Math.min(1,1.2-s.z/W)+")";g.lineWidth=Math.min(3,Math.max(.6,b*1.2));
   g.beginPath();g.moveTo(cx+s.x*a,cy+s.y*a);g.lineTo(cx+s.x*b,cy+s.y*b);g.stroke()}};
 const grid=()=>{const hy=H*.52,vx=W/2+(mx>-1e3?(mx-W/2)*.08:0),gr=g.createLinearGradient(0,hy-H*.25,0,hy);
  gr.addColorStop(0,"rgba(0,71,171,0)");gr.addColorStop(1,"rgba(0,120,255,.35)");g.fillStyle=gr;g.fillRect(0,hy-H*.25,W,H*.25);
  g.fillStyle="rgba("+TEAL+",.18)";g.beginPath();g.arc(vx,hy,H*.16,Math.PI,0);g.fill();
  g.lineWidth=1;off=(off+.012)%1;
  for(let i=0;i<14;i++){const t=(i+off)/14,y=hy+(H-hy)*t*t;g.strokeStyle="rgba("+TEAL+","+(.12+.5*t)+")";g.beginPath();g.moveTo(0,y);g.lineTo(W,y);g.stroke()}
  g.strokeStyle="rgba("+TEAL+",.28)";
  for(let i=-14;i<=14;i++){g.beginPath();g.moveTo(vx+i*W*.02,hy);g.lineTo(vx+i*W*.28,H);g.stroke()}
  g.strokeStyle="rgba("+COB+",.9)";g.beginPath();g.moveTo(0,hy);g.lineTo(W,hy);g.stroke()};
 const rain=()=>{g.font="14px monospace";const t=tk++;
  Q.forEach((q,i)=>{q.y+=q.v;if(q.y-196>H){q.y=-Math.random()*H*.3;q.v=1.5+Math.random()*3}
   for(let k=0;k<14;k++){const y=q.y-k*14;if(y<0||y>H)continue;
    g.fillStyle=k?"rgba("+TEAL+","+(.8*(1-k/14))+")":"rgba(210,255,250,.95)";
    g.fillText(String.fromCharCode(12448+((i*7+k*13+(t>>3)*(k+1))%96)),i*16,y)}})};
 const aurora=()=>{tk++;for(let k=0;k<4;k++){const c=k%2?COB:TEAL;g.beginPath();g.moveTo(0,H);
  for(let x=0;x<=W;x+=24)g.lineTo(x,H*(.3+.09*k)+Math.sin(x/(180+40*k)+tk/(70+10*k))*H*.07+Math.sin(x/90-tk/50)*H*.025);
  g.lineTo(W,H);g.closePath();const gr=g.createLinearGradient(0,H*.2,0,H);gr.addColorStop(0,"rgba("+c+",.38)");gr.addColorStop(1,"rgba("+c+",0)");g.fillStyle=gr;g.fill()}};
 const tunnel=()=>{tk++;const cx=W/2+(mx>-1e3?(mx-W/2)*.1:0),cy=H/2+(my>-1e3?(my-H/2)*.1:0);g.lineWidth=1.5;
  for(let i=0;i<16;i++){const t=(i+(tk*.012)%1)/16,r=Math.pow(t,2.2)*Math.hypot(W,H)*.75+4,rot=tk*.004*(i%2?1:-1)+i*.2;
   g.strokeStyle="rgba("+(i%2?TEAL:COB)+","+t*.55+")";g.beginPath();
   for(let s=0;s<=6;s++){const a=rot+s*Math.PI/3;if(s)g.lineTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r);else g.moveTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r)}g.stroke()}};
 const hex=()=>{tk++;const s=34,hw=s*1.732,cx=mx>-1e3?mx:W/2,cy=my>-1e3?my:H/2;g.lineWidth=1;
  for(let r=-1;r*s*1.5<H+s;r++)for(let c=-1;c*hw<W+hw;c++){const x=c*hw+(r&1?hw/2:0),y=r*s*1.5,w=Math.sin(Math.hypot(x-cx,y-cy)/90-tk/28);
   g.strokeStyle="rgba("+(w>.3?TEAL:COB)+","+(Math.max(0,w)*.42+.05)+")";g.beginPath();
   for(let k=0;k<6;k++){const a=Math.PI/3*k+Math.PI/6;if(k)g.lineTo(x+Math.cos(a)*s*.92,y+Math.sin(a)*s*.92);else g.moveTo(x+Math.cos(a)*s*.92,y+Math.sin(a)*s*.92)}g.closePath();g.stroke()}};
 const lava=()=>{tk++;g.globalCompositeOperation="lighter";
  for(let i=0;i<7;i++){const x=W*(.5+.42*Math.sin(tk/(180+i*23)+i*1.7)),y=H*(.5+.4*Math.cos(tk/(210+i*31)+i*2.3)),r=Math.min(W,H)*(.28+.05*Math.sin(tk/90+i)),c=i%2?COB:TEAL,gr=g.createRadialGradient(x,y,0,x,y,r);
   gr.addColorStop(0,"rgba("+c+",.5)");gr.addColorStop(1,"rgba("+c+",0)");g.fillStyle=gr;g.beginPath();g.arc(x,y,r,0,6.283);g.fill()}
  g.globalCompositeOperation="source-over"};
 const fly=()=>{tk++;for(const f of F){f.y-=f.v;f.x+=Math.sin(tk/60+f.p)*.4;if(f.y<-30){f.y=H+30;f.x=Math.random()*W}
  const gr=g.createRadialGradient(f.x,f.y,0,f.x,f.y,f.r);gr.addColorStop(0,"rgba("+f.c+","+(.35+.35*Math.sin(tk/40+f.p))+")");gr.addColorStop(1,"rgba("+f.c+",0)");g.fillStyle=gr;g.beginPath();g.arc(f.x,f.y,f.r,0,6.283);g.fill()}};
 const waves=()=>{tk++;for(let k=0;k<5;k++){const c=k%2?COB:TEAL,amp=H*(.045+.016*k),y0=H*(.36+.07*k),fr=140+k*36,sp=tk/(34+k*9);g.strokeStyle="rgba("+c+","+(.24+.1*k)+")";g.lineWidth=1.4+(k===2?1:0);g.beginPath();for(let x=0;x<=W;x+=12){const y=y0+Math.sin(x/fr+sp)*amp+Math.cos(x/(fr*.45)-sp*1.3)*(amp*.32);if(x)g.lineTo(x,y);else g.moveTo(x,y)}g.stroke()}};
 const radar=()=>{tk++;const cx=W/2+(mx>-1e3?(mx-W/2)*.06:0),cy=H/2+(my>-1e3?(my-H/2)*.06:0),mr=Math.hypot(W,H)*.55;g.lineWidth=1.2;for(let i=0;i<6;i++){const t=((tk*.0035)+i/6)%1,r=t*mr;g.strokeStyle="rgba("+(i%2?COB:TEAL)+","+(1-t)*.36+")";g.beginPath();g.arc(cx,cy,r,0,6.283);g.stroke()}const ang=tk*.014,gr=g.createConicGradient?g.createConicGradient(ang,cx,cy):null;if(gr){gr.addColorStop(0,"rgba(0,245,212,.14)");gr.addColorStop(.12,"rgba(37,99,235,.04)");gr.addColorStop(.18,"rgba(0,0,0,0)");gr.addColorStop(1,"rgba(0,0,0,0)");g.fillStyle=gr;g.beginPath();g.arc(cx,cy,mr,0,6.283);g.fill()}g.strokeStyle="rgba(0,245,212,.45)";g.beginPath();g.moveTo(cx,cy);g.lineTo(cx+Math.cos(ang)*mr,cy+Math.sin(ang)*mr);g.stroke()};
 const frame=()=>{if(!run)return;g.clearRect(0,0,W,H);const m=mode();(({net,stars,grid,rain,aurora,tunnel,hex,lava,fly,waves,radar})[m]||net)();requestAnimationFrame(frame)};
 const sync=force=>{const on=R.classList.contains("aur")&&mode()!=="off"&&!rm.matches&&!document.hidden;
  if(on){if(!run){run=true;size();requestAnimationFrame(frame)}if(force||!P.length)size()}else{run=false;g.clearRect(0,0,W,H)}};
 addEventListener("pointermove",e=>{mx=e.clientX;my=e.clientY});
 document.documentElement.addEventListener("pointerleave",()=>{mx=my=-1e3});
 addEventListener("resize",()=>{if(run)size()});document.addEventListener("visibilitychange",()=>sync());
 syncLive=sync;sync()}
function overview(){
 if(ovOn)return exitOv();
 const ws=Object.values(wins).map(w=>w.el).filter(e=>!e.classList.contains("min"));if(!ws.length)return;
 ovOn=true;const dk=$("#desk");dk.classList.add("ov");
 const W=dk.clientWidth,H=dk.clientHeight,n=ws.length,c=Math.ceil(Math.sqrt(n)),r=Math.ceil(n/c),pad=36,cw=(W-pad*(c+1))/c,ch=(H-pad*(r+1))/r;
 ws.forEach((el,i)=>{el.classList.remove("min");const s=Math.max(.15,Math.min(cw/el.offsetWidth,ch/el.offsetHeight,.9))||.5,
  x=pad+(i%c)*(cw+pad)+(cw-el.offsetWidth*s)/2,y=pad+Math.floor(i/c)*(ch+pad)+(ch-el.offsetHeight*s)/2;
  el.style.transformOrigin="0 0";el.style.transform="translate("+(x-el.offsetLeft)+"px,"+(y-el.offsetTop)+"px) scale("+s+")"})}
function exitOv(el){
 ovOn=false;$("#desk").classList.remove("ov");
 Object.values(wins).forEach(w=>{w.el.style.transform="";w.el.style.transformOrigin=""});
 if(el){const id=Object.keys(wins).find(k=>wins[k].el===el);if(id)focusW(id)}}
$("#desk").addEventListener("pointerdown",e=>{if(!ovOn)return;e.preventDefault();e.stopPropagation();
 addEventListener("click",ev=>ev.stopPropagation(),{capture:true,once:true});exitOv(e.target.closest(".win"))},true);
function snapPrev(e){
 const s=$("#snapv");if(!e){s.style.opacity=0;return}
 const k=$("#desk").getBoundingClientRect(),x=e.clientX-k.left,y=e.clientY-k.top;let g=null;
 if(y<8)g=[0,0,k.width,k.height];else if(x<8)g=[0,0,k.width/2,k.height];else if(x>k.width-8)g=[k.width/2,0,k.width/2,k.height];
 if(!g){s.style.opacity=0;return}
 Object.assign(s.style,{opacity:1,left:g[0]+"px",top:g[1]+"px",width:g[2]+"px",height:g[3]+"px"})}
let AC=null,lockAt=0;
function snd(f,d,t,v){if(!CFG.sound)return;try{AC=AC||new(window.AudioContext||window.webkitAudioContext)();const o=AC.createOscillator(),g=AC.createGain(),n=AC.currentTime,l=d||.06;o.type=t||"sine";o.frequency.value=f;g.gain.setValueAtTime(v||.04,n);g.gain.exponentialRampToValueAtTime(.0001,n+l);o.connect(g);g.connect(AC.destination);o.start();o.stop(n+l)}catch(x){}}
function toast(m){const t=document.createElement("div");t.className="toast";t.textContent=m;document.body.append(t);setTimeout(()=>t.remove(),2600)}
function lock(on){const L=$("#lock");if(on===false){L.classList.remove("on");snd(520,.12,"triangle")}else{lockAt=Date.now();if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();L.classList.add("on");snd(220,.25)}}
$("#lock img").src=LOGO;$("#lock").onclick=()=>lock(false);
$("#menu").addEventListener("click",e=>{if(e.target.closest("[data-lock]")){$("#menu").style.display="none";lock()}});
addEventListener("pointermove",e=>{R.style.setProperty("--mx",e.clientX+"px");R.style.setProperty("--my",e.clientY+"px")},{passive:true});
addEventListener("pointerdown",e=>{const r=document.createElement("i");r.className="rip";r.style.left=e.clientX+"px";r.style.top=e.clientY+"px";document.body.append(r);setTimeout(()=>r.remove(),520)},true);
let cy=0,cm=0,sel=null;
const selTxt=d=>{const x=new Date(d.getFullYear(),d.getMonth(),d.getDate());return d.toLocaleDateString([],{weekday:"long",month:"long",day:"numeric",year:"numeric"})+" · day "+Math.round((x-new Date(d.getFullYear(),0,0))/864e5)};
function calDraw(){
 const now=new Date(),first=new Date(cy,cm,1),st=first.getDay(),dim=new Date(cy,cm+1,0).getDate(),prev=new Date(cy,cm,0).getDate();
 $("#cmn").textContent=first.toLocaleDateString([],{month:"long",year:"numeric"});
 let h="";for(let i=0;i<7;i++)h+='<span class="wd">'+new Date(2023,0,1+i).toLocaleDateString([],{weekday:"narrow"})+'</span>';
 for(let i=0;i<42;i++){const n=i-st+1,o=n<1||n>dim,dd=n<1?prev+n:n>dim?n-dim:n,dt=new Date(cy,cm+(n<1?-1:n>dim?1:0),dd);
  h+='<button class="dy'+(o?' o':'')+(dt.toDateString()===now.toDateString()?' t':'')+(sel&&dt.toDateString()===sel.toDateString()?' s':'')+'" data-d="'+dt.getTime()+'">'+dd+'</button>'}
 $("#cg").innerHTML=h;$("#csel").textContent=sel?selTxt(sel):""}
function calOpen(){const n=new Date();cy=n.getFullYear();cm=n.getMonth();sel=n;calDraw();$("#cal").style.display="block";tmDraw()}
function calClose(){$("#cal").style.display="none"}
const TK="os.timer",tmGet=()=>ld(TK,{run:false,left:0,tot:0});
const fmt=ms=>{const s=Math.ceil(ms/1000),h=Math.floor(s/3600),m=Math.floor(s%3600/60),p=n=>String(n).padStart(2,"0");return(h?h+":":"")+p(m)+":"+p(s%60)};
const tmIn=()=>((+$("#th").value||0)*3600+(+$("#tmi").value||0)*60+(+$("#tse").value||0))*1000;
function setIn(ms){const s=Math.round(ms/1000);$("#th").value=Math.floor(s/3600);$("#tmi").value=Math.floor(s%3600/60);$("#tse").value=s%60}
function ac(){try{AC=AC||new(window.AudioContext||window.webkitAudioContext)();if(AC.resume)AC.resume();return AC}catch(x){return null}}
function alarm(){const a=ac();if(!a)return;for(let i=0;i<6;i++){const o=a.createOscillator(),g=a.createGain(),t=a.currentTime+i*.28;o.type="square";o.frequency.value=i%2?880:660;g.gain.setValueAtTime(.05,t);g.gain.exponentialRampToValueAtTime(.0001,t+.2);o.connect(g);g.connect(a.destination);o.start(t);o.stop(t+.2)}}
function tmFinish(T){
 if(localStorage.getItem("os.fired")===String(T.end))return;
 try{localStorage.setItem("os.fired",String(T.end))}catch(x){}
 sv(TK,{run:false,left:0,tot:T.tot});alarm();toast("⏱ Timer finished");
 const b=$("#tbadge");b.classList.add("ring");setTimeout(()=>b.classList.remove("ring"),3800)}
function tmDraw(){
 const T=tmGet(),rem=T.run?Math.max(0,T.end-Date.now()):T.left,idle=!T.run&&!T.left,bd=$("#tbadge");
 $("#td").textContent=idle?fmt(tmIn()):fmt(rem);
 $("#tbar").style.width=(T.tot&&!idle?100*(1-rem/T.tot):0)+"%";
 $("#ts").textContent=T.run?"Pause":T.left?"Resume":"Start";
 bd.hidden=idle;bd.textContent="⏱ "+fmt(rem);
 if(T.run&&rem<=0)tmFinish(T)}
function tmToggle(){const T=tmGet();ac();
 if(T.run)sv(TK,{run:false,left:Math.max(0,T.end-Date.now()),tot:T.tot});
 else if(T.left>0)sv(TK,{run:true,end:Date.now()+T.left,tot:T.tot});
 else{const ms=tmIn();if(ms<=0){toast("Set a time first");return}sv(TK,{run:true,end:Date.now()+ms,tot:ms})}
 tmDraw()}
function tmReset(){sv(TK,{run:false,left:0,tot:0});tmDraw()}
$("#cal").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;const d=b.dataset;
 if(d.c!==undefined){if(d.c==="0"){const n=new Date();cy=n.getFullYear();cm=n.getMonth();sel=n}else{cm+=+d.c;if(cm<0){cm=11;cy--}else if(cm>11){cm=0;cy++}}calDraw()}
 else if(d.d){sel=new Date(+d.d);cy=sel.getFullYear();cm=sel.getMonth();calDraw()}
 else if(d.p){const T=tmGet();if(!T.run&&!T.left){setIn(+d.p*1000);tmDraw()}}
 else if(b.id==="ts")tmToggle();else if(b.id==="tr")tmReset()});
$("#cal").addEventListener("input",()=>tmDraw());
const toggleCal=()=>{if($("#cal").style.display==="block")calClose();else calOpen()};
$("#clock").onclick=toggleCal;$("#tbadge").onclick=toggleCal;
setInterval(tmDraw,250);tmDraw();
live();
const menu=$("#menu");
$("#sb").onclick=()=>{const o=menu.style.display!=="block";if(o)menu.style.left=Math.max(8,$("#sb").getBoundingClientRect().left-$("#desk").getBoundingClientRect().left)+"px";menu.style.display=o?"block":"none"};

$("#mc").onclick=()=>overview();
$("#tasks").addEventListener("pointermove",e=>{const t=e.currentTarget,x=e.clientX-t.getBoundingClientRect().left;[...t.children].forEach(b=>{const k=Math.max(0,1-Math.abs(x-(b.offsetLeft+b.offsetWidth/2))/90);b.style.transform="translateY("+(-12*k)+"px) scale("+(1+.55*k)+")"})});
$("#tasks").addEventListener("pointerleave",e=>{[...e.currentTarget.children].forEach(b=>{b.style.transform=""})});
const ctx=$("#ctx");
document.addEventListener("pointerdown",e=>{if(!e.target.closest("#menu,#sb"))menu.style.display="none";if(!e.target.closest("#ctx"))ctx.style.display="none";if(!e.target.closest("#pal,#sbar"))palClose();if(!e.target.closest("#cal,#clock,#tbadge"))calClose()});
document.addEventListener("keydown",e=>{if($("#lock").classList.contains("on")){if(Date.now()-lockAt>300)lock(false);e.preventDefault();return}if(e.altKey&&e.key.toLowerCase()==="l"){e.preventDefault();lock();return}if(e.key==="Escape"){menu.style.display="none";ctx.style.display="none";palClose();calClose();if(ovOn)exitOv()}else if(e.key==="F3"){e.preventDefault();overview()}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();palOpen()}else if(e.key==="/"&&!/INPUT|TEXTAREA/.test(document.activeElement.tagName)){e.preventDefault();palOpen()}else if(e.altKey&&e.key.toLowerCase()==="t"){e.preventDefault();openApp("term")}});
$("#desk").addEventListener("contextmenu",e=>{if(e.target.closest(".win"))return;e.preventDefault();const k=$("#desk").getBoundingClientRect();
 ctx.innerHTML='<button data-c="notes">📝 New note</button><button data-c="paint">🎨 Paint</button><button data-c="term">⌨️ Terminal</button><button data-c="wp">🖼️ Next wallpaper</button><button data-c="sc">➕ Add shortcut</button><button data-c="set">⚙️ Settings</button>';
 Object.assign(ctx.style,{display:"block",left:Math.min(e.clientX-k.left,k.width-180)+"px",top:Math.min(e.clientY-k.top,k.height-200)+"px"})});
ctx.onclick=e=>{const c=e.target.dataset.c;if(!c)return;ctx.style.display="none";if(c==="wp"){CFG.wp=(CFG.wp+1)%WP.length;saveCfg();applyCfg()}else openApp(c)};
document.addEventListener("click",e=>{const b=e.target.closest("[data-a]");if(b&&apps[b.dataset.a]&&(b.closest("#icons")||b.closest("#menu"))){menu.style.display="none";openApp(b.dataset.a)}});
const tick=()=>{const t=new Date();$("#ct").textContent=t.toLocaleTimeString([],{hour:"numeric",minute:"2-digit"});$("#cd").textContent=t.toLocaleDateString([],{month:"short",day:"numeric",year:"numeric"});$("#wt").textContent=t.toLocaleTimeString([],{hour:"numeric",minute:"2-digit"});$("#wd").textContent=t.toLocaleDateString([],{weekday:"long",month:"long",day:"numeric"});$("#lt").textContent=$("#wt").textContent;$("#ld").textContent=$("#wd").textContent};
setInterval(tick,15000);tick();
document.head.insertAdjacentHTML("beforeend",'<link rel="icon" href="'+LOGO+'"><link rel="apple-touch-icon" href="'+LOGO+'">');
$("#boot").remove();sendFrames();broadcastMediaIndex();
if(window.gxWebOS&&typeof window.gxWebOS.onRequestMedia==="function"){window.gxWebOS.onRequestMedia(async(req)=>{if(req&&typeof req.path==="string")await openMediaFile(req.path,{enqueue:Boolean(req.enqueue),autoplay:req.autoplay!==false})})}
$("#sb").innerHTML='<img class="sbi" src="'+LOGO+'" alt="">Start';
applyCfg();
})();
