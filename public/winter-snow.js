// Small snow grains, five seconds of snowfall, then a static dusting.
(() => {
  const brand = document.querySelector('.brand');
  const button = document.querySelector('.snow-logo-button');
  const images = [...document.querySelectorAll('.brand-logo, .brand-title')];
  if (!brand || !button || images.length !== 2) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const canvas = document.createElement('canvas');
  canvas.className = 'winter-snow';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  let surfaces = [];
  let elapsed = 0;
  let cleared = false;
  let flakes = [];
  let debris = [];
  let previous = null;
  let frame = null;
  let revision = 0;
  let motionEnabled = false;
  let permissionPending = false;
  let shakePeaks = [];
  let acceleration = null;
  let lastShakeVector = null;
  const duration = 5000;
  const schedule = () => { if (frame === null && !document.hidden) frame = requestAnimationFrame(tick); };
  const bounds = () => innerHeight + 8;
  const svgNS = 'http://www.w3.org/2000/svg';
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 64;
  const spriteCtx = sprite.getContext('2d');
  const glow = spriteCtx.createRadialGradient(30,28,0,32,32,29);
  glow.addColorStop(0,'rgba(213,224,234,1)');
  glow.addColorStop(.3,'rgba(204,217,229,.96)');
  glow.addColorStop(.55,'rgba(174,193,210,.72)');
  glow.addColorStop(.78,'rgba(157,178,196,.22)');
  glow.addColorStop(1,'rgba(193,204,213,0)');
  spriteCtx.fillStyle=glow;spriteCtx.fillRect(0,0,64,64);
  const makeFlake = (randomY = true) => ({
    x: Math.random() * innerWidth,
    y: randomY ? Math.random() * bounds() : -3,
    r: .65 + Math.random() * .65,
    speed: 45 + Math.random() * 45,
    phase: Math.random() * Math.PI * 2
  });
  const setup = async () => {
    const current = ++revision;
    await Promise.all(images.map(img => img.decode().catch(() => {})));
    if (current !== revision) return;
    // Full-screen weather is independent of page scroll; cap memory on large displays.
    const height = innerHeight;
    const ratio = Math.min(6, Math.max(3, (devicePixelRatio || 1) * 2), Math.sqrt(12000000/(innerWidth*height)));
    canvas.style.height = height + 'px';
    canvas.width = Math.round(innerWidth * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    surfaces.forEach(surface => surface.overlay.remove());
    surfaces = images.flatMap(img => {
      if (!img.naturalWidth) return [];
      const box = img.getBoundingClientRect();
      const w = box.width, h = box.height;
      const sample = 4;
      const mask = document.createElement('canvas');
      mask.width = Math.max(1, Math.round(w*sample));
      mask.height = Math.max(1, Math.round(h*sample));
      const painter = mask.getContext('2d', { willReadFrequently: true });
      if (!painter) return [];
      const scale = Math.min(mask.width / img.naturalWidth, mask.height / img.naturalHeight);
      const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
      painter.drawImage(img, (mask.width-dw)/2, (mask.height-dh)/2, dw, dh);
      let pixels;
      try { pixels = painter.getImageData(0, 0, mask.width, mask.height).data; } catch { return []; }
      const top = Array.from({length:Math.ceil(w*2)},(_,i) => {
        const x = Math.min(mask.width-1,Math.round(i/2*sample));
        for (let y=0;y<mask.height;y++) if (pixels[(y*mask.width+x)*4+3]>120) return y/sample;
        return null;
      });
      const min = Math.min(...top.filter(y=>y!==null));
      const cap = top.map((y,x)=>{
        if (y===null || y>min+h*.38) return null;
        const a=top[Math.max(0,x-4)], b=top[Math.min(top.length-1,x+4)];
        if(a===null || b===null || Math.abs(b-a)>3) return null;
        const neighbours=top.slice(Math.max(0,x-1),x+2).filter(n=>n!==null);
        return neighbours.reduce((sum,n)=>sum+n,0)/neighbours.length;
      });
      const segments=[];let segment=[];
      cap.forEach((y,i)=>{
        if(y===null || (segment.length && Math.abs(y-segment[segment.length-1].y)>1.8)) {
          if(segment.length>3) segments.push(segment);
          segment=[];
        }
        if(y!==null) segment.push({x:i/2,y});
      });
      if(segment.length>3) segments.push(segment);
      let host;
      if(img.classList.contains('brand-logo')) host=button;
      else {
        host=img.closest('.snow-title-surface');
        if(!host){host=document.createElement('span');host.className='snow-title-surface';img.before(host);host.append(img);}
      }
      const hostBox=host.getBoundingClientRect();
      const overlay=document.createElementNS(svgNS,'svg');
      overlay.classList.add('settled-snow');
      overlay.dataset.surface=img.classList.contains('brand-logo')?'logo':'title';
      overlay.setAttribute('aria-hidden','true');
      overlay.setAttribute('viewBox',`0 0 ${w} ${h}`);
      overlay.setAttribute('width',w);overlay.setAttribute('height',h);
      overlay.style.left=(box.left-hostBox.left)+'px';overlay.style.top=(box.top-hostBox.top)+'px';
      const defs=document.createElementNS(svgNS,'defs');
      const gradientId='snow-volume-'+overlay.dataset.surface;
      const blurId='snow-soft-'+overlay.dataset.surface;
      defs.innerHTML=`<linearGradient id="${gradientId}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7fbff"/><stop offset=".35" stop-color="#edf4fa"/><stop offset=".75" stop-color="#d8e5f0"/><stop offset="1" stop-color="#b7cadb"/></linearGradient><filter id="${blurId}" x="-40%" y="-80%" width="180%" height="260%"><feGaussianBlur stdDeviation=".24"/></filter>`;
      overlay.append(defs);
      const paths=segments.map(points=>{
        const path=document.createElementNS(svgNS,'path');
        path.setAttribute('fill',`url(#${gradientId})`);
        path.setAttribute('filter',`url(#${blurId})`);
        overlay.append(path);
        const puffs=[],grains=[];
        points.forEach((point,i)=>{
          if(i%3===0 && i>2 && i<points.length-3){
            const circle=document.createElementNS(svgNS,'circle');
            circle.setAttribute('fill','#fff');circle.setAttribute('filter',`url(#${blurId})`);
            overlay.append(circle);puffs.push({circle,point,i,r:.55+.7*Math.sin(point.x*2.7)**2});
          }
          if(i%4===0){
            const circle=document.createElementNS(svgNS,'circle');
            circle.setAttribute('fill',i%8===0?'#acbccb':'#fff');
            circle.setAttribute('opacity',i%8===0?'.26':'.85');
            overlay.append(circle);grains.push({circle,point,i,r:.18+.3*Math.sin(point.x*3.1)**2});
          }
        });
        return {path,points,puffs,grains};
      });
      host.append(overlay);
      return [{img,cap,w,overlay,paths,originX:box.left-canvas.getBoundingClientRect().left,originY:box.top-canvas.getBoundingClientRect().top}];
    });
    if (!flakes.length && !cleared && !reduced.matches) {
      flakes = Array.from({ length: Math.min(180, Math.max(95, Math.round(innerWidth/3.5))) }, () => makeFlake());
    }
    if (reduced.matches) elapsed = duration;
    lastFill=-1;
    paint();
    if ((!cleared && elapsed < duration) || debris.length) schedule();
  };
  const dust = x => 4.1 + 1.6*Math.sin(x*.115)**2 + .9*Math.sin(x*.29)**2;
  const smooth = points => {
    if(!points.length) return '';
    let d=`M${points[0].x.toFixed(2)},${points[0].y.toFixed(2)}`;
    for(let i=1;i<points.length;i++){
      const previous=points[i-1],current=points[i];
      d+=`Q${previous.x.toFixed(2)},${previous.y.toFixed(2)} ${((previous.x+current.x)/2).toFixed(2)},${((previous.y+current.y)/2).toFixed(2)}`;
    }
    return d+`L${points[points.length-1].x.toFixed(2)},${points[points.length-1].y.toFixed(2)}`;
  };
  let lastFill=-1;
  const paint = () => {
    ctx.clearRect(0,0,innerWidth,innerHeight);
    const fill=cleared?0:Math.min(1,elapsed/duration);
    // Vector caps are children of the logo/title, so compositor scrolling moves them
    // together with the letters. No scroll listener or viewport-coordinate redraw.
    if(fill!==lastFill){
      for(const surface of surfaces){
        surface.overlay.style.visibility=fill>0?'visible':'hidden';
        for(const {path,points,puffs,grains} of surface.paths){
          const upper=points.map((p,i)=>({x:p.x,y:p.y-dust(p.x)*fill*Math.sin(Math.min(1,i/10,(points.length-1-i)/10)*Math.PI/2)}));
          const lower=points.map(p=>({x:p.x,y:p.y+(1.4+.25*Math.sin(p.x*.9)**2)*fill})).reverse();
          path.setAttribute('d',smooth(upper)+smooth(lower).replace(/^M/,'L')+'Z');
          for(const {circle,point,i,r} of puffs){
            const depth=point.y-upper[i].y;
            circle.setAttribute('cx',point.x);
            circle.setAttribute('cy',upper[i].y+.3);
            circle.setAttribute('r',(r*Math.sqrt(fill)*Math.min(1,depth/1.5)).toFixed(3));
          }
          for(const {circle,point,i,r} of grains){
            const depth=point.y-upper[i].y;
            circle.setAttribute('cx',point.x);
            circle.setAttribute('cy',point.y-depth*(.25+.55*Math.sin(point.x*1.7)**2));
            circle.setAttribute('r',(r*Math.sqrt(fill)).toFixed(3));
          }
        }
      }
      lastFill=fill;
    }
    const drawGrain=(grain,alpha=1)=>{
      ctx.globalAlpha=alpha;
      const size=grain.r*3.5;
      ctx.drawImage(sprite,grain.x-size/2,grain.y-size/2,size,size);
      ctx.globalAlpha=1;
    };
    flakes.forEach(f=>drawGrain(f,Math.min(1,Math.max(0,(duration-elapsed)/400))));
    debris.forEach(f=>drawGrain(f,Math.max(0,1-f.age/1400)));
  };
  function tick(time) {
    frame = null;
    const elapsedDelta = previous === null ? 0 : Math.max(0,time-previous);
    const delta = Math.min(50,elapsedDelta);
    previous = time;
    if (document.hidden) return;
    if (!cleared && !reduced.matches) {
      elapsed += elapsedDelta;
      const edge = bounds();
      const currentSurfaces=surfaces.map(surface=>({surface,box:surface.img.getBoundingClientRect()}));
      flakes = flakes.filter(f => {
        f.y += f.speed*delta/1000;
        f.x += Math.sin(time/1500+f.phase)*delta*.008;
        let landed = false;
        for (const {surface,box} of currentSurfaces) {
          if(box.bottom<0 || box.top>innerHeight) continue;
          const x = Math.round((f.x-box.left)*2);
          const y = surface.cap[x];
          if (y !== null && y !== undefined && f.y >= box.top+y-6 && f.y < box.top+y+3) landed = true;
        }
        if (landed || f.y > edge) {
          if (elapsed < duration) Object.assign(f, makeFlake(false));
          else return false;
        }
        return true;
      });
      if (elapsed >= duration) flakes = [];
    }
    debris = debris.filter(f => {
      f.age += delta; f.vy += delta*.13;
      f.x += f.vx*delta/1000;f.y += f.vy*delta/1000;
      return f.age < 1400;
    });
    canvas.dataset.snowState = cleared ? (debris.length ? 'clearing' : 'cleared') : (elapsed < duration ? 'falling' : 'settled');
    paint();
    if ((!cleared && elapsed < duration) || debris.length) schedule();
    else previous = null;
  }
  const clearSnow = () => {
    if (cleared) return;
    cleared = true;
    flakes = [];
    const fill = Math.min(1, elapsed/duration);
    if (!reduced.matches) {
      button.animate([
        { transform:'translateX(0) rotate(0)' }, { transform:'translateX(-3px) rotate(-7deg)' },
        { transform:'translateX(3px) rotate(7deg)' }, { transform:'translateX(-2px) rotate(-5deg)' },
        { transform:'translateX(2px) rotate(4deg)' }, { transform:'translateX(0) rotate(0)' }
      ], { duration:480, easing:'ease-in-out' });
      for (const surface of surfaces) {
        const box=surface.img.getBoundingClientRect();
        surface.cap.forEach((y,x) => {
          if (y === null || x%4 || Math.random() > fill) return;
          debris.push({ x:box.left+x/2,y:box.top+y-3,r:.65+Math.random()*.65,
            vx:(Math.random()-.5)*110,vy:-15-Math.random()*25,age:0 });
        });
      }
    }
    canvas.dataset.snowState = debris.length ? 'clearing' : 'cleared';
    previous = null;
    paint();schedule();
  };
  const onMotion = event => {
    if (document.hidden || cleared) return;
    const valid=a=>a && [a.x,a.y,a.z].every(Number.isFinite);
    const now=performance.now();
    let vector;
    if(valid(event.acceleration)) vector=event.acceleration;
    else {
      const a=event.accelerationIncludingGravity;
      if(!valid(a)) return;
      if(!acceleration || now-acceleration.time>500){acceleration={x:a.x,y:a.y,z:a.z,time:now};lastShakeVector=null;shakePeaks=[];return;}
      // Remove gravity with a low-pass estimate. Comparing adjacent raw samples
      // misses normal smooth shaking at high sensor sampling rates.
      const blend=1-Math.exp(-Math.min(200,now-acceleration.time)/240);
      acceleration={x:acceleration.x+(a.x-acceleration.x)*blend,
        y:acceleration.y+(a.y-acceleration.y)*blend,
        z:acceleration.z+(a.z-acceleration.z)*blend,time:now};
      vector={x:a.x-acceleration.x,y:a.y-acceleration.y,z:a.z-acceleration.z};
    }
    const force=Math.hypot(vector.x,vector.y,vector.z);
    shakePeaks=shakePeaks.filter(t=>now-t<800);
    if(!shakePeaks.length) lastShakeVector=null;
    const reversed=!lastShakeVector || (vector.x*lastShakeVector.x+vector.y*lastShakeVector.y+vector.z*lastShakeVector.z)<0;
    if(force>9 && reversed && (!shakePeaks.length || now-shakePeaks[shakePeaks.length-1]>80)){
      shakePeaks.push(now);lastShakeVector={x:vector.x,y:vector.y,z:vector.z};
      if(shakePeaks.length>=3) clearSnow();
    }
  };
  const enableMotion = async () => {
    if (motionEnabled) return 'granted';
    if (permissionPending || !window.DeviceMotionEvent) return 'unavailable';
    permissionPending = true;
    try {
      if (typeof DeviceMotionEvent.requestPermission === 'function') {
        if (await DeviceMotionEvent.requestPermission() !== 'granted') return 'denied';
      }
      window.addEventListener('devicemotion',onMotion,{passive:true});
      motionEnabled = true;
      return 'granted';
    } catch { return 'unavailable'; }
    finally { permissionPending = false; }
  };
  button.addEventListener('click', () => { clearSnow(); });
  if (window.DeviceMotionEvent) {
    if (typeof DeviceMotionEvent.requestPermission !== 'function') enableMotion();
    else {
      // Native permission needs a user gesture, without adding a page control.
      document.addEventListener('click',()=>{enableMotion();},{once:true,capture:true,passive:true});
    }
  }
  new ResizeObserver(setup).observe(brand);
  window.addEventListener('resize',setup,{passive:true});
  document.addEventListener('visibilitychange', () => { previous=null; if (!document.hidden) schedule(); });
  reduced.addEventListener('change', () => { if (reduced.matches) {elapsed=duration;flakes=[];debris=[];}paint(); });
  setup();
})();
