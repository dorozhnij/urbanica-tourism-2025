/* Lightweight offline orthographic globe. All coordinates are WGS84. */
(function () {
  const RAD = Math.PI / 180;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const wrap = x => ((x + 180) % 360 + 360) % 360 - 180;
  const ORANGE = '#f46b45';
  const TRACK = 'rgba(244,107,69,.23)';
  const CIRCLE_SCALE = .68;
  const maxGuests = Math.max(1, ...(window.TOURISM_DATA || []).map(p => p.guests || 0));
  // A cube-root scale keeps small settlements visible while preserving size order.
  function markerRadius(guests, rings) {
    const min = rings ? 6 : 3;
    const max = rings ? 40 : 30;
    return Math.sqrt(min * min + (max * max - min * min) * Math.max(0, guests || 0) / maxGuests) * (rings ? 1 : CIRCLE_SCALE);
  }
  function drawRing(ctx, x, y, radius, pct, focused=false) {
    const width = focused ? Math.max(3, radius * .24) : Math.max(2, radius * .16);
    const start = -Math.PI / 2;
    ctx.save();
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = TRACK; ctx.stroke();
    if (pct > 0) {
      ctx.beginPath(); ctx.arc(x, y, radius, start, start + Math.PI * 2 * clamp(pct / 100, 0, 1));
      ctx.strokeStyle = ORANGE; ctx.stroke();
    }
    ctx.restore();
  }
  window.TourGlobe = class {
    constructor(canvas, points, onSelect) {
      this.canvas = canvas; this.ctx = canvas.getContext('2d');
      this.points = points; this.onSelect = onSelect;
      this.card = document.getElementById('map-card');
      this.search = document.querySelector('.globe-search');
      this.selected = null; this.hit = []; this.drag = null;
      this.introActive = false;
      this.reset();
      const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if(!reduceMotion){
        this.lon=155;this.lat=54;this.zoom=.84;this.introActive=true;this.schedule();
        this.introTimer=setTimeout(()=>{
          const start=performance.now();
          const step=now=>{
            if(!this.introActive)return;
            const t=Math.min(1,(now-start)/2800),ease=1-Math.pow(1-t,3);
            this.lon=155-65*ease;this.lat=54+2*ease;this.zoom=.84+.16*ease;
            this.schedule();
            if(t<1)this.introFrame=requestAnimationFrame(step);
            else this.introActive=false;
          };
          this.introFrame=requestAnimationFrame(step);
        },180);
      }
      requestAnimationFrame(()=>canvas.classList.add('is-visible'));
      new ResizeObserver(() => this.resize()).observe(canvas);
      canvas.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        this.cancelIntro();
        this.drag = {x:e.clientX, y:e.clientY, lon:this.lon, lat:this.lat, moved:false};
        canvas.setPointerCapture(e.pointerId); canvas.classList.add('dragging');
      });
      canvas.addEventListener('pointermove', e => {
        if (this.drag) {
          const dx=e.clientX-this.drag.x, dy=e.clientY-this.drag.y;
          if (Math.abs(dx)+Math.abs(dy)>4) this.drag.moved=true;
          if (this.drag.moved) {
            const scale=55/Math.max(100,this.radius || 100);
            this.lon=wrap(this.drag.lon-dx*scale); this.lat=clamp(this.drag.lat+dy*scale,-85,85);
            this.schedule();
          }
        }
      });
      canvas.addEventListener('pointerup', e => {
        if (this.drag && !this.drag.moved) {
          const p=this.nearest(e.clientX,e.clientY);
          if(p) this.select(p,false);
        }
        this.drag=null; canvas.classList.remove('dragging');
      });
      canvas.addEventListener('pointercancel', () => {this.drag=null;canvas.classList.remove('dragging');});
      canvas.addEventListener('wheel', e => {
        const zone = canvas.getBoundingClientRect();
        if (e.clientY > zone.bottom - Math.max(140, zone.height * .24) && !e.ctrlKey) return;
        this.cancelIntro();
        e.preventDefault(); this.zoomBy(e.deltaY<0?1.32:1/1.32);
      },{passive:false});
      canvas.addEventListener('keydown', e => {
        const dirs={ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,8],ArrowDown:[0,-8]};
        if(dirs[e.key]){e.preventDefault();this.cancelIntro();this.lon=wrap(this.lon+dirs[e.key][0]);this.lat=clamp(this.lat+dirs[e.key][1],-85,85);this.schedule();}
        else if(['+','=','-'].includes(e.key)){e.preventDefault();this.zoomBy(e.key==='-'?1/1.45:1.45);}
      });
    }
    cancelIntro() {this.introActive=false;clearTimeout(this.introTimer);cancelAnimationFrame(this.introFrame);}
    reset() {this.cancelIntro();this.lon=90;this.lat=56;this.zoom=1;this.selected=null;this.card.hidden=true;this.resize();}
    clearSelection() {this.selected=null;this.card.hidden=true;this.schedule();}
    resize() {
      const r=this.canvas.getBoundingClientRect(), dpr=Math.min(window.devicePixelRatio||1,2);
      if(!r.width || !r.height)return;
      this.w=r.width;this.h=r.height;this.dpr=dpr;
      this.canvas.width=Math.round(r.width*dpr);this.canvas.height=Math.round(r.height*dpr);
      this.schedule();
    }
    zoomBy(f) {this.cancelIntro();this.zoom=clamp(this.zoom*f,.72,12);this.schedule();}
    select(p, center=true) {
      this.cancelIntro();
      this.selected=p;
      if(center && Number.isFinite(p.lat) && Number.isFinite(p.lon)){this.lat=clamp(p.lat,-85,85);this.lon=p.lon;this.zoom=Math.max(this.zoom,3.2);}
      this.onSelect(p);this.schedule();
    }
    schedule() {
      if(this.frame)return;
      this.frame=requestAnimationFrame(()=>{this.frame=null;this.draw();});
    }
    project(lon,lat) {
      const l=(lon-this.lon)*RAD, p=lat*RAD, p0=this.lat*RAD;
      const cp=Math.cos(p), sp=Math.sin(p), c0=Math.cos(p0), s0=Math.sin(p0);
      return [this.cx+this.radius*cp*Math.sin(l),
              this.cy-this.radius*(c0*sp-s0*cp*Math.cos(l)),
              s0*sp+c0*cp*Math.cos(l)];
    }
    positionCard() {
      if(!this.selected||this.card.hidden)return;
      const [x,y,z]=this.project(this.selected.lon,this.selected.lat);
      if(z<.015||x<0||x>this.w||y<0||y>this.h){this.card.style.visibility='hidden';return;}
      const cw=this.card.offsetWidth,ch=this.card.offsetHeight;
      const gap=markerRadius(this.selected.guests,this.zoom>=2.2)+16;
      const side=x+gap+cw>this.w-12?'left':'right';
      const left=clamp(side==='right'?x+gap:x-gap-cw,12,Math.max(12,this.w-cw-12));
      let top=clamp(y-ch/2,12,Math.max(12,this.h-ch-12));
      const search=this.search.getBoundingClientRect(),host=this.canvas.getBoundingClientRect();
      const sx=search.left-host.left,sy=search.top-host.top;
      if(left<sx+search.width&&left+cw>sx&&top<sy+search.height&&top+ch>sy){
        const below=sy+search.height+9;
        top=below+ch<=this.h-12?below:clamp(sy-ch-9,12,Math.max(12,this.h-ch-12));
      }
      this.card.dataset.side=side;
      this.card.style.setProperty('--pointer-y',clamp(y-top,15,ch-15)+'px');
      this.card.style.left=left+'px';this.card.style.top=top+'px';
      this.card.style.visibility='visible';
    }
    drawLine(coords, close=false) {
      const ctx=this.ctx; let started=false, visible=0, total=0;
      ctx.beginPath();
      for(const [lon,lat] of coords) {
        const [x,y,z]=this.project(lon,lat);total++;
        if(z>=0){visible++; if(!started){ctx.moveTo(x,y);started=true;}else ctx.lineTo(x,y);}
        else if(started){started=false;}
      }
      if(close && visible===total && total>2){ctx.closePath();ctx.fill();ctx.stroke();}
      else if(visible){ctx.stroke();}
    }
    drawLand(ring) {
      const c=this.ctx, pts=ring.map(([lon,lat])=>this.project(lon,lat));
      const start=pts.findIndex(p=>p[2]>=0);
      if(start<0 || pts.length<3)return;
      const limb=(a,b)=>{
        const t=a[2]/(a[2]-b[2]), x=a[0]+t*(b[0]-a[0]), y=a[1]+t*(b[1]-a[1]);
        const angle=Math.atan2(y-this.cy,x-this.cx);
        return [this.cx+this.radius*Math.cos(angle),this.cy+this.radius*Math.sin(angle),angle];
      };
      c.beginPath();c.moveTo(pts[start][0],pts[start][1]);let exit=null;
      for(let j=1;j<=pts.length;j++){
        const a=pts[(start+j-1)%pts.length],b=pts[(start+j)%pts.length];
        if(a[2]>=0 && b[2]>=0)c.lineTo(b[0],b[1]);
        else if(a[2]>=0 && b[2]<0){const q=limb(a,b);c.lineTo(q[0],q[1]);exit=q[2];}
        else if(a[2]<0 && b[2]>=0){
          const q=limb(a,b);
          if(exit!==null){
            const delta=((q[2]-exit+Math.PI*3)%(Math.PI*2))-Math.PI;
            c.arc(this.cx,this.cy,this.radius,exit,exit+delta,delta<0);
          } else c.lineTo(q[0],q[1]);
          c.lineTo(b[0],b[1]);exit=null;
        }
      }
      c.closePath();c.fill();c.stroke();
    }
    draw() {
      if(!this.w)return;
      const c=this.ctx, w=this.w,h=this.h;
      c.setTransform(this.dpr,0,0,this.dpr,0,0);c.clearRect(0,0,w,h);
      this.cx=w*.5;this.cy=w<681?h*.68:h*.66;this.radius=Math.min(h*(w<681?.38:.42),w*(w<681?.52:.35))*this.zoom;
      const x=this.cx,y=this.cy,r=this.radius;
      c.save();c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.clip();
      const ocean=c.createRadialGradient(x-r*.35,y-r*.4,r*.1,x,y,r*1.1);
      ocean.addColorStop(0,'#f5f9fa');ocean.addColorStop(1,'#dbe6e8');c.fillStyle=ocean;c.fillRect(x-r,y-r,2*r,2*r);
      c.fillStyle='#e8e9e4';c.strokeStyle='#c9d0cc';c.lineWidth=.65;
      for(const ring of (window.LAND_RINGS||[]))this.drawLand(ring);
      // A subtle geographic grid makes rotation legible.
      c.strokeStyle='rgba(121,142,145,.23)';c.lineWidth=.65;
      for(let lat=-75;lat<=75;lat+=15){const a=[];for(let lon=-180;lon<=180;lon+=3)a.push([lon,lat]);this.drawLine(a);}
      for(let lon=-180;lon<180;lon+=15){const a=[];for(let lat=-90;lat<=90;lat+=3)a.push([lon,lat]);this.drawLine(a);}
      const rings = this.zoom >= 2.2;
      this.hit=[];
      const visible = [];
      for(const p of this.points) {
        const [px,py,z]=this.project(p.lon,p.lat);
        if(z<.015 || px<0 || px>w || py<0 || py>h)continue;
        visible.push({x:px,y:py,p,r:markerRadius(p.guests,rings)});
      }
      // Draw smaller circles last so they stay visible beside large destinations.
      visible.sort((a,b)=>(b.p.guests||0)-(a.p.guests||0));
      const selectedMarker=visible.find(q=>q.p.id===this.selected?.id);
      this.positionCard();
      const drawMarker=q=>{
        const focused=q===selectedMarker;
        c.globalAlpha=this.selected && !focused ? .18 : 1;
        if(rings) drawRing(c,q.x,q.y,q.r,q.p.k,focused);
        else {
          c.beginPath();c.arc(q.x,q.y,q.r,0,Math.PI*2);
          c.fillStyle=ORANGE;c.globalAlpha=this.selected && !focused ? .16 : focused ? 1 : .78;c.fill();
          c.globalAlpha=this.selected && !focused ? .18 : 1;
          c.strokeStyle='rgba(255,255,255,.82)';c.lineWidth=focused?1.5:.8;c.stroke();
        }
      };
      for(const q of visible){if(q!==selectedMarker)drawMarker(q);this.hit.push(q);}
      if(selectedMarker)drawMarker(selectedMarker);
      c.globalAlpha=1;
      c.restore();c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.strokeStyle='#c9d1ce';c.lineWidth=1;c.stroke();
    }
    nearest(cx,cy) {
      const rect=this.canvas.getBoundingClientRect(),x=cx-rect.left,y=cy-rect.top;
      let best=null, dist=Infinity;
      for(const q of this.hit){const d=(q.x-x)**2+(q.y-y)**2;const limit=Math.max(9,q.r+5);if(d<=limit*limit && d<dist){dist=d;best=q.p;}}
      return best;
    }
  };
})();
