import {revalidatePath} from "next/cache";

export function revalidatePublicListings(kind: "property" | "pg") {
  if (kind === "pg") {
    revalidatePath("/paying-guest/[slug]", "page");
    revalidatePath("/paying-guest");
  } else {
    revalidatePath("/property/[slug]", "page");
    revalidatePath("/");
    revalidatePath("/properties");
    revalidatePath("/properties-for-sale");
    revalidatePath("/properties-for-rent");
  }
  revalidatePath("/sitemap.xml");
}
