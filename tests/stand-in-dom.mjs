// A small stand-in page for Node: just enough of one for js/views/links.js to
// draw into (tests/links-view.test.js). Not a browser: no layout, no styles;
// how the sheet looks and behaves on screen is in tests/e2e/links.e2e.cjs.
// Importing it puts document, window and location in globalThis.
class N{constructor(t){this.tag=t;this.ch=[];this.at={};this.dataset={};this.cls=new Set();this.ls={};this.parent=null;this.hidden=false;this.style={setProperty(){}};this.scrollTop=0;this.classList={add:(...c)=>c.forEach(x=>this.cls.add(x)),remove:(...c)=>c.forEach(x=>this.cls.delete(x)),toggle:(c,o)=>o?this.cls.add(c):this.cls.delete(c)}}
 set className(v){this.cls=new Set(v.split(" ").filter(Boolean))} get className(){return[...this.cls].join(" ")}
 set textContent(v){this.ch=[];if(v!=="")this.ch=[String(v)]} get textContent(){return this.ch.map(c=>typeof c==="string"?c:c.textContent).join("")}
 get children(){return this.ch.filter(c=>c instanceof N)} get lastChild(){return this.ch.at(-1)} get firstChild(){return this.ch[0]}
 append(...x){for(const c of x){if(c instanceof N){c.remove();c.parent=this}this.ch.push(c)}}
 remove(){if(this.parent){this.parent.ch=this.parent.ch.filter(c=>c!==this);this.parent=null}}
 replaceChildren(...x){for(const c of this.children)c.parent=null;this.ch=[];this.append(...x)}
 replaceWith(n){const p=this.parent;p.ch=p.ch.map(c=>c===this?n:c);n.parent=p;this.parent=null}
 setAttribute(k,v){this.at[k]=v} removeAttribute(k){delete this.at[k]}
 addEventListener(t,f){(this.ls[t]=this.ls[t]||[]).push(f)}
 click(){if(!this.disabled)for(const f of this.ls.click||[])f({})}
 get isConnected(){let n=this;while(n.parent)n=n.parent;return n===root}
 contains(n){while(n){if(n===this)return true;n=n.parent}return false}
 closest(s){let n=this;const c=s.slice(1);while(n){if(n.cls.has(c))return n;n=n.parent}return null}
 all(f,o=[]){for(const c of this.children){if(f(c))o.push(c);c.all(f,o)}return o}
 querySelectorAll(s){const ps=s.split(" ");const m=(n,p)=>p[0]==="."?n.cls.has(p.slice(1)):p[0]==="#"?n.id===p.slice(1):n.tag===p;return this.all(n=>{if(!m(n,ps.at(-1)))return false;if(ps.length===1)return true;let q=n.parent;while(q){if(m(q,ps[0]))return true;q=q.parent}return false})}
 querySelector(s){return this.querySelectorAll(s)[0]||null}
 focus(){document.activeElement=this} blur(){document.activeElement=document.body} getClientRects(){return[1]} scrollIntoView(){}
 set innerHTML(v){const re=/<(\/?)(\w+)([^>]*)>|([^<]+)/g;let m,cur=this;while((m=re.exec(v))){if(m[4]){if(m[4].trim())cur.append(m[4]);continue}if(m[1]){cur=cur.parent;continue}const n=new N(m[2]);const id=/id="(\w+)"/.exec(m[3]);if(id)n.id=id[1];const c=/class="([^"]+)"/.exec(m[3]);if(c)n.className=c[1];cur.append(n);cur=n}}}
const root=new N("root");const dls={};const wls={};
globalThis.document={createElement:t=>new N(t),createTextNode:t=>t,body:new N("body"),activeElement:null,addEventListener:(t,f)=>(dls[t]=dls[t]||[]).push(f)};
document.activeElement=document.body;
globalThis.window={addEventListener:(t,f)=>(wls[t]=wls[t]||[]).push(f)};
globalThis.location={origin:"https://x.test",pathname:"/mat/"};
export const esc=()=>dls.keydown.forEach(f=>f({key:"Escape"}));export const pagehide=()=>wls.pagehide.forEach(f=>f({}));
export {root,N};
