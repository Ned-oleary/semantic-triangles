"use client";

import {
  memo,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { OrthographicCamera, Vector3 } from "three";
import type { WordTuple } from "@/lib/embeddings/types";
import {
  MAX_SPREAD_VISUAL_SCALE,
  resolvePyramidVisuals,
  VISUAL_RANDOM_CEILING,
  type PyramidMetrics,
  type RoundGeometry,
  type SquishMetricKey,
  type Vec2,
  type Vec3,
} from "@/lib/geometry";
import { scoreGuess } from "@/lib/scoring";
import { Count } from "./ScoreFeedback";
import { TIER_STYLE } from "./tiers";
import { clamp, lines, mix, spreadShape, type Triangle } from "./triangleArt";

type Vertices = RoundGeometry["baseVertices3D"];
/** How a fresh guess is greeted: a small celebration, a slump, or nothing. */
type Mood = "great" | "poor" | undefined;
const slots = [246, 600, 954];
const smooth = (t: number) => t * t * (3 - 2 * t);
const moodOf = (score: number): Mood =>
  score >= 70 ? "great" : score < 40 ? "poor" : undefined;

// Animate from the current position, including when a player submits
// quickly or reverses the unfold midway through. Changing `jump` finishes the
// move at once, for a player who skips ahead.
function useSlide(target: number, ms: number, initial = target, jump = 0) {
  const [value, setValue] = useState(initial);
  const current = useRef(initial);
  const jumped = useRef(jump);
  useEffect(() => {
    const instant = jumped.current !== jump;
    jumped.current = jump;
    const from = current.current;
    if (from === target) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const start = performance.now();
    let frame: number;
    function draw(now: number) {
      const t = motion.matches || !ms || instant ? 1 : clamp((now - start) / ms, 0, 1);
      current.current = from + (target - from) * smooth(t);
      setValue(current.current);
      if (t < 1) frame = requestAnimationFrame(draw);
    }
    draw(start);
    return () => cancelAnimationFrame(frame);
  }, [target, ms, jump]);
  return value;
}

const RISE_MS = 460;
const SAG_MS = 500;

// How much of its height a new pyramid has reached. A poor guess shoots a
// little too tall and then sags back to where it belongs.
function useRise(built: boolean, poor: boolean) {
  const [height, setHeight] = useState(built ? 1 : 0);
  useEffect(() => {
    if (built) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const start = performance.now();
    let frame: number;
    function draw(now: number) {
      const up = motion.matches ? 1 : clamp((now - start) / RISE_MS, 0, 1);
      const down = motion.matches ? 1 : clamp((now - start - RISE_MS) / SAG_MS, 0, 1);
      setHeight(poor ? 1.08 * smooth(up) - 0.08 * smooth(down) : smooth(up));
      if (poor ? down < 1 : up < 1) frame = requestAnimationFrame(draw);
    }
    draw(start);
    return () => cancelAnimationFrame(frame);
  }, [built, poor]);
  return built ? 1 : height;
}


const vertical = new Vector3(0,0,1);
const zenith = Math.PI / 2;
// One lamp, fixed to the viewer: up and to the left, a little behind the board.
// Faces turned to it go pale, faces turned away keep their full ink, and every
// pyramid throws its shadow forward and to the right, where the ground is in
// view. Turning the model changes the tones.
const LAMP = Math.atan2(0.5, -0.87);
const SHADOW_REACH = 0.8;
const PITCH = 0.5;

// Look at the base corner-on so two faces of each pyramid always show.
// A fixed yaw often met one edge head-on, which flattened it to a triangle.
function cornerOn(vertices: Vertices) {
  const cx = (vertices[0][0] + vertices[1][0] + vertices[2][0]) / 3;
  const cy = (vertices[0][1] + vertices[1][1] + vertices[2][1]) / 3;
  let yaw = -0.36, balance = -1;
  vertices.forEach(([x, y], i) => {
    const length = Math.hypot(x - cx, y - cy) || 1;
    const ux = (x - cx) / length, uy = (y - cy) / length;
    // How wide each neighboring face would appear from beyond this corner.
    const widths = [1, 2].map((k) => {
      const [ox, oy] = vertices[(i + k) % 3];
      return Math.abs((ox - x) * uy - (oy - y) * ux);
    });
    const narrowest = Math.min(...widths);
    if (narrowest > balance) {
      balance = narrowest;
      yaw = -zenith - Math.atan2(uy, ux);
    }
  });
  // A small turn off-axis keeps the two faces from mirroring each other.
  return yaw + 0.24;
}

// Orthographic projection keeps world units identical across the three slots.
// The stage uses SVG for the projected faces, fine engraving and selectable UI.
function camera(vertices: Vertices, yaw: number, pitch: number, extent: number) {
  const radius = Math.max(0.01, ...vertices.map(([x,y])=>Math.hypot(x,y)));
  const lens = new OrthographicCamera(-1,1,1,-1,0.01,20);
  lens.rotation.x = zenith-pitch;
  lens.position.set(0,-5*Math.cos(pitch),5*Math.sin(pitch));
  lens.updateMatrixWorld();
  return (point: Vec3):Vec2=>{
    const pos=new Vector3(...point).applyAxisAngle(vertical,yaw).project(lens);
    return [pos.x*extent/radius,-pos.y*extent/radius];
  }
}

function Mesh({points:[a,b,c], compact}:{points:Triangle;compact:boolean}) {
  const n=21;
  const ink=compact?1:1.24;
  return <g>
    <path d={`M${a}L${b}L${c}Z`} fill="white" stroke="none"/>
    <path d={`M${a}L${b}L${c}Z`} strokeWidth={2*ink} fill="currentColor" fillOpacity=".05"/>
    <path d={lines(a,b,c,n)+lines(b,c,a,n)+lines(c,a,b,n)} strokeWidth={ink} opacity=".88"/>
  </g>
}

/** How one guess inks its corner of the triangle. */
type Ink = { color: string; opacity: number };

// The triangle's size shows how different the three words are. Each corner's
// threads belong to one guess: its tier color, stronger the closer it was.
function SpreadMesh({points:[a,b,c], compact, inks}:{points:Triangle;compact:boolean;inks:Ink[]}) {
  const n=21;
  const width=compact?1:1.24;
  // Each fan hugs the corner named second, so list them in corner order.
  const fans=[lines(c,a,b,n,.59),lines(a,b,c,n,.59),lines(b,c,a,n,.59)];
  return <g>
    <path d={`M${a}L${b}L${c}Z`} fill="white" stroke="none"/>
    {fans.map((d,i)=><path key={i} d={d} stroke={inks[i]?.color} strokeWidth={width} opacity={inks[i]?.opacity}/>)}
    <path d={`M${a}L${b}L${c}Z`} stroke="var(--ink)" strokeWidth={1.3*width}/>
  </g>
}

function Pyramid({
  base,
  foot,
  top,
  shadow,
  tones,
  built,
  mood,
  zero,
  quiet,
}: {
  base: Triangle;
  foot: Vec2;
  top: Vec2;
  /** Where the peak's shadow lands on the ground. */
  shadow: Vec2;
  /** How much lamp each side face catches, 0 to 1, in base-edge order. */
  tones: number[];
  built: boolean;
  mood: Mood;
  /** The guess scored nothing at all. */
  zero: boolean;
  /** An earlier guess: drawn pale so it does not compete with the prompts. */
  quiet: boolean;
}) {
  const t = useRise(built, mood === "poor");
  const fresh = !built && !quiet;
  const fade = { transition: "fill .4s, stroke .4s, opacity .4s" };
  const tip = mix(foot, top, t);
  const cast = mix(foot, shadow, t);
  const [a, b, c] = base;
  const outline = `M${a}L${b}L${c}Z`;
  return (
    <g data-pyramid="" data-zero={(fresh && zero) || undefined}>
      {/* One flat shadow. The pieces overlap, so they are separate paths (one
          path would cancel where windings oppose) under a single group opacity. */}
      <g opacity={quiet ? 0 : 0.14} fill="#2a3350" stroke="none" style={fade}>
        {base.map((p, i) => (
          <path key={i} d={`M${p}L${base[(i + 1) % 3]}L${cast}Z`} />
        ))}
      </g>
      <path d={outline} fill="white" strokeWidth="2" style={{ ...fade, stroke: quiet ? "#b4bac5" : undefined }} />
      {base.map((p, i) => {
        const q = base[(i + 1) % 3];
        // Faces turned away from the viewer stay hidden.
        if ((q[0] - p[0]) * (tip[1] - p[1]) - (q[1] - p[1]) * (tip[0] - p[0]) > 0)
          return null;
        // Stretch the tones so the lit face is nearly paper and the far one solid.
        const ink = Math.round(100 - clamp((tones[i] - 0.12) / 0.55, 0, 1) * 88);
        const dark = ink > 50;
        return (
          <g key={i}>
            <path
              d={`M${p}L${tip}L${q}Z`}
              strokeWidth={quiet ? 1.5 : 2.3}
              style={{
                ...fade,
                fill: quiet
                  ? dark ? "#eef0f4" : "#fafbfc"
                  : `color-mix(in srgb, currentColor ${ink}%, white)`,
                stroke: quiet ? "#b4bac5" : undefined,
              }}
            />
            <path
              d={lines(tip, p, q, 17) + lines(q, p, tip, 15)}
              stroke={dark ? "white" : "currentColor"}
              strokeWidth="1.1"
              opacity={quiet ? 0 : dark ? 0.62 : 0.7}
              style={fade}
            />
          </g>
        );
      })}
      <path
        d={`M${foot}L${tip}`}
        stroke={quiet ? "var(--faint)" : "var(--ink)"}
        strokeWidth="1.6"
        strokeDasharray="4 5"
      />
      <circle cx={foot[0]} cy={foot[1]} r="3" fill={quiet ? "var(--faint)" : "var(--ink)"} stroke="none" />
      {fresh && mood === "great" && (
        <g className="apex-rays" strokeWidth="2.4">
          {Array.from({ length: 8 }, (_, k) => {
            const angle = (k + 0.5) * (Math.PI / 4);
            const [x, y] = [Math.cos(angle), Math.sin(angle)];
            return (
              <path
                key={k}
                d={`M${top[0] + x * 16} ${top[1] + y * 16}L${top[0] + x * 30} ${top[1] + y * 30}`}
              />
            );
          })}
        </g>
      )}
      <circle
        className={fresh && mood === "great" ? "apex-pop" : undefined}
        cx={tip[0]}
        cy={tip[1]}
        r="9"
        fill="currentColor"
        stroke="white"
        strokeWidth="3"
      />
    </g>
  );
}

function useLabelWidths(words: WordTuple, size: number) {
  const group = useRef<SVGGElement>(null);
  const [widths, setWidths] = useState<number[]>([]);
  // Measure only when the type changes, never on each frame of a drag.
  useLayoutEffect(() => {
    const texts = Array.from(group.current!.querySelectorAll("text"));
    const measure = () =>
      setWidths(texts.map((text) => text.getComputedTextLength()));
    const observer = new ResizeObserver(measure);
    texts.forEach((text) => observer.observe(text));
    measure();
    return () => observer.disconnect();
  }, [words, size]);

  return { group, widths };
}

function inside([x,y]:Vec2,[a,b,c]:Triangle){
  const side=(p:Vec2,q:Vec2)=>(q[0]-p[0])*(y-p[1])-(q[1]-p[1])*(x-p[0]);
  const d=[side(a,b),side(b,c),side(c,a)];
  return d.every(v=>v>=0)||d.every(v=>v<=0);
}

function WordPills({words,points,ground,size,colors,output=false,cover,notes,compact}:{
  words:WordTuple;points:Triangle;ground:number;size:number;colors?:string[];output?:boolean;compact:boolean;
  /** Each guess's verdict and score, set under its word in the triangle view. */
  notes?:{label:string;score:number}[];
  /** Faces of a pyramid standing on these points. A word they would cut through steps aside. */
  cover?:Triangle[];
}){
  const {group,widths}=useLabelWidths(words,size);
  const labels=points.map(([x,y],i)=>{
    const width=(widths[i]||words[i].length*size*.57)+size*.5;
    const maxWidth=compact ? (output&&i<2?164:332) : output&&i<2?554:Math.min(970,Math.max(340,size*10));
    const half=Math.min(maxWidth,width)/2;
    const direction=output?(i===2?-1:1):y<ground-.01?-1:1;
    // Prompt words keep out of the margin where the levels are named.
    const left=compact ? (output&&i===1?606:430) : output?(i===1?614:10):92;
    const right=compact ? (output&&i===0?594:770) : output&&i===0?586:1190;
    // A word above its corner moves up to leave room for the note under it.
    const lift=notes&&direction<0?size*.86:0;
    return {x:clamp(x,left+half,right-half),y:y+direction*size*.98-lift,direction,half,scale:Math.min(1,maxWidth/width)};
  });
  // Resolve projected coincidences in order of distance from the center.
  const placed:typeof labels=[];
  for(const label of [...labels].sort((a,b)=>Math.abs(a.y-ground)-Math.abs(b.y-ground))){
    for(const other of placed){
      if(Math.abs(other.x-label.x)>label.half+other.half+10)continue;
      if(Math.abs(other.y-label.y)<size*1.16)label.y=other.y+label.direction*size*1.16;
    }
    placed.push(label);
  }
  // Keep the halo behind the letters. A thick SVG stroke can obscure the fill on iOS.
  return <g
    ref={group}
    className={output ? "output-labels" : "prompt-labels"}
    fontWeight="600"
    fontSize={size}
    textAnchor="middle"
    stroke="none"
    style={{ textShadow: "0 0 0.08em white, 0 0 0.16em white" }}
  >
    {points.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={size*.25} fill={colors?.[i]??"currentColor"} stroke="white" strokeWidth={size*.09}/>)}
    {labels.map(({x,y,half,scale},i)=>cover?.some(face=>[-.8,0,.8].some(k=>[-.42,.42].some(v=>inside([x+k*half,y+v*size],face))))?null:<text key={words[i]} transform={`translate(${x} ${y}) scale(${scale})`} dy=".34em" fill="var(--ink)" letterSpacing="-.04em">{words[i]}</text>)}
    {notes&&labels.map(({x,y,scale},i)=><text key={i} className="word-note" style={{"--i":i} as CSSProperties} transform={`translate(${x} ${y+size*.9}) scale(${scale})`} dy=".34em" fontSize={size*.56} letterSpacing="-.01em">
      <tspan fill="var(--quiet)" fontWeight="500">{notes[i].label} </tspan>
      <tspan fill={colors?.[i]} fontWeight="700">{notes[i].score}</tspan>
    </text>)}
  </g>
}

function Spread({geometry,points,ground,size,radius,compact,colors,inks,notes,reveal}:{
  geometry:RoundGeometry;points:Triangle;ground:number;size:number;radius:number;compact:boolean;colors:string[];
  inks:Ink[];notes:{label:string;score:number}[];reveal:number;
}){
  const pair=geometry.similarPair;
  return <g className="dispersion" opacity={reveal}>
    {/* The furthest apart three words get. A corner on this ring is full marks. */}
    <circle cx="600" cy={ground} r={radius*MAX_SPREAD_VISUAL_SCALE} stroke="#aab1bd" strokeWidth={compact?1:1.4} strokeDasharray={"3 7"}/>
    <SpreadMesh points={points} compact={compact} inks={inks}/>
    {pair&&<path d={`M${points[pair.from]}L${points[pair.to]}`} stroke="var(--ink)" strokeWidth={compact?3:4}/>}
    <g opacity={clamp((reveal-.5)*2,0,1)}>
      <WordPills compact={compact} words={geometry.guessTriangle.words} points={points} ground={ground} size={size} colors={colors} notes={notes} output/>
    </g>
  </g>
}

interface StageProps {
  prompts:WordTuple;
  vertices:Vertices;
  guesses:PyramidMetrics[];
  result:RoundGeometry|null;
  unfolded:boolean;
  metric:SquishMetricKey;
  absoluteWeight:number;
  arriving?:RoundGeometry;
  holding:boolean;
  /** Goes up when the player skips the rest of the round review's animation. */
  jump:number;
}

export const UNFOLD_MS=900;
export const SLIDE_MS=480;
export const ARRIVE_MS=940;

export function AtlasStage({children,...stage}:StageProps & {children?:ReactNode}){
  const [selected, setSelected] = useState<number | null>(null);
  const target=Math.min(stage.guesses.length-Number(stage.holding),2);
  const current = stage.holding ? target : selected ?? target;
  const slide=useSlide(target,stage.arriving?ARRIVE_MS:SLIDE_MS,stage.arriving?1:target);
  const center=slots[0]+slide*(slots[1]-slots[0]);
  // Safari leaves the layout viewport tall when the keyboard covers the page.
  const track = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const resize = () => {
      if (viewport.scale === 1) track.current?.style.setProperty("--visible-h", viewport.height + "px");
    };
    resize();
    viewport.addEventListener("resize", resize);
    return () => viewport.removeEventListener("resize", resize);
  }, []);

  return <div className="stage-track" ref={track} data-playing={!stage.result || undefined}
    onFocusCapture={e => { if (e.target instanceof HTMLInputElement) setSelected(null); }}
    onChangeCapture={() => setSelected(null)}
    style={{"--slot-progress":slide/2,"--center":center/12+"%"} as CSSProperties}>
    <StageArt {...stage} current={current} center={center} arrival={stage.arriving?slide:0}/>
    {!stage.unfolded && (
      <div className="guess-tabs" role="group" aria-label="Words this round">
        {slots.map((_, i) => {
          const guess = stage.guesses[i];
          const active = i === current;
          return (
            <button key={i} type="button" aria-pressed={active}
              disabled={stage.holding || i > target}
              onClick={() => {
                setSelected(guess ? i : null);
                if (!guess) track.current?.querySelector("input")?.focus();
              }}>
              <span>{guess?.word ?? `Word ${i + 1}`}</span>
              {guess && <strong style={{color:TIER_STYLE[resolvePyramidVisuals(guess,stage.metric).tier].stroke}}>
                {scoreGuess(guess,stage.metric,stage.absoluteWeight)}
              </strong>}
            </button>
          );
        })}
      </div>
    )}
    {children}
  </div>
}

const StageArt=memo(function StageArt({prompts,vertices,guesses,result,unfolded,current,metric,absoluteWeight,arriving,holding,jump,center,arrival}:StageProps & {center:number;arrival:number;current:number}){
  const container=useRef<HTMLDivElement>(null);
  const [[width,drawHeight],setBounds]=useState([1200,608]);
  const compact=width<700;
  // Dragging turns the model by hand. A double-click puts the view back.
  const [custom,setCustom]=useState<Vec2|null>(null);
  const drag=useRef<{start:Vec2;angle:Vec2}|null>(null);
  // The resting view turns to suit each board.
  const iso=useMemo(()=>cornerOn(vertices),[vertices]);
  // A phone has one 360-unit frame centered on x=600. Keep the full width
  // when the keyboard opens by changing the pitch and available height.
  const height=compact?360*drawHeight/width:608;
  const single=compact && !!guesses[current];
  const phonePitch=clamp((height-(single?120:80))/320,.22,.85);
  const angles=custom??[iso,compact?phonePitch:PITCH];
  const yaw=useSlide(angles[0],custom?0:430);
  const pitch=useSlide(angles[1],custom?0:430);
  const t=useSlide(unfolded?1:0,UNFOLD_MS,0,jump);
  const tilt=pitch+(zenith-pitch)*t;
  const active=guesses.length;
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(([{contentRect}])=>{
      if (contentRect.width && contentRect.height) setBounds([contentRect.width,contentRect.height]);
    });
    observer.observe(container.current!);
    return ()=>observer.disconnect();
  },[]);
  const size=compact?clamp(22*360/width,18,23):clamp(21000/width,27,55);
  const frameSlots=compact?[600,600,600]:slots;
  const turn=yaw*(1-t);
  const extent=compact?165:147;
  const project=camera(vertices,turn,tilt,extent);
  // Lamp on each side face, read from which way its base edge points.
  const tones=vertices.map((p,i)=>{
    const q=vertices[(i+1)%3], inner=vertices[(i+2)%3];
    let nx=q[1]-p[1], ny=p[0]-q[0];
    if(nx*(inner[0]-p[0])+ny*(inner[1]-p[1])>0){nx=-nx;ny=-ny}
    return (1+Math.cos(Math.atan2(ny,nx)+turn-LAMP))/2;
  });
  // Shadows fall away from the lamp, as long as the pyramid is tall.
  const reach=Math.max(.01,...vertices.map(([x,y])=>Math.hypot(x,y)))*207/extent/VISUAL_RANDOM_CEILING*SHADOW_REACH;
  const away=LAMP+Math.PI-turn;
  const shape=vertices.map(project);
  const ys=shape.map(p=>p[1]);
  const ground=compact
    ? (height-Math.max(...ys)-Math.min(...ys))/2 + (single ? Math.max(18,(height-245)*.24) : 0)
    : 418-Math.max(0,tilt-.55)*70;
  const baseAt=(x:number)=>shape.map(([dx,dy])=>[x+dx,ground+dy]) as Triangle;
  const radius=compact?Math.min(116,(height/2-56)/MAX_SPREAD_VISUAL_SCALE):145;
  const middle=height*(compact?.5:.55);
  const from=spreadShape(vertices,arriving?.guessBenchmark?.visualScale??1,radius,middle);
  const origin=compact?600:center;
  const base=baseAt(origin).map((p,i)=>mix(p,[from[i][0]+origin-600,from[i][1]],arrival)) as Triangle;
  const unit=(compact?Math.min(207,height*.52):207)*Math.cos(tilt)/VISUAL_RANDOM_CEILING;
  // Labels never drop below the prompt words on the far corner of a base.
  const horizon=ground+Math.min(...shape.map(p=>p[1]))-size*1.95;
  const peaks=guesses.map((guess,i)=>{
    const [dx,dy]=project(guess.foot3D);
    const foot:Vec2=[frameSlots[i]+dx,ground+dy];
    const {visualHeight,tier}=resolvePyramidVisuals(guess,metric);
    const top:Vec2=[foot[0],foot[1] - Math.min(visualHeight*unit, compact ? Math.max(0,foot[1]-70*360/width) : Infinity)];
    const [sx,sy]=project([guess.foot3D[0]+Math.cos(away)*visualHeight*reach,guess.foot3D[1]+Math.sin(away)*visualHeight*reach,0]);
    return {foot,top,tier,shadow:[frameSlots[i]+sx,ground+sy] as Vec2,crown:Math.min(top[1]-size*.62,horizon)};
  });
  const endpoints=result&&spreadShape(result.guessVertices3D,result.guessBenchmark?.visualScale??1,radius,middle);
  const lifted=endpoints?.map((p,i)=>{
    const point=mix(peaks[i].top,p,t);
    point[1]-=Math.sin(t*Math.PI)*(compact?45:90);
    return point;
  }) as Triangle|undefined;
  const colors=peaks.map(({tier})=>TIER_STYLE[tier].stroke);
  const scores=guesses.map(guess=>scoreGuess(guess,metric,absoluteWeight));
  const ink=(pyramids:PyramidMetrics[]):Ink[]=>pyramids.map(guess=>({
    color:TIER_STYLE[resolvePyramidVisuals(guess,metric).tier].stroke,
    opacity:.16+.76*scoreGuess(guess,metric,absoluteWeight)/100,
  }));
  const notes=peaks.map(({tier},i)=>({label:TIER_STYLE[tier].label,score:scores[i]}));
  // While a fresh pyramid holds on the active base, its faces own that space.
  const risen=single?peaks[current]:holding?peaks[active-1]:undefined;
  // While guessing, earlier pyramids step back. The one going up stays vivid,
  // and so do all three when a finished round is being compared.
  const quiet=(i:number)=>!compact&&!result&&!(holding&&i===active-1);
  const standing=risen&&baseAt(frameSlots[active-1]).map((p,i,all)=>[p,all[(i+1)%3],risen.top] as Triangle);
  return <>
    <div className="stage" ref={container} data-view={unfolded?"triangle":"pyramids"}>
      <svg className="slot-stage" viewBox={`${compact?"420 0 360":"0 0 1200"} ${height}`} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" role="img"
        aria-label={unfolded?`The triangle made by ${guesses.map(p=>p.word).join(", ")}. A bigger triangle means the words are more different from each other.`:`The prompts are ${prompts.join(", ")}. ${active} of 3 words entered. A lower pyramid means the word was closer to the prompts.`}
        onPointerDown={e=>{
          if(unfolded)return;
          drag.current={start:[e.clientX,e.clientY],angle:[yaw,pitch]};
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onLostPointerCapture={()=>{drag.current=null}}
        onPointerMove={e=>{
          if(!drag.current||unfolded)return;
          const {start,angle}=drag.current;
          setCustom([angle[0]+(e.clientX-start[0])*.009,clamp(angle[1]+(e.clientY-start[1])*.008,0,zenith)]);
        }}
        onDoubleClick={()=>setCustom(null)}
      >
        {t<1&&<g opacity={1-t}>
          {frameSlots.map((x,i)=>{
            if(compact&&i!==current)return null;
            const peak=peaks[i];
            return <g key={i} data-slot={i+1} color={colors[i]} opacity={1-arrival} >
              {peak&&<Pyramid key={guesses[i].word} base={baseAt(x)} top={peak.top} foot={peak.foot} built={!!result||(compact&&!holding)} mood={moodOf(scores[i])} zero={scores[i]===0} tones={tones} shadow={peak.shadow} quiet={quiet(i)}/>}
            </g>
          })}
          {active<3&&!holding&&!single&&<g>
            <Mesh points={base} compact={compact}/>
            {arriving&&arrival>0&&<g opacity={arrival}>
              <SpreadMesh points={base} compact={compact} inks={ink(arriving.pyramids)}/>
            </g>}
          </g>}
          {result&&!compact
            ?<text className="prompt-caption" x="600" y={ground+Math.max(6,169*Math.sin(tilt))+size*1.7} textAnchor="middle" fontSize={size*.74} fontWeight="550" letterSpacing="-.02em" fill="var(--quiet)" stroke="none">
              {`${prompts[0]}, ${prompts[1]} and ${prompts[2]}`}
            </text>
            :<WordPills compact={compact} words={prompts} points={base} ground={ground+(middle-ground)*arrival} size={size} cover={standing}/>}
        </g>}
        {result&&lifted&&t>0&&<>
          {t<.75&&lifted.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={size*.33} fill={colors[i]} stroke="white" strokeWidth="2"/>)}
          <Spread geometry={result} points={lifted} ground={middle} size={size} radius={radius} compact={compact} colors={colors} inks={ink(guesses)} notes={notes} reveal={clamp((t-.28)/.72,0,1)}/>
        </>}
      </svg>
      {t<.35&&guesses.map((guess,i)=>{
        if(compact&&i!==current)return null;
        const {tier,crown}=peaks[i];
        const verdict=TIER_STYLE[tier];
        const score=scores[i];
        return <div key={guess.word} className="peak" data-fresh={(!result&&(!compact||holding))||undefined} data-mood={result||(compact&&!holding)?undefined:moodOf(score)} data-quiet={quiet(i)||undefined} style={{
          "--accent":verdict.stroke,left:frameSlots[i]/12+"%",top:(compact?Math.max(62*360/width,crown):crown)/height*100+"%",opacity:1-t/.35,
        } as CSSProperties}>
          <div className="peak-name" title={guess.word}>{guess.word}</div>
          <div className="match-value" role="status">
            <span className="sr-only">{guess.word}, closeness to the prompts: </span>
            <span className="verdict">{verdict.label}</span>{" "}
            <strong><Count value={score} duration={600} instant={compact&&!holding}/></strong>
            <span className="sr-only"> out of 100</span>
          </div>
        </div>
      })}
    </div>
  </>
});
