import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";

const read=(path:string)=>readFile(new URL(path,import.meta.url),"utf8");

test("shared property cards keep all listing content and actions",async()=>{
  const card=await read("../src/components/property-card.tsx");
  for(const marker of ["property.title","formatPropertyPrice","formatLocalArea","property-facts","property-highlights","property.tags","View More Details","badge-row"]){
    assert.match(card,new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")));
  }
});

test("desktop cards match the processed 2:1 card image without cover-cropping",async()=>{
  const css=await read("../app/globals.css");
  assert.match(css,/\.property-grid \{ display:grid; grid-template-columns:repeat\(3,1fr\); gap:24px; \}/);
  assert.match(css,/\.property-card-grid\{height:100%;display:flex;flex-direction:column\}/);
  assert.match(css,/\.property-card-grid \.property-visual,[^{]+\{height:auto;aspect-ratio:2\/1;flex:0 0 auto\}/);
  assert.match(css,/\.property-card-grid \.property-content,[^{]+\{height:auto;min-height:0;flex:1;padding:12px 14px\}/);
  assert.match(css,/\.property-card-grid \.card-footer\{gap:7px;margin-top:auto;padding-top:7px\}/);
});

test("tablet and mobile retain responsive layouts without fixed-height image crops",async()=>{
  const css=await read("../app/globals.css");
  assert.match(css,/@media \(max-width:1050px\)[\s\S]*?\.property-grid \{ grid-template-columns:repeat\(2,1fr\); \}/);
  assert.match(css,/@media \(max-width:720px\)[\s\S]*?\.property-grid \{ grid-template-columns:1fr; \}/);
  assert.match(css,/@media\(max-width:900px\)\{\.property-card-grid \.property-visual,[^{]+\{height:auto;flex-basis:auto/);
  assert.match(css,/@media\(max-width:720px\)[\s\S]*?\.property-card-grid \.property-visual,[^{]+\{height:auto;flex-basis:auto/);
});
