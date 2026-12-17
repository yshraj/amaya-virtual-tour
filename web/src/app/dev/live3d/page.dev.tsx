import { notFound } from "next/navigation";
import Live3D from "./Live3D";

// Developer page: live 3D simplex proof of concept. Built only for test builds (AMAYA_DEV_PAGES=1); a buyer build has no such route.
export default function Page() {
  if (process.env.AMAYA_DEV_PAGES !== "1") notFound();
  return <Live3D />;
}
