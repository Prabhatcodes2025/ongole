import Link from "next/link";
import {Suspense} from "react";
import {ListingResults} from "@/src/components/listing-results";
import {Pagination} from "@/src/components/pagination";
import {PropertyFilterForm} from "@/src/components/property-filter-form";
import {PropertySearch} from "@/src/components/property-search";
import {EmptyState,ErrorState,PropertySkeletons} from "@/src/components/public-states";
import {SearchAnalytics} from "@/src/components/search-analytics";
import {SortControl} from "@/src/components/sort-control";
import {getPublicPropertyCatalog} from "@/src/lib/masters/public";
import {activeFilterEntries,activeFilterLabel,parsePropertyFilters} from "@/src/lib/properties/filters";
import {listPublicProperties} from "@/src/lib/properties/public";

export type PropertySearchParams=Record<string,string|string[]|undefined>;
function urlParams(query:PropertySearchParams){const result=new URLSearchParams();Object.entries(query).forEach(([key,value])=>Array.isArray(value)?value.forEach(item=>result.append(key,item)):value&&result.set(key,value));return result}

type ListingProps = { searchParams: Promise<PropertySearchParams>; basePath?: string; purpose?: "sale"|"rent"; title: string; eyebrow?: string; description: string; postLabel?: string };
type ListingData = {
  searchParams: ListingProps["searchParams"];
  basePath: string;
  purpose?: ListingProps["purpose"];
  catalog: ReturnType<typeof getPublicPropertyCatalog>;
};

export function PublicPropertyListingPage({searchParams,basePath="/properties",purpose,title,eyebrow="Priority Listing discovery",description,postLabel}:ListingProps){
  const catalog = getPublicPropertyCatalog();
  const postHref=`/post-property?transaction=${purpose==="rent"?"rent":"sale"}`;
  return <main id="main">
    <section className="inner-hero listing-hero"><div className="shell"><p className="eyebrow">{eyebrow}</p><div className="listing-hero-heading"><div><h1>{title}</h1><p>{description}</p></div>{postLabel&&<Link className="button" href={postHref}>{postLabel}</Link>}</div>
      <Suspense fallback={<div className="listing-search-placeholder" aria-hidden="true"/>}>
        <ListingSearch catalog={catalog} basePath={basePath} purpose={purpose}/>
      </Suspense>
    </div></section>
    <Suspense fallback={<div className="section shell" aria-busy="true" aria-label="Loading properties"><PropertySkeletons count={3}/></div>}>
      <ListingBody searchParams={searchParams} catalog={catalog} basePath={basePath} purpose={purpose}/>
    </Suspense>
  </main>;
}

async function ListingSearch({catalog,basePath,purpose}:Omit<ListingData,"searchParams">){
  return <PropertySearch compact catalog={await catalog} basePath={basePath} fixedPurpose={purpose}/>;
}

async function ListingBody({searchParams,basePath,purpose,catalog:catalogRequest}:ListingData){
  const raw=await searchParams,filters=parsePropertyFilters({...raw,...(purpose?{purpose}:{})}),[result,catalog]=await Promise.all([listPublicProperties(filters),catalogRequest]),params=urlParams(raw);if(purpose)params.delete("purpose");const selected=activeFilterEntries(filters).filter(([key])=>!(purpose&&key==="purpose"));
  const requestedView = Array.isArray(raw.view) ? raw.view[0] : raw.view;
  const view = requestedView === "list" || requestedView === "grid" ? requestedView : undefined;
  return <><SearchAnalytics query={{...raw,...(purpose?{purpose}:{})}} resultCount={result.total}/>
    <section className="section shell listing-shell">{result.source==="demo"&&<p className="demo-notice">Preview mode: Supabase is not configured, so clearly marked demonstration listings are shown.</p>}<PropertyFilterForm filters={filters} catalog={catalog} basePath={basePath} fixedPurpose={purpose}/><div className="listing-content"><div className="results-toolbar"><div><strong>{result.total}</strong> {result.total===1?"property":"properties"} found</div><Suspense fallback={null}><SortControl value={filters.sort} basePath={basePath}/></Suspense></div>
      {selected.length>0&&<div className="active-filters" aria-label="Selected filters">{selected.map(([key,value])=>{const parameter={keyword:"q",featuredOnly:"featured",newOnly:"new",availableOnly:"available"}[key]||key,next=new URLSearchParams(params);next.delete(parameter);next.delete("page");const display=value===true?"Selected":Array.isArray(value)?value.join(", "):String(value).replaceAll("_"," ");return <Link key={key} href={`${basePath}?${next}`}>{activeFilterLabel(key)}: {display} <span aria-hidden="true">×</span></Link>})}<Link className="clear-chip" href={basePath}>Clear all</Link></div>}
      {result.error?<ErrorState message={result.error}/>:result.properties.length?<><ListingResults properties={result.properties} basePath={basePath} initialView={view}/><Pagination page={result.page} total={result.total} pageSize={result.pageSize} params={params} basePath={basePath}/></>:<EmptyState/>}
    </div></section>
  </>;
}
