import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";

const read=(path:string)=>readFile(new URL(path,import.meta.url),"utf8");

test("homepage shows the exact two-line Telugu pre-launch offer linked to posting",async()=>{
  const[page,css]=await Promise.all([read("../app/page.tsx"),read("../app/globals.css")]);
  assert.doesNotMatch(page,/This Website Is Under Construction/);
  assert.match(page,/🎉 ప్రీ-లాంచ్ ఆఫర్! Sale, Rent, Paying Guest: ప్రతి విభాగంలో మొదటి 50 ప్రాపర్టీలు ఉచితం!/);
  assert.match(page,/ఇప్పుడే మీ ఆస్తిని పోస్ట్ చేయండి\. \*నిబంధనలు వర్తిస్తాయి/);
  assert.match(page,/<Link href="\/post-property\?transaction=sale" className="shell launch-offer-inner">/);
  assert.match(css,/\.launch-offer[^}]+#193d32/);
  assert.match(css,/Noto Sans Telugu[^;]+Nirmala UI[^;]+Gautami/);
});

test("processed property images bypass the fallible hosted optimizer",async()=>{
  const[nextConfig,card,manager]=await Promise.all([
    read("../next.config.ts"),
    read("../src/components/property-card.tsx"),
    read("../src/components/property-media-manager.tsx"),
  ]);
  assert.match(nextConfig,/images:\s*\{[\s\S]*?unoptimized:\s*true/);
  assert.match(card,/src=\{cover\.url\}[\s\S]*?unoptimized/);
  assert.match(manager,/src=\{image\.url\}[\s\S]*?unoptimized/);
  assert.match(manager,/Preview unavailable/);
});

test("uploads assign the first image as cover for property and PG and report pipeline failures",async()=>{
  const route=await read("../app/api/properties/[id]/media/route.ts");
  assert.match(route,/is_cover: \(count \?\? 0\) === 0 && index === 0/);
  assert.doesNotMatch(route,/is_cover:\s*!isPg/);
  for(const marker of ["processing-failed","storage-failed","record-failed","No partial upload was kept","rolled back"]){
    assert.match(route,new RegExp(marker));
  }
});
