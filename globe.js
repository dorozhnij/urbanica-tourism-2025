/* OpenFreeMap basemap and tourism markers. The canvas globe remains an offline fallback. */
(function () {
  if (!window.maplibregl) return;
  const COLOR = '#f46b45';
  const TRACK = 'rgba(244,107,69,.25)';
  const CIRCLE_SCALE = .68;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const maxGuests = Math.max(1, ...(window.TOURISM_DATA || []).map(p => p.guests || 0));
  // Marker area grows linearly with annual placements, with a small visibility floor.
  const radius = (guests, ring) => {
    const min = ring ? 6 : 3;
    const max = ring ? 40 : 30;
    const share = Math.max(0, guests || 0) / maxGuests;
    return Math.sqrt(min * min + (max * max - min * min) * share) * (ring ? 1 : CIRCLE_SCALE);
  };
  window.TourGlobe = class {
    constructor(canvas, points, onSelect) {
      this.canvas = canvas;
      this.points = points;
      this.onSelect = onSelect;
      this.card = document.getElementById('map-card');
      this.search = document.querySelector('.globe-search');
      this.hit = [];
      this.selected = null;
      this.ready = false;
      this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const host = canvas.parentElement;
      canvas.hidden = true;
      const mapNode = document.createElement('div');
      mapNode.className = 'tile-map';
      host.prepend(mapNode);
      mapNode.addEventListener('pointerdown', () => {this.interacted = true;}, {passive:true});
      mapNode.addEventListener('wheel', () => {this.interacted = true;}, {passive:true});
      const topPadding = () => Math.min(320, Math.round(host.clientHeight * .34));
      this.map = new maplibregl.Map({
        container: mapNode,
        style: 'https://tiles.openfreemap.org/styles/positron',
        center: this.reduceMotion ? [90, 56] : [155, 54],
        zoom: this.reduceMotion ? 1.32 : 1.08, maxZoom: 18,
        projection: {type: 'globe'},
        attributionControl: {
          compact: true,
          customAttribution: '<a href="https://maplibre.org/" target="_blank" rel="noopener noreferrer">MapLibre</a>'
        }
      });
      this.map.setPadding({top: topPadding(), right: 0, bottom: 0, left: 0});
      const attribution = mapNode.querySelector('.maplibregl-ctrl-attrib');
      if (attribution) {
        attribution.open = false;
        attribution.classList.remove('maplibregl-compact-show');
        const toggle = attribution.querySelector('summary');
        toggle.title = 'Источники карты';
        toggle.setAttribute('aria-label', 'Источники карты');
      }
      this.map.dragRotate.disable();
      this.map.touchZoomRotate.disableRotation();
      this.map.on('style.load', () => {
        this.map.setProjection({type: 'globe'});
        for (const layer of this.map.getStyle().layers || []) {
          if (layer.type === 'line' && /boundary|admin|border|country/i.test(layer.id)) {
            this.map.setLayoutProperty(layer.id, 'visibility', 'none');
          }
          if (layer.type === 'symbol' && /(?:^|[-_])country(?:[-_]|$)/i.test(layer.id)) {
            this.map.setLayoutProperty(layer.id, 'visibility', 'none');
          }
          if (layer.type === 'symbol' && layer['source-layer'] === 'place' &&
              ['label_other', 'label_village', 'label_town', 'label_state', 'label_city', 'label_city_capital'].includes(layer.id)) {
            this.map.setLayoutProperty(layer.id, 'text-field',
              ['coalesce', ['get', 'name:ru'], ['get', 'name']]);
          }
          if (layer.type === 'symbol' && layer['source-layer'] === 'water_name') {
            this.map.setFilter(layer.id, ['all', layer.filter || true,
              ['match', ['get', 'class'], ['sea', 'ocean', 'bay', 'strait'], false, true]]);
          }
        }
        this.addPoints();
      });
      this.map.on('load', () => {
        this.ready = true;
        requestAnimationFrame(() => {
          mapNode.classList.add('is-visible');
          if (!this.reduceMotion && !this.interacted) {
            this.map.easeTo({center:[90,56],zoom:1.32,duration:2800,
              easing:t=>1-Math.pow(1-t,3)});
          }
        });
      });
      this.map.on('click', e => {
        const p = this.pick(e.point);
        if (p) this.select(p, false);
      });
      this.map.on('mousemove', e => {
        const p = this.pick(e.point);
        this.map.getCanvas().style.cursor = p ? 'pointer' : '';
      });
      const overlay = document.createElement('canvas');
      overlay.className = 'ring-overlay';
      overlay.setAttribute('aria-hidden', 'true');
      mapNode.append(overlay);
      this.overlay = overlay;
      this.ctx = overlay.getContext('2d');
      this.map.on('render', () => this.drawRings());
      new ResizeObserver(() => {
        this.map.resize();
        const top = topPadding();
        if (this.map.getPadding().top !== top) this.map.setPadding({top, right: 0, bottom: 0, left: 0});
        this.drawRings();
      }).observe(mapNode);
    }
    addPoints() {
      if (this.map.getSource('tourism')) return;
      const features = this.points.map(p => ({
        type:'Feature', id:p.id, geometry:{type:'Point',coordinates:[p.lon,p.lat]},
        properties:{id:p.id, radius:radius(p.guests,false)}
      }));
      this.map.addSource('tourism', {type:'geojson',data:{type:'FeatureCollection',features}});
      this.map.addLayer({id:'tourism-circles',type:'circle',source:'tourism',maxzoom:5,
        paint:{'circle-radius':['get','radius'],'circle-color':COLOR,'circle-opacity':.52,
          'circle-stroke-width':1,'circle-stroke-color':COLOR,'circle-stroke-opacity':.86}});
      this.syncSelection();
    }
    syncSelection(previousId) {
      if (!this.map.getLayer('tourism-circles')) return;
      if (previousId != null) this.map.setFeatureState({source:'tourism',id:previousId},{selected:false});
      if (this.selected) this.map.setFeatureState({source:'tourism',id:this.selected.id},{selected:true});
      const active=Boolean(this.selected);
      const chosen=['boolean',['feature-state','selected'],false];
      this.map.setPaintProperty('tourism-circles','circle-opacity',['case',chosen,.88,active ? .14 : .52]);
      this.map.setPaintProperty('tourism-circles','circle-stroke-opacity',['case',chosen,1,active ? .22 : .86]);
      this.map.setPaintProperty('tourism-circles','circle-stroke-width',['case',chosen,2.2,1]);
    }
    positionCard() {
      if (!this.selected || this.card.hidden) return;
      const {x,y}=this.map.project([this.selected.lon,this.selected.lat]);
      const w=this.map.getContainer().clientWidth,h=this.map.getContainer().clientHeight;
      if (!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>w||y<0||y>h) {
        this.card.style.visibility='hidden';return;
      }
      const cw=this.card.offsetWidth,ch=this.card.offsetHeight;
      const gap=radius(this.selected.guests,this.map.getZoom()>=5)+16;
      const side=x+gap+cw>w-12?'left':'right';
      const left=clamp(side==='right'?x+gap:x-gap-cw,12,Math.max(12,w-cw-12));
      let top=clamp(y-ch/2,12,Math.max(12,h-ch-12));
      const search=this.search.getBoundingClientRect(),host=this.map.getContainer().getBoundingClientRect();
      const sx=search.left-host.left,sy=search.top-host.top;
      if(left<sx+search.width&&left+cw>sx&&top<sy+search.height&&top+ch>sy){
        const below=sy+search.height+9;
        top=below+ch<=h-12?below:clamp(sy-ch-9,12,Math.max(12,h-ch-12));
      }
      this.card.dataset.side=side;
      this.card.style.setProperty('--pointer-y',clamp(y-top,15,ch-15)+'px');
      this.card.style.left=left+'px';this.card.style.top=top+'px';
      this.card.style.visibility='visible';
    }
    drawRings() {
      if (!this.overlay || !this.map) return;
      const w=this.map.getContainer().clientWidth,h=this.map.getContainer().clientHeight;
      if (!w || !h) return;
      const dpr=Math.min(devicePixelRatio||1,2);
      if(this.overlay.width!==Math.round(w*dpr)||this.overlay.height!==Math.round(h*dpr)){
        this.overlay.width=Math.round(w*dpr);this.overlay.height=Math.round(h*dpr);
      }
      const c=this.ctx;c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);
      this.positionCard();
      this.hit=[];
      if(this.map.getZoom()<5)return;
      const bounds=this.map.getBounds();
      const visible=[];
      for(const p of this.points) {
        if(!bounds.contains([p.lon,p.lat]))continue;
        const q=this.map.project([p.lon,p.lat]);
        if(q.x<0||q.y<0||q.x>w||q.y>h)continue;
        const r=radius(p.guests,true);
        visible.push({p,q,r});
        this.hit.push({x:q.x,y:q.y,r,p});
      }
      const selected=visible.find(item=>item.p.id===this.selected?.id);
      const draw=item=>{
        const {p,q,r}=item;
        const focused=p.id===this.selected?.id;
        c.globalAlpha=this.selected && !focused ? .18 : 1;
        c.lineWidth=focused?Math.max(3,r*.26):Math.max(2,r*.18);
        c.lineCap='round';
        c.beginPath();c.arc(q.x,q.y,r,0,Math.PI*2);c.strokeStyle=TRACK;c.stroke();
        c.beginPath();c.arc(q.x,q.y,r,-Math.PI/2,-Math.PI/2+Math.PI*2*clamp(p.k/100,0,1));c.strokeStyle=COLOR;c.stroke();
      };
      for(const item of visible) if(item!==selected)draw(item);
      if(selected)draw(selected);
      c.globalAlpha=1;
    }
    pick(point) {
      if (this.map.getZoom()<5) {
        if (!this.map.getLayer('tourism-circles')) return null;
        const f=this.map.queryRenderedFeatures(point,{layers:['tourism-circles']})[0];
        return f && this.points.find(p=>p.id===f.properties.id);
      }
      let best=null,dist=Infinity;
      for(const q of this.hit){
        const d=(q.x-point.x)**2+(q.y-point.y)**2;
        if(d<Math.max(9,q.r+5)**2&&d<dist){best=q.p;dist=d;}
      }
      return best;
    }
    zoomBy(f) {this.interacted=true;this.map.easeTo({zoom:clamp(this.map.getZoom()+Math.log2(f)*1.8,0,18),duration:280});}
    clearSelection() {
      const previousId=this.selected?.id;
      this.selected=null;
      this.syncSelection(previousId);
      this.card.hidden=true;
      this.drawRings();
    }
    reset() {
      this.interacted=true;
      this.clearSelection();
      this.map.flyTo({center:[90,56],zoom:1.32,duration:800});
    }
    select(p, center=true) {
      this.interacted=true;
      const previousId=this.selected?.id;
      this.selected=p;
      this.syncSelection(previousId);
      this.onSelect(p);
      if(center)this.map.flyTo({center:[p.lon,p.lat],zoom:Math.max(this.map.getZoom(),8),duration:900});
      this.drawRings();
    }
  };
})();
