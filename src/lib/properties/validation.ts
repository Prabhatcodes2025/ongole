import {bachelorsAllowedLabel,supportsBachelorsAllowed} from "./bachelors-allowed";

const prohibitedPublicContent=/(?:\b[6-9]\d{9}\b|\b\d{3}[-\s]\d{3}[-\s]\d{4}\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\/|www\.|(?:^|\s)@[a-z0-9_.]+)/i;
const technicalOrTestContent=/(?:<\/?[a-z][^>]*>|javascript\s*:|data\s*:\s*text\/html|\btest\s+property\b|delete\s+after\s+uat|\b(?:insert\s+into|delete\s+from|drop\s+table|alter\s+table|create\s+table)\s+(?:public\.)?[a-z_][a-z0-9_]*|\b(?:stack\s+trace|syntax\s+error|supabase\s+error|debug\s*:))/i;
const placeholderTitle=/(?:\b(?:dummy|sample|placeholder)\s+(?:property|listing)\b|\b[b-df-hj-np-tv-z]{7,}\b)/i;
export function propertyContentIsProductionSafe(value:string){return!technicalOrTestContent.test(value)}
export function propertyTitleIsProductionSafe(value:string){return propertyContentIsProductionSafe(value)&&!placeholderTitle.test(value)}
export function propertyDescriptionIsPublicSafe(value:string){return!prohibitedPublicContent.test(value)&&propertyContentIsProductionSafe(value)}
export function propertyPublicRecordIsSafe(title:string,description:string){return propertyTitleIsProductionSafe(title)&&propertyDescriptionIsPublicSafe(description)}
export function propertyTypeSlug(value:string){return value.toLowerCase().trim().replace(/[^a-z0-9]+/g,"-").replace(/(^-|-$)/g,"")}
export function minimumPropertyPrice(transactionType:string){return transactionType==="sale"?1000:100}
export function propertyPriceError(value:unknown,transactionType:string){const price=Number(value),minimum=minimumPropertyPrice(transactionType);return Number.isFinite(price)&&price>=minimum?null:`Enter an amount of at least ₹${minimum.toLocaleString("en-IN")}.`}

const agriculturalTypes=new Set(["agricultural-land","farm-land"]);
const plotTypes=new Set(["open-plot","commercial-open-plot"]);
const residentialTypes=new Set(["independent-house","apartment-flat","villa","penthouse"]);
const commercialTypes=new Set(["shop","office","shopping-complex","commercial-building"]);
const industrialTypes=new Set(["warehouse","factory","industrial-land"]);
const text=(input:Record<string,unknown>,key:string)=>typeof input[key]==="string"?input[key].trim():"";
const number=(input:Record<string,unknown>,key:string)=>{if(input[key]===undefined||input[key]===null||input[key]==="")return null;const value=Number(input[key]);return Number.isFinite(value)&&value>=0?value:null};
const flag=(input:Record<string,unknown>,key:string)=>input[key]===true||input[key]==="true"||input[key]==="on";

const nearbyKinds=[["nearbyRailwayStation","railway_station"],["nearbyBank","bank"],["nearbyAtm","atm"],["nearbyCollege","college"],["nearbyHospital","hospital"],["nearbyBusDepot","bus_depot"]] as const;
export function nearbyPlacesFromInput(input:Record<string,unknown>){
  const nearby:Record<string,unknown>={},errors:Record<string,string>={};
  for(const[key,column]of nearbyKinds){const value=number(input,key),unit=text(input,`${key}Unit`);if(value!==null)nearby[column]={distance:value,unit:unit==="km"?"Km":"Meter"}}
  const addNamed=(suffix:string,column:"other"|"custom")=>{const name=text(input,`nearbyOtherName${suffix}`),distance=number(input,`nearbyOtherDistance${suffix}`),unit=text(input,`nearbyOtherDistanceUnit${suffix}`);if((name&&distance===null)||(!name&&distance!==null)){errors[`nearbyOtherName${suffix}`]="Enter both the optional place name and distance.";return null}return name&&distance!==null?{name,distance,unit:unit==="km"?"Km":"Meter",column}:null};
  const other=addNamed("","other");if(other)nearby.other={name:other.name,distance:other.distance,unit:other.unit};
  const custom=[addNamed("2","custom"),addNamed("3","custom")].filter(Boolean).map(item=>({name:item!.name,distance:item!.distance,unit:item!.unit}));if(custom.length)nearby.custom=custom;
  return{nearby,errors};
}

export function nearbyPlacesDefaults(value:unknown){
  const nearby=value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{},defaults:Record<string,unknown>={};
  for(const[key,column]of nearbyKinds){const item=nearby[column]&&typeof nearby[column]==="object"&&!Array.isArray(nearby[column])?nearby[column] as Record<string,unknown>:{};defaults[key]=item.distance;defaults[`${key}Unit`]=String(item.unit||"").toLowerCase()==="km"?"km":"meter"}
  const named=[nearby.other,...(Array.isArray(nearby.custom)?nearby.custom.slice(0,2):[])];for(const[index,item]of named.entries()){if(item&&typeof item==="object"&&!Array.isArray(item)){const entry=item as Record<string,unknown>,suffix=index===0?"":String(index+1);defaults[`nearbyOtherName${suffix}`]=entry.name;defaults[`nearbyOtherDistance${suffix}`]=entry.distance;defaults[`nearbyOtherDistanceUnit${suffix}`]=String(entry.unit||"").toLowerCase()==="km"?"km":"meter"}}
  return defaults;
}

export function applicablePropertyDetails(input:Record<string,unknown>,transactionType:string,typeValue:string){
  const type=propertyTypeSlug(typeValue),isAgricultural=agriculturalTypes.has(type),isPlot=plotTypes.has(type),isResidential=residentialTypes.has(type),isCommercial=commercialTypes.has(type),isIndustrial=industrialTypes.has(type),isBuilt=isResidential||isCommercial||isIndustrial;
  const errors:Record<string,string>={};
  if(input.category==="dev-jv"&&(transactionType!=="sale"||type!=="open-plot"))errors.category="Development / Joint Venture requires Sale and Open Plot.";
  if(!isAgricultural&&!isPlot&&!isResidential&&!isCommercial&&!['rent','lease'].includes(transactionType))errors.propertyType="Choose a supported property type.";
  if(isAgricultural&&!["sale","rent"].includes(transactionType))errors.transactionType="Agricultural land supports Sale or Rent only.";
  if(isPlot&&transactionType!=="sale")errors.transactionType="Open plots support Sale only.";
  const availableFrom=text(input,"availableFrom"),addressLine=text(input,"addressLine"),contactName=text(input,"contactName"),contactMobile=text(input,"contactMobile"),contactEmail=text(input,"contactEmail");
  const details:Record<string,unknown>={property_type_slug:type,available_from:availableFrom,address_line:addressLine,landmark:text(input,"landmark"),contact:{name:contactName,mobile:contactMobile,email:contactEmail}};
  if(transactionType!=="sale")details.security_deposit=number(input,"securityDeposit");
  if (supportsBachelorsAllowed(transactionType, text(input,"category"), type)) {
    const choice = text(input, "bachelorsAllowed");
    if (bachelorsAllowedLabel(choice)) details.bachelors_allowed = choice;
    else if (input.bachelorsAllowed != null && input.bachelorsAllowed !== "") errors.bachelorsAllowed = "Select Yes or No.";
  }
  if(isBuilt){const builtUp=number(input,"builtUpArea");if(builtUp!==null)details.built_up_area=builtUp;details.carpet_area=number(input,"carpetArea");const furnishing=text(input,"furnishing");if(furnishing)details.furnishing=furnishing}
  if(isPlot||isAgricultural||isIndustrial){const plotArea=number(input,"plotArea");if(plotArea!==null)details.plot_area=plotArea}
  if(isResidential){const balconies=number(input,"balconies");if(balconies!==null)details.balconies=balconies}
  details.amenities=Object.entries(input).filter(([key,value])=>key.startsWith("amenity_")&&flag({value},"value")).map(([key])=>key.slice(8));
  if(!isAgricultural&&["rent","lease"].includes(transactionType)){const period=text(input,"rentPeriod");if(!["day","month","year"].includes(period))errors.rentPeriod="Select Day, Month or Year.";else details.rent_period=period}
  if(isBuilt){const age=text(input,"propertyAge");if(!age)errors.propertyAge="Select property age or New Property.";else details.property_age=age;details.floor=number(input,"floor");details.total_floors=number(input,"totalFloors")}
  if(isResidential){const bedrooms=number(input,"bedrooms"),bathrooms=number(input,"bathrooms"),facing=text(input,"facing");if(bedrooms===null)errors.bedrooms="Enter bedrooms.";else details.bedrooms=bedrooms;if(bathrooms===null)errors.bathrooms="Enter bathrooms.";else details.bathrooms=bathrooms;if(!facing)errors.facing="Select facing.";else details.facing=facing}
  if(isPlot){const facing=text(input,"facing");if(!facing)errors.facing="Select facing.";else details.facing=facing}
  if(isAgricultural){for(const[key,column]of [["cropType","crop_type"],["soilType","soil_type"]] as const){const value=text(input,key);if(!value)errors[key]=`Enter ${key==="cropType"?"crop":"soil"} information.`;else details[column]=value}}
  if(isAgricultural||transactionType==="sale"&&type==="open-plot"){const basis=text(input,"amountBasis");if(!basis)errors.amountBasis="Select the price basis.";else details.amount_basis=basis}
  if(isPlot||isAgricultural){for(const[key,column]of [["fencing","fencing"],["electricityConnection","electricity_connection"],["roadAccess","road_access"]] as const){const value=text(input,key);if(!value)errors[key]=`Select ${key.replace(/([A-Z])/g," $1").toLowerCase()}.`;else details[column]=value}}
  if(isBuilt){for(const key of ["parking","powerBackup","generator","security","cctv","lift","fireSafety","wasteManagement","balcony","poojaRoom","storeRoom","servantRoom","gasPipeline"]){if(flag(input,key))details[key.replace(/[A-Z]/g,letter=>`_${letter.toLowerCase()}`)]=true}}
  const googleMapsUrl=text(input,"googleMapsUrl"),youtubeUrl=text(input,"youtubeUrl");if(googleMapsUrl){try{const host=new URL(googleMapsUrl).hostname.toLowerCase();if(host==="maps.app.goo.gl"||host==="goo.gl"||host==="google.com"||host.endsWith(".google.com"))details.google_maps_url=googleMapsUrl;else errors.googleMapsUrl="Enter a valid Google Maps link."}catch{errors.googleMapsUrl="Enter a valid Google Maps link."}}if(youtubeUrl)details.youtube_url=youtubeUrl;
  const parsedNearby=nearbyPlacesFromInput(input);Object.assign(errors,parsedNearby.errors);if(Object.keys(parsedNearby.nearby).length)details.nearby_places=parsedNearby.nearby;
  return{details,errors,valid:Object.keys(errors).length===0,type,isAgricultural,isPlot,isResidential,isCommercial};
}

export function rentNearbyErrors(input:Record<string,unknown>,transactionType:string){const errors:Record<string,string>={};if(!["rent","lease"].includes(transactionType))return errors;for(const[key,label]of [["nearbyRailwayStation","Railway Station"],["nearbyBank","Bank / ATM"],["nearbyCollege","College / School"],["nearbyHospital","Hospital"],["nearbyBusDepot","RTC Depot / Bus Stand"]] as const)if(number(input,key)===null)errors[key]=`Enter the nearby ${label} distance.`;return errors}

export function completePropertyPostingErrors(input:Record<string,unknown>,applicable:ReturnType<typeof applicablePropertyDetails>){const errors:Record<string,string>={};if(applicable.isResidential||applicable.isCommercial||industrialTypes.has(applicable.type)){const builtUp=number(input,"builtUpArea");if(builtUp===null||builtUp<=0)errors.builtUpArea="Enter the built-up area.";if(!["unfurnished","semi_furnished","fully_furnished"].includes(text(input,"furnishing")))errors.furnishing="Select furnishing."}if(applicable.isPlot||applicable.isAgricultural||industrialTypes.has(applicable.type)){const plotArea=number(input,"plotArea");if(plotArea===null||plotArea<=0)errors.plotArea="Enter the plot or land area."}if(applicable.isResidential&&number(input,"balconies")===null)errors.balconies="Enter the number of balconies.";return errors}

export function storedPropertyDetailsValidation(details:Record<string,unknown>,transactionType:string){
  const nearby=details.nearby_places&&typeof details.nearby_places==="object"&&!Array.isArray(details.nearby_places)?details.nearby_places as Record<string,unknown>:{};
  const item=(key:string)=>{const value=nearby[key];return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{}},unit=(key:string)=>String(item(key).unit||"").toLowerCase()==="km"?"km":"meter";
  const contact=details.contact&&typeof details.contact==="object"&&!Array.isArray(details.contact)?details.contact as Record<string,unknown>:{};
  const amenities=Array.isArray(details.amenities)?Object.fromEntries(details.amenities.map(value=>[`amenity_${value}`,true])):{};
  return applicablePropertyDetails({...amenities,category:details.category,bachelorsAllowed:details.bachelors_allowed,addressLine:details.address_line,landmark:details.landmark,availableFrom:details.available_from,contactName:contact.name,contactMobile:contact.mobile,contactEmail:contact.email,securityDeposit:details.security_deposit,builtUpArea:details.built_up_area,carpetArea:details.carpet_area,plotArea:details.plot_area,furnishing:details.furnishing,balconies:details.balconies,rentPeriod:details.rent_period,propertyAge:details.property_age,floor:details.floor,totalFloors:details.total_floors,bedrooms:details.bedrooms,bathrooms:details.bathrooms,facing:details.facing,cropType:details.crop_type,soilType:details.soil_type,amountBasis:details.amount_basis,fencing:details.fencing,electricityConnection:details.electricity_connection,roadAccess:details.road_access,parking:details.parking,powerBackup:details.power_backup,generator:details.generator,security:details.security,cctv:details.cctv,lift:details.lift,fireSafety:details.fire_safety,wasteManagement:details.waste_management,balcony:details.balcony,poojaRoom:details.pooja_room,storeRoom:details.store_room,servantRoom:details.servant_room,gasPipeline:details.gas_pipeline,googleMapsUrl:details.google_maps_url,youtubeUrl:details.youtube_url,nearbyRailwayStation:item("railway_station").distance,nearbyRailwayStationUnit:unit("railway_station"),nearbyBank:item("bank").distance,nearbyBankUnit:unit("bank"),nearbyAtm:item("atm").distance,nearbyAtmUnit:unit("atm"),nearbyCollege:item("college").distance,nearbyCollegeUnit:unit("college"),nearbyHospital:item("hospital").distance,nearbyHospitalUnit:unit("hospital"),nearbyBusDepot:item("bus_depot").distance,nearbyBusDepotUnit:unit("bus_depot")},transactionType,String(details.property_type_slug||""));
}
