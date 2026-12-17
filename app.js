(function () {
  'use strict';
  const data = window.TOURISM_DATA || [];
  const byId = new Map(data.map(r => [r.id, r]));
  const grouped = new Intl.NumberFormat('ru-RU');
  const fmt = {format: v => Math.abs(Number(v)) < 10000 ? String(v) : grouped.format(v)};
  const dec = (v, n=1) => new Intl.NumberFormat('ru-RU',{minimumFractionDigits:n,maximumFractionDigits:n}).format(v);
  const plain = s => String(s ?? '').replaceAll('ё','е').replaceAll('Ё','Е');
  const esc = s => plain(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const mapped = r => Number.isFinite(r.lat) && Number.isFinite(r.lon);
  const norm = s => String(s).toLocaleLowerCase('ru').replaceAll('ё','е').trim();
  const points = data.filter(r => r.k!==null && mapped(r));
  const card = document.getElementById('map-card');
  
  const globe = new window.TourGlobe(document.getElementById('globe'),points,r=>{
    card.hidden=false;
    card.style.visibility='hidden';
    card.innerHTML='<button class="map-card__close" type="button" data-close-card aria-label="Закрыть сведения">×</button>'+ 
      '<strong class="map-card__name">'+esc(r.name)+'</strong><span class="map-card__region">'+esc(r.region)+'</span>'+ 
      '<div class="map-card__metric map-card__metric--load"><span>Загрузка мест</span><b>'+dec(r.k,0)+'%</b></div>'+ 
      '<div class="map-card__metric"><span>Число мест</span><b>'+(r.places===null?'н/д':fmt.format(r.places))+'</b></div>'+ 
      '<div class="map-card__metric"><span>Размещено за год</span><b>'+(r.guests===null?'н/д':fmt.format(r.guests))+'</b></div>';
  });
  document.getElementById('zoom-in').onclick=()=>globe.zoomBy(1.5);
  document.getElementById('zoom-out').onclick=()=>globe.zoomBy(1/1.5);
  document.getElementById('reset-map').onclick=()=>{globe.reset();card.hidden=true;};
  card.addEventListener('click',e=>{if(e.target.closest('[data-close-card]'))globe.clearSelection();});
  function locate(r) {
    if(!r || !mapped(r))return;
    globe.select(r);
    document.getElementById('map').scrollIntoView({behavior:'smooth',block:'center'});
  }
  document.addEventListener('click',e=>{
    const button=e.target.closest('[data-locate]');
    if(button)locate(byId.get(button.dataset.locate));
  });
  const search=document.getElementById('map-search'), results=document.getElementById('search-results');
  const searchHint='Найти населенный пункт';
  const hintNames=[...new Set(points.map(r=>plain(r.name)).filter(name=>name.length>=3&&name.length<=32))];
  let hintTimer, hintIndex=-1, hintRun=0;
  const canAnimateHint=()=>!document.hidden&&document.activeElement!==search&&!search.value&&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches&&hintNames.length>0;
  function stopHint(){
    ++hintRun;
    clearTimeout(hintTimer);
    search.placeholder=searchHint;
  }
  function startHint(){
    stopHint();
    if(!canAnimateHint())return;
    const run=hintRun;
    function nextName(){
      if(run!==hintRun||!canAnimateHint())return;
      let next=Math.floor(Math.random()*hintNames.length);
      if(hintNames.length>1&&next===hintIndex)next=(next+1)%hintNames.length;
      hintIndex=next;
      const name=hintNames[next];
      let length=0;
      function type(){
        if(run!==hintRun||!canAnimateHint())return;
        search.placeholder=name.slice(0,++length);
        hintTimer=setTimeout(length<name.length?type:erase,length<name.length?95:1600);
      }
      function erase(){
        if(run!==hintRun||!canAnimateHint())return;
        search.placeholder=name.slice(0,--length);
        hintTimer=setTimeout(length>0?erase:nextName,length>0?45:450);
      }
      type();
    }
    hintTimer=setTimeout(nextName,700);
  }
  search.addEventListener('focus',stopHint);
  search.addEventListener('blur',startHint);
  search.addEventListener('input',()=>{if(search.value)stopHint();});
  document.addEventListener('visibilitychange',()=>document.hidden?stopHint():startHint());
  startHint();
  function searchUpdate(){
    const q=norm(search.value);
    if(!q){results.hidden=true;return;}
    const found=points.filter(r=>norm(r.name+' '+r.region).includes(q))
      .sort((a,b)=>Number(norm(b.name).startsWith(q))-Number(norm(a.name).startsWith(q)) || a.name.localeCompare(b.name,'ru')).slice(0,12);
    results.innerHTML=found.length?found.map(r=>'<button type="button" data-choice="'+esc(r.id)+'"><strong>'+esc(r.name)+'</strong><small>'+esc(r.region)+' · '+dec(r.k,0)+'%</small></button>').join(''):'<button type="button" disabled>Ничего не найдено</button>';
    results.hidden=false;
  }
  search.addEventListener('input',searchUpdate);
  search.addEventListener('keydown',e=>{
    if(e.key==='Escape')results.hidden=true;
    if(e.key==='Enter'){const b=results.querySelector('[data-choice]');if(b){e.preventDefault();b.click();}}
    if(e.key==='ArrowDown'&&!results.hidden){e.preventDefault();results.querySelector('[data-choice]')?.focus();}
  });
  results.addEventListener('click',e=>{
    const b=e.target.closest('[data-choice]');if(!b)return;
    const r=byId.get(b.dataset.choice);globe.select(r);search.value=plain(r.name);results.hidden=true;
  });
  document.addEventListener('click',e=>{if(!e.target.closest('.globe-search'))results.hidden=true;});
  function cityLabel(r){
    return mapped(r)&&r.k!==null?'<button class="row-label" type="button" data-locate="'+esc(r.id)+'">'+esc(r.name)+'</button>':esc(r.name);
  }
  function score(v){
    return '<div class="score"><i style="--v:'+Math.min(100,Math.max(0,v))+'%"></i><b>'+dec(v)+'%</b></div>';
  }
  const million=['Москва','Санкт-Петербург','Новосибирск','Екатеринбург','Казань','Красноярск',
    'Нижний Новгород','Челябинск','Уфа','Самара','Ростов-на-Дону','Краснодар','Омск','Воронеж','Пермь','Волгоград'];
  const millionRows=million.map(name=>data.find(r=>r.city&&r.name===name)).filter(r=>r&&r.k!==null);
  millionRows.sort((a,b)=>b.k-a.k||a.name.localeCompare(b.name,'ru'));
  document.getElementById('million-rows').innerHTML=millionRows.map((r,i)=>
    '<tr><td>'+(i+1)+'</td><td>'+cityLabel(r)+'</td><td>'+score(r.k)+'</td></tr>').join('');
  const foreignRows=data.filter(r=>r.city&&r.pop>100000&&r.guests>0&&r.foreign!==null)
    .sort((a,b)=>b.foreign/b.guests-a.foreign/a.guests || b.guests-a.guests || a.name.localeCompare(b.name,'ru')).slice(0,10);
  document.getElementById('foreign-rows').innerHTML=foreignRows.map((r,i)=>
    '<tr><td>'+(i+1)+'</td><td>'+cityLabel(r)+'</td><td>'+score(100*r.foreign/r.guests)+'</td></tr>').join('');
  const sizeGroups=[
    {label:'100–9999 жителей',min:100,max:10000},
    {label:'10–99 тыс. жителей',min:10000,max:100000},
    {label:'100–999 тыс. жителей',min:100000,max:1000000},
    {label:'1 млн и более',min:1000000,max:Infinity}
  ];
  const sizeStats=sizeGroups.map(group=>{
    const values=data.filter(r=>r.k!==null&&r.pop>=group.min&&r.pop<group.max)
      .map(r=>r.k).sort((a,b)=>a-b);
    const n=values.length, mid=Math.floor(n/2);
    return {...group,n,median:n%2?values[mid]:(values[mid-1]+values[mid])/2,
      under30:values.filter(value=>value<30).length};
  });
  document.getElementById('size-rows').innerHTML=sizeStats.map(group=>
    '<tr><td><strong>'+group.label+'</strong></td><td>'+score(group.median)+'</td></tr>').join('');
  document.getElementById('size-summary').textContent='Медианная загрузка растет с '+dec(sizeStats[0].median)+
    '% в пунктах до 10 тыс. жителей до '+dec(sizeStats[3].median)+'% в городах-миллионниках. '+
    'Загрузка ниже 30% встречается у '+dec(100*sizeStats[0].under30/sizeStats[0].n)+
    '% малых пунктов и у '+dec(100*sizeStats[3].under30/sizeStats[3].n)+'% миллионников.';
  const regionGroups=new Map();
  for(const r of data.filter(r=>r.pop>=100&&r.guests>0)){
    if(!regionGroups.has(r.region))regionGroups.set(r.region,[]);
    regionGroups.get(r.region).push(r);
  }
  const regionCards=[...regionGroups].map(([region,rows])=>({
    region,rows:rows.sort((a,b)=>b.guests/b.pop-a.guests/a.pop||b.guests-a.guests||a.name.localeCompare(b.name,'ru')).slice(0,3)
  })).sort((a,b)=>a.region.localeCompare(b.region,'ru'));
  const regionSearch=document.getElementById('region-search');
  function renderRegionCards(){
    const query=norm(regionSearch.value);
    const visible=regionCards.filter(group=>norm(group.region).includes(query));
    document.getElementById('region-count').textContent=query?'Найдено: '+visible.length+' из '+regionCards.length:'Регионов: '+regionCards.length;
    document.getElementById('region-grid').innerHTML=visible.length?visible.map(group=>
      '<article class="region-card"><h3>'+esc(group.region)+'</h3><ol>'+group.rows.map((r,i)=>
      '<li><span class="region-rank">'+(i+1)+'</span><div class="region-place">'+cityLabel(r)+
      '<small>Размещено '+fmt.format(r.guests)+' · жителей '+fmt.format(r.pop)+'</small></div>'+ 
      '<b class="region-ratio">'+dec(r.guests/r.pop,2)+'×</b></li>').join('')+'</ol></article>').join(''):
      '<p class="region-empty">Регион не найден</p>';
  }
  regionSearch.addEventListener('input',renderRegionCards);
  renderRegionCards();
})();
