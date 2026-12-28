const http=require('http'),fs=require('fs'),crypto=require('crypto');
const rooms={};
const {LIVEKIT_URL:URL_,LIVEKIT_API_KEY:KEY,LIVEKIT_API_SECRET:SECRET}=process.env;
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
function voice(r,me){
  if(!URL_||!KEY||!SECRET)return{error:'Ovozli chat hali sozlanmagan.'};
  const now=Math.floor(Date.now()/1000);
  const data=b64({alg:'HS256',typ:'JWT'})+'.'+b64({iss:KEY.trim(),sub:String(me.i),name:me.name,nbf:now-10,exp:now+21600,
    video:{room:'mrds-'+r.vid,roomJoin:true,canPublish:true,canSubscribe:true}});
  return{voice:{url:URL_.trim(),jwt:data+'.'+crypto.createHmac('sha256',SECRET.trim()).update(data).digest('base64url')}};
}
const NIGHT=45,DAY=120,VOTE=40,MAX=16,MIN=4;
const rnd=n=>crypto.randomBytes(n).toString('hex');
const alive=r=>r.players.filter(p=>p.alive);
const say=(r,text,name,mafia)=>{r.msgs.push({name:name||'Boshlovchi',text,mafia:!!mafia});if(r.msgs.length>100)r.msgs.shift()};
function phase(r,name,sec){r.phase=name;r.until=Date.now()+sec*1000;r.acts={}}
function start(r){
  const n=r.players.length,roles=Array(Math.max(1,Math.floor(n/4))).fill('Mafiya');
  roles.push('Doktor','Komissar');while(roles.length<n)roles.push('Tinch aholi');
  for(let i=n-1;i>0;i--){const j=crypto.randomInt(i+1);[roles[i],roles[j]]=[roles[j],roles[i]]}
  r.players.forEach((p,i)=>{p.role=roles[i];p.alive=true;p.info=''});
  r.msgs=[];say(r,'O‘yin boshlandi. Tun tushdi.');phase(r,'night',NIGHT);
}
function top(votes){
  const c={};for(const v of votes)c[v]=(c[v]||0)+1;
  const s=Object.entries(c).sort((a,b)=>b[1]-a[1]);
  return s.length&&(s.length===1||s[0][1]>s[1][1])?+s[0][0]:null;
}
function ended(r){
  const m=alive(r).filter(p=>p.role==='Mafiya').length;
  if(m&&m<alive(r).length-m)return false;
  say(r,(m?'Mafiya yutdi! ':'Tinch aholi yutdi! ')+r.players.map(p=>p.name+': '+p.role).join(', '));
  r.phase='end';return true;
}
function tick(r){
  if(r.phase==='lobby'||r.phase==='end')return;
  const late=Date.now()>r.until;
  if(r.phase==='night'){
    if(!late&&!alive(r).filter(p=>p.role!=='Tinch aholi').every(p=>p.i in r.acts))return;
    const by=role=>alive(r).filter(p=>p.role===role&&p.i in r.acts).map(p=>r.acts[p.i]);
    const v=top(by('Mafiya')),save=by('Doktor')[0];
    if(v!==null&&v!==save){r.players[v].alive=false;say(r,'Tunda '+r.players[v].name+' o‘ldirildi.')}
    else say(r,'Tunda hech kim o‘lmadi.');
    if(!ended(r))phase(r,'day',DAY);
  }else if(r.phase==='day'){
    if(late){say(r,'Ovoz berish boshlandi.');phase(r,'vote',VOTE)}
  }else{
    if(!late&&!alive(r).every(p=>p.i in r.acts))return;
    const v=top(Object.values(r.acts));
    if(v!==null){r.players[v].alive=false;say(r,r.players[v].name+' shahardan chiqarildi.')}
    else say(r,'Ovozlar teng, hech kim chiqarilmadi.');
    if(!ended(r)){say(r,'Tun tushdi.');phase(r,'night',NIGHT)}
  }
}
function view(r,me){
  const maf=me.role==='Mafiya';
  return {code:r.code,phase:r.phase,left:Math.max(0,Math.ceil((r.until-Date.now())/1000)),
    me:{i:me.i,role:me.role,alive:me.alive,info:me.info,host:me.i===0,pick:r.acts[me.i]},
    players:r.players.map(p=>({i:p.i,name:p.name,alive:p.alive,role:r.phase==='end'||(maf&&p.role==='Mafiya')?p.role:''})),
    msgs:r.msgs.filter(m=>!m.mafia||maf||r.phase==='end')};
}
function api(b){
  const name=String(b.name||'').trim().slice(0,20);
  if(b.do==='create'||b.do==='join'){
    if(!name)return{error:'Ismingizni yozing.'};
    let r;
    if(b.do==='create'){
      if(Object.keys(rooms).length>=200)return{error:'Server band.'};
      let code;do code=String(crypto.randomInt(1000,10000));while(rooms[code]);
      r=rooms[code]={code,vid:rnd(8),phase:'lobby',until:0,acts:{},msgs:[],players:[]};
    }else r=rooms[b.code];
    if(!r)return{error:'Bunday xona yo‘q.'};
    if(r.phase!=='lobby'||r.players.length>=MAX)return{error:'Xona to‘la yoki o‘yin boshlangan.'};
    const p={i:r.players.length,name,token:rnd(12),alive:true,role:'',info:''};
    r.players.push(p);r.used=Date.now();say(r,name+' qo‘shildi.');
    return{code:r.code,token:p.token};
  }
  const r=rooms[b.code],me=r&&r.players.find(p=>p.token===b.token);
  if(!me)return{error:'Xona topilmadi.',gone:true};
  r.used=Date.now();tick(r);
  if(b.do==='voice')return voice(r,me);
  if(b.do==='start'&&me.i===0&&(r.phase==='lobby'||r.phase==='end')){
    if(r.players.length<MIN)return{error:'Kamida '+MIN+' kishi kerak.'};
    start(r);
  }
  if(b.do==='pick'&&me.alive){
    const t=r.players[b.target];
    const can=r.phase==='vote'||(r.phase==='night'&&me.role!=='Tinch aholi');
    if(t&&t.alive&&can&&!(me.i in r.acts)){
      r.acts[me.i]=t.i;
      if(r.phase==='night'&&me.role==='Komissar')me.info=t.name+(t.role==='Mafiya'?' — mafiya!':' — mafiya emas.');
    }
  }
  if(b.do==='chat'){
    const text=String(b.text||'').trim().slice(0,200);
    const night=r.phase==='night';
    if(text&&(r.phase==='lobby'||r.phase==='end'||(me.alive&&(!night||me.role==='Mafiya'))))say(r,text,me.name,night);
  }
  tick(r);return view(r,me);
}
setInterval(()=>{for(const c in rooms)if(Date.now()-rooms[c].used>36e5)delete rooms[c]},6e5);
http.createServer((q,s)=>{
  if(q.method==='POST'&&q.url==='/api'){
    let d='';q.on('data',c=>{d+=c;if(d.length>2000)q.destroy()});
    q.on('end',()=>{let out;try{out=api(JSON.parse(d))}catch{out={error:'Xato so‘rov.'}}
      s.writeHead(200,{'content-type':'application/json'});s.end(JSON.stringify(out))});
  }else{s.writeHead(200,{'content-type':'text/html; charset=utf-8'});s.end(fs.readFileSync(__dirname+'/index.html'))}
}).listen(process.env.PORT||3000);
