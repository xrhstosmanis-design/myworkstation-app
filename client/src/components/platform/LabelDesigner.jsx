import React,{useEffect,useMemo,useRef,useState} from "react";
import {LABEL_DPI,LABEL_ELEMENTS,LABEL_LIMITS,LABEL_PAPERS,LABEL_PRESETS,LABEL_SHEETS,normalizeLabelDesign,presetElements,resizeLabelDesign} from "../../../../shared/label-design.mjs";
import {labelRow,writeEan13LabelBatch} from "../../utils/ean13-label.js";
import {barcodeModule,drawDesignedLabel} from "../../utils/label-design-print.js";
import "./label-designer.css";

const DPI_LABELS={203:"Θερμικός 203 dpi (οι περισσότεροι)",300:"Θερμικός 300 dpi (π.χ. Brother QL)",600:"Laser / inkjet"};
const SAMPLE={barcode:"5201219000118",productName:"ΦΥΣΙΚΟ ΜΕΤΑΛΛΙΚΟ ΝΕΡΟ 500ML",price:"0.50"};
const mm=value=>Math.round(value*10)/10;

function NumberField({label,value,onCommit,min,max,step="0.1"}){
  const [text,setText]=useState(String(value));
  useEffect(()=>setText(String(value)),[value]);
  // Η τιμή εφαρμόζεται όταν φύγεις από το πεδίο, ώστε να γράφεται άνετα.
  const commit=()=>{const next=Number(text.replace(",","."));if(text.trim()&&Number.isFinite(next)&&next>=min&&next<=max){if(next!==value)onCommit(next)}else setText(String(value))};
  return <label>{label}<input type="number" inputMode="decimal" min={min} max={max} step={step} value={text} onChange={e=>setText(e.target.value)} onBlur={commit} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();commit()}}}/></label>;
}

export default function LabelDesigner({design,onChange,printerName}){
  const [selected,setSelected]=useState("price"),[sample,setSample]=useState(SAMPLE),[previewError,setPreviewError]=useState("");
  const canvas=useRef(null),stage=useRef(null),drag=useRef(null);
  const index=design.elements.findIndex((row,i)=>`${row.type}:${i}`===selected||row.type===selected);
  const element=design.elements[index],{paper}=design;
  const row=useMemo(()=>{try{return labelRow({...sample,price:Number(String(sample.price).replace(",",".")),unitPrice:{price:1,unit:"L"}})}catch{return null}},[sample]);

  useEffect(()=>{
    if(!row){setPreviewError("Το barcode του δείγματος δεν είναι έγκυρο.");return}
    try{drawDesignedLabel(canvas.current,design,row);setPreviewError("")}catch(error){setPreviewError(error.message)}
  },[design,row]);

  const apply=next=>{const clean=normalizeLabelDesign(next);if(clean)onChange(clean);else setPreviewError("Αυτή η διάταξη δεν χωρά στο χαρτί.")};
  const patch=(at,values)=>apply({...design,elements:design.elements.map((item,i)=>i===at?{...item,...values}:item)});
  const setPaper=next=>{const clean=resizeLabelDesign(design,next);if(clean)onChange(clean);else setPreviewError("Οι ετικέτες δεν χωρούν σε αυτό το χαρτί.")};
  const choosePaper=value=>{
    const [kind,at]=value.split(":");
    if(kind==="roll")setPaper({kind,...LABEL_PAPERS[at]});
    if(kind==="sheet"){const {label,...sheet}=LABEL_SHEETS[at];setPaper({kind,...sheet})}
  };
  const paperKey=(()=>{
    const list=paper.kind==="sheet"?LABEL_SHEETS:LABEL_PAPERS;
    const at=list.findIndex(item=>Object.entries(item).every(([key,value])=>key==="label"||paper[key]===value));
    return at<0?"custom":`${paper.kind}:${at}`;
  })();
  const toggle=type=>{
    const at=design.elements.findIndex(item=>item.type===type);
    if(at>=0)return apply({...design,elements:design.elements.filter((_,i)=>i!==at)});
    const tall=type==="barcode",height=type==="line"?0.3:tall?Math.min(14,paper.heightMm*0.4):Math.min(5,paper.heightMm*0.2);
    apply({...design,elements:[...design.elements,{type,x:1,y:1,w:tall?Math.min(29,paper.widthMm-2):paper.widthMm-2,h:height,...(type==="text"?{text:"Κείμενο"}:{})}]});
    setSelected(type);
  };

  const start=(event,at,mode)=>{
    event.preventDefault();event.stopPropagation();
    setSelected(`${design.elements[at].type}:${at}`);
    const bounds=stage.current.getBoundingClientRect();
    drag.current={at,mode,x:event.clientX,y:event.clientY,origin:design.elements[at],scale:paper.widthMm/bounds.width};
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const move=event=>{
    const active=drag.current;if(!active)return;
    const snap=value=>Math.round(value*2)/2;
    const dx=(event.clientX-active.x)*active.scale,dy=(event.clientY-active.y)*active.scale,from=active.origin;
    patch(active.at,active.mode==="move"
      ?{x:snap(from.x+dx),y:snap(from.y+dy)}
      :{w:Math.min(paper.widthMm-from.x,Math.max(3,snap(from.w+dx))),h:from.type==="line"?from.h:Math.min(paper.heightMm-from.y,Math.max(2,snap(from.h+dy)))});
  };
  const stop=()=>{drag.current=null};

  const barcode=design.elements.find(item=>item.type==="barcode");
  const unit=barcode&&row?barcodeModule(barcode,row.bits.length,design.dpi)*25.4/design.dpi:1;
  const testPrint=()=>{
    const popup=window.open("","_blank","width=620,height=640");
    if(!popup)return setPreviewError("Ο browser μπλόκαρε την προεπισκόπηση.");
    try{writeEan13LabelBatch(popup,[{...sample,price:Number(String(sample.price).replace(",",".")),unitPrice:{price:1,unit:"L"}}],{design,printerName})}
    catch(error){popup.close();setPreviewError(error.message)}
  };

  return <div className="label-designer">
    <section className="label-designer-stage">
      <div ref={stage} className="label-designer-paper" style={{aspectRatio:`${paper.widthMm} / ${paper.heightMm}`,maxWidth:`min(100%, calc(46vh * ${paper.widthMm/paper.heightMm}))`}}>
        <canvas ref={canvas} aria-label="Προεπισκόπηση ετικέτας"/>
        {design.elements.map((item,at)=><div key={`${item.type}:${at}`} className={`label-designer-box${at===index?" selected":""}`} title={LABEL_ELEMENTS[item.type].label}
          style={{left:`${item.x/paper.widthMm*100}%`,top:`${item.y/paper.heightMm*100}%`,width:`${item.w/paper.widthMm*100}%`,height:`${item.h/paper.heightMm*100}%`}}
          onPointerDown={event=>start(event,at,"move")} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop}>
          {at===index&&<span className="label-designer-handle" onPointerDown={event=>start(event,at,"resize")} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop}/>}
        </div>)}
      </div>
      <p>Σύρε ένα στοιχείο για να το μετακινήσεις. Από την μπλε γωνία αλλάζεις το μέγεθός του.</p>
      {previewError&&<div className="store-pos-alert error" role="alert">{previewError}</div>}
      {!previewError&&unit<0.2&&<div className="label-designer-warning">Το barcode είναι πολύ στενό και ίσως δεν διαβάζεται από το scanner. Φάρδυνέ το σε 29 mm ή περισσότερο.</div>}
    </section>

    <fieldset><legend>Έτοιμα σχέδια</legend><div className="label-designer-chips">
      {LABEL_PRESETS.map(preset=><button type="button" className="secondary" key={preset.id} onClick={()=>apply({...design,elements:presetElements(preset.id,paper)})}>{preset.label}</button>)}
    </div></fieldset>

    <fieldset><legend>Στοιχεία στην ετικέτα</legend><div className="label-designer-chips">
      {Object.entries(LABEL_ELEMENTS).map(([type,{label}])=>{
        const on=design.elements.some(item=>item.type===type),fixed=type==="name"||type==="price";
        return <label key={type} className="label-designer-check"><input type="checkbox" checked={on} disabled={fixed} onChange={()=>toggle(type)}/>{label}</label>;
      })}
    </div></fieldset>

    {element&&<fieldset><legend>{LABEL_ELEMENTS[element.type].label}</legend><div className="label-designer-grid">
      {element.type==="text"&&<label className="wide">Κείμενο<input maxLength="120" value={element.text} onChange={e=>patch(index,{text:e.target.value})}/></label>}
      {element.pt&&<><NumberField label="Μέγεθος γραμμάτων" min={4} max={150} step="0.5" value={element.pt} onCommit={pt=>patch(index,{pt})}/>
        <label>Στοίχιση<select value={element.align} onChange={e=>patch(index,{align:e.target.value})}><option value="left">Αριστερά</option><option value="center">Κέντρο</option><option value="right">Δεξιά</option></select></label>
        <label className="label-designer-check"><input type="checkbox" checked={element.bold} onChange={e=>patch(index,{bold:e.target.checked})}/>Έντονα</label></>}
      {element.type==="barcode"&&<label className="label-designer-check"><input type="checkbox" checked={element.digits} onChange={e=>patch(index,{digits:e.target.checked})}/>Αριθμοί κάτω από το barcode</label>}
      <NumberField label="Από αριστερά (mm)" min={0} max={paper.widthMm} value={mm(element.x)} onCommit={x=>patch(index,{x})}/>
      <NumberField label="Από πάνω (mm)" min={0} max={paper.heightMm} value={mm(element.y)} onCommit={y=>patch(index,{y})}/>
      <NumberField label="Πλάτος (mm)" min={3} max={paper.widthMm} value={mm(element.w)} onCommit={w=>patch(index,{w})}/>
      <NumberField label="Ύψος (mm)" min={0.2} max={paper.heightMm} value={mm(element.h)} onCommit={h=>patch(index,{h})}/>
    </div></fieldset>}

    <fieldset><legend>Χαρτί</legend><div className="label-designer-grid">
      <label className="wide">Μέγεθος χαρτιού<select value={paperKey} onChange={e=>choosePaper(e.target.value)}>
        <option value="custom" disabled>Δικό μου μέγεθος</option>
        <optgroup label="Ρολό ετικετών">{LABEL_PAPERS.map((item,at)=><option key={at} value={`roll:${at}`}>{item.widthMm} × {item.heightMm} mm</option>)}</optgroup>
        <optgroup label="Φύλλο A4">{LABEL_SHEETS.map((item,at)=><option key={at} value={`sheet:${at}`}>{item.label}</option>)}</optgroup>
      </select></label>
      <NumberField label="Πλάτος ετικέτας (mm)" min={LABEL_LIMITS.minWidth} max={LABEL_LIMITS.maxWidth} value={paper.widthMm} onCommit={widthMm=>setPaper({...paper,widthMm})}/>
      <NumberField label="Ύψος ετικέτας (mm)" min={LABEL_LIMITS.minHeight} max={LABEL_LIMITS.maxHeight} value={paper.heightMm} onCommit={heightMm=>setPaper({...paper,heightMm})}/>
      {paper.kind==="sheet"&&[["cols","Στήλες",1,10,"1"],["rows","Σειρές",1,29,"1"],["marginLeft","Αριστερό περιθώριο (mm)",0,100],["marginTop","Πάνω περιθώριο (mm)",0,100],["gapX","Κενό οριζόντια (mm)",0,50],["gapY","Κενό κάθετα (mm)",0,50]]
        .map(([key,label,min,max,step])=><NumberField key={key} label={label} min={min} max={max} step={step} value={paper[key]} onCommit={value=>setPaper({...paper,[key]:value})}/>)}
    </div></fieldset>

    <fieldset><legend>Εκτυπωτής</legend><div className="label-designer-grid">
      <label className="wide">Ανάλυση εκτυπωτή<select value={design.dpi} onChange={e=>apply({...design,dpi:Number(e.target.value)})}>{LABEL_DPI.map(dpi=><option key={dpi} value={dpi}>{DPI_LABELS[dpi]}</option>)}</select></label>
      {paper.kind==="roll"&&<label>Περιστροφή<select value={design.rotate} onChange={e=>apply({...design,rotate:Number(e.target.value)})}>{[0,90,180,270].map(value=><option key={value} value={value}>{value?`${value}°`:"Καμία"}</option>)}</select></label>}
      <NumberField label="Μετατόπιση δεξιά (mm)" min={-10} max={10} value={design.offsetX} onCommit={offsetX=>apply({...design,offsetX})}/>
      <NumberField label="Μετατόπιση κάτω (mm)" min={-10} max={10} value={design.offsetY} onCommit={offsetY=>apply({...design,offsetY})}/>
    </div><p>Αν η εκτύπωση βγαίνει λίγο αριστερά ή ψηλά, διόρθωσέ τη με τη μετατόπιση (αρνητικός αριθμός για αριστερά ή πάνω).</p></fieldset>

    <fieldset><legend>Δοκιμή</legend><div className="label-designer-grid">
      <label className="wide">Είδος<input maxLength="160" value={sample.productName} onChange={e=>setSample({...sample,productName:e.target.value})}/></label>
      <label>Τιμή (€)<input inputMode="decimal" value={sample.price} onChange={e=>setSample({...sample,price:e.target.value})}/></label>
      <label>Barcode<input inputMode="numeric" value={sample.barcode} onChange={e=>setSample({...sample,barcode:e.target.value.trim()})}/></label>
      <button type="button" className="secondary" disabled={Boolean(previewError)} onClick={testPrint}>Δοκιμαστική εκτύπωση</button>
    </div></fieldset>
  </div>;
}
