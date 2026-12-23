import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, Building2, MapPinned, Network, SearchCheck, UserRoundCheck } from "lucide-react";
import { AdSlot } from "@/src/components/ad-slot";
import { HeroSlider } from "@/src/components/hero-slider";
import { HeroPhotoPreload } from "@/src/components/hero-photo";
import { PropertyCard } from "@/src/components/property-card";
import { EmptyState } from "@/src/components/public-states";
import { SectionHeading } from "@/src/components/section-heading";
import { getFeaturedProperties as getFeaturedPropertiesRaw } from "@/src/lib/properties/public";
import {getPublicPropertyCatalog as getPublicPropertyCatalogRaw} from "@/src/lib/masters/public";
import {getActiveAdvertisement as getActiveAdvertisementRaw,type PublicAdvertisement} from "@/src/lib/advertisements/public";
import {fallbackPropertyCatalog} from "@/src/config/property-catalog";

export const revalidate=300;
const homeTitle="Ongole Real Estate | Trusted Real Estate Agents in Ongole | OngoleProperty.com";
const homeDescription="Buy, sell and rent plots, houses, apartments and commercial properties with trusted real estate agents serving Ongole and Prakasam District since 2002.";
export const metadata:Metadata={title:{absolute:homeTitle},description:homeDescription,alternates:{canonical:"/"},openGraph:{title:homeTitle,description:homeDescription,url:"/",type:"website",images:[{url:"/images/real-estate-agents-in-ongole-ongoleproperty.webp",width:1344,height:768,alt:"Real Estate Agents in Ongole - OngoleProperty.com"}]},twitter:{card:"summary_large_image",title:homeTitle,description:homeDescription,images:["/images/real-estate-agents-in-ongole-ongoleproperty.webp"]}};

const reasons=[{Icon:BadgeCheck,title:"Responsible property listings",copy:"Only manually reviewed and published records enter the public catalogue."},{Icon:UserRoundCheck,title:"Genuine property information",copy:"Owner details and listing information can be reviewed before publication."},{Icon:Network,title:"Professional coordination",copy:"A locally focused platform connecting owners, buyers, tenants, investors and agents."},{Icon:SearchCheck,title:"Easy property search",copy:"Search by purpose, category, type, location, price and practical details."},{Icon:MapPinned,title:"Local market expertise",copy:"Dedicated to property opportunities across Ongole and Prakasam District."}];
const within=<T,>(promise:Promise<T>,fallback:T,ms=8000)=>Promise.race([promise.catch(()=>fallback),new Promise<T>(resolve=>setTimeout(()=>resolve(fallback),ms))]);
const getFeaturedProperties=(limit:number)=>within(getFeaturedPropertiesRaw(limit),[]);
const getPublicPropertyCatalog=()=>within(getPublicPropertyCatalogRaw(),fallbackPropertyCatalog);
const getActiveAdvertisement=(slot:PublicAdvertisement["slot"])=>within(getActiveAdvertisementRaw(slot),null);

export default async function Home(){const [featured,catalog,scrollingAd,heroAd,flashAd]=await Promise.all([getFeaturedProperties(6),getPublicPropertyCatalog(),getActiveAdvertisement("scrolling"),getActiveAdvertisement("hero"),getActiveAdvertisement("flash")]);const structuredData={"@context":"https://schema.org","@type":["RealEstateAgent","LocalBusiness"],name:"OngoleProperty.com",url:"https://www.ongoleproperty.com",image:"https://www.ongoleproperty.com/images/real-estate-agents-in-ongole-ongoleproperty.webp",telephone:"+91 77889 98459",email:"enquiry@ongoleproperty.com",areaServed:[{"@type":"City",name:"Ongole"},{"@type":"AdministrativeArea",name:"Prakasam District"}],description:homeDescription};return <main id="main"><script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(structuredData).replace(/</g,"\\u003c")}}/>
  {scrollingAd&&<div className="top-ad shell"><AdSlot title={scrollingAd.title} image={scrollingAd.image} alt={scrollingAd.alt} href={scrollingAd.href} className="ad-scroll"/></div>}
  
  <aside className="launch-offer" aria-label="Pre-launch property posting offer">
    <Link href="/post-property?transaction=sale" className="shell launch-offer-inner">
      <strong>🎉 ప్రీ-లాంచ్ ఆఫర్! Sale, Rent, Paying Guest: ప్రతి విభాగంలో మొదటి 50 ప్రాపర్టీలు ఉచితం!</strong>
      <span>ఇప్పుడే మీ ఆస్తిని పోస్ట్ చేయండి. *నిబంధనలు వర్తిస్తాయి</span>
    </Link>
  </aside>

  <HeroPhotoPreload src="/images/real-estate-agents-in-ongole-ongoleproperty.webp"/>
  <HeroSlider catalog={catalog}/>
  {heroAd&&<div className="shell"><AdSlot title={heroAd.title} image={heroAd.image} alt={heroAd.alt} href={heroAd.href} className="ad-hero"/></div>}
  <section className="section home-latest section-tinted"><div className="shell"><SectionHeading eyebrow="Carefully reviewed" title="Featured and latest properties" action={<Link className="arrow-link" href="/properties">View all properties →</Link>}/>{featured.length?<div className="property-grid">{featured.map((property)=><PropertyCard key={property.id} property={property}/>)}</div>:<EmptyState title="No public properties yet" message="Approved listings will appear here as soon as they are published."/>}</div></section>
  <section className="section shell"><SectionHeading eyebrow="Why choose OngoleProperty" title="A clearer, safer way to discover local property"/><div className="reason-grid">{reasons.map(({Icon,title,copy})=><article key={title}><Icon aria-hidden="true"/><h3>{title}</h3><p>{copy}</p></article>)}</div></section>
  {flashAd&&<div className="shell"><AdSlot title={flashAd.title} image={flashAd.image} alt={flashAd.alt} href={flashAd.href} className="ad-flash"/></div>}
  <section className="section trust-band"><div className="shell split-section"><div><p className="eyebrow">Local professionals, wider reach</p><h2>Connect with a reviewed real estate network.</h2></div><div className="trust-copy"><p>Agents can declare their working towns, experience and specialisations. Public profiles appear only after administrative verification.</p><Link className="button button-light" href="/register?accountType=agent">Register as Real Estate Agent</Link></div></div></section>
  <section className="section shell pg-intro"><div><p className="eyebrow">Accommodation in Ongole</p><h2>Paying guest and co-living accommodation.</h2><p>Compare reviewed PG listings by rent, amenities and current availability.</p><div className="button-row"><Link className="button" href="/paying-guest?gender=mens">Men&apos;s PG</Link><Link className="button button-outline" href="/paying-guest?gender=womens">Women&apos;s PG</Link><Link className="button button-outline" href="/paying-guest?gender=co_living">Co-Living</Link></div></div><div className="pg-visual"><Building2 size={84} aria-hidden="true"/><span>Explore PGs</span></div></section>
  <section className="section shell cta-panel"><div><p className="eyebrow">Ready for the next step?</p><h2>Discover, list or discuss property with a local team.</h2></div><div className="cta-actions"><Link className="button" href="/post-property?transaction=sale">Post Property</Link><Link className="button button-outline" href="/register">Register</Link><Link className="arrow-link" href="/contact">Contact Us →</Link></div></section>
</main>}
