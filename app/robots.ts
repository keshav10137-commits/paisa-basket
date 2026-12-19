import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/compare", "/savings", "/alerts"],
        disallow: [
          "/api/",
          "/cart",
          "/checkout",
          "/orders",
          "/dashboard",
          "/merchant",
          "/zepto",
          "/login",
        ],
      },
    ],
  };
}
