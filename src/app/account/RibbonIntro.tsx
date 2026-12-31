"use client";

import { useEffect, useRef } from "react";
import styles from "./AccountRoute.module.css";

const ramp = (t: number, start: number, end: number) => Math.max(0, Math.min(1, (t - start) / (end - start)));
function ease(t: number, start: number, end: number) {
  const x = ramp(t, start, end);
  return x * x * (3 - 2 * x);
}

// A fixed set of filaments keeps each strand continuous as the camera passes through.
function makeStrands() {
  let seed = 192;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const groups = [-.56,-.48,-.41,-.33,-.26,-.231,-.18,-.11,-.074,-.045,-.02,.025,.049,.082,.12,.19,.214,.28,.38,.47,.53];
  return groups.flatMap((center, group) => Array.from({length: 13}, (_, i) => {
    const offset = (random() - .5) * (group % 3 === 0 ? .013 : .032);
    const hue = center < 0 ? [355,9,26,345,3,19,357,336,6,21,356][group] : [315,276,232,205,218,190,230,205,347,19][group-11];
    return { x: center + offset, width: i === 0 ? .006 : .0004 + .0026 * random(),
      color: 'hsl(' + (hue + 14 * random()) + ' 100% ' + (40 + random()*42) + '%)',
      power: i === 0 ? 1 : .08 + .68 * random(), delay: random() * .094 };
  }));
}

function paint(ctx: CanvasRenderingContext2D, t: number, strands: ReturnType<typeof makeStrands>) {
  const { width: w, height: h } = ctx.canvas;
  ctx.fillStyle = "#000";
  ctx.fillRect(0,0,w,h);
  const zoom = ramp(t,1.35,2.55) ** 3;
  // Snap the stem edges during the build, then track its center through the zoom.
  const base = Math.round(Math.min(h * .344, w * .35));
  const unit = base * (1 + zoom * 2.95);
  const center = Math.round(w / 2) + unit * .325 * ease(t,1.88,2.48);
  const stemX = center - .325 * unit;
  const stemWidth = .19 * unit;
  const stretch = ease(t,2.04,2.52);
  const stemHeight = unit + Math.max(0,h-unit)*stretch;
  const fiber = ease(t,1.84,2.36);

  if (t < 2.77) {
    ctx.save();
    ctx.translate(center, h / 2);
    ctx.scale(unit/100,unit/100);
    const edge = (x: number) => zoom ? x : Math.round(x*unit/100)*100/unit;
    const ribbon = (points: number[][], amount: number, up: boolean, colors: string[]) => {
      if (amount <= 0) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(-50, up ? edge(50 - amount*100) : edge(-50),100,edge(amount*100)+1);
      ctx.clip();
      ctx.beginPath();
      points.forEach(([x,y]) => ctx.lineTo(edge(x),edge(y)));
      ctx.closePath();
      ctx.clip();
      const gradient = ctx.createLinearGradient(0,-50,0,50);
      colors.forEach((color,i) => gradient.addColorStop(i/(colors.length-1),color));
      ctx.fillStyle = gradient;
      ctx.fillRect(-50,-50,100,100);
      if (fiber > 0) {
        const opacity = ctx.globalAlpha;
        for (let i = 0; i < 320; i++) {
          ctx.globalAlpha = opacity*fiber*(.36+.32*Math.sin(i*35));
          ctx.fillStyle = ["#ff9d4d","#680008","#ff2712","#250000","#ff5151"][i%5];
          ctx.fillRect(i*.3-48,-50,.16,100);
        }
      }
      ctx.restore();
    };
    const draw = (a:number,b:number,c:number,d:number) => ease(t,a,b)*(1-ease(t,c,d));
    // Keep the left ribbon full length as its fibers take over. Never retract it.
    ctx.save();
    ctx.scale(1,stemHeight/unit);
    ctx.globalAlpha = 1 - ease(t,2.38,2.77);
    ribbon([[-42,-50],[-23,-50],[-23,48],[-42,50]],ease(t,.035,.205),true,["#630006","#a00009","#c1070e"]);
    ctx.restore();
    ribbon([[23,-50],[42,-50],[42,50],[23,48]],draw(.398,.565,1.91,2.14),false,["#790006","#af0004","#950009"]);
    ribbon([[-10,22],[23,-50],[42,-50],[0,45]],draw(.275,.446,2.13,2.27),true,["#ed0710","#c30008","#610004"]);
    ribbon([[-42,-50],[-23,-50],[10,22],[0,45]],draw(.16,.33,2.25,2.39),false,["#ff1016","#e50914","#fb0711"]);
    ctx.restore();
  }

  if (t < 2.04) return;
  const spread = ease(t,2.47,2.86);
  const span = stemWidth * .84 * (1-spread) + w * (spread + ramp(t,2.79,3.78)**2 * 12);
  const originX = stemX;
  const fade = 1 - ease(t,3.48,3.81);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  // A hot core bridges the change from a solid ribbon to separate light strands.
  const core = Math.max(2,stemWidth * .075);
  ctx.globalAlpha = .9 * stretch * (1-ease(t,2.71,2.97));
  ctx.fillStyle = "#ff2907";
  ctx.fillRect(originX-core/2,(h-stemHeight)/2,core,stemHeight);
  for (const strand of strands) {
    const alpha = ease(t,2.04+strand.delay,2.41+strand.delay)*fade*strand.power;
    if (!alpha) continue;
    const x = originX + span*strand.x;
    const width = Math.max(.5,span*strand.width*(1-.65*ease(t,2.8,3.04)+.56*ease(t,3.28,3.53)));
    if (x < -width*6 || x > w+width*6) continue;
    const height = stemHeight * (.94 + .06*stretch);
    ctx.fillStyle = t < 2.56+strand.delay ? "#ff2304" : strand.color;
    for (const k of [9,3,1]) {
      ctx.globalAlpha = alpha * (k===1 ? .82 : k===3 ? .105 : .023);
      ctx.fillRect(x-width*k/2,(h-height)/2,width*k,height);
    }
  }
  ctx.globalAlpha = ease(t,3.31,3.74)*(1-ease(t,3.82,4));
  const radius = w*(.015+.080*ease(t,3.4,3.84));
  const glow = ctx.createLinearGradient(w/2-radius,0,w/2+radius,0);
  ["#ff000000","#a0000022","#ff1700","#ff6020","#ff1000","#a0000022","#ff000000"].forEach((c,i) =>
    glow.addColorStop([0,.32,.435,.5,.565,.68,1][i],c));
  ctx.fillStyle = glow;
  ctx.fillRect(w/2-radius,0,radius*2,h);
  ctx.restore();
}

export function RibbonIntro({ onFinish }: { onFinish: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d", {alpha:false});
    if (!canvas || !ctx || matchMedia("(prefers-reduced-motion: reduce)").matches ||
        document.documentElement.dataset.motion === "reduced") {
      onFinish();
      return;
    }
    // Resize only immediately before painting; assigning canvas dimensions clears it.
    const resize = () => {
      const scale = Math.min(devicePixelRatio,3);
      const width = Math.round(canvas.clientWidth*scale);
      const height = Math.round(canvas.clientHeight*scale);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
    };
    const strands = makeStrands();
    let previous: number | undefined;
    let elapsed = 0;
    let dirty = true;
    const observer = new ResizeObserver(() => { dirty = true; });
    observer.observe(canvas);
    let frame: number;
    const render = (now: number) => {
      // Account startup or a background tab can block frames. Preserve the handoff.
      elapsed += Math.min(now - (previous ?? now), 64);
      previous = now;
      const t = elapsed / 1000;
      if (dirty) {
        resize();
        dirty = false;
      }
      paint(ctx,t,strands);
      if (t >= 4) onFinish();
      else frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  },[onFinish]);
  return <canvas ref={ref} className={styles.ribbon} aria-hidden="true" />;
}
