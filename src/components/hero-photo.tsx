import Image from "next/image";

const mobileMedia = "(max-width: 720px)";
const mobileBase = (src: string) => src.replace(/\.webp$/, "-mobile-v1");

export function HeroPhotoPreload({src}:{src:string}) {
  return <>
    <link rel="preload" as="image" type="image/avif" media={mobileMedia} href={`${mobileBase(src)}.avif`} fetchPriority="high"/>
    <link rel="preload" as="image" type="image/webp" media="not all and (max-width: 720px)" href={src} fetchPriority="high"/>
  </>;
}

export function HeroPhoto({ src, alt, first, className }: {
  src: string;
  alt: string;
  first: boolean;
  className?: string;
}) {
  const mobile = mobileBase(src);
  return <picture>
    <source media={mobileMedia} type="image/avif" srcSet={`${mobile}.avif`} />
    <source media={mobileMedia} type="image/webp" srcSet={`${mobile}.webp`} />
    <Image src={src} alt={alt} fill unoptimized className={className} sizes="100vw"
      loading={first ? "eager" : "lazy"} fetchPriority={first ? "high" : "auto"} />
  </picture>;
}
