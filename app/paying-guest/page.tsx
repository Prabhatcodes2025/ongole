import type {Metadata} from "next";
import Image from "next/image";
import Link from "next/link";
import {Suspense} from "react";
import {PropertySkeletons} from "@/src/components/public-states";
import {MessageCircle,Phone} from "lucide-react";
import {Pagination} from "@/src/components/pagination";
import {PgHero} from "@/src/components/pg-hero";
import {HeroPhotoPreload} from "@/src/components/hero-photo";
import {siteConfig} from "@/src/config/site";
import {listPublicPgs} from "@/src/lib/pg/public";
import {PG_AMENITIES} from "@/src/types/pg";

export const revalidate=300;
const description="Find reviewed Paying Guest for Men, Paying Guest for Women and Co-Living accommodation across Ongole and Prakasam District.";
export const metadata:Metadata={title:"Paying Guest accommodation in Ongole",description,alternates:{canonical:"/paying-guest"},openGraph:{title:"Paying Guest accommodation in Ongole",description,url:"/paying-guest",type:"website",images:[{url:"/images/paying-guest/ram-tej-co-living.webp",width:1600,height:621,alt:"Modern co-living accommodation"}]},twitter:{card:"summary_large_image",title:"Paying Guest accommodation in Ongole",description,images:["/images/paying-guest/ram-tej-co-living.webp"]}};
const first=(value:string|string[]|undefined)=>Array.isArray(value)?value[0]:value;
const categoryLabels:Record<string,string>={mens:"Paying Guest for Men",womens:"Paying Guest for Women",co_living:"Co-Living"};

type PgSearchParams = Promise<Record<string,string|string[]|undefined>>;
export default function PgListingPage({searchParams}:{searchParams:PgSearchParams}){
  const breadcrumb={"@context":"https://schema.org","@type":"BreadcrumbList",itemListElement:[{"@type":"ListItem",position:1,name:"Home",item:siteConfig.url},{"@type":"ListItem",position:2,name:"Paying Guest",item:`${siteConfig.url}/paying-guest`}]};
  return <main id="main"><script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(breadcrumb).replace(/</g,"\\u003c")}}/><HeroPhotoPreload src="/images/paying-guest/ram-tej-pg-men.webp"/><PgHero/>
    <Suspense fallback={<div id="pg-search" className="shell listing-layout" aria-busy="true" aria-label="Loading paying guests"><PropertySkeletons count={3}/></div>}>
      <PgListingBody searchParams={searchParams}/>
    </Suspense>
  </main>;
}

async function PgListingBody({searchParams}:{searchParams:PgSearchParams}){
  const p=await searchParams;const page=Math.max(1,Number(first(p.page))||1);const pageSize=12;
  const amenities=(Array.isArray(p.amenity)?p.amenity:[first(p.amenity)]).filter((item):item is string=>Boolean(item));
  const filters={q:first(p.q),city:first(p.city),locality:first(p.locality),gender:first(p.gender),food:first(p.food),sort:first(p.sort),min:first(p.min)?Number(first(p.min)):undefined,max:first(p.max)?Number(first(p.max)):undefined,available:first(p.available)==="true",amenities,page,pageSize};
  const result=await listPublicPgs(filters);const urlParams=new URLSearchParams();for(const[key,value]of Object.entries(p)){for(const item of Array.isArray(value)?value:value?[value]:[])urlParams.append(key,item)}
  return <div id="pg-search" className="shell listing-layout"><aside className="filter-panel" aria-label="Paying guest filters"><form><label>Search<input name="q" defaultValue={filters.q} placeholder="PG name, area or landmark"/></label><label>City<input name="city" defaultValue={filters.city}/></label><label>Locality<input name="locality" defaultValue={filters.locality}/></label><label>Budget from<input type="number" min="0" name="min" defaultValue={filters.min}/></label><label>Budget to<input type="number" min="0" name="max" defaultValue={filters.max}/></label><label>Category<select name="gender" defaultValue={filters.gender||""}><option value="">Any approved category</option><option value="mens">Paying Guest for Men</option><option value="womens">Paying Guest for Women</option><option value="co_living">Co-Living</option></select></label><label>Food preference<input name="food" defaultValue={filters.food} placeholder="Veg, non-veg, meals"/></label><label>Sort<select name="sort" defaultValue={filters.sort||"newest"}><option value="newest">Newest first</option><option value="rent_asc">Low rent to high rent</option><option value="rent_desc">High rent to low rent</option></select></label><label className="check-label"><input type="checkbox" name="available" value="true" defaultChecked={filters.available}/>Available now</label><fieldset><legend>Facilities</legend>{PG_AMENITIES.map((item)=><label className="check-label" key={item}><input type="checkbox" name="amenity" value={item} defaultChecked={amenities.includes(item)}/>{item}</label>)}</fieldset><button className="button">Apply filters</button></form></aside><section className="listing-results"><div className="section-heading-row"><div><p className="eyebrow">Search results</p><h2>{result.total} PG listings</h2></div><Link className="button button-small" href="/dashboard/pg/new">List Your PG</Link></div>{result.error?<div className="config-warning">{result.error}</div>:result.items.length?<div className="property-grid pg-card-grid">{result.items.map((pg)=>{const available=pg.rooms.reduce((sum,room)=>sum+room.availableBeds,0);return <article className="property-card pg-card" key={pg.id}><Link href={`/paying-guest/${pg.slug}`} className="property-image">{pg.media[0]?<Image src={pg.media[0].thumbnailUrl||pg.media[0].url} alt={pg.media[0].alt} fill sizes="(max-width: 720px) 100vw, (max-width: 1024px) 50vw, 33vw"/>:<span className="image-placeholder">Property Photos Are Not Available at the Moment</span>}<div className="badge-row">{pg.verified&&<span className="badge">Priority Listing</span>}{available>0&&<span className="badge badge-warm">Available</span>}</div></Link><div className="property-card-body"><p className="property-meta">{categoryLabels[pg.category]} · {pg.locality}</p><h3><Link href={`/paying-guest/${pg.slug}`}>{pg.name}</Link></h3>{pg.landmark&&<p className="location">Near {pg.landmark}</p>}<strong>₹{pg.rent.toLocaleString("en-IN")}/month</strong><p>{available} beds currently available</p><div className="pg-card-actions"><a href={`tel:+91${pg.contactPhone}`} aria-label={`Call ${pg.contactLabel}`}><Phone aria-hidden="true"/>Call</a><a href={`https://wa.me/91${pg.contactWhatsapp}?text=${encodeURIComponent(`I am interested in ${pg.name} (${pg.reference}).`)}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${pg.contactLabel}`}><MessageCircle aria-hidden="true"/>WhatsApp</a><Link className="button button-small" href={`/paying-guest/${pg.slug}`}>View Details</Link></div></div></article>})}</div>:<div className="empty-state"><h2>No Paying Guests Found</h2><p>Try widening the budget, location or facility filters.</p><Link className="button button-outline" href="/paying-guest">Clear filters</Link></div>}<Pagination page={page} total={result.total} pageSize={pageSize} params={urlParams} basePath="/paying-guest"/></section></div>;
}
