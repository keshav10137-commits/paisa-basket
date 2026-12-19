"use client";

import dynamic from "next/dynamic";
import { BasketPlaceholder } from "../ui";

export interface Basket3DProps {
  shopId?: string;
  shopName?: string;
  className?: string;
}

export const Basket3D = dynamic<Basket3DProps>(
  () => import("./basket-canvas"),
  {
    ssr: false,
    loading: () => <BasketPlaceholder />,
  }
);

export default Basket3D;
