'use strict';
/* Apocalipse — simulador de IA que aprende (sobreviventes x zumbis)
   Engine pura, sem DOM: roda no navegador e headless no Node.
   Aprendizado real em 2 camadas:
   1) Reforço durante a vida: eventos (sobreviver a luta, achar loot,
      cair em armadilha...) ajustam os pesos de decisão do agente.
   2) Evolução genética: quem morre é substituído por um "filho" dos
      agentes com maior fitness (crossover + mutação), dos dois lados. */
(function (root) {
const NAMES=['Ana','Bruno','Carla','Diego','Elisa','Fabio','Gabi','Heitor','Iris','Joao','Karla','Lucas','Maria','Nicolas','Olivia','Pedro','Queila','Rafael','Sofia','Thiago','Ursula','Victor','Wendy','Yuri','Zeca','Alice','Breno','Camila','Davi','Elena','Felipe','Giovana','Hugo','Ingrid','Jonas','Larissa','Miguel','Nina','Otavio','Paula','Renan','Sara','Tomas','Valentina','Andre','Beatriz','Caio','Daniela','Enzo','Fernanda','Gustavo','Helena','Igor','Julia','Kaique','Luna','Marcos','Natalia','Oscar','Pietra'];
const ITEMS={
 lata:{n:'Lata de feijao',t:'food',food:45},barra:{n:'Barra de cereal',t:'food',food:25},
 pao:{n:'Pao velho',t:'food',food:20},carne:{n:'Carne enlatada',t:'food',food:60},
 chocolate:{n:'Chocolate',t:'food',food:30},maca:{n:'Maca',t:'food',food:18},
 agua:{n:'Garrafa de agua',t:'drink',drink:55},refri:{n:'Refrigerante',t:'drink',drink:35},
 suco:{n:'Suco de caixinha',t:'drink',drink:40},cafe:{n:'Cafe',t:'drink',drink:15,energy:25},
 bandagem:{n:'Bandagem',t:'med',heal:35},remedio:{n:'Remedio',t:'med',heal:20,cure:true},
 antibiotico:{n:'Antibiotico',t:'med',heal:15,cure:true},kit:{n:'Kit medico',t:'med',heal:80,cure:true},
 alcool:{n:'Alcool',t:'med',heal:10},pano:{n:'Pano',t:'mat'},faca:{n:'Faca',t:'weapon',dmg:22,range:34,cd:0.45,noise:0},
 taco:{n:'Taco de baseball',t:'weapon',dmg:30,range:40,cd:0.7,noise:0},
 machado:{n:'Machado',t:'weapon',dmg:48,range:42,cd:0.95,noise:0,tool:'chop'},
 pe_cabra:{n:'Pe de cabra',t:'weapon',dmg:36,range:40,cd:0.8,noise:0,tool:'pry'},
 machete:{n:'Machete',t:'weapon',dmg:42,range:42,cd:0.6,noise:0},
 pistola:{n:'Pistola 9mm',t:'gun',dmg:46,range:340,effRange:190,cd:0.28,rpm:420,mode:'semi',mag:15,reload:1.6,spread:3.2,recoil:0.25,jam:0.004,noise:620,ammo:'bala_pistola',caliber:'9mm'},
 espingarda:{n:'Escopeta 12ga',t:'gun',dmg:17,pellets:8,range:230,effRange:95,cd:0.95,rpm:65,mode:'pump',mag:6,reload:3.4,spread:9,recoil:0.85,jam:0.006,noise:820,ammo:'cartucho',caliber:'12ga'},
 rifle:{n:'Rifle 5.56',t:'gun',dmg:52,range:520,effRange:380,cd:0.11,rpm:700,mode:'auto',mag:30,reload:2.4,spread:2.1,recoil:0.4,jam:0.005,noise:880,ammo:'bala_rifle',caliber:'5.56'},
 sniper:{n:'Sniper .308',t:'gun',dmg:165,range:820,effRange:700,cd:1.9,rpm:32,mode:'ferrolho',mag:5,reload:3.8,spread:0.45,recoil:1.0,jam:0.002,noise:980,ammo:'bala_308',caliber:'.308'},
 bala_pistola:{n:'Municao 9mm',t:'ammo'},cartucho:{n:'Cartuchos 12ga',t:'ammo'},
 bala_rifle:{n:'Municao 5.56',t:'ammo'},bala_308:{n:'Municao .308',t:'ammo'},lanterna:{n:'Lanterna',t:'tool'},
 mochila:{n:'Mochila',t:'tool',cap:14},radio:{n:'Radio',t:'tool'},
 isqueiro:{n:'Isqueiro',t:'tool'},corda:{n:'Corda',t:'mat'},madeira:{n:'Madeira',t:'mat'},
 prego:{n:'Pregos',t:'mat'},fita:{n:'Fita adesiva',t:'mat'},gasolina:{n:'Galao de gasolina',t:'mat'},
 garrafa:{n:'Garrafa vazia',t:'mat'},bateria:{n:'Bateria',t:'mat'},fio:{n:'Fio de cobre',t:'mat'},
 chave:{n:'Chave de fenda',t:'tool'},serra:{n:'Serrote',t:'tool'},
 molotov:{n:'Molotov',t:'throw',dmg:70,range:240,noise:300},
 armadilha:{n:'Armadilha de espinhos',t:'trap',dmg:60},mina:{n:'Mina caseira',t:'trap',dmg:130},
 colete:{n:'Colete',t:'armor',armor:0.45},capacete:{n:'Capacete',t:'armor',armor:0.2},
 mapa:{n:'Mapa da cidade',t:'tool'},relogio:{n:'Relogio',t:'tool'},livro:{n:'Livro',t:'misc'},
 cigarro:{n:'Cigarros',t:'misc'},dinheiro:{n:'Dinheiro (inutil)',t:'misc'}};
const BUILDING_TYPES={
 casa:{n:'Casa',c:'#3a3f4a',floor:'#4a4238',loot:['lata','agua','pano','faca','pao','bandagem','isqueiro','livro','cigarro','dinheiro']},
 mercado:{n:'Mercado',c:'#2e4a3a',floor:'#3d4a3d',loot:['lata','carne','agua','refri','suco','chocolate','barra','maca','pao','cafe']},
 hospital:{n:'Hospital',c:'#4a3a3a',floor:'#55504e',loot:['bandagem','remedio','antibiotico','kit','alcool','pano']},
 delegacia:{n:'Delegacia',c:'#2e3a5a',floor:'#3d4455',loot:['pistola','espingarda','bala_pistola','cartucho','colete','capacete','lanterna','radio']},
 farmacia:{n:'Farmacia',c:'#3a4a4a',floor:'#46524e',loot:['bandagem','remedio','antibiotico','alcool','agua','barra']},
 ferramentas:{n:'Loja de ferramentas',c:'#4a4030',floor:'#524a3a',loot:['machado','pe_cabra','madeira','prego','fita','corda','chave','serra','fio','bateria','armadilha']},
 posto:{n:'Posto de gasolina',c:'#4a3a2e',floor:'#50453a',loot:['gasolina','garrafa','agua','chocolate','refri','bateria','isqueiro','fita']},
 escola:{n:'Escola',c:'#3d3a4a',floor:'#4a4652',loot:['mochila','livro','barra','suco','mapa','relogio','pano','corda']},
 militar:{n:'Base militar',c:'#33402e',floor:'#3e4a38',loot:['rifle','sniper','bala_rifle','bala_308','espingarda','cartucho','colete','capacete','kit','mina','radio','carne']}};
const SURV_GENES=['caution','aggression','greed','sociability','nightOwl','builder','sharing','stealth','explorer','medic'];
const SURV_GENE_LABEL={caution:'Cautela (fugir)',aggression:'Agressividade',greed:'Ganancia (loot)',sociability:'Sociavel',nightOwl:'Noturno',builder:'Construtor',sharing:'Compartilha',stealth:'Furtivo',explorer:'Explorador',medic:'Cuida da saude'};
const ZOMB_GENES=['persistence','flanker','hearing','lightAvoid','trapAvoid','weakHunter','horde','sprinter'];
const ZOMB_GENE_LABEL={persistence:'Persistencia',flanker:'Flanqueador',hearing:'Audicao',lightAvoid:'Evita luz',trapAvoid:'Evita armadilha',weakHunter:'Caca fracos',horde:'Horda',sprinter:'Corredor'};

function mulberry(seed){let a=seed>>>0;return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const lerp=(a,b,t)=>a+(b-a)*t;

function createSim(opts){
 opts=Object.assign({survivors:28,zombies:45,seed:42,learnRate:1,mapScale:1},opts||{});
 const rnd=mulberry(opts.seed);
 const W=Math.round(2400*opts.mapScale),H=Math.round(1800*opts.mapScale);
 const sim={opts,W,H,rnd,time:0,dayLength:240,tick:0,events:[],particles:[],noises:[],
  survivors:[],zombies:[],buildings:[],walls:[],obstacles:[],traps:[],barricades:[],
  survGen:1,zombGen:1,survReplaced:0,zombReplaced:0,
  stats:{survDeaths:0,zombDeaths:0,killsBySurv:0,killsByZomb:0,lootTaken:0,built:0,shared:0,crafted:0},
  cohortSurv:{},cohortZomb:{},history:[],hallSurv:[],hallZomb:[],idSeq:1,weather:'limpo',weatherT:0};
 const R=(a,b)=>a+rnd()*(b-a), RI=(a,b)=>Math.floor(R(a,b+1)), pick=arr=>arr[Math.floor(rnd()*arr.length)];
 sim.R=R;sim.pick=pick;

 // ---------- cidade ----------
 const roadGap=400;
 sim.roads=[];for(let x=roadGap;x<W;x+=roadGap)sim.roads.push({v:true,p:x});
 for(let y=roadGap;y<H;y+=roadGap)sim.roads.push({v:false,p:y});
 const types=['casa','casa','casa','mercado','casa','farmacia','casa','ferramentas','casa','escola','posto','casa'];
 let placed=0;
 for(let bx=60;bx<W-200;bx+=200)for(let by=60;by<H-180;by+=180){
   if(sim.roads.some(r=>r.v?Math.abs(bx+80-r.p)<95:Math.abs(by+65-r.p)<85))continue;
   if(rnd()<0.18)continue;
   const type=placed===3?'hospital':placed===7?'delegacia':placed===11?'militar':pick(types);
   const w=R(120,170),h=R(95,140),x=bx+R(-15,15),y=by+R(-12,12);
   const side=RI(0,3);const door=side===0?{x:x+w/2,y:y}:side===1?{x:x+w/2,y:y+h}:side===2?{x:x,y:y+h/2}:{x:x+w,y:y+h/2};
   const b={x,y,w,h,type,name:BUILDING_TYPES[type].n,door,loot:[],barricade:0,lit:rnd()<0.3,id:sim.idSeq++};
   spawnLoot(b,RI(4,9));sim.buildings.push(b);placed++;
   const t=7,gap=34; // paredes com vao da porta
   const seg=(x1,y1,x2,y2)=>sim.walls.push({x:Math.min(x1,x2),y:Math.min(y1,y2),w:Math.abs(x2-x1)||t,h:Math.abs(y2-y1)||t,b});
   if(side!==0){seg(x,y,x+w,y)}else{seg(x,y,door.x-gap/2,y);seg(door.x+gap/2,y,x+w,y)}
   if(side!==1){seg(x,y+h,x+w,y+h)}else{seg(x,y+h,door.x-gap/2,y+h);seg(door.x+gap/2,y+h,x+w,y+h)}
   if(side!==2){seg(x,y,x,y+h)}else{seg(x,y,x,door.y-gap/2);seg(x,door.y+gap/2,x,y+h)}
   if(side!==3){seg(x+w,y,x+w,y+h)}else{seg(x+w,y,x+w,door.y-gap/2);seg(x+w,door.y+gap/2,x+w,y+h)}
 }
 for(let i=0;i<70;i++){const x=R(30,W-30),y=R(30,H-30);
   if(sim.buildings.some(b=>x>b.x-25&&x<b.x+b.w+25&&y>b.y-25&&y<b.y+b.h+25))continue;
   sim.obstacles.push({x,y,r:R(11,19),kind:'tree'});}
 for(let i=0;i<26;i++){const v=rnd()<0.5;const road=pick(sim.roads);
   const x=v?road.p+R(-28,28):R(60,W-60),y=v?R(60,H-60):road.p+R(-28,28);
   sim.obstacles.push({x,y,r:20,kind:'car',angle:v?Math.PI/2:0,color:pick(['#7a3b3b','#3b5a7a','#6a6a72','#7a6a3b','#3f6a4a']),loot:['gasolina','bateria','fita','chave'].filter(()=>rnd()<0.4)});}

 function spawnLoot(b,n){const pool=BUILDING_TYPES[b.type].loot;
   for(let i=0;i<n;i++)b.loot.push({item:pick(pool),x:b.x+R(18,b.w-18),y:b.y+R(18,b.h-18),qty:1});}

 // ---------- grade p/ A* ----------
 const CELL=30,COLS=Math.ceil(W/CELL),ROWS=Math.ceil(H/CELL);
 const blocked=new Uint8Array(COLS*ROWS);
 function rebuildGrid(){blocked.fill(0);
   for(const w of sim.walls){const x0=Math.floor(w.x/CELL),x1=Math.floor((w.x+w.w)/CELL),y0=Math.floor(w.y/CELL),y1=Math.floor((w.y+w.h)/CELL);
     for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(x>=0&&y>=0&&x<COLS&&y<ROWS)blocked[y*COLS+x]=1;}
   for(const o of sim.obstacles){const cx=Math.floor(o.x/CELL),cy=Math.floor(o.y/CELL);
     if(cx>=0&&cy>=0&&cx<COLS&&cy<ROWS)blocked[cy*COLS+cx]=1;}}
 rebuildGrid();
 const wallGrid=new Map();
 for(const w of sim.walls){const x0=Math.floor(w.x/120),x1=Math.floor((w.x+w.w)/120),
   y0=Math.floor(w.y/120),y1=Math.floor((w.y+w.h)/120);
   for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const k=x+','+y;
     if(!wallGrid.has(k))wallGrid.set(k,[]);wallGrid.get(k).push(w);}}
 function cellFree(x,y){const cx=Math.floor(x/CELL),cy=Math.floor(y/CELL);
   if(cx<0||cy<0||cx>=COLS||cy>=ROWS)return false;return !blocked[cy*COLS+cx];}
 function los(x1,y1,x2,y2){const d=Math.hypot(x2-x1,y2-y1),steps=Math.max(1,Math.ceil(d/14));
   for(let i=1;i<steps;i++){const t=i/steps;if(!cellFree(lerp(x1,x2,t),lerp(y1,y2,t)))return false;}return true;}
 function findPath(sx,sy,tx,ty,avoidTraps){
   if(los(sx,sy,tx,ty))return[{x:tx,y:ty}];
   const sc={x:clamp(Math.floor(sx/CELL),0,COLS-1),y:clamp(Math.floor(sy/CELL),0,ROWS-1)};
   let tc={x:clamp(Math.floor(tx/CELL),0,COLS-1),y:clamp(Math.floor(ty/CELL),0,ROWS-1)};
   if(blocked[tc.y*COLS+tc.x]){let found=null;outer:for(let r=1;r<5;r++)for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
     const nx=tc.x+dx,ny=tc.y+dy;if(nx>=0&&ny>=0&&nx<COLS&&ny<ROWS&&!blocked[ny*COLS+nx]){found={x:nx,y:ny};break outer;}}
     if(found)tc=found;else return[{x:tx,y:ty}];}
   const came=new Map(),gs=new Map(),key=(x,y)=>y*COLS+x;
   const trapCells=new Set();
   if(avoidTraps)for(const tr of sim.traps){const cx=Math.floor(tr.x/CELL),cy=Math.floor(tr.y/CELL);
     for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)trapCells.add(key(cx+dx,cy+dy));}
   const heap=[];const hpush=(f,node)=>{heap.push([f,node]);let i=heap.length-1;
     while(i>0){const p=(i-1)>>1;if(heap[p][0]<=heap[i][0])break;[heap[p],heap[i]]=[heap[i],heap[p]];i=p;}};
   const hpop=()=>{const top=heap[0],last=heap.pop();
     if(heap.length){heap[0]=last;let i=0;for(;;){let l=2*i+1,r=l+1,m=i;
       if(l<heap.length&&heap[l][0]<heap[m][0])m=l;
       if(r<heap.length&&heap[r][0]<heap[m][0])m=r;
       if(m===i)break;[heap[m],heap[i]]=[heap[i],heap[m]];i=m;}}
     return top;};
   gs.set(key(sc.x,sc.y),0);hpush(Math.hypot(sc.x-tc.x,sc.y-tc.y),sc);
   let iter=0;
   while(heap.length&&iter++<2200){
     const cur=hpop()[1];
     if(cur.x===tc.x&&cur.y===tc.y){const path=[];let k=key(cur.x,cur.y),node=cur;
       while(node){path.unshift({x:node.x*CELL+15,y:node.y*CELL+15});node=came.get(k);k=node?key(node.x,node.y):null;}
       path.push({x:tx,y:ty});
       const smooth=[];let from={x:sx,y:sy};
       for(let i=0;i<path.length;i++){if(i===path.length-1||!los(from.x,from.y,path[i+1].x,path[i+1].y)){smooth.push(path[i]);from=path[i];}}
       return smooth;}
     const cg=gs.get(key(cur.x,cur.y))||0;
     for(const[dx,dy]of[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]){
       const nx=cur.x+dx,ny=cur.y+dy;if(nx<0||ny<0||nx>=COLS||ny>=ROWS||blocked[ny*COLS+nx])continue;
       const ng=cg+Math.hypot(dx,dy)+(trapCells.has(key(nx,ny))?14:0);
       if(ng<(gs.get(key(nx,ny))??1e9)){gs.set(key(nx,ny),ng);came.set(key(nx,ny),cur);
         hpush(ng+Math.hypot(nx-tc.x,ny-tc.y),{x:nx,y:ny});}}
   }
   return[{x:tx,y:ty}];
 }

 // ---------- agentes ----------
 function randGenome(genes){const g={};for(const k of genes)g[k]=rnd();return g;}
 function childGenome(genes,hall){
   if(opts.learnRate<=0||hall.length<2)return randGenome(genes); // aprendizado desligado = genes aleatorios
   const tourney=()=>{let best=null;for(let i=0;i<3;i++){const c=pick(hall);
     if(!best||c.fitness>best.fitness)best=c;}return best;};
   const p1=tourney(),p2=tourney(),g={},mut=0.085*opts.learnRate;
   for(const k of genes){const base=rnd()<0.25?(p1.genome[k]+p2.genome[k])/2:(rnd()<0.5?p1.genome[k]:p2.genome[k]);
     g[k]=clamp(base+R(-mut,mut),0,1);}
   return g;}
 function freeSpot(edge){for(let i=0;i<60;i++){let x,y;
     if(edge){const s=RI(0,3);x=s===0?30:s===1?W-30:R(30,W-30);y=s===2?30:s===3?H-30:R(30,H-30);
       if(s<2)y=R(30,H-30);else x=R(30,W-30);}
     else{x=R(40,W-40);y=R(40,H-40);}
     if(cellFree(x,y)&&!sim.buildings.some(b=>x>b.x&&x<b.x+b.w&&y>b.y&&y<b.y+b.h))return{x,y};}
   return{x:W/2,y:H/2};}
 // variacao individual: cada agente tem corpo/ritmo proprios (nada de clones)
 function individual(){return{speedMul:R(0.82,1.22),accel:R(2.2,4.5),react:R(0.25,0.85),
   jitter:R(0.4,1.6),jitterPhase:R(0,6.28),lateral:R(-46,46),percept:R(0.8,1.25),
   turnRate:R(3.5,7),radius:R(10,13)};}
 function makeSurvivor(genome,gen){const p=freeSpot(false);const ind=individual();
   return{id:sim.idSeq++,kind:'surv',name:pick(NAMES),x:p.x,y:p.y,vx:0,vy:0,angle:R(0,6.28),
    hp:R(80,100),hunger:R(55,95),thirst:R(55,95),energy:R(60,100),fear:0,infected:0,
    genome:genome||randGenome(SURV_GENES),gen:gen||1,age:0,alive:true,ind,r:ind.radius,
    inv:{},weapon:null,armor:0,action:'explorar',target:null,path:[],pathI:0,
    decideT:R(0,0.6),actCd:0,kills:0,lootCount:0,built:0,shared:0,dmgTaken:0,
    memory:{danger:[],lootSpots:{}},color:pick(['#e8b04b','#4ba3e8','#e84b6a','#4be88a','#b04be8','#e8e04b','#4be8d8','#e87a4b']),
    groupId:0,flashlight:false,mag:0,reloadT:0,jammed:0,wear:0,skill:R(0.25,0.6),shots:0,hits:0,lastHurt:-99,fitness:0,learned:[]};}
 function makeZombie(genome,gen){const p=freeSpot(true);const ind=individual();
   return{id:sim.idSeq++,kind:'zomb',name:'Zumbi',x:p.x,y:p.y,vx:0,vy:0,angle:R(0,6.28),
    hp:R(90,140),genome:genome||randGenome(ZOMB_GENES),gen:gen||1,age:0,alive:true,ind,r:ind.radius+1,
    target:null,lastSeen:null,path:[],pathI:0,decideT:R(0,0.6),actCd:0,kills:0,dmgDealt:0,
    wanderT:0,wanderA:R(0,6.28),fitness:0,learned:[],stuckT:0,lastX:p.x,lastY:p.y};}
 for(let i=0;i<opts.survivors;i++){const s=makeSurvivor();s.inv[pick(['lata','barra','pao'])]=1;s.inv.agua=1;
   if(rnd()<0.72)s.weapon=pick(['faca','taco','pe_cabra','machete']);if(rnd()<0.35)s.inv.madeira=2;sim.survivors.push(s);}
 for(let i=0;i<opts.zombies;i++)sim.zombies.push(makeZombie());

 function event(txt,kind){sim.events.push({t:sim.time,txt,kind:kind||'info'});
   if(sim.events.length>140)sim.events.splice(0,sim.events.length-140);}
 function learn(agent,gene,delta,why){const before=agent.genome[gene];
   agent.genome[gene]=clamp(before+delta*1.9*opts.learnRate,0,1);
   if(Math.abs(agent.genome[gene]-before)>0.04&&why&&rnd()<0.5){
     const label=agent.kind==='surv'?SURV_GENE_LABEL[gene]:ZOMB_GENE_LABEL[gene];
     event((agent.kind==='surv'?agent.name:'Um zumbi')+' aprendeu: '+label+(delta>0?' +':' -')+' ('+why+')','learn');
     agent.learned.push(why);if(agent.learned.length>6)agent.learned.shift();}}
 function fitnessSurv(s){return s.age/20+s.kills*1.5+s.lootCount*0.4+s.built*2.5+s.shared*2.5-s.dmgTaken*0.015;}
 function fitnessZomb(z){return z.kills*10+z.dmgDealt*0.35+z.age/60;}
 function recordHall(hall,agent,fitness){const ex=hall.find(h=>h.id===agent.id);
   if(ex){if(fitness>ex.fitness){ex.fitness=fitness;ex.genome={...agent.genome};}return;}
   hall.push({id:agent.id,genome:{...agent.genome},fitness});
   hall.sort((a,b)=>b.fitness-a.fitness);if(hall.length>24)hall.length=24;}
 function cohort(bucket,gen,life,fit){const c=bucket[gen]||(bucket[gen]={n:0,life:0,fit:0});
   c.n++;c.life+=life;c.fit+=fit;}

 function invCount(s){return Object.values(s.inv).reduce((a,b)=>a+b,0);}
 function cap(s){return s.inv.mochila?22:10;}
 function addItem(s,item,qty){qty=qty||1;if(invCount(s)>=cap(s)&&!s.inv[item])return false;
   s.inv[item]=(s.inv[item]||0)+qty;
   const it=ITEMS[item];
   if(it&&(it.t==='weapon'||it.t==='gun')&&(!s.weapon||it.dmg*(it.pellets||1)>(ITEMS[s.weapon]?.dmg||0)*(ITEMS[s.weapon]?.pellets||1))){s.weapon=item;s.mag=it.t==='gun'?Math.min(it.mag,s.inv[it.ammo]||0):0;s.wear=0;}
   if(it&&it.t==='armor')s.armor=Math.max(s.armor,it.armor);
   if(item==='lanterna')s.flashlight=true;
   return true;}
 function useItem(s,item){if(!s.inv[item])return false;const it=ITEMS[item];if(!it)return false;
   if(it.t==='food'){s.hunger=clamp(s.hunger+it.food,0,100);}
   else if(it.t==='drink'){s.thirst=clamp(s.thirst+it.drink,0,100);if(it.energy)s.energy=clamp(s.energy+it.energy,0,100);}
   else if(it.t==='med'){s.hp=clamp(s.hp+it.heal,0,100);if(it.cure)s.infected=0;}
   else return false;
   if(--s.inv[item]<=0)delete s.inv[item];return true;}
 function bestOf(s,type,field){let best=null,bv=-1;for(const k in s.inv){const it=ITEMS[k];
   if(it&&it.t===type&&it[field]>bv){bv=it[field];best=k;}}return best;}

 function noise(x,y,radius,src){sim.noises.push({x,y,radius,t:sim.time,src});}
 function burst(x,y,color,n,spd){for(let i=0;i<n;i++){const a=R(0,6.28),v=R(spd*0.3,spd);
   sim.particles.push({x,y,vx:Math.cos(a)*v,vy:Math.sin(a)*v,life:R(0.25,0.7),color,r:R(1.5,3.5)});}
   if(sim.particles.length>500)sim.particles.splice(0,sim.particles.length-500);}

 function setPath(agent,tx,ty,avoidTraps){
   if(agent.path&&agent.pathI<agent.path.length&&agent.destX!==undefined&&
      Math.hypot(tx-agent.destX,ty-agent.destY)<70)return;
   agent.destX=tx;agent.destY=ty;
   // destino com offset lateral proprio: ninguem segue a mesma linha
   const dx=tx-agent.x,dy=ty-agent.y,d=Math.hypot(dx,dy)||1;
   const off=agent.ind.lateral*clamp(d/300,0,1);
   tx+=(-dy/d)*off;ty+=(dx/d)*off;
   agent.path=findPath(agent.x,agent.y,clamp(tx,15,W-15),clamp(ty,15,H-15),avoidTraps);
   agent.pathI=0;}

 function steer(agent,tx,ty,speed,dt){
   const dx=tx-agent.x,dy=ty-agent.y,d=Math.hypot(dx,dy);
   if(d<6)return true;
   // jitter individual de steering (ruido senoidal proprio)
   const j=Math.sin(sim.time*2.1*agent.ind.jitter+agent.ind.jitterPhase)*0.35*agent.ind.jitter;
   const baseA=Math.atan2(dy,dx)+j*clamp(d/160,0,1);
   let da=baseA-agent.angle;while(da>Math.PI)da-=2*Math.PI;while(da<-Math.PI)da+=2*Math.PI;
   agent.angle+=clamp(da,-agent.ind.turnRate*dt,agent.ind.turnRate*dt);
   const sp=speed*agent.ind.speedMul*clamp(d/50,0.25,1);
   const k=1-Math.exp(-agent.ind.accel*dt);
   agent.vx=lerp(agent.vx,Math.cos(agent.angle)*sp,k);
   agent.vy=lerp(agent.vy,Math.sin(agent.angle)*sp,k);
   return d<26;}
 function followPath(agent,speed,dt){
   if(!agent.path||agent.pathI>=agent.path.length){agent.vx*=0.85;agent.vy*=0.85;return true;}
   const wp=agent.path[agent.pathI];
   if(steer(agent,wp.x,wp.y,speed,dt))agent.pathI++;
   return agent.pathI>=agent.path.length;}
 function integrate(agent,dt){
   let nx=agent.x+agent.vx*dt,ny=agent.y+agent.vy*dt;
   // colisao com paredes/obstaculos: desliza
   const hit=(x,y)=>{const cx=Math.floor(x/120),cy=Math.floor(y/120);
     for(let gy=cy-1;gy<=cy+1;gy++)for(let gx=cx-1;gx<=cx+1;gx++){
       const bucket=wallGrid.get(gx+','+gy);if(!bucket)continue;
       for(const w of bucket)if(x>w.x-agent.r&&x<w.x+w.w+agent.r&&y>w.y-agent.r&&y<w.y+w.h+agent.r)return true;}
     for(const o of sim.obstacles)if(Math.abs(x-o.x)<44&&Math.abs(y-o.y)<44&&Math.hypot(x-o.x,y-o.y)<o.r+agent.r-2)return true;return false;};
   if(!hit(nx,ny)){agent.x=nx;agent.y=ny;}
   else if(!hit(nx,agent.y)){agent.x=nx;agent.vy*=0.4;}
   else if(!hit(agent.x,ny)){agent.y=ny;agent.vx*=0.4;}
   else{agent.vx*=-0.3;agent.vy*=-0.3;}
   agent.x=clamp(agent.x,agent.r,W-agent.r);agent.y=clamp(agent.y,agent.r,H-agent.r);}
 // colisao agente x agente: separacao suave, ninguem anda dentro de ninguem
 function separateAgents(){
   const all=sim.survivors.concat(sim.zombies).filter(a=>a.alive);
   const cell=34,grid=new Map();
   for(const a of all){const k=Math.floor(a.x/cell)+','+Math.floor(a.y/cell);
     if(!grid.has(k))grid.set(k,[]);grid.get(k).push(a);}
   for(const a of all){const cx=Math.floor(a.x/cell),cy=Math.floor(a.y/cell);
     for(let gy=cy-1;gy<=cy+1;gy++)for(let gx=cx-1;gx<=cx+1;gx++){
       const bucket=grid.get(gx+','+gy);if(!bucket)continue;
       for(const b of bucket){if(b.id<=a.id)continue;
         const dx=b.x-a.x,dy=b.y-a.y,min=a.r+b.r,d2=dx*dx+dy*dy;
         if(d2>=min*min||d2===0)continue;
         const d=Math.sqrt(d2),push=(min-d)/2+0.05,ux=dx/d,uy=dy/d;
         a.x-=ux*push;a.y-=uy*push;b.x+=ux*push;b.y+=uy*push;
         // empurrao troca um pouco de velocidade (multidao se espalha)
         a.vx-=ux*push*2.2;a.vy-=uy*push*2.2;b.vx+=ux*push*2.2;b.vy+=uy*push*2.2;}}}}
 function overlapStats(){const all=sim.survivors.concat(sim.zombies).filter(a=>a.alive);
   let max=0,sum=0,n=0;
   for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++){
     const d=dist(all[i],all[j]),ov=all[i].r+all[j].r-d;
     if(ov>0){max=Math.max(max,ov);sum+=ov;n++;}}
   return{maxOverlap:max,meanOverlap:n?sum/n:0,pairs:n};}

 function nearestZombie(s,maxD){let best=null,bd=maxD;
   for(const z of sim.zombies)if(z.alive){const d=dist(s,z);if(d<bd){bd=d;best=z;}}
   return best?{z:best,d:bd}:null;}
 function zombiesNear(x,y,r){let n=0;for(const z of sim.zombies)if(z.alive&&Math.hypot(z.x-x,z.y-y)<r)n++;return n;}
 function buildingAt(x,y){return sim.buildings.find(b=>x>b.x&&x<b.x+b.w&&y>b.y&&y<b.y+b.h)||null;}

 // ---------- decisao do sobrevivente (utilidade x genes) ----------
 function decideSurvivor(s){
   const g=s.genome,night=sim.isNight;
   const threat=nearestZombie(s,340*s.ind.percept);
   const threatD=threat?threat.d:9999;
   const horde=threat?zombiesNear(s.x,s.y,220):0;
   s.fear=clamp(horde*22+(threat?clamp(220-threatD,0,220)*0.35:0),0,100);
   const weaponPow=s.weapon?ITEMS[s.weapon].dmg:10;
   const scores={};
   scores.fugir=(threat?(340-threatD)/340:0)*(0.4+g.caution*1.5)*(1+horde*0.35)*(s.hp<45?1.5:1);
   scores.lutar=threat&&threatD<300?(0.2+g.aggression*1.15)*(weaponPow/60)*(s.hp/100)*(horde<=1?1:horde===2?0.55:0.22)*(1-g.caution*0.55):0;
   const needFood=s.hunger<55,needDrink=s.thirst<55;
   scores.saquear=(0.25+g.greed)*(needFood||needDrink?1.6:0.8)*(threatD<140?0.25:1)*(invCount(s)>=cap(s)?0.15:1);
   scores.descansar=(s.energy<32?(0.5+(1-g.nightOwl))*(night?1.4:0.7):0.02)*(threatD<200?0.1:1);
   scores.curar=(s.hp<62||s.infected>0)?(0.4+g.medic*1.2):0;
   scores.construir=(s.inv.madeira>=1||s.inv.armadilha)?(0.25+g.builder)*(night?1.35:0.85)*(threatD<160?0.2:1):0;
   scores.grupo=g.sociability*0.55*(threatD<260?1.3:0.7);
   scores.explorar=0.22+g.explorer*0.5;
   if(night&&g.nightOwl<0.35)scores.saquear*=0.55;
   let best='explorar',bv=-1;for(const k in scores)if(scores[k]>bv){bv=scores[k];best=k;}
   s.action=best;s.threat=threat?threat.z:null;
   // destino conforme a acao
   if(best==='fugir'&&threat){
     const away=Math.atan2(s.y-threat.z.y,s.x-threat.z.x)+R(-0.7,0.7)*(1.2-g.caution);
     // prefere predio seguro conhecido / longe da horda
     let tx=s.x+Math.cos(away)*420,ty=s.y+Math.sin(away)*420;
     const safe=sim.buildings.filter(b=>b.barricade>20&&Math.hypot(b.door.x-s.x,b.door.y-s.y)<520)
       .sort((a,b)=>Math.hypot(a.door.x-s.x,a.door.y-s.y)-Math.hypot(b.door.x-s.x,b.door.y-s.y))[0];
     if(safe&&g.caution>0.45){tx=safe.door.x;ty=safe.door.y;}
     setPath(s,tx,ty,true);
   }else if(best==='lutar'&&threat){setPath(s,threat.z.x,threat.z.y,false);}
   else if(best==='saquear'){
     // memoria: lugar que ja rendeu loot bom / tipo de predio pela necessidade
     const want=needDrink&&s.thirst<s.hunger?['mercado','casa','posto']:s.hp<60?['hospital','farmacia']:needFood?['mercado','casa','escola']:null;
     let cands=sim.buildings.filter(b=>b.loot.length>0);
     if(want){const f=cands.filter(b=>want.includes(b.type));if(f.length)cands=f;}
     cands=cands.map(b=>({b,score:Math.hypot(b.x+b.w/2-s.x,b.y+b.h/2-s.y)
       -(s.memory.lootSpots[b.id]||0)*180+zombiesNear(b.x+b.w/2,b.y+b.h/2,200)*g.caution*160}))
       .sort((a,b2)=>a.score-b2.score).map(o=>o.b);
     const b=cands[0];
     if(b){s.targetBuilding=b;const inside=buildingAt(s.x,s.y)===b;
       if(inside&&b.loot.length){const l=b.loot[0];setPath(s,l.x,l.y,false);}
       else setPath(s,b.door.x,b.door.y,true);}
     else{s.action='explorar';setPath(s,R(60,W-60),R(60,H-60),true);}
   }else if(best==='descansar'||best==='construir'){
     const b=buildingAt(s.x,s.y)||sim.buildings.filter(bb=>Math.hypot(bb.door.x-s.x,bb.door.y-s.y)<600)
       .sort((a,b2)=>Math.hypot(a.door.x-s.x,a.door.y-s.y)-Math.hypot(b2.door.x-s.x,b2.door.y-s.y))[0];
     if(b){s.targetBuilding=b;setPath(s,b.x+b.w/2+R(-30,30),b.y+b.h/2+R(-25,25),true);}
   }else if(best==='grupo'){
     const allies=sim.survivors.filter(o=>o.alive&&o!==s);
     if(allies.length){allies.sort((a,b)=>dist(s,a)-dist(s,b));
       const a=allies[RI(0,Math.min(2,allies.length-1))];
       setPath(s,a.x+R(-70,70),a.y+R(-70,70),true);s.groupMate=a;}
   }else if(best==='explorar'){
     const a=R(0,6.28),d=R(260,620)*(0.6+g.explorer);
     setPath(s,s.x+Math.cos(a)*d,s.y+Math.sin(a)*d,true);
   }
 }
 function craft(s){
   if(s.inv.pano>=2&&!s.inv.bandagem){s.inv.pano-=2;if(s.inv.pano<=0)delete s.inv.pano;addItem(s,'bandagem');sim.stats.crafted++;event(s.name+' fez uma bandagem','craft');return;}
   if(s.inv.garrafa&&s.inv.gasolina&&s.genome.aggression>0.4){s.inv.garrafa--;s.inv.gasolina--;
     if(s.inv.garrafa<=0)delete s.inv.garrafa;if(s.inv.gasolina<=0)delete s.inv.gasolina;
     addItem(s,'molotov');sim.stats.crafted++;event(s.name+' montou um molotov','craft');return;}
   if(s.inv.madeira>=1&&s.inv.prego&&!s.inv.armadilha){s.inv.madeira--;s.inv.prego--;
     if(s.inv.madeira<=0)delete s.inv.madeira;if(s.inv.prego<=0)delete s.inv.prego;
     addItem(s,'armadilha');sim.stats.crafted++;event(s.name+' construiu uma armadilha','craft');}}
 function survivorAct(s,dt){
   s.actCd-=dt;
   // necessidades / auto-uso
   if(s.hunger<48){const f=bestOf(s,'food','food');if(f)useItem(s,f);}
   if(s.thirst<48){const d=bestOf(s,'drink','drink');if(d)useItem(s,d);}
   if((s.hp<55||s.infected>0)&&s.genome.medic>0.25){const m=bestOf(s,'med','heal');if(m)useItem(s,m);}
   if(rnd()<dt*0.05)craft(s);
   // compartilhar com aliado necessitado
   if(s.genome.sharing>0.45&&rnd()<dt*0.4){
     const ally=sim.survivors.find(o=>o.alive&&o!==s&&dist(s,o)<90&&(o.hunger<35||o.thirst<35||o.hp<40));
     if(ally){const give=ally.hp<40?bestOf(s,'med','heal'):ally.thirst<ally.hunger?bestOf(s,'drink','drink'):bestOf(s,'food','food');
       if(give&&(s.inv[give]>1||s.genome.sharing>0.75)){s.inv[give]--;if(s.inv[give]<=0)delete s.inv[give];
         addItem(ally,give);s.shared++;sim.stats.shared++;
         learn(s,'sharing',0.03,'ajudou '+ally.name);learn(s,'sociability',0.02,'grupo unido');
         event(s.name+' compartilhou '+ITEMS[give].n+' com '+ally.name,'social');}}}
   // loot ao alcance
   const b=buildingAt(s.x,s.y);
   if(b)for(let i=b.loot.length-1;i>=0;i--){const l=b.loot[i];
     if(Math.hypot(l.x-s.x,l.y-s.y)<30&&addItem(s,l.item,l.qty)){
       b.loot.splice(i,1);s.lootCount++;sim.stats.lootTaken++;
       s.memory.lootSpots[b.id]=(s.memory.lootSpots[b.id]||0)+1;
       learn(s,'greed',0.015,'achou '+ITEMS[l.item].n);
       if(ITEMS[l.item].t==='gun')event(s.name+' pegou '+ITEMS[l.item].n+' em '+b.name,'loot');
       break;}}
   // construir barricada / armadilha
   if(s.action==='construir'&&b&&s.actCd<=0){
     if(s.inv.armadilha&&sim.traps.length<90){s.inv.armadilha--;if(s.inv.armadilha<=0)delete s.inv.armadilha;
       sim.traps.push({x:b.door.x+R(-24,24),y:b.door.y+R(-24,24),dmg:60,owner:s.id});
       s.built++;sim.stats.built++;s.actCd=2;event(s.name+' colocou armadilha na porta de '+b.name,'build');
       learn(s,'builder',0.03,'defendeu o abrigo');}
     else if(s.inv.madeira>=1&&b.barricade<160){s.inv.madeira-=1;if(s.inv.madeira<=0)delete s.inv.madeira;
       b.barricade=Math.min(160,b.barricade+55);s.built++;sim.stats.built++;s.actCd=2.5;
       event(s.name+' barricou '+b.name,'build');learn(s,'builder',0.03,'barricada pronta');}}
   // combate (armas de fogo realistas: cadencia, carregador, precisao,
   // recarga vulneravel, calibre proprio, recuo, encrave, desgaste)
   if(s.reloadT>0){s.reloadT-=dt;
     if(s.reloadT<=0&&s.weapon&&ITEMS[s.weapon].t==='gun'){const w=ITEMS[s.weapon];
       const take=Math.min(w.mag-s.mag,s.inv[w.ammo]||0);s.mag+=take;
       s.inv[w.ammo]-=take;if(s.inv[w.ammo]<=0)delete s.inv[w.ammo];
       event(s.name+' recarregou '+w.n+' ('+s.mag+'/'+w.mag+')','fight');}}
   if(s.jammed>0)s.jammed-=dt;
   const threat=s.threat&&s.threat.alive?s.threat:null;
   if(threat&&s.actCd<=0&&s.reloadT<=0&&s.jammed<=0){const d=dist(s,threat);
     let w=s.weapon?ITEMS[s.weapon]:{dmg:10,range:32,cd:0.5,noise:0};
     // aprende qual arma vale a pena: furtivo prefere silencio contra zumbi solo
     const melee=Object.keys(s.inv).find(k=>ITEMS[k].t==='weapon');
     if(w.t==='gun'&&melee&&d<64&&zombiesNear(s.x,s.y,200)<=1&&s.genome.stealth>0.62)w=ITEMS[melee];
     if(w.t==='gun'&&s.mag<=0){ // recarregar
       if(s.inv[w.ammo]>0){s.reloadT=w.reload*R(0.9,1.25);s.actCd=0.2;
         event(s.name+' recarregando '+w.n+'... (vulneravel)','fight');
         learn(s,'caution',0.02,'recarga demorada');}
       else if(d<90){s.action='fugir';learn(s,'caution',0.05,'ficou sem municao '+w.caliber);}
     }else if(d<w.range&&(s.action==='lutar'||d<70)){
       s.angle=Math.atan2(threat.y-s.y,threat.x-s.x);
       s.actCd=w.cd*R(0.9,1.15)*(w.mode==='auto'?R(0.9,1.3):1);
       if(w.t==='gun'){
         s.mag--;s.shots++;s.wear=Math.min(1,s.wear+0.004);
         if(rnd()<w.jam+s.wear*0.03){s.jammed=R(1.2,2.6);
           event(w.n+' de '+s.name+' ENCRAVOU!','danger');
           learn(s,'medic',0.01,'arma encravou');}
         noise(s.x,s.y,w.noise*(1.15-s.genome.stealth*0.4),s);
         // precisao: dispersao, distancia, movimento, ferido, noite, habilidade
         const moving=Math.hypot(s.vx,s.vy)>35?0.72:1;
         const hurt=s.hp<45?0.78:1, dark=sim.isNight&&!s.flashlight?0.8:1;
         const rangeF=d<=w.effRange?1:Math.max(0.18,1-(d-w.effRange)/w.effRange*0.75);
         const hitP=clamp((0.92-w.spread*0.028)*rangeF*moving*hurt*dark*(0.65+s.skill*0.6),0.04,0.97);
         const pellets=w.pellets||1;let hits=0;
         for(let p=0;p<pellets;p++)if(rnd()<hitP)hits++;
         if(hits>0){s.hits+=hits;s.skill=clamp(s.skill+0.006,0,1);
           const falloff=d<=w.effRange?1:Math.max(0.35,1-(d-w.effRange)/w.effRange*0.6);
           burst(threat.x,threat.y,'#ffd34b',3,120);
           damageZombie(threat,w.dmg*hits*falloff*R(0.85,1.15),s);
           learn(s,'aggression',0.008,'tiro certeiro de '+w.n);}
         else burst(threat.x+R(-30,30),threat.y+R(-30,30),'#cfc9a8',2,80);
         // recuo empurra e desalinha
         s.vx-=Math.cos(s.angle)*w.recoil*26;s.vy-=Math.sin(s.angle)*w.recoil*26;
         if(zombiesNear(s.x,s.y,420)>=5)learn(s,'stealth',0.03,'tiro atraiu a horda');
         if(s.mag===0&&s.inv[w.ammo]>0){s.reloadT=w.reload;event(s.name+' sem municao no carregador — recarregando','fight');}
       }else{
         const crit=rnd()<0.12?1.8:1;
         damageZombie(threat,w.dmg*crit*R(0.8,1.2),s);
         learn(s,'stealth',0.01,'matou em silencio');}
       if(s.inv.molotov&&zombiesNear(threat.x,threat.y,110)>=4&&s.genome.aggression>0.5){
         s.inv.molotov--;if(s.inv.molotov<=0)delete s.inv.molotov;
         for(const z of sim.zombies)if(z.alive&&Math.hypot(z.x-threat.x,z.y-threat.y)<95)damageZombie(z,70,s);
         burst(threat.x,threat.y,'#ff7a2e',26,190);noise(s.x,s.y,420,s);
         event(s.name+' jogou um molotov na horda!','fight');learn(s,'aggression',0.04,'molotov funcionou');}
     }}
 }
 function damageZombie(z,dmg,src){if(!z.alive)return;z.hp-=dmg;burst(z.x,z.y,'#7ac74f',5,110);
   if(z.hp<=0){z.alive=false;sim.stats.zombDeaths++;
     if(src&&src.kind==='surv'){src.kills++;sim.stats.killsBySurv++;
       learn(src,'aggression',0.035,'matou um zumbi');
       if(src.hp<40)learn(src,'caution',0.04,'quase morreu lutando');
       event(src.name+' matou um zumbi ('+src.kills+' no total)','fight');}
     recordHall(sim.hallZomb,z,fitnessZomb(z));cohort(sim.cohortZomb,z.gen,z.age,fitnessZomb(z));
     replaceZombie();}}
 function replaceZombie(){sim.zombReplaced++;
   if(sim.zombReplaced>=opts.zombies){sim.zombReplaced=0;sim.zombGen++;
     event('Nova geracao de zumbis: geracao '+sim.zombGen+' (mais adaptados)','evo');}
   const z=makeZombie(childGenome(ZOMB_GENES,sim.hallZomb),sim.zombGen);
   sim.zombies.push(z);}
 function damageSurvivor(s,dmg,src){if(!s.alive)return;
   const real=dmg*(1-s.armor);s.hp-=real;s.dmgTaken+=real;s.lastHurt=sim.time;
   burst(s.x,s.y,'#d63b3b',6,120);
   learn(s,'caution',0.03,'foi ferido');
   if(src&&src.kind==='zomb'){src.dmgDealt+=real;
     if(rnd()<0.09&&!s.infected){s.infected=1;event(s.name+' foi infectado!','danger');}}
   if(s.hp<=0)killSurvivor(s,src);}
 function killSurvivor(s,src){if(!s.alive)return;s.alive=false;sim.stats.survDeaths++;
   event(s.name+' morreu (viveu '+Math.round(s.age)+'s, geracao '+s.gen+')','death');
   if(src&&src.kind==='zomb'){src.kills++;sim.stats.killsByZomb++;
     learn(src,'weakHunter',0.05,'derrubou uma presa');
     learn(src,'persistence',0.04,'caca deu certo');}
   recordHall(sim.hallSurv,s,fitnessSurv(s));cohort(sim.cohortSurv,s.gen,s.age,fitnessSurv(s));
   // corpo vira zumbi as vezes
   if(rnd()<0.45){const z=makeZombie(childGenome(ZOMB_GENES,sim.hallZomb),sim.zombGen);
     z.x=s.x;z.y=s.y;sim.zombies.push(z);event(s.name+' levantou como zumbi...','death');}
   sim.survReplaced++;
   if(sim.survReplaced>=opts.survivors){sim.survReplaced=0;sim.survGen++;
     event('Nova geracao de sobreviventes: geracao '+sim.survGen,'evo');}
   const child=makeSurvivor(childGenome(SURV_GENES,sim.hallSurv),sim.survGen);
   const allies=sim.survivors.filter(o=>o.alive);
   if(allies.length){const a=pick(allies);child.x=clamp(a.x+R(-90,90),30,W-30);child.y=clamp(a.y+R(-90,90),30,H-30);}
   if(rnd()<0.6)child.weapon=pick(['faca','taco','pe_cabra']);
   child.inv[pick(['lata','barra'])]=1;child.inv.agua=1;
   sim.survivors.push(child);
   event(child.name+' chegou a cidade (geracao '+sim.survGen+', herdeiro dos melhores)','evo');}

 // ---------- zumbi ----------
 function decideZombie(z){
   const g=z.genome;const vision=(sim.isNight?285:225)*z.ind.percept*(0.7+g.hearing*0.5);
   let best=null,bs=-1e9;
   for(const s of sim.survivors){if(!s.alive)continue;const d=dist(z,s);
     if(d>vision&&!(z.lastSeen&&z.lastSeen.id===s.id&&d<vision*1.7))continue;
     if(d>90&&!los(z.x,z.y,s.x,s.y))continue;
     let score=-d+g.weakHunter*(100-s.hp)*2.2+g.persistence*60;
     if(s.flashlight&&sim.isNight)score-=g.lightAvoid*170;
     if(score>bs){bs=score;best=s;}}
   // barulho
   if(!best)for(const n of sim.noises){const d=Math.hypot(n.x-z.x,n.y-z.y);
     if(d<n.radius*(0.5+g.hearing)){z.lastSeen={x:n.x+R(-40,40)*(1.2-g.hearing),y:n.y+R(-40,40)*(1.2-g.hearing),t:sim.time};
       learn(z,'hearing',0.01,'seguiu um barulho');break;}}
   if(best){z.target=best;z.lastSeen={x:best.x,y:best.y,id:best.id,t:sim.time};
     // flanquear: mira num ponto lateral do alvo, cada um do seu lado
     const a=Math.atan2(best.y-z.y,best.x-z.x)+Math.PI/2*(z.ind.lateral>0?1:-1);
     const flank=g.flanker*90*clamp(dist(z,best)/300,0,1);
     setPath(z,best.x+Math.cos(a)*flank,best.y+Math.sin(a)*flank,g.trapAvoid>0.45);
   }else if(z.lastSeen&&sim.time-z.lastSeen.t<14*(0.5+g.persistence)){
     setPath(z,z.lastSeen.x,z.lastSeen.y,g.trapAvoid>0.45);
   }else{z.target=null;
     // horda: deriva pra perto dos outros zumbis + vagueia
     if(g.horde>0.4&&rnd()<g.horde){let cx=0,cy=0,n=0;
       for(const o of sim.zombies)if(o.alive&&o!==z&&dist(z,o)<320){cx+=o.x;cy+=o.y;n++;}
       if(n>1){setPath(z,cx/n+R(-160,160),cy/n+R(-160,160),g.trapAvoid>0.45);return;}}
     const a=z.wanderA+R(-0.9,0.9);z.wanderA=a;
     setPath(z,z.x+Math.cos(a)*R(220,520),z.y+Math.sin(a)*R(220,520),g.trapAvoid>0.45);}
 }
 function zombieAct(z,dt){
   z.actCd-=dt;
   // armadilhas
   for(let i=sim.traps.length-1;i>=0;i--){const tr=sim.traps[i];
     if(Math.hypot(tr.x-z.x,tr.y-z.y)<24){sim.traps.splice(i,1);
       learn(z,'trapAvoid',0.09,'caiu numa armadilha');
       burst(z.x,z.y,'#c9c9c9',10,150);damageZombie(z,tr.dmg,null);
       event('Zumbi caiu numa armadilha e aprendeu a evita-las','trap');return;}}
   // barricada na frente
   const b=buildingAt(z.x,z.y);
   if(z.target&&z.target.alive){const d=dist(z,z.target);
     if(d<z.r+z.target.r+16&&z.actCd<=0){z.actCd=R(0.7,1.15);
       z.angle=Math.atan2(z.target.y-z.y,z.target.x-z.x);
       damageSurvivor(z.target,R(4,9)*(sim.isNight?1.25:1),z);return;}}
   if(!b){for(const bb of sim.buildings){if(bb.barricade>0&&Math.hypot(bb.door.x-z.x,bb.door.y-z.y)<42&&z.actCd<=0){
     z.actCd=1;bb.barricade-=R(6,13);burst(bb.door.x,bb.door.y,'#a9805a',6,100);
     if(bb.barricade<=0){bb.barricade=0;event('Zumbis derrubaram a barricada de '+bb.name+'!','danger');}
     learn(z,'persistence',0.02,'forca a barricada');break;}}}
 }

 function step(dt){
   sim.time+=dt;sim.tick++;
   const dayT=(sim.time%sim.dayLength)/sim.dayLength;
   sim.dayT=dayT;sim.isNight=dayT>0.62||dayT<0.04;
   sim.clockH=Math.floor(dayT*24);sim.clockM=Math.floor((dayT*24%1)*60);
   // clima
   sim.weatherT-=dt;
   if(sim.weatherT<=0){sim.weatherT=R(50,110);const w=rnd();
     sim.weather=w<0.55?'limpo':w<0.8?'chuva':'neblina';
     if(sim.weather!=='limpo')event('Clima: '+sim.weather+' (visao reduzida)','info');}
   sim.noises=sim.noises.filter(n=>sim.time-n.t<2.5);
   // restock lento de loot (suprimentos "encontrados" / drops)
   if(rnd()<dt*0.12){const b=pick(sim.buildings);if(b.loot.length<12)spawnLoot(b,RI(1,3));}
   if(rnd()<dt*0.02)event('Um aviao de suprimentos passou pela cidade','info');

   for(const s of sim.survivors){if(!s.alive)continue;s.age+=dt;
     s.hunger=clamp(s.hunger-dt*0.26,0,100);s.thirst=clamp(s.thirst-dt*0.36,0,100);
     const resting=s.action==='descansar'&&Math.hypot(s.vx,s.vy)<14;
     s.energy=clamp(s.energy+(resting?dt*3.2:-dt*0.5),0,100);
     if(s.hunger<=0||s.thirst<=0)s.hp-=dt*1.6;
     if(s.infected>0){s.infected+=dt*0.55;s.hp-=dt*0.8;
       if(s.infected>100){killSurvivor(s,null);continue;}}
     if(s.hp<100&&s.hunger>50&&s.thirst>50)s.hp=clamp(s.hp+dt*0.35,0,100);
     if(s.hp<=0){killSurvivor(s,null);continue;}
     s.decideT-=dt;
     if(s.decideT<=0){s.decideT=s.ind.react*R(0.8,1.4);decideSurvivor(s);}
     survivorAct(s,dt);
     const base=s.action==='fugir'?138:s.action==='lutar'?104:s.action==='descansar'?55:88;
     const tired=s.energy<25?0.62:1,hung=s.hunger<15||s.thirst<15?0.75:1;
     followPath(s,base*tired*hung,dt);
     if(s.action==='fugir'&&s.threat&&dist(s,s.threat)>330)learn(s,'caution',0.02,'fugir funcionou');
     integrate(s,dt);
     s.fitness=fitnessSurv(s);}
   for(const z of sim.zombies){if(!z.alive)continue;z.age+=dt;
     z.maxHp=120+Math.min(90,z.age*0.12+z.kills*22); // veterano = mais duro
     if(z.hp<z.maxHp)z.hp=Math.min(z.maxHp,z.hp+dt*(0.5+z.genome.persistence*1.1));
     z.decideT-=dt;
     if(z.decideT<=0){z.decideT=z.ind.react*R(0.9,1.6);decideZombie(z);}
     zombieAct(z,dt);
     const chasing=z.target&&z.target.alive;
     const base=(chasing?76+z.genome.sprinter*34:48)*(sim.isNight?1.12:1);
     followPath(z,base,dt);integrate(z,dt);
     z.fitness=fitnessZomb(z);}
   separateAgents();separateAgents();
   // particulas
   for(let i=sim.particles.length-1;i>=0;i--){const p=sim.particles[i];
     p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vx*=0.9;p.vy*=0.9;
     if(p.life<=0)sim.particles.splice(i,1);}
   // historico p/ grafico
   if(sim.tick%30===0){const aliveS=sim.survivors.filter(s=>s.alive);
     const aliveZ=sim.zombies.filter(z=>z.alive);
     sim.history.push({t:sim.time,surv:aliveS.length,zomb:aliveZ.length,
       survGen:sim.survGen,zombGen:sim.zombGen,
       fitS:aliveS.length?aliveS.reduce((a,s)=>a+s.fitness,0)/aliveS.length:0,
       fitZ:aliveZ.length?aliveZ.reduce((a,z)=>a+z.fitness,0)/aliveZ.length:0,
       avgAgeS:aliveS.length?aliveS.reduce((a,s)=>a+s.age,0)/aliveS.length:0});
     if(sim.history.length>600)sim.history.shift();}
   if(sim.tick%900===0){for(const s of sim.survivors)if(s.alive&&s.age>60)recordHall(sim.hallSurv,s,fitnessSurv(s));
     for(const z of sim.zombies)if(z.alive&&z.age>60)recordHall(sim.hallZomb,z,fitnessZomb(z));}
   // limpa mortos antigos (mantem arrays enxutos)
   if(sim.tick%600===0){sim.survivors=sim.survivors.filter(s=>s.alive);
     sim.zombies=sim.zombies.filter(z=>z.alive);}
 }
 sim.step=step;sim.overlapStats=overlapStats;sim.event=event;
 sim.ITEMS=ITEMS;sim.SURV_GENES=SURV_GENES;sim.ZOMB_GENES=ZOMB_GENES;
 sim.SURV_GENE_LABEL=SURV_GENE_LABEL;sim.ZOMB_GENE_LABEL=ZOMB_GENE_LABEL;
 sim.BUILDING_TYPES=BUILDING_TYPES;
 return sim;
}
const api={createSim,ITEMS,SURV_GENES,ZOMB_GENES,SURV_GENE_LABEL,ZOMB_GENE_LABEL,BUILDING_TYPES};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.ApocalipseSim=api;
})(typeof window!=='undefined'?window:globalThis);
