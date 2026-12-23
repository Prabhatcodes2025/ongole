"use client";

import { Grid2X2, List } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PropertyCard } from "@/src/components/property-card";
import type { PublicProperty } from "@/src/types/property";

export function ListingResults({properties,basePath="/properties",initialView}:{properties:PublicProperty[];basePath?:string;initialView?:"grid"|"list"}){
  const router=useRouter(),[selection,setSelection]=useState<{forView:typeof initialView;next:"grid"|"list"}|null>(null);
  const view=(selection && selection.forView===initialView?selection.next:initialView) || "grid";
  useEffect(()=>{
    if (initialView) return;
    const timer = window.setTimeout(()=>{
      try {
        const remembered = sessionStorage.getItem("property-view");
        if (remembered === "list") setSelection({forView:undefined,next:remembered});
      } catch { /* Storage may be disabled. */ }
    },0);
    return ()=>window.clearTimeout(timer);
  },[initialView]);
  const change=(next:"grid"|"list")=>{
    setSelection({forView:initialView,next});
    try { sessionStorage.setItem("property-view", next); } catch { /* Storage may be disabled. */ }
    const query=new URLSearchParams(window.location.search);
    query.set("view",next);
    router.replace(`${basePath}?${query}`,{scroll:false});
  };
  return <><div className="view-toggle" role="group" aria-label="Property view"><button className={view==="grid"?"is-active":""} onClick={()=>change("grid")} aria-pressed={view==="grid"}><Grid2X2 size={17}/>Grid</button><button className={view==="list"?"is-active":""} onClick={()=>change("list")} aria-pressed={view==="list"}><List size={18}/>List</button></div><div className={view==="grid"?"property-grid":"property-list"}>{properties.map((property)=><PropertyCard key={property.id} property={property} view={view}/>)}</div></>}
