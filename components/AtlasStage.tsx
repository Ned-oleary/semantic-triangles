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
  boardFloor, type BoardCalibration,
  MAX_SPREAD_VISUAL_SCALE,
  resolvePyramidVisuals,
  VISUAL_RANDOM_CEILING,
  type NormativeTier,
  type PyramidMetrics,
  type RoundGeometry,
  type SquishMetricKey,
  type Vec2,
  type Vec3,
} from "@/lib/geometry";
import { scoreGuess } from "@/lib/scoring";
import { Count } from "./ScoreFeedback";
import { TIER_STYLE } from "./tiers";

type Triangle = [Vec2, Vec2, Vec2];
type Vertices = RoundGeometry["baseVertices3D"];
const slots = [246, 600, 954];
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
const mix = (a: Vec2, b: Vec2, t: number): Vec2 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];

function lines(a: Vec2, b: Vec2, c: Vec2, count: number, fanPower?: number) {
  let path = "";
  for (let i = 1; i < count; i++) {
    const t = i / count;
    // In the review fans, concentrate the strands toward each corner.
    // This leaves the center open for the verdict without masking any lines.
    const start = mix(a, b, fanPower ? t ** fanPower : t);
    const end = fanPower ? mix(c, b, (1 - t) ** fanPower) : mix(a, c, t);
    path += `M${start[0].toFixed(1)} ${start[1].toFixed(1)}L${end[0].toFixed(1)} ${end[1].toFixed(1)}`;
  }
  return path;
}

// Animate from the current position, including when a player submits
// quickly or reverses the unfold midway through.
function useSlide(target: number, ms: number, initial = target) {
  const [value, setValue] = useState(initial);
  const current = useRef(initial);
  useEffect(() => {
    const from = current.current;
    if (from === target) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const start = performance.now();
    let frame: number;
    function draw(now: number) {
      const t = motion.matches || !ms ? 1 : clamp((now - start) / ms, 0, 1);
      current.current = from + (target - from) * t * t * (3 - 2 * t);
      setValue(current.current);
      if (t < 1) frame = requestAnimationFrame(draw);
    }
    draw(start);
    return () => cancelAnimationFrame(frame);
  }, [target, ms]);
  return value;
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
function camera(vertices: Vertices, yaw: number, pitch: number) {
  const radius = Math.max(0.01, ...vertices.map(([x,y])=>Math.hypot(x,y)));
  const lens = new OrthographicCamera(-1,1,1,-1,0.01,20);
  lens.rotation.x = zenith-pitch;
  lens.position.set(0,-5*Math.cos(pitch),5*Math.sin(pitch));
  lens.updateMatrixWorld();
  return (point: Vec3):Vec2=>{
    const pos=new Vector3(...point).applyAxisAngle(vertical,yaw).project(lens);
    return [pos.x*147/radius,-pos.y*147/radius];
  }
}

function spreadShape(vertices:Vertices, scale:number, radius:number, ground:number) {
  const factor=scale*radius/Math.max(.01,...vertices.map(([x,y])=>Math.hypot(x,y)));
  return vertices.map(([x,y])=>[600+x*factor,ground-y*factor]) as Triangle;
}

function Mesh({points:[a,b,c], compact}:{points:Triangle;compact:boolean}) {
  const n=compact?13:21;
  const ink=compact?2.3:1.24;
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
  const n=compact?13:21;
  const width=compact?2.3:1.24;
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
  tier,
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
  tier: NormativeTier;
  /** An earlier guess: drawn pale so it does not compete with the prompts. */
  quiet: boolean;
}) {
  const t = useSlide(1, 460, built ? 1 : 0);
  const fade = { transition: "fill .4s, stroke .4s, opacity .4s" };
  const tip = mix(foot, top, t);
  const cast = mix(foot, shadow, t);
  const [a, b, c] = base;
  const outline = `M${a}L${b}L${c}Z`;
  return (
    <g data-pyramid="" data-tier={built ? undefined : tier}>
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
      {!built && (tier === "spot-on" || tier === "great") && (
        <circle className="apex-halo" cx={top[0]} cy={top[1]} r="9" strokeWidth="2" />
      )}
      <circle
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

function WordPills({words,points,ground,size,colors,output=false,cover,notes}:{
  words:WordTuple;points:Triangle;ground:number;size:number;colors?:string[];output?:boolean;
  /** Each guess's verdict and score, set under its word in the triangle view. */
  notes?:{label:string;score:number}[];
  /** Faces of a pyramid standing on these points. A word they would cut through steps aside. */
  cover?:Triangle[];
}){
  const {group,widths}=useLabelWidths(words,size);
  const labels=points.map(([x,y],i)=>{
    const width=(widths[i]||words[i].length*size*.57)+size*.5;
    const maxWidth=output&&i<2?554:Math.min(970,Math.max(340,size*10));
    const half=Math.min(maxWidth,width)/2;
    const direction=output?(i===2?-1:1):y<ground-.01?-1:1;
    // Prompt words keep out of the margin where the levels are named.
    const left=output?(i===1?614:10):92;
    const right=output&&i===0?586:1190;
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
  return <g ref={group} className={output?"output-labels":"prompt-labels"} fontWeight="600" fontSize={size} textAnchor="middle">
    {points.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={size*.25} fill={colors?.[i]??"currentColor"} stroke="white" strokeWidth={size*.09}/>)}
    {labels.map(({x,y,half,scale},i)=>cover?.some(face=>[-.8,0,.8].some(k=>[-.42,.42].some(v=>inside([x+k*half,y+v*size],face))))?null:<text key={words[i]} transform={`translate(${x} ${y}) scale(${scale})`} dy=".34em" fill="var(--ink)" stroke="white" strokeWidth={size*.3} paintOrder="stroke" letterSpacing="-.04em">{words[i]}</text>)}
    {notes&&labels.map(({x,y,scale},i)=><text key={i} transform={`translate(${x} ${y+size*.9}) scale(${scale})`} dy=".34em" fontSize={size*.56} letterSpacing="-.01em" stroke="white" strokeWidth={size*.2} paintOrder="stroke">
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
    <circle cx="600" cy={ground} r={radius*MAX_SPREAD_VISUAL_SCALE} stroke="#aab1bd" strokeWidth={compact?2.4:1.4} strokeDasharray={compact?"5 12":"3 7"}/>
    <SpreadMesh points={points} compact={compact} inks={inks}/>
    {pair&&<path d={`M${points[pair.from]}L${points[pair.to]}`} stroke="var(--ink)" strokeWidth={compact?7:4}/>}
    <g opacity={clamp((reveal-.5)*2,0,1)}>
      <WordPills words={geometry.guessTriangle.words} points={points} ground={ground} size={size} colors={colors} notes={notes} output/>
    </g>
  </g>
}

// Two reference heights on one fixed scale, shown only while a new pyramid
// rises. The pale slab below `best word` is height no word can get under.
function Guides({ground,unit,floor,size,compact}:{ground:number;unit:number;floor:number;size:number;compact:boolean}){
  const bestY=ground-floor*unit, coldY=ground-VISUAL_RANDOM_CEILING*unit;
  const font=size*.54, hair=size*.04;
  const marks=[["random word",coldY],["best word",Math.max(bestY,coldY+font*1.2)]] as const;
  return <g className="landmarks" fontSize={font} fontWeight="500" stroke="none">
    <path d={`M92 ${bestY}H1190V${ground}H92Z`} fill="url(#slab)"/>
    <path d={`M92 ${coldY}H1190M92 ${bestY}H1190`} stroke="#cfd4dc" strokeWidth={hair}/>
    <path d={`M92 ${ground}H1190`} stroke="#a9b0bc" strokeWidth={hair}/>
    {marks.map(([word,y])=>compact
      ?<text key={word} x="96" y={y-font*.7} fill="var(--quiet)">{word}</text>
      :<text key={word} x="84" y={y} dy=".34em" textAnchor="end" fill="var(--quiet)">{word}</text>)}
  </g>
}

interface StageProps {
  prompts:WordTuple;
  vertices:Vertices;
  guesses:PyramidMetrics[];
  result:RoundGeometry|null;
  unfolded:boolean;
  spotlight:number|null;
  metric:SquishMetricKey;
  absoluteWeight:number;
  calibration?:BoardCalibration;
  arriving?:RoundGeometry;
  holding:boolean;
}

export const UNFOLD_MS=900;
export const SLIDE_MS=480;
export const ARRIVE_MS=940;

export function AtlasStage({children,...stage}:StageProps & {children?:ReactNode}){
  const target=Math.min(stage.guesses.length-Number(stage.holding),2);
  const slide=useSlide(target,stage.arriving?ARRIVE_MS:SLIDE_MS,stage.arriving?1:target);
  const center=slots[0]+slide*(slots[1]-slots[0]);
  return <div className="stage-track" style={{"--slot-progress":slide/2,"--center":center/12+"%"} as CSSProperties}>
    <StageArt {...stage} center={center} arrival={stage.arriving?slide:0}/>
    {children}
  </div>
}

const StageArt=memo(function StageArt({prompts,vertices,guesses,result,unfolded,spotlight,metric,absoluteWeight,calibration,arriving,holding,center,arrival}:StageProps & {center:number;arrival:number}){
  const container=useRef<HTMLDivElement>(null);
  const [width,setWidth]=useState(1200);
  const compact=width<700;
  // Dragging turns the model by hand. A double-click puts the view back.
  const [custom,setCustom]=useState<Vec2|null>(null);
  const drag=useRef<{start:Vec2;angle:Vec2}|null>(null);
  // The resting view turns to suit each board.
  const iso=useMemo(()=>cornerOn(vertices),[vertices]);
  const angles=custom??[iso,PITCH];
  const yaw=useSlide(angles[0],custom?0:430);
  const pitch=useSlide(angles[1],custom?0:430);
  // The reference heights only matter while a new pyramid is going up.
  const guides=useSlide(holding?1:0,260,0);
  const t=useSlide(unfolded?1:0,UNFOLD_MS,0);
  const tilt=pitch+(zenith-pitch)*t;
  const active=guesses.length;
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(([entry])=>setWidth(entry.contentRect.width));
    observer.observe(container.current!);
    return ()=>observer.disconnect();
  },[]);
  const size=clamp(21000/width,27,55);
  const height=compact?1060:608;
  const ground=(compact?780:418)-Math.max(0,tilt-.55)*(compact?108:70);
  const turn=yaw*(1-t);
  const project=camera(vertices,turn,tilt);
  // Lamp on each side face, read from which way its base edge points.
  const tones=vertices.map((p,i)=>{
    const q=vertices[(i+1)%3], inner=vertices[(i+2)%3];
    let nx=q[1]-p[1], ny=p[0]-q[0];
    if(nx*(inner[0]-p[0])+ny*(inner[1]-p[1])>0){nx=-nx;ny=-ny}
    return (1+Math.cos(Math.atan2(ny,nx)+turn-LAMP))/2;
  });
  // Shadows fall away from the lamp, as long as the pyramid is tall.
  const reach=Math.max(.01,...vertices.map(([x,y])=>Math.hypot(x,y)))*207/147/VISUAL_RANDOM_CEILING*SHADOW_REACH;
  const away=LAMP+Math.PI-turn;
  const shape=vertices.map(project);
  const baseAt=(x:number)=>shape.map(([dx,dy])=>[x+dx,ground+dy]) as Triangle;
  const radius=compact?244:145;
  const middle=height*.55;
  const from=spreadShape(vertices,arriving?.guessBenchmark?.visualScale??1,radius,middle);
  const base=baseAt(center).map((p,i)=>mix(p,[from[i][0]+center-600,from[i][1]],arrival)) as Triangle;
  const unit=(compact?368:207)*Math.cos(tilt)/VISUAL_RANDOM_CEILING;
  const floor=calibration?boardFloor(calibration,metric):0;
  // Labels never drop below the prompt words on the far corner of a base.
  const horizon=ground+Math.min(...shape.map(p=>p[1]))-size*1.95;
  const peaks=guesses.map((guess,i)=>{
    const [dx,dy]=project(guess.foot3D);
    const foot:Vec2=[slots[i]+dx,ground+dy];
    const {visualHeight,tier}=resolvePyramidVisuals(guess,metric);
    const top:Vec2=[foot[0],foot[1]-visualHeight*unit];
    const [sx,sy]=project([guess.foot3D[0]+Math.cos(away)*visualHeight*reach,guess.foot3D[1]+Math.sin(away)*visualHeight*reach,0]);
    return {foot,top,tier,shadow:[slots[i]+sx,ground+sy] as Vec2,crown:Math.min(top[1]-size*.62,horizon)};
  });
  const endpoints=result&&spreadShape(result.guessVertices3D,result.guessBenchmark?.visualScale??1,radius,middle);
  const lifted=endpoints?.map((p,i)=>{
    const point=mix(peaks[i].top,p,t);
    point[1]-=Math.sin(t*Math.PI)*(compact?130:90);
    return point;
  }) as Triangle|undefined;
  const colors=peaks.map(({tier})=>TIER_STYLE[tier].stroke);
  const scores=guesses.map(guess=>scoreGuess(guess,metric,absoluteWeight));
  const ink=(pyramids:PyramidMetrics[]):Ink[]=>pyramids.map(guess=>({
    color:TIER_STYLE[resolvePyramidVisuals(guess,metric).tier].stroke,
    opacity:.16+.76*scoreGuess(guess,metric,absoluteWeight)/100,
  }));
  const notes=peaks.map(({tier},i)=>({label:TIER_STYLE[tier].label,score:scores[i]}));
  const ring=radius*MAX_SPREAD_VISUAL_SCALE;
  const pair=result?.similarPair;
  // While a fresh pyramid holds on the active base, its faces own that space.
  const risen=holding?peaks[active-1]:undefined;
  // While guessing, earlier pyramids step back. The one going up stays vivid,
  // and so do all three when a finished round is being compared.
  const quiet=(i:number)=>!result&&!(holding&&i===active-1);
  const standing=risen&&baseAt(slots[active-1]).map((p,i,all)=>[p,all[(i+1)%3],risen.top] as Triangle);
  return <>
    <div className="stage" ref={container} data-view={unfolded?"triangle":"pyramids"}>
      <svg className="slot-stage" viewBox={`0 0 1200 ${height}`} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" role="img"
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
        <defs>
          <linearGradient id="slab" x2="0" y2="1"><stop stopColor="#eceff4"/><stop offset="1" stopColor="#f6f7fa"/></linearGradient>
        </defs>
        {t<1&&<g opacity={1-t}>
          {guides>0&&<g opacity={guides*(1-arrival)*clamp((1.4-tilt)*3,0,1)}>
            <Guides ground={ground} unit={unit} floor={floor} size={size} compact={compact}/>
          </g>}
          {slots.map((x,i)=>{
            const peak=peaks[i];
            const dim=spotlight!==null&&i!==spotlight;
            return <g key={i} data-slot={i+1} color={colors[i]} opacity={(dim?.35:1)*(1-arrival)} >
              {peak&&<Pyramid key={guesses[i].word} base={baseAt(x)} top={peak.top} foot={peak.foot} built={!!result} tier={peak.tier} tones={tones} shadow={peak.shadow} quiet={quiet(i)}/>}
            </g>
          })}
          {active<3&&!holding&&<g>
            <Mesh points={base} compact={compact}/>
            {arriving&&arrival>0&&<g opacity={arrival}>
              <SpreadMesh points={base} compact={compact} inks={ink(arriving.pyramids)}/>
            </g>}
          </g>}
          {result
            ?<text className="prompt-caption" x="600" y={ground+Math.max(6,169*Math.sin(tilt))+size*1.7} textAnchor="middle" fontSize={size*.74} fontWeight="550" letterSpacing="-.02em" fill="var(--quiet)" stroke="none">
              {prompts.join("\u2002\u00b7\u2002")}
            </text>
            :<WordPills words={prompts} points={spotlight!==null?baseAt(slots[spotlight]):base} ground={ground+(middle-ground)*arrival} size={size} cover={standing}/>}
        </g>}
        {result&&lifted&&t>0&&<>
          {t<.75&&lifted.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={size*.33} fill={colors[i]} stroke="white" strokeWidth="2"/>)}
          <Spread geometry={result} points={lifted} ground={middle} size={size} radius={radius} compact={compact} colors={colors} inks={ink(guesses)} notes={notes} reveal={clamp((t-.28)/.72,0,1)}/>
        </>}
      </svg>
      {result&&lifted&&t>.6&&<div className="stage-notes" data-compact={compact||undefined} style={{opacity:clamp((t-.6)/.4,0,1)}}>
        <p className="ring-note" style={compact?{top:"1%"}:{left:(600+ring+size*.8)/12+"%",top:middle/height*100+"%"}}>
          Three words can’t be much further apart than this circle.
        </p>
        {pair&&<p className="pair-note" style={{top:(Math.max(...lifted.map(p=>p[1]))+size*2.7)/height*100+"%"}}>
          <b>{guesses[pair.from].word}</b> and <b>{guesses[pair.to].word}</b> are your two most similar words.
          {pair.sharedWord&&<> They’re both close to “{pair.sharedWord}”.</>}
        </p>}
      </div>}
      {t<.35&&guesses.map((guess,i)=>{
        const {tier,crown}=peaks[i];
        const verdict=TIER_STYLE[tier];
        const score=scores[i];
        return <div key={guess.word} className="peak" data-tier={tier} data-quiet={quiet(i)||undefined} style={{
          "--accent":verdict.stroke,left:slots[i]/12+"%",top:crown/height*100+"%",opacity:(1-t/.35)*(spotlight===null||spotlight===i?1:.45),
        } as CSSProperties}>
          <div className="peak-name" title={guess.word}>{guess.word}</div>
          <div className="match-value" data-great={tier==="spot-on"||tier==="great"} role="status">
            <span className="sr-only">{guess.word}, closeness to the prompts: </span>
            <span className="verdict">{verdict.label}</span>{" "}
            <strong><Count value={score}/></strong>
            <span className="sr-only"> out of 100</span>
          </div>
        </div>
      })}
    </div>
  </>
});
