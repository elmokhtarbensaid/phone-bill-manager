const DEFAULT={version:2,people:[],lines:[],transactions:[]};
let data=structuredClone(DEFAULT);
const firebaseConfig={apiKey:"AIzaSyAcaGpFUBTQuDYvBCpr9YsNu6aSEAb5z98",authDomain:"phone-bill-manager.firebaseapp.com",projectId:"phone-bill-manager",storageBucket:"phone-bill-manager.firebasestorage.app",messagingSenderId:"708069894183",appId:"1:708069894183:web:a5a71a42b296e3d2b80602"};
firebase.initializeApp(firebaseConfig);
const auth=firebase.auth(),db=firebase.firestore();
let user=null,channel=null,timer=null,ready=false,dirty=false,revision=0;
const $=id=>document.getElementById(id);
const money=n=>(Number(n)<0?"-$":"$")+Math.abs(Number(n||0)).toFixed(2);
const uid=()=>crypto.randomUUID();
function saveLocal(){localStorage.setItem(user?"phoneBillManagerFirebase:"+user.uid:"phoneBillManagerFirebaseLocal",JSON.stringify(data));}
function toast(message){const el=document.createElement("div");el.textContent=message;el.style.cssText="position:fixed;right:20px;bottom:20px;background:#111;color:#fff;padding:12px 16px;border-radius:10px;z-index:9999;box-shadow:0 4px 18px rgba(0,0,0,.25);font:14px system-ui,sans-serif";document.body.appendChild(el);setTimeout(()=>el.remove(),2200);}
function deviceLabel(l){if(l.device!==undefined)return String(l.device||"");const n=String(l.note||"").trim();if(/^(iphone|ipad|android|samsung|galaxy|pixel|tablet|apple watch|smartwatch|phone|hotspot)\b/i.test(n))return n;const known={"4048843616":"iPhone","4702301700":"iPad","4709412347":"iPhone","7702627195":"iPhone","4049012144":"iPhone","4704172800":"iPhone","4706318158":"iPhone","4703796715":"iPad"};return known[String(l.number).replace(/\D/g,"")]||"";}
function lineAmount(line,m){
  const amounts=line.monthlyAmounts||line.amounts||{};
  return Number(Object.prototype.hasOwnProperty.call(amounts,m)?amounts[m]:line.bill||0);
}
function months(){
  const s=new Set();
  data.lines.forEach(l=>Object.keys(l.monthlyAmounts||l.amounts||{}).forEach(m=>s.add(m)));
  Object.keys(data.billCharges||{}).forEach(m=>s.add(m));
  data.transactions.forEach(t=>{if(t.date)s.add(t.date.slice(0,7));});
  s.add(new Date().toISOString().slice(0,7));
  return [...s].filter(Boolean).sort();
}
function lineForPerson(personId){return data.lines.filter(l=>l.personId===personId);}
function lineBreakdown(lineId){
  const line=data.lines.find(l=>l.id===lineId);
  if(!line)return [];
  const bills=months().map(m=>({month:m,billed:lineAmount(line,m),paid:0,balance:0}));
  const txs=data.transactions.filter(t=>t.lineId===lineId||( !line.personId && t.personId===line.personId )).slice().sort((a,b)=>String(a.date||"").localeCompare(String(b.date||""))||String(a.id).localeCompare(String(b.id)));
  let i=0;
  for(const t of txs){
    let rem=Math.max(0,Number(t.amount)||0);
    while(rem>0&&i<bills.length){
      const open=Math.max(0,bills[i].billed-bills[i].paid);
      if(open>0){const use=Math.min(open,rem);bills[i].paid+=use;rem-=use;}
      if(bills[i].paid>=bills[i].billed)i++;
      else break;
    }
  }
  bills.forEach(x=>x.balance=Math.max(0,x.billed-x.paid));
  return bills;
}
function buildPersonAllocations(personId){
  const lines=lineForPerson(personId);
  const bills=[];
  months().forEach(m=>{
    lines.forEach(l=>{const adjustment=sharedCharges(m).filter(x=>x.lines).flatMap(splitCharge).filter(a=>a.id===l.id).reduce((s,a)=>s+cents(a.amount),0);bills.push({lineId:l.id,month:m,billed:(cents(lineAmount(l,m))+adjustment)/100,paid:0});});
    const amount=sharedCharges(m).filter(x=>!x.lines).flatMap(splitCharge).filter(a=>a.id===personId).reduce((s,a)=>s+cents(a.amount),0);if(amount)bills.push({lineId:null,month:m,billed:amount/100,paid:0});
  });
  const txs=data.transactions.filter(t=>t.personId===personId || (t.lineId && lines.some(l=>l.id===t.lineId)));
  const sources=[...bills.filter(b=>b.billed<0).map(b=>({date:b.month,credit:true,left:-cents(b.billed)})),...txs.slice().sort((a,b)=>String(a.date).localeCompare(String(b.date))).map(t=>({date:t.date,left:Math.max(0,cents(t.amount))}))];let pool=sources.reduce((s,t)=>s+t.left,0),si=0;
  for(const b of bills){const charge=Math.max(0,cents(b.billed));const use=Math.min(charge,pool);pool-=use;b.applied=[];let rem=use;while(rem>0&&si<sources.length){const t=sources[si],n=Math.min(rem,t.left);if(n)b.applied.push({date:t.date,credit:!!t.credit,amount:n/100});t.left-=n;rem-=n;if(!t.left)si++;}b.paid=use/100;b.balance=(charge-use)/100;}
  bills.availableCredit=pool/100;return bills;
}
function availableCredit(id){return buildPersonAllocations(id).availableCredit||0;}

function breakdown(personId){
  const alloc=buildPersonAllocations(personId);
  return months().map(m=>{
    const rows=alloc.filter(x=>x.month===m);
    const billed=rows.reduce((s,x)=>s+x.billed,0);
    const paid=(rows.reduce((s,x)=>s+cents(x.paid),0)-rows.reduce((s,x)=>s+Math.max(0,-cents(x.billed)),0))/100;
    return {month:m,billed,paid,balance:rows.reduce((s,x)=>s+x.balance,0)};
  });
}
function balance(id){return breakdown(id).reduce((s,x)=>s+x.balance,0);}
function lineDue(id){
  const line=data.lines.find(l=>l.id===id);
  if(!line)return 0;
  if(line.personId){
    return buildPersonAllocations(line.personId).filter(x=>x.lineId===id).reduce((s,x)=>s+x.balance,0);
  }
  return lineBreakdown(id).reduce((s,x)=>s+x.balance,0);
}
function totalDue(){
  return data.people.reduce((s,p)=>s+balance(p.id),0)+data.lines.filter(l=>!l.personId).reduce((s,l)=>s+lineDue(l.id),0);
}


function setOptions(el,items,first){const old=el.value;el.replaceChildren(new Option(first,""),...items.map(([v,l])=>new Option(l,v)));if([...el.options].some(o=>o.value===old))el.value=old;}
function renderOverview(){
 const select=$("overviewMonth");setOptions(select,months().slice().reverse().map(m=>[m,m]),"All Time");const m=select.value;
 const rows=[...data.people.flatMap(p=>buildPersonAllocations(p.id)),...data.lines.filter(l=>!l.personId).flatMap(l=>lineBreakdown(l.id))].filter(x=>!m||x.month===m);
 const due=rows.reduce((s,x)=>s+x.balance,0);
 $("statDue").textContent=money(due);$("statDue").className=due>.005?"balance-due":"balance-paid";
 const balances=data.people.map(p=>({key:"p:"+p.id,history:breakdown(p.id),name:p.name,credit:!m?availableCredit(p.id):0,special:buildPersonAllocations(p.id).filter(x=>!m||x.month===m).reduce((s,x)=>s+specialDue(x),0),due:breakdown(p.id).filter(x=>!m||x.month===m).reduce((s,x)=>s+x.balance,0)}));
 data.lines.filter(l=>!l.personId).forEach(l=>balances.push({key:"l:"+l.id,history:lineBreakdown(l.id),name:l.number+" (unassigned)",due:lineBreakdown(l.id).filter(x=>!m||x.month===m).reduce((s,x)=>s+x.balance,0)}));
 const expanded=new Set([...$("outstandingList").querySelectorAll("details[open]")].map(x=>x.dataset.balanceKey));
 $("outstandingList").innerHTML=balances.sort((a,b)=>b.due-a.due).map(p=>{
 const history=p.history.filter(x=>(!m||x.month===m)&&(cents(x.billed)||cents(x.paid)||cents(x.balance)));
 return '<details class="owner-group dashboard-owner" data-balance-key="'+esc(p.key)+'" '+(expanded.has(p.key)?"open":"")+'><summary><strong>'+esc(p.name)+'</strong><span class="balance-split">Verizon '+money(Math.max(0,p.due-(p.special||0)))+' · Special '+money(Math.min(p.due,p.special||0))+(p.credit&&p.due>.005?' · Available credit '+money(p.credit):'')+'</span><b class="'+(p.due>.005?"balance-due":"balance-paid")+'">'+(p.due>.005?'−'+money(p.due):p.credit>.005?'+'+money(p.credit):money(0))+'</b></summary><div class="owner-lines">'+(history.length?'<div class="compact-month-table"><div class="compact-month-head"><span>Month</span><span>Billed</span><span>Settled</span><span>Due</span></div>'+history.map(x=>'<div class="compact-month-row"><b>'+esc(new Date(x.month+'-01T00:00:00Z').toLocaleDateString("en-US",{month:"long",year:"numeric",timeZone:"UTC"}))+'</b><span class="'+(x.billed<0?'balance-paid':'')+'">'+(x.billed<0?'+'+money(Math.abs(x.billed)):money(x.billed))+'</span><span>'+money(x.paid)+'</span><b class="'+(x.balance>.005?'balance-due':'balance-paid')+'">'+money(x.balance)+'</b></div>').join("")+'</div>':'')+(history.length?'':'<p>No billing activity for this period.</p>')+'<small>Settled = payments and credits applied, net of credits issued that month. Negative amounts indicate net credits transferred.</small>'+'</div></details>';
 }).join("")||'<div class="empty">No people or unassigned lines yet.</div>';
}
$("exportStatementBtn").onclick=chooseStatement;
function chooseStatement(){
 const d=document.createElement("dialog");d.className="statement-config";
 const check=(name,value,label)=>'<label class="statement-check"><input type="checkbox" name="'+name+'" value="'+esc(value)+'">'+esc(label)+'</label>';
 d.innerHTML='<form><h3>Configure Statement</h3><div class="head"><strong>People &amp; phone lines</strong><button type="button" class="secondary" data-all>Select all</button></div>'+data.people.map(p=>'<fieldset>'+check("person",p.id,p.name)+lineForPerson(p.id).map(l=>check("line",l.id,[l.number,l.userName,deviceLabel(l)].filter(Boolean).join(" · "))).join("")+'</fieldset>').join("")+'<label>Billing period<select name="period"><option value="all">All available months</option><option value="latest">Latest billing month</option><option value="custom">Select specific months</option></select></label><div data-months hidden>'+months().map(m=>check("month",m,new Date(m+"-01T12:00:00").toLocaleDateString("en-US",{month:"long",year:"numeric"}))).join("")+'</div><strong>Include in statement</strong>'+check("section","payments","Payment dates and amounts")+check("section","status","Payment status and outstanding amounts")+check("section","summary","Statement summary")+'<label>Statement format<select name="mode"><option value="combined">One combined statement</option><option value="person">Separate statement for each person</option><option value="line">Separate statement for each phone line</option></select></label><div class="actions"><button type="button" class="secondary" data-cancel>Cancel</button><button>Preview Statement</button></div></form>';
 document.body.append(d);const f=d.querySelector("form"),q=n=>[...f.querySelectorAll('[name="'+n+'"]')],lines=q("line"),persons=q("person");q("section").forEach(x=>x.checked=true);q("month").forEach(x=>x.checked=true);
 const all=f.querySelector("[data-all]");
 const active=()=>lines.find(x=>x.checked)?.closest("fieldset")||null;
 const refresh=()=>{const group=active();persons.forEach(x=>{const field=x.closest("fieldset"),ls=[...field.querySelectorAll('[name="line"]')];field.disabled=!!group&&field!==group;field.classList.toggle("statement-locked",field.disabled);x.checked=ls.length>0&&ls.every(l=>l.checked);x.indeterminate=ls.some(l=>l.checked)&&!x.checked;});const eligible=group?lines.filter(x=>x.closest("fieldset")===group):[];all.disabled=!group;all.textContent=eligible.length&&eligible.every(x=>x.checked)?"Clear all":"Select all";};
 persons.forEach(x=>x.onchange=()=>{x.closest("fieldset").querySelectorAll('[name="line"]').forEach(l=>l.checked=x.checked);refresh();});lines.forEach(x=>x.onchange=refresh);all.onclick=()=>{const group=active();if(!group)return;const eligible=lines.filter(x=>x.closest("fieldset")===group),v=!eligible.every(x=>x.checked);eligible.forEach(x=>x.checked=v);refresh();};refresh();f.elements.period.onchange=()=>f.querySelector("[data-months]").hidden=f.elements.period.value!=="custom";f.querySelector("[data-cancel]").onclick=()=>d.close();d.onclose=()=>d.remove();
 f.onsubmit=e=>{e.preventDefault();const ids=lines.filter(x=>x.checked).map(x=>x.value),owners=data.people.filter(p=>lineForPerson(p.id).some(l=>ids.includes(l.id))).map(p=>p.id),period=f.elements.period.value,ms=period==="all"?null:period==="latest"?months().slice().sort().slice(-1):q("month").filter(x=>x.checked).map(x=>x.value),sections=q("section").filter(x=>x.checked).map(x=>x.value);if(owners.length>1){alert("Select phone lines belonging to one person only.");return;}if(!ids.length||ms&&!ms.length){alert("Select at least one phone line and billing month.");return;}const mode=f.elements.mode.value,jobs=mode==="combined"?[[owners,ids]]:mode==="person"?owners.map(id=>[[id],ids.filter(l=>lineForPerson(id).some(x=>x.id===l))]):ids.map(l=>[[data.lines.find(x=>x.id===l).personId],[l]]);d.close();const run=()=>{const j=jobs.shift();if(j)exportPersonStatement(j[0],j[1],jobs.length?run:null,{ms,sections});};run();};d.showModal();
}
async function exportPersonStatement(ids,selected=null,next=null,options={}){
 const owners=(Array.isArray(ids)?ids:[ids]).map(id=>data.people.find(p=>p.id===id)).filter(Boolean);if(!owners.length)return;
 const p={name:owners.length===1?owners[0].name:"Multiple people"};
 const lines=owners.flatMap(o=>lineForPerson(o.id)).filter(l=>!selected||selected.includes(l.id));
 const full=owners.every(o=>lineForPerson(o.id).every(l=>lines.some(x=>x.id===l.id))),partial=!full||!!options.ms;
 const sections=options.sections||["payments","status","summary"],showPayments=sections.includes("payments"),showStatus=sections.includes("status"),showSummary=sections.includes("summary");
 const alloc=owners.flatMap(o=>buildPersonAllocations(o.id).filter(a=>a.lineId?lines.some(l=>l.id===a.lineId):lineForPerson(o.id).every(l=>lines.some(x=>x.id===l.id))).map(a=>({...a,lineId:a.lineId||"account:"+o.id}))).filter(a=>!options.ms||options.ms.includes(a.month));
 const history=alloc;const sum=k=>alloc.reduce((s,x)=>s+cents(x[k]),0)/100;
 const charges=alloc.reduce((s,x)=>s+Math.max(0,cents(x.billed)),0)/100,credits=alloc.reduce((s,x)=>s+Math.max(0,-cents(x.billed)),0)/100;
 const receipts=data.transactions.filter(t=>(owners.some(o=>o.id===t.personId)||lines.some(l=>l.id===t.lineId))&&cents(t.amount)>0).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
 const payments=partial?alloc.flatMap(a=>a.applied||[]).filter(t=>!t.credit).reduce((s,t)=>s+cents(t.amount),0)/100:receipts.reduce((s,t)=>s+cents(t.amount),0)/100;
 const month=m=>new Date(m+"-01T00:00:00Z").toLocaleDateString("en-US",{month:"long",year:"numeric",timeZone:"UTC"});
 const billed=n=>n<0?"+"+money(-n):money(n);
 const dialog=document.createElement("dialog");dialog.classList.add("statement-print-dialog");dialog.style.cssText="position:fixed;inset:0;margin:0;width:100%;max-width:none;height:100%;max-height:none;box-sizing:border-box;background:white;color:#222;border:0;padding:0;overflow:auto";
 const bar=document.createElement("div");bar.classList.add("statement-print-toolbar");bar.style.cssText="position:sticky;top:0;background:white;padding:calc(12px + env(safe-area-inset-top)) 16px 12px;display:flex;gap:10px;z-index:1;border-bottom:1px solid #ddd";
 const back=document.createElement("button"),share=document.createElement("button"),save=document.createElement("button");back.textContent="Back to Dashboard";share.textContent="Share PDF";save.textContent="Save PDF";bar.style.flexWrap="wrap";bar.append(back,save,share);if(next){const b=document.createElement("button");b.textContent="Next statement";b.onclick=()=>{dialog.close();next();};bar.append(b);}
 const body=document.createElement("div");body.style.cssText="padding:20px 16px calc(24px + env(safe-area-inset-bottom));font:14px system-ui,sans-serif";
 const fmt=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n);
 const columns=lines.map(l=>({id:l.id,number:l.number,note:[l.userName,deviceLabel(l)].filter(Boolean).join(' · ')}));for(const o of owners)if(alloc.some(a=>a.lineId==="account:"+o.id&&cents(a.billed)))columns.push({id:"account:"+o.id,number:"Account",note:o.name});
 const statementMonths=[...new Set([...history.filter(h=>cents(h.billed)||cents(h.paid)||cents(h.balance)).map(h=>h.month),...(options.ms||[]),...alloc.filter(a=>cents(a.billed)).map(a=>a.month),...(!partial?receipts.map(t=>String(t.date||"").slice(0,7)):[])])].sort();const rows=statementMonths.map(m=>({month:m,receipts:!showPayments?[]:partial?alloc.filter(a=>a.month===m).flatMap(a=>a.applied||[]):receipts.filter(t=>String(t.date||"").slice(0,7)===m),cells:columns.map(l=>{const a=alloc.find(x=>x.month===m&&x.lineId===l.id);return {billed:a?.billed||0,paid:a?.paid||0,balance:a?.balance||0};})}));
 const netBalance=partial?sum("balance"):owners.length>1?sum("balance"):(cents(charges)-cents(credits)-cents(payments))/100;const summary=[["Total billed",fmt((cents(charges)-cents(credits))/100)],[partial||owners.length>1?"Net settled":"Total paid",fmt(partial||owners.length>1?sum("billed")-sum("balance"):payments)],[netBalance<0?"Available credit":netBalance===0?"Paid in full":"Remaining balance",fmt(Math.abs(netBalance))]];
 body.classList.add("statement-print-pages");body.style.cssText="padding:8px 0 calc(16px + env(safe-area-inset-bottom));background:#eee";
 const printStyle=document.createElement("style");printStyle.textContent=`@media print { @page { size: letter portrait; margin: 0; } html,body { margin:0!important; padding:0!important; width:auto!important; height:auto!important; overflow:visible!important; background:white!important; } body > :not(.statement-print-dialog) { display:none!important; } .statement-print-dialog { position:static!important; inset:auto!important; display:block!important; margin:0!important; padding:0!important; width:100%!important; height:auto!important; max-height:none!important; max-width:none!important; overflow:visible!important; border:0!important; box-shadow:none!important; } .statement-print-dialog::backdrop { display:none!important; } .statement-print-toolbar { display:none!important; } .statement-print-pages { padding:0!important; margin:0!important; background:white!important; } .statement-print-pages > svg { display:block!important; width:8.5in!important; height:11in!important; max-width:none!important; margin:0!important; break-inside:avoid; break-after:page; print-color-adjust:exact; -webkit-print-color-adjust:exact; } .statement-print-pages > svg:last-child { break-after:auto; } }`;dialog.append(printStyle,bar,body);document.body.append(dialog);dialog.addEventListener("close",()=>dialog.remove());back.onclick=()=>dialog.close();dialog.showModal();
 const logo=document.querySelector('.app-brand-logo');let logoHex='';try{await logo.decode();const cv=document.createElement('canvas');cv.width=cv.height=96;const ctx=cv.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,96,96);ctx.drawImage(logo,0,0,96,96);const rgba=ctx.getImageData(0,0,96,96).data;for(let i=0;i<rgba.length;i+=4)for(let j=0;j<3;j++)logoHex+=rgba[i+j].toString(16).padStart(2,'0');}catch(e){console.warn('Statement logo unavailable',e);}
 // Build a self-contained, paginated PDF using standard PDF fonts.
 function makePDF(){
 const clean=s=>String(s).normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^\x20-\x7e]/g,"-").replace(/[\\()]/g,"\\$&");
 const pages=[],visualPages=[];let cmds=[],visual=[],y=0;const pageLimit=12,rowHeight=24,red="0.73 0.11 0.11",gray="0.42 0.42 0.42",ink="0.12 0.12 0.12",balanceColor=netBalance>0?red:"0.09 0.44 0.27";
 const width=(s,size,bold)=>{const widths={" ":278,"$":556,",":278,".":278,"-":333,":":278,"I":278,"i":222,"l":222,"m":833,"w":722,"M":833,"W":944};return [...String(s)].reduce((n,ch)=>n+(widths[ch]||(/[0-9]/.test(ch)?556:/[A-Z]/.test(ch)?667:556)),0)*size/1000;};
 const put=(s,x,yy,size=11,bold=false,color=ink,right=false)=>{const t=String(s);visual.push({type:"text",s:t,x,y:792-yy,size,bold,color,right});cmds.push("BT /"+(bold?"F2":"F1")+" "+size+" Tf "+color+" rg 1 0 0 1 "+(right?x-width(t,size,bold):x)+" "+yy+" Tm ("+clean(t)+") Tj ET");};
 const line=(x1,y1,x2,y2,color="0.86 0.86 0.86",w=.6)=>{visual.push({type:"line",x1,x2,y1:792-y1,y2:792-y2,color,w});cmds.push(color+" RG "+w+" w "+x1+" "+y1+" m "+x2+" "+y2+" l S");};
 const rect=(x,yy,w,h,color)=>{visual.push({type:"rect",x,y:792-yy-h,w,h,color});cmds.push(color+" rg "+x+" "+yy+" "+w+" "+h+" re f");};
 const roundedRect=(x,yy,w,h,color,r=9,outline=false)=>{visual.push({type:"rect",x,y:792-yy-h,w,h,color,r,outline});const k=r*.55228475,X=x+w,Y=yy+h;cmds.push(color+(outline?" RG .7 w ":" rg ")+(x+r)+" "+yy+" m "+(X-r)+" "+yy+" l "+(X-r+k)+" "+yy+" "+X+" "+(yy+r-k)+" "+X+" "+(yy+r)+" c "+X+" "+(Y-r)+" l "+X+" "+(Y-r+k)+" "+(X-r+k)+" "+Y+" "+(X-r)+" "+Y+" c "+(x+r)+" "+Y+" l "+(x+r-k)+" "+Y+" "+x+" "+(Y-r+k)+" "+x+" "+(Y-r)+" c "+x+" "+(yy+r)+" l "+x+" "+(yy+r-k)+" "+(x+r-k)+" "+yy+" "+(x+r)+" "+yy+" c h "+(outline?"S":"f"));};
 const header=()=>{
 if(logoHex){visual.push({type:"image",x:48,y:25,w:28,h:28});cmds.push("q 28 0 0 28 48 739 cm BI /W 96 /H 96 /CS /RGB /BPC 8 /F /AHx ID "+logoHex+"> EI Q");}
 put("Phone Bill Manager",84,755,16,true,ink);put("Personal billing statement",84,742,9,false,gray);put("ISSUED ON",564,757,8,false,gray,true);put(new Date().toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"}),564,742,10,true,ink,true);line(48,729,564,729,ink,1);
 put("BILLED TO",48,710,8,false,gray);put(p.name,48,690,19,true);roundedRect(384,650,180,67,netBalance>0?"0.99 0.94 0.94":"0.94 0.97 0.94",7);roundedRect(384,650,180,67,netBalance>0?"0.94 0.81 0.81":"0.81 0.90 0.81",7,true);const centered=(s,yy,size,bold,color)=>put(s,474-width(s,size,bold)/2,yy,size,bold,color);centered(netBalance<0?"AVAILABLE CREDIT":"OUTSTANDING BALANCE",697,8,true,balanceColor);centered(fmt(Math.abs(netBalance)),670,24,true,balanceColor);
 let yy=675;for(const l of lines){const s=[l.number,l.userName,deviceLabel(l)].filter(Boolean).join(" - ");let shown=s;while(width(shown,8,false)>322&&shown.length>1)shown=shown.slice(0,-1);put(shown===s?s:shown.slice(0,-3)+"...",48,yy,8,false,gray);yy-=12;}y=Math.min(630,yy-8);put("Billing history",48,y,11,true);y-=20;};
 const finish=()=>{pages.push(cmds);visualPages.push(visual);cmds=[];visual=[];};
 const green="0.09 0.44 0.27",pale="0.99 0.94 0.94",head="0.94 0.93 0.90";
 const groups=[];for(let i=0;i<columns.length;i+=3)groups.push(columns.slice(i,i+3));if(!groups.length)groups.push([]);
 const num=n=>Number(n).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
 const rowSize=r=>Math.max(r.cells.some(a=>cents(a.balance)>0)?40:25,r.receipts.length*12+9);
 const chunks=[];let chunkRows=[],used=0;for(const r of rows){for(let i=0;i<Math.max(1,r.receipts.length);i+=24){const part={...r,receipts:r.receipts.slice(i,i+24),continuation:i>0,cells:i>0?r.cells.map(()=>({billed:0,paid:0,balance:0})):r.cells};const h=rowSize(part);if(chunkRows.length>=12||used+h>Math.max(160,Math.min(400,445-lines.length*12))){chunks.push(chunkRows);chunkRows=[];used=0;}chunkRows.push(part);used+=h;}}if(chunkRows.length||!chunks.length)chunks.push(chunkRows);
 for(const chunk of chunks){for(let g=0;g<groups.length;g++){const cols=groups[g],lastGroup=g===groups.length-1;header();const paymentLabel=t=>{const dt=new Date(String(t.date||"").slice(0,10)+"T00:00:00Z");return t.credit?"Credit "+t.date:Number.isNaN(dt.getTime())?String(t.date||""):dt.toLocaleDateString("en-US",{month:"short",day:"2-digit",timeZone:"UTC"});},pw=lastGroup&&showPayments?Math.max(88,width(partial?"Payments applied":"Payments received",8,true)+14,...chunk.flatMap(r=>r.receipts.map(t=>width(paymentLabel(t),8,false)+width(num(t.amount),8,true)+22))):0,mw=65,bw=57,w=(516-mw-bw-pw)/Math.max(1,cols.length),right=i=>48+mw+bw+w*(i+1)-6,br=48+mw+bw-6,tableTop=y+15;
 roundedRect(48,y-14,516,29,head,6);rect(48,y-14,516,15,head);put("Month",54,y-3,8,true);cols.forEach((l,i)=>{put(l.number,right(i),y+3,8,true,ink,true);put(String(l.note).slice(0,Math.max(18,Math.floor((w-10)/3.8))),right(i),y-8,7.5,false,gray,true);});put(lastGroup?"Billed":"Subtotal",br,y-3,8,true,ink,true);if(lastGroup&&showPayments)put(partial?"Payments applied":"Payments received",564-pw+7,y-3,8,true);y-=14;
 const totals=r=>{const cs=lastGroup?r.cells:cols.map(l=>r.cells[columns.indexOf(l)]);return {billed:cs.reduce((s,a)=>s+cents(a.billed),0)/100,balance:cs.reduce((s,a)=>s+cents(a.balance),0)/100};};
 for(const r of chunk){const cells=cols.map(l=>r.cells[columns.indexOf(l)]),total=totals(r),rh=rowSize(r),bottom=y-rh,center=y-rh/2;put(new Date(r.month+"-01T00:00:00Z").toLocaleDateString("en-US",{month:"short",year:"numeric",timeZone:"UTC"})+(r.continuation?" *":""),54,center-3,8,false);
 cells.forEach((a,i)=>{const x=right(i),due=showStatus&&cents(a.balance)>0;if(r.continuation)return;if(due){rect(48+mw+bw+w*i,bottom,w,rh,pale);put(num(a.billed),x,center+9,9,true,ink,true);const s=num(a.balance)+" due",sw=width(s,7.5,true)+8;roundedRect(x-sw,center-7,sw,11,"0.97 0.86 0.86",5);put(s,x-4,center-4,7.5,true,red,true);if(cents(a.paid)>0)put(num(a.paid)+" settled",x,center-15,7.5,false,green,true);}else{put(num(a.billed),x,center-3,9,true,ink,true);if(showStatus&&cents(a.billed)!==0){const cx=48+mw+bw+w*i+5;line(cx,center,cx+2,center-2,green,1);line(cx+2,center-2,cx+6,center+3,green,1);}}});
 if(!r.continuation){put(num(total.billed),br,center-3,9,true,ink,true);}if(lastGroup&&showPayments){if(!r.receipts.length)put("-",564-pw+7,center-3,8,false,gray);r.receipts.forEach((t,j)=>{const dt=new Date(String(t.date||"").slice(0,10)+"T00:00:00Z"),label=Number.isNaN(dt.getTime())?String(t.date||""):dt.toLocaleDateString("en-US",{month:"short",day:"2-digit",timeZone:"UTC"}),yy=center+(r.receipts.length-1)*6-j*12-3;put(t.credit?"Credit "+t.date:label,564-pw+7,yy,8,false,gray);put(num(t.amount),558,yy,8,true,green,true);});}line(48,bottom,564,bottom);y=bottom;}
 y-=15;roundedRect(48,y-9,516,24,head,6);rect(48,y+3,516,12,head);put("Total",54,y,9,true);cols.forEach((l,i)=>put(num(chunk.reduce((s,r)=>s+cents(r.cells[columns.indexOf(l)].billed),0)/100),right(i),y,9,true,ink,true));put(num(chunk.reduce((s,r)=>s+cents(totals(r).billed),0)/100),br,y,9,true,ink,true);if(lastGroup&&showPayments)put(num(chunk.reduce((s,r)=>s+r.receipts.reduce((n,t)=>n+cents(t.amount),0),0)/100),558,y,8,true,green,true);roundedRect(48,y-9,516,tableTop-y+9,"0.85 0.85 0.83",6,true);y-=23;
 line(49,y+2,51,y,green,1);line(51,y,55,y+5,green,1);put("Settled in full     Negative amounts are credits     All amounts in USD",59,y,8,false,gray);y-=14;put(partial?"Credits allocated first, then dated payments, to oldest charges.":"Payments and billing credits applied to oldest charges first.",48,y,8,false,gray);y-=12;
 if(showSummary&&chunk===chunks[chunks.length-1]&&lastGroup){if(y<105){finish();header();}const sx=300,ex=564;y-=12;summary.slice(0,2).forEach(([k,v])=>{put(k,sx,y,11,false,ink);put(v,ex,y,11,false,ink,true);y-=19;});line(sx,y+8,ex,y+8,gray,0.7);y-=10;put(summary[2][0],sx,y,13,true,balanceColor);put(summary[2][1],ex,y,17,true,balanceColor,true);}finish();}}
 for(let i=0;i<pages.length;i++){cmds=pages[i];visual=visualPages[i];put("Page "+(i+1)+" of "+pages.length,564,24,9,false,gray,true);pages[i]=cmds.join("\n");}
 const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids ["+pages.map((_,i)=>(5+i*2)+" 0 R").join(" ")+"] /Count "+pages.length+" >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"];
 pages.forEach((s,i)=>{objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents "+(6+i*2)+" 0 R >>","<< /Length "+s.length+" >>\nstream\n"+s+"\nendstream");});
 let pdf="%PDF-1.4\n",offsets=[0];objects.forEach((o,i)=>{offsets.push(pdf.length);pdf+=(i+1)+" 0 obj\n"+o+"\nendobj\n";});const xref=pdf.length;pdf+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
 for(const page of visualPages){const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");svg.setAttribute("viewBox","0 0 612 792");svg.setAttribute("role","img");svg.setAttribute("aria-label","Bill statement page");svg.style.cssText="display:block;width:100%;max-width:816px;height:auto;margin:0 auto 8px;background:white";for(const item of page){const el=document.createElementNS(ns,item.type);const color="rgb("+(item.color||"0 0 0").split(" ").map(n=>Math.round(Number(n)*255)).join(",")+")";const attrs=item.type==="image"?{x:item.x,y:item.y,width:item.w,height:item.h,href:logo.currentSrc||logo.src}:item.type==="rect"?{x:item.x,y:item.y,width:item.w,height:item.h,rx:item.r||0,fill:item.outline?"none":color,stroke:item.outline?color:"none","stroke-width":.7}:item.type==="line"?{x1:item.x1,x2:item.x2,y1:item.y1,y2:item.y2,stroke:color,"stroke-width":item.w}:{x:item.x,y:item.y,"font-family":"Helvetica, Arial, sans-serif","font-size":item.size,"font-weight":item.bold?"bold":"normal","text-anchor":item.right?"end":"start",fill:color};for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);if(item.type==="text")el.textContent=item.s;svg.append(el);}body.append(svg);}
 return new File([pdf],"Bill-"+p.name.replace(/[^a-zA-Z0-9_-]/g,"-")+(partial?"-"+lines.map(l=>l.number.replace(/\D/g,"")).join("-"):"")+".pdf",{type:"application/pdf"});
 }
 let file;try{file=makePDF();}catch(e){console.error("Statement rendering failed",e);body.textContent="Unable to render statement. Please return to the dashboard and try again.";share.disabled=true;save.disabled=true;return;}save.onclick=()=>{const url=URL.createObjectURL(file),a=document.createElement("a");a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);};share.onclick=async()=>{try{if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file],title:"Bill statement"});return;}const url=URL.createObjectURL(file),a=document.createElement("a");a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(e){if(e.name!=="AbortError")alert("Unable to share PDF. Please try again.");}};

}
const txExpanded=new Map();
function txMonthLabel(m){return /^\d{4}-\d{2}$/.test(m)?new Date(m+"-01T12:00:00").toLocaleDateString("en-US",{month:"long",year:"numeric"}):"Unknown date";}
function renderTransactions(){
 setOptions($("txPerson"),data.people.slice().sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:"base"})).map(p=>["p:"+p.id,p.name]),"All people");
 setOptions($("txMonth"),[...new Set(data.transactions.map(t=>String(t.date||"").slice(0,7)).filter(Boolean))].sort().reverse().map(m=>[m,txMonthLabel(m)]),"All months");
 const target=$("txPerson").value,m=$("txMonth").value;
 const tx=data.transactions.filter(t=>(!m||String(t.date||"").startsWith(m))&&(!target||target==="p:"+t.personId||target==="l:"+t.lineId||(target.startsWith("p:")&&data.lines.some(l=>l.id===t.lineId&&"p:"+l.personId===target)))).slice().sort((a,b)=>String(b.date||"").localeCompare(String(a.date||"")));
 $("txCount").textContent=tx.length+" transaction(s)";$("txTotal").textContent=money(tx.reduce((s,t)=>s+Number(t.amount||0),0));
 const groups=new Map();for(const t of tx){const key=String(t.date||"").slice(0,7);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(t);}
 $("transactionList").innerHTML=[...groups].map(([key,items],i)=>`<details class="tx-group" data-tx-month="${esc(key)}" ${(txExpanded.get(key)??false)?"open":""}><summary><span><strong>${esc(txMonthLabel(key))}</strong><small>${items.length} payment${items.length===1?"":"s"}</small></span><b class="balance-paid">${money(items.reduce((s,t)=>s+Number(t.amount||0),0))}</b><span class="tx-chevron" aria-hidden="true"></span></summary><div class="tx-items">${items.map(t=>{const line=data.lines.find(l=>l.id===t.lineId),person=data.people.find(p=>p.id===(t.personId||line?.personId));return '<div class="transaction-row"><div><strong>'+esc(person?.name||line?.number||"Unassigned")+'</strong><small>'+esc(t.date||"")+' · '+esc(t.description||"Payment")+(line?" · "+esc(line.number):"")+'</small></div><b class="balance-paid">'+money(t.amount)+'</b><button type="button" class="secondary tx-edit" data-edit-tx="'+esc(t.id)+'" aria-label="Edit transaction" title="Edit transaction"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 5 5-12 12-6 1 1-6Z"/><path d="m14 5 5 5"/></svg></button><button class="danger" data-delete-tx="'+esc(t.id)+'" aria-label="Delete transaction">×</button></div>';}).join("")}</div></details>`).join("")||'<div class="empty">No transactions match this filter.</div>';
 $("transactionList").querySelectorAll(".tx-group").forEach(d=>d.addEventListener("toggle",()=>{if(d.isConnected)txExpanded.set(d.dataset.txMonth,d.open);}));
 $("transactionList").querySelectorAll("[data-edit-tx]").forEach(b=>b.onclick=()=>openTx(b.dataset.editTx));
 $("transactionList").querySelectorAll("[data-delete-tx]").forEach(b=>b.onclick=()=>delTx(b.dataset.deleteTx));
}
$("overviewMonth").onchange=renderOverview;$("txPerson").onchange=renderTransactions;$("txMonth").onchange=renderTransactions;
document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{document.querySelectorAll("[data-tab]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));document.querySelectorAll(".tab-panel").forEach(p=>p.hidden=p.id!=="panel-"+b.dataset.tab);if(b.dataset.tab==="transactions"){txExpanded.clear();renderTransactions();}window.scrollTo(0,0);});


const cents=v=>Math.round(Number(v)*100);
let billDraftDirty=false,billDraftRevision=null,billLoadedMonth="";

function sharedCharges(m){return (data.billCharges||{})[m]||[];}
function chargeAllocation(x){
 const ids=[...new Set(x.lines||x.people||[])].sort(),v=cents(x.amount),fixed=x.customAmounts||{};
 if(!ids.length||!Number.isFinite(v))return {error:"Select lines and enter an amount",rows:[]};
 const manual=ids.filter(id=>Object.hasOwn(fixed,id)),auto=ids.filter(id=>!Object.hasOwn(fixed,id));
 if(manual.some(id=>!Number.isFinite(Number(fixed[id]))))return {error:"Enter valid custom amounts",rows:[]};
 const remaining=v-manual.reduce((s,id)=>s+cents(fixed[id]),0),abs=Math.abs(remaining),sign=Math.sign(remaining);
 if(!auto.length&&remaining!==0)return {error:"Custom amounts must add up to the total; leave a field blank to split the remainder",rows:[]};
 return {rows:ids.map(id=>({id,amount:Object.hasOwn(fixed,id)?cents(fixed[id])/100:sign*(Math.floor(abs/auto.length)+(auto.indexOf(id)<abs%auto.length?1:0))/100}))};
}
function splitCharge(x){return chargeAllocation(x).rows;}
function sharedFor(m,id){return sharedCharges(m).reduce((sum,x)=>sum+splitCharge(x).filter(a=>x.lines?data.lines.find(l=>l.id===a.id)?.personId===id:a.id===id).reduce((s,a)=>s+a.amount,0),0);}
function sharedLabel(x,id){if(x.lines){const l=data.lines.find(l=>l.id===id);return l?l.number+" · "+(data.people.find(p=>p.id===l.personId)?.name||"Unassigned"):"Unknown line";}return data.people.find(p=>p.id===id)?.name||"Unknown";}
function sharedTotal(m){return sharedCharges(m).reduce((s,x)=>s+Number(x.amount),0);}
function readSharedDraft(){return [...$("sharedRows").children].map(r=>({title:r.querySelector(".shared-title").value.trim(),amount:Number(r.querySelector(".shared-amount").value),[r.dataset.mode==="people"?"people":"lines"]:[...r.querySelectorAll(".shared-people input:checked")].map(i=>i.value),customAmounts:Object.fromEntries([...r.querySelectorAll(".shared-custom")].filter(i=>!i.disabled&&i.value!=="").map(i=>[i.dataset.line,Number(i.value)]))}));}
function addSharedRow(x={title:"",amount:"",lines:[]},expanded=false){
 const r=document.createElement("details");r.open=expanded;r.className="shared-entry";r.dataset.mode=x.lines?"lines":"people";
 r.innerHTML='<div class="filters"><label>Description<input required class="shared-title" value="'+esc(x.title)+'"></label><label>Amount<input required type="number" step="0.01" class="shared-amount" value="'+esc(x.amount)+'"></label></div><div class="shared-people">'+(x.lines?data.lines.filter(l=>l.personId||(x.lines||[]).includes(l.id)).map(l=>({id:l.id,name:sharedLabel(x,l.id)})):data.people).map(p=>'<label><input type="checkbox" value="'+esc(p.id)+'" '+((x.lines||x.people||[]).includes(p.id)?"checked":"")+'>'+esc(p.name)+'</label>').join("")+'</div><small class="shared-preview" hidden role="alert"></small><button type="button" class="secondary">Remove charge</button>';
 if(!x.lines){const convert=document.createElement("button");convert.type="button";convert.className="secondary";convert.textContent="Switch to line split";convert.onclick=()=>{const draft=readSharedDraft()[[...$("sharedRows").children].indexOf(r)];r.remove();addSharedRow({title:draft.title,amount:draft.amount,lines:[]},true);billDraftDirty=true;updateBillTotals();};r.append(convert);}if(x.lines){r.querySelector(".shared-people").classList.add("custom-split");for(const label of r.querySelectorAll(".shared-people label")){const check=label.querySelector("input");const field=document.createElement("input");field.type="number";field.step="0.01";field.className="shared-custom";field.dataset.line=check.value;field.placeholder="Auto";field.setAttribute("aria-label","Custom amount for "+label.textContent);field.value=x.customAmounts?.[check.value]??"";field.disabled=!check.checked;field.hidden=!check.checked;check.addEventListener("input",()=>{field.disabled=!check.checked;field.hidden=!check.checked;});label.append(field);}const hint=document.createElement("small");hint.textContent="Optional signed amounts (+ or −). Blank fields split the signed remainder equally.";r.querySelector(".shared-people").after(hint);}r.querySelector("button").onclick=()=>{r.remove();billDraftDirty=true;updateBillTotals();};const body=document.createElement("div");body.className="shared-card-body";while(r.firstChild)body.append(r.firstChild);const summary=document.createElement("summary");summary.className="shared-card-summary";summary.innerHTML='<span class="shared-card-copy"><strong class="shared-card-title"></strong><small class="shared-card-meta"></small></span><b class="shared-card-amount"></b><span class="shared-card-arrow" aria-hidden="true"></span>';r.append(summary,body);$("sharedRows").append(r);
}
$("addSharedBtn").onclick=()=>{addSharedRow(undefined,true);billDraftDirty=true;updateBillTotals();};
function sharedHistory(m){return sharedCharges(m).map(x=>'<div class="summary-row"><span><strong>'+esc(x.title)+'</strong><small>'+splitCharge(x).map(a=>esc(sharedLabel(x,a.id))+' '+money(a.amount)).join(" · ")+'</small></span><b>'+money(x.amount)+'</b></div>').join("");}

function billFingerprint(){return JSON.stringify([data.lines.map(l=>[l.id,l.personId,l.number,l.monthlyAmounts||l.amounts||{},l.bill,l.specialCharges||{}]),data.billCharges||{},data.billReferences||{},data.billDescriptions||{},data.people]);}
function updateBillTotals(){
 const shared=readSharedDraft();[...$("sharedRows").children].forEach((r,i)=>{const x=shared[i],allocation=chargeAllocation(x);r.querySelector(".shared-card-title").textContent=x.title||"New adjustment";r.querySelector(".shared-card-meta").textContent=(x.lines||x.people||[]).length+(x.lines?((x.lines.length===1)?" line":" lines"):((x.people||[]).length===1?" person":" people"))+((x.lines||x.people||[]).length>1?" · "+(Object.keys(x.customAmounts||{}).length?"Custom split":"Equal split"):"")+(allocation.error?" · Check allocation":"");const amount=r.querySelector(".shared-card-amount");amount.textContent=(x.amount>0?"+":"")+money(x.amount);amount.className="shared-card-amount "+(x.amount<0?"shared-credit":x.amount>0?"shared-debit":"");for(const field of r.querySelectorAll(".shared-custom")){const a=allocation.rows.find(a=>a.id===field.dataset.line);field.placeholder=a?String(a.amount.toFixed(2)):"Auto";}const warning=r.querySelector(".shared-preview");warning.textContent=allocation.error||"";warning.hidden=!allocation.error;});const net=shared.reduce((s,x)=>s+cents(x.amount||0),0);$("sharedNet").textContent=(net>0?"+":"")+money(net/100);$("sharedNet").className=net<0?"shared-credit":net>0?"shared-debit":"";const inputs=[...$("billShares").querySelectorAll("input")],allocated=inputs.reduce((s,i)=>s+cents(i.value||0),0)+shared.reduce((s,x)=>s+cents(x.amount||0),0),total=cents($("billTotal").value||0),remaining=total-allocated-cents($("previousBalance").value||0);
 $("billAllocated").textContent=money((allocated+cents($("previousBalance").value||0))/100);$("billRemaining").textContent=money(remaining/100);$("billRemaining").className=remaining===0?"balance-paid":"balance-due";
 $("saveMonthlyBill").disabled=!inputs.length||!$("billMonth").value||$("billTotal").value===""||!$("billTotal").validity.valid||inputs.some(i=>!i.validity.valid)||shared.some(x=>!x.title||!(x.lines||x.people||[]).length||!Number.isFinite(x.amount)||x.amount===0||chargeAllocation(x).error)||!$("monthlyBillForm").checkValidity()||remaining!==0||(user&&!ready);
}
function standaloneSpecialBill(m){return data.lines.some(l=>specialAmount(l,m)>0)&&!data.lines.some(l=>regularAmount(l,m)!==0)&&!sharedCharges(m).length&&!Number((data.billReferences||{})[m]||0);}
function loadBillDraft(){
 const m=$("billMonth").value;billLoadedMonth=m;billDraftDirty=false;billDraftRevision=billFingerprint();$("billDescription").value=(data.billDescriptions||{})[m]||(data.lines.some(l=>lineAmount(l,m)!==0)||sharedCharges(m).length?billDescription(m):"Verizon bill");
 const standalone=standaloneSpecialBill(m);$("billSpecialNote").textContent="";
 const lines=data.lines.slice().sort((a,b)=>(data.people.find(p=>p.id===a.personId)?.name||"Unassigned").localeCompare(data.people.find(p=>p.id===b.personId)?.name||"Unassigned")||a.number.localeCompare(b.number));
 $("billShares").innerHTML=lines.map(l=>'<label class="bill-share"><span><strong>'+esc(l.number)+'</strong><small>'+esc(data.people.find(p=>p.id===l.personId)?.name||"Unassigned")+'</small></span><input aria-label="Share for '+esc(l.number)+'" data-line="'+esc(l.id)+'" type="number" min="0" step="0.01" required value="'+(standalone?lineAmount(l,m):regularAmount(l,m)).toFixed(2)+'"></label>').join("")||'<p>Add phone lines first.</p>';
 $("sharedRows").replaceChildren();sharedCharges(m).forEach(x=>addSharedRow(x));
 if(!standalone){const groups=new Map();for(const l of lines)for(const p of specialParts(l,m)){if(!cents(p.amount))continue;const title=/device tax/i.test(p.title)?"Device taxes":p.title||"Additional charges";if(!groups.has(title))groups.set(title,{});const amounts=groups.get(title);amounts[l.id]=(cents(amounts[l.id]||0)+cents(p.amount))/100;}for(const [title,customAmounts] of groups){const amount=Object.values(customAmounts).reduce((s,v)=>s+cents(v),0)/100;if(amount)addSharedRow({title,amount,lines:Object.keys(customAmounts),customAmounts});}}
 $("previousBalance").value=(data.billReferences||{})[m]??"";
 const existing=sharedCharges(m).length>0||lines.some(l=>Object.prototype.hasOwnProperty.call(l.monthlyAmounts||l.amounts||{},m));
 $("billTotal").value=existing?(lines.reduce((s,l)=>s+cents(lineAmount(l,m)),0)+cents(sharedTotal(m))+cents((data.billReferences||{})[m]||0))/100:"";
 $("billNotice").textContent=existing?"Existing charges loaded. Saving replaces this month’s charges, rather than adding them again.":"Enter the bill total and each line’s share.";
 updateBillTotals();
}

function specialParts(l,m){return (l.specialCharges||{})[m]||[];}
function specialAmount(l,m){return specialParts(l,m).reduce((s,x)=>s+Number(x.amount||0),0);}
function regularAmount(l,m){return Math.round((lineAmount(l,m)-specialAmount(l,m))*100)/100;}
function specialDue(row){const l=data.lines.find(x=>x.id===row.lineId);return l?Math.max(0,specialAmount(l,row.month)-row.paid):0;}

function moveBillingMonth(from){
 if(user&&!ready)return;
 if(billDraftDirty){alert("Save or discard your current bill edits first.");return;}
 const to=prompt("Move entire bill from "+from+" to which month? (YYYY-MM)",from);
 if(to===null||to===from)return;
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(to)){alert("Enter a valid month.");return;}
 if(data.lines.some(l=>Number(l.bill||0)!==0)){alert("Convert legacy recurring charges first.");return;}
 if(data.lines.some(l=>cents(lineAmount(l,to))!==0||specialParts(l,to).length)||sharedCharges(to).length||Number((data.billReferences||{})[to]||0)){alert("A bill already exists in "+to+". Nothing was changed.");return;}
 if(!confirm("Move the entire bill, including all special charges, to "+to+"? Payment dates will not change."))return;
 const next=structuredClone(data);
 for(const l of next.lines){l.monthlyAmounts={...(l.monthlyAmounts||l.amounts||{})};if(Object.hasOwn(l.monthlyAmounts,from)){l.monthlyAmounts[to]=l.monthlyAmounts[from];delete l.monthlyAmounts[from];}if(l.specialCharges&&Object.hasOwn(l.specialCharges,from)){l.specialCharges[to]=l.specialCharges[from];delete l.specialCharges[from];}}
 for(const k of ["billReferences","billCharges","billDescriptions"]){if(next[k]&&Object.hasOwn(next[k],from)){next[k][to]=next[k][from];delete next[k][from];}}
 data=next;$("billMonth").value=to;billDraftDirty=false;changed();toast("Billing month updated");
}

function groupedRegular(m,open){
 const groups=new Map();
 const group=id=>{id=id||"";if(!groups.has(id))groups.set(id,{name:data.people.find(p=>p.id===id)?.name||(id?"Unknown owner":"Unassigned"),lines:[],adjustments:[],base:0,shared:0});return groups.get(id);};
 for(const l of data.lines){const amount=cents(regularAmount(l,m));if(!amount)continue;const g=group(l.personId);g.lines.push({label:l.number,amount});g.base+=amount;}
 for(const x of sharedCharges(m)){if(x.lines&&/device taxes/i.test(x.title)){for(const a of splitCharge(x)){const l=data.lines.find(l=>l.id===a.id);const g=group(l?.personId);g.adjustments.push({label:x.title+" · "+(l?.number||a.id),amount:cents(a.amount)});g.shared+=cents(a.amount);}continue;}const byOwner=new Map();for(const a of splitCharge(x)){const id=(x.lines?data.lines.find(l=>l.id===a.id)?.personId:a.id)||"";byOwner.set(id,(byOwner.get(id)||0)+cents(a.amount));}for(const [id,amount] of byOwner){const g=group(id);g.adjustments.push({label:x.title,amount});g.shared+=amount;}}
 const row=(label,amount)=>'<div class="summary-row"><span>'+esc(label)+'</span><b>'+money(amount/100)+'</b></div>';
 return [...groups.entries()].sort((a,b)=>a[1].name.localeCompare(b[1].name)).map(([id,g])=>{const key=m+":"+id;return '<details class="owner-group" data-bill-owner="'+esc(key)+'" '+(open.has(key)?"open":"")+'><summary><strong>'+esc(g.name)+'</strong><span class="owner-count">'+money((g.base+g.shared)/100)+'</span></summary><div class="owner-lines"><details class="owner-group"><summary><strong>Phone line charges</strong><span class="owner-count">'+money(g.base/100)+'</span></summary><div class="owner-lines">'+g.lines.map(l=>row(l.label,l.amount)).join("")+'</div></details><details class="owner-group"><summary><strong>Shared charges &amp; credits</strong><span class="owner-count">'+money(g.shared/100)+'</span></summary><div class="owner-lines">'+g.adjustments.map(a=>row(a.label,a.amount)).join("")+'</div></details>'+row("Net monthly amount",g.base+g.shared)+'</div></details>';}).join("");
}
function billDescription(m){
 const titles=data.lines.flatMap(l=>specialParts(l,m).map(x=>String(x.title||"")));
 const hasRegular=data.lines.some(l=>regularAmount(l,m)!==0)||sharedCharges(m).length>0||!!(data.billReferences||{})[m];
 const label=titles.length&&titles.every(t=>/tax/i.test(t))?"Device taxes":titles.length&&titles.every(t=>/previous|carrier|provider|t.mobile|at.t/i.test(t))?"Previous carrier":"Special charges";
 return (data.billDescriptions||{})[m]||(hasRegular?(titles.length?"Verizon + "+label.toLowerCase():"Verizon bill"):label);
}
function renderSpecialHistory(recorded){
 const open=new Set([...$("billHistory").querySelectorAll("details[open]")].map(x=>x.dataset.month));
 const ownerOpen=new Set([...$("billHistory").querySelectorAll("details[data-bill-owner][open]")].map(x=>x.dataset.billOwner));
 const specialOpen=new Set([...$("billHistory").querySelectorAll("details[data-special-key][open]")].map(x=>x.dataset.specialKey));
 const groupedSpecial=m=>{
  const groups=new Map();
  for(const l of data.lines){const amount=specialAmount(l,m);if(!amount)continue;const id=l.personId||"";if(!groups.has(id))groups.set(id,{name:data.people.find(p=>p.id===id)?.name||"Unassigned",lines:[],total:0});const g=groups.get(id);g.lines.push(l);g.total+=cents(amount);}
  return [...groups.entries()].sort((a,b)=>a[1].name.localeCompare(b[1].name)).map(([id,g])=>{const key=m+":"+id;return '<details class="owner-group" data-special-key="'+esc(key)+'" '+(specialOpen.has(key)?"open":"")+'><summary><strong>'+esc(g.name)+'</strong><span class="owner-count">'+money(g.total/100)+'</span></summary><div class="owner-lines">'+g.lines.map(l=>'<div class="summary-row"><span>'+esc(l.number)+'<small>'+specialParts(l,m).map(x=>esc(x.title)+" "+money(x.amount)).join(" · ")+'</small></span><b>'+money(specialAmount(l,m))+'</b></div>').join("")+'</div></details>';}).join("");
 };
 $("billHistory").innerHTML=recorded.map(m=>{
 const regular=data.lines.reduce((s,l)=>s+regularAmount(l,m),0)+sharedTotal(m)+Number((data.billReferences||{})[m]||0),hasRegular=data.lines.some(l=>regularAmount(l,m)!==0)||sharedCharges(m).length>0||!!(data.billReferences||{})[m],special=data.lines.reduce((s,l)=>s+specialAmount(l,m),0);
 if(!hasRegular&&!special)return "";
 const titles=data.lines.flatMap(l=>specialParts(l,m).map(x=>String(x.title||"")));
 const tax=titles.length&&titles.every(t=>/tax/i.test(t)),previous=titles.length&&titles.every(t=>/previous|carrier|provider|t.mobile|at.t/i.test(t));
 const specialLabel=tax?"Device taxes":previous?"Previous carrier":"Special charges",description=billDescription(m);
 const month=new Date(m+"-01T00:00:00Z").toLocaleDateString("en-US",{month:"long",year:"numeric",timeZone:"UTC"});
 const regularBody=groupedRegular(m,ownerOpen)+((data.billReferences||{})[m]?'<div class="summary-row"><span>Previous statement balance (not charged again)</span><b>'+money(data.billReferences[m])+'</b></div>':"") ;
 const specialBody=groupedSpecial(m);
 const section=(label,total,body,key)=>'<details class="owner-group" data-special-key="'+esc(key)+'" '+(specialOpen.has(key)?"open":"")+'><summary><strong>'+esc(label)+'</strong><span class="owner-count">'+money(total)+'</span></summary><div class="owner-lines">'+body+'</div></details>';
 return '<details class="owner-group" data-month="'+esc(m)+'" '+(open.has(m)?"open":"")+'><summary class="bill-month-summary"><strong>'+esc(month)+'</strong><span class="bill-description">'+esc(description)+'</span><span class="owner-count">'+money(regular+special)+'</span></summary><div class="owner-lines">'+(hasRegular?(special?section("Verizon bill",regular,regularBody,m+":regular"):regularBody):"")+(special?(hasRegular?section(specialLabel,special,specialBody,m+":special"):specialBody): "")+'<div class="bill-month-actions"><button type="button" class="secondary" data-bill-month="'+esc(m)+'">Edit bill</button><button type="button" class="secondary" data-move-regular="'+esc(m)+'">Change billing month</button>'+'</div></div></details>';
 }).join("")||'<p>No monthly bills yet.</p>';
 document.querySelectorAll("[data-move-regular]").forEach(b=>b.onclick=()=>moveBillingMonth(b.dataset.moveRegular));
 document.querySelectorAll("[data-move-special]").forEach(b=>b.onclick=()=>moveBillingMonth(b.dataset.moveSpecial,"special"));
 document.querySelectorAll("[data-classify]").forEach(b=>b.onclick=()=>openSpecial(b.dataset.classify));
}
let specialRevision="",specialBillEdit=false;
function openSpecial(m,editingBill=false){
 specialBillEdit=editingBill;$("specialDialogTitle").textContent=editingBill?"Edit Bill":"Separate special charges";$("specialHelp").textContent=editingBill?"Edit the bill description and individual line charges. Payments remain unchanged.":"Enter the portion of each existing line charge that is not a Verizon bill. Combined charges and payments stay unchanged.";$("specialDescriptionWrap").hidden=!editingBill;$("specialBillDescription").value=billDescription(m);$("saveSpecial").textContent=editingBill?"Save Bill":"Save classification";
 $("specialMonth").value=m;specialRevision=billFingerprint();
 $("specialRows").innerHTML=data.lines.map(l=>'<div class="special-line" data-id="'+esc(l.id)+'"><strong>'+esc(l.number)+' · '+esc(data.people.find(p=>p.id===l.personId)?.name||"Unassigned")+'</strong><small>Existing combined charge: '+money(lineAmount(l,m))+'</small><label>Description<input class="special-title" value="'+esc(specialParts(l,m)[0]?.title||"")+'" placeholder="e.g. Previous provider balance"></label><label>Special amount<input class="special-value" type="number" min="0" '+(editingBill?'':'max="'+Math.max(0,lineAmount(l,m))+'"')+' step="0.01" required value="'+specialAmount(l,m).toFixed(2)+'"></label></div>').join("");
 $("specialDialog").showModal();
}
$("specialForm").onsubmit=e=>{
 e.preventDefault();if(user&&!ready)return;if(specialRevision!==billFingerprint()){alert("Charges changed. Reopen this dialog.");$("specialDialog").close();return;}
 const m=$("specialMonth").value,rows=[...$("specialRows").querySelectorAll(".special-line")];
 if(rows.some(r=>Number(r.querySelector(".special-value").value)>0&&!r.querySelector(".special-title").value.trim())){alert("Enter a description for each special charge.");return;}
 for(const r of rows){const l=data.lines.find(x=>x.id===r.dataset.id),amount=Number(r.querySelector(".special-value").value),title=r.querySelector(".special-title").value.trim();l.specialCharges={...(l.specialCharges||{})};if(specialBillEdit){l.monthlyAmounts={...(l.monthlyAmounts||l.amounts||{}),[m]:(cents(lineAmount(l,m))-cents(specialAmount(l,m))+cents(amount))/100};}if(amount)l.specialCharges[m]=[{title,amount}];else delete l.specialCharges[m];}
 if(specialBillEdit)data.billDescriptions={...(data.billDescriptions||{}),[m]:$("specialBillDescription").value.trim()};
 $("specialDialog").close();changed();
};


let selectedBillLines=null;
function renderLineBills(){
 const lines=data.lines.slice().sort((a,b)=>(data.people.find(p=>p.id===a.personId)?.name||"Unassigned").localeCompare(data.people.find(p=>p.id===b.personId)?.name||"Unassigned")||a.number.localeCompare(b.number));
 if(selectedBillLines===null&&lines.length)selectedBillLines=new Set([lines[0].id]);
 const selected=lines.filter(l=>selectedBillLines?.has(l.id)),out=$("billLineHistory");
 $("billLineSelect").textContent=selected.length===1?[selected[0].number,data.people.find(p=>p.id===selected[0].personId)?.name||"Unassigned",deviceLabel(selected[0])].filter(Boolean).join(" · "):selected.length===lines.length&&lines.length?"All "+lines.length+" lines selected":selected.length?selected.length+" lines selected":"Select phone lines";
 $("billLineOptions").innerHTML=lines.map(l=>'<label class="bill-line-option"><input type="checkbox" value="'+esc(l.id)+'" '+(selectedBillLines?.has(l.id)?"checked":"")+'><span><strong>'+esc(l.number)+'</strong><small>'+esc([data.people.find(p=>p.id===l.personId)?.name||"Unassigned",deviceLabel(l)].filter(Boolean).join(" · "))+'</small></span></label>').join("");
 $("billLineOptions").querySelectorAll("input").forEach(i=>i.onchange=()=>{if(i.checked)selectedBillLines.add(i.value);else selectedBillLines.delete(i.value);renderLineBills();});
 if(!selected.length){out.textContent=lines.length?"Select one or more phone lines to view bills.":"No phone lines yet.";return;}
 const grouped=new Map();
 for(const l of selected){
 const allocations=l.personId?buildPersonAllocations(l.personId).filter(a=>a.lineId===l.id):lineBreakdown(l.id);
 for(const a of allocations){const m=a.month,extras=[...specialParts(l,m),...sharedCharges(m).filter(x=>x.lines).flatMap(x=>splitCharge(x).filter(s=>s.id===l.id).map(s=>({title:x.title,amount:s.amount})))],base=regularAmount(l,m);
 if(!cents(base)&&!extras.some(x=>cents(x.amount))&&!cents(a.paid)&&!cents(a.balance))continue;
 if(!grouped.has(m))grouped.set(m,{month:m,base:0,total:0,paid:0,balance:0,extras:[],applied:[]});
 const g=grouped.get(m);g.base+=cents(base);g.total+=cents(base)+extras.reduce((s,x)=>s+cents(x.amount),0);g.paid+=cents(a.paid);g.balance+=cents(a.balance);
 for(const x of extras){const title=x.title||"Additional charge";let e=g.extras.find(e=>e.title===title);if(!e){e={title,amount:0};g.extras.push(e);}e.amount+=cents(x.amount);}
 for(const x of a.applied||[])g.applied.push({...x,date:x.date+(selected.length>1?" · "+l.number:"")});
 }}
 const rows=[...grouped.values()].sort((a,b)=>b.month.localeCompare(a.month)).map(g=>({...g,base:g.base/100,total:g.total/100,paid:g.paid/100,balance:g.balance/100,extras:g.extras.map(x=>({...x,amount:x.amount/100}))}));
 const sum=k=>rows.reduce((s,a)=>s+cents(a[k]),0)/100;
 const fmt=n=>money(n);
 const detail=(label,n)=>'<div class="summary-row"><span>'+esc(label)+'</span><b>'+fmt(n)+'</b></div>';
 out.innerHTML='<div class="stats line-bill-stats">'+[["Total billed",sum("total")],["Settled",sum("paid")],["Outstanding",sum("balance")]].map(([label,n])=>'<div><span>'+label+'</span><b>'+fmt(n)+'</b></div>').join("")+'</div><p class="muted line-bill-note">Settled amounts follow the existing oldest-first payment allocation. Person-only adjustments are not assigned to individual lines.</p>'+rows.map(a=>'<details class="owner-group"><summary><strong>'+esc(txMonthLabel(a.month))+'</strong><span class="owner-count">'+fmt(a.total)+'</span><b class="'+(a.balance>0?"balance-due":"balance-paid")+'">'+(a.balance>0?fmt(a.balance)+" due":"Settled")+'</b></summary><div class="owner-lines">'+detail("Line charges",a.base)+a.extras.map(x=>detail(x.title||"Additional charge",x.amount)).join("")+detail("Total billed",a.total)+detail("Settled",a.paid)+detail("Outstanding",a.balance)+(a.applied||[]).map(x=>detail((x.credit?"Credit applied · ":"Payment applied · ")+x.date,x.amount)).join("")+'</div></details>').join("")+(!rows.length?'<p>No billing history for this line.</p>':"");
}
function switchBillView(byLine){
 $("billHistory").hidden=byLine;$("billLinePanel").hidden=!byLine;
 $("billsByMonth").setAttribute("aria-pressed",String(!byLine));$("billsByLine").setAttribute("aria-pressed",String(byLine));
 if(byLine)renderLineBills();
}
$("billsByMonth").onclick=()=>switchBillView(false);
$("billsByLine").onclick=()=>switchBillView(true);
$("billLineAll").onclick=()=>{selectedBillLines=new Set(data.lines.map(l=>l.id));renderLineBills();};
$("billLineNone").onclick=()=>{selectedBillLines=new Set();renderLineBills();};
function renderBills(){
 if(!$('billLinePanel').hidden)renderLineBills();
 if(!$("billMonth").value)$("billMonth").value=new Date().toISOString().slice(0,7);
 if(!billDraftDirty)loadBillDraft();else updateBillTotals();
 const recorded=[...new Set([...data.lines.flatMap(l=>Object.keys(l.monthlyAmounts||l.amounts||{})),...Object.keys(data.billCharges||{})])].sort().reverse();
 renderSpecialHistory(recorded);
 $("billHistory").querySelectorAll("[data-bill-month]").forEach(b=>b.onclick=()=>{if(billDraftDirty&&!confirm("Discard unsaved bill changes?"))return;openBillEditor(b.dataset.billMonth,true);});
}
function syncMobileBillMonth(){const sel=$("billMonthMobile"),m=$("billMonth").value;if(!m)return;const d=new Date(m+"-01T00:00:00Z");sel.replaceChildren();for(let i=-60;i<=60;i++){const v=new Date(d);v.setUTCMonth(v.getUTCMonth()+i);const key=v.toISOString().slice(0,7);sel.add(new Option(v.toLocaleDateString("en-US",{month:"long",year:"numeric",timeZone:"UTC"}),key));}sel.value=m;}
$("billMonthMobile").onchange=()=>{$("billMonth").value=$("billMonthMobile").value;$("billMonth").onchange();syncMobileBillMonth();};
function openBillEditor(month,editing){
 $("billMonth").value=month;syncMobileBillMonth();
 $("billDialogTitle").textContent=editing?"Edit Monthly Bill":"Add New Bill";
 loadBillDraft();
 $("billDialog").showModal();
}
function cancelBillEditor(){
 if(billDraftDirty&&!confirm("Discard unsaved bill changes?"))return;
 billDraftDirty=false;$("billDialog").close();
}
$("cancelBillBtn").onclick=cancelBillEditor;
$("closeBillPopup").onclick=cancelBillEditor;
$("billDialog").addEventListener("cancel",e=>{e.preventDefault();cancelBillEditor();});
$("addBillBtn").onclick=()=>{
 const months=new Set([...data.lines.flatMap(l=>Object.keys(l.monthlyAmounts||l.amounts||{})),...Object.keys(data.billCharges||{})]);
 let month=new Date().toISOString().slice(0,7);
 while(months.has(month)){const d=new Date(month+"-01T00:00:00Z");d.setUTCMonth(d.getUTCMonth()+1);month=d.toISOString().slice(0,7);}
 openBillEditor(month,false);
};
$("billMonth").onchange=()=>{if(billDraftDirty&&!confirm("Discard unsaved changes and switch month?")){$("billMonth").value=billLoadedMonth;return;}loadBillDraft();};
$("monthlyBillForm").oninput=e=>{if(!["billMonth","billMonthMobile"].includes(e.target.id))billDraftDirty=true;updateBillTotals();};
$("monthlyBillForm").onsubmit=e=>{
 e.preventDefault();updateBillTotals();if($("saveMonthlyBill").disabled)return;
 if(billDraftRevision!==billFingerprint()){alert("Phone lines or charges changed while editing. Reload the month before saving.");loadBillDraft();return;}
 const m=$("billMonth").value;if(!/^\d{4}-\d{2}$/.test(m))return;
 const inputs=[...$("billShares").querySelectorAll("input")];
 if(data.lines.some(l=>Object.prototype.hasOwnProperty.call(l.monthlyAmounts||l.amounts||{},m))&&!confirm("Replace existing charges for "+m+"? Payments will remain unchanged."))return;
 const standalone=standaloneSpecialBill(m);
 for(const i of inputs){const l=data.lines.find(l=>l.id===i.dataset.line),amount=cents(i.value)/100;if(standalone){const parts=specialParts(l,m);if(cents(amount)!==cents(specialAmount(l,m))){l.specialCharges={...(l.specialCharges||{})};if(amount){const old=cents(specialAmount(l,m));let left=cents(amount);l.specialCharges[m]=parts.length&&old?parts.map((p,j)=>{const n=j===parts.length-1?left:Math.round(cents(amount)*cents(p.amount)/old);left-=n;return {...p,amount:n/100};}):[{title:$("billDescription").value.trim()||"Previous carrier",amount}];}else delete l.specialCharges[m];}l.monthlyAmounts={...(l.monthlyAmounts||l.amounts||{}),[m]:amount};}else {l.monthlyAmounts={...(l.monthlyAmounts||l.amounts||{}),[m]:amount};if(l.specialCharges)delete l.specialCharges[m];}}
 data.billDescriptions={...(data.billDescriptions||{}),[m]:$("billDescription").value.trim()};data.billCharges={...(data.billCharges||{}),[m]:readSharedDraft()};data.billReferences={...(data.billReferences||{}),[m]:Number($("previousBalance").value||0)};billDraftDirty=false;$("billDialog").close();changed();toast("Monthly bill saved");
};

function render(){
  $("statLines").textContent=data.lines.length;
  $("statPeople").textContent=data.people.length;
  $("statTransactions").textContent=data.transactions.length;
  renderOverview();
  renderTransactions();
  renderBills();

  const expandedOwners=new Set([...$("peopleList").querySelectorAll("details[open]")].map(el=>el.dataset.owner));
  const groups=data.people.slice().sort((a,b)=>a.name.localeCompare(b.name)).map(p=>({id:p.id,name:p.name,lines:lineForPerson(p.id),person:p}));
  const unassigned=data.lines.filter(l=>!data.people.some(p=>p.id===l.personId));
  if(unassigned.length)groups.push({id:"__unassigned__",name:"Unassigned",lines:unassigned});
  $("peopleList").innerHTML=groups.map(g=>{
    const lines=g.lines.map(l=>`<div class="merged-line"><div><strong>${esc(l.number)}</strong>${(l.userName||l.note||deviceLabel(l))?'<small>'+esc([l.userName,deviceLabel(l),l.note===deviceLabel(l)?"":l.note].filter(Boolean).join(" · "))+'</small>':''}</div><div class="actions"><button class="secondary" onclick="editLine('${l.id}')">Edit</button><button class="danger" onclick="delLine('${l.id}')">Delete</button></div></div>`).join("");
    return `<details class="owner-group merged-owner" data-owner="${esc(g.id)}" ${expandedOwners.has(g.id)?"open":""}><summary><div><strong>${esc(g.name)}</strong><small>${g.lines.length} line${g.lines.length===1?"":"s"}</small></div></summary><div class="owner-lines">${g.person?`<div class="merged-person-actions"><button class="secondary" onclick="editPerson('${g.id}')">Edit Person</button><button class="danger" onclick="delPerson('${g.id}')">Delete Person</button></div>`:""}${lines||'<p>No assigned phone lines.</p>'}</div></details>`;
  }).join("")||'<div class="empty">No people or phone lines yet.</div>';


}

function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function changed(){saveLocal();render();scheduleSave();}
function editPerson(id){const p=data.people.find(x=>x.id===id);$("personId").value=p.id;$("personName").value=p.name;$("personDialogTitle").textContent="Edit Person";$("personDialog").showModal();}
function delPerson(id){if(Object.values(data.billCharges||{}).flat().some(x=>(x.people||[]).includes(id)||(x.lines||[]).some(lid=>data.lines.find(l=>l.id===lid)?.personId===id))){alert("Remove this person from additional bill charges before deleting.");return;}if(!confirm("Delete this person? Lines will become unassigned."))return;data.lines.forEach(l=>{if(l.personId===id)l.personId=null});data.people=data.people.filter(p=>p.id!==id);changed();}
$("personForm").onsubmit=e=>{e.preventDefault();const id=$("personId").value,n=$("personName").value.trim();if(id)data.people.find(p=>p.id===id).name=n;else data.people.push({id:uid(),name:n});$("personDialog").close();changed();};
$("addPersonBtn").onclick=()=>{$("personId").value="";$("personName").value="";$("personDialogTitle").textContent="Add Person";$("personDialog").showModal();};
function fillPeople(sel,selected=""){sel.innerHTML='<option value="">Unassigned</option>'+data.people.map(p=>`<option value="${p.id}" ${p.id===selected?"selected":""}>${esc(p.name)}</option>`).join("")}
function editLine(id){$("lineDialog").classList.remove("add-line-simple");const l=data.lines.find(x=>x.id===id);$("lineId").value=id;$("lineNumber").value=l.number;$("lineNote").value=l.note||"";$("lineUserName").value=l.userName||"";$("lineDevice").value=deviceLabel(l);fillPeople($("linePerson"),l.personId);$("lineDialogTitle").textContent="Edit Phone Line";$("lineDialog").showModal();}
$("addLineBtn").onclick=()=>{$("lineDialog").classList.add("add-line-simple");$("lineId").value="";$("lineNumber").value="";$("lineNote").value="";$("lineUserName").value="";$("lineDevice").value="";fillPeople($("linePerson"));$("lineDialogTitle").textContent="Add Phone Line";$("lineDialog").showModal();};
$("lineForm").onsubmit=e=>{e.preventDefault();let id=$("lineId").value,l=id?structuredClone(data.lines.find(x=>x.id===id)):{id:uid(),bill:0,monthlyAmounts:{}};l.number=$("lineNumber").value.trim();const payer=$("linePerson").value||null;if(id&&payer!==l.personId&&(Object.keys(l.monthlyAmounts||{}).length||l.bill||data.transactions.some(t=>t.lineId===id))&&!confirm("Changing payer reassigns the entire line history and recalculates balances. Continue?"))return;l.personId=payer;l.userName=$("lineUserName").value.trim();l.device=$("lineDevice").value.trim();l.note=$("lineNote").value.trim();if(!id)data.lines.push(l);else data.lines[data.lines.findIndex(x=>x.id===id)]=l;$("lineDialog").close();changed();};
function delLine(id){if(Object.values(data.billCharges||{}).flat().some(x=>(x.lines||[]).includes(id))){alert("Remove this line from additional bill charges before deleting.");return;}if(!confirm("Delete this line and its payments?"))return;data.lines=data.lines.filter(l=>l.id!==id);data.transactions=data.transactions.filter(t=>t.lineId!==id);changed();}
let editingTxId=null;
function openTx(id=null){const t=id?data.transactions.find(x=>x.id===id):null;if(id&&!t)return;editingTxId=t?t.id:null;fillTxTargets();const form=$("transactionForm");form.querySelector("h3").textContent=t?"Edit Transaction":"Add Transaction";form.querySelector(".actions button:last-child").textContent="Save Transaction";if(t){const owner=t.personId||data.lines.find(l=>l.id===t.lineId)?.personId;$("transactionTarget").value=owner?"p:"+owner:"";}$("transactionAmount").value=t?t.amount:"";$("transactionDate").value=t?t.date:new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);$("transactionDescription").value=t?(t.description||""):"";$("transactionDialog").showModal();}
function fillTxTargets(){$("transactionTarget").innerHTML='<option value="">Select person</option>'+data.people.map(p=>`<option value="p:${esc(p.id)}">${esc(p.name)}</option>`).join("");}
$("addTransactionBtn").onclick=()=>openTx();
$("transactionDate").addEventListener("click",function(){if(window.matchMedia("(hover: hover) and (pointer: fine)").matches&&typeof this.showPicker==="function"){try{this.showPicker();}catch(e){/* Native calendar control remains available. */}}});
$("transactionForm").onsubmit=e=>{e.preventDefault();let [kind,id]=$("transactionTarget").value.split(":");if(kind!=="p"||!data.people.some(p=>p.id===id))return;const fields={personId:id,lineId:null,amount:Number($("transactionAmount").value),date:$("transactionDate").value,description:$("transactionDescription").value.trim()};if(editingTxId){const i=data.transactions.findIndex(t=>t.id===editingTxId);if(i<0){alert("Transaction no longer exists.");return;}const old=data.transactions[i],owner=old.personId||data.lines.find(l=>l.id===old.lineId)?.personId;if(owner===id){fields.personId=old.personId;fields.lineId=old.lineId;}data.transactions[i]={...old,...fields};}else data.transactions.push({id:uid(),...fields});editingTxId=null;$("transactionDialog").close();changed();};
function delTx(id){if(confirm("Delete this transaction?")){data.transactions=data.transactions.filter(t=>t.id!==id);changed();}}
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>$(b.dataset.close).close());
function exportJson(){const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));a.download="phone-bill-manager.json";a.click();};
$("jsonActions").onchange=()=>{const action=$("jsonActions").value;$("jsonActions").value="";if(action==="import")$("jsonFileInput").click();if(action==="export")exportJson();};
$("jsonFileInput").onchange=async e=>{
  try{
    const file=e.target.files?.[0];
    if(!file)return;
    if(user&&!ready)throw new Error("Wait for cloud sync to finish loading");
    const imported=JSON.parse(await file.text());
    if(!imported||typeof imported!=="object")throw new Error("JSON root must be an object");
    if(!Array.isArray(imported.people)||!Array.isArray(imported.lines)||!Array.isArray(imported.transactions))throw new Error("JSON must contain people, lines, and transactions arrays");
    imported.version=2;
    imported.people.forEach(p=>{if(!p.id)p.id=uid();if(typeof p.name!=="string")p.name=String(p.name??"");});
    imported.lines.forEach(l=>{if(!l.id)l.id=uid();if(!l.monthlyAmounts&&l.amounts)l.monthlyAmounts=l.amounts;if(!l.monthlyAmounts)l.monthlyAmounts={};if(l.personId===undefined)l.personId=null;if(l.note===undefined)l.note="";l.bill=Number(l.bill||0);});
    imported.transactions.forEach(t=>{if(!t.id)t.id=uid();if(t.personId===undefined)t.personId=null;if(t.lineId===undefined)t.lineId=null;t.amount=Number(t.amount||0);});
    data={version:2,people:imported.people,lines:imported.lines,transactions:imported.transactions,billCharges:imported.billCharges||{},billReferences:imported.billReferences||{},billDescriptions:imported.billDescriptions||{}};
    saveLocal();render();scheduleSave();toast("Imported successfully");
  }catch(x){console.error(x);alert("Could not import JSON: "+(x.message||"Invalid JSON file"));}
  e.target.value="";
};
$("accountBtn").onclick=()=>{$("authMessage").textContent=user?user.email:"";$("authDialog").showModal();};
$("authForm").onsubmit=async e=>{e.preventDefault();try{await auth.signInWithEmailAndPassword($("authEmail").value,$("authPassword").value);$("authMessage").textContent="Signed in.";}catch(e){$("authMessage").textContent=e.message;}};
$("signUpBtn").onclick=async()=>{try{await auth.createUserWithEmailAndPassword($("authEmail").value,$("authPassword").value);$("authMessage").textContent="Account created.";}catch(e){$("authMessage").textContent=e.message;}};
$("signOutBtn").onclick=async()=>{if(dirty&&!(await saveCloud()))return;await auth.signOut();$("authDialog").close();};
const cloudRef=u=>db.collection("phone_bill_data").doc(u.uid);
function validData(d){return d&&Array.isArray(d.people)&&Array.isArray(d.lines)&&Array.isArray(d.transactions);}
async function saveCloud(){
 if(!user||!ready)return false;
 const u=user,rev=revision,payload=structuredClone(data);
 try{await cloudRef(u).set({data:payload,updated_at:firebase.firestore.FieldValue.serverTimestamp()});if(user?.uid===u.uid){if(revision===rev)dirty=false;$("accountStatus").textContent=dirty?"Cloud sync: pending":"Cloud sync: saved";}return true;}
 catch(e){console.error(e);$("accountStatus").textContent="Cloud sync: save failed — export JSON to protect changes";return false;}
}
function scheduleSave(){clearTimeout(timer);if(user){dirty=true;revision++;if(ready)timer=setTimeout(saveCloud,400);else $("accountStatus").textContent="Cloud sync: not ready — export JSON to protect changes";}}
$("syncNowBtn").onclick=async()=>{if(!user||!ready){toast("Sign in and wait for cloud sync");return;}saveLocal();if(await saveCloud())toast("Saved to cloud");};
auth.onAuthStateChanged(u=>{
 $("accountBtn").hidden=!!u;$("signOutBtn").hidden=!u;$("syncNowBtn").hidden=!u;if(u&&$("authDialog").open)$("authDialog").close();
 clearTimeout(timer);if(channel)channel();channel=null;user=u;ready=false;dirty=false;revision++;
 data=structuredClone(DEFAULT);
 try{const cached=JSON.parse(localStorage.getItem(u?"phoneBillManagerFirebase:"+u.uid:"phoneBillManagerFirebaseLocal")||"null");if(validData(cached))data=cached;}catch(e){console.error(e);}
 render();
 if(!u){$("accountStatus").textContent="Cloud sync: not signed in";return;}
 $("accountStatus").textContent="Cloud sync: loading…";
 channel=cloudRef(u).onSnapshot({includeMetadataChanges:true},snap=>{
  if(user?.uid!==u.uid||snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
  if(snap.exists&&!validData(snap.data().data)){$("accountStatus").textContent="Cloud sync: invalid data — export backup";return;}
  if(!dirty&&snap.exists){data=snap.data().data;saveLocal();render();}
  ready=true;
  $("accountStatus").textContent=dirty?"Cloud sync: pending":snap.exists?"Cloud sync: "+u.email:"Cloud sync: empty — import your JSON backup";
  if(dirty){clearTimeout(timer);timer=setTimeout(saveCloud,400);}
 },e=>{ready=false;console.error(e);$("accountStatus").textContent="Cloud sync: "+e.message;});
});
render();
